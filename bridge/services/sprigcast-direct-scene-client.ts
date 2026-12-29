import type { StreamingEffectCheck, StreamingEffectKind } from './streaming-app-effects.js';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import WebSocket from 'ws';
import type { DirectSceneSnapshot, ObsBrowserSourceRequest, ObsBrowserSourceResult, ObsPowerSavingResult, ObsStreamOutputSample } from './obs-direct-scene-client.js';
import { alwaysRunningOverlayUrl, pausableOverlayUrl, placementTransform } from './obs-direct-scene-client.js';
import { groupScenes } from './scene-groups.js';

/**
 * SprigCast through its own API (ws://127.0.0.1:<port>/sprigcast, SprigCast's docs/control-api.md), never
 * through its OBS-compatible door. Blooms are SprigCast's scenes; a bloom can have a horizontal and a vertical
 * shape, and switching one switches both. Things are named by name or id.
 *
 *   server → {"hello": {"app": "SprigCast", "api": 0, "auth": {salt, challenge} | null}}
 *   app    → {"auth": "<answer>", "events": [...]}      answer = base64(sha256(base64(sha256(password + salt)) + challenge))
 *   server → {"welcome": {...}}
 *   app    → {"id": "1", "do": "blooms.list"}  →  {"id": "1", "ok": true, "result": {...}}
 */
export const SPRIGCAST_DEFAULT_URL = 'ws://127.0.0.1:4455/sprigcast';
/** SprigCast uses its saved port (4455), or the next free one from 4456 to 4460 when OBS already holds 4455. */
export const SPRIGCAST_PORTS: readonly number[] = [4455, 4456, 4457, 4458, 4459, 4460];
/** Store plugins SprigCast's own effects need, as SprigCast names them. */
const BLOOM_EVENTS = new Set(['bloom.shown', 'blooms.changed', 'garden.changed']);
const OUTPUT_EVENTS = new Set(['stream.changed', 'record.changed']);
const MAXIMUM_SOURCES = 300;
/** SprigCast's usual canvases (its API does not tell their size yet). */
const SPRIGCAST_CANVAS: Readonly<Record<string, { readonly width: number; readonly height: number }>> = { horizontal: { width: 1920, height: 1080 }, vertical: { width: 1080, height: 1920 } };

export type SprigCastStreamSignal = 'connected' | 'stream-state-changed';
export const SPRIGCAST_EFFECTS = ['blackout', 'pixelate', 'barrel-roll'] as const;
export type SprigCastEffect = typeof SPRIGCAST_EFFECTS[number];
/** A SprigCast error answer. not_found ones also say what was missing (bloom, source, filter...) and its name. */
export class SprigCastApiError extends Error { public constructor(public readonly code: string, message: string, public readonly what = '', public readonly missingName = '') { super(message); this.name = 'SprigCastApiError'; } }
/** What a SprigCast says it can do (app.info): its feature names (only ever added) and canvas sizes. Older ones list none. */
export interface SprigCastInfo { readonly version: string; readonly features: ReadonlySet<string>; readonly canvases: Readonly<Record<string, { readonly width: number; readonly height: number }>> }
const SPRIGCAST_PAIR_HELP = 'In SprigCast open Settings › Connections › Pair a device, then type the 6-digit code under Scene connections in StreamBridge.';

/** One open, welcomed socket per endpoint, shared by every client so status reads never open extra connections. */
const openSessions = new Map<string, SprigCastSession>();
/**
 * Requests made while no watcher socket is open share one socket per endpoint too, kept open instead of a new
 * connection for every few requests (SprigCast's log showed StreamBridge connecting and leaving every few seconds).
 * It closes after this long without a request, or when SprigCast closes it.
 */
const requestSessions = new Map<string, Promise<SprigCastSession>>();
const REQUEST_SESSION_IDLE_MS = 5 * 60_000;
/** How often the kept-open socket is pinged; no pong by the next ping closes it, and the watcher reconnects. */
const SPRIGCAST_HEARTBEAT_MS = 30_000;
/** The name SprigCast's log and Connections list show for StreamBridge's sockets. */
export const SPRIGCAST_CLIENT_NAME = 'StreamBridge';
/** Sent on every socket, so SprigCast's "app connected" log line names StreamBridge too (it comes before the greeting). */
const SPRIGCAST_CLIENT_HEADERS = Object.freeze({ 'User-Agent': SPRIGCAST_CLIENT_NAME });
/** True when StreamBridge already holds an open socket to SprigCast at this address. */
/** The watcher's open socket for this address (saved or moved), which requests share when there is one. */
function watcherSession(url: string): SprigCastSession | undefined {
  const own = openSessions.get(url); if (own?.open() === true) return own;
  const live = movedUrls.get(url) ?? url;
  return [...openSessions.values()].find((session) => session.open() && session.url === live);
}
export function sprigcastSessionOpen(url: string): boolean {
  if (openSessions.get(url)?.open() === true) return true;
  return [...openSessions.values(), ...requestSessionsOpen.values()].some((session) => session.open() && session.url === url);
}
const requestSessionsOpen = new Map<string, SprigCastSession>();
const streamListeners = new Map<string, Set<(signal: SprigCastStreamSignal) => void>>();
/** Single SprigCast events other parts of StreamBridge follow (TikTok LIVE automation): countdowns and Break & End Guard. */
export const SPRIGCAST_APP_EVENTS: readonly string[] = Object.freeze(['countdown.done', 'break.started', 'break.ended']);
const appEventListeners = new Set<(name: string, data: Record<string, unknown>) => void>();
/** Hears SPRIGCAST_APP_EVENTS from any SprigCast StreamBridge watches. Older SprigCast without them just never sends them. */
export function onSprigCastAppEvent(listener: (name: string, data: Record<string, unknown>) => void): () => void {
  appEventListeners.add(listener); return () => { appEventListeners.delete(listener); };
}

/**
 * Closes the kept-open request connections to SprigCast. StreamBridge calls this when it stops: an open connection
 * kept the process alive after shutdown (until the 5-minute idle close), so an update's "stop StreamBridge" step
 * timed out and the install was cancelled.
 */
export function closeSprigCastRequestSessions(): void {
  for (const session of requestSessionsOpen.values()) session.close('StreamBridge stopping');
  requestSessionsOpen.clear(); requestSessions.clear();
}

export class SprigCastDirectSceneClient {
  private infoCache: Promise<SprigCastInfo> | undefined;
  public constructor(private readonly url = SPRIGCAST_DEFAULT_URL, private readonly password = '', private readonly timeoutMs = 4_000, private readonly connectionId = url, private readonly connectionName = 'SprigCast (direct)', private readonly confirmationMs = 120_000) {}

  /** The horizontal blooms by name, and the one on air there (the vertical twin follows it). */
  public async getSceneList(): Promise<DirectSceneSnapshot> {
    return parseSprigCastBlooms(await this.request('blooms.list'), this.connectionId, this.connectionName);
  }

