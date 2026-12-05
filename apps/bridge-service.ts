import { LocalAudioFolderService } from '../bridge/services/local-audio-folder.js';
import { FacebookTimedOutput } from '../bridge/adapters/facebook-timed-output.js';
import { DirectSceneHardwareSync } from '../bridge/services/direct-scene-hardware-sync.js';
import { isNestingSceneName, nestingScenesFrom } from '../bridge/core/nesting-scene-filter.js';
import { DirectSceneEventSync } from '../bridge/services/direct-scene-event-sync.js';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { StreamBridge } from '../bridge/core/bridge.js';
import { adapterContractFingerprints, createDefaultAdapterRegistry } from '../bridge/adapters/registry.js';
import { FacebookPageAdapter } from '../bridge/adapters/facebook-page-adapter.js';
import { DiagnosticsServer, activeLivePlatforms } from '../bridge/services/http-server.js';
import { detectManagedInstallRoot, rememberInstallLocation } from '../bridge/services/install-location-service.js';
import { loadConfigWithNotices } from '../bridge/services/config-loader.js';
import { StructuredLogger } from '../bridge/services/logger.js';
import { FileDeduplicationStore, NoopDeduplicationStore } from '../bridge/services/deduplication-store.js';
import { resolveControlToken } from '../bridge/services/control-token.js';
import { BrowserOverlayHub } from '../bridge/services/browser-overlay-hub.js';
import { OverlayOutputStore } from '../bridge/services/overlay-output-store.js';
import { setOverlayLanguage } from '../bridge/core/browser-overlay.js';
import { buildNormalizedEvent } from '../bridge/adapters/normalization.js';
import { createInstalledModuleRegistry } from '../bridge/core/installed-modules.js';
import { StreamerBotAdapter } from '../bridge/adapters/streamerbot-adapter.js';
import { StreamerBotPlatformWatch } from '../bridge/services/streamerbot-platform-watch.js';
import { readObsWebSocketSettings } from '../bridge/services/obs-websocket-settings.js';
import { inspectObsEnvironment } from '../bridge/services/obs-environment-doctor.js';
import { inspectOverlayLinks } from '../bridge/services/overlay-link-doctor.js';
import { inspectImportDrift } from '../bridge/services/streamerbot-import-drift.js';
import { AppUpdateWatch } from '../bridge/services/app-update-watch.js';
import { analyzeOverlayLayout } from '../bridge/services/overlay-layout-check.js';
import { WizardService } from '../bridge/services/wizard-service.js';
import { ScheduledReliabilityPreflightService } from '../bridge/services/scheduled-reliability-preflight-service.js';
import { WizardConfigurationGateway } from '../bridge/services/wizard-configuration.js';
import { FileCommandSyncStore } from '../bridge/services/command-sync-store.js';
import type { PlatformCapabilityId } from '../bridge/contracts/v2/capability.js';
import { FileDeliveryOutboxStore } from '../bridge/services/delivery-outbox-store.js';
import { AddOnWizardService } from '../bridge/services/addon-wizard-service.js';
import { DataBackupService } from '../bridge/services/data-backup-service.js';
import { AddOnCapabilityBroker } from '../bridge/core/addon-capability-broker.js';
import { ReleaseUpdateService } from '../bridge/services/release-update-service.js';
import { AddOnUpdateService } from '../bridge/services/addon-update-service.js';
import { CORE_CONTRACT_VERSION } from '../bridge/contracts/v2/common.js';
import { STREAMBRIDGE_VERSION } from '../bridge/version.js';
import { OUTBOUND_PLATFORM_VALUES, OutboundMessageRouter } from '../bridge/core/outbound-message-router.js';
import { SprigCastClipVideo } from '../bridge/services/sprigcast-clip-video.js';
import { EdgeClipWindow } from '../bridge/services/edge-clip-window.js';
import { ClipMediaCache } from '../bridge/services/clip-media-cache.js';
import { SnapStudio } from '../bridge/services/snap-studio.js';
import { CommandDirectoryService } from '../bridge/services/command-directory.js';
import { CommandDirectoryResponder } from '../bridge/services/command-directory-responder.js';
import { ChatEmoteService } from '../bridge/services/chat-emote-service.js';
import { ChatGifService } from '../bridge/services/chat-gif-service.js';
import { StreamerBotLauncherService } from '../bridge/services/streamerbot-launcher-service.js';
import { AutomaticUpdateMonitor } from '../bridge/services/automatic-update-monitor.js';
import { IdleUpdateService } from '../bridge/services/idle-update-service.js';
import { coreAcceptanceFingerprints } from '../bridge/services/acceptance-fingerprints.js';
import { StreamerBotUniversalImportService } from '../bridge/services/streamerbot-universal-import-service.js';
import { WebsiteCompanionService } from '../bridge/services/website-companion-service.js';
import { LiveAcceptanceService } from '../bridge/services/live-acceptance-service.js';
import { readBuildProvenance } from '../bridge/services/build-provenance-service.js';
import { ObsSourceInventoryService } from '../bridge/services/obs-source-inventory-service.js';
import { ReleaseReadinessService } from '../bridge/services/release-readiness-service.js';
import { SceneCatalogService, SCENE_CATALOG_ACTION_ID } from '../bridge/services/scene-catalog-service.js';
import { StreamerBotTriggerAssuranceService } from '../bridge/services/streamerbot-trigger-assurance-service.js';
import { ObsDirectSceneClient } from '../bridge/services/obs-direct-scene-client.js';
import { ScreenshotCourierService } from '../bridge/services/screenshot-courier-service.js';
import { DiscordWebhookVault } from '../bridge/services/discord-webhook-vault.js';
import { moduleAllowed, settingsForPlan } from '../bridge/services/licence-plan.js';
import { LicenceService } from '../bridge/services/licence-service.js';
import { KeyLightService } from '../bridge/services/key-light-service.js';
import { HostedPagesService } from '../bridge/services/hosted-pages-service.js';
import { PHONE_REMOTE_PORT_OFFSET, PhoneRemoteServer, PhoneRemoteService } from '../bridge/services/phone-remote-server.js';
import { PhoneFirewall } from '../bridge/services/phone-firewall.js';
import { SignInStartService } from '../bridge/services/sign-in-start-service.js';
import { StreamSummaryService } from '../bridge/services/stream-summary-service.js';
import { WindowsDpapiCredentialProtector } from '../bridge/services/broadcast-connection-vault-service.js';
import { ObsBroadcastStateMonitor } from '../bridge/services/obs-broadcast-state-monitor.js';
import { ObsOutputHealthMonitor } from '../bridge/services/obs-output-health-monitor.js';
import { TikTokLiveReminder } from '../bridge/services/tiktok-live-reminder.js';
import { TikTokLiveAutomation } from '../bridge/services/tiktok-live-automation.js';
import { livePlatformsFrom, onSprigCastAppEvent } from '../bridge/services/sprigcast-direct-scene-client.js';
import { STREAM_STATUS_LIVE, STREAM_STATUS_NOT_LIVE, TikTokLiveStudioControl } from '../bridge/services/tiktok-live-studio-control.js';
import { OperationalReliabilityService } from '../bridge/services/operational-reliability-service.js';
import { BroadcastConnectionVaultService, type ResolvedBroadcastConnection } from '../bridge/services/broadcast-connection-vault-service.js';
import { DirectSceneConnectionManager } from '../bridge/services/direct-scene-connection-manager.js';
import { StreamerBotCompatibilityFeedService } from '../bridge/services/streamerbot-compatibility-feed-service.js';
import { LogLifecycleStatusService } from '../bridge/services/log-lifecycle-status-service.js';
import { removeStaleTemporaryFiles } from '../bridge/services/stale-temporary-files.js';
import { inspectStreamerBotCaptionReadiness, LiveCaptionService } from '../bridge/services/live-caption-service.js';
import { ViewerCountService, type ViewerCountPlatform } from '../bridge/services/viewer-count-service.js';
import { TikFinityViewerSource } from '../bridge/services/tikfinity-viewer-source.js';
import { StreamerBotEventRelay } from '../bridge/adapters/streamerbot-event-relay.js';
import { VoiceRelayHandoffService } from '../bridge/services/voice-relay-handoff-service.js';
import { ConsolePresenceService, ConsolePresenceVault, PlayStationPresenceClient, XboxPresenceClient, CONSOLE_PLATFORMS, type ConsolePlatform } from '../bridge/services/console-presence.js';
import { ControlPanelService } from '../bridge/services/control-panel-service.js';
import { RewardQueueWatch } from '../bridge/services/reward-queue-watch.js';
import { CATEGORY_PILOT_MODULE_ID, StreamInfoService, consoleDetectedEvent, consolePresenceSettings } from '../bridge/services/stream-info-service.js';

