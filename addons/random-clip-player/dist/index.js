// These two Streamer.bot action IDs are deterministically derived from the action names in
// packages/streamerbot/random-clip-player/manifest.json by stableStreamerBotUuid(). They are
// stable across rebuilds of that package as long as the package/action names do not change; if
// they ever do, rebuild the .sb (npm run package:streamerbot) and update these two constants to
// match, decoding the rebuilt package the same way tools/build-streamerbot-export.ts produces it.
const GET_CLIPS_ACTION_ID = 'f89e397b-7106-5101-a620-b0f5da4facf9';
const GET_CLIP_DOWNLOAD_ACTION_ID = 'ad3cf90f-b320-5ae2-a493-485a5485e0ce';

const GET_CLIPS_EVENT = 'addon.thsv.random-clip-player.clips-received';
const SHARED_CLIPS_EVENT = 'addon.thsv.clip-library-cache.snapshot';
const GET_CLIP_DOWNLOAD_EVENT = 'addon.thsv.random-clip-player.clip-download-received';
const CONTROL_EVENT = 'addon.thsv.random-clip-player.control';

// If Streamer.bot never responds (action not yet approved, connection down, or the request was
// simply dropped), this is how long to wait before trying again rather than stalling forever.
// Cancelled the moment the expected response actually arrives -- see arm/disarmSafetyNet.
const SAFETY_NET_MS = 90_000;
const CONNECTION_RETRY_MS = 1_000;
const CONNECTION_RETRY_MAX_MS = 30_000;
// The shared cache normally answers immediately. Keep the fallback window short so enabling the
// player never appears unresponsive when the cache is cold, disabled, or still starting.
const SHARED_CACHE_WAIT_MS = 1_000;
// A failed or timed-out clip is retried quickly rather than waiting a full between-clips gap.
const RETRY_DELAY_MS = 5_000;
// A valid response can still contain no clips inside the creator's duration range. Back off
// before refreshing again so an empty/filtered library cannot flood Streamer.bot's action queue.
const EMPTY_POOL_RETRY_MS = 30_000;
// Twitch and Streamer.bot currently expose at most 100 clip records per bounded lookup. Retain
// the union of shared-cache and compatibility responses so a later 20-record fallback cannot
// collapse a larger rotation pool and make the same small group appear to repeat forever.
const MAX_LIBRARY_CLIPS = 100;