  /** The blooms in tidy groups for scene pickers (main blooms first, then each section A to Z, no sprigs or separators). */
  public async getSceneCatalog(): Promise<DirectSceneSnapshot> {
    const snapshot = await this.getSceneList();
    const sprigs = record(await this.request('sprigs.list').catch(() => ({})))['sprigs'];
    const sprigNames = (Array.isArray(sprigs) ? sprigs : []).map((sprig) => string(record(sprig)['name']).trim()).filter((name) => name !== '');
    const groups = groupScenes(snapshot.scenes, sprigNames);
    // Separators and sprigs aren't blooms to switch to, so the catalog lists only the grouped blooms.
    return { ...snapshot, scenes: groups.flatMap((group) => group.scenes), groups };
  }

  public async isStreaming(): Promise<boolean> { return record(await this.request('stream.status'))['on'] === true; }
  /**
   * The platforms SprigCast is really sending to right now, from stream.status (each place's service and whether it is
   * on), with places in a test mode (Twitch bandwidth test: viewers never see it) listed apart under testOnly.
   * Undefined on a SprigCast whose places don't say their service, so the caller keeps its own list.
   */
  public async sendingPlatforms(): Promise<SprigCastSendingPlatforms | undefined> {
    return sendingPlatformsFrom(await this.request('stream.status'), await this.request('places.list').catch(() => ({})));
  }
  /**
   * Live viewers per platform from SprigCast's `viewers.counts` (YouTube across all its broadcasts, Twitch, Kick),
   * answered from a cache SprigCast refreshes about once a minute. Only platforms SprigCast is live on are listed; a
   * number is null until its first read lands. Falls back to `youtube.viewers` on a SprigCast that only has that, and
   * is undefined on one that has neither.
   */
  public async viewerCounts(): Promise<Readonly<Record<string, number | null>> | undefined> {
    const features = (await this.info()).features;
    if (!features.has('viewers.counts')) {
      if (!features.has('youtube.viewers')) return undefined;
      const youtube = await this.youtubeViewers();
      return youtube === undefined ? {} : { youtube };
    }
    let answer: Record<string, unknown>;
    try { answer = record(await this.request('viewers.counts')); }
    catch (error) { if (error instanceof SprigCastApiError) return undefined; throw error; }
    const counts: Record<string, number | null> = {};
    for (const [platform, value] of Object.entries(record(answer['platforms']))) {
      const entry = record(value);
      if (entry['live'] !== true || !/^[a-z][a-z0-9-]{1,30}$/u.test(platform)) continue;
      const viewers = entry['viewers'];
      counts[platform] = typeof viewers === 'number' && Number.isInteger(viewers) && viewers >= 0 ? viewers : null;
    }
    return counts;
  }

  /**
   * Gives SprigCast's Live count plugin a platform it doesn't read itself (Facebook from StreamBridge's Page
   * connection, TikTok from TikFinity); a count below 0 removes it. It must be sent again at least every 3 minutes.
   * false when this SprigCast has no Live count plugin.
   */
  public async setLiveCount(platform: string, viewers: number): Promise<boolean> {
    try { await this.request('livecount.set', { platform, viewers }); return true; }
    catch (error) { if (error instanceof SprigCastApiError) return false; throw error; }
  }

  /**
   * Live YouTube viewers across SprigCast's YouTube broadcasts (its `youtube.viewers`, answered from a cache it
   * refreshes about once a minute). undefined when not live on YouTube or SprigCast is too old to have the request;
   * null while live before the first count has arrived.
   */
  public async youtubeViewers(): Promise<number | null | undefined> {
    if (!(await this.info()).features.has('youtube.viewers')) return undefined;
    let answer: Record<string, unknown>;
    try { answer = record(await this.request('youtube.viewers')); }
    catch (error) { if (error instanceof SprigCastApiError) return undefined; throw error; }
    if (answer['live'] !== true) return undefined;
    const viewers = answer['viewers'];
    return typeof viewers === 'number' && Number.isInteger(viewers) && viewers >= 0 ? viewers : null;
  }
  /** A paused recording still counts as recording. */
  public async isRecording(): Promise<boolean> { const status = record(await this.request('record.status')); return status['on'] === true || status['paused'] === true; }
  /** Streaming or recording. */
  public async isBusy(): Promise<boolean> { return (await this.isStreaming()) || (await this.isRecording()); }

  /** Puts a bloom on air in both shapes. */
  public async showScene(sceneName: string): Promise<void> { await this.request('bloom.show', { bloom: sceneName }); }

  public async switchScene(sceneName: string): Promise<void> { await this.showScene(sceneName); }

  /** Turns one filter on a source on or off (SprigCast's `filter.set`). */
  public async setFilter(sourceName: string, filterName: string, enabled: boolean): Promise<void> { await this.request('filter.set', { source: sourceName, filter: filterName, on: enabled }); }

  /** Ends the stream when it is live. */
  public async stopStreaming(): Promise<void> { if (await this.isStreaming()) await this.request('stream.stop'); }

  /**
   * SprigCast's own screen effects, its built-in filters Curtain (blackout), Mosaic (pixelate) and Spin (barrel roll).
   * (An older SprigCast had them as the store plugins Hide it and Barrel Roll; the actions are the same.)
   * They always go through the effect requests, which change the target on the horizontal AND the vertical canvas.
   * (filter.set only changes one canvas's placement, so it is never used for these.) A source is changed everywhere
   * it shows; a sprig is changed in the bloom on air (Curtain and Mosaic need a bloom for sprigs; Spin spins it everywhere).
   */
  public async runEffect(effect: SprigCastEffect, target: string, seconds: number): Promise<void> {
    const wait = Math.max(1, Math.min(600, Math.round(seconds)));
    const name = target.trim();
    const sources = await this.listSources();
    const sprig = await this.isSprig(name) && !sources.includes(name);
    if (effect === 'barrel-roll') await effectNeeded(this.request('roll.spin', { ...(sprig ? { sprig: name } : { source: name }), seconds: wait }), 'barrel-roll');
    else {
      let where: Record<string, unknown> = { source: name };
      if (sprig) {
        const bloom = (await this.getSceneList()).currentScene;
        if (bloom === undefined) throw new Error(`SprigCast has no bloom on air, so it can't find the sprig "${name}".`);
        where = { sprig: name, in: bloom };
      }
      await effectNeeded(this.request(effect === 'blackout' ? 'hide.blackout' : 'hide.pixelate', { ...where, seconds: wait }), effect);
    }
    // A setup imported from OBS often has a separate copy for the vertical canvas, named "<name> (Vertical)". The viewer
    // paid for the effect on both streams, so its vertical twin gets it too (best effort: the main one already ran).
    for (const twin of await this.verticalTwins(name, sprig, sources)) {
      const request = effect === 'barrel-roll' ? this.request('roll.spin', { source: twin, seconds: wait }) : this.request(effect === 'blackout' ? 'hide.blackout' : 'hide.pixelate', { source: twin, seconds: wait });
      await request.catch(() => undefined);
    }
  }