const TIMED_MESSAGE_OUTPUT_ACTION_ID = '7d107c29-1127-5bb1-ae8b-6f04d89a71d4';

const configPath = await resolveRuntimeConfigPath();
const dataRoot = resolve(process.env['THSV_STREAMBRIDGE_DATA_ROOT']?.trim() || 'data');
const addOnsRoot = resolve(process.env['THSV_STREAMBRIDGE_ADDONS_ROOT']?.trim() || join(dataRoot, 'addons'));
const addOnStateRoot = resolve(process.env['THSV_STREAMBRIDGE_ADDON_STATE_ROOT']?.trim() || join(addOnsRoot, '.state'));
const loadedConfig = await loadConfigWithNotices(configPath);
const logger = new StructuredLogger(loadedConfig.config.logging.level, loadedConfig.config.logging.directory, loadedConfig.config.logging.maxFileBytes, loadedConfig.config.logging.backups);
const licence = new LicenceService(dataRoot, { protector: new WindowsDpapiCredentialProtector(), logger });
await licence.start().catch((error: unknown) => logger.warn('The saved licence could not be loaded', { error }));
// The free or Pro plan is read once, here, and stays in force until the next start: nothing is switched off or on
// in the middle of a stream. While the plan is not enforced (the whole beta) this changes nothing at all.
const licenceAtStart = licence.status();
const planAtStart = licenceAtStart.plan;
// Facebook keeps its own on/off switch, so it is counted here like the platforms in the settings file.
const facebookSwitchedOn = await FacebookPageAdapter.savedEnabled(dataRoot);
const plannedSettings = settingsForPlan(planAtStart, loadedConfig.config, licenceAtStart.freePlatforms, facebookSwitchedOn ? ['facebook'] : []);
const config = plannedSettings.config;
const withheldModules: string[] = [];
if (plannedSettings.withheldPlatforms.length > 0) logger.info('Platforms left off: the free plan connects fewer platforms at once', { platforms: plannedSettings.withheldPlatforms });
for (const notice of loadedConfig.notices) logger.warn(notice.message, { code: notice.code, configPath: resolve(configPath), ignoredPaths: notice.paths });
void removeStaleTemporaryFiles([dataRoot, addOnStateRoot]).then((removed) => { if (removed.length > 0) logger.info('Removed old half-written save files', { count: removed.length }); }).catch(() => undefined);
const streamerBotEventRelay = new StreamerBotEventRelay();
const facebook = new FacebookPageAdapter(dataRoot);
if (plannedSettings.withheldPlatforms.includes('facebook')) facebook.holdForPlan();
const registry = createDefaultAdapterRegistry(config, logger, streamerBotEventRelay, facebook);
const inputs = registry.createInputs(config.platforms);
const outputs = [...registry.createOutputs(config.outputs), new FacebookTimedOutput(facebook, dataRoot, config.streamerbot.testMode)];
const streamerBotInspector = outputs.find((output): output is StreamerBotAdapter => output instanceof StreamerBotAdapter);
const deduplicationStore = config.deduplication.persistAcrossRestarts
  ? new FileDeduplicationStore(config.deduplication.stateFile, logger)
  : new NoopDeduplicationStore();
