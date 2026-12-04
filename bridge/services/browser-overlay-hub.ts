import type { OverlayRehearsalReport } from './dress-rehearsal.js';
import { isIgnoredBotAction } from '../core/automated-senders.js';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, Server } from 'node:http';
import { dirname } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { NormalizedEvent } from '../../schemas/event.js';
import type { BrowserOverlayConfig } from '../../schemas/config.js';
import { BROWSER_OVERLAY_CONTRACT_VERSION, projectBrowserOverlayEvents, projectEmoteWallTrigger, type EmoteWallTrigger } from '../core/browser-overlay.js';
import type { Logger } from './logger.js';
import type { AddOnOverlayLifecycleV2, AddOnOverlayPresentationLaneV2, AddOnOverlayPublishOptionsV2 } from '../contracts/v2/addon-capability.js';
import { MAIN_FEATURE_PRESENTATION_POLICY } from '../core/main-feature-registry.js';
export { MAIN_FEATURE_PRESENTATION_POLICY } from '../core/main-feature-registry.js';

const MODULE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;
const PLAYBACK_ID = /^[A-Za-z0-9._:-]{1,100}$/u;
const RENDERER_ID = /^[A-Za-z0-9._:-]{1,100}$/u;
const LIFECYCLE_PHASES = new Set<AddOnOverlayLifecycleV2['phase']>(['loading', 'started', 'heartbeat', 'ended', 'stopped', 'failed', 'timeout']);
const DEFAULT_MEDIA_REPLAY_TTL_MS = 600_000;
const MIN_MEDIA_REPLAY_TTL_MS = 120_000;
const MAX_MEDIA_REPLAY_TTL_MS = 7_200_000;
const MEDIA_START_RETRY_MS = 2_000;
const MAXIMUM_PRESENTATION_DURATION_MS = 3_600_000;
const HOST_VISIBILITY_TTL_MS = 180_000;

interface ActiveMediaMessage {
  readonly playbackId: string;
  readonly message: string;
  readonly expiresAt: number;
}