  /** The "(Vertical)" copies of a source, or of the sources inside a sprig, that exist as their own sources. */
  private async verticalTwins(name: string, sprig: boolean, sources: readonly string[]): Promise<readonly string[]> {
    let inside: readonly string[] = [name];
    if (sprig) {
      try {
        const shapes = record(record(await this.request('items.list', { sprig: name }))['shapes']);
        inside = Object.values(shapes).flatMap((items): unknown[] => (Array.isArray(items) ? (items as unknown[]) : [])).map(record).filter((item) => item['sprig'] !== true).map((item) => string(item['name']).trim()).filter((item) => item !== '');
      } catch { return []; }
    }
    const twins = inside.map((item) => `${item} (Vertical)`).filter((item) => sources.includes(item));
    return [...new Set(twins)];
  }

  /**
   * Is the source (or sprig) there, and can this SprigCast do the effect? Newer SprigCast has Curtain, Mosaic and Spin
   * built in; an older one lists the Hide it or Barrel Roll store plugin instead, and needs updating if it isn't added.
   */
  public async checkEffect(kind: StreamingEffectKind, target: string, filterName: string): Promise<StreamingEffectCheck> {
    const sources = await this.listSources();
    const isSource = sources.includes(target.trim());
    if (!isSource && !(kind !== 'filter' && await this.isSprig(target))) return { status: 'needs-setup', detail: `SprigCast has no ${kind === 'filter' ? 'source' : 'source or sprig'} called "${target}".`, canCreate: false };
    if (kind === 'filter') return { status: 'unchecked', detail: `"${target}" is there. Check that it has a filter called "${filterName}".`, canCreate: false };
    const filter = SPRIGCAST_EFFECT_FILTERS[kind];
    let plugins: unknown;
    try { plugins = record(await this.request('plugins.list'))['plugins']; }
    catch { return { status: 'unchecked', detail: `"${target}" is there. SprigCast's ${filter} filter does this effect.`, canCreate: false }; }
    const wanted = kind === 'barrel-roll' ? /roll/iu : /hide/iu;
    const found = (Array.isArray(plugins) ? plugins : []).map(record).find((entry) => wanted.test(`${string(entry['id'])} ${string(entry['name'])}`));
    // An older SprigCast lists its store plugin for this (enabled false while not added). A newer one has none: it's built in.
    // No filter fallback: a filter only changes one canvas, and the effect must show on both.
    if (found !== undefined && found['enabled'] === false) return { status: 'needs-setup', detail: `Update SprigCast to the newest version, which has the ${filter} filter built in.`, canCreate: false };
    return { status: 'ready', detail: `"${target}" is there, and SprigCast's ${filter} filter does this effect.`, canCreate: false };
  }

  /** app.info, read once per client: features and canvas sizes (empty for a SprigCast from before 0.2.0). */
  public async info(): Promise<SprigCastInfo> {
    this.infoCache ??= (async () => {
      const answer = record(await this.request('app.info').catch(() => ({})));
      const canvases: Record<string, { width: number; height: number }> = {};
      for (const canvas of Array.isArray(answer['canvases']) ? answer['canvases'].map(record) : []) {
        const width = Number(canvas['width']); const height = Number(canvas['height']);
        if (string(canvas['id']) !== '' && width > 0 && height > 0) canvases[string(canvas['id'])] = { width, height };
      }
      return { version: string(answer['version']), features: new Set(Array.isArray(answer['features']) ? answer['features'].map(string) : []), canvases };
    })();
    return await this.infoCache;
  }

  /** Nothing to set up by hand in SprigCast: its built-in Curtain, Mosaic and Spin filters do the effects on both canvases. */
  public async createEffect(kind: StreamingEffectKind): Promise<void> {
    throw new Error(kind === 'filter' ? 'Add the filter to the source in SprigCast, name it exactly like the Filter box, and turn it off.' : `Nothing to add: SprigCast's built-in ${SPRIGCAST_EFFECT_FILTERS[kind]} filter does this on the horizontal and vertical canvas. If this SprigCast is older, update it to the newest version.`);
  }

  private async isSprig(name: string): Promise<boolean> {
    const sprigs = record(await this.request('sprigs.list'))['sprigs'];
    return (Array.isArray(sprigs) ? sprigs : []).some((sprig) => string(record(sprig)['name']).trim() === name.trim());
  }

  /** Switches on SprigCast Camera (its virtual camera) when it is off. True when it is on afterwards. */
  public async ensureVirtualCamera(): Promise<boolean> {
    if (record(await this.request('camera.status'))['on'] === true) return true;
    return record(await this.request('camera.set', { on: true }))['on'] === true;
  }

  /**
   * A PNG written to this path by StreamBridge (SprigCast is asked not to save its own copy, so its Snap plugin does
   * not print a polaroid for it). With no name: what is on air (`vertical` pictures the vertical canvas). With a name:
   * just that source, such as a camera, or (named "scene") that bloom.
   */
  public async saveScreenshot(imageFilePath: string, sourceName?: string, vertical = false, named: 'source' | 'scene' = 'source'): Promise<void> {
    const name = sourceName?.trim() ?? '';
    const shape = vertical ? 'vertical' : 'horizontal';
    const key = named === 'scene' ? 'bloom' : 'source';
    const answer = record(await this.request('screenshot.take', { shape, save: false, data: true, ...(name === '' ? {} : { [key]: name }) }));
    const shots = Array.isArray(answer['shots']) ? answer['shots'].map(record) : [];
    // A SprigCast from before one-source pictures ignores the name and pictures the whole screen: never pass that off as the source.
    if (name !== '' && !shots.some((entry) => entry[key] !== undefined)) throw new Error(`This SprigCast pictures what is on air only. Update SprigCast to picture one ${named === 'scene' ? 'bloom' : 'source'}.`);
    const shot = name !== '' ? shots[0] ?? {} : shots.find((entry) => entry['shape'] === shape) ?? shots[0] ?? {};
    const png = string(shot['png']);
    if (png === '') throw new Error(`SprigCast sent no picture${vertical && name === '' ? ' (is the vertical canvas turned on?)' : ''}.`);
    await mkdir(dirname(imageFilePath), { recursive: true });
    await writeFile(imageFilePath, Buffer.from(png, 'base64'));
  }

  /** Every bloom's name (for choosing what a screenshot captures). */
  public async listScenes(): Promise<readonly string[]> { return (await this.getSceneList()).scenes; }

