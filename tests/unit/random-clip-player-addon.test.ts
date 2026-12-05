import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain-JS add-on entrypoint has no type declarations
import randomClipPlayer, { coverArtUrl, filterClipsByDuration, mergeClipPools, normalizedSceneName, resetCompletedBag, sceneShouldPlay, selectNextClip } from '../../addons/random-clip-player/dist/index.js';

interface Clip { readonly id: string; readonly durationSeconds: number }

const filterByDuration = filterClipsByDuration as (clips: readonly Clip[], minDurationSeconds: number, maxDurationSeconds: number) => readonly Clip[];
const pickNext = selectNextClip as (clips: readonly Clip[], seenClipIds: readonly string[], random?: () => number) => Clip | undefined;
const normalizeScene = normalizedSceneName as (sceneName: string) => string;
const shouldPlayScene = sceneShouldPlay as (sceneName: string, configuredSceneNames: readonly string[]) => boolean;
const mergePools = mergeClipPools as (incoming: readonly Clip[], existing: readonly Clip[], maximum?: number) => readonly Clip[];
const resetBag = resetCompletedBag as (seenIds: readonly string[], eligibleIds: ReadonlySet<string>) => readonly string[];

function clip(id: string, durationSeconds: number): Clip {
  return { id, durationSeconds };
}

describe('Random Clip Player - filterClipsByDuration', () => {
  it('keeps only clips within the inclusive duration range', () => {
    const clips = [clip('a', 4), clip('b', 5), clip('c', 30), clip('d', 60), clip('e', 61)];
    expect(filterByDuration(clips, 5, 60).map((entry) => entry.id)).toEqual(['b', 'c', 'd']);
  });

  it('drops a clip whose durationSeconds is missing or not a number', () => {
    const clips = [clip('a', 30), { id: 'b' } as unknown as Clip, { id: 'c', durationSeconds: 'thirty' } as unknown as Clip];
    expect(filterByDuration(clips, 5, 60).map((entry) => entry.id)).toEqual(['a']);
  });
});

describe('Random Clip Player - automatic OBS scenes', () => {
  it('matches only creator-configured scene names while ignoring capitalization', () => {
    expect(normalizeScene('  My Custom Break Scene  ')).toBe('my custom break scene');
    expect(shouldPlayScene('My Custom Break Scene', ['My Custom Break Scene', 'Credits'])).toBe(true);
    expect(shouldPlayScene('MY CUSTOM BREAK SCENE', ['My Custom Break Scene', 'Credits'])).toBe(true);
    expect(shouldPlayScene('📂 BRB [Nested]', ['BRB', 'Stream Ending'])).toBe(false);
    expect(shouldPlayScene('📂 BRB [Nested]', ['📂 BRB [Nested]'])).toBe(true);
  });
});

describe('Random Clip Player - selectNextClip', () => {
  it('returns undefined for an empty clip list', () => {
    expect(pickNext([], [])).toBeUndefined();
  });

  it('never picks a clip already in seenClipIds while unseen clips remain', () => {
    const clips = [clip('a', 10), clip('b', 10), clip('c', 10)];
    const picked = pickNext(clips, ['a', 'b'], () => 0);
    expect(picked?.id).toBe('c');
  });

  it('resets the rotation once every clip has been seen, instead of returning nothing', () => {
    const clips = [clip('a', 10), clip('b', 10)];
    const picked = pickNext(clips, ['a', 'b'], () => 0);
    expect(picked).toBeDefined();
    expect(['a', 'b']).toContain(picked?.id);
  });

  it('uses the injected random source deterministically', () => {
    const clips = [clip('a', 10), clip('b', 10), clip('c', 10)];
    expect(pickNext(clips, [], () => 0)?.id).toBe('a');
    expect(pickNext(clips, [], () => 0.999)?.id).toBe('c');
  });
});