interface QueuedPresentation {
  readonly owner: string;
  readonly topic: string;
  readonly lane: 'foreground';
  readonly queuedAt: number;
  readonly durationMs: number;
  readonly playbackId?: string;
  readonly dispatch: () => void;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

interface OverlayHostVisibility {
  readonly rendererId: string;
  readonly host: 'obs' | 'browser';
  readonly surface: string;
  readonly moduleId?: string;
  readonly visible: boolean;
  readonly active?: boolean;
  readonly scene?: string;
  readonly reportedAt: string;
}

class OverlayPresentationCancelledError extends Error {}

export interface ClipVideoRouter {
  claims(moduleId: string, payload: Readonly<Record<string, unknown>>): boolean;
  /** SprigCast can't play a Twitch clip embed: the page shows the clip's still picture instead. */
  stillOnly?(moduleId: string, payload: Readonly<Record<string, unknown>>): boolean;
  play(moduleId: string, play: Readonly<{ playbackId: string; url: string; embedUrl?: string; muted: boolean; volume: number; durationMs?: number }>): void;
  stop(moduleId: string): void;
  /** Mutes or unmutes the clip that is playing now (only that playback). */
  setMuted?(moduleId: string, playbackId: string, muted: boolean): void;
}

export class BrowserOverlayHub {
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 1_048_576 });
  private attachedServer: Server | undefined;
  private published = 0;
  private addOnPublished = 0;
  private addOnLifecycleReports = 0;
  private liveCaptionsPublished = 0;
  private readonly lifecycleListeners = new Map<string, Set<(event: AddOnOverlayLifecycleV2) => void>>();
  private readonly addOnSubscriptions = new Map<WebSocket, Map<string, Set<string>>>();
  private readonly hostVisibility = new Map<WebSocket, Map<string, OverlayHostVisibility>>();
  private readonly pendingDrops = new Map<string, NodeJS.Timeout>();
  /** Called when an overlay that was showing in OBS disconnects and does not come back within a minute. */
  public onOverlayDropped: ((label: string) => void) | undefined;
  public overlayDropGraceMs = 60_000;
  private readonly activePlaybackIds = new Map<string, Map<string, number>>();
  private readonly activeMediaMessages = new Map<string, Map<string, ActiveMediaMessage>>();
  private readonly startedPlaybackIds = new Map<string, Set<string>>();
  private readonly playbackOwners = new Map<string, Map<string, string>>();
  private readonly retainedLabelMessages = new Map<string, string>();
  private readonly retainedTrackerMessages = new Map<string, string>();
  /** The last on-screen timer per extension (Stream Launch Countdown, Ad Break Companion, ...), so a reloaded browser source shows it again. */
  private readonly retainedTimerMessages = new Map<string, string>();
  private readonly retainedTemplatePreviews = new Map<string, string>();
  private retainedCaptionPreview: string | undefined;
  private retainedViewerCounts: string | undefined;
  private retainedAlertPreview: string | undefined;
  private readonly retainedChatPreviews = new Map<string, string>();
  private readonly presentationQueue: QueuedPresentation[] = [];
  private readonly livePlatforms = new Set<string>();
  private offlineResetIssued = false;
  private activePresentation: QueuedPresentation | undefined;
  private presentationTimer: NodeJS.Timeout | undefined;
  private readonly mediaStartRetryTimer: NodeJS.Timeout;
  private readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (request.url !== '/overlay/events' || !isLoopback(request.socket.remoteAddress) || !isTrustedOverlayOrigin(request)) { socket.destroy(); return; }
    this.sockets.handleUpgrade(request, socket, head, (client) => this.sockets.emit('connection', client, request));
  };

  public constructor(private readonly logger: Logger, private readonly config: BrowserOverlayConfig) {
    this.sockets.on('connection', (socket) => {
      this.addOnSubscriptions.set(socket, new Map());
      this.hostVisibility.set(socket, new Map());
      socket.send(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'hub.ready', emittedAt: new Date().toISOString() }));
      this.replayActiveMedia(socket);
      this.replayRetainedLabels(socket);
      for (const message of this.retainedTemplatePreviews.values()) socket.send(message);
      if (this.retainedCaptionPreview !== undefined) socket.send(this.retainedCaptionPreview);
      if (this.retainedViewerCounts !== undefined) socket.send(this.retainedViewerCounts);
      if (this.retainedAlertPreview !== undefined) socket.send(this.retainedAlertPreview);
      for (const message of this.retainedChatPreviews.values()) socket.send(message);
      this.logger.info('Browser overlay client connected', { clients: this.sockets.clients.size });
      socket.on('close', () => { this.watchForDrop(this.hostVisibility.get(socket)); this.addOnSubscriptions.delete(socket); this.hostVisibility.delete(socket); this.logger.info('Browser overlay client disconnected', { clients: this.sockets.clients.size }); });
      socket.on('message', (data) => this.receiveClientMessage(rawDataText(data), socket));
    });
    this.mediaStartRetryTimer = setInterval(() => this.replayUnstartedMedia(), MEDIA_START_RETRY_MS);
    this.mediaStartRetryTimer.unref();
  }

  public attach(server: Server): void {
    if (this.attachedServer === server) return;
    if (this.attachedServer !== undefined) throw new Error('Browser overlay hub is already attached');
    this.attachedServer = server;
    server.on('upgrade', this.upgrade);
  }

  public publish(event: NormalizedEvent): void {
    if (!event.metadata.simulated && event.eventType === 'stream.online') {
      this.clearAlertPreview();
      this.clearChatPreviews();
      if (this.retainedCaptionPreview !== undefined) this.clearLiveCaptions('stream-online');
      for (const moduleId of this.retainedTemplatePreviews.keys()) {
        this.broadcast(JSON.stringify({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId, topic: `${moduleId}.preview.hide`, emittedAt: new Date().toISOString(), payload: { force: true } }));
        this.retainedLabelMessages.delete(moduleId);
      }
      this.retainedTemplatePreviews.clear();
      this.livePlatforms.add(event.platform); this.offlineResetIssued = false;
    }
    else if (!event.metadata.simulated && event.eventType === 'stream.offline') {
      this.livePlatforms.delete(event.platform);
      if (this.livePlatforms.size === 0 && !this.offlineResetIssued) {
        this.offlineResetIssued = true; this.resetSurfaces('stream-offline');
      }
    }
    if (!this.config.enabled || (!this.config.showSimulated && event.metadata.simulated) || (!this.config.showBots && event.eventType === 'chat.message' && event.user?.actorType === 'bot')) return;
    if (event.eventType === 'chat.message' && ignoredChatActor(event, this.config.chat.ignoredNames)) return;
    if (isIgnoredBotAction(event)) return;
    const overlayEvents = projectBrowserOverlayEvents(event, this.config);
    for (const overlayEvent of overlayEvents) {
      const message = JSON.stringify(overlayEvent);
      if (overlayEvent.kind === 'alert.show') {
        this.clearAlertPreview();
        void this.enqueuePresentation('core.alerts', 'alert.show', overlayEvent.payload.display.durationMs, () => this.broadcast(message)).catch((error: unknown) => this.logger.warn('Overlay alert presentation was dropped', { error }));
      } else this.broadcast(message);
    }
    if (overlayEvents.length > 0) this.published += 1;
    const emoteWallTrigger = projectEmoteWallTrigger(event);
    if (emoteWallTrigger !== undefined) this.publishEmoteWallTrigger(emoteWallTrigger);
  }

  /** Emote Wall event effects (explosion, rain, fireworks). Each wall decides from its own URL what to play. */
  private watchForDrop(reports: Map<string, OverlayHostVisibility> | undefined): void {
    if (reports === undefined || this.onOverlayDropped === undefined) return;
    for (const report of reports.values()) {
      // Only a source that was on screen in OBS: one OBS shut down while hidden (Save power) is not a drop.
      if (report.host !== 'obs' || !report.visible) continue;
      const label = report.moduleId ?? report.surface;
      if (this.pendingDrops.has(label)) continue;
      const timer = setTimeout(() => { this.pendingDrops.delete(label); this.onOverlayDropped?.(label); }, this.overlayDropGraceMs);
      timer.unref(); this.pendingDrops.set(label, timer);
    }
  }

  public publishEmoteWallTrigger(trigger: EmoteWallTrigger & { readonly test?: 'explosion' | 'rain' | 'fireworks' }): void {
    if (!this.config.enabled) return;
    // The channel's own emotes ride along, so a wall that has not seen a chat emote yet still throws real ones.
    const channelEmotes = this.emoteWallPool?.() ?? [];
    this.broadcast(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'emote-wall.event', emittedAt: new Date().toISOString(), payload: channelEmotes.length > 0 ? { ...trigger, channelEmotes } : trigger }));
  }

  // When each extension's overlay last connected. A source OBS shuts down while its scene is hidden is not
  // connected right now, but it has been, so the pre-stream check can tell it apart from one never added.
  private readonly addOnSeenAt = new Map<string, number>();
  private seenFile: string | undefined;
  public rememberSeenOverlays(file: string): void {
    this.seenFile = file;
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      if (saved !== null && typeof saved === 'object') for (const [moduleId, at] of Object.entries(saved)) if (typeof at === 'number' && Number.isFinite(at) && !this.addOnSeenAt.has(moduleId)) this.addOnSeenAt.set(moduleId, at);
    } catch { /* First run, or an unreadable file: start empty. */ }
  }
  private noteAddOnSeen(moduleId: string): void {
    const now = Date.now(); const previous = this.addOnSeenAt.get(moduleId) ?? 0;
    this.addOnSeenAt.set(moduleId, now);
    // Saved at most hourly per extension: the check only needs the day, not the second.
    if (this.seenFile === undefined || now - previous < 60 * 60_000) return;
    const file = this.seenFile;
    void mkdir(dirname(file), { recursive: true }).then(() => writeFile(file, JSON.stringify(Object.fromEntries(this.addOnSeenAt)), 'utf8')).catch((error: unknown) => this.logger.debug('Overlay last-seen times were not saved', { error }));
  }

  private emoteWallPool: (() => readonly string[]) | undefined;
  public setEmoteWallPool(source: () => readonly string[]): void { this.emoteWallPool = source; }

  /** `immediate` shows a test alert at once: cheers and gift subscriptions otherwise wait a few seconds to be combined. */
  public publishPreview(event: NormalizedEvent, override: BrowserOverlayConfig, templatePreview = false, options?: { readonly immediate?: boolean }): number {
    const previewEvent: NormalizedEvent = { ...event, metadata: { ...event.metadata, simulated: true, bridgeSequence: event.metadata.bridgeSequence ?? Number.MAX_SAFE_INTEGER } };
    const projected = projectBrowserOverlayEvents(previewEvent, { ...override, showSimulated: true, chat: { ...override.chat, events: { ...override.chat.events, enabled: false } } });
    const overlayEvents = options?.immediate === true ? projected.map((overlayEvent) => (overlayEvent.kind === 'alert.show' && overlayEvent.payload.display.aggregation !== undefined
      ? { ...overlayEvent, payload: { ...overlayEvent.payload, display: withoutAggregation(overlayEvent.payload.display) } } : overlayEvent)) : projected;
    for (const overlayEvent of overlayEvents) {
      const message = JSON.stringify(templatePreview && (overlayEvent.kind === 'alert.show' || overlayEvent.kind === 'chat.add') ? { ...overlayEvent, payload: { ...overlayEvent.payload, templatePreview: true } } : overlayEvent);
      if (templatePreview && overlayEvent.kind === 'alert.show') this.retainedAlertPreview = message;
      if (templatePreview && overlayEvent.kind === 'chat.add') this.retainedChatPreviews.set(overlayEvent.payload.platform, message);
      this.broadcast(message);
    }
    if (overlayEvents.length > 0) this.published += 1;
    return overlayEvents.length;
  }

  public clearAlertPreview(): void {
    if (this.retainedAlertPreview === undefined) return;
    this.retainedAlertPreview = undefined;
    this.broadcast(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'alert.preview.clear' }));
  }

  public clearChatPreviews(): void {
    if (this.retainedChatPreviews.size === 0) return;
    this.retainedChatPreviews.clear();
    this.broadcast(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'chat.preview.clear' }));
  }

  private clipVideo: ClipVideoRouter | undefined;
  /** Clips that play in a SprigCast video source (SprigCast's Web pages can't play H.264); the page then draws only the frame. */
  public useClipVideo(router: ClipVideoRouter): void { this.clipVideo = router; }

  /** How a clip in a SprigCast video source is doing, for the clip pages (they report the playback's lifecycle). */
  public publishClipVideoState(moduleId: string, playbackId: string, state: 'playing' | 'ended' | 'failed', detail: Readonly<{ durationMs?: number; error?: string }> = {}): void {
    if (!MODULE_ID.test(moduleId) || !PLAYBACK_ID.test(playbackId)) return;
    this.broadcast(JSON.stringify({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId, topic: `${moduleId}.media.external`, emittedAt: new Date().toISOString(), payload: { playbackId, state, ...detail } }));
  }

  public publishAddOn(moduleId: string, topic: string, payload: Readonly<Record<string, unknown>>, options?: AddOnOverlayPublishOptionsV2): Promise<void> {
    if (!this.config.enabled) throw new Error('Browser overlays are disabled.');
    let playbackId: string | undefined;
    if (topic === `${moduleId}.media.play`) {
      playbackId = payload['playbackId'] as string | undefined;
      if (typeof playbackId !== 'string' || !PLAYBACK_ID.test(playbackId)) throw new Error('Add-on media playback requires a valid playbackId.');
      if (payload['templatePreview'] !== true && this.clipVideo?.claims(moduleId, payload) === true) {
        payload = { ...payload, externalVideo: 'sprigcast' };
        this.clipVideo.play(moduleId, { playbackId, url: typeof payload['url'] === 'string' ? payload['url'] : '', ...(typeof payload['embedUrl'] === 'string' ? { embedUrl: payload['embedUrl'] } : {}), muted: payload['muted'] === true, volume: typeof payload['volume'] === 'number' && Number.isFinite(payload['volume']) ? Math.max(0, Math.min(1, payload['volume'])) : 1, ...(typeof payload['durationMs'] === 'number' ? { durationMs: payload['durationMs'] } : {}) });
      } else {
        this.clipVideo?.stop(moduleId);
        if (payload['templatePreview'] !== true && this.clipVideo?.stillOnly?.(moduleId, payload) === true) payload = { ...payload, stillOnly: true };
      }
    } else if (topic === `${moduleId}.media.mute`) {
      // The playing clip follows a scene change (muted on Starting Soon, sound on Be Right Back); pages get the same topic.
      if (typeof payload['playbackId'] === 'string' && typeof payload['muted'] === 'boolean') this.clipVideo?.setMuted?.(moduleId, payload['playbackId'], payload['muted']);
    } else if (topic === `${moduleId}.media.stop`) {
      this.clipVideo?.stop(moduleId);
      this.activePlaybackIds.delete(moduleId);
      this.activeMediaMessages.delete(moduleId);
      this.startedPlaybackIds.delete(moduleId);
      this.playbackOwners.delete(moduleId);
    }
    const message = JSON.stringify({
      contractVersion: 'thsv-addon-overlay-v1',
      kind: 'addon.publish',
      moduleId,
      topic,
      emittedAt: new Date().toISOString(),
      payload,
    });
    const dispatch = (): void => {
      if (playbackId !== undefined) {
        const now = Date.now(); const active = this.activePlaybackIds.get(moduleId) ?? new Map<string, number>();
        this.pruneActiveMedia(now);
        if (active.size >= 50 && !active.has(playbackId)) throw new Error('Add-on media playback has too many unresolved lifecycle IDs.');
        active.set(playbackId, now); this.activePlaybackIds.set(moduleId, active); this.startedPlaybackIds.get(moduleId)?.delete(playbackId);
        const messages = this.activeMediaMessages.get(moduleId) ?? new Map<string, ActiveMediaMessage>();
        messages.set(playbackId, { playbackId, message, expiresAt: now + mediaReplayTtl(payload['durationMs']) }); this.activeMediaMessages.set(moduleId, messages);
      }
      // A template preview (a Wizard Preview button or an overlay test) is retained on its own until it is hidden; it must
      // not replace the real label, tracker or timer snapshot that a reloaded page gets back.
      const templatePreview = payload['templatePreview'] === true;
      if (!templatePreview && topic === `${moduleId}.labels.update`) {
        if (!this.retainedLabelMessages.has(moduleId) && this.retainedLabelMessages.size >= 200) throw new Error('Too many add-on label snapshots are retained.');
        this.retainedLabelMessages.set(moduleId, message);
      }
      // Always-on panels (the Streamer Punishments tracker, goal bars, the scoreboard, the clock, reward timers, the
      // Chat First card) come back when OBS reloads the browser source.
      if ([`${moduleId}.goals.hide`, `${moduleId}.scoreboard.hide`, `${moduleId}.clock.hide`, `${moduleId}.timers.hide`, `${moduleId}.firsts.hide`, `${moduleId}.bingo.hide`, `${moduleId}.critters.hide`].includes(topic)) this.retainedTrackerMessages.delete(moduleId);
      if (!templatePreview && [`${moduleId}.tracker.update`, `${moduleId}.goals.update`, `${moduleId}.scoreboard.update`, `${moduleId}.clock.update`, `${moduleId}.timers.update`, `${moduleId}.firsts.update`, `${moduleId}.bingo.update`, `${moduleId}.critters.update`].includes(topic)) {
        if (!this.retainedTrackerMessages.has(moduleId) && this.retainedTrackerMessages.size >= 200) throw new Error('Too many add-on tracker snapshots are retained.');
        this.retainedTrackerMessages.set(moduleId, message);
      }
      // A timer card (for example the Stream Launch Countdown waiting for live) comes back when the browser source reloads,
      // such as after a scene collection or SprigCast garden switch. It stays until the extension hides it.
      if (topic === `${moduleId}.timer.hide`) this.retainedTimerMessages.delete(moduleId);
      if (!templatePreview && topic === `${moduleId}.timer.update`) {
        if (!this.retainedTimerMessages.has(moduleId) && this.retainedTimerMessages.size >= 200) throw new Error('Too many add-on timer snapshots are retained.');
        this.retainedTimerMessages.set(moduleId, message);
      }
      this.broadcast(message); this.addOnPublished += 1;
    };
    // A module event handler owns a short-lived capability grant. Holding this promise until
    // every earlier card finishes can outlive that grant and make later settlement/state work
    // fail even though the presentation was accepted correctly. Resolve on bounded queue
    // acceptance; dispatch failures are host-owned and remain visible in the bridge log.
    if (payload['templatePreview'] === true || topic === `${moduleId}.preview.hide`) {
      if (topic === `${moduleId}.preview.hide`) {
        this.retainedTemplatePreviews.delete(moduleId);
        // The page hides every panel on preview.hide, so the real tracker, timer and labels come back right after it.
        const restore = [this.retainedLabelMessages.get(moduleId), this.retainedTrackerMessages.get(moduleId), this.retainedTimerMessages.get(moduleId)].filter((item): item is string => item !== undefined);
        dispatch();
        for (const real of restore) this.broadcast(real);
        return Promise.resolve();
      } else {
        if (!this.retainedTemplatePreviews.has(moduleId) && this.retainedTemplatePreviews.size >= 200) throw new Error('Too many overlay templates are retained.');
        this.retainedTemplatePreviews.set(moduleId, message);
      }
      dispatch();
      return Promise.resolve();
    }
    if (isPresentationStopTopic(moduleId, topic)) { this.cancelPresentations(moduleId); dispatch(); return Promise.resolve(); }
    const lane = presentationLane(moduleId, topic, payload, options?.lane);
    if (lane !== 'foreground') { dispatch(); return Promise.resolve(); }
    const presentation = this.enqueuePresentation(moduleId, topic, presentationDuration(topic, payload, this.config.alertDurationMs), dispatch, playbackId);
    void presentation.catch((error: unknown) => {
      if (error instanceof OverlayPresentationCancelledError) {
        this.logger.debug('Queued add-on overlay presentation cancelled', { moduleId, topic, reason: error.message });
        return;
      }
      this.logger.warn('Queued add-on overlay presentation failed', { moduleId, topic, error });
    });
    return Promise.resolve();
  }

  public publishLiveCaption(payload: Readonly<Record<string, unknown>>): void {
    if (!this.config.enabled) throw new Error('Browser overlays are disabled.');
    const message = JSON.stringify({ contractVersion: 'thsv-live-captions-v1', kind: 'caption.show', emittedAt: new Date().toISOString(), payload });
    this.retainedCaptionPreview = payload['preview'] === true && payload['templatePreview'] === true ? message : undefined;
    this.broadcast(message);
    this.liveCaptionsPublished += 1;
  }

  /** Sends the latest live viewer counts. The last update is replayed to overlays that connect later. */
  public publishViewerCounts(payload: Readonly<Record<string, unknown>>): void {
    if (!this.config.enabled) throw new Error('Browser overlays are disabled.');
    this.retainedViewerCounts = JSON.stringify({ contractVersion: 'thsv-viewer-counts-v1', kind: 'viewers.update', emittedAt: new Date().toISOString(), payload });
    this.broadcast(this.retainedViewerCounts);
  }

  public clearLiveCaptions(reason: string): void {
    this.retainedCaptionPreview = undefined;
    this.broadcast(JSON.stringify({ contractVersion: 'thsv-live-captions-v1', kind: 'caption.clear', emittedAt: new Date().toISOString(), reason: reason.slice(0, 100) }));
  }

  public subscribeAddOnLifecycle(moduleId: string, listener: (event: AddOnOverlayLifecycleV2) => void): () => void {
    if (!MODULE_ID.test(moduleId)) throw new Error('Invalid add-on module ID for overlay lifecycle subscription.');
    const listeners = this.lifecycleListeners.get(moduleId) ?? new Set<(event: AddOnOverlayLifecycleV2) => void>();
    listeners.add(listener); this.lifecycleListeners.set(moduleId, listeners);
    return () => { listeners.delete(listener); if (listeners.size === 0) this.lifecycleListeners.delete(moduleId); };
  }

  /** A page's answer to a dress rehearsal test (it drew the test, or a check it ran on what it drew). */
  public onRehearsalReport(listener: (report: OverlayRehearsalReport) => void): () => void {
    this.rehearsalListeners.add(listener);
    return () => { this.rehearsalListeners.delete(listener); };
  }
  private readonly rehearsalListeners = new Set<(report: OverlayRehearsalReport) => void>();
  private receiveRehearsalReport(value: Readonly<Record<string, unknown>>): void {
    if (this.rehearsalListeners.size === 0) return;
    const moduleId = value['moduleId']; const rehearsalId = value['rehearsalId']; const phase = value['phase']; const host = value['host'];
    if (typeof moduleId !== 'string' || !MODULE_ID.test(moduleId) || typeof rehearsalId !== 'string' || !PLAYBACK_ID.test(rehearsalId)) return;
    if ((phase !== 'shown' && phase !== 'check') || (host !== 'obs' && host !== 'browser') || typeof value['visible'] !== 'boolean') return;
    const text = (name: string, maximum: number): string | undefined => { const candidate = value[name]; return typeof candidate === 'string' && candidate.length > 0 ? candidate.slice(0, maximum) : undefined; };
    const scene = text('scene', 200); const check = text('check', 40); const detail = text('detail', 200);
    const report: OverlayRehearsalReport = {
      moduleId, rehearsalId, phase, host, visible: value['visible'],
      ...(scene === undefined ? {} : { scene }), ...(check === undefined ? {} : { check }), ...(typeof value['ok'] === 'boolean' ? { ok: value['ok'] } : {}), ...(detail === undefined ? {} : { detail }),
    };
    for (const listener of this.rehearsalListeners) { try { listener(report); } catch (error) { this.logger.debug('Dress rehearsal listener failed', { error }); } }
  }

  public status(now = Date.now()): Readonly<Record<string, unknown>> {
    this.pruneHostVisibility(now);
    const addOnClients: Record<string, number> = {};
    for (const subscriptions of this.addOnSubscriptions.values()) {
      for (const [moduleId, renderers] of subscriptions) addOnClients[moduleId] = (addOnClients[moduleId] ?? 0) + renderers.size;
    }
    const visibility = [...this.hostVisibility.values()].flatMap((entries) => [...entries.values()]);
    return { enabled: this.config.enabled, clients: this.sockets.clients.size, addOnClients, addOnSeenAt: Object.fromEntries(this.addOnSeenAt), hostVisibility: { supported: visibility.some((entry) => entry.host === 'obs'), obsSources: visibility.filter((entry) => entry.host === 'obs'), visibleObsSources: visibility.filter((entry) => entry.host === 'obs' && entry.visible).length }, published: this.published, addOnPublished: this.addOnPublished, liveCaptionsPublished: this.liveCaptionsPublished, addOnLifecycleReports: this.addOnLifecycleReports, retainedLabelSnapshots: this.retainedLabelMessages.size, livePlatforms: [...this.livePlatforms], lifecycleSubscribers: [...this.lifecycleListeners.values()].reduce((total, listeners) => total + listeners.size, 0), presentationPolicy: MAIN_FEATURE_PRESENTATION_POLICY, presentationQueue: { active: this.activePresentation === undefined ? null : { owner: this.activePresentation.owner, topic: this.activePresentation.topic, lane: this.activePresentation.lane, durationMs: this.activePresentation.durationMs, queuedAt: new Date(this.activePresentation.queuedAt).toISOString() }, queued: this.presentationQueue.map((entry) => ({ owner: entry.owner, topic: entry.topic, lane: entry.lane, durationMs: entry.durationMs, queuedAt: new Date(entry.queuedAt).toISOString() })), gapMs: this.config.overlayGapMs } };
  }
  /** Is a page for this extension open now (in OBS, SprigCast or a browser)? */
  public addOnOverlayOpen(moduleId: string): boolean {
    for (const subscriptions of this.addOnSubscriptions.values()) if ((subscriptions.get(moduleId)?.size ?? 0) > 0) return true;
    return false;
  }

  public livePlatformList(): readonly string[] { return [...this.livePlatforms]; }

  public clientConfig(): BrowserOverlayConfig { return { ...this.config }; }

  /** Open overlays restyle straight away. A page that opens later reads the saved theme itself. */
  public publishOverlayTheme(theme: Readonly<Record<string, unknown>>): void {
    this.broadcast(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'overlay.theme', emittedAt: new Date().toISOString(), payload: theme }));
  }

  public recoverLiveSession(platforms: readonly string[]): void {
    this.livePlatforms.clear();
    for (const platform of platforms) if (/^[a-z][a-z0-9-]{1,30}$/u.test(platform)) this.livePlatforms.add(platform);
    this.offlineResetIssued = false;
  }

  public endRecoveredLiveSession(): void {
    this.livePlatforms.clear();
    if (this.offlineResetIssued) return;
    this.offlineResetIssued = true; this.resetSurfaces('stream-offline');
  }

  public stop(): void {
    clearInterval(this.mediaStartRetryTimer);
    if (this.attachedServer !== undefined) this.attachedServer.off('upgrade', this.upgrade);
    this.attachedServer = undefined;
    for (const socket of this.sockets.clients) socket.close(1001, 'Bridge stopping');
    this.sockets.close();
    this.lifecycleListeners.clear();
    this.addOnSubscriptions.clear();
    this.hostVisibility.clear();
    this.activePlaybackIds.clear();
    this.activeMediaMessages.clear();
    this.startedPlaybackIds.clear();
    this.playbackOwners.clear();
    this.retainedLabelMessages.clear();
    this.retainedTimerMessages.clear();
    this.retainedTemplatePreviews.clear();
    this.livePlatforms.clear();
    this.retainedCaptionPreview = undefined;
    this.offlineResetIssued = false;
    this.retainedAlertPreview = undefined;
    this.retainedChatPreviews.clear();
    if (this.presentationTimer !== undefined) clearTimeout(this.presentationTimer);
    this.presentationTimer = undefined; this.activePresentation = undefined;
    for (const entry of this.presentationQueue.splice(0)) entry.reject(new OverlayPresentationCancelledError('Overlay presentation queue stopped.'));
  }

  private broadcast(message: string): void {
    for (const socket of this.sockets.clients) if (socket.readyState === WebSocket.OPEN) socket.send(message);
  }

  private resetSurfaces(reason: 'stream-offline'): void {
    this.retainedChatPreviews.clear();
    this.retainedAlertPreview = undefined;
    this.retainedCaptionPreview = undefined;
    this.retainedTemplatePreviews.clear();
    this.activePlaybackIds.clear();
    this.activeMediaMessages.clear();
    this.startedPlaybackIds.clear();
    this.playbackOwners.clear();
    this.retainedLabelMessages.clear();
    if (this.presentationTimer !== undefined) clearTimeout(this.presentationTimer);
    this.presentationTimer = undefined;
    this.activePresentation = undefined;
    for (const entry of this.presentationQueue.splice(0)) entry.reject(new OverlayPresentationCancelledError(`Overlay presentation queue reset: ${reason}.`));
    this.broadcast(JSON.stringify({ contractVersion: BROWSER_OVERLAY_CONTRACT_VERSION, kind: 'overlay.reset', reason, emittedAt: new Date().toISOString() }));
    this.logger.info('Browser overlay surfaces reset', { reason });
  }

  private enqueuePresentation(owner: string, topic: string, durationMs: number, dispatch: () => void, playbackId?: string): Promise<void> {
    if (this.presentationQueue.length >= this.config.maxAlertQueue) throw new Error('The shared overlay presentation queue is full.');
    return new Promise<void>((resolve, reject) => {
      this.presentationQueue.push({ owner, topic, lane: 'foreground', queuedAt: Date.now(), durationMs: Math.max(1_000, Math.min(MAXIMUM_PRESENTATION_DURATION_MS, Math.ceil(durationMs))), ...(playbackId === undefined ? {} : { playbackId }), dispatch, resolve, reject });
      this.drainPresentationQueue();
    });
  }

  private drainPresentationQueue(): void {
    if (this.activePresentation !== undefined || this.presentationTimer !== undefined) return;
    const next = this.presentationQueue.shift(); if (next === undefined) return;
    this.activePresentation = next;
    try { next.dispatch(); next.resolve(); }
    catch (error) { next.reject(error instanceof Error ? error : new Error(String(error))); this.activePresentation = undefined; this.drainPresentationQueue(); return; }
    this.presentationTimer = setTimeout(() => this.finishActivePresentation(), next.durationMs);
    this.presentationTimer.unref();
  }

  private finishActivePresentation(): void {
    if (this.presentationTimer !== undefined) clearTimeout(this.presentationTimer);
    this.presentationTimer = undefined; this.activePresentation = undefined;
    this.presentationTimer = setTimeout(() => { this.presentationTimer = undefined; this.drainPresentationQueue(); }, this.config.overlayGapMs);
    this.presentationTimer.unref();
  }

  private cancelPresentations(owner: string): void {
    for (let index = this.presentationQueue.length - 1; index >= 0; index -= 1) {
      const entry = this.presentationQueue[index]; if (entry?.owner !== owner) continue;
      this.presentationQueue.splice(index, 1); entry.reject(new OverlayPresentationCancelledError(`Overlay presentation for ${owner} was cancelled.`));
    }
    if (this.activePresentation?.owner === owner) this.finishActivePresentation();
  }

  private replayActiveMedia(socket: WebSocket): void {
    this.pruneActiveMedia(Date.now());
    for (const messages of this.activeMediaMessages.values()) {
      for (const active of messages.values()) socket.send(active.message);
    }
  }

  private replayRetainedLabels(socket: WebSocket): void {
    for (const message of this.retainedLabelMessages.values()) socket.send(message);
    for (const message of this.retainedTrackerMessages.values()) socket.send(message);
    for (const message of this.retainedTimerMessages.values()) socket.send(message);
  }

  private replayUnstartedMedia(): void {
    this.pruneActiveMedia(Date.now());
    for (const [moduleId, messages] of this.activeMediaMessages) {
      const started = this.startedPlaybackIds.get(moduleId);
      for (const active of messages.values()) {
        if (started?.has(active.playbackId)) continue;
        for (const socket of this.sockets.clients) if (socket.readyState === WebSocket.OPEN) socket.send(active.message);
      }
    }
  }

  private pruneActiveMedia(now: number): void {
    for (const [moduleId, messages] of this.activeMediaMessages) {
      const active = this.activePlaybackIds.get(moduleId);
      for (const [playbackId, media] of messages) {
        if (media.expiresAt > now) continue;
        messages.delete(playbackId);
        active?.delete(playbackId);
      }
      if (messages.size === 0) this.activeMediaMessages.delete(moduleId);
      if (active?.size === 0) this.activePlaybackIds.delete(moduleId);
      const started = this.startedPlaybackIds.get(moduleId);
      for (const playbackId of started ?? []) if (!messages.has(playbackId)) started?.delete(playbackId);
      if (started?.size === 0) this.startedPlaybackIds.delete(moduleId);
      const owners = this.playbackOwners.get(moduleId);
      for (const playbackId of owners?.keys() ?? []) if (!messages.has(playbackId)) owners?.delete(playbackId);
      if (owners?.size === 0) this.playbackOwners.delete(moduleId);
    }
  }

  private pruneHostVisibility(now: number): void {
    for (const entries of this.hostVisibility.values()) {
      for (const [rendererId, report] of entries) {
        const reportedAt = Date.parse(report.reportedAt);
        if (!Number.isFinite(reportedAt) || now - reportedAt > HOST_VISIBILITY_TTL_MS) entries.delete(rendererId);
      }
    }
  }

  private receiveClientMessage(raw: string, socket?: WebSocket): void {
    if (raw.length > 8_192) return;
    try {
      const value = JSON.parse(raw) as Record<string, unknown>;
      if (value['contractVersion'] !== 'thsv-addon-overlay-v1') return;
      if (value['kind'] === 'host.visibility' && socket !== undefined) {
        const rendererId = value['rendererId']; const host = value['host']; const surface = value['surface']; const moduleId = value['moduleId']; const scene = value['scene'];
        if (typeof rendererId !== 'string' || !RENDERER_ID.test(rendererId) || (host !== 'obs' && host !== 'browser') || typeof surface !== 'string' || surface.length < 1 || surface.length > 200 || typeof value['visible'] !== 'boolean') return;
        if (moduleId !== undefined && (typeof moduleId !== 'string' || !MODULE_ID.test(moduleId))) return;
        if (scene !== undefined && (typeof scene !== 'string' || scene.length < 1 || scene.length > 200)) return;
        const reports = this.hostVisibility.get(socket) ?? new Map<string, OverlayHostVisibility>();
        reports.set(rendererId, { rendererId, host, surface, ...(typeof moduleId === 'string' ? { moduleId } : {}), visible: value['visible'], ...(typeof value['active'] === 'boolean' ? { active: value['active'] } : {}), ...(typeof scene === 'string' ? { scene } : {}), reportedAt: new Date().toISOString() });
        this.hostVisibility.set(socket, reports);
        // Only OBS itself counts here: a preview inside the Wizard is not a source the streamer added.
        if (host === 'obs') {
          const label = typeof moduleId === 'string' ? moduleId : surface;
          this.noteAddOnSeen(`obs:${label}`);
          const pending = this.pendingDrops.get(label); if (pending !== undefined) { clearTimeout(pending); this.pendingDrops.delete(label); }
        }
        return;
      }
      if ((value['kind'] === 'addon.subscribe' || value['kind'] === 'addon.unsubscribe') && socket !== undefined) {
        const moduleId = value['moduleId']; const rendererId = value['rendererId'];
        if (typeof moduleId !== 'string' || !MODULE_ID.test(moduleId) || typeof rendererId !== 'string' || !RENDERER_ID.test(rendererId)) return;
        const subscriptions = this.addOnSubscriptions.get(socket) ?? new Map<string, Set<string>>();
        const renderers = subscriptions.get(moduleId) ?? new Set<string>();
        if (value['kind'] === 'addon.subscribe') {
          if (renderers.size >= 100) return;
          renderers.add(rendererId); subscriptions.set(moduleId, renderers); this.addOnSubscriptions.set(socket, subscriptions);
          this.noteAddOnSeen(moduleId);
        } else {
          renderers.delete(rendererId);
          if (renderers.size === 0) subscriptions.delete(moduleId);
        }
        return;
      }
      if (value['kind'] === 'addon.rehearsal') { this.receiveRehearsalReport(value); return; }
      if (value['kind'] !== 'addon.lifecycle') return;
      const moduleId = value['moduleId']; const playbackId = value['playbackId']; const phase = value['phase'];
      if (typeof moduleId !== 'string' || !MODULE_ID.test(moduleId) || typeof playbackId !== 'string' || !PLAYBACK_ID.test(playbackId) || !isLifecyclePhase(phase)) return;
      const suppliedRendererId = value['rendererId'];
      if (suppliedRendererId !== undefined && (typeof suppliedRendererId !== 'string' || !RENDERER_ID.test(suppliedRendererId))) return;
      const rendererId = typeof suppliedRendererId === 'string' ? suppliedRendererId : 'legacy-renderer';
      const active = this.activePlaybackIds.get(moduleId);
      if (active === undefined || !active.has(playbackId)) return;
      const owners = this.playbackOwners.get(moduleId) ?? new Map<string, string>();
      const owner = owners.get(playbackId);
      if (phase === 'started' || phase === 'heartbeat') {
        if (owner !== undefined && owner !== rendererId) return;
        owners.set(playbackId, rendererId);
        this.playbackOwners.set(moduleId, owners);
      } else if (phase === 'ended' || phase === 'stopped' || phase === 'failed' || phase === 'timeout') {
        // An OBS source on a hidden scene can fail or time out while the visible source is still
        // playing. Ignore all terminal reports until a renderer has claimed ownership by
        // actually starting, then accept completion only from that same renderer.
        if (owner === undefined || owner !== rendererId) return;
      }
      const numeric = (name: string): number | undefined => { const candidate = value[name]; return typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 && candidate <= 86_400 ? candidate : undefined; };
      const currentTime = numeric('currentTime'); const duration = numeric('duration'); const error = typeof value['error'] === 'string' ? value['error'].slice(0, 300) : undefined;
      const event: AddOnOverlayLifecycleV2 = { playbackId, phase, occurredAt: new Date().toISOString(), ...(currentTime === undefined ? {} : { currentTime }), ...(duration === undefined ? {} : { duration }), ...(error === undefined ? {} : { error }) };
      if (phase === 'started' || phase === 'heartbeat') {
        const started = this.startedPlaybackIds.get(moduleId) ?? new Set<string>();
        started.add(playbackId);
        this.startedPlaybackIds.set(moduleId, started);
      }
      this.addOnLifecycleReports += 1;
      for (const listener of this.lifecycleListeners.get(moduleId) ?? []) { try { listener(event); } catch (listenerError) { this.logger.warn('Add-on overlay lifecycle listener failed', { moduleId, playbackId, phase, error: listenerError }); } }
      if (phase === 'ended' || phase === 'stopped' || phase === 'failed' || phase === 'timeout') {
        active.delete(playbackId);
        const messages = this.activeMediaMessages.get(moduleId);
        messages?.delete(playbackId);
        this.startedPlaybackIds.get(moduleId)?.delete(playbackId);
        owners.delete(playbackId);
        if (messages?.size === 0) this.activeMediaMessages.delete(moduleId);
        if (this.startedPlaybackIds.get(moduleId)?.size === 0) this.startedPlaybackIds.delete(moduleId);
        if (owners.size === 0) this.playbackOwners.delete(moduleId);
        if (active.size === 0) this.activePlaybackIds.delete(moduleId);
        if (this.activePresentation?.owner === moduleId && this.activePresentation.playbackId === playbackId) this.finishActivePresentation();
      }
    } catch { /* Ignore malformed browser-source reports. */ }
  }
}