// Fallbacks only for a context built without going through the real install/load path (bare unit
// tests, for instance). A real installed context always has a complete settings object, since the
// loader validates it against schemas/config.json with defaults applied before this ever runs.
const FALLBACKS = Object.freeze({
  automaticSceneNames: ['role:break', 'role:ending'],
  stopOutsideAutomaticScenes: true,
  mutedSceneNames: ['role:starting'],
  secondsBetweenClips: 5,
  clipCount: 20,
  minDurationSeconds: 5,
  maxDurationSeconds: 60,
  muted: false,
  volume: 1,
  cacheVideo: true,
  cacheTtlHours: 12,
  cacheMaximumFileMb: 40,
  coverArtPosition: 'bottom-right',
  coverArtOffsetX: 0,
  coverArtOffsetY: 0,
  coverArtSize: 30,
  clipBorderColor: '#a970ff',
  clipBorderWidth: 6,
});
const COVER_ART_POSITIONS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
function wholeIn(value, minimum, maximum, fallback) { return Number.isInteger(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback; }
/** Twitch's box art for a category, the same 285x380 picture SprigCast shows. */
export function coverArtUrl(gameId) {
  return typeof gameId === 'string' && /^\d{1,20}$/u.test(gameId) ? `https://static-cdn.jtvnw.net/ttv-boxart/${gameId}-285x380.jpg` : undefined;
}

function readSettings(context) {
  const settings = context.settings ?? {};
  const secondsBetweenClips = Number.isFinite(settings.secondsBetweenClips) && settings.secondsBetweenClips >= 0 ? settings.secondsBetweenClips : FALLBACKS.secondsBetweenClips;
  const clipCount = Number.isFinite(settings.clipCount) && settings.clipCount > 0 ? settings.clipCount : FALLBACKS.clipCount;
  const minDurationSeconds = Number.isFinite(settings.minDurationSeconds) && settings.minDurationSeconds >= 0 ? settings.minDurationSeconds : FALLBACKS.minDurationSeconds;
  const maxDurationSeconds = Number.isFinite(settings.maxDurationSeconds) && settings.maxDurationSeconds >= minDurationSeconds ? settings.maxDurationSeconds : FALLBACKS.maxDurationSeconds;
  const muted = typeof settings.muted === 'boolean' ? settings.muted : FALLBACKS.muted;
  const volume = Number.isFinite(settings.volume) && settings.volume >= 0 && settings.volume <= 1 ? settings.volume : FALLBACKS.volume;
  const cacheVideo = settings.cacheVideo === true;
  const cacheTtlHours = Number.isInteger(settings.cacheTtlHours) ? Math.min(24, Math.max(1, settings.cacheTtlHours)) : FALLBACKS.cacheTtlHours;
  const cacheMaximumFileMb = Number.isInteger(settings.cacheMaximumFileMb) ? Math.min(50, Math.max(5, settings.cacheMaximumFileMb)) : FALLBACKS.cacheMaximumFileMb;
  const automaticSceneNames = Array.isArray(settings.automaticSceneNames) ? settings.automaticSceneNames.filter((value) => typeof value === 'string' && value.trim()).slice(0, 20) : FALLBACKS.automaticSceneNames;
  const stopOutsideAutomaticScenes = settings.stopOutsideAutomaticScenes !== false;
  const mutedSceneNames = Array.isArray(settings.mutedSceneNames) ? settings.mutedSceneNames.filter((value) => typeof value === 'string' && value.trim()).slice(0, 20) : FALLBACKS.mutedSceneNames;
  // On by default: it only acts once Set it up for me has placed the SprigCast video source.
  const sprigcastVideoSource = settings.sprigcastVideoSource !== false;
  const coverArt = settings.coverArt !== false;
  const coverArtPosition = COVER_ART_POSITIONS.has(settings.coverArtPosition) ? settings.coverArtPosition : FALLBACKS.coverArtPosition;
  const coverArtOffsetX = wholeIn(settings.coverArtOffsetX, -20, 100, FALLBACKS.coverArtOffsetX);
  const coverArtOffsetY = wholeIn(settings.coverArtOffsetY, -20, 100, FALLBACKS.coverArtOffsetY);
  const coverArtSize = wholeIn(settings.coverArtSize, 10, 60, FALLBACKS.coverArtSize);
  const clipBorder = settings.clipBorder !== false;
  const clipBorderColor = typeof settings.clipBorderColor === 'string' && /^#[0-9a-f]{6}$/iu.test(settings.clipBorderColor) ? settings.clipBorderColor : FALLBACKS.clipBorderColor;
  const clipBorderWidth = wholeIn(settings.clipBorderWidth, 1, 20, FALLBACKS.clipBorderWidth);
  return { automaticSceneNames, stopOutsideAutomaticScenes, mutedSceneNames, secondsBetweenClips, clipCount, minDurationSeconds, maxDurationSeconds, muted, volume, cacheVideo, cacheTtlHours, cacheMaximumFileMb, sprigcastVideoSource, coverArt, coverArtPosition, coverArtOffsetX, coverArtOffsetY, coverArtSize, clipBorder, clipBorderColor, clipBorderWidth };
}

// A "role:break" style value follows the scene the creator mapped to that role under Add-ons >
// Scene roles in the wizard ('' while unmapped). Any other value is an exact scene name.
function resolveSceneSetting(value, context) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^role:/iu.test(text)) return text;
  try { return typeof context?.scenes?.resolve === 'function' ? context.scenes.resolve(text) : ''; } catch { return ''; }
}

export function normalizedSceneName(value) {
  return typeof value === 'string' ? value.trim().toLocaleLowerCase('en-US') : '';
}

export function sceneShouldPlay(sceneName, configuredNames) {
  const current = normalizedSceneName(sceneName);
  return current.length > 0 && configuredNames.some((name) => normalizedSceneName(name) === current);
}