  /**
   * "Add all": puts StreamBridge's overlays into a bloom as SprigCast Web page sources, making the bloom when it is
   * missing. A source whose name is already used is left alone, or with shareExisting also shown in this bloom (the
   * same source, so its settings stay shared). Placement follows the same layout as in OBS, on each canvas.
   */
  public async addBrowserSources(sceneName: string, sources: readonly ObsBrowserSourceRequest[], shareExisting = false): Promise<ObsBrowserSourceResult> {
    const blooms = (await this.getSceneList()).scenes;
    const sceneCreated = !blooms.includes(sceneName);
    if (sceneCreated) await this.request('bloom.new', { name: sceneName });
    const listed = record(await this.request('sources.list'))['sources'];
    const existing = new Set((Array.isArray(listed) ? listed : []).map((source) => string(record(source)['name']).trim()));
    const inBloom = new Set<string>();
    if (shareExisting && !sceneCreated) {
      const shapes = record(record(await this.request('items.list', { bloom: sceneName }))['shapes']);
      for (const items of Object.values(shapes)) for (const item of Array.isArray(items) ? items : []) inBloom.add(string(record(item)['name']).trim());
    }
    const added: string[] = []; const skipped: string[] = []; const shared: string[] = [];
    const info = await this.info();
    const stretch = info.features.has('item.scale_xy');
    // item.add always adds another copy, so it runs once per source and bloom (the in-bloom check above covers re-runs).
    const put = async (source: ObsBrowserSourceRequest): Promise<void> => {
      const answer = record(await this.request('item.add', { source: source.name, bloom: sceneName }));
      if (source.placement === undefined) return;
      const item = string(answer['item']) || source.name;
      const shapes = Array.isArray(answer['shapes']) ? answer['shapes'].map(string) : ['horizontal'];
      for (const shape of shapes) {
        const canvas = info.canvases[shape] ?? SPRIGCAST_CANVAS[shape]; if (canvas === undefined) continue;
        const spot = placementTransform(source.placement, source, canvas);
        const size = (value: number): number => Math.max(0.01, Math.min(100, value));
        // A full-canvas overlay stretches each way when SprigCast can; older ones size it evenly.
        const scale = stretch && spot.scaleX !== spot.scaleY ? { scale_x: size(spot.scaleX), scale_y: size(spot.scaleY) } : { scale: size(spot.scaleX) };
        await this.request('item.place', { item, bloom: sceneName, shape, x: spot.positionX, y: spot.positionY, ...scale });
      }
    };
    for (const source of sources) {
      if (existing.has(source.name)) {
        if (shareExisting && !inBloom.has(source.name)) { await put(source); inBloom.add(source.name); shared.push(source.name); }
        else skipped.push(source.name);
        continue;
      }
      await this.request('source.new', { name: source.name, kind: 'browser', settings: { url: source.url, width: source.width, height: source.height, keep_running: true } });
      await put(source);
      existing.add(source.name); added.push(source.name);
    }
    return { sceneName, sceneCreated, added, skipped, ...(shareExisting ? { shared } : {}) };
  }

  /** Removes the named blooms when they exist. Their sources stay while other blooms use them. */
  public async removeScenes(sceneNames: readonly string[]): Promise<{ readonly removed: readonly string[]; readonly missing: readonly string[] }> {
    const blooms = new Set((await this.getSceneList()).scenes);
    const removed: string[] = []; const missing: string[] = [];
    for (const name of sceneNames) {
      if (!blooms.has(name)) { missing.push(name); continue; }
      await this.request('bloom.remove', { bloom: name }); removed.push(name);
    }
    return { removed, missing };
  }

  /** Every source's name. */
  public async listSources(): Promise<readonly string[]> {
    const sources = record(await this.request('sources.list'))['sources'];
    return (Array.isArray(sources) ? sources : []).map((source) => string(record(source)['name']).trim()).filter((name) => name !== '').slice(0, MAXIMUM_SOURCES);
  }

  /** Lets the StreamBridge overlays that are safe to pause sleep while hidden (SprigCast's "Keep running when hidden" off). */
  public async pauseHiddenOverlaySources(): Promise<ObsPowerSavingResult> { return await this.setKeepRunning(false); }
  /** Undoes Save power: those overlays keep running while hidden again. */
  public async resumeHiddenOverlaySources(): Promise<ObsPowerSavingResult> { return await this.setKeepRunning(true); }

  /** Every Web page source and the page it shows, read-only (the readiness check counts StreamBridge overlays from it). */
  public async browserSources(): Promise<readonly { readonly name: string; readonly url: string }[]> {
    const sources = record(await this.request('sources.list'))['sources'];
    const pages = (Array.isArray(sources) ? sources : []).map(record).filter((source) => source['kind'] === 'browser').slice(0, MAXIMUM_SOURCES);
    const found: { name: string; url: string }[] = [];
    for (const page of pages) {
      const id = string(page['id']); const name = string(page['name']);
      found.push({ name, url: string(record(record(await this.request('source.get', { source: id || name }))['settings'])['url']) });
    }
    return found;
  }

  /**
   * Switches "Keep running when hidden" on for the StreamBridge pages that must not be closed while off screen
   * (alerts, chat, clips, Raid Scout, sounds, countdowns with a sound cue). Only ever turns the flag on, never off,
   * and never touches other pages. SprigCast closes idle pages without it.
   */
  public async keepAlwaysRunningPagesOn(): Promise<{ readonly changed: readonly string[]; readonly already: readonly string[] }> {
    const sources = record(await this.request('sources.list'))['sources'];
    const pages = (Array.isArray(sources) ? sources : []).map(record).filter((source) => source['kind'] === 'browser').slice(0, MAXIMUM_SOURCES);
    const changed: string[] = []; const already: string[] = [];
    for (const page of pages) {
      const id = string(page['id']); const name = string(page['name']);
      const settings = record(record(await this.request('source.get', { source: id || name }))['settings']);
      if (!alwaysRunningOverlayUrl(string(settings['url']))) continue;
      if (settings['keep_running'] === true) { already.push(name); continue; }
      await this.request('source.set', { source: id || name, settings: { keep_running: true } });
      changed.push(name);
    }
    return { changed, already };
  }

  private async setKeepRunning(keepRunning: boolean): Promise<ObsPowerSavingResult> {
    const sources = record(await this.request('sources.list'))['sources'];
    const pages = (Array.isArray(sources) ? sources : []).map(record).filter((source) => source['kind'] === 'browser').slice(0, MAXIMUM_SOURCES);
    const changed: string[] = []; const already: string[] = []; let keptRunning = 0;
    for (const page of pages) {
      const id = string(page['id']); const name = string(page['name']);
      const settings = record(record(await this.request('source.get', { source: id || name }))['settings']);
      if (!pausableOverlayUrl(string(settings['url']))) { keptRunning += 1; continue; }
      if ((settings['keep_running'] === true) === keepRunning) { already.push(name); continue; }
      await this.request('source.set', { source: id || name, settings: { keep_running: keepRunning } });
      changed.push(name);
    }
    return { changed, already, keptRunning };
  }

  public onStreamStateSignal(listener: (signal: SprigCastStreamSignal) => void): () => void {
    const listeners = streamListeners.get(this.url) ?? new Set(); listeners.add(listener); streamListeners.set(this.url, listeners);
    return () => { listeners.delete(listener); if (listeners.size === 0 && streamListeners.get(this.url) === listeners) streamListeners.delete(this.url); };
  }

  /**
   * Each live place (platform) with its reconnect state, for the warning when one platform keeps dropping. Read from
   * place.changed events (feature events.place_changed), else from stream.status on the already-open socket; never
   * opens a connection. Undefined while none is open or when this SprigCast doesn't report place states.
   */
  public async getStreamingOutputs(): Promise<readonly ObsStreamOutputSample[] | undefined> {
    const shared = watcherSession(this.url); if (shared === undefined) return undefined;
    const now = Date.now(); const places = placeStates(this.url);
    if (!(await this.info()).features.has('events.place_changed') || places.size === 0) {
      const status = record(await shared.ask('stream.status', {}, AbortSignal.timeout(this.timeoutMs)));
      const listed = (Array.isArray(status['places']) ? status['places'] : []).map(record);
      if (!listed.some((place) => typeof place['state'] === 'string')) return undefined;
      for (const place of listed) notePlaceChange(places, { place: place['id'] ?? place['place'], name: place['fullName'] ?? place['name'], state: place['state'], reconnects: place['reconnects'] }, now);
    }
    return [...places.values()].filter((place) => place.state === 'live' || place.state === 'reconnecting')
      .map((place) => ({ name: place.name, reconnecting: place.state === 'reconnecting', durationMs: Math.max(0, now - place.liveSince) }));
  }