const controlToken = await resolveControlToken(config.security.controlTokenEnv, config.security.controlTokenFile);
logger.addSensitiveValue(controlToken);
logger.addSensitiveValue(process.env[config.streamerbot.passwordEnv]);
logger.addSensitiveValue(process.env['THSV_STREAMLABS_REMOTE_TOKEN']);
// Notices when Streamer.bot itself loses Twitch, YouTube or Kick, which otherwise goes unseen until chat stops.
const streamerBotPlatformWatch = new StreamerBotPlatformWatch({
  query: async () => await streamerBotInspector?.inspectBroadcasterConnections(),
  enabledPlatforms: () => Object.entries(config.platforms).filter(([, platform]) => platform.enabled && platform.inputEnabled).map(([platformId]) => platformId),
  logger,
});
const enabledPlatformIds = new Set(Object.entries(config.platforms).filter(([, platform]) => platform.enabled && platform.inputEnabled).map(([platformId]) => platformId));
const liveRecoveryPlatformIds = [...enabledPlatformIds].filter((platform) => ['twitch', 'youtube', 'kick', 'tiktok'].includes(platform));
const capabilityReports = registry.capabilityReports(config.platforms);
const availableCapabilities = new Set<PlatformCapabilityId>(capabilityReports.filter((report) => enabledPlatformIds.has(report.platform)).flatMap((report) => Object.entries(report.capabilities).filter(([, support]) => support.supported).map(([capability]) => capability as PlatformCapabilityId)));
setOverlayLanguage(config.language);
const overlayHub = new BrowserOverlayHub(logger, config.browserOverlay);
overlayHub.rememberSeenOverlays(join(dataRoot, 'state', 'overlay-seen.json'));
const liveCaptions = new LiveCaptionService(config.liveCaptions, overlayHub, streamerBotEventRelay, logger);
const viewerCounts = new ViewerCountService(overlayHub, streamerBotEventRelay, logger);
// TikTok viewers come from TikFinity's local Event API (only when TikTok is on); Facebook's from the Page connection.
const tikfinityViewers = new TikFinityViewerSource((viewers) => viewerCounts.report('tiktok', viewers), logger);
facebook.onViewerCount((viewers) => viewerCounts.report('facebook', viewers));
const chatEmotes = new ChatEmoteService(logger);
overlayHub.setEmoteWallPool(() => chatEmotes.sample());
const chatGifs = new ChatGifService();
streamerBotEventRelay.subscribe((message) => { chatGifs.observe(message); });
const clipMediaCache = new ClipMediaCache(join(dataRoot, 'runtime', 'clip-media-cache'));
const sweepClipMediaCache = (): void => { void clipMediaCache.sweep().catch((error: unknown) => logger.warn('Clip cache cleanup failed', { error })); };
sweepClipMediaCache();
setInterval(sweepClipMediaCache, 60 * 60 * 1_000).unref();
// Discord webhooks are saved once and shared by Discord screenshots and every Discord add-on.
const discordWebhooks = new DiscordWebhookVault(dataRoot, { protector: new WindowsDpapiCredentialProtector(), logger });
await discordWebhooks.start().catch((error: unknown) => logger.warn('Discord webhooks could not be loaded', { error }));
const streamSummary = new StreamSummaryService(join(dataRoot, 'state', 'stream-summaries.json'));
await streamSummary.start();
logger.onProblem = (level, message) => streamSummary.observeProblem(level, message);
// An overlay that was on screen in OBS and did not come back within a minute shows under Last stream.
overlayHub.onOverlayDropped = (label) => { if (streamSummary.status().live) logger.warn(`Overlay disconnected from OBS during the stream: ${label}`, { overlay: label }); };
const keyLights = new KeyLightService(join(dataRoot, 'configuration', 'key-lights.json'), logger);
await keyLights.start();
const hostedPages = new HostedPagesService(join(dataRoot, 'configuration', 'hosted-pages.json'));
await hostedPages.start();
// Phone Control Panel: off until the creator turns it on; then a paired phone on the home Wi-Fi can use the Control Panel.
const phonePort = config.service.port + PHONE_REMOTE_PORT_OFFSET;
const phones = new HostedPagesService(join(dataRoot, 'configuration', 'phone-remote.json'), Date.now, { turnOn: 'Turn on the Phone Control Panel first.', devices: 'phones', device: 'Phone' });
const phoneRemote = new PhoneRemoteService(phones, new PhoneRemoteServer({ devices: phones, port: phonePort, bridgePort: config.service.port, controlToken, logger }), phonePort, logger, new PhoneFirewall(phonePort));
const voiceRelayHandoff = new VoiceRelayHandoffService(dataRoot);
await voiceRelayHandoff.start().catch((error: unknown) => logger.warn('Voice Relay secure handoff cleanup could not start', { error }));
const outboundRouter = new OutboundMessageRouter({ send: async (platform, message, _part, _totalParts, signal) => {
  if (platform === 'facebook') {
    signal?.throwIfAborted();
    if (config.streamerbot.testMode) return;
    await facebook.postTimedComment(message);
    return;
  }
  if (streamerBotInspector === undefined) throw new Error('Streamer.bot output is not configured.');
  await streamerBotInspector.runApprovedAction(TIMED_MESSAGE_OUTPUT_ACTION_ID, {
    multiTimedValid: true,
    multiTimedSelectedMessage: message,
    multiTimedSelectedMessages: '{}',
    multiTimedDeliveryPlatforms: JSON.stringify([platform]),
    multiTimedSimulated: config.streamerbot.testMode,
  }, signal);
} }, (platform) => enabledPlatformIds.has(platform));
const dockChatPlatforms = OUTBOUND_PLATFORM_VALUES.filter((platform) => enabledPlatformIds.has(platform));
const dockOutboundRouter = new OutboundMessageRouter({ send: async (platform, message, _part, _totalParts, signal) => {
  if (platform === 'facebook') {
    signal?.throwIfAborted();
    if (config.streamerbot.testMode) return;
    await facebook.postTimedComment(message);
    return;
  }
  if (streamerBotInspector === undefined) throw new Error('Streamer.bot output is not configured.');
  await streamerBotInspector.runApprovedAction(TIMED_MESSAGE_OUTPUT_ACTION_ID, {
    multiTimedValid: true,
    multiTimedSelectedMessage: message,
    multiTimedSelectedMessages: '{}',
    multiTimedDeliveryPlatforms: JSON.stringify([platform]),
    multiTimedSimulated: config.streamerbot.testMode,
    multiTimedUseBotAccount: false,
    // Prefer the connected creator identity in the interactive dock, but do not
    // silently lose the message when that account cannot send on the platform.
    multiTimedAllowAccountFallback: true,
  }, signal);
} });
const localAudioFolders = new LocalAudioFolderService();
const overlayOutput = new OverlayOutputStore(join(dataRoot, 'configuration', 'overlay-output.json'));
const capabilityBroker = new AddOnCapabilityBroker(logger, addOnStateRoot, {
  overlayOutput: { mode: (moduleId) => overlayOutput.mode(moduleId), overlayOpen: (moduleId) => overlayHub.addOnOverlayOpen(moduleId), livePlatforms: () => overlayHub.livePlatformList() },
  sceneRoles: () => config.sceneRoles,
  ...(streamerBotInspector === undefined ? {} : { runStreamerBotAction: (actionId, argumentsValue, signal) => streamerBotInspector.runApprovedAction(actionId, argumentsValue, signal), administerReward: (request) => streamerBotInspector.requestRewardAdministration(request) }),
  prepareStreamerBotAction: (moduleId, actionId, argumentsValue) => voiceRelayHandoff.prepare(moduleId, actionId, argumentsValue, config.streamerbot.testMode),
  publishOverlay: async (moduleId, topic, payload, options) => overlayHub.publishAddOn(moduleId, topic, payload, options),
  subscribeOverlayLifecycle: (moduleId, listener) => overlayHub.subscribeAddOnLifecycle(moduleId, listener),
  routeOutboundMessage: (request, signal) => outboundRouter.route(request, signal),
  publishProviderEvent: async (event) => {
    await activeBridge.ingest(event);
  },
  cacheClipMedia: (moduleId, request, signal) => clipMediaCache.fetch(moduleId, request, signal),
  listAudioFolder: async (_moduleId, folder) => await localAudioFolders.list(folder),
  // Snap Studio is created further down with the scene connections; Snap only asks for pictures after startup.
  captureSnapshot: async (_moduleId, request) => await snapStudio.capture(request),
  // Scene connections are created further down too; extensions only drive the streaming app after startup.
  broadcast: {
    app: async () => { const state = await directSceneConnections.streamingApp(); return { ...(state.app === undefined ? {} : { app: state.app }), connected: state.app !== undefined && state.connected.includes(state.app), operations: state.app === undefined ? [] : state.operations[state.app] }; },
    switchScene: async (sceneName) => { await directSceneConnections.switchScene(sceneName); },
    setFilter: async (sourceName, filterName, enabled) => { await directSceneConnections.setFilter(sourceName, filterName, enabled); },
    stopStreaming: async () => { await directSceneConnections.stopStreaming(); },
    spinSource: async (sourceName, seconds) => { await directSceneConnections.spinSource(sourceName, seconds); },
    runEffect: async (effect, target, seconds) => { await directSceneConnections.runSprigCastEffect(effect, target, seconds); },
  },
  communityName: () => config.community.name,
  // The broadcast monitor is created further down; it follows the creator's streaming app (all four apps).
  streamingLive: () => obsBroadcastMonitor.live(),
  discordWebhooks: { options: () => discordWebhooks.options(), post: (webhookId, request, signal) => discordWebhooks.post(webhookId, request, signal) },
});
const addOnWizard = new AddOnWizardService(addOnsRoot, addOnStateRoot);
addOnWizard.useLanguage(config.language);
addOnWizard.onApprovedActionsChanged((moduleId, actionIds) => capabilityBroker.updateApprovedActionIds(moduleId, actionIds));
const bundledExtensionUpdate = await addOnWizard.updateInstalledBundledExtensions();
if ((bundledExtensionUpdate['updated'] as readonly unknown[]).length > 0 || (bundledExtensionUpdate['added'] as readonly unknown[]).length > 0) logger.info('Updated installed bundled extensions from the verified Bridge release', bundledExtensionUpdate);
// "Your data": a restore chosen in the wizard is applied here, before any extension starts.
const dataBackups = new DataBackupService({
  stateRoot: addOnStateRoot,
  backupDirectory: join(dataRoot, 'backups', 'data'),
  version: STREAMBRIDGE_VERSION,
  modules: async () => await addOnWizard.dataModules(),
  checkSettings: (schema, value) => addOnWizard.checkRestoredSettings(schema, value),
  configuration: async () => await wizard.exportConfiguration(),
  logger,
});
await dataBackups.applyPendingRestore().catch((error: unknown) => logger.warn('A staged data restore could not be applied', { error }));
const modules = await createInstalledModuleRegistry(logger, addOnsRoot, availableCapabilities, capabilityBroker, addOnStateRoot, config.language, (moduleId) => moduleAllowed(planAtStart, moduleId), (moduleId) => withheldModules.push(moduleId));
licence.noteStart({ tier: planAtStart.tier, enforced: planAtStart.enforced, withheldPlatforms: plannedSettings.withheldPlatforms, withheldModules });
const commandDirectory = new CommandDirectoryService(config, modules, { historyPath: join(dataRoot, 'state', 'command-directory-publication-history.json') }, streamerBotInspector);
await commandDirectory.start();
const commandDirectoryResponder = new CommandDirectoryResponder(commandDirectory, outboundRouter, logger);
const deliveryOutboxStore = new FileDeliveryOutboxStore(config.streamerbot.deliveryStateFile);
const activeBridge = new StreamBridge(config, logger, { inputs, outputs, deduplicationStore, deliveryOutboxStore, modules });
// The Stream info pop-out applies titles and categories right away, and Category Pilot can ask
// Xbox and PlayStation which game is running. Console sign-ins are Windows-protected.
const consoleVault = new ConsolePresenceVault(dataRoot, { protector: new WindowsDpapiCredentialProtector(), redact: (value) => logger.addSensitiveValue(value) });
await consoleVault.start().catch((error: unknown) => logger.warn('Console sign-ins could not be loaded', { error }));
const consolePresence = new ConsolePresenceService({
  vault: consoleVault,
  xbox: new XboxPresenceClient(),
  playstation: new PlayStationPresenceClient(fetch, Date.now, (value) => logger.addSensitiveValue(value)),
  settings: () => consolePresenceSettings(modules.runningModule(CATEGORY_PILOT_MODULE_ID)),
  isLive: () => activeLivePlatforms(activeBridge.diagnostics()).length > 0,
  emit: async (detection) => { await activeBridge.ingest(consoleDetectedEvent(detection.platform, detection.titleName)); },
  logger,
});
const streamInfo = new StreamInfoService({
  runningModule: (moduleId) => modules.runningModule(moduleId),
  streamerBotConnected: () => streamerBotInspector?.status()['state'] === 'connected',
  ingest: async (event) => await activeBridge.ingest(event),
  consoleStatus: () => consolePresence.status(),
});
// The Control Panel pop-out: a tab per extension, its actions, and a few settings that apply live.
// Remembers Twitch rewards that skip the reward queue, so the setup checklist can explain why a refund failed.
const rewardQueue = new RewardQueueWatch(join(dataRoot, 'runtime', 'reward-queue.json'));
await rewardQueue.load();
activeBridge.subscribe((event) => { rewardQueue.observe(event); });
const controlPanel = new ControlPanelService({
  listAddOns: async () => await addOnWizard.list(),
  runningModule: (moduleId) => modules.runningModule(moduleId),
  controlPanel: async (moduleId, request, controlEvent) => await modules.controlPanel(moduleId, request, controlEvent),
  saveSettings: async (moduleId, settings) => await addOnWizard.saveSettings(moduleId, settings),
  updateSettings: (moduleId, settings) => { modules.updateSettings(moduleId, settings); },
});
activeBridge.subscribe((event) => {
  streamInfo.observe(event);
  if ((event.eventType === 'stream.online' || event.eventType === 'stream.offline') && !event.metadata.simulated) setTimeout(() => consolePresence.refresh(), 0).unref();
});
const isConsolePlatform = (value: unknown): value is ConsolePlatform => typeof value === 'string' && (CONSOLE_PLATFORMS as readonly string[]).includes(value);
const installedAddOns = await addOnWizard.list();
const buildProvenance = await readBuildProvenance(dataRoot);
const releaseUpdates = new ReleaseUpdateService(STREAMBRIDGE_VERSION, undefined, undefined, join(dataRoot, 'updates'));
// After a one-click core update, its verified archive and unpacked staging folder stay in
// data/updates. Remove them once the updater, which runs from that folder, has exited.
const cleanupStagedCoreUpdate = (): void => {
  void releaseUpdates.cleanupInstalledUpdate().then((result) => {
    if (result.removed.length > 0) logger.info('Removed installed core update staging files', { removed: result.removed });
    if (result.pending) setTimeout(cleanupStagedCoreUpdate, 10 * 60_000).unref();
  }).catch((error: unknown) => logger.warn('Installed core update staging cleanup failed', { error }));
};
setTimeout(cleanupStagedCoreUpdate, 3 * 60_000).unref();
const addOnUpdates = new AddOnUpdateService(CORE_CONTRACT_VERSION, undefined, undefined, undefined, join(dataRoot, 'updates'));
const automaticUpdates = new AutomaticUpdateMonitor({
  streamerBotConnected: () => streamerBotInspector?.status()['state'] === 'connected',
  // Not forced: a Streamer.bot reconnect within six hours reuses the last answer instead of asking GitHub again.
  checkCore: () => releaseUpdates.check(),
  checkAddOns: async () => addOnUpdates.check(await addOnWizard.list()),
  logger,
  statePath: join(dataRoot, 'updates', 'automatic-update-status.json'),
});
const streamerBotLauncher = new StreamerBotLauncherService(dataRoot, config.streamerbot.url);
// When Streamer.bot, OBS, a plugin or a companion app updates itself, StreamBridge rechecks itself against it.
const appUpdateWatch = new AppUpdateWatch({
  versions: async () => await streamerBotLauncher.integratedApplicationVersions(),
  onChange: async (changes) => {
    if (changes.some((change) => change.id === 'streamerbot')) {
      await streamerBotCompatibilityFeed.refresh();
      liveCaptions.setSourceReadiness(await inspectStreamerBotCaptionReadiness(await streamerBotLauncher.actionsPath()));
    }
    // A newer StreamBridge release may already support the new version; ask now instead of waiting six hours.
    await automaticUpdates.poll(true);
    const preflight = await wizard.streamingToolsPreflight();
    const summary = preflight['readinessSummary'] as Readonly<Record<string, unknown>> | undefined;
    logger.info('Rechecked StreamBridge after a program update', { updated: changes.map((change) => `${change.label} ${change.to}`), readyToStream: preflight['ready'] === true, issues: Array.isArray(summary?.['issues']) ? summary['issues'].length : undefined });
  },
  logger,
  statePath: join(dataRoot, 'state', 'app-versions.json'),
});
liveCaptions.setSourceReadiness(await inspectStreamerBotCaptionReadiness(await streamerBotLauncher.actionsPath()));
const streamerBotCompatibilityFeed = new StreamerBotCompatibilityFeedService(logger, fetch, join(dataRoot, 'updates', 'streamerbot-compatibility-feed-cache.json'));
await streamerBotCompatibilityFeed.start();
const logLifecycleStatus = new LogLifecycleStatusService(config.logging.directory, config.logging.maxFileBytes, config.logging.backups, undefined, join(dataRoot, 'configuration', 'log-storage-policy.json'));
await logLifecycleStatus.start();
const logRetentionTimer = setInterval(() => { void logLifecycleStatus.enforce().catch((error: unknown) => logger.warn('Aggregate log-retention enforcement failed', { error })); }, 60 * 60 * 1_000);
logRetentionTimer.unref();
const universalImports = new StreamerBotUniversalImportService(resolve('packages', 'streamerbot'), () => streamerBotLauncher.version());
const universalImportCatalogue = await universalImports.catalogue(installedAddOns);
const triggerContractFingerprint = fingerprint(universalImportCatalogue);
const configurationFingerprint = createHash('sha256').update(JSON.stringify(config)).digest('hex');
const configurationSections = Object.fromEntries(Object.entries(config).map(([name, value]) => [name, fingerprint(value)]));
const triggerPackages = Object.fromEntries(universalImportCatalogue.packages.map((item) => [item.folder, fingerprint(item)]));
const adapterFingerprints = await adapterContractFingerprints();
const componentFingerprints = await coreAcceptanceFingerprints();
const liveAcceptance = new LiveAcceptanceService(join(dataRoot, 'state'), {
  coreVersion: STREAMBRIDGE_VERSION,
  coreContractVersion: CORE_CONTRACT_VERSION,
  buildFingerprint: buildProvenance.buildFingerprint,
  configurationFingerprint,
  triggerContractFingerprint,
  adapters: Object.fromEntries([...new Set([...inputs.map((adapter) => adapter.config.adapter), ...outputs.map((adapter) => config.outputs[adapter.name]?.adapter).filter((value): value is string => value !== undefined)])].sort().map((id) => [id, adapterFingerprints[id] ?? 'unversioned'])),
  adapterLegacyAliases: {
    mock: ['1'], 'timed-actions': ['2'], 'tikfinity-streamerbot': ['2'], 'streamerbot-native': ['3'],
    'streamerbot-addon-relay': ['2'], 'streamerbot-scene-relay': ['2'], 'streamerbot-streamlabs': ['2'], streamerbot: ['3'],
  },
  components: componentFingerprints,
  configurationSections,
  triggerPackages,
  addOns: Object.fromEntries(installedAddOns.map((addOn) => [addOn.moduleId, `${addOn.version}:${createHash('sha256').update(JSON.stringify(addOn.settings)).digest('hex')}`] as const).sort((left, right) => left[0].localeCompare(right[0]))),
});
await liveAcceptance.start();
const obsSourceInventory = new ObsSourceInventoryService(join(dataRoot, 'state'));
await obsSourceInventory.start();
// With no environment settings, OBS's own WebSocket settings on this PC give the port and password, so creators never copy them.
const obsOwnSettings = readObsWebSocketSettings();
const obsDefaultUrl = process.env['THSV_OBS_WEBSOCKET_URL'] ?? `ws://127.0.0.1:${String(obsOwnSettings?.port ?? 4455)}`;
const obsDefaultPassword = process.env['THSV_OBS_WEBSOCKET_PASSWORD'] ?? obsOwnSettings?.password ?? '';
const obsDirectSceneClient = new ObsDirectSceneClient(obsDefaultUrl, obsDefaultPassword);
// Opt-in (Wizard switch): installs a verified update by itself once nothing has been live for a while.
const idleUpdates = new IdleUpdateService({
  statePath: join(dataRoot, 'state', 'install-when-idle.json'),
  isLive: () => activeLivePlatforms(activeBridge.diagnostics()).length > 0,
  // The creator's streaming app (Scene connections); with none saved, the OBS connection from the environment as before.
  appBusy: async () => (await directSceneConnections.streamingAppBusy())?.busy ?? ((await obsDirectSceneClient.isStreaming()) || (await obsDirectSceneClient.isRecording())),
  streamingApp: async () => (await directSceneConnections.streamingApp()).app,
  installed: { version: STREAMBRIDGE_VERSION, ...(buildProvenance.installedAt === undefined ? {} : { at: buildProvenance.installedAt }) },
  check: () => releaseUpdates.check(),
  stage: (version) => releaseUpdates.stage({ version, approvedByCreator: true }),
  apply: (version) => releaseUpdates.apply({ version, approvedByCreator: true }),
  logger,
});
// Screenshots are taken in OBS or Meld through the saved scene connections (defined below; used only after startup).
const screenshotCourier = new ScreenshotCourierService(dataRoot, { vault: discordWebhooks, logger, obsScreenshot: (filePath) => obsDirectSceneClient.saveProgramScreenshot(filePath), capture: async (request) => await directSceneConnections.takeScreenshot(request), captureOptions: async () => await directSceneConnections.screenshotOptions() });
const snapStudio = new SnapStudio(dataRoot, { logger, capture: async (request) => await directSceneConnections.takeScreenshot(request), discordPost: async (webhookId, request) => await discordWebhooks.post(webhookId, request) });
const broadcastConnectionVault = new BroadcastConnectionVaultService(dataRoot);
await broadcastConnectionVault.start();
const environmentConnections: ResolvedBroadcastConnection[] = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'OBS default', provider: 'obs', url: obsDefaultUrl, enabled: true, hasCredential: obsDefaultPassword !== '', credential: obsDefaultPassword },
  ...((process.env['THSV_MELD_WEBSOCKET_URL'] ?? '') === '' ? [] : [{ id: '00000000-0000-4000-8000-000000000002', name: 'Meld Studio environment', provider: 'meld' as const, url: process.env['THSV_MELD_WEBSOCKET_URL'] ?? '', enabled: true, hasCredential: false, credential: '' }]),
  ...((process.env['THSV_STREAMLABS_REMOTE_TOKEN'] ?? '') === '' ? [] : [{ id: '00000000-0000-4000-8000-000000000003', name: 'Streamlabs Desktop default', provider: 'streamlabs' as const, url: process.env['THSV_STREAMLABS_WEBSOCKET_URL'] ?? 'ws://127.0.0.1:59650/api/websocket', enabled: true, hasCredential: true, credential: process.env['THSV_STREAMLABS_REMOTE_TOKEN'] ?? '' }]),
];
// Live viewers come from the streaming app when it can tell: SprigCast reads YouTube (every broadcast it streams to),
// Twitch and Kick with its own sign-ins. Streamer.bot follows one YouTube broadcast and sends its count only now and
// then, sometimes not once in a whole stream (2026-11-26), so Streamer.bot's counts stay only as the fallback.
const APP_COUNTED_PLATFORMS: readonly ViewerCountPlatform[] = ['youtube', 'twitch', 'kick', 'tiktok'];
let appViewerPoll: NodeJS.Timeout | undefined;
const countedByApp = new Set<ViewerCountPlatform>();
function applyAppViewerCounts(counts: Readonly<Record<string, number | null>>): void {
  for (const platform of APP_COUNTED_PLATFORMS) {
    const viewers = counts[platform];
    if (!enabledPlatformIds.has(platform)) continue;
    if (typeof viewers === 'number') { countedByApp.add(platform); viewerCounts.report(platform, viewers); }
    else if (viewers === undefined && countedByApp.delete(platform)) viewerCounts.report(platform, undefined);
  }
}
// SprigCast's own Live count card can't read Facebook or TikTok itself, so StreamBridge hands it those counts.
const PUSHED_PLATFORMS = { facebook: 'Facebook', tiktok: 'TikTok' } as const;
const pushedToApp = new Set<keyof typeof PUSHED_PLATFORMS>();
function pushedCounts(counts: Readonly<Record<string, number | null>>): Record<string, number> {
  const snapshot = viewerCounts.snapshot().platforms;
  const pushed: Record<string, number> = {};
  for (const platform of Object.keys(PUSHED_PLATFORMS) as Array<keyof typeof PUSHED_PLATFORMS>) {
    const viewers = snapshot[platform];
    if (platform in counts || countedByApp.has(platform)) continue; // SprigCast reads this one itself.
    if (typeof viewers === 'number') { pushed[PUSHED_PLATFORMS[platform]] = viewers; pushedToApp.add(platform); }
    else if (pushedToApp.delete(platform)) pushed[PUSHED_PLATFORMS[platform]] = -1;
  }
  return pushed;
}
function pollAppViewerCounts(): void {
  if (obsBroadcastMonitor.live() !== true) { applyAppViewerCounts({}); pushedToApp.clear(); return; }
  void directSceneConnections.streamingAppViewerCounts().then(async (counts) => {
    applyAppViewerCounts(counts ?? {});
    if (counts === undefined) return;
    const pushed = pushedCounts(counts);
    if (Object.keys(pushed).length > 0) await directSceneConnections.streamingAppSetLiveCounts(pushed);
  }).catch((error: unknown) => logger.debug('Viewer counts could not be exchanged with the streaming app', { error }));
}
const directSceneConnections = new DirectSceneConnectionManager(broadcastConnectionVault, environmentConnections, undefined, join(dataRoot, 'state', 'broadcast-connection-events.json'), async (profile) => await streamerBotLauncher.endpointApplicationStatus(profile.provider, profile.url));
// Streamer.bot actions StreamBridge runs learn the creator's streaming app (thsvStreamingApp) so their C# picks the right connection.
streamerBotInspector?.useStreamingApp(async () => (await directSceneConnections.streamingApp()).app);
const sceneCatalog = new SceneCatalogService(
  join(dataRoot, 'state'),
  streamerBotInspector === undefined ? undefined : async (provider, connectionIndex) => { await streamerBotInspector.runApprovedAction(SCENE_CATALOG_ACTION_ID, { sceneCatalogProvider: provider, sceneCatalogConnectionIndex: connectionIndex }); },
  (provider, connectionIndex) => directSceneConnections.refresh(provider, connectionIndex),
);
await sceneCatalog.start();
let sceneHardwareAction = '';
try {
  const hardware = JSON.parse(await readFile(join(dataRoot, 'configuration', 'scene-hardware.json'), 'utf8')) as { obsReconcileActionId?: unknown };
  const approval = installedAddOns.find((addOn) => addOn.moduleId === 'thsv.scene-actions');
  if (typeof hardware.obsReconcileActionId === 'string' && approval?.enabled && approval.settings['enabled'] !== false && approval.approvedActionIds.includes(hardware.obsReconcileActionId)) sceneHardwareAction = hardware.obsReconcileActionId;
} catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logger.warn('Could not load OBS hardware reconciliation configuration.'); }
const sceneHardwareSync = new DirectSceneHardwareSync(typeof sceneHardwareAction === 'string' ? sceneHardwareAction : '', async (id) => {
  if (streamerBotInspector === undefined) throw new Error('Streamer.bot output is unavailable.');
  await streamerBotInspector.runApprovedAction(id);
}, () => logger.warn('OBS scene hardware reconciliation is unavailable; check Streamer.bot.'), (sceneName) => isNestingSceneName(sceneName, nestingScenesFrom(config.sceneRoles)));
const sceneEventSync = new DirectSceneEventSync(event => activeBridge.ingest(event), () => logger.warn('OBS scene transition delivery failed.'));
await directSceneConnections.start((provider, snapshot) => { sceneCatalog.acceptDirectSnapshot(provider, snapshot); sceneHardwareSync.observe(provider, snapshot); sceneEventSync.observe(provider, snapshot); });
sceneCatalog.reconcileActiveDirectConnections(await directSceneConnections.activeProfiles());
// SprigCast's Web pages can't play Twitch clips (H.264), so clip extensions can play them in a SprigCast video source.
// Raid targets' clips (Twitch's player only) play in a small Edge window that SprigCast captures, until its pages can.
const clipWindow = new EdgeClipWindow({ port: config.service.port, profileDirectory: join(dataRoot, 'runtime', 'edge-clip-window'), logger });
const clipVideo = new SprigCastClipVideo({
  clipWindow,
  sprigcast: async () => await directSceneConnections.sprigcastLink(),
  cacheClip: async (moduleId, sourceUrl, cacheKey) => (await clipMediaCache.fetch(moduleId, { sourceUrl, cacheKey, ttlSeconds: 3_600, maximumBytes: 52_428_800 }, AbortSignal.timeout(60_000))).url,
  cacheDirectory: join(dataRoot, 'runtime', 'clip-media-cache'),
  placeholderFile: join(dataRoot, 'runtime', 'clip-video', 'streambridge-blank.webm'),
  report: (moduleId, playbackId, state, detail) => { overlayHub.publishClipVideoState(moduleId, playbackId, state, detail); },
  logger,
});
overlayHub.useClipVideo(clipVideo);
clipVideo.start();
const triggerAssurance = new StreamerBotTriggerAssuranceService({
  packageRoot: resolve('packages', 'streamerbot'),
  stateRoot: join(dataRoot, 'state'),
  actionsPath: () => streamerBotLauncher.actionsPath(),
  streamerBotVersion: () => streamerBotLauncher.version(),
  streamerBotRunning: () => streamerBotLauncher.isRunning(),
  moduleStatus: () => modules.statuses(),
  liveActions: async () => streamerBotInspector?.status()['state'] === 'connected' ? await streamerBotInspector.inspectActions() : undefined,
  onVersionSelfVerified: (verification) => { logger.info(`Streamer.bot ${verification.version} matches tested ${verification.baseVersion}; trigger repair is on for it`, { ...verification }); },
});
const operationalReliability = new OperationalReliabilityService({
  dataRoot,
  expectedVersion: STREAMBRIDGE_VERSION,
  packageRoot: resolve('.'),
  streamerBotPackageRoot: resolve('packages', 'streamerbot'),
  logger,
  diagnostics: () => activeBridge.diagnostics(),
  readiness: () => activeBridge.readiness(),
  triggerStatus: () => triggerAssurance.status(),
  reconcileTriggers: (input) => triggerAssurance.reconcile(input),
  sceneStatus: () => sceneCatalog.status(),
  refreshObsScenes: () => sceneCatalog.refresh({ provider: 'obs', connectionIndex: 0 }),
  overlayStatus: () => overlayHub.status(),
  broadcastStatus: () => obsBroadcastMonitor.status(),
  capabilityStatus: () => capabilityBroker.diagnostics(),
  listAddOns: async () => (await addOnWizard.list()).map((addOn) => ({ moduleId: addOn.moduleId, version: addOn.version })),
});
// Warns the creator when one platform output (for example TikTok in Aitum) keeps dropping while
// the rest of the stream is healthy. Samples only over the already-open OBS socket.
// On SprigCast the same warning reads its places (from place.changed events) over the one open SprigCast connection.
const obsOutputHealth = new ObsOutputHealthMonitor({ sample: async () => (broadcastProvider === 'sprigcast' ? await directSceneConnections.sprigcastStreamingOutputs() : await obsDirectSceneClient.getStreamingOutputs()), logger });
// TikTok LIVE Studio cannot be started or ended from outside, so the tray reminds the creator
// to Go LIVE when OBS starts streaming and to End LIVE when it stops.
// broadcastProvider is set further down and read only when a reminder is made, after start-up.
const tiktokStudioControl = new TikTokLiveStudioControl();
const tiktokLiveReminder = new TikTokLiveReminder({
  studio: async () => (await streamerBotLauncher.status()).optionalApps.tiktokstudio,
  appName: () => providerName(broadcastProvider),
  // Asks LIVE Studio itself (its local Stream Deck channel). It can report "not live" for a moment while live, so a
  // "not live" answer is checked again for a few seconds before the End LIVE reminder is skipped.
  studioState: async () => {
    const session = await tiktokStudioControl.open();
    if (session === undefined) return 'closed';
    try {
      let status = session.streamStatus();
      if (status === STREAM_STATUS_NOT_LIVE && await session.waitForStatus(STREAM_STATUS_LIVE, 4_000)) status = STREAM_STATUS_LIVE;
      return status === STREAM_STATUS_LIVE ? 'live' : status === STREAM_STATUS_NOT_LIVE ? 'not-live' : status === undefined ? 'unknown' : 'paused';
    } finally { session.close(); }
  },
});
// Optional (off by default): go LIVE and end the LIVE in TikTok LIVE Studio together with OBS through
// LIVE Studio's local Stream Deck control. Falls back to the reminder above whenever in doubt.
const tiktokLiveAutomation = new TikTokLiveAutomation({
  settingsPath: join(dataRoot, 'configuration', 'tiktok-live-automation.json'),
  control: tiktokStudioControl,
  reminder: tiktokLiveReminder,
  // TikTok strikes still screens: wait out Starting, pause on Break, end on Ending.
  sceneRoles: () => config.sceneRoles,
  streaming: () => obsBroadcastMonitor.live(),
  // The virtual camera of the creator's streaming app (SprigCast Camera when SprigCast streams); plain OBS when none is saved.
  ensureVirtualCamera: async () => (await directSceneConnections.streamingAppVirtualCamera()) ?? await obsDirectSceneClient.ensureVirtualCamera(),
  studioEnabled: async () => (await streamerBotLauncher.status()).optionalApps.tiktokstudio.enabled,
  // TikTok has no live-status event of its own, so LIVE Studio's confirmed state stands in for it. Extensions that
  // wait for a platform to go live or offline then count TikTok as well.
  onLiveState: async (live) => {
    if (!enabledPlatformIds.has('tiktok')) return;
    await activeBridge.ingest({ schemaVersion: '1.0.0', eventId: 'tiktok-stream-' + randomUUID(), eventType: live ? 'stream.online' : 'stream.offline', platform: 'tiktok', source: { adapter: 'tiktok-live-studio', eventName: live ? 'LiveStarted' : 'LiveEnded' }, receivedAt: new Date().toISOString(), channel: { name: 'TikTok' }, payload: {}, metadata: { simulated: false, unverifiedFields: [] } });
  },
  logger,
});
/**
 * The turned-on platforms the streaming app is really sending to. SprigCast names its live places, so a platform it
 * isn't sending to is left out, and 'test' means it only sends in a test mode (Twitch bandwidth test). Any other app,
 * or a SprigCast that can't say, keeps every turned-on platform.
 */