const manifest = {
  contractVersion: '2.0.0-preview.1',
  moduleId: 'thsv.random-clip-player',
  name: 'Random Clip Player',
  version: '4.1.176',
  minimumCoreVersion: '2.0.0-preview.1',
  maximumTestedCoreVersion: '2.0.0-preview.1', minimumBridgeVersion: '4.1.176', maximumTestedBridgeVersion: '4.1.176',
  // Clip Library Cache is an optional event source. The built-in Get Clips action remains
  // a compatibility fallback, so the player must still load when the cache is not installed.
  dependencies: [],
  requiredCapabilities: [],
  configurationSchema: 'schemas/config.json',
  eventSubscriptions: [GET_CLIPS_EVENT, SHARED_CLIPS_EVENT, GET_CLIP_DOWNLOAD_EVENT, CONTROL_EVENT, 'stream.scene-changed', 'system.scene-catalog', 'system.broadcast-started', 'system.broadcast-stopped'],
  commandsProvided: [],
  actionsProvided: [],
  browserSourcesProvided: [],
  dataStorageOwned: ['data/addons/thsv.random-clip-player/', 'data/addons/.state/thsv.random-clip-player/'],
  installationSteps: [
    'Import the bundled Streamer.bot/THSV-StreamBridge-Random-Clip-Player-4.1.176.sb into Streamer.bot.',
    'Install this add-on, then approve both fetch actions under Approved Streamer.bot actions: Get Clips and Get Clip Download. Neither needs a trigger.',
    'Enter the exact OBS, Meld, or Streamlabs program-scene names that should play clips, or bind the imported Enable and Disable actions for manual control.',
    'OBS only: Add the /overlay/clips browser source in OBS/Meld/Streamlabs. In OBS, leave Browser Source hardware acceleration enabled and turn off Shutdown source when not visible.',
    'SprigCast only: Add the /overlay/clips web page source in SprigCast to render playback, and turn on Keep running when hidden so the clip renderer stays warm between scene changes.',
    'Meld only: Add the /overlay/clips browser layer in Meld to render playback, and keep it in the scenes that play clips so the clip renderer stays warm between scene changes.',
    'Streamlabs only: Add the /overlay/clips browser source in Streamlabs to render playback, and turn off Shutdown source when not visible so the clip renderer stays warm between scene changes.',
  ],
  uninstallationSteps: ['Remove the add-on package; its separately owned rotation state remains preserved.'],
  migrations: [
    { from: '1.0.0', to: '1.1.0', script: 'migrations/001-interval-to-pause.mjs' },
    { from: '1.1.0', to: '1.2.0', script: 'migrations/001-interval-to-pause.mjs' },
    { from: '1.2.0', to: '1.3.0', script: 'migrations/001-interval-to-pause.mjs' },
    { from: '1.3.0', to: '1.4.0', script: 'migrations/001-interval-to-pause.mjs' },
  ],
  healthChecks: [{ id: 'thsv.random-clip-player.runtime', description: 'Checks that the add-on can request clips and receive events from Streamer.bot.' }],
};

// Exported for direct unit testing; also used by the module logic below.
export function filterClipsByDuration(clips, minDurationSeconds, maxDurationSeconds) {
  return clips.filter((clip) => typeof clip?.durationSeconds === 'number' && clip.durationSeconds >= minDurationSeconds && clip.durationSeconds <= maxDurationSeconds);
}

export function selectNextClip(clips, seenClipIds, random = Math.random) {
  if (clips.length === 0) return undefined;
  const eligible = clips.filter((clip) => !seenClipIds.includes(clip.id));
  const pool = eligible.length > 0 ? eligible : clips;
  return pool[Math.floor(random() * pool.length)];
}

export function mergeClipPools(incomingClips, existingClips, maximum = MAX_LIBRARY_CLIPS) {
  const unique = new Map();
  for (const candidate of [...incomingClips, ...existingClips]) {
    if (!candidate || typeof candidate.id !== 'string' || candidate.id === '') continue;
    const kept = unique.get(candidate.id);
    // An older Clip Library Cache import sends no category. Keep the one the player's own fetch learned.
    if (kept) { if (!kept.gameId && typeof candidate.gameId === 'string' && candidate.gameId) unique.set(candidate.id, { ...kept, gameId: candidate.gameId }); continue; }
    unique.set(candidate.id, candidate);
    if (unique.size >= maximum) break;
  }
  return [...unique.values()];
}

export function resetCompletedBag(seenClipIds, eligibleIds) {
  if (eligibleIds.size === 0 || ![...eligibleIds].every((id) => seenClipIds.includes(id))) return seenClipIds;
  // Keep only the most recently completed eligible clip. This starts a fresh shuffle while
  // preventing the clip at the end of one cycle from being selected again immediately.
  for (let index = seenClipIds.length - 1; index >= 0; index -= 1) {
    if (eligibleIds.has(seenClipIds[index])) return [seenClipIds[index]];
  }
  return [];
}

function sanitizeState(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    clips: Array.isArray(value.clips) ? value.clips : [],
    seenClipIds: Array.isArray(value.seenClipIds) ? value.seenClipIds.filter((id) => typeof id === 'string') : [],
    pendingClipId: typeof value.pendingClipId === 'string' ? value.pendingClipId : undefined,
    pendingPlaybackId: typeof value.pendingPlaybackId === 'string' ? value.pendingPlaybackId : undefined,
    playbackEnabled: value.playbackEnabled === true,
    permissionPaused: value.permissionPaused === true,
    pauseReason: typeof value.pauseReason === 'string' ? value.pauseReason.slice(0, 300) : undefined,
    pausedAt: typeof value.pausedAt === 'string' ? value.pausedAt : undefined,
  };
}