  public hasOpenSession(): boolean { return openSessions.get(this.url)?.open() === true; }

  /** Keeps one socket open, calls onChange (debounced) when a bloom goes on air or the bloom list changes. */
  public async watchChanges(onChange: () => void, signal: AbortSignal): Promise<void> {
    let timer: NodeJS.Timeout | undefined; let confirmation: NodeJS.Timeout | undefined; let outputQueued = false;
    // The plugin group carries the app events on every SprigCast; asking for them by name only works on newer builds.
    const session = await this.openSession(['bloom', 'output', 'garden', 'plugin'], AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]));
    const places = placeStates(this.url); places.clear();
    const stopEvents = session.onEvent((name, data) => {
      // One place (platform) dropped, retries or came back: kept for the stream health warning, no request needed.
      if (name === 'place.changed') { notePlaceChange(places, data); return; }
      if (SPRIGCAST_APP_EVENTS.includes(name)) { for (const listener of [...appEventListeners]) { try { listener(name, data); } catch { /* A listener must not break the socket. */ } } return; }
      // SprigCast is closing or restarting its API: drop this socket now; the watcher reconnects and reads connection.json again.
      if (name === 'app.closing') { movedUrls.delete(this.url); session.close('SprigCast is closing'); return; }
      // One look at the stream state per group of events: a batch with stream.changed and record.changed asks once.
      if (OUTPUT_EVENTS.has(name)) { if (!outputQueued) { outputQueued = true; queueMicrotask(() => { outputQueued = false; notify(this.url, 'stream-state-changed'); }); } return; }
      if (!BLOOM_EVENTS.has(name)) return;
      if (timer !== undefined) clearTimeout(timer); timer = setTimeout(onChange, 100); timer.unref();
    });
    try {
      openSessions.set(this.url, session);
      // Requests now go over this socket, so a request socket to the same SprigCast closes once its last answer is in:
      // SprigCast sees one connection from StreamBridge, not two.
      for (const other of requestSessionsOpen.values()) if (other.url === session.url) other.retire();
      notify(this.url, 'connected');
      // SprigCast closes pages that sit off screen; the ones that must keep running get the flag on each connect.
      void this.keepAlwaysRunningPagesOn().catch(() => { /* Older SprigCast or a page it refuses: the pages still work, they may just be reopened. */ });
      // Events drive the scene list; this slow look only covers a missed event.
      confirmation = setInterval(onChange, this.confirmationMs); confirmation.unref();
      // A WebSocket ping on the same socket notices a dead connection without asking SprigCast anything.
      session.startHeartbeat(SPRIGCAST_HEARTBEAT_MS);
      await session.closed(signal);
    } finally {
      if (confirmation !== undefined) clearInterval(confirmation); if (timer !== undefined) clearTimeout(timer); stopEvents();
      if (openSessions.get(this.url) === session) openSessions.delete(this.url);
      places.clear();
      session.close('Scene subscription stopped');
    }
  }

  /**
   * Opens a socket at the saved address, or where SprigCast moved to (4455 ↔ 4456 when OBS starts or stops)
   * when its connection file can't be read. The new address is remembered until SprigCast moves again.
   */
  private async openSession(events: readonly string[] | 'none', signal: AbortSignal): Promise<SprigCastSession> {
    const remembered = movedUrls.get(this.url) ?? this.url;
    try { return await SprigCastSession.open(remembered, this.password, events, signal); }
    catch (error) {
      if (!(error instanceof Error) || sprigcastConnectMessage(error.message, remembered) === error.message || signal.aborted) throw error;
      const found = await findSprigCastUrl(this.url, undefined);
      if (found === remembered) throw error;
      const session = await SprigCastSession.open(found, this.password, events, signal);
      movedUrls.set(this.url, found);
      return session;
    }
  }

  /** One action, on the watcher's socket when one is open, else on one kept-open request socket for this address. */
  public async request(action: string, fields: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const shared = watcherSession(this.url);
    if (shared !== undefined) return await shared.ask(action, fields, deadline);
    const session = await this.requestSession(deadline);
    session.touch();
    return await session.ask(action, fields, deadline);
  }

  private async requestSession(deadline: AbortSignal): Promise<SprigCastSession> {
    const key = `${this.url}\u0000${this.password}`;
    const existing = requestSessions.get(key);
    if (existing !== undefined) {
      const session = await existing.catch(() => undefined);
      if (session?.open() === true) return session;
      if (requestSessions.get(key) === existing) requestSessions.delete(key);
    }
    const opening = this.openSession('none', deadline);
    requestSessions.set(key, opening);
    try {
      const session = await opening;
      requestSessionsOpen.set(key, session);
      session.closeWhenIdle(REQUEST_SESSION_IDLE_MS, () => {
        if (requestSessions.get(key) === opening) requestSessions.delete(key);
        if (requestSessionsOpen.get(key) === session) requestSessionsOpen.delete(key);
      });
      return session;
    } catch (error) {
      if (requestSessions.get(key) === opening) requestSessions.delete(key);
      throw error;
    }
  }
}

/** A welcomed socket to SprigCast's own API. */
class SprigCastSession {
  private nextId = 1;
  private readonly pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private readonly eventListeners = new Set<(name: string, data: Record<string, unknown>) => void>();

  private idleTimer: NodeJS.Timeout | undefined;
  private idleMs = 0;
  private onIdleClose: (() => void) | undefined;

  /** The SprigCast API version this socket speaks: 1 when SprigCast offers it (hello.apis), else 0. */
  private constructor(private readonly socket: WebSocket, public readonly url: string, public readonly api: SprigCastApiVersion = 0) {
    socket.on('message', (raw) => this.receive(raw));
    socket.once('close', () => {
      for (const waiter of this.pending.values()) waiter.reject(new Error('SprigCast closed the connection.')); this.pending.clear();
      if (this.idleTimer !== undefined) clearTimeout(this.idleTimer); this.onIdleClose?.(); this.onIdleClose = undefined;
    });
  }

  /** Closes the socket after idleMs without a request (touch), and calls onClose whenever it closes. */
  public closeWhenIdle(idleMs: number, onClose: () => void): void { this.idleMs = idleMs; this.onIdleClose = onClose; this.touch(); }

  private heartbeat: NodeJS.Timeout | undefined;
  /** WebSocket pings on this socket; a missing pong by the next ping ends it so the watcher reconnects. */
  public startHeartbeat(intervalMs: number): void {
    let answered = true;
    this.socket.on('pong', () => { answered = true; });
    this.heartbeat = setInterval(() => {
      if (!this.open()) return;
      if (!answered) { this.socket.terminate(); return; }
      answered = false; try { this.socket.ping(); } catch { /* The close event follows. */ }
    }, intervalMs);
    this.heartbeat.unref();
    this.socket.once('close', () => { if (this.heartbeat !== undefined) clearInterval(this.heartbeat); });
  }