function mediaReplayTtl(durationMs: unknown): number {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) return DEFAULT_MEDIA_REPLAY_TTL_MS;
  return Math.min(MAX_MEDIA_REPLAY_TTL_MS, Math.max(MIN_MEDIA_REPLAY_TTL_MS, Math.ceil(durationMs) + 120_000));
}

function presentationLane(moduleId: string, topic: string, payload: Readonly<Record<string, unknown>>, requested?: AddOnOverlayPresentationLaneV2): AddOnOverlayPresentationLaneV2 {
  if (payload['preview'] === true || payload['templatePreview'] === true) return 'preview';
  const mainFeatureLane = mainFeaturePresentationLane(moduleId, topic);
  if (mainFeatureLane !== undefined) return mainFeatureLane;
  if (requested !== undefined) return requested;
  // Backward-compatible classification for third-party packages built before explicit lanes.
  if (moduleId === 'thsv.accessibility-captions') return 'independent';
  if (topic.endsWith('.media.play') || topic.endsWith('.media.stop')) return 'media';
  if (topic.endsWith('.timer.update') || topic.endsWith('.timer.hide')) return 'timer';
  if (topic.endsWith('.labels.update') || topic.endsWith('.tracker.update') || topic.endsWith('.counter.update') || topic.endsWith('.poll.update') || topic.endsWith('.queue.update')) return 'persistent';
  if (topic.endsWith('.card.show') || topic.endsWith('.result.show') || topic.endsWith('.wheel.spin') || topic.endsWith('.hydration.update')) return 'foreground';
  return 'independent';
}