// Broker-held state is validated as bounded JSON, which has no concept of `undefined` -- a key
// present with an undefined value (as sanitizeState's own shape always has for an absent
// pendingClipId) fails that validation. This strips such keys before every write.
function toJsonState(state) {
  const { pendingClipId, pendingPlaybackId, pauseReason, pausedAt, ...rest } = state;
  return {
    ...rest,
    ...(pendingClipId === undefined ? {} : { pendingClipId }),
    ...(pendingPlaybackId === undefined ? {} : { pendingPlaybackId }),
    ...(pauseReason === undefined ? {} : { pauseReason }),
    ...(pausedAt === undefined ? {} : { pausedAt }),
  };
}

// Module-scoped, not persisted: tracks the one outstanding safety-net retry so it can be
// cancelled the instant the real response arrives instead of firing a redundant retry later.
let safetyTaskId;
let nextTaskId;
let mediaSlotUnsubscribe;
let lifecycleUnsubscribe;
let suspendedByMediaSlot = false;
let operation = Promise.resolve();
let stopped = true;
// The clip last sent to play and whether it was muted, so a scene change can mute or unmute it while it plays.
let playingClip;
function clipMutedHere(settings, context) {
  return settings.muted || sceneShouldPlay(currentSceneName, settings.mutedSceneNames.map((name) => resolveSceneSetting(name, context)).filter(Boolean));
}
// The program scene from the latest scene event, used to mute clips on scenes listed as muted.
let currentSceneName = '';
// Scene OBS was left on when the broadcast ended; clips stay off there until the scene changes or a broadcast starts.
let sceneAtBroadcastEnd = '';

function serialize(task) {
  operation = operation.then(task, task);
  return operation;
}

function armSafetyNet(context, task) {
  if (safetyTaskId !== undefined) context.schedule.cancel(safetyTaskId);
  safetyTaskId = context.schedule.after(SAFETY_NET_MS, () => serialize(task));
}

// Back off while Streamer.bot is unreachable (for example during its restart) instead of
// retrying every second; the next successful dispatch resets the delay.
let connectionFailures = 0;
function armConnectionRetry(context, task) {
  if (safetyTaskId !== undefined) context.schedule.cancel(safetyTaskId);
  const delay = Math.min(CONNECTION_RETRY_MAX_MS, CONNECTION_RETRY_MS * 2 ** connectionFailures);
  connectionFailures = Math.min(connectionFailures + 1, 16);
  safetyTaskId = context.schedule.after(delay, () => serialize(task));
}

function isPermanentCapabilityError(error) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return error?.name === 'CapabilityDeniedError' || /not (?:granted|approved)|capability denied/iu.test(message);
}

async function pauseForPermission(context, error) {
  disarmSafetyNet(context);
  cancelNextTask(context);
  const state = sanitizeState(await context.state.read());
  const pauseReason = error instanceof Error ? error.message : String(error ?? 'Required Streamer.bot action permission is missing.');
  await context.state.write(toJsonState({ ...state, pendingClipId: undefined, pendingPlaybackId: undefined, permissionPaused: true, pauseReason, pausedAt: new Date().toISOString() }));
  try { await context.overlay.publish(`${context.moduleId}.media.stop`, { fade: true }); } catch { /* Optional overlay may be closed. */ }
}

function disarmSafetyNet(context) {
  if (safetyTaskId === undefined) return;
  context.schedule.cancel(safetyTaskId);
  safetyTaskId = undefined;
}

function cancelNextTask(context) {
  if (nextTaskId === undefined) return;
  context.schedule.cancel(nextTaskId);
  nextTaskId = undefined;
}

function scheduleNext(context, delayMs) {
  cancelNextTask(context);
  nextTaskId = context.schedule.after(delayMs, () => serialize(async () => {
    nextTaskId = undefined;
    if (stopped) return;
    await requestNextClip(context);
  }));
}