  /** Closes as soon as no request waits for an answer (another socket to the same SprigCast took over). */
  public retire(): void { if (this.pending.size === 0) { this.close('Using the scene connection'); return; } this.idleMs = 250; this.touch(); }

  public touch(): void {
    if (this.idleMs <= 0) return;
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { if (this.pending.size > 0) { this.touch(); return; } this.close('Idle'); }, this.idleMs);
    this.idleTimer.unref();
  }

  public static async open(url: string, password: string, events: readonly string[] | 'none', signal: AbortSignal): Promise<SprigCastSession> {
    const socket = new WebSocket(url, { maxPayload: 32 * 1024 * 1024, headers: SPRIGCAST_CLIENT_HEADERS });
    socket.on('error', () => { /* Errors surface through the handshake or the close event; an unheard one would crash the Bridge. */ });
    try {
      const hello = record((await nextMessage(socket, signal, (value) => 'hello' in value))['hello']);
      if (hello['app'] !== 'SprigCast') throw new Error('This port is not SprigCast\'s own API. Use the address ending in /sprigcast.');
      const auth = hello['auth'];
      const api = sprigcastApiOffered(hello);
      const greeting: Record<string, unknown> = { ...(api === 1 ? { api: 1 } : {}), events, name: SPRIGCAST_CLIENT_NAME };
      if (isRecord(auth)) {
        if (password === '') throw new Error(`SprigCast has a password, so StreamBridge needs to be paired. ${SPRIGCAST_PAIR_HELP}`);
        greeting['auth'] = sprigcastAuthentication(password, string(auth['salt']), string(auth['challenge']));
      }
      const welcome = nextMessage(socket, signal, (value) => 'welcome' in value);
      socket.send(JSON.stringify(greeting));
      await welcome;
      return new SprigCastSession(socket, url, api);
    } catch (error) {
      if (socket.readyState < WebSocket.CLOSING) socket.terminate();
      if (error instanceof Error && /\(4009/u.test(error.message)) throw new Error(`SprigCast turned down StreamBridge's key (4009). If StreamBridge is missing from SprigCast's Paired Devices under Settings › Connections, pair again: ${SPRIGCAST_PAIR_HELP}`, { cause: error });
      throw error;
    }
  }

  public open(): boolean { return this.socket.readyState === WebSocket.OPEN; }

  public onEvent(listener: (name: string, data: Record<string, unknown>) => void): () => void { this.eventListeners.add(listener); return () => { this.eventListeners.delete(listener); }; }

  public async ask(action: string, fields: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<unknown> {
    if (!this.open()) throw new Error('SprigCast closed the connection.');
    const id = `sb-${String(this.nextId++)}`;
    return await new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => { this.pending.delete(id); reject(new Error(`SprigCast did not answer ${action} in time.`)); };
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, { resolve: (value) => { signal.removeEventListener('abort', onAbort); resolve(value); }, reject: (error) => { signal.removeEventListener('abort', onAbort); reject(error); } });
      this.socket.send(JSON.stringify(sprigcastRequest(this.api, id, action, fields)));
    });
  }

  public async closed(signal: AbortSignal): Promise<void> {
    if (!this.open()) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => { this.socket.off('close', onClose); this.socket.off('error', onError); signal.removeEventListener('abort', onAbort); };
      const onClose = (): void => { cleanup(); resolve(); }; const onError = (error: Error): void => { cleanup(); reject(error); }; const onAbort = (): void => { cleanup(); resolve(); };
      this.socket.once('close', onClose); this.socket.once('error', onError); signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  public close(reason: string): void { if (this.socket.readyState < WebSocket.CLOSING) this.socket.close(1000, reason); }

  private receive(raw: WebSocket.RawData): void {
    let value: unknown; try { value = JSON.parse(rawText(raw)); } catch { return; }
    // While live, SprigCast groups events (about 10 a second). A group may come as several messages in a row, as one
    // JSON array, or as {"events": [...]} / {"batch": [...]}; each item is handled in order, like a single message.
    for (const item of sprigcastMessages(value)) this.receiveOne(item);
  }

  private receiveOne(value: Record<string, unknown>): void {
    if (typeof value['event'] === 'string') {
      // API 1 events carry their fields in data, camelCase: read them like API 0's flat ones.
      const event = this.api === 1 && isRecord(value['data']) ? { ...record(sprigcastSnakeAnswer(value['data'])), event: value['event'] } : value;
      for (const listener of [...this.eventListeners]) { try { listener(value['event'], event); } catch { /* A listener must not break the socket. */ } }
      return;
    }
    const id = value['id']; if (typeof id !== 'string') return;
    const waiter = this.pending.get(id); if (waiter === undefined) return; this.pending.delete(id);
    if (value['ok'] === true) { waiter.resolve(this.api === 1 ? sprigcastSnakeAnswer(value['result'] ?? {}) : value['result'] ?? {}); return; }
    const error = record(value['error']);
    waiter.reject(new SprigCastApiError(string(error['code']) || 'failed', `SprigCast: ${string(error['message']) || 'the action failed.'}`, string(error['what']), string(error['name'])));
  }
}

export type SprigCastApiVersion = 0 | 1;

/** API 1 when SprigCast's hello lists it in apis; an older SprigCast (no apis) is spoken to in API 0. */
export function sprigcastApiOffered(hello: Record<string, unknown>): SprigCastApiVersion {
  return Array.isArray(hello['apis']) && (hello['apis'] as unknown[]).includes(1) ? 1 : 0;
}

/**
 * One request as the connection's API spells it. API 0 is flat ({id, do, ...fields}). API 1 puts the fields under
 * data, and a step list ("steps") goes top level with each step's fields under its own data, plus oneStep / dryRun.
 */
export function sprigcastRequest(api: SprigCastApiVersion, id: string, action: string, fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  if (api === 0) return { ...fields, id, do: action };
  if (action !== 'steps') return { id, do: action, data: fields };
  const { steps, one_step: oneStep, dry_run: dryRun, ...rest } = fields;
  const list = (Array.isArray(steps) ? steps : []).map((step) => {
    const { do: stepAction, id: stepId, ...stepFields } = record(step);
    return { ...(stepId === undefined ? {} : { id: stepId }), do: stepAction, data: stepFields };
  });
  return { ...rest, id, steps: list, ...(oneStep === undefined ? {} : { oneStep }), ...(dryRun === undefined ? {} : { dryRun }) };
}

/** API 1 answers and events name these fields in camelCase; StreamBridge reads the API 0 names. */
const SPRIGCAST_SNAKE_NAMES: Readonly<Record<string, string>> = Object.freeze({
  scaleX: 'scale_x', scaleY: 'scale_y', onAir: 'on_air', dryRun: 'dry_run', oneStep: 'one_step', sameOnBothCanvases: 'same_on_both_canvases',
  sourceSize: 'source_size', aName: 'a_name', aIn: 'a_in', bName: 'b_name', bIn: 'b_in', sourcesRemoved: 'sources_removed',
  unmatchedChoices: 'unmatched_choices', bandwidthTest: 'bandwidth_test',
});
/** What SprigCast never renames: a source's own settings and plugin data. */
const SPRIGCAST_KEEP_INSIDE = new Set(['settings', 'data', 'defaults']);