async function platformsReallyLive(): Promise<readonly string[] | 'test'> {
  const sending = broadcastProvider === 'sprigcast' ? await directSceneConnections.sprigcastSendingPlatforms().catch(() => undefined) : undefined;
  return livePlatformsFrom(liveRecoveryPlatformIds, sending);
}
let broadcastProvider: 'obs' | 'sprigcast' | 'meld' | 'streamlabs' = 'obs';
const providerName = (provider: typeof broadcastProvider): string => (provider === 'obs' ? 'OBS' : provider === 'sprigcast' ? 'SprigCast' : provider === 'meld' ? 'Meld Studio' : 'Streamlabs Desktop');
const obsBroadcastMonitor = new ObsBroadcastStateMonitor({
  // Follows the creator's streaming app (OBS, SprigCast, Meld or Streamlabs); plain OBS only when none is saved.
  query: async () => { const state = await directSceneConnections.streamingAppStreaming(); if (state !== undefined) { broadcastProvider = state.app; return state.streaming; } broadcastProvider = 'obs'; return await obsDirectSceneClient.isStreaming(); },
  // OBS StreamStateChanged events on the shared scene socket drive go-live and
  // stop detection; this slow poll only covers missed events or a closed socket.
  subscribe: (onSignal) => obsDirectSceneClient.onStreamStateSignal(onSignal),
  // SprigCast, Meld and Streamlabs have no push signal here, so the poll is what notices them going live.
  intervalMs: 10_000,
  onStarted: async () => {
    // SprigCast says which places really send: a test stream (Twitch bandwidth test only) starts no live session, so
    // timed chat messages and extensions never reach real chats; otherwise only the platforms on air count as live.
    const livePlatforms = await platformsReallyLive();
    if (livePlatforms === 'test') { logger.info('Streaming app is in a test stream (bandwidth test only); no live session started', { provider: broadcastProvider }); return; }
    await activeBridge.recoverLiveSession(livePlatforms);
    overlayHub.recoverLiveSession(livePlatforms);
    operationalReliability.recoverLiveSession(livePlatforms);
    viewerCounts.markLive(livePlatforms);
    // The scene on air when the stream starts, so extensions waiting for it (clips on Starting Soon) can start even
    // when the scene was picked before StreamBridge started and so never sent a scene change.
    const onAir = broadcastProvider === 'obs' ? (await obsDirectSceneClient.getSceneList().catch(() => ({ scenes: [], currentScene: '' }))).currentScene : sceneCatalog.currentScene(broadcastProvider);
    const snapshot = { currentScene: onAir !== undefined && onAir !== '' && !isNestingSceneName(onAir, nestingScenesFrom(config.sceneRoles)) ? onAir : '' };
    // On the Starting scene, TikTok waits for it to end instead of going LIVE on a still screen.
    void tiktokLiveAutomation.broadcastStarted(snapshot.currentScene);
    const startedId = 'obs-started-' + randomUUID();
    // source.eventId keeps each start/stop its own: without it the deduplicator fingerprints the payload, and a
    // restart on the same scene within its window looked like a repeat and never reached extensions (clips stayed off).
    await activeBridge.ingest({ schemaVersion: '1.0.0', eventId: startedId, eventType: 'system.broadcast-started', platform: 'system', source: { adapter: 'obs-broadcast-monitor', eventName: 'StreamingStarted', eventId: startedId }, receivedAt: new Date().toISOString(), channel: { name: providerName(broadcastProvider) }, payload: { provider: broadcastProvider, ...(snapshot.currentScene ? { sceneName: snapshot.currentScene } : {}) }, metadata: { simulated: false } });
  },
  onStopped: async () => {
    void tiktokLiveAutomation.broadcastStopped();
    await activeBridge.endRecoveredLiveSession();
    overlayHub.endRecoveredLiveSession();
    await operationalReliability.endRecoveredLiveSession();
    // The stream is over everywhere once the streaming app stops, even on a platform that never says so (Kick,
    // YouTube, a missed Streamer.bot event): end it on each one so extensions (break timer, rotations) stop too.
    await activeBridge.endLiveSessionEverywhere(liveRecoveryPlatformIds, broadcastProvider);
    const stoppedId = 'obs-stopped-' + randomUUID(); // Its own source.eventId, like the start above.
    await activeBridge.ingest({ schemaVersion: '1.0.0', eventId: stoppedId, eventType: 'system.broadcast-stopped', platform: 'system', source: { adapter: 'obs-broadcast-monitor', eventName: 'StreamingStopped', eventId: stoppedId }, receivedAt: new Date().toISOString(), channel: { name: providerName(broadcastProvider) }, payload: { provider: broadcastProvider }, metadata: { simulated: false } });
  },
  logger,
});
const scheduledReliabilityPreflight: ScheduledReliabilityPreflightService = new ScheduledReliabilityPreflightService(join(dataRoot, 'state'), async (): Promise<Readonly<Record<string, unknown>>> => await wizard.streamingToolsPreflight());
const wizard: WizardService = new WizardService(
  streamerBotInspector,
  new WizardConfigurationGateway(configPath, (platforms) => registry.capabilityReports(platforms)),
  new FileCommandSyncStore(join(dataRoot, 'state', 'command-sync.json'), logger),
  addOnWizard,
  releaseUpdates,
  addOnUpdates,
  streamerBotLauncher,
  automaticUpdates,
  universalImports,
  new WebsiteCompanionService(join(dataRoot, 'private', 'website-companion.json'), process.env['THSV_WEBSITE_COMPANION_URL'] ?? 'https://www.slothbloom.com'),
  liveAcceptance,
  obsSourceInventory,
  buildProvenance,
  new ReleaseReadinessService(STREAMBRIDGE_VERSION, resolve('artifacts', 'release-lifecycle', 'latest.json'), resolve('artifacts', 'published-release', 'latest.json'), join(dataRoot, 'state', 'release-readiness-github.json')),
  sceneCatalog,
  triggerAssurance,
  operationalReliability,
  broadcastConnectionVault,
  directSceneConnections,
  scheduledReliabilityPreflight,
  () => overlayHub.status(),
  () => streamerBotCompatibilityFeed.status(),
  () => logLifecycleStatus.status(),
  (input) => logLifecycleStatus.preview(input),
  (input) => logLifecycleStatus.applyAndPrune(input),
  () => obsOutputHealth.status(),
  () => tiktokLiveReminder.status(),
  tiktokLiveAutomation,
  () => streamerBotPlatformWatch.status(),
  // OBS keeps its logs and scene collections in %APPDATA%obs-studio on Windows.
  async () => await inspectObsEnvironment(process.env['APPDATA'] === undefined ? undefined : join(process.env['APPDATA'], 'obs-studio')),
  appUpdateWatch,
  async () => analyzeOverlayLayout(await obsDirectSceneClient.getLayout(), [`http://127.0.0.1:${String(config.service.port)}`, `http://localhost:${String(config.service.port)}`]),
  async (addOns) => await inspectOverlayLinks(process.env['APPDATA'] === undefined ? undefined : join(process.env['APPDATA'], 'obs-studio'), config.service.port, addOns, async () => await directSceneConnections.streamingAppBrowserSources()),
  async () => await inspectImportDrift(resolve('packages', 'streamerbot'), await streamerBotLauncher.actionsPath()),
);
wizard.useDataBackups(dataBackups);
wizard.useViewerCounterStatus(() => {
  const facebookStatus = facebook.status() as Readonly<Record<string, unknown>>;
  return {
    counts: viewerCounts.snapshot(),
    turnedOn: OUTBOUND_PLATFORM_VALUES.filter((platform) => enabledPlatformIds.has(platform)),
    tiktok: tikfinityViewers.status(),
    facebook: { configured: facebookStatus['configured'] === true, enabled: facebookStatus['enabled'] === true, hasCredential: facebookStatus['hasCredential'] === true, live: typeof facebookStatus['liveVideoId'] === 'string', liveViewers: facebookStatus['liveViewers'], error: facebookStatus['viewerCountError'] },
  };
});
activeBridge.subscribe((event) => liveAcceptance.observe(event));
activeBridge.subscribe((event) => streamSummary.observe(event));
activeBridge.subscribe((event) => keyLights.observe(event));
activeBridge.subscribe((event) => tiktokLiveReminder.observe(event));
activeBridge.subscribe((event) => {
  if (event.eventType !== 'stream.scene-changed' || event.metadata.simulated) return;
  const sceneName = event.payload['sceneName'];
  if (typeof sceneName === 'string' && !isNestingSceneName(sceneName, nestingScenesFrom(config.sceneRoles))) void tiktokLiveAutomation.sceneChanged(sceneName);
});
onSprigCastAppEvent((name) => {
  if (name === 'countdown.done') void tiktokLiveAutomation.countdownDone();
  else if (name === 'break.started') void tiktokLiveAutomation.breakStarted();
  else if (name === 'break.ended') void tiktokLiveAutomation.breakEnded();
});
activeBridge.subscribe((event) => obsOutputHealth.observe(event));
activeBridge.subscribe((event) => sceneCatalog.observe(event));
activeBridge.subscribe((event) => { triggerAssurance.observe(event); triggerAssurance.acknowledge(event.platform, event.receivedAt); });
activeBridge.subscribe((event) => operationalReliability.observe(event));
activeBridge.subscribe((event) => liveCaptions.observeBridgeEvent(event));
activeBridge.subscribe((event) => screenshotCourier.observe(event));
activeBridge.subscribe((event) => viewerCounts.observeBridgeEvent(event));
// Spoken captions reach add-ons (Translate's voice features) as a short-lived event that is never stored or delivered.
liveCaptions.onSpeech((text) => {
  const event = buildNormalizedEvent({ eventType: 'system.live-caption.spoken', platform: 'system', adapter: 'live-captions', sourceEventName: 'dictation', receivedAt: new Date().toISOString(), channel: { id: 'local', name: 'local' }, payload: { text } });
  void modules.publish(event).catch((error: unknown) => { logger.warn('Spoken caption could not reach add-ons', { error }); });
});
activeBridge.subscribe(async (event) => {
  if (event.metadata.simulated || event.eventType !== 'addon.thsv.live-beacon.broadcast-control' || event.payload['action'] !== 'online') return;
  await activeBridge.recoverLiveSession(liveRecoveryPlatformIds, typeof event.payload['startedAt'] === 'string' ? event.payload['startedAt'] : event.receivedAt);
  overlayHub.recoverLiveSession(liveRecoveryPlatformIds);
  operationalReliability.recoverLiveSession(liveRecoveryPlatformIds, typeof event.payload['startedAt'] === 'string' ? event.payload['startedAt'] : event.receivedAt);
});
activeBridge.subscribe((event) => {
  if (event.eventType !== 'chat.message') {
    overlayHub.publish(event);
    void chatEmotes.warm(event);
    return;
  }
  void chatGifs.enrich(event)
    .then((withGifs) => chatEmotes.enrichAfterWarm(withGifs))
    .then((enriched) => overlayHub.publish(enriched))
    .catch((error: unknown) => {
      logger.warn('Chat emote enrichment failed; publishing the original event', { eventId: event.eventId, error });
      overlayHub.publish(event);
    });
});
activeBridge.subscribe((event) => commandDirectoryResponder.handle(event));
let stopping = false;
let commandDirectoryRefreshActive = false;
let commandDirectoryPublishFailures = 0;
let commandDirectoryRefreshTimer: NodeJS.Timeout | undefined;
let captionReadinessTimer: NodeJS.Timeout | undefined;