async function requestClipList(context) {
  if (stopped) return;
  const state = sanitizeState(await context.state.read());
  if (!state.playbackEnabled || suspendedByMediaSlot) return;
  const settings = readSettings(context);
  // Give the shared Clip Library Cache a short opportunity to publish its snapshot. The
  // legacy action remains a compatibility fallback when that helper is unavailable.
  disarmSafetyNet(context);
  safetyTaskId = context.schedule.after(SHARED_CACHE_WAIT_MS, () => serialize(async () => {
    safetyTaskId = undefined;
    if (stopped) return;
    // Arm before dispatch so an unusually fast relay response cannot race with timer setup.
    armSafetyNet(context, () => requestClipList(context));
    try { await context.streamerbot.runApprovedAction(GET_CLIPS_ACTION_ID, { clipCount: settings.clipCount }); connectionFailures = 0; }
    catch (error) {
      if (isPermanentCapabilityError(error)) await pauseForPermission(context, error);
      else armConnectionRetry(context, () => requestClipList(context));
    }
  }));
}

async function requestClipDownload(context, clipId) {
  if (stopped) return;
  const state = sanitizeState(await context.state.read());
  if (!state.playbackEnabled || suspendedByMediaSlot || state.pendingClipId !== clipId) return;
  armSafetyNet(context, () => requestClipDownload(context, clipId));
  try { await context.streamerbot.runApprovedAction(GET_CLIP_DOWNLOAD_ACTION_ID, { clipId }); connectionFailures = 0; }
  catch (error) {
    if (isPermanentCapabilityError(error)) await pauseForPermission(context, error);
    else armConnectionRetry(context, () => requestClipDownload(context, clipId));
  }
}

// The single entry point for "what should happen now": called on first start, after a fresh clip
// list arrives, and (via onLifecycle below) a fixed pause after each clip finishes. An exhausted
// playable pool asks for one refreshed batch; handleClipsReceived then resets the completed bag
// against that response. This admits newly created clips without repeatedly fetching an unchanged
// response when some returned clips are outside the configured duration range.
async function requestNextClip(context) {
  if (stopped) return;
  const settings = readSettings(context);
  const state = sanitizeState(await context.state.read());
  if (!state.playbackEnabled || suspendedByMediaSlot) return;
  const eligible = filterClipsByDuration(state.clips, settings.minDurationSeconds, settings.maxDurationSeconds);
  if (eligible.length === 0 || eligible.every((clip) => state.seenClipIds.includes(clip.id))) {
    await requestClipList(context);
    return;
  }
  const clip = selectNextClip(eligible, state.seenClipIds);
  if (clip === undefined) { await requestClipList(context); return; }
  await context.state.write(toJsonState({ ...state, pendingClipId: clip.id }));
  await requestClipDownload(context, clip.id);
}

async function handleClipsReceived(event, context) {
  if (stopped) return;
  const incomingClips = Array.isArray(event.payload?.clips) ? event.payload.clips.filter((clip) => clip && typeof clip.id === 'string') : [];
  const state = sanitizeState(await context.state.read());
  const clips = mergeClipPools(incomingClips, state.clips);
  // Drop seen-IDs for clips no longer in the refreshed list (deleted, or aged out of the fetch
  // window) so the rotation pool cannot shrink forever as the underlying clip library changes.
  const clipIds = new Set(clips.map((clip) => clip.id));
  const stillSeenClipIds = state.seenClipIds.filter((id) => clipIds.has(id));
  const settings = readSettings(context);
  const eligible = filterClipsByDuration(clips, settings.minDurationSeconds, settings.maxDurationSeconds);
  // Reset only the playable bag. An unseen clip outside the configured duration range must not
  // prevent a completed playable batch from beginning its next no-repeat cycle.
  const eligibleIds = new Set(eligible.map((clip) => clip.id));
  const seenClipIds = resetCompletedBag(stillSeenClipIds, eligibleIds);
  await context.state.write(toJsonState({ ...state, clips, seenClipIds }));
  // Keep the shared library warm while the player is idle/offline. Previously the snapshot was
  // discarded whenever playback was disabled, so the next BRB activation fell back to the smaller
  // legacy fetch and repeatedly cycled that same subset of clips.
  if (!state.playbackEnabled || suspendedByMediaSlot) return;
  if (state.pendingClipId !== undefined) return;
  disarmSafetyNet(context);
  if (eligible.length === 0) {
    scheduleNext(context, EMPTY_POOL_RETRY_MS);
    return;
  }
  await requestNextClip(context);
}