/**
 * An API 1 answer with its camelCase names back in API 0 spelling, so every reader works on either API. A bloom
 * list's onAir (the shapes a bloom is on air in) has the same name in both APIs and stays as it is.
 */
export function sprigcastSnakeAnswer(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sprigcastSnakeAnswer(item));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const name = key === 'onAir' && Array.isArray(item) ? key : SPRIGCAST_SNAKE_NAMES[key] ?? key;
    out[name] = SPRIGCAST_KEEP_INSIDE.has(key) ? item : sprigcastSnakeAnswer(item);
  }
  return out;
}

export function parseSprigCastBlooms(input: unknown, connectionId = SPRIGCAST_DEFAULT_URL, connectionName = 'SprigCast (direct)'): DirectSceneSnapshot {
  const blooms = (Array.isArray(record(input)['blooms']) ? record(input)['blooms'] as unknown[] : []).map(record);
  const scenes = blooms.map((bloom) => string(bloom['name']).trim()).filter((name) => name !== '');
  const onAir = blooms.find((bloom) => Array.isArray(bloom['onAir']) && (bloom['onAir'] as unknown[]).includes('horizontal'))
    ?? blooms.find((bloom) => Array.isArray(bloom['onAir']) && (bloom['onAir'] as unknown[]).length > 0);
  const currentScene = onAir === undefined ? '' : string(onAir['name']).trim();
  return { connectionId, connectionName, scenes, ...(currentScene === '' ? {} : { currentScene }) };
}

/**
 * True when SprigCast's own API says hello at this address. Read-only: the socket closes right after the
 * greeting, before any password is sent. OBS on the same port answers differently, so it never counts.
 */
export async function sprigcastAnswers(url: string, timeoutMs = 1_500): Promise<boolean> {
  // A socket StreamBridge already holds there proves it, without another connect and leave in SprigCast's log.
  if (sprigcastSessionOpen(url)) return true;
  const socket = new WebSocket(url, { maxPayload: 64 * 1024, headers: SPRIGCAST_CLIENT_HEADERS });
  socket.on('error', () => { /* A refused or closed port just means "not here". */ });
  try { return record((await nextMessage(socket, AbortSignal.timeout(timeoutMs), (value) => 'hello' in value))['hello'])['app'] === 'SprigCast'; }
  catch { return false; }
  finally { if (socket.readyState < WebSocket.CLOSING) socket.terminate(); }
}

/**
 * The address where SprigCast's own API answers right now. Uses connection.json when SprigCast wrote one;
 * otherwise keeps the typed address when SprigCast answers there, else tries its usual ports (4455 to 4460).
 * Answers the typed address unchanged when nothing answers, so the error names what the creator typed.
 */
export async function findSprigCastUrl(url: string, file: SprigCastConnectionFile | undefined, answers: (url: string) => Promise<boolean> = sprigcastAnswers): Promise<string> {
  if (file !== undefined) return sprigcastLiveUrl(url, file);
  let parsed: URL; try { parsed = new URL(url); } catch { return url; }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return url;
  if (await answers(url)) return url;
  for (const port of SPRIGCAST_PORTS) {
    const candidate = new URL(url); candidate.port = String(port); candidate.pathname = '/sprigcast';
    const href = candidate.href.replace(/\/$/u, '');
    if (href !== url && await answers(href)) return href;
  }
  return url;
}

/** Plain words for a SprigCast socket that never opened (refused, timed out), instead of "connect ECONNREFUSED…". */
export function sprigcastConnectMessage(message: string, url: string): string {
  if (!/ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|timed out|aborted/iu.test(message)) return message;
  return `SprigCast isn't answering at ${url}. Check that SprigCast is open and that Settings › Connections › Let other apps control SprigCast is on, then use the address SprigCast shows there (for example ws://127.0.0.1:4456/sprigcast).`;
}

/**
 * Pairs StreamBridge with SprigCast using the 6-digit code from SprigCast's Settings › Connections › Pair a device.
 * Answers the key to save (encrypted) and send later exactly like a password. Never asks for SprigCast's password.
 */