async function refreshCommandDirectory(): Promise<void> {
  if (commandDirectoryRefreshActive || stopping) return;
  if (streamerBotInspector !== undefined && streamerBotInspector.status()['state'] !== 'connected') return;
  commandDirectoryRefreshActive = true;
  try {
    const refresh = await commandDirectory.refreshStreamerBotCommands();
    if (!refresh.available) logger.warn('Streamer.bot commands were not refreshed for the command directory', { error: refresh.error });
    if (commandDirectory.publicationStatus().enabled) {
      const publication = await commandDirectory.publish();
      // During an internet outage this fails on every refresh. Warn once, stay quiet, and say when it is back.
      const failed = publication.state !== 'published' && publication.state !== 'unchanged';
      if (failed) {
        commandDirectoryPublishFailures += 1;
        if (commandDirectoryPublishFailures === 1) logger.warn('Public command directory was not synchronized; StreamBridge keeps trying and will say when it is back', { state: publication.state, error: publication.error });
      } else if (commandDirectoryPublishFailures > 0) {
        logger.info('Public command directory is synchronizing again', { missedAttempts: commandDirectoryPublishFailures });
        commandDirectoryPublishFailures = 0;
      }
    }
  } finally { commandDirectoryRefreshActive = false; }
}

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (commandDirectoryRefreshTimer !== undefined) clearInterval(commandDirectoryRefreshTimer);
  if (captionReadinessTimer !== undefined) clearInterval(captionReadinessTimer);
  clipVideo.stopAll(); clipWindow.closeAll();
  await voiceRelayHandoff.stop();
  automaticUpdates.stop();
  idleUpdates.stop();
  scheduledReliabilityPreflight.stop();
  obsBroadcastMonitor.stop();
  obsOutputHealth.stop();
  logger.info('Shutdown requested', { signal });
  try {
    liveCaptions.stop();
    await screenshotCourier.stop();
    await snapStudio.stop();
    viewerCounts.stop();
    clearInterval(appViewerPoll);
    tikfinityViewers.stop();
    streamerBotPlatformWatch.stop();
    appUpdateWatch.stop();
    consolePresence.stop();
    dataBackups.stop();
    licence.stop();
    await streamSummary.flush();
    await phoneRemote.stop().catch(() => undefined);
    await server.stop();
    await operationalReliability.stop();
    await activeBridge.stop();
    await liveAcceptance.flush();
    await obsSourceInventory.flush();
    await directSceneConnections.stop();
    await sceneCatalog.flush();
    await logger.flush();
    process.exitCode = 0;
  } catch (error) {
    logger.error('Shutdown failed', { error });
    process.exitCode = 1;
  }
}