async function handleClipDownloadReceived(event, context) {
  if (stopped) return;
  const clipId = event.payload?.clipId;
  const landscapeUrl = event.payload?.landscapeUrl;
  if (typeof clipId !== 'string') return;
  const state = sanitizeState(await context.state.read());
  if (!state.playbackEnabled || suspendedByMediaSlot || state.pendingClipId !== clipId) return; // Stale, disabled, suspended, or mismatched response; ignore.
  disarmSafetyNet(context);
  if (event.payload?.success === false || typeof landscapeUrl !== 'string' || landscapeUrl === '') {
    // Twitch occasionally returns clip metadata whose temporary MP4 can no longer be resolved.
    // Complete this candidate in the no-repeat bag and immediately try another instead of
    // requesting the same broken clip every safety-net cycle.
    const seenClipIds = [...new Set([...state.seenClipIds, clipId])];
    await context.state.write(toJsonState({ ...state, seenClipIds, pendingClipId: undefined, pendingPlaybackId: undefined }));
    scheduleNext(context, 1_000);
    return;
  }
  const clip = state.clips.find((candidate) => candidate.id === clipId);
  const settings = readSettings(context);
  const playbackId = `${clipId}-${Date.now()}`;
  await context.state.write(toJsonState({ ...state, pendingPlaybackId: playbackId }));
  // Keep retrying until this exact playback reports that it started. A publication sent while the
  // browser source is closed or reconnecting is therefore recoverable instead of stalling forever.
  armSafetyNet(context, () => requestClipDownload(context, clipId));
  // Preparing a full clip file can outlive the framework's five-second event budget. Keep that
  // work outside the serialized event handler so a slow Twitch CDN response cannot time out and
  // revoke this optional module's capabilities for the rest of the stream.
  void prepareAndPublishClip(context, { clipId, playbackId, landscapeUrl, clip, settings });
}

async function prepareAndPublishClip(context, { clipId, playbackId, landscapeUrl, clip, settings }) {
  let playbackUrl = landscapeUrl;
  if (settings.cacheVideo) {
    try { playbackUrl = (await context.mediaCache.fetch({ sourceUrl: landscapeUrl, cacheKey: clipId, ttlSeconds: settings.cacheTtlHours * 3_600, maximumBytes: settings.cacheMaximumFileMb * 1_048_576 })).url; }
    catch {
      // The directly playable Twitch URL is still a safe fallback when private caching fails.
      playbackUrl = landscapeUrl;
    }
  }
  if (stopped) return;
  try {
    const current = sanitizeState(await context.state.read());
    if (!current.playbackEnabled || suspendedByMediaSlot || current.pendingClipId !== clipId || current.pendingPlaybackId !== playbackId) return;
    const muted = clipMutedHere(settings, context);
    playingClip = { playbackId, muted };
    await context.overlay.publish(`${context.moduleId}.media.play`, {
      playbackId,
      url: playbackUrl,
      // Scenes with their own music (Starting Soon by default) play clips silently.
      muted,
      volume: settings.volume,
      // When SprigCast is the streaming app and its video source is set up, the clip plays there (its Web pages can't play H.264).
      ...(settings.sprigcastVideoSource ? { appVideo: true } : {}),
      ...(clip?.thumbnailUrl ? { posterUrl: clip.thumbnailUrl } : {}),
      ...(clip?.title ? { title: clip.title } : {}),
      ...(typeof clip?.durationSeconds === 'number' ? { durationMs: Math.round(clip.durationSeconds * 1_000) } : {}),
      // The category's box art, joined to the clip's border wherever the creator placed it.
      ...(settings.coverArt && coverArtUrl(clip?.gameId) ? { coverArt: { url: coverArtUrl(clip.gameId), position: settings.coverArtPosition, offsetX: settings.coverArtOffsetX, offsetY: settings.coverArtOffsetY, size: settings.coverArtSize } } : {}),
      frame: settings.clipBorder ? { color: settings.clipBorderColor, width: settings.clipBorderWidth } : { width: 0 },
    }, { lane: 'media' });
  } catch {
    // The armed safety net retries without failing or stopping the optional module.
  }
}