function mainFeaturePresentationLane(moduleId: string, topic: string): AddOnOverlayPresentationLaneV2 | undefined {
  if (MAIN_FEATURE_PRESENTATION_POLICY.backgroundOnly.some((id) => id === moduleId)) return 'independent';
  if (MAIN_FEATURE_PRESENTATION_POLICY.timerLane.some((id) => id === moduleId) && (topic.endsWith('.timer.update') || topic.endsWith('.timer.hide'))) return 'timer';
  if (MAIN_FEATURE_PRESENTATION_POLICY.mediaLane.some((id) => id === moduleId) && (topic.endsWith('.media.play') || topic.endsWith('.media.stop'))) return 'media';
  if (MAIN_FEATURE_PRESENTATION_POLICY.foregroundQueue.some((id) => id === moduleId) && (topic.endsWith('.card.show') || topic.endsWith('.result.show') || topic.endsWith('.wheel.spin') || topic.endsWith('.hydration.update'))) return 'foreground';
  return undefined;
}

function isPresentationStopTopic(moduleId: string, topic: string): boolean {
  return topic === `${moduleId}.card.hide` || topic === `${moduleId}.result.hide` || topic === `${moduleId}.media.stop` || topic === `${moduleId}.wheel.stop` || topic === `${moduleId}.hydration.hide`;
}