const server = new DiagnosticsServer(
  { ...config.service, ...config.security }, activeBridge, logger, controlToken, () => void shutdown('HTTP'), overlayHub, wizard, dataRoot, commandDirectory,
  {
    enabledPlatforms: dockChatPlatforms,
    send: (request) => dockOutboundRouter.route(request),
  },
  liveCaptions,
  facebook,
  screenshotCourier,
  discordWebhooks,
  {
    status: () => streamInfo.status(),
    apply: (input) => streamInfo.apply(input),
    result: (requestId) => streamInfo.result(requestId),
    consoleSignIns: async () => { await consoleVault.start(); return { ...consoleVault.status(), detection: consolePresence.status() }; },
    saveConsoleSignIns: async (input) => {
      const changed = await consoleVault.configure(input);
      for (const platform of changed) consolePresence.secretChanged(platform);
      return { ...consoleVault.status(), changed };
    },
    testConsole: async (platform) => {
      if (!isConsolePlatform(platform)) return { ok: false, titleName: '', error: 'Choose Xbox or PlayStation.' };
      return await consolePresence.test(platform);
    },
  },
  controlPanel,
  { skipQueueRewards: () => rewardQueue.list() },
  licence,
  streamSummary,
  keyLights,
  hostedPages,
  new SignInStartService(resolve(dataRoot, '..')),
  idleUpdates,
  phoneRemote,
  snapStudio,
  localAudioFolders,
);

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('uncaughtException', (error) => { logger.error('Uncaught exception', { error }); void shutdown('uncaughtException'); });
process.once('unhandledRejection', (error) => { logger.error('Unhandled rejection', { error }); void shutdown('unhandledRejection'); });