describe('Random Clip Player - refreshed rotation pool', () => {
  it('does not let a smaller fallback response discard clips from the shared cache', () => {
    const shared = [clip('a', 10), clip('b', 10), clip('c', 10), clip('d', 10)];
    const fallback = [clip('a', 11), clip('b', 11)];
    expect(mergePools(fallback, shared).map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(mergePools(fallback, shared)[0]?.durationSeconds).toBe(11);
  });

  it('bounds merged clip metadata and removes duplicate IDs', () => {
    expect(mergePools([clip('a', 10), clip('a', 20), clip('b', 10)], [clip('c', 10)], 2).map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('keeps the last completed clip blocked when a finished bag reshuffles', () => {
    expect(resetBag(['a', 'b', 'c'], new Set(['a', 'b', 'c']))).toEqual(['c']);
    expect(resetBag(['a'], new Set(['a', 'b']))).toEqual(['a']);
  });
});

describe('Random Clip Player - shared video coordination', () => {
  it('declares the exclusive-media permission and suspends cleanly for another owner', async () => {
    const descriptor = JSON.parse(await readFile('addons/random-clip-player/module-package.json', 'utf8')) as { permissions: string[] };
    const runtime = await readFile('addons/random-clip-player/dist/index.js', 'utf8');
    expect(descriptor.permissions).toContain('media.exclusive');
    expect(descriptor.permissions).toContain('media.cache');
    expect(runtime).toContain('context.mediaSlot.onChange');
    expect(runtime).toContain('onMediaSlotChanged');
    expect(runtime).toContain('fade: true');
    expect(runtime).toContain('context.mediaCache.fetch');
    expect(runtime).toContain('maximumBytes: settings.cacheMaximumFileMb * 1_048_576');
    expect(runtime).toContain('isPermanentCapabilityError');
    expect(runtime).toContain('pauseForPermission');
    expect(runtime).toContain('permissionPaused: true');
  });

  it('plays clips muted on scenes listed as muted (Starting Soon by default) and with sound elsewhere', async () => {
    let stored: unknown = {};
    const publish = vi.fn(async () => undefined);
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Starting', 'Break'], mutedSceneNames: ['role:starting'], cacheVideo: false, secondsBetweenClips: 0 },
      scenes: { resolve: (value: string) => (value === 'role:starting' ? 'Starting' : '') },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish, onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    const clips = [{ id: 'clip-a', durationSeconds: 20 }, { id: 'clip-b', durationSeconds: 20 }];
    const played = async (scene: string) => {
      publish.mockClear();
      await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: scene }, metadata: { simulated: false } }, context);
      await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clips-received', payload: { clips } }, context);
      const pending = (stored as { pendingClipId?: string }).pendingClipId;
      await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clip-download-received', payload: { clipId: pending, landscapeUrl: 'https://clips.example/a.mp4' } }, context);
      await vi.waitFor(() => { expect(publish.mock.calls.some((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play')).toBe(true); });
      return (publish.mock.calls.find((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play') as unknown[])[1] as { muted: boolean };
    };
    await player.start(context);
    expect((await played('Starting')).muted).toBe(true);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Gameplay' }, metadata: { simulated: false } }, context);
    expect((await played('Break')).muted).toBe(false);
    await player.stop(context);
  });

  it('unmutes the clip already playing when the scene changes from Starting Soon to Be Right Back', async () => {
    let stored: unknown = {};
    const publish = vi.fn(async () => undefined);
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Starting', 'Break'], mutedSceneNames: ['role:starting'], cacheVideo: false, secondsBetweenClips: 0 },
      scenes: { resolve: (value: string) => (value === 'role:starting' ? 'Starting' : '') },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish, onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    await player.start(context);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Starting' }, metadata: { simulated: false } }, context);
    await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clips-received', payload: { clips: [{ id: 'clip-a', durationSeconds: 20 }] } }, context);
    const pending = (stored as { pendingClipId?: string }).pendingClipId;
    await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clip-download-received', payload: { clipId: pending, landscapeUrl: 'https://clips.example/a.mp4' } }, context);
    await vi.waitFor(() => { expect(publish.mock.calls.some((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play')).toBe(true); });
    const play = (publish.mock.calls.find((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play') as unknown[])[1] as { playbackId: string; muted: boolean };
    expect(play.muted).toBe(true);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Break' }, metadata: { simulated: false } }, context);
    expect(publish).toHaveBeenCalledWith('thsv.random-clip-player.media.mute', { playbackId: play.playbackId, muted: false });
    await player.stop(context);
  });
  async function playOne(settings: Record<string, unknown>, clipFields: Record<string, unknown>): Promise<Record<string, unknown>> {
    let stored: unknown = {};
    const publish = vi.fn(async () => undefined);
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Break'], mutedSceneNames: [], cacheVideo: false, secondsBetweenClips: 0, ...settings },
      scenes: { resolve: () => '' },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish, onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    await player.start(context);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Break' }, metadata: { simulated: false } }, context);
    await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clips-received', payload: { clips: [{ id: 'clip-a', durationSeconds: 20, ...clipFields }] } }, context);
    const pending = (stored as { pendingClipId?: string }).pendingClipId;
    await player.onEvent({ eventType: 'addon.thsv.random-clip-player.clip-download-received', payload: { clipId: pending, landscapeUrl: 'https://clips.example/a.mp4' } }, context);
    await vi.waitFor(() => { expect(publish.mock.calls.some((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play')).toBe(true); });
    await player.stop(context);
    return (publish.mock.calls.find((call) => (call as unknown[])[0] === 'thsv.random-clip-player.media.play') as unknown[])[1] as Record<string, unknown>;
  }
  it('sends the category box art and a joined border with each clip', async () => {
    const play = await playOne({}, { gameId: '509658' });
    expect(play['coverArt']).toEqual({ url: 'https://static-cdn.jtvnw.net/ttv-boxart/509658-285x380.jpg', position: 'bottom-right', offsetX: 0, offsetY: 0, size: 30 });
    expect(play['frame']).toEqual({ color: '#a970ff', width: 6 });
  });
  it('places the cover art where the creator set it, and leaves it off or the border out when asked', async () => {
    const placed = await playOne({ coverArtPosition: 'top-left', coverArtOffsetX: 12, coverArtOffsetY: 500, coverArtSize: 45, clipBorderColor: '#ff3366', clipBorderWidth: 3 }, { gameId: '33214' });
    expect(placed['coverArt']).toMatchObject({ position: 'top-left', offsetX: 12, offsetY: 100, size: 45 });
    expect(placed['frame']).toEqual({ color: '#ff3366', width: 3 });
    const bare = await playOne({ coverArt: false, clipBorder: false }, { gameId: '33214' });
    expect(bare['coverArt']).toBeUndefined();
    expect(bare['frame']).toEqual({ width: 0 });
  });
  it('shows no cover art for a clip without a category', async () => {
    expect((await playOne({}, {}))['coverArt']).toBeUndefined();
    expect((coverArtUrl as (value: unknown) => string | undefined)('../evil')).toBeUndefined();
  });
  it('keeps a clip category learned earlier when an older shared library sends none', () => {
    const merged = mergePools([{ id: 'a', durationSeconds: 5 }], [{ id: 'a', durationSeconds: 5, gameId: '1' } as Clip]);
    expect(merged).toHaveLength(1);
    expect((merged[0] as Clip & { gameId?: string }).gameId).toBe('1');
  });
  it('stops playing when the broadcast ends even though OBS stays on a clip scene', async () => {
    let stored: unknown = {};
    const publish = vi.fn(async () => undefined);
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Ending Soon'], mutedSceneNames: [], cacheVideo: false, secondsBetweenClips: 0 },
      scenes: { resolve: () => '' },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish, onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    await player.start(context);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Ending Soon' }, metadata: { simulated: false } }, context);
    expect((stored as { playbackEnabled?: boolean }).playbackEnabled).toBe(true);
    publish.mockClear();
    await player.onEvent({ eventType: 'system.broadcast-stopped', payload: {}, metadata: { simulated: false } }, context);
    expect((stored as { playbackEnabled?: boolean }).playbackEnabled).toBe(false);
    expect(publish).toHaveBeenCalledWith('thsv.random-clip-player.media.stop', { fade: true });
    // Scene snapshots for the scene OBS was left on must not restart the clips.
    await player.onEvent({ eventType: 'system.scene-catalog', payload: { currentScene: 'Ending Soon' }, metadata: { simulated: false } }, context);
    expect((stored as { playbackEnabled?: boolean }).playbackEnabled).toBe(false);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Offline' }, metadata: { simulated: false } }, context);
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Ending Soon' }, metadata: { simulated: false } }, context);
    expect((stored as { playbackEnabled?: boolean }).playbackEnabled).toBe(true);
    await player.stop(context);
  });

  it('only starts clips from a clip scene while the streaming app is streaming', async () => {
    let stored: unknown = {};
    const publish = vi.fn(async () => undefined);
    const streaming = { live: false as boolean | undefined };
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Be Right Back'], mutedSceneNames: [], cacheVideo: false, secondsBetweenClips: 0 },
      scenes: { resolve: () => '' },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish, onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
      streaming,
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    const enabled = () => (stored as { playbackEnabled?: boolean }).playbackEnabled;
    await player.start(context);
    // Offline (or the app closed): the clip scene does nothing.
    await player.onEvent({ eventType: 'stream.scene-changed', payload: { sceneName: 'Be Right Back' }, metadata: { simulated: false } }, context);
    expect(enabled()).toBe(false);
    streaming.live = undefined;
    await player.onEvent({ eventType: 'system.scene-catalog', payload: { currentScene: 'Be Right Back' }, metadata: { simulated: false } }, context);
    expect(enabled()).toBe(false);
    expect(context.streamerbot.runApprovedAction).not.toHaveBeenCalled();
    // The app goes live while it is already on the clip scene: clips start.
    streaming.live = true;
    await player.onEvent({ eventType: 'system.broadcast-started', payload: { provider: 'sprigcast' }, metadata: { simulated: false } }, context);
    expect(enabled()).toBe(true);
    await player.onEvent({ eventType: 'system.broadcast-stopped', payload: { provider: 'sprigcast' }, metadata: { simulated: false } }, context);
    streaming.live = false;
    expect(enabled()).toBe(false);
    // The Control Panel's Start clips button still works offline as a test.
    await player.onEvent({ eventType: 'addon.thsv.random-clip-player.control', payload: { enabled: true }, metadata: { simulated: false } }, context);
    expect(enabled()).toBe(true);
    await player.stop(context);
  });

  it('starts on go-live from the scene named in the event, when no scene change was seen since StreamBridge started', async () => {
    let stored: unknown = {};
    const streaming = { live: false as boolean | undefined };
    const context = {
      moduleId: 'thsv.random-clip-player',
      settings: { automaticSceneNames: ['Starting Soon'], mutedSceneNames: [], cacheVideo: false, secondsBetweenClips: 0 },
      scenes: { resolve: () => '' },
      state: { read: async () => stored, write: async (value: unknown) => { stored = value; } },
      overlay: { publish: vi.fn(async () => undefined), onLifecycle: () => () => undefined },
      mediaSlot: { current: () => ({}), onChange: () => () => undefined },
      schedule: { after: () => ({}), cancel: () => undefined },
      streamerbot: { runApprovedAction: vi.fn(async () => ({})) },
      streaming,
    };
    const player = randomClipPlayer as { start(context: unknown): Promise<void>; stop(context: unknown): Promise<void>; onEvent(event: unknown, context: unknown): Promise<void> };
    await player.start(context);
    streaming.live = true;
    await player.onEvent({ eventType: 'system.broadcast-started', payload: { provider: 'sprigcast', sceneName: 'Starting Soon' }, metadata: { simulated: false } }, context);
    expect((stored as { playbackEnabled?: boolean }).playbackEnabled).toBe(true);
    await player.stop(context);
  });
});