function presentationDuration(topic: string, payload: Readonly<Record<string, unknown>>, fallback: number): number {
  if (topic.endsWith('.wheel.spin')) return boundedDuration(payload['spinDurationMs'], 1_000, 120_000, fallback) + boundedDuration(payload['winnerDurationMs'], 1_000, 60_000, fallback);
  return boundedDuration(payload['durationMs'], 1_000, MAXIMUM_PRESENTATION_DURATION_MS, fallback);
}

function boundedDuration(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.ceil(value))) : fallback;
}

function isLifecyclePhase(value: unknown): value is AddOnOverlayLifecycleV2['phase'] {
  return typeof value === 'string' && LIFECYCLE_PHASES.has(value as AddOnOverlayLifecycleV2['phase']);
}

function rawDataText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return data.toString('utf8');
}

function ignoredChatActor(event: NormalizedEvent, ignoredNames: readonly string[]): boolean {
  if (event.user === undefined || ignoredNames.length === 0) return false;
  const ignored = new Set(ignoredNames.map((name) => name.trim().toLocaleLowerCase('en-US')));
  return [event.user.name, event.user.displayName].some((name) => typeof name === 'string' && ignored.has(name.trim().toLocaleLowerCase('en-US')));
}

function isLoopback(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isTrustedOverlayOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true; // Non-browser test/diagnostic clients have no ambient-origin attack.
  if (request.headers.host === undefined) return false;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol)
      && ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname)
      && url.host === request.headers.host
      && url.username.length === 0
      && url.password.length === 0;
  } catch { return false; }
}

function withoutAggregation<T extends { readonly aggregation?: unknown }>(display: T): Omit<T, 'aggregation'> {
  return Object.fromEntries(Object.entries(display).filter(([key]) => key !== 'aggregation')) as Omit<T, 'aggregation'>;
}