try {
  // Lets the Streamer.bot Launch/Shutdown/Open Setup Wizard actions find this install after a
  // re-import resets their install-path argument. Best-effort: it never blocks or fails startup.
  const managedInstallRoot = detectManagedInstallRoot(process.env, process.cwd());
  if (managedInstallRoot !== undefined) void rememberInstallLocation(managedInstallRoot, process.env['LOCALAPPDATA'])
    .then((result) => { if (result === 'written') logger.info('Recorded the install folder for the Streamer.bot launcher actions', { installRoot: managedInstallRoot }); })
    .catch((error: unknown) => logger.warn('The install folder could not be recorded for the Streamer.bot launcher actions', { error }));
  liveCaptions.start();
  viewerCounts.start();
  appViewerPoll = setInterval(pollAppViewerCounts, 30_000); appViewerPoll.unref();
  if (enabledPlatformIds.has('tiktok')) tikfinityViewers.start();
  streamerBotPlatformWatch.start();
  appUpdateWatch.start();
  await activeBridge.start();
  consolePresence.start();
  await screenshotCourier.start().catch((error: unknown) => logger.warn('Discord screenshots could not start', { error }));
  await obsBroadcastMonitor.start();
  obsOutputHealth.start();
  await operationalReliability.start();
  await scheduledReliabilityPreflight.start();
  server.useClipVideo(clipVideo);
  server.useClipWindow(clipWindow);
  server.useOverlayOutput(overlayOutput);
  server.useLiveSessionEnd(async () => { await obsBroadcastMonitor.endSession(); });
  await server.start();
  await phoneRemote.start().catch((error: unknown) => logger.warn('Phone Control Panel could not start', { error }));
  dataBackups.start();
  licence.startDailyCheck();
  for (const provider of ['obs', 'meld', 'streamlabs', 'sprigcast'] as const) await sceneCatalog.refresh({ provider, connectionIndex: 0 })
    .then((result) => logger.info('Initial scene snapshot requested', { provider, connectionIndex: 0, source: result['source'] }))
    .catch((error: unknown) => {
      // The streaming app often opens after the Bridge. That is normal, so it is noted quietly and tried again.
      logger.info('Streaming app is not open yet; its scenes are read when it opens', { provider, error });
      let attempts = 0;
      const retry = setInterval(() => {
        attempts += 1;
        void sceneCatalog.refresh({ provider, connectionIndex: 0 })
          .then((result) => { clearInterval(retry); logger.info('Initial scene snapshot requested', { provider, connectionIndex: 0, source: result['source'], afterAttempts: attempts }); })
          .catch(() => { if (attempts >= 10) clearInterval(retry); });
      }, 60_000);
      retry.unref();
    });
  automaticUpdates.start();
  idleUpdates.start();
  logger.info('THSV StreamBridge is ready', { configPath: resolve(configPath) });
  if (streamerBotInspector !== undefined) void streamerBotInspector.waitUntilConnected(60_000).then(async (connected) => {
    if (!connected || stopping) { logger.info('Streamer.bot-dependent startup work remains paused until the next connected refresh window'); return; }
    await refreshCommandDirectory();
    logger.info('Streamer.bot-dependent startup work resumed after the shared connection gate opened');
  }).catch((error: unknown) => logger.warn('Streamer.bot-dependent startup work could not resume', { error }));
  commandDirectoryRefreshTimer = setInterval(() => void refreshCommandDirectory(), 5 * 60_000);
  commandDirectoryRefreshTimer.unref();
  captionReadinessTimer = setInterval(() => void streamerBotLauncher.actionsPath().then(inspectStreamerBotCaptionReadiness).then((readiness) => liveCaptions.setSourceReadiness(readiness)).catch((error: unknown) => logger.warn('Live caption source readiness refresh failed', { error })), 60_000);
  captionReadinessTimer.unref();
} catch (error) {
  logger.error('Startup failed', { error });
  await activeBridge.stop().catch(() => undefined);
  await logger.flush();
  process.exitCode = 1;
}

async function resolveRuntimeConfigPath(): Promise<string> {
  const explicit = process.env['THSV_STREAMBRIDGE_CONFIG']?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
  try {
    const active = (await readFile('data/runtime/active-config.txt', 'utf8')).trim();
    if (active.length > 0) return active;
  } catch { /* A first run has no active-config marker yet. */ }
  try {
    await readFile('data/runtime/bridge.local.json', 'utf8');
    return 'data/runtime/bridge.local.json';
  } catch { return 'config/bridge.example.json'; }
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