export async function sprigcastPair(url: string, code: string, name = 'StreamBridge', timeoutMs = 8_000): Promise<string> {
  if (!/^\d{6}$/u.test(code.trim())) throw new Error('Type the 6-digit code SprigCast shows under Settings › Connections › Pair a device.');
  const socket = new WebSocket(url, { maxPayload: 64 * 1024, headers: SPRIGCAST_CLIENT_HEADERS });
  socket.on('error', () => { /* Surfaces through the handshake. */ });
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const hello = record((await nextMessage(socket, signal, (value) => 'hello' in value))['hello']);
    if (hello['app'] !== 'SprigCast') throw new Error('This port is not SprigCast\'s own API. Use the address ending in /sprigcast.');
    const paired = nextMessage(socket, signal, (value) => 'paired' in value);
    socket.send(JSON.stringify({ pair: code.trim(), name, events: 'none' }));
    const key = string(record((await paired)['paired'])['key']);
    if (key === '') throw new Error('SprigCast did not send a pairing key.');
    return key;
  } catch (error) {
    if (error instanceof Error && /\(4011/u.test(error.message)) throw new Error('SprigCast did not accept that code. It lasts 2 minutes, and after 5 wrong codes pairing locks for a minute. Make a new code and try again.', { cause: error });
    if (error instanceof Error) throw new Error(sprigcastConnectMessage(error.message, url), { cause: error });
    throw error;
  } finally { if (socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Paired'); }
}

/** SprigCast's connection.json (%APPDATA%\\SprigCast): where its API listens right now. Never holds a password or key. */
export interface SprigCastConnectionFile { readonly port: number; readonly path: string; readonly passwordSet: boolean; readonly pid: number }
export function parseSprigCastConnectionFile(text: string, alive: (pid: number) => boolean): SprigCastConnectionFile | undefined {
  // Windows tools often save JSON with a byte-order mark, which JSON.parse refuses.
  let value: unknown; try { value = JSON.parse(text.replace(/^\uFEFF/u, '')); } catch { return undefined; }
  const file = record(value); const port = Number(file['port']); const pid = Number(file['pid']);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  // The file can outlive a crash, so it only counts while SprigCast's process is still running.
  if (Number.isInteger(pid) && pid > 0 && !alive(pid)) return undefined;
  return { port, path: string(file['path']) || '/sprigcast', passwordSet: file['passwordSet'] === true, pid };
}
/** The saved SprigCast address with the port SprigCast reports now (it moves to 4456 when OBS holds 4455). */
export function sprigcastLiveUrl(url: string, file: SprigCastConnectionFile | undefined): string {
  if (file === undefined) return url;
  try { const parsed = new URL(url); if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return url; parsed.port = String(file.port); parsed.pathname = file.path; return parsed.href.replace(/\/$/u, ''); }
  catch { return url; }
}

/** Same answer as obs-websocket's: base64(sha256(base64(sha256(password + salt)) + challenge)). */
export function sprigcastAuthentication(password: string, salt: string, challenge: string): string {
  if (salt === '' || challenge === '') throw new Error('SprigCast sent an incomplete password challenge.');
  const secret = createHash('sha256').update(password + salt).digest('base64');
  return createHash('sha256').update(secret + challenge).digest('base64');
}

/** What SprigCast sends to now: platforms viewers can watch, and platforms only reached in a test mode. */
export interface SprigCastSendingPlatforms { readonly platforms: readonly string[]; readonly testOnly: readonly string[] }

/**
 * Reads stream.status (and places.list for each place's test mode) into the platforms really live. A place is a
 * platform only while on (sending now); a Twitch place in bandwidth test reaches Twitch but no viewer, so it counts
 * under testOnly. Undefined when the places don't name their service (an older SprigCast).
 */
export function sendingPlatformsFrom(status: unknown, list: unknown): SprigCastSendingPlatforms | undefined {
  const places = record(status)['places'];
  if (!Array.isArray(places)) return undefined;
  const rows = places.map(record);
  if (rows.length > 0 && !rows.some((place) => typeof place['service'] === 'string')) return undefined;
  const testIds = new Set((Array.isArray(record(list)['places']) ? record(list)['places'] as unknown[] : []).map(record)
    .filter((place) => place['bandwidth_test'] === true).map((place) => string(place['id'])));
  const live = new Set<string>(); const test = new Set<string>();
  for (const place of rows) {
    const service = string(place['service']).trim().toLowerCase();
    if (place['on'] !== true || service === '') continue;
    (testIds.has(string(place['id'])) ? test : live).add(service);
  }
  return { platforms: [...live], testOnly: [...test].filter((platform) => !live.has(platform)) };
}

/**
 * The turned-on platforms that count as live, given what SprigCast sends to: only those it really sends to, or 'test'
 * when it only sends in a test mode. Without an answer (another app, an older SprigCast) or with no place on yet,
 * every turned-on platform counts, as before.
 */
export function livePlatformsFrom(turnedOn: readonly string[], sending: SprigCastSendingPlatforms | undefined): readonly string[] | 'test' {
  if (sending === undefined) return turnedOn;
  if (sending.platforms.length === 0) return sending.testOnly.length > 0 ? 'test' : turnedOn;
  return turnedOn.filter((platform) => sending.platforms.includes(platform));
}

/** Saved address → where SprigCast answered instead, found when the saved one stopped answering. */
const movedUrls = new Map<string, string>();

/** What StreamBridge knows of each SprigCast place (platform output), per address, from place.changed or stream.status. */
export interface PlaceState { name: string; state: string; reconnects: number; liveSince: number }
const placeStatesByUrl = new Map<string, Map<string, PlaceState>>();
function placeStates(url: string): Map<string, PlaceState> {
  let places = placeStatesByUrl.get(url); if (places === undefined) { places = new Map(); placeStatesByUrl.set(url, places); } return places;
}
/** A place's news: a drop (or a retry) starts its connection time again, which is how the health warning counts drops. */
export function notePlaceChange(places: Map<string, PlaceState>, data: Readonly<Record<string, unknown>>, now = Date.now()): void {
  const id = string(data['place']); if (id === '') return;
  const state = string(data['state']); const reconnects = Number(data['reconnects']) || 0;
  const before = places.get(id);
  if (state === 'stopped') { places.delete(id); return; }
  const restarted = before === undefined || data['dropped'] === true || reconnects > before.reconnects || (before.state !== 'live' && state === 'live');
  places.set(id, { name: string(data['name']) || before?.name || id, state: state || before?.state || 'live', reconnects, liveSince: restarted ? now : before.liveSince });
}

function notify(url: string, signal: SprigCastStreamSignal): void {
  for (const listener of [...(streamListeners.get(url) ?? [])]) { try { listener(signal); } catch { /* Listener failures must not break the shared socket. */ } }
}

async function nextMessage(socket: WebSocket, signal: AbortSignal, match: (value: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  if (signal.aborted) throw new Error('SprigCast did not answer in time.');
  return await new Promise<Record<string, unknown>>((resolve, reject) => {
    const cleanup = (): void => { socket.off('message', onMessage); socket.off('error', onError); socket.off('close', onClose); signal.removeEventListener('abort', onAbort); };
    const onError = (error: Error): void => { cleanup(); reject(error); };
    const onClose = (code: number, reason: Buffer): void => { cleanup(); reject(new Error(`SprigCast closed the connection (${String(code)}${reason.length > 0 ? `: ${reason.toString('utf8')}` : ''}).`)); };
    const onAbort = (): void => { cleanup(); reject(new Error('SprigCast did not answer in time.')); };
    const onMessage = (raw: WebSocket.RawData): void => { try { const value = JSON.parse(rawText(raw)) as unknown; if (isRecord(value) && match(value)) { cleanup(); resolve(value); } } catch { /* Ignore malformed messages. */ } };
    socket.on('message', onMessage); socket.once('error', onError); socket.once('close', onClose); signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * The messages inside one SprigCast text: itself, the items of a JSON array, or the items of {"events": [...]} or
 * {"batch": [...]} (an event group sent at once). Anything that isn't an object is skipped. At most 500 per text.
 */
export function sprigcastMessages(value: unknown): Record<string, unknown>[] {
  const items: unknown[] = Array.isArray(value) ? value
    : isRecord(value) && !('event' in value) && !('id' in value) && Array.isArray(value['events']) ? value['events'] as unknown[]
      : isRecord(value) && !('event' in value) && !('id' in value) && Array.isArray(value['batch']) ? value['batch'] as unknown[]
        : [value];
  return items.filter(isRecord).slice(0, 500);
}

function rawText(raw: WebSocket.RawData): string { return Array.isArray(raw) ? Buffer.concat(raw).toString('utf8') : Buffer.isBuffer(raw) ? raw.toString('utf8') : Buffer.from(raw).toString('utf8'); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function record(value: unknown): Record<string, unknown> { return isRecord(value) ? value : {}; }
function string(value: unknown): string { return typeof value === 'string' ? value : ''; }

/** A SprigCast effect that needs a store plugin: say which one and where to add it, instead of a bare plugin_missing. */
/** The SprigCast filter that does each built-in screen effect. */
const SPRIGCAST_EFFECT_FILTERS: Readonly<Record<'blackout' | 'pixelate' | 'barrel-roll', string>> = { blackout: 'Curtain', pixelate: 'Mosaic', 'barrel-roll': 'Spin' };

/** An older SprigCast without the built-in filter (and without the old plugin that did it) is asked to update. */
async function effectNeeded(work: Promise<unknown>, effect: 'blackout' | 'pixelate' | 'barrel-roll'): Promise<void> {
  try { await work; } catch (error) {
    if (!(error instanceof SprigCastApiError) || (error.code !== 'plugin_missing' && error.code !== 'unknown_action')) throw error;
    throw new SprigCastApiError(error.code, `This SprigCast can't do ${SPRIGCAST_EFFECT_FILTERS[effect]} yet. Update SprigCast to the newest version, which has the ${SPRIGCAST_EFFECT_FILTERS[effect]} filter built in.`, error.what, error.missingName);
  }
}