export default {
  manifest,
  required: false,
  async start(context) {
    connectionFailures = 0;
    operation = Promise.resolve();
    stopped = false;
    sceneAtBroadcastEnd = '';
    lifecycleUnsubscribe = context.overlay.onLifecycle((event) => { void serialize(() => onLifecycle(event, context)); });
    mediaSlotUnsubscribe = context.mediaSlot.onChange((slot) => serialize(() => onMediaSlotChanged(slot, context)));
    const slot = context.mediaSlot.current();
    suspendedByMediaSlot = typeof slot.ownerModuleId === 'string' && slot.ownerModuleId !== context.moduleId;
    // Playback is deliberately session-scoped. A prior run's enabled flag must never make clips
    // start merely because StreamBridge restarted; only the creator-controlled Enable action may
    // begin a new session. Preserve the rotation bag, but clear stale in-flight playback state.
    const state = sanitizeState(await context.state.read());
    await context.state.write(toJsonState({ clips: state.clips, seenClipIds: state.seenClipIds, playbackEnabled: false, permissionPaused: false }));
    try { await context.overlay.publish(`${context.moduleId}.media.stop`, { fade: true }); } catch { /* Optional overlay may be closed. */ }
  },
  async stop(context) {
    stopped = true;
    disarmSafetyNet(context);
    cancelNextTask(context);
    lifecycleUnsubscribe?.();
    lifecycleUnsubscribe = undefined;
    mediaSlotUnsubscribe?.();
    mediaSlotUnsubscribe = undefined;
    await operation.catch(() => undefined);
    const state = sanitizeState(await context.state.read().catch(() => ({})));
    await context.state.write(toJsonState({ clips: state.clips, seenClipIds: state.seenClipIds, playbackEnabled: false, permissionPaused: false })).catch(() => undefined);
    await context.overlay.publish(`${context.moduleId}.media.stop`, { fade: true }).catch(() => undefined);
    operation = Promise.resolve();
    suspendedByMediaSlot = false;
  },
  async onEvent(event, context) {
    return serialize(async () => {
      if (stopped) return;
      if (event.eventType === GET_CLIPS_EVENT || event.eventType === SHARED_CLIPS_EVENT) return handleClipsReceived(event, context);
      if (event.eventType === GET_CLIP_DOWNLOAD_EVENT) return handleClipDownloadReceived(event, context);
      if (event.eventType === CONTROL_EVENT) return handleControl(event, context);
      if (event.eventType === 'stream.scene-changed' || event.eventType === 'system.scene-catalog') return handleSceneChanged(event, context);
      // The broadcast ended: stop fetching and playing clips even if OBS stays on a clip scene such as Ending Soon.
      // The next change to a clip scene (for example Starting Soon before the next stream) starts playback again.
      if (event.eventType === 'system.broadcast-stopped' && event.metadata?.simulated !== true) {
        sceneAtBroadcastEnd = normalizedSceneName(currentSceneName) || '';
        return setPlaybackEnabled(false, context);
      }
      // The streaming app went live: if it is already on a clip scene (for example Be Right Back), start now.
      // The event names the scene on air, which StreamBridge may never have reported as a change (picked before it started).
      if (event.eventType === 'system.broadcast-started' && event.metadata?.simulated !== true) {
        sceneAtBroadcastEnd = '';
        if (normalizedSceneName(event.payload?.sceneName)) currentSceneName = event.payload.sceneName;
        return startIfOnClipScene(context);
      }
    });
  },
};

async function setPlaybackEnabled(enabled, context) {
  return handleControl({ payload: { enabled } }, context);
}

// Scene automation only starts clips while the creator's streaming app (OBS, SprigCast, Meld or
// Streamlabs) reports it is streaming. Offline, closed or not answering means nothing starts. The
// Control Panel's Start clips button and the Streamer.bot Enable action still work as a manual test.
function streamingAppLive(context) {
  const status = context.streaming;
  // A host without the streaming status (older core or a bare unit-test context) keeps the old behaviour.
  if (status === undefined || status === null) return true;
  return status.live === true;
}

async function startIfOnClipScene(context) {
  const settings = readSettings(context);
  const automaticSceneNames = settings.automaticSceneNames.map((name) => resolveSceneSetting(name, context)).filter(Boolean);
  if (automaticSceneNames.length === 0 || !normalizedSceneName(currentSceneName)) return;
  if (sceneShouldPlay(currentSceneName, automaticSceneNames)) await setPlaybackEnabled(true, context);
}

async function handleSceneChanged(event, context) {
  if (event.metadata?.simulated === true) return;
  const settings = readSettings(context);
  const latestScene = event.payload?.sceneName ?? event.payload?.currentScene;
  if (normalizedSceneName(latestScene)) currentSceneName = latestScene;
  // The clip already playing follows the new scene's sound: silent on Starting Soon, heard on Be Right Back.
  if (normalizedSceneName(latestScene) && playingClip) {
    const muted = clipMutedHere(settings, context);
    if (muted !== playingClip.muted) {
      playingClip = { ...playingClip, muted };
      try { await context.overlay.publish(`${context.moduleId}.media.mute`, { playbackId: playingClip.playbackId, muted }); } catch { /* Optional overlay may be closed. */ }
    }
  }
  const automaticSceneNames = settings.automaticSceneNames.map((name) => resolveSceneSetting(name, context)).filter(Boolean);
  if (automaticSceneNames.length === 0) return;
  const sceneName = event.payload?.sceneName ?? event.payload?.currentScene;
  if (!normalizedSceneName(sceneName)) return;
  const enabled = sceneShouldPlay(sceneName, automaticSceneNames);
  // Not streaming: a clip scene does not start clips (stopping still works as before).
  if (enabled && !streamingAppLive(context)) return;
  // Scene snapshots keep arriving after the stream ends; the scene OBS was left on must not restart the clips.
  if (sceneAtBroadcastEnd !== '') {
    if (normalizedSceneName(sceneName) === sceneAtBroadcastEnd) return;
    sceneAtBroadcastEnd = '';
  }
  if (enabled || settings.stopOutsideAutomaticScenes) await setPlaybackEnabled(enabled, context);
}

async function handleControl(event, context) {
  if (typeof event.payload?.enabled !== 'boolean') return;
  const state = sanitizeState(await context.state.read());
  if (event.payload.enabled === state.playbackEnabled && !state.permissionPaused) return;
  disarmSafetyNet(context);
  cancelNextTask(context);
  if (!event.payload.enabled) {
    await context.state.write(toJsonState({ clips: state.clips, seenClipIds: state.seenClipIds, playbackEnabled: false, permissionPaused: false }));
    try { await context.overlay.publish(`${context.moduleId}.media.stop`, { fade: true }); } catch { /* Optional overlay may be closed. */ }
    return;
  }
  await context.state.write(toJsonState({ clips: state.clips, seenClipIds: state.seenClipIds, playbackEnabled: true, permissionPaused: false }));
  if (suspendedByMediaSlot) return;
  await requestNextClip(context);
}

async function onMediaSlotChanged(slot, context) {
  if (stopped) return;
  const shouldSuspend = typeof slot?.ownerModuleId === 'string' && slot.ownerModuleId !== context.moduleId;
  if (shouldSuspend === suspendedByMediaSlot) return;
  suspendedByMediaSlot = shouldSuspend;
  disarmSafetyNet(context); cancelNextTask(context);
  const state = sanitizeState(await context.state.read());
  if (shouldSuspend) {
    // Keep the creator's Enable state and no-repeat bag, but discard the interrupted in-flight
    // request so a released slot starts a clean clip instead of accepting a stale response.
    await context.state.write(toJsonState({ clips: state.clips, seenClipIds: state.seenClipIds, playbackEnabled: state.playbackEnabled }));
    if (state.playbackEnabled) {
      try { await context.overlay.publish(`${context.moduleId}.media.stop`, { fade: true }); } catch { /* Optional overlay may be closed. */ }
    }
    return;
  }
  if (state.playbackEnabled) scheduleNext(context, 1_000);
}

// The real driver of playback pacing: the next clip is requested a fixed pause after the current
// one actually finishes (reported by the overlay itself, so it reflects the clip's true length),
// not on any independent wall-clock timer -- matching how "minutes between rotations" used to
// work, which played clips on a schedule with no relationship to how long the current one was.
async function onLifecycle(event, context) {
  if (stopped) return;
  const state = sanitizeState(await context.state.read());
  if (!state.playbackEnabled || suspendedByMediaSlot || state.pendingClipId === undefined || state.pendingPlaybackId !== event.playbackId) return;
  if (event.phase === 'loading') return;
  if (event.phase === 'started' || event.phase === 'heartbeat') { disarmSafetyNet(context); return; }
  if (event.phase !== 'ended' && event.phase !== 'stopped' && event.phase !== 'failed' && event.phase !== 'timeout') return;
  disarmSafetyNet(context);
  // Complete a failed candidate in this no-repeat pass too. Re-requesting the same broken URL
  // every five seconds can exhaust the broker's bounded Streamer.bot action budget and prevent
  // every later clip from being tried. The candidate becomes eligible again on the next pool.
  const seenClipIds = [...new Set([...state.seenClipIds, state.pendingClipId])];
  await context.state.write(toJsonState({ clips: state.clips, seenClipIds, playbackEnabled: true }));
  const settings = readSettings(context);
  // The configured pause is the complete post-clip wait. The overlay's short fade runs inside
  // that window instead of adding an undocumented delay on top of the creator's setting.
  const delayMs = event.phase === 'ended' ? Math.max(settings.secondsBetweenClips * 1_000, 1_000) : RETRY_DELAY_MS;
  scheduleNext(context, delayMs);
}
