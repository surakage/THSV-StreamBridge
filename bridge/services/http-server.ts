import { LOCAL_AUDIO_ROUTE, type LocalAudioFolderService } from './local-audio-folder.js';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { join, resolve } from 'node:path';
import { WizardAccessStore } from './wizard-access.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { BridgeConfig } from '../../schemas/config.js';
import type { NormalizedEvent } from '../../schemas/event.js';
import { ALERT_PLATFORM_VALUES, PLATFORM_ALERT_TYPES, alertPresentationSchema } from '../../schemas/config.js';
import { buildNormalizedEvent } from '../adapters/normalization.js';
import type { IngestResult } from '../core/bridge.js';
import { InvalidEventError, PayloadTooLargeError } from '../core/bridge.js';
import { OutputCapacityError, OutputUnavailableError } from '../core/delivery-manager.js';
import { readMediaDurationMs } from '../core/media-duration.js';
import { UnknownTimedActionError } from '../adapters/timed-actions-adapter.js';
import type { Logger } from './logger.js';
import { MutableRequestGuard, RequestGuardError } from './request-guard.js';
import type { BrowserOverlayHub } from './browser-overlay-hub.js';
import { overlayStrings } from '../core/browser-overlay.js';
import { readOverlayTheme, saveOverlayTheme } from './overlay-theme.js';
import { WizardConfigurationError, WizardTransactionError } from './wizard-service.js';
import type { WizardService } from './wizard-service.js';
import { AddOnWizardError } from './addon-wizard-service.js';
import { DataBackupError } from './data-backup-service.js';
import type { ChatGuardAdminRequestV1, ChatGuardAdminResultV1, CommunityAnalyticsAdminRequestV1, CommunityAnalyticsAdminResultV1, FollowerPulseAdminRequestV1, FollowerPulseAdminResultV1, QuoteVaultAdminRequestV1, QuoteVaultAdminResultV1, ViewerFoundationAdminRequestV1, ViewerFoundationAdminResultV1, ViewerSpotlightAdminRequestV1, ViewerSpotlightAdminResultV1, VillageDrawAdminRequestV1, VillageDrawAdminResultV1, VillageJukeboxAdminRequestV1, VillageJukeboxAdminResultV1 } from '../contracts/v2/addon-capability.js';
import { cachedClipFile } from './clip-media-cache.js';
import { MAXIMUM_SNAP_BYTES, SnapStudioError, type SnapStudio } from './snap-studio.js';
import { whatsNew } from './whats-new.js';
import { OverlayTestSequence, OverlayTestSequenceError } from './overlay-test-sequence.js';
import { DressRehearsal, DressRehearsalError, type DressRehearsalDependencies, type DressRehearsalRun } from './dress-rehearsal.js';
import type { IdleUpdateService } from './idle-update-service.js';
import type { CommandDirectoryService } from './command-directory.js';
import type { OutboundMessageDelivery, OutboundMessageRequest, OutboundPlatform } from '../core/outbound-message-router.js';
import { MAIN_FEATURE_FAMILIES } from '../core/main-feature-registry.js';
import { prepareSupportBundle, readSanitizedWindowsApplicationEvents, type SupportBundleResult, type SupportBundlePreview } from './support-bundle-service.js';
import { LiveAcceptanceError } from './live-acceptance-service.js';
import { ObsSourceInventoryError } from './obs-source-inventory-service.js';
import { SceneCatalogError } from './scene-catalog-service.js';
import { BroadcastConnectionVaultError } from './broadcast-connection-vault-service.js';
import { DirectSceneConnectionError } from './direct-scene-connection-manager.js';
import { ClipVideoError, type SprigCastClipVideo } from './sprigcast-clip-video.js';
import { parseMetrics, type EdgeClipWindow } from './edge-clip-window.js';
import { TriggerAssuranceError } from './streamerbot-trigger-assurance-service.js';
import { comparePreStreamReports, createPreStreamReport, PreStreamReportError } from './pre-stream-report-service.js';
import { OperationalReliabilityError } from './operational-reliability-service.js';
import { FacebookConnectionError, type FacebookPageAdapter } from '../adapters/facebook-page-adapter.js';
import { ScreenshotCourierError, type ScreenshotCourierService } from './screenshot-courier-service.js';
import { DiscordWebhookError, type DiscordWebhookVault } from './discord-webhook-vault.js';
import { LicenceError, type LicenceService } from './licence-service.js';
import { KeyLightError, type KeyLightService } from './key-light-service.js';
import { HostedPagesError, type HostedPagesService } from './hosted-pages-service.js';
import type { PhoneRemoteService } from './phone-remote-server.js';
import { PhoneFirewallError } from './phone-firewall.js';
import { MeldLoopback, MeldLoopbackError } from './meld-loopback.js';
import { SignInStartError, type SignInStartService } from './sign-in-start-service.js';
import type { OverlayOutputStore } from './overlay-output-store.js';
import { STREAMBRIDGE_VERSION } from '../version.js';
import { readMonthlyTrackerReports } from './monthly-tracker-reports.js';
import { StreamInfoError } from './stream-info-service.js';
import { ControlPanelError } from './control-panel-service.js';
import { ConsolePresenceError } from './console-presence.js';

export interface DiagnosticsTarget {
  health(): Readonly<Record<string, unknown>>;
  readiness(): Readonly<Record<string, unknown>>;
  diagnostics(): Readonly<Record<string, unknown>>;
  simulate(input: unknown, byteLength?: number): Promise<IngestResult>;
  controlTimedActions(operation: 'start' | 'stop' | 'pause' | 'resume'): Promise<Readonly<Record<string, unknown>>>;
  testTimedAction?(id: string): Promise<Readonly<Record<string, unknown>>>;
  administerViewerFoundation?(request: ViewerFoundationAdminRequestV1): Promise<ViewerFoundationAdminResultV1>;
  administerCommunityAnalytics?(request: CommunityAnalyticsAdminRequestV1): Promise<CommunityAnalyticsAdminResultV1>;
  administerQuoteVault?(request: QuoteVaultAdminRequestV1): Promise<QuoteVaultAdminResultV1>;
  administerViewerSpotlight?(request: ViewerSpotlightAdminRequestV1): Promise<ViewerSpotlightAdminResultV1>;
  administerChatGuard?(request: ChatGuardAdminRequestV1): Promise<ChatGuardAdminResultV1>;
  administerVillageDraw?(request: VillageDrawAdminRequestV1): Promise<VillageDrawAdminResultV1>;
  administerVillageJukebox?(request: VillageJukeboxAdminRequestV1): Promise<VillageJukeboxAdminResultV1>;
  administerFollowerPulse?(request: FollowerPulseAdminRequestV1): Promise<FollowerPulseAdminResultV1>;
  resetAddOnCoordination?(resource?: string): Readonly<Record<string, unknown>>;
}

/** Twitch rewards seen skipping the reward queue (their redemptions cannot be refunded). */
export interface RewardQueueController {
  skipQueueRewards(): readonly { readonly rewardId: string; readonly title: string; readonly lastSeenAt: string }[];
}

/** The Control Panel pop-out: a tab per extension with its actions and live settings. */
export interface ControlPanelController {
  tabs(): Promise<Readonly<Record<string, unknown>>>;
  status(moduleId: unknown): Promise<Readonly<Record<string, unknown>>>;
  action(input: unknown): Promise<Readonly<Record<string, unknown>>>;
  saveSettings(input: unknown): Promise<Readonly<Record<string, unknown>>>;
}

/** The Stream info pop-out and the console sign-ins used by Category Pilot. */
export interface StreamInfoController {
  status(): Readonly<Record<string, unknown>>;
  apply(input: unknown): Promise<Readonly<Record<string, unknown>>>;
  result(requestId: string): Readonly<Record<string, unknown>>;
  consoleSignIns(): Promise<Readonly<Record<string, unknown>>>;
  saveConsoleSignIns(input: unknown): Promise<Readonly<Record<string, unknown>>>;
  testConsole(platform: unknown): Promise<Readonly<Record<string, unknown>>>;
}

export interface DockChatController {
  readonly enabledPlatforms: readonly OutboundPlatform[];
  send(request: OutboundMessageRequest): Promise<readonly OutboundMessageDelivery[]>;
}

export interface LiveCaptionController {
  status(): Readonly<Record<string, unknown>>;
  preview(input?: unknown): Readonly<Record<string, unknown>>;
  clear(reason?: string): Readonly<Record<string, unknown>>;
}

class UnsupportedContentEncodingError extends Error {}
class OverlayAssetError extends Error {}

const ADD_ON_OVERLAY_ALIASES = Object.freeze<Record<string, string>>({
  '/overlay/shoutouts': 'thsv.automated-shoutouts',
  '/overlay/clips': 'thsv.random-clip-player',
  '/overlay/subathon': 'thsv.subathon-timer',
  '/overlay/countdown': 'thsv.starting-soon-countdown',
  '/overlay/ad-break': 'thsv.ad-break-companion',
});

/**
 * Pages that host several extension pages in one browser source, so a streaming app opens fewer pages. Each
 * extension still runs its own page inside (in a frame); only the switched-on extensions are included.
 */
export const COMBINED_OVERLAYS = Object.freeze<Record<string, readonly string[]>>({
  '/overlay/combined/redemption-cards': Object.freeze(['thsv.fan-crown', 'thsv.village-roll-call', 'thsv.chat-play-pack', 'thsv.viewer-spotlight', 'thsv.first-five']),
  '/overlay/combined/sounds': Object.freeze(['thsv.soundboard', 'thsv.random-sound']),
});

export function addOnOverlayModuleId(requestPath: string | undefined): string | undefined {
  if (requestPath === undefined) return undefined;
  const alias = ADD_ON_OVERLAY_ALIASES[requestPath];
  if (alias !== undefined) return alias;
  return /^\/overlay\/addons\/([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+)$/u.exec(requestPath)?.[1];
}

export function activeLivePlatforms(diagnostics: Readonly<Record<string, unknown>>): readonly unknown[] {
  const timedActions = diagnostics['timedActions'];
  const timedActionPlatforms = typeof timedActions === 'object' && timedActions !== null && !Array.isArray(timedActions) && Array.isArray((timedActions as Record<string, unknown>)['livePlatforms'])
    ? (timedActions as Record<string, unknown>)['livePlatforms'] as unknown[] : [];
  const mainFeatures = diagnostics['mainFeatures'];
  const broadcastDirector = typeof mainFeatures === 'object' && mainFeatures !== null && !Array.isArray(mainFeatures)
    ? (mainFeatures as Record<string, unknown>)['broadcastDirector'] : undefined;
  const featurePlatforms = typeof broadcastDirector === 'object' && broadcastDirector !== null && !Array.isArray(broadcastDirector) && Array.isArray((broadcastDirector as Record<string, unknown>)['livePlatforms'])
    ? (broadcastDirector as Record<string, unknown>)['livePlatforms'] as unknown[] : [];
  return [...new Set([...timedActionPlatforms, ...featurePlatforms])];
}

export class DiagnosticsServer {
  private server: Server | undefined;
  private readonly guard: MutableRequestGuard;
  private readonly meldLoopback = new MeldLoopback();
  private overlayTestSequence: OverlayTestSequence | undefined;
  private clipVideo: SprigCastClipVideo | undefined;
  /** Clips in a SprigCast video source: the Check and Set it up for me buttons in the clip extensions' settings. */
  public useClipVideo(clipVideo: SprigCastClipVideo): void { this.clipVideo = clipVideo; }
  private clipWindow: EdgeClipWindow | undefined;
  private overlayOutput: OverlayOutputStore | undefined;
  /** Overlay results in chat: the Results choice on each extension that can say its overlay result in chat. */
  public useOverlayOutput(store: OverlayOutputStore): void { this.overlayOutput = store; }
  public useClipWindow(clipWindow: EdgeClipWindow): void { this.clipWindow = clipWindow; }
  private endLiveSession: (() => Promise<void>) | undefined;
  /** End Session in the Wizard: closes a live session StreamBridge still holds after the stream really ended. */
  public useLiveSessionEnd(end: () => Promise<void>): void { this.endLiveSession = end; }
  private readonly overlayAssetDirectory: string;
  private readonly overlayThemeFile: string;
  private readonly clipMediaCacheDirectory: string;
  private readonly dockSessionToken = randomUUID();
  private readonly controlToken: string;
  private readonly wizardUnlockTickets = new Map<string, number>();
  private readonly supportBundleSnapshots = new Map<string, { readonly tabId: string; readonly expiresAt: number; readonly bundle: SupportBundleResult; readonly preview: SupportBundlePreview }>();
  private dockWindowStartedAt = Date.now();
  private dockRequestsInWindow = 0;
  private dockRequestActive = false;

  public constructor(
    private readonly config: BridgeConfig['service'] & BridgeConfig['security'],
    private readonly target: DiagnosticsTarget,
    private readonly logger: Logger,
    controlToken: string,
    private readonly requestShutdown?: () => void,
    private readonly overlayHub?: BrowserOverlayHub,
    private readonly wizard?: WizardService,
    private readonly dataRoot = 'data',
    private readonly commandDirectory?: CommandDirectoryService,
    private readonly dockChat?: DockChatController,
    private readonly liveCaptions?: LiveCaptionController,
    private readonly facebook?: FacebookPageAdapter,
    private readonly screenshotCourier?: ScreenshotCourierService,
    private readonly discordWebhooks?: DiscordWebhookVault,
    private readonly streamInfo?: StreamInfoController,
    private readonly controlPanel?: ControlPanelController,
    private readonly rewardQueue?: RewardQueueController,
    private readonly licence?: LicenceService,
    private readonly streamSummary?: Readonly<{ status: () => unknown }>,
    private readonly keyLights?: KeyLightService,
    private readonly hostedPages?: HostedPagesService,
    private readonly signInStart?: SignInStartService,
    private readonly idleUpdates?: IdleUpdateService,
    private readonly phoneRemote?: PhoneRemoteService,
    private readonly snapStudio?: SnapStudio,
    private readonly localAudio?: LocalAudioFolderService,
  ) {
    this.controlToken = controlToken;
    this.wizardAccess = new WizardAccessStore(dataRoot);
    this.guard = new MutableRequestGuard(controlToken, config.allowedOrigins, config.maxRequestsPerMinute, config.maxConcurrentRequests, undefined, hostedPages);
    // Must be derived from the configured data root, not a bare relative literal: the portable
    // Windows installer runs the bridge with its working directory inside the versioned, disposable
    // app/<version>/ folder, which is deleted on every upgrade. Anything meant to outlive an upgrade
    // has to be anchored to dataRoot, the one directory the installer promises to preserve.
    this.overlayAssetDirectory = join(dataRoot, 'runtime', 'overlay-assets');
    this.overlayThemeFile = join(dataRoot, 'state', 'overlay-theme.json');
    this.clipMediaCacheDirectory = join(dataRoot, 'runtime', 'clip-media-cache');
  }

  private readonly wizardAccess: WizardAccessStore;

  public async start(): Promise<void> {
    if (this.server !== undefined) return;
    const server = createServer((request, response) => void this.route(request, response));
    this.server = server;
    this.overlayHub?.attach(server);
    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException): void => {
        server.off('listening', onListening);
        if (error.code === 'EADDRINUSE') reject(new Error(`Port conflict: ${this.config.host}:${String(this.config.port)} is already in use`));
        else reject(error);
      };
      const onListening = (): void => { server.off('error', onError); resolve(); };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(this.config.port, this.config.host);
    });
    this.logger.info('Diagnostics server listening', { host: this.config.host, port: this.port });
  }

  public async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server === undefined) return;
    this.overlayHub?.stop();
    await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error)));
  }

  public get port(): number {
    const address = this.server?.address();
    return typeof address === 'object' && address !== null ? address.port : this.config.port;
  }

  private pruneSupportBundleSnapshots(): void {
    const now = Date.now();
    for (const [id, snapshot] of this.supportBundleSnapshots) if (snapshot.expiresAt <= now) this.supportBundleSnapshots.delete(id);
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    this.setSecurityHeaders(response);
    const requestPath = request.url?.split('?', 1)[0];
    let release: (() => void) | undefined;
    try {
      // Pages served from SlothBloom (off unless the creator turned it on) may read answers from this Bridge.
      // Nothing else changes for them: every request still needs a paired browser key.
      const hostedOrigin = this.hostedPages?.allowsOrigin(request.headers.origin) === true ? request.headers.origin : undefined;
      if (hostedOrigin !== undefined) {
        this.guard.assertLoopback(request);
        response.setHeader('access-control-allow-origin', hostedOrigin);
        response.setHeader('vary', 'Origin');
        response.setHeader('cross-origin-resource-policy', 'cross-origin');
        if (request.method === 'OPTIONS') {
          response.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE');
          response.setHeader('access-control-allow-headers', 'authorization, content-type, x-thsv-wizard-tab, x-thsv-support-preview');
          response.setHeader('access-control-allow-private-network', 'true');
          response.setHeader('access-control-max-age', '600');
          response.writeHead(204).end();
          return;
        }
      }
      if (this.hostedPages !== undefined && (requestPath === '/wizard/api/hosted-pages' || requestPath?.startsWith('/wizard/api/hosted-pages/') === true)) {
        if (request.method === 'POST' && requestPath === '/wizard/api/hosted-pages/pair') {
          // The one call a SlothBloom page makes before it has a key: it swaps the code shown on this PC for one.
          this.guard.assertLoopback(request);
          if (hostedOrigin === undefined) throw new RequestGuardError(403, 'Pairing only works from the SlothBloom pages, after you turn them on in StreamBridge.');
          try { return this.reply(response, 201, await this.hostedPages.pair(JSON.parse((await readBody(request, 512)).text) as unknown)); }
          catch (error) { if (error instanceof HostedPagesError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
        }
        // Everything else here is managed from the copy of StreamBridge on this PC only.
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        try {
          if (request.method === 'GET' && requestPath === '/wizard/api/hosted-pages') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, this.hostedPages.status());
          }
          if (request.method === 'PUT' && requestPath === '/wizard/api/hosted-pages') {
            release = this.guard.acquire(request, true);
            const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
            if (typeof input['enabled'] !== 'boolean') return this.reply(response, 400, { error: 'Choose on or off.' });
            if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Turning SlothBloom pages on or off needs your approval.' });
            this.logger.info('SlothBloom pages switched', { enabled: input['enabled'] });
            return this.reply(response, 200, await this.hostedPages.setEnabled(input['enabled']));
          }
          if (request.method === 'POST' && requestPath === '/wizard/api/hosted-pages/code') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 201, this.hostedPages.createCode());
          }
          if (request.method === 'DELETE' && requestPath.startsWith('/wizard/api/hosted-pages/browsers/')) {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, await this.hostedPages.unpair(decodeURIComponent(requestPath.slice('/wizard/api/hosted-pages/browsers/'.length))));
          }
        } catch (error) { if (error instanceof HostedPagesError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
      }
      if (requestPath === '/wizard/api/meld-loopback') {
        // Lets Meld Studio (a Microsoft Store app) open StreamBridge's pages: only the copy of StreamBridge on this PC may change it.
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        try {
          if (request.method === 'GET') {
            release = this.guard.acquire(request, false);
            const status = await this.meldLoopback.status();
            return this.reply(response, 200, { supported: status.supported, installed: status.installed, allowed: status.allowed });
          }
          if (request.method === 'POST') {
            release = this.guard.acquire(request, true);
            const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
            if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Changing this Windows setting needs your approval.' });
            this.logger.info('Meld Studio: asking Windows to let Meld open StreamBridge pages');
            return this.reply(response, 200, await this.meldLoopback.allow());
          }
        } catch (error) { if (error instanceof MeldLoopbackError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
      }
      if (this.phoneRemote !== undefined && (requestPath === '/wizard/api/phone-remote' || requestPath?.startsWith('/wizard/api/phone-remote/') === true)) {
        // Lets phones on the home network in: only the copy of StreamBridge on this PC may change it.
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        try {
          if (request.method === 'GET' && requestPath === '/wizard/api/phone-remote') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, this.phoneRemote.status());
          }
          if (request.method === 'PUT' && requestPath === '/wizard/api/phone-remote') {
            release = this.guard.acquire(request, true);
            const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
            if (typeof input['enabled'] !== 'boolean') return this.reply(response, 400, { error: 'Choose on or off.' });
            if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Turning the Phone Control Panel on or off needs your approval.' });
            this.logger.info('Phone Control Panel switched', { enabled: input['enabled'] });
            return this.reply(response, 200, await this.phoneRemote.setEnabled(input['enabled']));
          }
          if (request.method === 'GET' && requestPath === '/wizard/api/phone-remote/firewall') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, await this.phoneRemote.firewallStatus());
          }
          if (request.method === 'POST' && requestPath === '/wizard/api/phone-remote/firewall') {
            release = this.guard.acquire(request, true);
            const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
            if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Changing Windows Firewall needs your approval.' });
            this.logger.info('Phone Control Panel: asking Windows to allow phones through the firewall');
            return this.reply(response, 200, await this.phoneRemote.allowThroughFirewall());
          }
          if (request.method === 'POST' && requestPath === '/wizard/api/phone-remote/code') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 201, this.phoneRemote.createCode());
          }
          if (request.method === 'DELETE' && requestPath.startsWith('/wizard/api/phone-remote/phones/')) {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, await this.phoneRemote.unpair(decodeURIComponent(requestPath.slice('/wizard/api/phone-remote/phones/'.length))));
          }
        } catch (error) { if (error instanceof HostedPagesError || error instanceof PhoneFirewallError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
      }
      if (this.idleUpdates !== undefined && requestPath === '/wizard/api/updates/install-when-idle') {
        // Installs on this PC: only the copy of StreamBridge on this PC may read or change it.
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        if (request.method === 'GET') { release = this.guard.acquire(request, false); return this.reply(response, 200, await this.idleUpdates.status()); }
        if (request.method === 'PUT') {
          release = this.guard.acquire(request, true);
          const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
          if (typeof input['enabled'] !== 'boolean') return this.reply(response, 400, { error: 'Choose on or off.' });
          if (input['enabled'] && input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Installing updates by themselves needs your approval.' });
          return this.reply(response, 200, await this.idleUpdates.setEnabled(input['enabled']));
        }
      }
      if (this.overlayOutput !== undefined && requestPath === '/wizard/api/overlay-output') {
        if (request.method === 'GET') {
          release = this.guard.acquire(request, false);
          return this.reply(response, 200, { extensions: this.overlayOutput.list() });
        }
        if (request.method === 'PUT') {
          release = this.guard.acquire(request, true);
          const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
          const moduleId = typeof input['moduleId'] === 'string' ? input['moduleId'] : '';
          try { await this.overlayOutput.set(moduleId, input['mode']); }
          catch (error) { return this.reply(response, 400, { error: error instanceof Error ? error.message : String(error) }); }
          this.logger.info('Extension results choice saved', { moduleId, mode: input['mode'] });
          return this.reply(response, 200, { extensions: this.overlayOutput.list() });
        }
      }
      if (this.signInStart !== undefined && requestPath === '/wizard/api/sign-in-start') {
        // A Windows setting on this PC: only the copy of StreamBridge on this PC may read or change it.
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        try {
          if (request.method === 'GET') {
            release = this.guard.acquire(request, false);
            return this.reply(response, 200, await this.signInStart.status());
          }
          if (request.method === 'PUT') {
            release = this.guard.acquire(request, true);
            const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
            if (typeof input['enabled'] !== 'boolean') return this.reply(response, 400, { error: 'Choose on or off.' });
            if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Starting with Windows needs your approval.' });
            this.logger.info('Start with Windows switched', { enabled: input['enabled'] });
            return this.reply(response, 200, await this.signInStart.setEnabled(input['enabled']));
          }
        } catch (error) { if (error instanceof SignInStartError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
      }
      if (request.method === 'GET' && request.url === '/health') {
        this.guard.assertLoopback(request);
        // The tray's freeze watchdog remembers this so it never restarts a Bridge that was live.
        let live: boolean | undefined;
        try { live = activeLivePlatforms(this.target.diagnostics()).length > 0; } catch { live = undefined; }
        return this.reply(response, 200, { ...this.target.health(), version: STREAMBRIDGE_VERSION, live });
      }
      if (request.method === 'GET' && request.url === '/ready') {
        this.guard.assertLoopback(request);
        const readiness = this.target.readiness();
        const acceptance = this.wizard?.liveAcceptanceAttentionSummary();
        return this.reply(response, readiness['ready'] === true ? 200 : 503, acceptance === undefined ? readiness : { ...readiness, acceptance });
      }
      if (request.method === 'GET' && request.url === '/diagnostics') {
        this.guard.assertLoopback(request);
        return this.reply(response, 200, { ...this.target.diagnostics(), browserOverlay: this.overlayHub?.status() });
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/unlock-tickets') {
        release = this.guard.acquire(request, false);
        const now = Date.now();
        for (const [digest, expiresAt] of this.wizardUnlockTickets) if (expiresAt <= now) this.wizardUnlockTickets.delete(digest);
        if (this.wizardUnlockTickets.size >= 8) {
          const oldest = this.wizardUnlockTickets.keys().next().value;
          if (oldest !== undefined) this.wizardUnlockTickets.delete(oldest);
        }
        const ticket = randomBytes(32).toString('base64url');
        this.wizardUnlockTickets.set(createHash('sha256').update(ticket).digest('hex'), now + 60_000);
        return this.reply(response, 201, { ticket, expiresInSeconds: 60 });
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/access') {
        this.guard.assertLoopback(request);
        return this.reply(response, 200, { mode: await this.wizardAccess.mode() });
      }
      if (request.method === 'PUT' && requestPath === '/wizard/api/access') {
        if (hostedOrigin !== undefined) throw new RequestGuardError(403, 'Change this in StreamBridge on your PC.');
        release = this.guard.acquire(request, true);
        const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
        if (input['mode'] !== 'password' && input['mode'] !== 'this-pc') return this.reply(response, 400, { error: 'Choose password or this-pc.' });
        if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Changing how the wizard unlocks needs your approval.' });
        await this.wizardAccess.setMode(input['mode']);
        this.logger.info('Wizard unlock mode changed', { mode: input['mode'] });
        return this.reply(response, 200, { mode: input['mode'] });
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/unlock-local') {
        // One-click unlock, only when the creator chose it. The request must come from the StreamBridge
        // page itself: a browser always sends Origin on POST, and the JSON body plus the custom header
        // force a CORS preflight that this server never approves, so other websites cannot do this.
        this.assertWizardUnlockRequest(request);
        if (request.headers.origin === undefined || typeof request.headers['x-thsv-wizard-tab'] !== 'string') throw new RequestGuardError(403, 'One-click unlock only works from the StreamBridge wizard page.');
        if (await this.wizardAccess.mode() !== 'this-pc') throw new RequestGuardError(403, 'This wizard is protected with a password. Use Open THSV Setup Wizard, or paste the password.');
        return this.reply(response, 200, { controlToken: this.controlToken });
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/unlock') {
        this.assertWizardUnlockRequest(request);
        const body = await readBody(request, 512);
        const input = JSON.parse(body.text) as Record<string, unknown>;
        const ticket = typeof input['ticket'] === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(input['ticket']) ? input['ticket'] : '';
        const digest = createHash('sha256').update(ticket).digest('hex');
        const expiresAt = this.wizardUnlockTickets.get(digest);
        this.wizardUnlockTickets.delete(digest);
        if (ticket.length === 0 || expiresAt === undefined || expiresAt <= Date.now()) throw new RequestGuardError(401, 'This wizard unlock link is invalid or expired');
        return this.reply(response, 200, { controlToken: this.controlToken });
      }
      if (request.method === 'GET' && (requestPath === '/commands' || requestPath === '/commands/')) {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        return this.commandDirectoryPage(response);
      }
      if (request.method === 'GET' && requestPath === '/commands/catalog.json') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        const catalogue = this.commandDirectory.catalogue();
        response.setHeader('etag', `"${catalogue.catalogHash}"`);
        return this.reply(response, 200, catalogue);
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/commands/directory') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        release = this.guard.acquire(request, false);
        const streamerBot = await this.commandDirectory.refreshStreamerBotCommands();
        return this.reply(response, 200, { ...this.commandDirectory.catalogue(), publishing: this.commandDirectory.publicationStatus(), streamerBot });
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/commands/directory/moderator') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        release = this.guard.acquire(request, false);
        const streamerBot = await this.commandDirectory.refreshStreamerBotCommands();
        return this.reply(response, 200, { ...this.commandDirectory.moderatorCatalogue(), streamerBot });
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/commands/directory/publish') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        // This is a bodyless control operation. Authentication, origin, loopback,
        // rate, and concurrency checks still apply; requiring JSON would reject
        // the wizard's ordinary POST before it reached the publisher.
        release = this.guard.acquire(request, false);
        await this.commandDirectory.refreshStreamerBotCommands();
        const result = await this.commandDirectory.publish();
        return this.reply(response, result.state === 'failed' ? 502 : result.state === 'disabled' ? 409 : 200, result);
      }
      if (request.method === 'DELETE' && requestPath === '/wizard/api/commands/directory/publish') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        release = this.guard.acquire(request, false);
        const result = await this.commandDirectory.removePublished();
        return this.reply(response, result.state === 'failed' ? 502 : result.state === 'disabled' ? 409 : 200, result);
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/commands/directory/export') {
        if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
        release = this.guard.acquire(request, false);
        const catalogue = this.commandDirectory.catalogue();
        response.statusCode = 200;
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.setHeader('content-disposition', 'attachment; filename="thsv-stream-commands.html"');
        response.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
        response.end(this.commandDirectory.html(catalogue));
        return;
      }
      if (request.method === 'GET' && request.url === '/overlay/strings') {
        this.guard.assertLoopback(request);
        return this.reply(response, 200, overlayStrings());
      }
      if (request.method === 'GET' && request.url === '/overlay/theme') {
        this.guard.assertLoopback(request);
        return this.reply(response, 200, await readOverlayTheme(this.overlayThemeFile));
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/overlay-theme' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        const theme = await saveOverlayTheme(this.overlayThemeFile, JSON.parse(body.text) as unknown);
        this.overlayHub?.publishOverlayTheme({ ...theme });
        return this.reply(response, 200, theme);
      }
      if (request.method === 'GET' && request.url === '/overlay/config' && this.overlayHub !== undefined) {
        this.guard.assertLoopback(request);
        return this.reply(response, 200, this.overlayHub.clientConfig());
      }
      if (request.url === '/wizard/api/facebook' && request.method === 'GET' && this.facebook) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.facebook.status());
      }
      if (request.url === '/wizard/api/facebook' && request.method === 'PUT' && this.facebook) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 24576);
        const input: unknown = JSON.parse(body.text);
        if (typeof input === 'object' && input !== null && 'token' in input &&
            typeof input.token === 'string' && input.token.trim() === this.controlToken) {
          return this.reply(response, 400, { error: 'Paste your Facebook Page access token. The wizard unlock token cannot be used here.' });
        }
        return this.reply(response, 200, await this.facebook.configure(input));
      }
      if (request.url === '/wizard/api/facebook/enabled' && request.method === 'POST' && this.facebook) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.facebook.setEnabled(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/facebook/alerts' && request.method === 'POST' && this.facebook) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.facebook.setAlerts(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/facebook/output' && request.method === 'POST' && this.facebook) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.facebook.setOutput(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/facebook/alerts/test' && request.method === 'POST' && this.facebook) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.facebook.testAlerts());
      }
      if (request.url === '/wizard/api/facebook/test' && request.method === 'POST' && this.facebook) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.facebook.test());
      }
      if (request.url === '/wizard/api/key-lights' && request.method === 'GET' && this.keyLights) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.keyLights.status());
      }
      if (request.url === '/wizard/api/key-lights' && request.method === 'PUT' && this.keyLights) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 16 * 1024);
        return this.reply(response, 200, await this.keyLights.save(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/key-lights/discover' && request.method === 'POST' && this.keyLights) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, { lights: await this.keyLights.discover() });
      }
      if (request.url === '/wizard/api/key-lights/test' && request.method === 'POST' && this.keyLights) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.keyLights.test(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/stream-summary' && request.method === 'GET' && this.streamSummary) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.streamSummary.status());
      }
      if (request.url === '/wizard/api/licence' && request.method === 'GET' && this.licence) {
        release = this.guard.acquire(request, false);
        await this.licence.start();
        return this.reply(response, 200, this.licence.status());
      }
      if (request.url === '/wizard/api/licence/activate' && request.method === 'POST' && this.licence) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        return this.reply(response, 200, await this.licence.activate(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/licence/check' && request.method === 'POST' && this.licence) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.licence.check());
      }
      if (request.url === '/wizard/api/licence/free-platforms' && request.method === 'POST' && this.licence) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        return this.reply(response, 200, await this.licence.chooseFreePlatforms(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/licence/deactivate' && request.method === 'POST' && this.licence) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.licence.deactivate());
      }
      if (request.url === '/wizard/api/discord-webhooks' && request.method === 'GET' && this.discordWebhooks) {
        release = this.guard.acquire(request, false);
        await this.discordWebhooks.start();
        return this.reply(response, 200, this.discordWebhooks.status());
      }
      if (request.url === '/wizard/api/discord-webhooks' && request.method === 'PUT' && this.discordWebhooks) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 32_768);
        return this.reply(response, 200, await this.discordWebhooks.configure(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/discord-webhooks/test' && request.method === 'POST' && this.discordWebhooks) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        const ids = body.text.trim() === '' ? undefined : (JSON.parse(body.text) as { ids?: unknown }).ids;
        if (ids !== undefined && (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))) return this.reply(response, 400, { error: 'Choose webhooks by their ID.' });
        return this.reply(response, 200, { results: await this.discordWebhooks.test(ids) });
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/reward-queue' && this.rewardQueue !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { skipQueueRewards: this.rewardQueue.skipQueueRewards() });
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/control-panel' && this.controlPanel !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.controlPanel.tabs());
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/control-panel/status' && this.controlPanel !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1_024);
        return this.reply(response, 200, await this.controlPanel.status((JSON.parse(body.text) as { moduleId?: unknown }).moduleId));
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/control-panel/action' && this.controlPanel !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 8_192);
        return this.reply(response, 200, await this.controlPanel.action(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'PUT' && requestPath === '/wizard/api/control-panel/settings' && this.controlPanel !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.controlPanel.saveSettings(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/stream-info' && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.streamInfo.status());
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/stream-info/apply' && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        return this.reply(response, 202, await this.streamInfo.apply(JSON.parse(body.text) as unknown));
      }
      const streamInfoResult = request.method === 'GET' ? /^\/wizard\/api\/stream-info\/results\/(stream-info-[0-9a-f-]{36})$/u.exec(requestPath ?? '') : null;
      if (streamInfoResult?.[1] !== undefined && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.streamInfo.result(streamInfoResult[1]));
      }
      if (request.method === 'GET' && requestPath === '/wizard/api/console-presence' && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.streamInfo.consoleSignIns());
      }
      if (request.method === 'PUT' && requestPath === '/wizard/api/console-presence' && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        const input = JSON.parse(body.text) as unknown;
        // The Wizard password is never a console sign-in; refuse it so it cannot be stored by mistake.
        if (typeof input === 'object' && input !== null && Object.values(input).some((value) => value === this.controlToken)) return this.reply(response, 400, { error: 'That is the Wizard password. Paste the OpenXBL key or the NPSSO instead.' });
        return this.reply(response, 200, await this.streamInfo.saveConsoleSignIns(input));
      }
      if (request.method === 'POST' && requestPath === '/wizard/api/console-presence/test' && this.streamInfo !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.streamInfo.testConsole((JSON.parse(body.text) as Record<string, unknown>)['platform']));
      }
      if (request.url === '/wizard/api/discord-screenshots' && request.method === 'GET' && this.screenshotCourier) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.screenshotCourier.status());
      }
      if (request.url === '/wizard/api/discord-screenshots' && request.method === 'PUT' && this.screenshotCourier) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 32_768);
        return this.reply(response, 200, await this.screenshotCourier.configure(JSON.parse(body.text) as unknown));
      }
      if (request.url === '/wizard/api/discord-screenshots/capture-options' && request.method === 'GET' && this.screenshotCourier) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.screenshotCourier.captureOptions());
      }
      if (request.url === '/wizard/api/discord-screenshots/capture-test' && request.method === 'POST' && this.screenshotCourier) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.screenshotCourier.captureTest());
      }
      if (request.url === '/wizard/api/discord-screenshots/test' && request.method === 'POST' && this.screenshotCourier) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, { results: await this.screenshotCourier.sendTest() });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/live-captions' && this.liveCaptions !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.liveCaptions.status());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/live-captions/preview' && this.liveCaptions !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 8_192);
        const input = body.text.trim() === '' ? undefined : JSON.parse(body.text) as unknown;
        return this.reply(response, 200, this.liveCaptions.preview(input));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/live-captions/clear' && this.liveCaptions !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.liveCaptions.clear('wizard-request'));
      }
      if (request.method === 'GET' && requestPath === '/overlay/chat/dock') {
        this.guard.assertLoopback(request);
        response.setHeader('set-cookie', `thsv_dock=${this.dockSessionToken}; HttpOnly; SameSite=Strict; Path=/overlay/chat/dock`);
        return await this.overlayAsset(response, requestPath);
      }
      if (request.method === 'GET' && requestPath === '/overlay/chat/dock/config') {
        this.assertDockSession(request);
        return this.reply(response, 200, {
          enabled: this.dockChat !== undefined,
          platforms: this.dockChat?.enabledPlatforms ?? [],
          characterLimits: { twitch: 500, youtube: 200, kick: 500, tiktok: 150, facebook: 500 },
          accountMode: { twitch: 'creator', youtube: 'creator', kick: 'creator', tiktok: 'tikfinity-configured-sender', facebook: 'page' },
        });
      }
      if (request.method === 'POST' && requestPath === '/overlay/chat/dock/send') {
        this.assertDockSession(request, true);
        if (this.dockChat === undefined) return this.reply(response, 503, { error: 'Interactive chat delivery is unavailable.' });
        const releaseDock = this.acquireDockRequest();
        try {
          const body = await readBody(request, 2_048);
          const input = JSON.parse(body.text) as Record<string, unknown>;
          const message = typeof input['message'] === 'string' ? input['message'].trim().replace(/\s+/gu, ' ') : '';
          const target = typeof input['target'] === 'string' ? input['target'].toLowerCase() : '';
          const selectedPlatforms = target === 'all'
            ? [...this.dockChat.enabledPlatforms]
            : this.dockChat.enabledPlatforms.includes(target as OutboundPlatform) ? [target as OutboundPlatform] : [];
          if (message.length === 0) return this.reply(response, 400, { error: 'Type a chat message before sending.' });
          if (selectedPlatforms.length === 0) return this.reply(response, 400, { error: 'Choose an enabled chat platform.' });
          const limits: Readonly<Record<OutboundPlatform, number>> = { twitch: 500, youtube: 200, kick: 500, tiktok: 150, facebook: 500 };
          const maximum = Math.min(...selectedPlatforms.map((platform) => limits[platform]));
          if (Array.from(message).length > maximum) return this.reply(response, 400, { error: `Message exceeds the ${String(maximum)} character limit for the selected destination.` });
          const deliveries = await this.dockChat.send({ message, routing: 'selected', selectedPlatforms, overflow: 'reject' });
          return this.reply(response, 202, { accepted: deliveries.every((delivery) => delivery.accepted), deliveries });
        } finally { releaseDock(); }
      }
      if (request.method === 'GET' && requestPath !== undefined && ['/overlay/addons/host.js', '/overlay/addons/host.css', '/overlay/addons/critters.js', '/overlay/addons/critter-stage.js', '/overlay/addons/snap.js'].includes(requestPath)) return await this.overlayAsset(response, requestPath);
      if (request.method === 'GET' && requestPath !== undefined && CRITTER_STAGE_FILE.test(requestPath)) return await this.critterStageFile(response, requestPath);
      const combinedModules = request.method === 'GET' && requestPath !== undefined ? COMBINED_OVERLAYS[requestPath] : undefined;
      if (combinedModules !== undefined && this.overlayHub !== undefined && this.wizard !== undefined) {
        this.guard.assertLoopback(request);
        if (!this.overlayHub.clientConfig().enabled) return this.reply(response, 404, { error: 'Overlay not found' });
        const addOns = await this.wizard.listAddOns();
        const shown = combinedModules.filter((moduleId) => addOns.some((addOn) => addOn.moduleId === moduleId && addOn.health === 'installed' && addOn.enabled && addOn.permissions.includes('overlay.publish')));
        return await this.combinedOverlay(response, shown);
      }
      const addOnOverlayModule = request.method === 'GET' ? addOnOverlayModuleId(requestPath) : undefined;
      if (addOnOverlayModule !== undefined && this.overlayHub !== undefined && this.wizard !== undefined) {
        this.guard.assertLoopback(request);
        const addOn = (await this.wizard.listAddOns()).find((candidate) => candidate.moduleId === addOnOverlayModule);
        if (!this.overlayHub.clientConfig().enabled || addOn === undefined || addOn.health !== 'installed' || !addOn.enabled || !addOn.permissions.includes('overlay.publish')) return this.reply(response, 404, { error: 'Add-on overlay not found' });
        return await this.addOnOverlayAsset(response, 'addon-host.html');
      }
      if (request.method === 'GET' && request.url === '/wizard/api/overview' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.overview());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/inspect' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.inspect());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streamerbot/import-catalogue' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.streamerBotImportCatalogue());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot/import-package' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.generateStreamerBotImport(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streamerbot-launcher' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.streamerBotLauncherStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/detect' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        return this.reply(response, 200, await this.wizard.detectStreamerBotLauncher());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/save' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        return this.reply(response, 200, await this.wizard.saveStreamerBotLauncher(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/choose' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.chooseStreamerBotLauncher(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/optional/save' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4_096);
        return this.reply(response, 200, await this.wizard.saveOptionalStreamingApplication(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/optional/choose' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.chooseOptionalStreamingApplication(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/tiktok-live-automation' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.tiktokLiveAutomationStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/tiktok-live-automation' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 256);
        return this.reply(response, 200, await this.wizard.setTiktokLiveAutomation(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/optional/enable' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.enableOptionalStreamingApplication(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/optional/circuit/reset' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.resetOptionalStreamingApplicationCircuit(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/start' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.startStreamerBotSafely(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/start-all' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.startAllStreamingTools(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/live-session/end' && this.endLiveSession !== undefined) {
        release = this.guard.acquire(request, true);
        const before = activeLivePlatforms(this.target.diagnostics());
        await this.endLiveSession();
        return this.reply(response, 200, { ended: before, livePlatforms: activeLivePlatforms(this.target.diagnostics()) });
      }
      if (request.method === 'POST' && request.url === '/wizard/api/restart' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (activeLivePlatforms(this.target.diagnostics()).length > 0) return this.reply(response, 409, { error: 'StreamBridge will not restart while a platform is live. Finish the stream, then use Restart safely again.' });
        const body = await readBody(request, 512);
        return this.reply(response, 202, await this.wizard.restartStreamBridge(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/shortcut' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.createStreamerBotDesktopShortcut(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot-launcher/open-folder' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, this.wizard.openStreamBridgeInstallFolder(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/transactions' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 201, await this.wizard.beginTransaction(wizardTabLease(request)));
      }
      const stageMatch = request.method === 'POST' ? /^\/wizard\/api\/transactions\/([0-9a-f-]+)\/stage$/u.exec(request.url ?? '') : null;
      if (stageMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, this.wizard.stageTransaction(stageMatch[1], JSON.parse(body.text) as unknown,wizardTabLease(request)));
      }
      const importMatch = request.method === 'POST' ? /^\/wizard\/api\/transactions\/([0-9a-f-]+)\/import$/u.exec(request.url ?? '') : null;
      if (importMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, this.wizard.stageImport(importMatch[1], JSON.parse(body.text) as unknown,wizardTabLease(request)));
      }
      const commitMatch = request.method === 'POST' ? /^\/wizard\/api\/transactions\/([0-9a-f-]+)\/commit$/u.exec(request.url ?? '') : null;
      if (commitMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.commitTransaction(commitMatch[1],wizardTabLease(request)));
      }
      const cancelMatch = request.method === 'POST' ? /^\/wizard\/api\/transactions\/([0-9a-f-]+)\/cancel$/u.exec(request.url ?? '') : null;
      if (cancelMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.cancelTransaction(cancelMatch[1],wizardTabLease(request)));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/commands/sync' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.syncCommands());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/commands/generate' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.generateCommands(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/commands/verify' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.verifyGeneratedCommands(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/commands/administer' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.administerCommand(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/rewards/administer' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.administerReward(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/diagnostics' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.diagnostics());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/log-storage' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.logStorageStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/log-storage/preview' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, 2_048);
        return this.reply(response, 200, await this.wizard.previewLogStorage(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/log-storage/prune' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 2_048);
        return this.reply(response, 200, await this.wizard.applyLogStorage(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streamerbot/triggers' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.triggerAssuranceStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot/triggers/reconcile' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.reconcileStreamerBotTriggers(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streamerbot/triggers/backups' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.streamerBotTriggerBackups());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streamerbot/triggers/restore' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 2048);
        return this.reply(response, 200, await this.wizard.restoreStreamerBotTriggerBackup(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/test-all-integrations' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const result = await this.wizard.runOperationalRehearsal();
        return this.reply(response, 200, { ...result, testedAt: result['rehearsedAt'], checks: result['steps'] });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/whats-new' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await whatsNew(STREAMBRIDGE_VERSION));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/preflight' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const tools = await this.wizard.streamingToolsPreflight();
        const launcherPreflight = tools['launcher'] as Readonly<Record<string, unknown>>;
        const diagnostics = this.target.diagnostics(); const mainFeatures = diagnostics['mainFeatures'];
        return this.reply(response, 200, { ...tools, launcherPreflight, launcher: launcherPreflight['launcher'], readiness: this.target.readiness(), configuration: await this.wizard.configurationActivation(), provenance: this.wizard.provenance(), obsInventory: this.wizard.obsInventoryStatus(this.overlayHub?.status()), ...(typeof mainFeatures === 'object' && mainFeatures !== null && !Array.isArray(mainFeatures) ? { mainFeatures } : {}), ...(this.overlayHub === undefined ? {} : { overlay: this.overlayHub.status() }) });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/operations/health' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.operationalHealth());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/overlay-layout' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.overlayLayoutReport());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/operations/drift' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.installedStateDrift());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/operations/repair' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.repairInstalledState(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/operations/rehearsal' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.runOperationalRehearsal());
      }
      if (request.method === 'GET' && request.url?.startsWith('/wizard/api/operations/timeline') === true && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const limit = Number(new URL(request.url, 'http://127.0.0.1').searchParams.get('limit') ?? '100');
        return this.reply(response, 200, this.wizard.operationalTimeline(Number.isSafeInteger(limit) ? limit : 100));
      }
      const timelineReplayMatch = request.method === 'POST' ? /^\/wizard\/api\/operations\/timeline\/([^/]+)\/replay$/u.exec(request.url ?? '') : null;
      if (timelineReplayMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, this.wizard.replayOperationalTimelineEvent(decodeURIComponent(timelineReplayMatch[1]), JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/operations/post-stream-report' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.latestPostStreamReport());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/support-bundle' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        this.pruneSupportBundleSnapshots();
        const previewId = typeof request.headers['x-thsv-support-preview'] === 'string' ? request.headers['x-thsv-support-preview'] : '';
        const snapshot = this.supportBundleSnapshots.get(previewId);
        if (snapshot === undefined || snapshot.expiresAt <= Date.now() || snapshot.tabId !== wizardTabLease(request)) return this.reply(response, 409, { error: 'Preview this support bundle in the current Wizard tab before downloading it.' });
        this.supportBundleSnapshots.delete(previewId);
        const bundle = snapshot.bundle;
        response.statusCode = 200;
        response.setHeader('content-type', 'application/zip');
        response.setHeader('content-disposition', `attachment; filename="${bundle.filename}"`);
        response.setHeader('content-length', String(bundle.bytes.byteLength));
        response.end(bundle.bytes);
        return;
      }
      if (request.method === 'GET' && request.url === '/wizard/api/support-bundle/preview' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        this.pruneSupportBundleSnapshots();
        while (this.supportBundleSnapshots.size >= 8) this.supportBundleSnapshots.delete(this.supportBundleSnapshots.keys().next().value ?? '');
        const [toolsResult, launcherResult, configurationResult, eventLogResult] = await Promise.allSettled([this.wizard.streamingToolsPreflight(), this.wizard.launcherSupportSnapshot(), this.wizard.exportConfiguration(), readSanitizedWindowsApplicationEvents()]);
        const broadcastAutomation = toolsResult.status === 'fulfilled' ? toolsResult.value['broadcastAutomation'] as Readonly<Record<string, unknown>> : undefined;
        const launcher = launcherResult.status === 'fulfilled' ? launcherResult.value : undefined;
        const safeConfiguration = configurationResult.status === 'fulfilled' ? configurationResult.value : undefined;
        const windowsApplicationEvents = eventLogResult.status === 'fulfilled' ? eventLogResult.value : undefined;
        const prepared = await prepareSupportBundle(this.dataRoot, { health: this.target.health(), readiness: this.target.readiness(), diagnostics: this.target.diagnostics(), broadcastConnections: this.wizard.broadcastConnectionStatus(), ...(launcher === undefined ? {} : { launcher }), ...(broadcastAutomation === undefined ? {} : { broadcastAutomation }), ...(safeConfiguration === undefined ? {} : { safeConfiguration }), ...(windowsApplicationEvents === undefined ? {} : { windowsApplicationEvents }), ...(this.overlayHub === undefined ? {} : { overlay: this.overlayHub.status() }) });
        const previewId = randomUUID(); const expiresAt = Date.now() + 5 * 60_000;
        this.supportBundleSnapshots.set(previewId, { tabId: wizardTabLease(request), expiresAt, ...prepared });
        return this.reply(response, 200, { ...prepared.preview, previewId, expiresAt: new Date(expiresAt).toISOString() });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/readiness' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const overlay = this.overlayHub?.status();
        const diagnostics = this.target.diagnostics();
        const mainFeatures = diagnostics['mainFeatures'];
        return this.reply(response, 200, { readiness: this.target.readiness(), launcher: await this.wizard.streamerBotLauncherStatus(), configuration: await this.wizard.configurationActivation(), provenance: this.wizard.provenance(), obsInventory: this.wizard.obsInventoryStatus(overlay), ...(typeof mainFeatures === 'object' && mainFeatures !== null && !Array.isArray(mainFeatures) ? { mainFeatures } : {}), ...(overlay === undefined ? {} : { overlay }) });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/pre-stream-report' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const report = await createPreStreamReport(this.dataRoot, { provenance: this.wizard.provenance(), readiness: this.target.readiness(), obsInventory: this.wizard.obsInventoryStatus(this.overlayHub?.status()), liveAcceptance: this.wizard.liveAcceptanceStatus() });
        response.statusCode = 200;
        response.setHeader('content-type', 'application/json; charset=utf-8');
        response.setHeader('content-disposition', `attachment; filename="${report.filename}"`);
        response.setHeader('content-length', String(report.bytes.byteLength));
        response.end(report.bytes);
        return;
      }
      if (request.method === 'POST' && request.url === '/wizard/api/pre-stream-report/compare' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, Math.min(this.config.maxPayloadBytes, 512 * 1024)); const input = JSON.parse(body.text) as unknown;
        if (typeof input !== 'object' || input === null || Array.isArray(input) || !('baseline' in input)) throw new PreStreamReportError('Choose an earlier sanitized pre-stream report to compare.');
        const current = await createPreStreamReport(this.dataRoot, { provenance: this.wizard.provenance(), readiness: this.target.readiness(), obsInventory: this.wizard.obsInventoryStatus(this.overlayHub?.status()), liveAcceptance: this.wizard.liveAcceptanceStatus() });
        return this.reply(response, 200, comparePreStreamReports((input as Record<string, unknown>)['baseline'], JSON.parse(new TextDecoder().decode(current.bytes)) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/website-companion' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.websiteCompanionStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/website-companion/pair' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.startWebsitePairing());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/website-companion/check' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.checkWebsitePairing());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/website-companion/publish' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.publishWebsiteConfiguration());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/website-companion/stage-draft' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.stageWebsiteConfigurationDraft(wizardTabLease(request)));
      }
      if (request.method === 'DELETE' && request.url === '/wizard/api/website-companion' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.disconnectWebsiteCompanion());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/coordination/reset' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.resetAddOnCoordination === undefined) return this.reply(response, 503, { error: 'Add-on coordination reset is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        const input = JSON.parse(body.text) as Record<string, unknown>;
        if (input['approvedByCreator'] !== true) return this.reply(response, 403, { error: 'Coordination reset requires explicit creator approval.' });
        const resource = typeof input['resource'] === 'string' && input['resource'].length > 0 ? input['resource'] : undefined;
        return this.reply(response, 200, this.target.resetAddOnCoordination(resource));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/viewer-foundation/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerViewerFoundation === undefined) return this.reply(response, 503, { error: 'Viewer Foundation administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerViewerFoundation(JSON.parse(body.text) as ViewerFoundationAdminRequestV1));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/viewer-foundation' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { integration: await this.wizard.viewerFoundation() });
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/viewer-foundation/settings' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.saveViewerFoundationSettings(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/viewer-foundation/migration' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await readLegacyViewerMigration(this.dataRoot));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/viewer-foundation/migration' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerViewerFoundation === undefined) return this.reply(response, 503, { error: 'Viewer Foundation administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes); const input = JSON.parse(body.text) as Record<string, unknown>;
        if (input['approvedByCreator'] !== true || typeof input['migrationDigest'] !== 'string') return this.reply(response, 403, { error: 'Legacy migration requires explicit creator approval and the preview digest.' });
        const preview = await readLegacyViewerMigration(this.dataRoot);
        if (!preview.found || preview.digest !== input['migrationDigest']) return this.reply(response, 409, { error: 'The legacy state changed after preview. Preview it again before importing.' });
        return this.reply(response, 200, await this.target.administerViewerFoundation({ operation: 'import-legacy', approvedByCreator: true, migrationDigest: preview.digest, legacyViewers: preview.records }));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/community-analytics/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerCommunityAnalytics === undefined) return this.reply(response, 503, { error: 'Community Analytics administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerCommunityAnalytics(JSON.parse(body.text) as CommunityAnalyticsAdminRequestV1));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/community-analytics' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { integration: await this.wizard.communityAnalytics() });
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/community-analytics/settings' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.saveCommunityAnalyticsSettings(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/kofi-donations' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { integration: await this.wizard.kofiDonations() });
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/kofi-donations/settings' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.saveKofiDonationsSettings(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/quote-vault/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerQuoteVault === undefined) return this.reply(response, 503, { error: 'Quote Vault administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerQuoteVault(JSON.parse(body.text) as QuoteVaultAdminRequestV1));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/viewer-spotlight/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerViewerSpotlight === undefined) return this.reply(response, 503, { error: 'Viewer Spotlight administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerViewerSpotlight(JSON.parse(body.text) as ViewerSpotlightAdminRequestV1));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/village-draw/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerVillageDraw === undefined) return this.reply(response, 503, { error: 'Giveaway Draw administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerVillageDraw(JSON.parse(body.text) as VillageDrawAdminRequestV1));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/village-jukebox/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerVillageJukebox === undefined) return this.reply(response, 503, { error: 'Jukebox controls are unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerVillageJukebox(JSON.parse(body.text) as VillageJukeboxAdminRequestV1));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/chat-guard/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerChatGuard === undefined) return this.reply(response, 503, { error: 'Chat Guard administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerChatGuard(JSON.parse(body.text) as ChatGuardAdminRequestV1));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/follower-pulse/admin' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (this.target.administerFollowerPulse === undefined) return this.reply(response, 503, { error: 'Follower Pulse administration is unavailable.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.target.administerFollowerPulse(JSON.parse(body.text) as FollowerPulseAdminRequestV1));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/configuration/export' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.exportConfiguration());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/configuration/backups' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.configurationBackups());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/configuration/backups/restore' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 2_048);
        return this.reply(response, 200, await this.wizard.restoreConfigurationBackup(JSON.parse(body.text) as unknown));
      }
      if (request.url?.startsWith('/wizard/api/data') === true && this.wizard !== undefined) {
        const dataRoutes: Readonly<Record<string, readonly [string, boolean, number]>> = {
          '/wizard/api/data': ['GET', false, 0],
          '/wizard/api/data/export': ['POST', false, 4_096],
          '/wizard/api/data/preview': ['POST', true, this.config.maxPayloadBytes * 24],
          '/wizard/api/data/restore': ['POST', true, this.config.maxPayloadBytes * 24],
          '/wizard/api/data/restore/cancel': ['POST', true, 1_024],
          '/wizard/api/data/backups/now': ['POST', true, 1_024],
          '/wizard/api/data/backups/read': ['POST', false, 1_024],
        };
        const route = dataRoutes[request.url];
        if (route !== undefined && request.method === route[0]) {
          release = this.guard.acquire(request, route[1]);
          const input = route[2] === 0 ? {} : JSON.parse((await readBody(request, route[2])).text || '{}') as unknown;
          return this.reply(response, 200, await this.wizard.dataBackups(request.url, input));
        }
      }
      if (request.method === 'POST' && request.url === '/wizard/api/emote-wall/test' && this.overlayHub !== undefined) {
        release = this.guard.acquire(request, true);
        const input = JSON.parse((await readBody(request, 512)).text) as Record<string, unknown>;
        const effect = input['effect'];
        if (effect !== 'explosion' && effect !== 'rain' && effect !== 'fireworks') return this.reply(response, 400, { error: 'Pick explosion, rain or fireworks.' });
        this.overlayHub.publishEmoteWallTrigger({ platform: 'twitch', category: 'follow', simulated: true, test: effect });
        return this.reply(response, 200, { sent: effect, clients: this.overlayHub.status().clients });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/viewer-counter/status' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.viewerCounterStatus());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/monthly-trackers') {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { reports: await readMonthlyTrackerReports(join(this.dataRoot, 'reports', 'monthly')) });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/addons' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { addOns: await this.wizard.listAddOns(), featureFamilies: MAIN_FEATURE_FAMILIES, featureMigrations: await this.wizard.listFeatureMigrations() });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/addons/acceptance' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { acceptance: await this.wizard.listAddOnAcceptance() });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/live-acceptance' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.liveAcceptanceStatus());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/release-readiness' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.releaseReadinessStatus(false));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/release-readiness/refresh' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.releaseReadinessStatus(true));
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/live-acceptance/reminders' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 512);
        return this.reply(response, 200, this.wizard.setLiveAcceptanceReminder(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/obs-source-inventory' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.obsInventoryStatus(this.overlayHub?.status()));
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/obs-source-inventory' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, this.wizard.saveObsInventory(JSON.parse(body.text) as unknown, this.overlayHub?.status()));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/scene-catalog' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.sceneCatalogStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/scene-catalog/refresh' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, 1024);
        return this.reply(response, 202, await this.wizard.refreshSceneCatalog(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/broadcast-connections' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.broadcastConnectionStatus());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/sprigcast-address' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.findSprigCastAddress());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/discover' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, 256);
        return this.reply(response, 200, await this.wizard.discoverBroadcastConnections(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/acceptance' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.acceptInstalledBroadcastVendors());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/acceptance/baseline' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.approveBroadcastAcceptanceBaseline(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/broadcast-connections/assistant' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.broadcastConnectionAssistant());
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/broadcast-connections/policy' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 512);
        return this.reply(response, 200, await this.wizard.saveBroadcastReliabilityPolicy(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/maintenance' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.setBroadcastConnectionMaintenance(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/clone' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 2048);
        return this.reply(response, 200, await this.wizard.cloneBroadcastConnection(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/obs/add-overlays' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 64 * 1024);
        return this.reply(response, 200, await this.wizard.addOverlaySourcesToObs(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streaming-app' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.streamingApp());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streaming-app' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.setStreamingApp(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/streaming-app/browser-sources' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.streamingAppBrowserSources());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streaming-app/effects/check' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 32 * 1024);
        return this.reply(response, 200, await this.wizard.checkStreamingAppEffects(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && (request.url === '/wizard/api/streaming-app/clip-video/check' || request.url === '/wizard/api/streaming-app/clip-video/setup')) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        if (this.clipVideo === undefined) return this.reply(response, 503, { error: 'Clips in a SprigCast video source are unavailable in this installation.' });
        const parsed = JSON.parse(body.text) as unknown; const moduleId = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>)['moduleId'] : undefined;
        if (typeof moduleId !== 'string') return this.reply(response, 400, { error: 'Send moduleId.' });
        return this.reply(response, 200, request.url.endsWith('/setup') ? await this.clipVideo.setUp(moduleId) : await this.clipVideo.check(moduleId));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/streaming-app/effects/create' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 2048);
        return this.reply(response, 200, await this.wizard.createStreamingAppEffect(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/obs/pause-hidden-overlays' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.pauseHiddenOverlaySourcesInObs(overlayToolBody(body.text)));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/obs/resume-hidden-overlays' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.resumeHiddenOverlaySourcesInObs(overlayToolBody(body.text)));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/obs/remove-starter-scenes' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 4 * 1024);
        return this.reply(response, 200, await this.wizard.removeStarterScenesInObs(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/ports/suggest' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false); const body = await readBody(request, 256);
        return this.reply(response, 200, await this.wizard.suggestBroadcastConnectionPorts(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url?.startsWith('/wizard/api/broadcast-connections/reliability-report') === true && this.wizard !== undefined) {
        release = this.guard.acquire(request, false); const format = new URL(request.url, 'http://127.0.0.1').searchParams.get('format');
        if (format !== 'json' && format !== 'csv') return this.reply(response, 400, { error: 'format must be json or csv.' });
        return this.reply(response, 200, await this.wizard.broadcastReliabilityReport(format));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/broadcast-connections/reliability-history' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.broadcastReliabilityHistory());
      }
      if (request.method === 'GET' && request.url === '/wizard/api/broadcast-reliability/schedule' && this.wizard !== undefined) { release = this.guard.acquire(request, false); return this.reply(response, 200, this.wizard.scheduledReliabilityPreflightStatus()); }
      if (request.method === 'PUT' && request.url === '/wizard/api/broadcast-reliability/schedule' && this.wizard !== undefined) { release = this.guard.acquire(request, true); const body = await readBody(request, 1024); return this.reply(response, 200, await this.wizard.saveScheduledReliabilityPreflight(JSON.parse(body.text) as unknown)); }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-reliability/schedule/run' && this.wizard !== undefined) { release = this.guard.acquire(request, false); return this.reply(response, 200, await this.wizard.runScheduledReliabilityPreflightNow()); }
      if (request.method === 'GET' && request.url === '/wizard/api/tray-notifications' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.trayNotificationHistory());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/tray-notifications' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true); const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.recordTrayNotification(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'GET' && request.url === '/wizard/api/broadcast-connections/export' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, this.wizard.broadcastConnectionMetadataExport());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/import/validate' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, this.wizard.validateBroadcastConnectionMetadataImport(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/import' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.importBroadcastConnectionMetadata(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'PUT' && request.url === '/wizard/api/broadcast-connections' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 4096);
        return this.reply(response, 200, await this.wizard.saveBroadcastConnection(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'DELETE' && request.url === '/wizard/api/broadcast-connections' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.removeBroadcastConnection(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/broadcast-connections/test' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.testBroadcastConnection(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/updates/check' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.checkForUpdates());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/updates/stage' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.stageReleaseUpdate(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/updates/apply' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        if (activeLivePlatforms(this.target.diagnostics()).length > 0) return this.reply(response, 409, { error: 'Finish the live stream before installing a StreamBridge update. Feature package updates may be prepared while live, but the Bridge itself will not restart on air.' });
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 202, await this.wizard.applyReleaseUpdate(JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/addons/updates/check' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, await this.wizard.checkForAddOnUpdates());
      }
      if (request.method === 'POST' && request.url === '/wizard/api/addons/updates/install' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.installAddOnUpdate(JSON.parse(body.text) as unknown));
      }
      const featureFamilyEnabledMatch = request.method === 'POST' ? /^\/wizard\/api\/extensions\/([^/]+)\/enabled$/u.exec(request.url ?? '') : null;
      if (featureFamilyEnabledMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.setFeatureFamilyEnabled(decodeURIComponent(featureFamilyEnabledMatch[1]), JSON.parse(body.text) as unknown));
      }
      const addOnEnabledMatch = request.method === 'POST' ? /^\/wizard\/api\/addons\/([^/]+)\/enabled$/u.exec(request.url ?? '') : null;
      if (addOnEnabledMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.setAddOnEnabled(decodeURIComponent(addOnEnabledMatch[1]), JSON.parse(body.text) as unknown));
      }
      const featureMigrationMatch = request.method === 'POST' ? /^\/wizard\/api\/addons\/([^/]+)\/feature-migration$/u.exec(request.url ?? '') : null;
      if (featureMigrationMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.applyFeatureMigration(decodeURIComponent(featureMigrationMatch[1]), JSON.parse(body.text) as unknown));
      }
      const addOnActionGrantsMatch = request.method === 'PUT' ? /^\/wizard\/api\/addons\/([^/]+)\/action-grants$/u.exec(request.url ?? '') : null;
      if (addOnActionGrantsMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.setAddOnApprovedActions(decodeURIComponent(addOnActionGrantsMatch[1]), JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/addons/action-grants/reconcile' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1024);
        return this.reply(response, 200, await this.wizard.reconcileAddOnActionGrants(JSON.parse(body.text) as unknown));
      }
      const addOnOverlayPreviewMatch = request.method === 'POST' ? /^\/wizard\/api\/addons\/([^/]+)\/overlay-preview$/u.exec(request.url ?? '') : null;
      if (addOnOverlayPreviewMatch?.[1] !== undefined && this.wizard !== undefined && this.overlayHub !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        const previewRequest = body.text.trim() ? JSON.parse(body.text) as unknown : {};
        const moduleId = decodeURIComponent(addOnOverlayPreviewMatch[1]);
        const addOn = (await this.wizard.listAddOns()).find((candidate) => candidate.moduleId === moduleId);
        if (!this.overlayHub.clientConfig().enabled || addOn === undefined || addOn.health !== 'installed' || !addOn.enabled || !addOn.permissions.includes('overlay.publish')) return this.reply(response, 404, { error: 'Enabled add-on overlay not found' });
        if (previewRequest !== null && typeof previewRequest === 'object' && !Array.isArray(previewRequest) && (previewRequest as Record<string, unknown>)['action'] === 'hide') {
          const topic = `${moduleId}.preview.hide`;
          await this.overlayHub.publishAddOn(moduleId, topic, { force: true });
          return this.reply(response, 202, { accepted: true, simulated: true, moduleId, topic });
        }
        const requestedPreviewMode = previewRequest !== null && typeof previewRequest === 'object' && !Array.isArray(previewRequest)
          ? (previewRequest as Record<string, unknown>)['mode'] : undefined;
        const previewMode = typeof requestedPreviewMode === 'string' ? requestedPreviewMode : '';
        const topic = addOnOverlayPreviewTopic(moduleId, previewMode);
        await this.overlayHub.publishAddOn(moduleId, topic, { ...buildAddOnOverlayPreview(addOn, previewMode, await this.wizard.communityName()), templatePreview: true });
        return this.reply(response, 202, { accepted: true, simulated: true, moduleId, topic });
      }
      const addOnOverlayDraftPreviewMatch = request.method === 'POST' ? /^\/wizard\/api\/addons\/([^/]+)\/overlay-preview-draft$/u.exec(request.url ?? '') : null;
      if (addOnOverlayDraftPreviewMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        const requestBody = JSON.parse(body.text) as unknown;
        if (requestBody === null || typeof requestBody !== 'object' || Array.isArray(requestBody)) throw new AddOnWizardError(400, 'Overlay draft preview request must be an object.');
        const record = requestBody as Record<string, unknown>;
        const moduleId = decodeURIComponent(addOnOverlayDraftPreviewMatch[1]);
        const addOn = await this.wizard.previewAddOnSettings(moduleId, record['settings']);
        if (addOn.health !== 'installed' || !addOn.enabled || !addOn.permissions.includes('overlay.publish')) return this.reply(response, 404, { error: 'Enabled add-on overlay not found' });
        const previewMode = typeof record['mode'] === 'string' ? record['mode'] : '';
        const topic = addOnOverlayPreviewTopic(moduleId, previewMode);
        const event = {
          contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId, topic,
          emittedAt: new Date().toISOString(), payload: { ...buildAddOnOverlayPreview(addOn, previewMode, await this.wizard.communityName()), templatePreview: true },
        };
        return this.reply(response, 200, { accepted: true, simulated: true, persisted: false, moduleId, event });
      }
      const addOnRemoveMatch = request.method === 'POST' ? /^\/wizard\/api\/addons\/([^/]+)\/remove$/u.exec(request.url ?? '') : null;
      if (addOnRemoveMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.removeAddOn(decodeURIComponent(addOnRemoveMatch[1]), JSON.parse(body.text) as unknown));
      }
      const addOnSettingsMatch = request.method === 'PUT' ? /^\/wizard\/api\/addons\/([^/]+)\/settings$/u.exec(request.url ?? '') : null;
      if (addOnSettingsMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.saveAddOnSettings(decodeURIComponent(addOnSettingsMatch[1]), JSON.parse(body.text) as unknown));
      }
      const addOnAcceptanceMatch = request.method === 'PUT' ? /^\/wizard\/api\/addons\/([^/]+)\/acceptance$/u.exec(request.url ?? '') : null;
      if (addOnAcceptanceMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, await this.wizard.saveAddOnAcceptance(decodeURIComponent(addOnAcceptanceMatch[1]), JSON.parse(body.text) as unknown));
      }
      const liveAcceptanceMatch = request.method === 'PUT' ? /^\/wizard\/api\/live-acceptance\/([a-z][a-z0-9-]{2,80})$/u.exec(request.url ?? '') : null;
      if (liveAcceptanceMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        return this.reply(response, 200, this.wizard.confirmLiveAcceptance(liveAcceptanceMatch[1], JSON.parse(body.text) as unknown));
      }
      if (request.method === 'POST' && request.url === '/wizard/api/overlay-assets' && this.wizard !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, Math.max(this.config.maxPayloadBytes, MAX_ALERT_VARIANT_VIDEO_PAYLOAD_BYTES));
        const input = JSON.parse(body.text) as Record<string, unknown>;
        const kind = input['kind']; const contentType = input['contentType']; const encoded = input['contentBase64'];
        const allowed = kind === 'sound'
          ? new Map([['audio/mpeg', 'mp3'], ['audio/wav', 'wav'], ['audio/x-wav', 'wav'], ['audio/ogg', 'ogg']])
          : kind === 'background' ? new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'], ['image/gif', 'gif']])
          : kind === 'video' || kind === 'alert-video' ? new Map([['video/mp4', 'mp4'], ['video/webm', 'webm']]) : undefined;
        if (allowed === undefined || typeof contentType !== 'string' || typeof encoded !== 'string' || !allowed.has(contentType)) return this.reply(response, 400, { error: 'Unsupported overlay asset type.' });
        const extension = allowed.get(contentType) ?? '';
        // A variant alert's video is the whole alert (a full clip with its own song), so it may be larger than a card background.
        const maxBytes = kind === 'alert-video' ? MAX_ALERT_VARIANT_VIDEO_ASSET_BYTES : kind === 'video' ? MAX_OVERLAY_VIDEO_ASSET_BYTES : MAX_OVERLAY_ASSET_BYTES;
        const { filename, bytes } = await storeOverlayAsset(encoded, contentType, extension, this.overlayAssetDirectory, maxBytes);
        const durationMs = readMediaDurationMs(bytes, extension);
        return this.reply(response, 201, { url: `/overlay/assets/${filename}`, bytes: bytes.length, contentType, ...(durationMs === undefined ? {} : { durationMs }) });
      }
      const overlayAssetMatch = request.method === 'GET' ? /^\/overlay\/assets\/([a-f0-9]{64}\.(?:mp3|wav|ogg|png|jpg|webp|gif|mp4|webm))$/u.exec(request.url ?? '') : null;
      if (overlayAssetMatch?.[1] !== undefined) {
        const extension = overlayAssetMatch[1].split('.').pop() ?? '';
        const contentTypes: Readonly<Record<string, string>> = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };
        const body = await readFile(join(this.overlayAssetDirectory, overlayAssetMatch[1]));
        response.statusCode = 200; response.setHeader('content-type', contentTypes[extension] ?? 'application/octet-stream'); response.setHeader('cache-control', 'public, max-age=31536000, immutable'); response.end(body); return;
      }
      const localAudioMatch = request.method === 'GET' ? LOCAL_AUDIO_ROUTE.exec(request.url ?? '') : null;
      if (localAudioMatch?.[1] !== undefined && localAudioMatch[2] !== undefined && this.localAudio !== undefined) {
        // A sound from a folder on this PC (Random Sound). Only files a folder listing gave out, by their random token.
        this.guard.assertLoopback(request);
        const file = this.localAudio.resolve(localAudioMatch[1], localAudioMatch[2]);
        if (file === undefined) return this.reply(response, 404, { error: 'That sound is no longer listed. Play it again from its extension.' });
        let body: Buffer;
        try { body = await readFile(file.path); } catch { return this.reply(response, 404, { error: 'That sound file is gone from its folder.' }); }
        response.statusCode = 200; response.setHeader('content-type', file.contentType); response.setHeader('cache-control', 'private, max-age=300'); response.end(body); return;
      }
      const snapPhotoMatch = request.method === 'GET' ? /^\/overlay\/snap\/photo\/([a-f0-9]{32})\.png$/u.exec(request.url ?? '') : null;
      if (snapPhotoMatch?.[1] !== undefined && this.snapStudio !== undefined) {
        this.guard.assertLoopback(request);
        const photo = await this.snapStudio.photo(snapPhotoMatch[1]);
        if (photo === undefined) return this.reply(response, 404, { error: 'That snap photo is gone.' });
        response.statusCode = 200; response.setHeader('content-type', 'image/png'); response.setHeader('cache-control', 'private, max-age=3600'); response.end(photo); return;
      }
      if (request.method === 'POST' && request.url === '/overlay/snap/finish' && this.snapStudio !== undefined) {
        // The Snap overlay sends back the finished picture it drew; the one-time token came with the photo.
        this.guard.assertLoopback(request);
        try {
          const body = await readBody(request, Math.ceil(MAXIMUM_SNAP_BYTES / 3) * 4 + 1_024);
          return this.reply(response, 200, await this.snapStudio.finish(JSON.parse(body.text) as unknown));
        } catch (error) {
          if (error instanceof SnapStudioError) return this.reply(response, error.statusCode, { error: error.message });
          throw error;
        }
      }
      const cachedClipMatch = request.method === 'GET' ? /^\/overlay\/cache\/([a-f0-9]{64}\.mp4)$/u.exec(request.url ?? '') : null;
      if (cachedClipMatch?.[1] !== undefined) {
        // Video players ask for many small byte ranges; each one is streamed from disk instead of reading the whole clip.
        const cached = await cachedClipFile(this.clipMediaCacheDirectory, cachedClipMatch[1]);
        if (cached === undefined) return this.reply(response, 404, { error: 'Cached clip not found or expired.' });
        const range = /^bytes=(\d*)-(\d*)$/u.exec(request.headers.range ?? ''); let start = 0; let end = cached.size - 1;
        if (range !== null) { start = range[1] ? Number(range[1]) : 0; end = range[2] ? Math.min(Number(range[2]), cached.size - 1) : end; if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= cached.size) { response.statusCode = 416; response.setHeader('content-range', `bytes */${String(cached.size)}`); response.end(); return; } response.statusCode = 206; response.setHeader('content-range', `bytes ${String(start)}-${String(end)}/${String(cached.size)}`); }
        else response.statusCode = 200;
        response.setHeader('content-type', 'video/mp4'); response.setHeader('accept-ranges', 'bytes'); response.setHeader('content-length', String(end - start + 1)); response.setHeader('cache-control', 'private, max-age=60');
        await pipeline(createReadStream(cached.path, { start, end }), response).catch(() => undefined); return;
      }
      if (request.method === 'GET' && requestPath !== undefined && WIZARD_ASSETS[requestPath] !== undefined && this.wizard !== undefined) return await this.wizardAsset(response, requestPath);
      if (request.method === 'POST' && requestPath === '/overlay/clip-window/ready') {
        // The raid clip window (an Edge window StreamBridge opened) says it has loaded. Only a window it opened knows the token.
        this.guard.assertLoopback(request);
        const query = new URL(request.url ?? '', 'http://localhost').searchParams; const metrics = parseMetrics(query);
        if (metrics === undefined || this.clipWindow?.accept(query.get('token') ?? '', metrics) !== true) return this.reply(response, 404, { error: 'Not found' });
        response.writeHead(204).end(); return;
      }
      if (request.method === 'GET' && requestPath !== undefined && OVERLAY_ASSETS[requestPath] !== undefined) return await this.overlayAsset(response, requestPath);
      if (request.method === 'POST' && request.url === '/shutdown' && this.requestShutdown !== undefined) {
        release = this.guard.acquire(request, false);
        if (activeLivePlatforms(this.target.diagnostics()).length > 0) return this.reply(response, 409, { error: 'StreamBridge will not shut down while a platform is live. Finish the stream before stopping or replacing the Bridge.' });
        this.reply(response, 202, { accepted: true });
        setImmediate(this.requestShutdown);
        return;
      }
      if (request.method === 'POST' && request.url === '/simulate') {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        const input = JSON.parse(body.text) as unknown;
        const result = await this.target.simulate(input, body.bytes);
        return this.reply(response, 202, result);
      }
      const timedMatch = request.method === 'POST' ? /^\/timed-actions\/(start|stop|pause|resume)$/u.exec(request.url ?? '') : null;
      if (timedMatch !== null) {
        release = this.guard.acquire(request, false);
        const operation = timedMatch[1] as 'start' | 'stop' | 'pause' | 'resume';
        return this.reply(response, 200, { accepted: true, operation, status: await this.target.controlTimedActions(operation) });
      }
      const timedTestMatch = request.method === 'POST' ? /^\/wizard\/api\/timed-actions\/([^/]+)\/test$/u.exec(request.url ?? '') : null;
      if (timedTestMatch?.[1] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        if (this.target.testTimedAction === undefined) return this.reply(response, 503, { error: 'Timed-action testing is unavailable.' });
        return this.reply(response, 202, await this.target.testTimedAction(decodeURIComponent(timedTestMatch[1])));
      }
      const alertPreviewMatch = request.method === 'POST' ? /^\/wizard\/api\/alerts\/([^/]+)\/([^/]+)\/preview$/u.exec(request.url ?? '') : null;
      if (alertPreviewMatch?.[1] !== undefined && alertPreviewMatch[2] !== undefined && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        const platform = decodeURIComponent(alertPreviewMatch[1]);
        const alertType = decodeURIComponent(alertPreviewMatch[2]);
        if (!isValidPlatformAlertType(platform, alertType)) return this.reply(response, 400, { error: 'Unknown platform or alert type for that platform' });
        const result = await this.target.simulate(buildAlertPreview(platform, alertType));
        return this.reply(response, 202, {
          contractVersion: '2.0.0-preview.1', accepted: result.accepted, simulated: true, platform, alertType,
          visible: this.overlayHub?.clientConfig().showSimulated === true, delivery: result.delivery, outputs: result.outputs,
        });
      }
      if (request.method === 'GET' && request.url === '/wizard/api/auto-restarts' && this.wizard !== undefined) {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, { restarts: await recentAutoRestarts(join(this.dataRoot, 'logs', 'auto-restarts.jsonl')) });
      }
      const overlayTests = request.url === '/wizard/api/test-sequence' || request.url === '/wizard/api/test-sequence/catalog' ? this.overlayTests() : undefined;
      if (overlayTests !== undefined && request.method === 'GET') {
        release = this.guard.acquire(request, false);
        return this.reply(response, 200, request.url === '/wizard/api/test-sequence/catalog' ? await overlayTests.catalog() : overlayTests.status());
      }
      if (overlayTests !== undefined && request.method === 'POST' && request.url === '/wizard/api/test-sequence') {
        // Overlay test sequence: test events on the overlay pages only, a fixed gap apart, with a timestamp per step.
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 8_192);
        const run = await overlayTests.start(body.text.trim() ? JSON.parse(body.text) as unknown : {});
        return this.reply(response, 202, { accepted: true, simulated: true, run });
      }
      if ((request.url === '/wizard/api/dress-rehearsal') && (request.method === 'GET' || request.method === 'POST')) {
        // Dress rehearsal: one off-air run that tries scenes, overlays, Critter Catch, clips and screen effects, and lists what worked.
        const rehearsal = this.dressRehearsal();
        if (rehearsal === undefined) return this.reply(response, 503, { error: 'The dress rehearsal is unavailable in this installation.' });
        if (request.method === 'GET') { release = this.guard.acquire(request, false); return this.reply(response, 200, await rehearsal.status()); }
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 1_024);
        try { return this.reply(response, 202, { accepted: true, run: await rehearsal.start(body.text.trim() ? JSON.parse(body.text) as unknown : {}) }); }
        catch (error) { if (error instanceof DressRehearsalError) return this.reply(response, error.statusCode, { error: error.message }); throw error; }
      }
      if (request.method === 'POST' && request.url === '/wizard/api/rehearsal' && this.wizard !== undefined && this.overlayHub !== undefined) {
        // Stream rehearsal: a test follow, sub, raid, cheer and tip on the alerts overlay, a burst on the Emote Wall, then a
        // safe template preview on every enabled overlay extension, a few seconds apart. Nothing is sent to chat or a platform.
        release = this.guard.acquire(request, true);
        if (activeLivePlatforms(this.target.diagnostics()).length > 0) return this.reply(response, 409, { error: 'Rehearse before or after your stream, not while you are live.' });
        const hub = this.overlayHub; const wizard = this.wizard;
        const alerts = REHEARSAL_ALERTS.filter(([platform, alertType]) => isValidPlatformAlertType(platform, alertType));
        const addOns = (await wizard.listAddOns()).filter((addOn) => addOn.health === 'installed' && addOn.enabled && addOn.permissions.includes('overlay.publish'));
        const community = await wizard.communityName();
        const steps: Array<() => Promise<void> | void> = [
          ...alerts.map(([platform, alertType]) => () => { hub.publishPreview(buildAlertPreview(platform, alertType), hub.clientConfig(), true); }),
          () => { hub.publishEmoteWallTrigger({ platform: 'twitch', category: 'follow', simulated: true, test: 'fireworks' }); },
          ...addOns.map((addOn) => async () => { await hub.publishAddOn(addOn.moduleId, addOnOverlayPreviewTopic(addOn.moduleId), { ...buildAddOnOverlayPreview(addOn, '', community), templatePreview: true }); }),
        ];
        steps.forEach((step, index) => { setTimeout(() => { void Promise.resolve().then(step).catch((error: unknown) => this.logger.warn('Stream rehearsal step failed', { error })); }, index * REHEARSAL_STEP_MS).unref(); });
        return this.reply(response, 202, { accepted: true, simulated: true, alerts: alerts.length, overlays: addOns.length, durationMs: steps.length * REHEARSAL_STEP_MS });
      }
      if (request.method === 'POST' && request.url === '/wizard/api/alerts/preview' && this.wizard !== undefined && this.overlayHub !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, this.config.maxPayloadBytes);
        const input = JSON.parse(body.text) as Record<string, unknown>;
        if (input['action'] === 'hide') { this.overlayHub.clearAlertPreview(); return this.reply(response, 200, { cleared: true }); }
        const platform = typeof input['platform'] === 'string' ? input['platform'] : '';
        const alertType = typeof input['alertType'] === 'string' ? input['alertType'] : '';
        if (!isValidPlatformAlertType(platform, alertType)) return this.reply(response, 400, { error: 'Unknown platform or alert type for that platform' });
        const alerts = alertPresentationSchema.parse(input['alerts']);
        const base = this.overlayHub.clientConfig();
        const previewAmount = typeof input['amount'] === 'number' && Number.isFinite(input['amount']) && input['amount'] >= 0 && input['amount'] <= 1_000_000_000_000 ? input['amount'] : undefined;
        const count = this.overlayHub.publishPreview(buildAlertPreview(platform, alertType, previewAmount), { ...base, alerts, alertDurationMs: typeof input['alertDurationMs'] === 'number' ? Math.max(1_000, Math.min(60_000, Math.trunc(input['alertDurationMs']))) : base.alertDurationMs }, input['templatePreview'] === true);
        return this.reply(response, 202, { accepted: count > 0, simulated: true, platform, alertType, overlayEvents: count });
      }
      if (request.method === 'POST' && request.url === '/wizard/api/chat/preview' && this.wizard !== undefined && this.overlayHub !== undefined) {
        release = this.guard.acquire(request, true);
        const body = await readBody(request, 8_192);
        const input = JSON.parse(body.text) as Record<string, unknown>;
        this.overlayHub.clearChatPreviews();
        if (input['action'] === 'hide') return this.reply(response, 200, { cleared: true });
        const base = this.overlayHub.clientConfig();
        let count = 0;
        for (const platform of ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'] as const) {
          count += this.overlayHub.publishPreview(buildNormalizedEvent({ eventType: 'chat.message', platform, adapter: 'wizard-preview', sourceEventName: 'OBS chat editing sample', sourceEventId: `wizard-${randomUUID()}`, channel: { name: 'Preview Channel' }, user: { name: 'preview_viewer', displayName: 'Preview Villager', actorType: 'human', roles: ['viewer'] }, payload: { message: 'Welcome to the village! This is a local overlay sample.' }, simulated: true }), base, true);
        }
        return this.reply(response, 202, { accepted: count > 0, simulated: true, overlayEvents: count });
      }
      return this.reply(response, 404, { error: 'Not found' });
    } catch (error) {
      if (request.url === '/wizard/api/follower-pulse/admin' && error instanceof Error && [
        'Enable Follower Pulse before checking followers.',
        'Follower Pulse is unavailable. Enable it and restart StreamBridge.',
      ].includes(error.message)) return this.reply(response, 409, { error: error.message });
      if (error instanceof FacebookConnectionError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof ScreenshotCourierError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof DiscordWebhookError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof LicenceError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof KeyLightError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof StreamInfoError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof ControlPanelError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof OverlayTestSequenceError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof ConsolePresenceError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof RequestGuardError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof WizardTransactionError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof DataBackupError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof WizardConfigurationError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof AddOnWizardError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof LiveAcceptanceError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof ObsSourceInventoryError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof SceneCatalogError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof BroadcastConnectionVaultError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof DirectSceneConnectionError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof ClipVideoError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof TriggerAssuranceError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof OperationalReliabilityError) return this.reply(response, error.statusCode, { error: error.message });
      if (error instanceof PreStreamReportError) return this.reply(response, 400, { error: error.message });
      if (error instanceof PayloadTooLargeError) return this.reply(response, 413, { error: error.message });
      if (error instanceof InvalidEventError) return this.reply(response, 400, { error: error.message, details: error.details });
      if (error instanceof UnknownTimedActionError) return this.reply(response, 409, { error: error.message });
      if (error instanceof OutputCapacityError) return this.reply(response, 429, { error: error.message });
      if (error instanceof OutputUnavailableError) return this.reply(response, 503, { error: error.message });
      if (error instanceof UnsupportedContentEncodingError) return this.reply(response, 415, { error: error.message });
      if (error instanceof OverlayAssetError) return this.reply(response, 400, { error: error.message });
      if (error instanceof SyntaxError || isValidationError(error)) return this.reply(response, 400, {
        error: request.url === '/wizard/api/live-captions/preview'
          ? 'Request body is not a valid live-caption preview'
          : request.url === '/wizard/api/viewer-foundation/admin'
          ? 'Request body is not a valid Viewer Foundation administration request'
          : request.url === '/wizard/api/community-analytics/admin'
            ? 'Request body is not a valid Community Analytics administration request'
          : request.url === '/wizard/api/quote-vault/admin'
            ? 'Request body is not a valid Quote Vault administration request'
            : request.url === '/wizard/api/viewer-spotlight/admin'
              ? 'Request body is not a valid Viewer Spotlight administration request'
            : request.url === '/wizard/api/chat-guard/admin'
              ? 'Request body is not a valid Chat Guard administration request'
            : request.url === '/wizard/api/village-jukebox/admin'
              ? 'That Jukebox control was not understood'
          : 'Request body is not a valid normalized event',
      });
      this.logger.error('HTTP request failed', { method: request.method, url: request.url, error });
      return this.reply(response, 500, { error: 'Internal bridge error' });
    } finally { release?.(); }
  }

  private setSecurityHeaders(response: ServerResponse): void {
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('cross-origin-resource-policy', 'same-origin');
  }

  private assertWizardUnlockRequest(request: IncomingMessage): void {
    this.guard.assertLoopback(request);
    const origin = request.headers.origin;
    if (origin !== undefined && !isSameOriginUrl(origin, request.headers.host)) throw new RequestGuardError(403, 'Wizard unlock requests must use the local StreamBridge origin');
    if (request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') throw new RequestGuardError(415, 'Content-Type must be application/json');
  }

  private assertDockSession(request: IncomingMessage, requireJson = false): void {
    this.guard.assertLoopback(request);
    const origin = request.headers.origin;
    if (origin !== undefined && !isSameOriginUrl(origin, request.headers.host)) throw new RequestGuardError(403, 'Dock requests must use the local StreamBridge origin');
    if (requireJson && request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') throw new RequestGuardError(415, 'Content-Type must be application/json');
    const cookie = request.headers.cookie?.split(';').map((value) => value.trim()).find((value) => value.startsWith('thsv_dock='))?.slice('thsv_dock='.length) ?? '';
    const provided = Buffer.from(cookie, 'utf8');
    const expected = Buffer.from(this.dockSessionToken, 'utf8');
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) throw new RequestGuardError(401, 'Open the local chat dock before sending messages');
  }

  private acquireDockRequest(): () => void {
    const now = Date.now();
    if (now - this.dockWindowStartedAt >= 60_000) { this.dockWindowStartedAt = now; this.dockRequestsInWindow = 0; }
    if (this.dockRequestsInWindow >= 30) throw new RequestGuardError(429, 'Chat dock rate limit exceeded');
    if (this.dockRequestActive) throw new RequestGuardError(429, 'Wait for the current chat message to finish queuing');
    this.dockRequestsInWindow += 1;
    this.dockRequestActive = true;
    let released = false;
    return () => { if (!released) { released = true; this.dockRequestActive = false; } };
  }

  private reply(response: ServerResponse, status: number, body: unknown): void {
    response.statusCode = status;
    response.end(`${JSON.stringify(body)}\n`);
  }

  private commandDirectoryPage(response: ServerResponse): void {
    if (this.commandDirectory === undefined) return this.reply(response, 404, { error: 'Command directory is unavailable' });
    const catalogue = this.commandDirectory.catalogue();
    response.statusCode = 200;
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.setHeader('cache-control', 'no-cache');
    response.setHeader('etag', `"${catalogue.catalogHash}"`);
    response.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    response.end(this.commandDirectory.html(catalogue));
  }

  private async overlayAsset(response: ServerResponse, url: string): Promise<void> {
    const asset = OVERLAY_ASSETS[url];
    if (asset === undefined) return this.reply(response, 404, { error: 'Not found' });
    const body = await readFile(resolve(process.cwd(), 'overlays', 'browser', asset.file));
    response.statusCode = 200;
    response.setHeader('content-type', asset.contentType);
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; img-src 'self' https: data:; media-src 'self' blob:; frame-src https://clips.twitch.tv https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'");
    response.end(body);
  }

  /** Critter Catch's stage films and their index (overlays/browser/critter-stage), named by a fixed pattern only. */
  private async critterStageFile(response: ServerResponse, url: string): Promise<void> {
    const name = url.slice('/overlay/addons/critter-stage/'.length);
    const body = await readFile(resolve(process.cwd(), 'overlays', 'browser', 'critter-stage', name)).catch(() => undefined);
    if (body === undefined) return this.reply(response, 404, { error: 'Not found' });
    response.statusCode = 200;
    response.setHeader('content-type', name.endsWith('.json') ? 'application/json; charset=utf-8' : 'video/webm');
    // The films only change with a StreamBridge update, which changes the page's ?v= too.
    response.setHeader('cache-control', 'public, max-age=86400');
    response.setHeader('x-content-type-options', 'nosniff');
    response.end(body);
  }

  /** The overlay test sequence, created on first use (it needs the overlay hub and the Wizard). */
  private dressRehearsalRunner: DressRehearsal | undefined;
  private dressRehearsal(): DressRehearsal | undefined {
    if (this.overlayHub === undefined || this.wizard === undefined) return undefined;
    const wizard = this.wizard; const hub = this.overlayHub; const controlPanel = this.controlPanel;
    const broadcast = wizard.rehearsalBroadcast();
    const lastFile = join(this.dataRoot, 'state', 'dress-rehearsal-last.json');
    this.dressRehearsalRunner ??= new DressRehearsal({
      isLive: () => { try { return activeLivePlatforms(this.target.diagnostics()).length > 0; } catch { return true; } },
      streamingApp: broadcast.streamingApp, streamingAppBusy: broadcast.busy, sceneRoles: broadcast.sceneRoles,
      sceneNames: broadcast.sceneNames, currentScene: broadcast.currentScene, switchScene: broadcast.switchScene, streamDoctor: broadcast.streamDoctor,
      preStreamCheck: async () => await wizard.streamingToolsPreflight(),
      addOns: async () => (await wizard.listAddOns()).filter((addOn) => addOn.health === 'installed' && addOn.enabled),
      checkEffects: async (effects) => await wizard.checkStreamingAppEffects({ effects }) as Awaited<ReturnType<DressRehearsalDependencies['checkEffects']>>,
      communityName: async () => await wizard.communityName(),
      buildAddOnPreview: (addOn, mode, community) => buildAddOnOverlayPreview(addOn, mode, community),
      addOnPreviewTopic: (moduleId, mode) => addOnOverlayPreviewTopic(moduleId, mode),
      publishAddOn: async (moduleId, topic, payload) => { await hub.publishAddOn(moduleId, topic, payload); },
      publishAlertsAndEffects: async () => {
        // Only the creator's own platforms (the usual mix when none is switched on yet), at most eight alerts.
        const enabled = await broadcast.enabledPlatforms().catch(() => undefined);
        const own = DRESS_REHEARSAL_ALERTS.filter(([platform]) => enabled !== undefined && enabled.includes(platform));
        const alerts = (own.length > 0 ? own : REHEARSAL_ALERTS).filter(([platform, alertType]) => isValidPlatformAlertType(platform, alertType)).slice(0, 8);
        alerts.forEach(([platform, alertType], index) => { setTimeout(() => { hub.publishPreview(buildAlertPreview(platform, alertType), hub.clientConfig(), true, { immediate: true }); }, index * 1_500).unref(); });
        setTimeout(() => { hub.publishEmoteWallTrigger({ platform: 'twitch', category: 'follow', simulated: true, test: 'fireworks' }); }, alerts.length * 1_500).unref();
        setTimeout(() => { hub.clearAlertPreview(); }, alerts.length * 1_500 + 6_000).unref();
        return alerts.length;
      },
      overlaySeen: () => { const seen = hub.status()['addOnSeenAt']; return seen !== null && typeof seen === 'object' ? seen as Readonly<Record<string, number>> : {}; },
      onOverlayReport: (listener) => hub.onRehearsalReport(listener),
      onMediaLifecycle: (moduleId, listener) => hub.subscribeAddOnLifecycle(moduleId, listener),
      controlAction: async (moduleId, action) => {
        if (controlPanel === undefined) throw new Error('The Control Panel is unavailable in this installation.');
        return await controlPanel.action({ moduleId, action });
      },
      saveLast: async (run) => { await mkdir(join(this.dataRoot, 'state'), { recursive: true }); await writeFile(lastFile, `${JSON.stringify(run)}\n`, 'utf8'); },
      loadLast: async () => JSON.parse(await readFile(lastFile, 'utf8')) as DressRehearsalRun,
    });
    return this.dressRehearsalRunner;
  }

  private overlayTests(): OverlayTestSequence | undefined {
    if (this.overlayHub === undefined || this.wizard === undefined) return undefined;
    const wizard = this.wizard; const hub = this.overlayHub;
    this.overlayTestSequence ??= new OverlayTestSequence({
      hub,
      overlayAddOns: async () => (await wizard.listAddOns()).filter((addOn) => addOn.health === 'installed' && addOn.enabled && addOn.permissions.includes('overlay.publish')),
      communityName: () => wizard.communityName(),
      isLive: () => { try { return activeLivePlatforms(this.target.diagnostics()).length > 0; } catch { return true; } },
      buildAlert: (platform, alertType) => (isValidPlatformAlertType(platform, alertType) ? buildAlertPreview(platform, alertType) : undefined),
      alertTypes: () => ALERT_PLATFORM_VALUES.flatMap((platform) => (PLATFORM_ALERT_TYPES[platform] as readonly string[]).map((alertType) => [platform, alertType] as const)),
      buildChat: (platform) => buildChatPreview(platform),
      buildAddOnPreview: (addOn, mode, community) => buildAddOnOverlayPreview(addOn, mode, community),
      addOnPreviewTopic: (moduleId, mode) => addOnOverlayPreviewTopic(moduleId, mode),
      ...(this.liveCaptions === undefined ? {} : { captions: this.liveCaptions }),
    });
    return this.overlayTestSequence;
  }

  private async combinedOverlay(response: ServerResponse, moduleIds: readonly string[]): Promise<void> {
    const template = await readFile(resolve(process.cwd(), 'overlays', 'browser', 'combined.html'), 'utf8');
    response.statusCode = 200;
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'none'");
    response.end(template.replace('__MODULES__', moduleIds.join(',')));
  }

  private async addOnOverlayAsset(response: ServerResponse, file: string): Promise<void> {
    const body = await readFile(resolve(process.cwd(), 'overlays', 'browser', file));
    response.statusCode = 200;
    response.setHeader('content-type', file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8');
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; img-src 'self' https: data:; media-src 'self' https: blob:; frame-src https://clips.twitch.tv https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'");
    response.end(body);
  }

  private async wizardAsset(response: ServerResponse, url: string): Promise<void> {
    const asset = WIZARD_ASSETS[url];
    if (asset === undefined) return this.reply(response, 404, { error: 'Not found' });
    const body = await readFile(resolve(process.cwd(), 'wizard', 'browser', asset.file));
    response.statusCode = 200;
    response.setHeader('content-type', asset.contentType);
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' https://i.ytimg.com; media-src 'self' blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    response.end(body);
  }
}

interface AddOnPreviewSource {
  readonly moduleId: string;
  readonly name: string;
  readonly settings: Readonly<Record<string, unknown>>;
}

export function addOnOverlayPreviewTopic(moduleId: string, previewMode = ''): string {
  // The punishment grace countdown is its own page (tracker=off), so it has its own preview.
  if (moduleId === 'thsv.streamer-punishments' && previewMode === 'countdown') return `${moduleId}.timer.update`;
  if (['thsv.ad-break-companion', 'thsv.starting-soon-countdown', 'thsv.stream-session-guard', 'thsv.subathon-timer'].includes(moduleId)) return `${moduleId}.timer.update`;
  if (moduleId === 'thsv.stream-labels') return `${moduleId}.labels.update`;
  if (moduleId === 'thsv.end-credits') return `${moduleId}.credits.update`;
  if (moduleId === 'thsv.polls-predictions') return `${moduleId}.polls.update`;
  if (moduleId === 'thsv.prize-wheel') return `${moduleId}.wheel.spin`;
  if (moduleId === 'thsv.custom-counter') return `${moduleId}.counter.update`;
  if (moduleId === 'thsv.village-hydration-station') return `${moduleId}.hydration.update`;
  if (moduleId === 'thsv.random-clip-player' || moduleId === 'thsv.village-jukebox') return `${moduleId}.media.play`;
  if (moduleId === 'thsv.viewer-lobby') return `${moduleId}.queue.update`;
  if (moduleId === 'thsv.village-polls') return `${moduleId}.poll.update`;
  if (moduleId === 'thsv.chatter-greeting') return `${moduleId}.greeting.show`;
  if (moduleId === 'thsv.scoreboard') return `${moduleId}.scoreboard.update`;
  if (moduleId === 'thsv.local-clock') return `${moduleId}.clock.update`;
  if (moduleId === 'thsv.reward-timers') return `${moduleId}.timers.update`;
  if (moduleId === 'thsv.chat-first') return `${moduleId}.firsts.update`;
  if (moduleId === 'thsv.stream-bingo') return `${moduleId}.bingo.update`;
  if (moduleId === 'thsv.snap') return `${moduleId}.snap.photo`;
  if (moduleId === 'thsv.critter-catch') return `${moduleId}.critters.update`;
  if (moduleId === 'thsv.goal-bars') return `${moduleId}.goals.update`;
  if (moduleId === 'thsv.streamer-punishments') return `${moduleId}.tracker.update`;
  return `${moduleId}.card.show`;
}

interface LegacyViewerMigrationPreview {
  readonly found: boolean;
  readonly source: string;
  readonly digest?: string;
  readonly records: readonly Readonly<{ viewerId: string; points: number; lastAwardAt: Readonly<Record<string, number>> }>[];
  readonly rejectedRecords: number;
  readonly totalPoints: number;
}

async function readLegacyViewerMigration(dataRoot: string): Promise<LegacyViewerMigrationPreview> {
  const path = resolve(dataRoot, 'state', 'viewer-progression.json');
  try {
    const information = await stat(path);
    if (!information.isFile() || information.size > 2_000_000) throw new Error('Legacy Viewer Progression state must be a regular file no larger than 2 MB.');
    const bytes = await readFile(path); const parsed = JSON.parse(bytes.toString('utf8')) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Legacy Viewer Progression state must be a JSON object.');
    const viewers = (parsed as Record<string, unknown>)['viewers'];
    if (viewers === null || typeof viewers !== 'object' || Array.isArray(viewers)) throw new Error('Legacy Viewer Progression state has no valid viewers object.');
    const records: Array<{ viewerId: string; points: number; lastAwardAt: Record<string, number> }> = []; let rejectedRecords = 0;
    for (const [viewerId, raw] of Object.entries(viewers).slice(0, 5_000)) {
      if (!/^[a-z][a-z0-9-]{0,63}$/u.test(viewerId) || raw === null || typeof raw !== 'object' || Array.isArray(raw)) { rejectedRecords += 1; continue; }
      const source = raw as Record<string, unknown>; const points = source['points'];
      if (!Number.isSafeInteger(points) || (points as number) < 0) { rejectedRecords += 1; continue; }
      const lastAwardAt: Record<string, number> = {}; const awards = source['lastAwardAt'];
      if (awards !== null && typeof awards === 'object' && !Array.isArray(awards)) for (const [eventType, at] of Object.entries(awards).slice(0, 50)) if (/^[a-z][a-z0-9.-]{0,63}$/u.test(eventType) && Number.isSafeInteger(at) && (at as number) >= 0) lastAwardAt[eventType] = at as number;
      records.push({ viewerId, points: points as number, lastAwardAt });
    }
    const boundedRecords = records.slice(0, 500);
    return { found: true, source: 'data/state/viewer-progression.json', digest: createHash('sha256').update(bytes).digest('hex'), records: boundedRecords, rejectedRecords: rejectedRecords + Math.max(0, Object.keys(viewers).length - 5_000) + Math.max(0, records.length - boundedRecords.length), totalPoints: boundedRecords.reduce((total, record) => Math.min(Number.MAX_SAFE_INTEGER, total + record.points), 0) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { found: false, source: 'data/state/viewer-progression.json', records: [], rejectedRecords: 0, totalPoints: 0 };
    throw error;
  }
}

// `community` is the creator's saved community name; previews have no live channel, so blank shows a placeholder.
export function buildAddOnOverlayPreview(addOn: AddOnPreviewSource, previewMode = '', community = ''): Readonly<Record<string, unknown>> {
  const withCommunity = (value: string): string => value.split('{community}').join(community.trim() || 'Your Community');
  if (addOn.moduleId === 'thsv.village-hydration-station') {
    const goalOunces = boundedPreviewInteger(addOn.settings['goalOunces'], 8, 512, 64);
    const totalOunces = Math.max(1, Math.round(goalOunces / 2));
    const reminderIntervalMinutes = boundedPreviewInteger(addOn.settings['reminderIntervalMinutes'], 5, 240, 45);
    return {
      moduleId: addOn.moduleId, cardKind: 'hydration-station', visible: true,
      displayMode: previewEnum(addOn.settings['displayMode'], ['reminder', 'sips', 'volume'], 'reminder'), sipCount: 3,
      title: 'Water Goal', totalOunces, goalOunces, percentage: Math.round(totalOunces / goalOunces * 1_000) / 10,
      defaultServingOunces: boundedPreviewInteger(addOn.settings['defaultServingOunces'], 1, 64, 8),
      nextReminderAt: Date.now() + reminderIntervalMinutes * 60_000, reminderIntervalMinutes,
      showNumbers: addOn.settings['showNumbers'] !== false, showNextReminder: addOn.settings['showNextReminder'] !== false,
      live: true, livePlatforms: ['twitch'], sequence: Date.now(), preview: true, templatePreview: true,
      notice: { kind: 'preview', text: 'Hydration check. Time for a sip of water.', actor: '', platform: '', expiresAt: Date.now() + 60_000 },
      style: {
        containerStyle: previewEnum(addOn.settings['containerStyle'], ['bottle', 'glass', 'water-tower'], 'bottle'),
        backgroundMode: previewEnum(addOn.settings['backgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['backgroundColor'], '#0b1720'),
        backgroundOpacity: typeof addOn.settings['backgroundOpacity'] === 'number' ? Math.max(0, Math.min(1, addOn.settings['backgroundOpacity'])) : .9,
        waterColor: previewColor(addOn.settings['waterColor'], '#55d6ff'), waterHighlightColor: previewColor(addOn.settings['waterHighlightColor'], '#b8f3ff'),
        accentColor: previewColor(addOn.settings['accentColor'], '#7ff5cc'), textColor: previewColor(addOn.settings['textColor'], '#ffffff'), mutedColor: previewColor(addOn.settings['mutedColor'], '#c9e7ef'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.ad-break-companion') {
    const active = previewMode === 'active';
    const remainingSeconds = active ? 90 : 60;
    return {
      moduleId: addOn.moduleId,
      variant: 'ad-break',
      phase: active ? 'active' : 'scheduled',
      label: previewText(addOn.settings[active ? 'activeLabel' : 'upcomingLabel'], active ? 'AD BREAK' : 'AD BREAK IN'),
      remainingSeconds,
      maximumSeconds: remainingSeconds,
      remainingText: active ? '01:30' : '01:00',
      running: true,
      live: true,
      completed: false,
      badgeText: active ? 'IN PROGRESS' : 'UPCOMING',
      lastReason: previewText(addOn.settings[active ? 'activeMessage' : 'upcomingMessage'], active ? 'The stream will continue after this break' : 'A quick break is coming up'),
      contextText: active ? '90 second Twitch ad break' : 'Twitch · 3 snoozes available',
      warning: false,
      critical: false,
      preview: true,
      style: {
        fontFamily: 'broadcast',
        backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#101722'),
        backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? addOn.settings['overlayBackgroundOpacity'] : .9,
        accentColor: previewColor(addOn.settings['overlayAccentColor'], '#f4c95d'),
        textColor: previewColor(addOn.settings['overlayTextColor'], '#ffffff'),
        mutedColor: previewColor(addOn.settings['overlayMutedColor'], '#d9e2ef'),
        warningColor: previewColor(addOn.settings['overlayAccentColor'], '#f4c95d'),
        criticalColor: previewColor(addOn.settings['overlayCriticalColor'], '#ff6b7d'),
        liveColor: previewColor(addOn.settings['overlayAccentColor'], '#f4c95d'),
        borderColor: previewColor(addOn.settings['overlayBorderColor'], '#f4c95d'),
        showProgressBar: true,
      },
    };
  }
  if (addOn.moduleId === 'thsv.stream-session-guard') {
    const warningMinutes = boundedPreviewInteger(addOn.settings['warningMinutes'], 1, 15, 5);
    const remainingSeconds = warningMinutes * 60;
    return {
      moduleId: addOn.moduleId, label: 'BREAK IN', remainingSeconds, maximumSeconds: remainingSeconds,
      remainingText: `${String(warningMinutes).padStart(2, '0')}:00`, running: true, live: true, completed: false,
      badgeText: 'REMINDER', contextText: 'Scheduled wellness break', lastReason: 'Preview uses the saved five-minute warning template',
      warning: true, critical: false, preview: true, templatePreview: true,
      style: {
        fontFamily: previewEnum(addOn.settings['overlayFontFamily'], ['display', 'broadcast', 'mono'], 'broadcast'),
        backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#101722'),
        backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? Math.max(0, Math.min(1, addOn.settings['overlayBackgroundOpacity'])) : .92,
        accentColor: previewColor(addOn.settings['overlayAccentColor'], '#f4c95d'), textColor: previewColor(addOn.settings['overlayTextColor'], '#ffffff'),
        mutedColor: previewColor(addOn.settings['overlayMutedColor'], '#d9e2ef'), warningColor: previewColor(addOn.settings['overlayWarningColor'], '#f4c95d'),
        criticalColor: previewColor(addOn.settings['overlayCriticalColor'], '#ff6b7d'), liveColor: previewColor(addOn.settings['overlayAccentColor'], '#f4c95d'),
        borderColor: previewColor(addOn.settings['overlayBorderColor'], '#f4c95d'), showProgressBar: true,
      },
    };
  }
  if (addOn.moduleId === 'thsv.starting-soon-countdown' || addOn.moduleId === 'thsv.subathon-timer') {
    const countdown = addOn.moduleId === 'thsv.starting-soon-countdown';
    const remainingSeconds = countdown
      ? Math.max(5, boundedPreviewInteger(addOn.settings['durationHours'], 0, 24, 0) * 3_600 + boundedPreviewInteger(addOn.settings['durationMinutes'], 0, 59, 10) * 60 + boundedPreviewInteger(addOn.settings['durationSeconds'], 0, 59, 0))
      : Math.max(60, boundedPreviewInteger(addOn.settings['startingMinutes'], 0, 10_080, 60) * 60);
    const label = previewText(addOn.settings['overlayLabel'], countdown ? 'STARTING SOON' : 'SUBATHON');
    return {
      moduleId: addOn.moduleId, label, remainingSeconds, maximumSeconds: remainingSeconds,
      remainingText: `${String(Math.floor(remainingSeconds / 3600)).padStart(2, '0')}:${String(Math.floor((remainingSeconds % 3600) / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`,
      running: true, live: true, completed: false, badgeText: 'RUNNING',
      contextText: countdown ? 'Starting Soon scene' : 'Twitch + YouTube + Kick + TikTok',
      lastReason: countdown ? 'Preview uses the saved countdown template' : 'Preview uses the saved subathon template',
      warning: false, critical: false, preview: true, templatePreview: true,
      style: {
        fontFamily: previewEnum(addOn.settings['overlayFontFamily'], ['display', 'broadcast', 'mono'], 'display'),
        backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#0b1017'),
        backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? Math.max(0, Math.min(1, addOn.settings['overlayBackgroundOpacity'])) : .88,
        accentColor: previewColor(addOn.settings['overlayAccentColor'], '#7ee0ff'), textColor: previewColor(addOn.settings['overlayTextColor'], '#eff7ff'),
        mutedColor: previewColor(addOn.settings['overlayMutedColor'], '#dfefff'), warningColor: previewColor(addOn.settings['overlayWarningColor'], '#f0c15a'),
        criticalColor: previewColor(addOn.settings['overlayCriticalColor'], '#ff6b7d'), liveColor: previewColor(addOn.settings['overlayLiveColor'], '#61f2a4'),
        borderColor: previewColor(addOn.settings['overlayBorderColor'], '#85cbff'), showProgressBar: addOn.settings['overlayShowProgressBar'] !== false,
      },
    };
  }
  if (addOn.moduleId === 'thsv.local-clock') {
    const zone = previewText(addOn.settings['timeZone'], '');
    return {
      moduleId: addOn.moduleId, cardKind: 'local-clock', visible: true,
      clockStyle: previewEnum(addOn.settings['clockStyle'], ['text', 'digital', 'analog'], 'text'), timeZone: zone,
      hourFormat: previewEnum(addOn.settings['hourFormat'], ['12', '24'], '12'), showSeconds: addOn.settings['showSeconds'] !== false,
      showDate: addOn.settings['showDate'] !== false, label: previewText(addOn.settings['label'], ''), uppercase: addOn.settings['uppercase'] !== false,
      clockSize: previewEnum(addOn.settings['clockSize'], ['small', 'medium', 'large'], 'medium'),
      style: {
        textColor: previewColor(addOn.settings['textColor'], '#ffffff'), accentColor: previewColor(addOn.settings['accentColor'], '#f5c56b'),
        backgroundMode: previewEnum(addOn.settings['backgroundMode'], ['none', 'glass', 'solid'], 'none'), backgroundColor: previewColor(addOn.settings['backgroundColor'], '#140d1f'),
      },
      preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.reward-timers') {
    // The first two labels from the creator's own timer rows (On | Label | ...), counting down from sample times.
    const rows: readonly unknown[] = Array.isArray(addOn.settings['timers']) ? addOn.settings['timers'] : [];
    const labels = rows.map((row) => (typeof row === 'string' ? (row.split('|')[1] ?? '').trim() : '')).filter((label) => label.length > 0).slice(0, 2);
    const now = Date.now(); const showAvatar = addOn.settings['showAvatar'] !== false;
    const samples: readonly (readonly [string, string, string, number, number])[] = [[labels[0] ?? 'Streamer muted', 'Sloth Explorer', 'twitch', 300, 222], [labels[1] ?? 'No swearing', 'Canopy Friend', 'kick', 600, 545]];
    return {
      moduleId: addOn.moduleId, cardKind: 'reward-timers', visible: true,
      position: previewEnum(addOn.settings['position'], ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'top-right'),
      maxOnScreen: boundedPreviewInteger(addOn.settings['maxOnScreen'], 1, 10, 4), showAvatar, accentColor: previewColor(addOn.settings['accentColor'], '#7ee0ff'),
      timers: samples.map(([label, viewer, platform, total, left]) => ({ id: label.toLowerCase(), label: Array.from(label).slice(0, 40).join(''), viewer, platform, avatarUrl: '', startedAt: now - (total - left) * 1_000, endsAt: now + left * 1_000 })),
      preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.critter-catch') {
    // A Pinecub idling on screen with one Honey Jar on its way, so the creator sees the size, place and words.
    const text = (key: string, fallback: string, maximum: number): string => { const value = addOn.settings[key]; return typeof value === 'string' && value.trim() ? Array.from(value.trim()).slice(0, maximum).join('') : fallback; };
    const names = (key: string, fallback: readonly string[]): string[] => { const value = addOn.settings[key]; return fallback.map((item, index) => (Array.isArray(value) && typeof value[index] === 'string' && value[index].trim() ? Array.from(value[index].trim()).slice(0, 20).join('') : item)); };
    const command = addOn.settings['catchCommand'];
    const rarityNames = names('rarityNames', ['Common', 'Uncommon', 'Rare', 'Guardian']);
    const jarNames = names('jarNames', ['Jar', 'Honey Jar', 'Moon Jar']);
    return {
      moduleId: addOn.moduleId, cardKind: 'critter-catch', visible: true, spawnId: 'preview', status: 'wild',
      position: previewEnum(addOn.settings['position'], ['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'], 'bottom-right'),
      size: previewEnum(addOn.settings['critterSize'], ['small', 'medium', 'large'], 'medium'), showKeepers: addOn.settings['showKeepers'] !== false,
      hint: text('hintText', 'Type !{command}', 60).replaceAll('{command}', typeof command === 'string' && command ? command : 'catch'),
      remainingMs: 60_000, durationMs: 90_000,
      critter: { number: 106, name: 'Pinecub', rarity: 'common', rarityName: rarityNames[0], type: 'Moss', art: 'pinecub', picture: '', glimmer: false },
      labels: { wild: text('wildLabel', 'A wild', 30), glimmer: text('glimmerLabel', 'Glimmer', 30), caught: text('caughtWord', 'Caught!', 30), brokeFree: text('brokeFreeWord', 'Broke free!', 30), ranOff: text('ranOffWord', 'It ran off!', 30), jars: { jar: jarNames[0], honey: jarNames[1], moon: jarNames[2] } },
      throws: [], preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.snap') {
    // The finished photo with a sample caption; the overlay draws a village scene in place of the camera picture.
    return {
      moduleId: addOn.moduleId, cardKind: 'snap', id: 'preview', photoUrl: '', photoId: '', token: '',
      frame: previewEnum(addOn.settings['frame'], ['village', 'paper'], 'village'), font: previewEnum(addOn.settings['captionFont'], ['hand', 'bold'], 'hand'),
      position: previewEnum(addOn.settings['position'], ['center', 'left', 'right'], 'center'), size: previewEnum(addOn.settings['photoSize'], ['small', 'medium', 'large'], 'medium'),
      caption: addOn.settings['showCaption'] === false ? '' : 'Hello from the village!', name: addOn.settings['showName'] === false ? '' : 'Sloth Explorer', date: addOn.settings['showName'] === false ? '' : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
      sound: false, volume: 0, holdSeconds: 30, preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.stream-bingo') {
    // A sample card from the creator's own square texts, with a few squares marked and one line close to bingo.
    const rows: readonly unknown[] = Array.isArray(addOn.settings['squares']) ? addOn.settings['squares'] : [];
    const texts = rows.map((row) => (typeof row === 'string' ? Array.from((row.split('|')[0] ?? '').trim()).slice(0, 60).join('') : '')).filter((text) => text.length > 0);
    const text = (key: string, fallback: string, maximum: number): string => { const value = addOn.settings[key]; return typeof value === 'string' && value.trim() ? Array.from(value.trim()).slice(0, maximum).join('') : fallback; };
    const gridSetting = addOn.settings['gridSize'];
    const grid = Number((typeof gridSetting === 'string' ? gridSetting : '5x5').charAt(0));
    const size = grid === 3 || grid === 4 ? grid : 5;
    const center = size % 2 === 1 && addOn.settings['freeCenter'] !== false ? Math.floor((size * size) / 2) : -1;
    const marked = new Set([0, 1, 3, size + 2, size * 2, size * size - 1]);
    const squares = Array.from({ length: size * size }, (_, index) => ({
      n: index + 1, text: index === center ? text('freeText', 'FREE', 20) : texts[index % Math.max(1, texts.length)] ?? `Square ${String(index + 1)}`,
      marked: index === center || marked.has(index), free: index === center, progress: index === 4 ? '2/3' : '', platform: index === 1 ? 'twitch' : index === 3 ? 'tiktok' : '',
    }));
    const title = addOn.settings['title'];
    const command = addOn.settings['bingoCommand'];
    const hint = addOn.settings['hintText'];
    return {
      moduleId: addOn.moduleId, cardKind: 'stream-bingo', visible: true, title: typeof title === 'string' && title.trim() ? Array.from(title.trim()).slice(0, 40).join('') : 'STREAM BINGO',
      layout: previewEnum(addOn.settings['layout'], ['horizontal', 'vertical'], 'horizontal'),
      position: previewEnum(addOn.settings['position'], ['top-left', 'top-center', 'top-right', 'center-left', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'], 'bottom-right'),
      size: previewEnum(addOn.settings['cardSize'], ['small', 'medium', 'large'], 'medium'), grid: size,
      showNumbers: addOn.settings['showNumbers'] !== false, showPlayers: addOn.settings['showPlayers'] !== false, showRecent: addOn.settings['showRecent'] !== false,
      markColor: previewColor(addOn.settings['markColor'], '#7ff5cc'), pattern: 'a line', joinHint: (typeof hint === 'string' && hint.trim() ? hint : 'Type !{command} to play').replaceAll('{command}', typeof command === 'string' && command ? command : 'bingo'), players: 37,
      labels: { players: text('playersLabel', 'playing', 30), bingo: text('bingoWord', 'BINGO!', 20), nobody: text('nobodyText', 'Nobody joined this card', 60) },
      platforms: ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'], status: 'playing', squares, winCells: [], win: null,
      recent: [{ n: 4, text: squares[3]?.text ?? 'Square 4', platform: 'tiktok' }, { n: 2, text: squares[1]?.text ?? 'Square 2', platform: 'twitch' }],
      preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.chat-first') {
    const labels: Readonly<Record<string, string>> = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick', tiktok: 'TikTok', facebook: 'Facebook' };
    const sample: Readonly<Record<string, readonly [string, number]>> = { twitch: ['Sloth Explorer', 3], youtube: ['Canopy Friend', 1], kick: ['Leaf Runner', 7], tiktok: ['Moss Muncher', 2], facebook: ['Branch Buddy', 1] };
    const chosen = Array.isArray(addOn.settings['platforms']) ? addOn.settings['platforms'].filter((platform): platform is string => typeof platform === 'string' && Object.hasOwn(sample, platform)) : [];
    const now = Date.now();
    const entries = (chosen.length > 0 ? chosen : ['twitch', 'youtube', 'kick']).slice(0, 5).map((platform, index) => {
      const [name, count] = sample[platform] as readonly [string, number];
      return { platform, platformLabel: labels[platform] ?? platform, name, avatarUrl: '', count, at: now - (5 - index) * 60_000 };
    });
    const title = addOn.settings['title'];
    return {
      moduleId: addOn.moduleId, cardKind: 'chat-first', visible: true, title: typeof title === 'string' ? Array.from(title.trim()).slice(0, 40).join('') : 'First in chat',
      layout: previewEnum(addOn.settings['layout'], ['podium', 'row', 'column'], 'row'),
      position: previewEnum(addOn.settings['position'], ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'], 'top-left'),
      showCount: addOn.settings['showCount'] !== false, displayMode: 'stream', shownAt: now, hideAfterMs: 0, latest: entries[0]?.platform ?? '', entries,
      preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.scoreboard') {
    const sample: Readonly<Record<string, readonly [string, number, number, Readonly<Record<string, number>>]>> = {
      follows: ['Follows', 18, 25, { twitch: 11, youtube: 4, kick: 3 }], subs: ['Subs & members', 6, 5, { twitch: 4, youtube: 2 }], giftedSubs: ['Gifted subs', 10, 20, { twitch: 10 }],
      bits: ['Bits', 1200, 3000, { twitch: 1200 }], gifts: ['Gifts', 34, 80, { tiktok: 30, kick: 4 }], tips: ['Tips & Super Chats', 45, 120, { tips: 25, youtube: 20 }],
      raids: ['Raids', 1, 3, { twitch: 1 }], chatters: ['Chatters', 52, 47, { twitch: 30, youtube: 12, kick: 10 }], messages: ['Chat messages', 640, 900, { twitch: 400, youtube: 140, kick: 100 }],
    };
    const chosen = Array.isArray(addOn.settings['rows']) ? addOn.settings['rows'].filter((id): id is string => typeof id === 'string' && Object.hasOwn(sample, id)) : [];
    const showRecords = addOn.settings['showRecords'] !== false; const showPlatforms = addOn.settings['showPlatforms'] !== false;
    const rows = (chosen.length > 0 ? chosen : ['follows', 'subs', 'giftedSubs', 'bits', 'tips', 'raids', 'chatters']).map((id) => {
      const [label, today, best, platforms] = sample[id] as readonly [string, number, number, Readonly<Record<string, number>>];
      return { id, label, today, platforms: showPlatforms ? Object.entries(platforms).map(([platform, value]) => ({ platform, value })) : [], ...(showRecords ? { record: Math.max(today, best), newRecord: today > best } : { newRecord: false }) };
    });
    return { title: previewText(addOn.settings['title'], "Today's stream"), position: previewEnum(addOn.settings['position'], ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'top-right'), money: '', rows, preview: true, templatePreview: true };
  }
  if (addOn.moduleId === 'thsv.chatter-greeting') {
    const line = (value: unknown, fallback: string): string => withCommunity(previewText(value, fallback).split('{name}').join('Sloth Explorer').split('{visits}').join('1').split('{away}').join('2 weeks').split('{platform}').join('Twitch'));
    return {
      id: 'preview', platform: 'twitch', name: 'Sloth Explorer', avatarUrl: '', returning: false,
      greeting: line(addOn.settings['newMessage'], 'Welcome to {community}, {name}! First time here, so grab a cozy spot and say hi anytime.'),
      message: addOn.settings['showChatMessage'] === false ? '' : 'hi everyone, first time here!',
      durationMs: 7_000, position: previewEnum(addOn.settings['position'], ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'], 'bottom-left'),
      preview: true, templatePreview: true,
    };
  }
  if (addOn.moduleId === 'thsv.custom-counter') return {
    id: previewText(addOn.settings['defaultCounterId'], 'main'), name: previewText(addOn.settings['defaultCounterName'], 'Stream Counter'),
    value: 42, visible: true, sequence: Date.now(), iconUrl: typeof addOn.settings['iconUrl'] === 'string' && addOn.settings['iconUrl'].startsWith('https://') ? addOn.settings['iconUrl'] : '',
    preview: true, templatePreview: true,
    style: {
      backgroundColor: previewColor(addOn.settings['backgroundColor'], '#111827'), accentColor: previewColor(addOn.settings['accentColor'], '#7ee0ff'), textColor: previewColor(addOn.settings['textColor'], '#ffffff'),
      fontFamily: previewEnum(addOn.settings['fontFamily'], ['display', 'broadcast', 'mono'], 'broadcast'), fontSize: boundedPreviewInteger(addOn.settings['fontSize'], 24, 120, 72),
      borderColor: previewColor(addOn.settings['borderColor'], '#7ee0ff'), borderWidth: boundedPreviewInteger(addOn.settings['borderWidth'], 0, 12, 3), borderRadius: boundedPreviewInteger(addOn.settings['borderRadius'], 0, 64, 24),
      shadow: addOn.settings['shadow'] !== false, spacing: boundedPreviewInteger(addOn.settings['spacing'], 0, 64, 24), alignment: previewEnum(addOn.settings['alignment'], ['left', 'center', 'right'], 'left'),
      layout: previewEnum(addOn.settings['layout'], ['horizontal', 'vertical'], 'horizontal'), showLabel: addOn.settings['showLabel'] !== false, showIcon: addOn.settings['showIcon'] !== false, animation: 'none',
    },
  };
  if (addOn.moduleId === 'thsv.random-clip-player' || addOn.moduleId === 'thsv.village-jukebox') return {
    templatePreview: true, preview: true, playbackId: `template-${addOn.moduleId}`, durationMs: 600_000,
    title: addOn.moduleId === 'thsv.village-jukebox' ? 'Example Song — Example Artist · requested by Example Viewer' : 'Random Twitch Clip · exact 16:9 playback area',
    style: {
      backgroundColor: previewColor(addOn.settings['backgroundColor'], '#101820'), accentColor: previewColor(addOn.settings['accentColor'], '#7ff5cc'),
      textColor: previewColor(addOn.settings['textColor'], '#ffffff'), fontFamily: previewEnum(addOn.settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
    },
  };
  if (addOn.moduleId === 'thsv.accessibility-captions') return {
    title: 'Example Viewer · Twitch', text: 'This is the exact saved caption template with a representative long message so its wrapping and safe area can be sized correctly.',
    durationMs: boundedPreviewInteger(addOn.settings['durationSeconds'], 3, 30, 8) * 1_000, presentationMode: 'single', preview: true, templatePreview: true,
    style: { backgroundMode: previewEnum(addOn.settings['backgroundMode'], ['solid', 'glass', 'none'], 'solid'), backgroundColor: previewColor(addOn.settings['backgroundColor'], '#000000'), backgroundOpacity: addOn.settings['highContrast'] === false ? .78 : .96, accentColor: previewColor(addOn.settings['textColor'], '#ffffff'), textColor: previewColor(addOn.settings['textColor'], '#ffffff'), fontFamily: 'broadcast', fontSize: boundedPreviewInteger(addOn.settings['fontSize'], 20, 72, 36) },
  };
  if (addOn.moduleId === 'thsv.voice-relay') return {
    title: 'Example Viewer · TWITCH', text: 'This is the exact speaker-card template and typewriter text area used while Voice Relay is speaking.',
    durationMs: 60_000, revealDurationMs: 50_000, presentationMode: 'typewriter', preview: true, templatePreview: true,
    style: { backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'), backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#101820'), backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? Math.max(0, Math.min(1, addOn.settings['overlayBackgroundOpacity'])) : .94, accentColor: previewColor(addOn.settings['overlayAccentColor'], '#7ff5cc'), textColor: previewColor(addOn.settings['overlayTextColor'], '#ffffff'), fontFamily: 'broadcast', fontSize: boundedPreviewInteger(addOn.settings['overlayFontSize'], 20, 72, 38) },
  };
  if (addOn.moduleId === 'thsv.category-pilot') return { title: 'Category Pilot suggestion', text: 'Example Game is running. Apply gameplay?', durationMs: 15_000, preview: true, templatePreview: true };
  if (addOn.moduleId === 'thsv.raid-scout') return {
    title: 'RAID SUGGESTION', text: 'Example Creator — Just Chatting — 42 viewers — Preferred channel', durationMs: boundedPreviewInteger(addOn.settings['cardSeconds'], 5, 3_600, 20) * 1_000,
    preview: true, templatePreview: true,
    style: { backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'), backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#17122b'), backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? Math.max(0, Math.min(1, addOn.settings['overlayBackgroundOpacity'])) : .94, accentColor: previewColor(addOn.settings['overlayAccentColor'], '#9146ff'), textColor: previewColor(addOn.settings['overlayTextColor'], '#ffffff'), fontFamily: previewEnum(addOn.settings['overlayFontFamily'], ['display', 'broadcast', 'serif', 'mono'], 'display') },
  };
  if (addOn.moduleId === 'thsv.automated-shoutouts') {
    const [requestedPresentation, requestedPlatform] = previewMode.split('-');
    const platform = ['twitch', 'youtube', 'kick', 'tiktok'].includes(requestedPlatform ?? '')
      ? requestedPlatform as 'twitch' | 'youtube' | 'kick' | 'tiktok'
      : 'twitch';
    // Only Twitch exposes the verified arbitrary-user category lookup required for a creator card.
    // Other platforms always preview the same viewer-welcome contract used by the live add-on.
    const presentation = requestedPresentation === 'viewer' || platform !== 'twitch' ? 'welcome' : 'creator';
    const platformName = platform === 'tiktok' ? 'TikTok' : `${platform[0]?.toUpperCase() ?? ''}${platform.slice(1)}`;
    const displayName = presentation === 'welcome' ? `Example ${platformName} Viewer` : `Example ${platformName} Streamer`;
    const userName = presentation === 'welcome' ? `example_${platform}_viewer` : `example_${platform}_streamer`;
    const category = presentation === 'welcome' ? `${platformName} Community` : 'Just Chatting';
    return {
      cardKind: 'shoutout-spotlight', trigger: presentation === 'welcome' ? 'first-chat' : 'manual', presentation, platform, preview: true,
      creator: {
        displayName, userName, category,
        channelUrl: presentation === 'welcome' ? '' : `https://${platform}.com/${userName}`,
        avatarUrl: '', viewers: 0,
      },
      title: presentation === 'welcome' ? `Welcome ${displayName}` : `Meet ${displayName} on ${platformName}`,
      text: presentation === 'welcome'
        ? `Welcome to the village, ${displayName}! We are glad you joined us on ${platformName}.`
        : `Go show ${displayName} some love! They stream ${category}.`,
      durationMs: 60_000,
    };
  }
  if (addOn.moduleId === 'thsv.viewer-lobby') {
    return {
      status: 'open', revision: Date.now(), count: 4, selectedEntryId: 'preview-selected', preview: true,
      entries: [
        { entryId: 'preview-selected', displayName: 'Selected Viewer', platform: 'twitch', position: 1, state: 'selected', gamertag: 'CozySloth' },
        { entryId: 'preview-youtube', displayName: 'YouTube Viewer', platform: 'youtube', position: 2, state: 'waiting' },
        { entryId: 'preview-kick', displayName: 'Kick Viewer', platform: 'kick', position: 3, state: 'waiting' },
        { entryId: 'preview-tiktok', displayName: 'TikTok Viewer', platform: 'tiktok', position: 4, state: 'waiting' },
      ],
      style: {
        backgroundMode: previewEnum(addOn.settings['backgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['backgroundColor'], '#101820'),
        backgroundOpacity: typeof addOn.settings['backgroundOpacity'] === 'number' ? addOn.settings['backgroundOpacity'] : 0.92,
        accentColor: previewColor(addOn.settings['accentColor'], '#7ff5cc'),
        textColor: previewColor(addOn.settings['textColor'], '#ffffff'),
        fontFamily: previewEnum(addOn.settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
        fontSize: boundedPreviewInteger(addOn.settings['fontSize'], 18, 56, 32),
      },
    };
  }
  if (addOn.moduleId === 'thsv.village-draw') {
    return {
      cardKind: 'village-draw', phase: 'winner', giveawayName: withCommunity(previewText(addOn.settings['giveawayName'], '{community} Giveaway')),
      prizeName: previewText(addOn.settings['prizeItem'], 'Mystery Prize'), winnerMessage: withCommunity(previewText(addOn.settings['winnerOverlayMessage'], 'The community has chosen!')),
      winner: { displayName: 'Example Viewer With A Long Name', platform: 'twitch', avatarUrl: '' },
      entrants: ['CozySloth', 'Early Bird', 'Night Owl', 'Night Wanderer', 'Example Viewer'], entrantCount: 42, ticketCount: 84,
      imageUrl: typeof addOn.settings['prizeImageUrl'] === 'string' && addOn.settings['prizeImageUrl'].startsWith('https://') ? addOn.settings['prizeImageUrl'] : '',
      durationMs: boundedPreviewInteger(addOn.settings['cardSeconds'], 5, 60, 12) * 1_000,
      drawAnimationMs: boundedPreviewInteger(addOn.settings['drawAnimationSeconds'], 2, 10, 4) * 1_000,
      preview: true,
      style: {
        backgroundMode: 'glass', layout: previewEnum(addOn.settings['ticketLayout'], ['compact', 'wide'], 'compact'),
        backgroundColor: previewColor(addOn.settings['backgroundColor'], '#10201b'),
        backgroundOpacity: typeof addOn.settings['backgroundOpacity'] === 'number' ? Math.max(0.2, Math.min(0.95, addOn.settings['backgroundOpacity'])) : 0.72,
        accentColor: previewColor(addOn.settings['winnerColor'], '#ffd166'),
        textColor: previewColor(addOn.settings['textColor'], '#ffffff'),
        fontFamily: previewEnum(addOn.settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
        showConfetti: addOn.settings['showConfetti'] !== false, showPrizeImage: addOn.settings['showPrizeImage'] !== false,
        showWinnerAvatar: addOn.settings['showWinnerAvatar'] !== false, showPlatformBadge: addOn.settings['showPlatformBadge'] !== false,
        showEntryCount: addOn.settings['showEntryCount'] !== false, playWinnerTone: false,
      },
    };
  }
  if (addOn.moduleId === 'thsv.first-five') {
    return {
      cardKind: 'first-five', headline: 'Twitch First Five', subtitle: 'The first viewers have arrived', monthLabel: 'AUGUST 2026', platform: 'twitch', preview: true,
      placements: [
        { position: 1, displayName: 'Early Bird', platform: 'twitch' },
        { position: 2, displayName: 'CozySloth', platform: 'twitch' },
        { position: 3, displayName: 'Night Wanderer', platform: 'twitch' },
        { position: 4, displayName: 'Night Owl', platform: 'twitch' },
        { position: 5, displayName: 'Example Viewer With A Long Name', platform: 'twitch' },
      ],
      leaders: [
        { rank: 1, displayName: 'Early Bird', points: 47 },
        { rank: 2, displayName: 'CozySloth', points: 41 },
        { rank: 3, displayName: 'Night Wanderer', points: 36 },
      ],
      title: 'FIRST FIVE - AUGUST 2026', text: 'The village arrival board is complete.', durationMs: 60_000,
      queueGapMs: boundedPreviewInteger(addOn.settings['crossPlatformGapSeconds'], 1, 10, 2) * 1_000,
    };
  }
  if (addOn.moduleId === 'thsv.fan-crown') {
    return {
      cardKind: 'fan-crown', state: 'held', eventTitle: 'CROWN CAPTURED', seasonMonth: '2026-08', currentCost: 1_250, preview: true,
      holder: { displayName: 'Example Viewer With A Very Long Display Name', platform: 'twitch', avatarUrl: '', claimedAt: new Date(Date.now() - 18 * 60_000).toISOString(), captures: 4, totalSpent: 2_750 },
      leaders: [
        { rank: 1, displayName: 'Example Viewer', totalSpent: 2_750, captures: 4 },
        { rank: 2, displayName: 'CozySloth', totalSpent: 2_100, captures: 3 },
        { rank: 3, displayName: 'Night Owl', totalSpent: 1_600, captures: 2 },
      ],
      title: 'CROWN CAPTURED', text: 'Example Viewer holds the crown', durationMs: 60_000,
      style: {
        backgroundMode: previewEnum(addOn.settings['overlayBackgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: previewColor(addOn.settings['overlayBackgroundColor'], '#201335'),
        backgroundOpacity: typeof addOn.settings['overlayBackgroundOpacity'] === 'number' ? addOn.settings['overlayBackgroundOpacity'] : .94,
        accentColor: previewColor(addOn.settings['overlayAccentColor'], '#f4cc63'),
        textColor: previewColor(addOn.settings['overlayTextColor'], '#ffffff'),
        fontFamily: previewEnum(addOn.settings['overlayFontFamily'], ['display', 'broadcast', 'serif', 'mono'], 'display'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.prize-wheel') {
    const rawOptions = Array.isArray(addOn.settings['options']) ? addOn.settings['options'] : [];
    const options = rawOptions.map((value) => previewText(value, '')).filter(Boolean).slice(0, 10);
    const boundedOptions = options.length >= 2 ? options : ['Cozy Game', 'Community Night', 'Story Game', 'Wildcard'];
    const winnerIndex = Math.min(1, boundedOptions.length - 1);
    return {
      title: previewText(addOn.settings['wheelTitle'], 'SPIN THE WHEEL'),
      options: boundedOptions,
      winnerIndex,
      winner: boundedOptions[winnerIndex],
      spinDurationMs: boundedPreviewInteger(addOn.settings['spinSeconds'], 6, 20, 9) * 1_000,
      winnerDurationMs: boundedPreviewInteger(addOn.settings['winnerCardSeconds'], 4, 30, 8) * 1_000,
      sequence: Date.now(),
      preview: true,
      style: {
        backgroundColor: previewColor(addOn.settings['backgroundColor'], '#101521'),
        wheelColors: Array.isArray(addOn.settings['wheelColors']) ? addOn.settings['wheelColors'].filter((value) => typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value)).slice(0, 10) : [],
        textColor: previewColor(addOn.settings['textColor'], '#ffffff'),
        accentColor: previewColor(addOn.settings['accentColor'], '#ffd166'),
        winnerColor: previewColor(addOn.settings['winnerColor'], '#7ff5cc'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.stream-labels') {
    const settings = addOn.settings;
    const titles = {
      follower: previewText(settings['followerTitle'], 'Latest Follower'),
      member: previewText(settings['memberTitle'], 'Latest Member'),
      'gift-membership': previewText(settings['giftMembershipTitle'], 'Latest Gift Membership'),
      support: previewText(settings['supportTitle'], 'Latest Support'),
      raid: previewText(settings['raidTitle'], 'Latest Raid'),
      reward: previewText(settings['rewardTitle'], 'Latest Reward'),
      latest: previewText(settings['latestTitle'], 'Latest Event'),
    };
    const labels = Object.fromEntries(Object.entries(titles).map(([key, title], index) => [key, {
      key, title, value: ['Example Follower', 'Example Member · 6 months', 'Example Gifter · 5 gifted', 'Example Supporter · 25.00 USD', 'Example Raider · 42 viewers', 'Example Viewer · Hydrate', 'Example Supporter · 25.00 USD'][index],
      platform: ['twitch', 'youtube', 'kick', 'tiktok', 'twitch', 'twitch', 'youtube'][index], eventType: 'preview', eventId: `preview-${key}`, at: Date.now(),
    }]));
    return {
      labels, enabledLabels: Object.keys(labels), preview: true,
      style: {
        showLabelTitle: settings['showLabelTitle'] !== false,
        showPlatform: settings['showPlatform'] !== false,
        backgroundMode: previewEnum(settings['backgroundMode'], ['glass', 'solid', 'none'], 'glass'),
        backgroundColor: typeof settings['backgroundColor'] === 'string' ? settings['backgroundColor'] : '#101820',
        backgroundOpacity: typeof settings['backgroundOpacity'] === 'number' ? settings['backgroundOpacity'] : 0.88,
        accentColor: typeof settings['accentColor'] === 'string' ? settings['accentColor'] : '#7ff5cc',
        textColor: typeof settings['textColor'] === 'string' ? settings['textColor'] : '#ffffff',
        fontFamily: previewEnum(settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
        fontSize: boundedPreviewInteger(settings['fontSize'], 18, 96, 42),
        textAlign: previewEnum(settings['textAlign'], ['left', 'center', 'right'], 'left'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.end-credits') {
    const settings = addOn.settings;
    const examples: Record<string, ReadonlyArray<readonly [string, string, number?]>> = {
      followers: [['Example Follower', 'twitch'], ['CozySloth', 'youtube'], ['Night Owl', 'kick'], ['Early Bird', 'tiktok']],
      members: [['Example Member', 'twitch'], ['Village Regular', 'youtube'], ['Lucky Leaf', 'kick']],
      gifters: [['Generous Gifter', 'twitch', 5], ['Gift Goblin', 'kick', 2]],
      supporters: [['Example Supporter', 'streamlabs'], ['Super Chatter', 'youtube'], ['Bits Fan', 'twitch']],
      raiders: [['Friendly Raider', 'twitch']],
      moderators: [['Trusty Mod', 'twitch'], ['Helpful Mod', 'youtube']],
      chatters: [['Chatty Viewer', 'twitch'], ['Lurker Returns', 'kick'], ['Emote Artist', 'youtube']],
    };
    const titles: Record<string, string> = {
      followers: previewText(settings['followersTitle'], 'New Followers'),
      members: previewText(settings['membersTitle'], 'Subscribers & Members'),
      gifters: previewText(settings['giftersTitle'], 'Gifters'),
      supporters: previewText(settings['supportersTitle'], 'Supporters'),
      raiders: previewText(settings['raidersTitle'], 'Raiders'),
      moderators: previewText(settings['moderatorsTitle'], 'Moderators'),
      chatters: previewText(settings['chattersTitle'], 'Chat'),
    };
    const enabled = Array.isArray(settings['enabledSections']) ? settings['enabledSections'].filter((key): key is string => typeof key === 'string' && key in examples) : ['followers', 'members', 'gifters', 'supporters', 'raiders', 'moderators'];
    const showGiftCounts = settings['showGiftCounts'] !== false;
    return {
      headline: typeof settings['headline'] === 'string' ? settings['headline'].slice(0, 80) : "That's a wrap!",
      subtitle: typeof settings['subtitle'] === 'string' ? settings['subtitle'].slice(0, 160) : 'Thank you for hanging out today',
      endMessage: typeof settings['endMessage'] === 'string' ? settings['endMessage'].slice(0, 120) : 'Thanks for watching!',
      preview: true,
      sections: enabled.map((key) => ({ key, title: titles[key], names: (examples[key] ?? []).map(([name, platform, count]) => ({ name, platform, ...(showGiftCounts && count ? { count } : {}) })) })),
      style: {
        autoRollOnShow: settings['autoRollOnShow'] !== false,
        loop: settings['loop'] === true,
        scrollSpeed: boundedPreviewInteger(settings['scrollSpeed'], 20, 300, 70),
        columns: boundedPreviewInteger(settings['columns'], 1, 4, 2),
        platformColors: settings['platformColors'] !== false,
        backgroundMode: previewEnum(settings['backgroundMode'], ['glass', 'solid', 'none'], 'none'),
        backgroundColor: previewColor(settings['backgroundColor'], '#0b0f17'),
        backgroundOpacity: typeof settings['backgroundOpacity'] === 'number' ? settings['backgroundOpacity'] : 0.72,
        accentColor: previewColor(settings['accentColor'], '#7ff5cc'),
        textColor: previewColor(settings['textColor'], '#ffffff'),
        fontFamily: previewEnum(settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
        fontSize: boundedPreviewInteger(settings['fontSize'], 18, 96, 38),
      },
    };
  }
  if (addOn.moduleId === 'thsv.polls-predictions') {
    const settings = addOn.settings;
    const closesAt = new Date(Date.now() + 95_000).toISOString();
    const choices = (values: ReadonlyArray<readonly [string, number, string?]>): Array<Record<string, string | number>> => {
      const total = values.reduce((sum, [, count]) => sum + count, 0);
      return values.map(([title, count, color]) => ({ title, count, percentage: Math.round(count / total * 1000) / 10, ...(color === undefined ? {} : { color }) }));
    };
    const cards = [
      { key: 'poll:twitch:preview', kind: 'poll', platform: 'twitch', phase: 'open', title: 'Which game should we play next?', choices: choices([['Cozy farming', 42], ['Spooky horror', 31], ['Puzzle night', 17]]), total: 90, winners: [], closesAt },
      { key: 'prediction:twitch:preview', kind: 'prediction', platform: 'twitch', phase: 'resolved', title: 'Will we beat the boss first try?', choices: choices([['Yes, easy', 12_500, 'blue'], ['No chance', 8_200, 'pink']]), total: 20_700, winners: [0] },
      { key: 'poll:youtube:preview', kind: 'poll', platform: 'youtube', phase: 'ended', title: 'Best snack for stream?', choices: choices([['Popcorn', 64], ['Cookies', 51]]), total: 115, winners: [0] },
    ];
    return {
      preview: true,
      cards: cards.slice(0, boundedPreviewInteger(settings['maximumCards'], 1, 3, 2)),
      style: {
        showPercentages: settings['showPercentages'] !== false, showCounts: settings['showCounts'] !== false, showTimer: settings['showTimer'] !== false,
        votesLabel: previewText(settings['votesLabel'], 'votes').slice(0, 20), pointsLabel: previewText(settings['pointsLabel'], 'points').slice(0, 20),
        playSounds: false, soundVolume: 0, position: previewEnum(settings['position'], ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'top-right'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.village-roll-call') {
    return {
      cardKind: 'village-roll-call', mode: 'preview', headline: 'Roll Call',
      subtitle: 'Monthly check-in leaderboard', monthLabel: 'CURRENT SEASON',
      leaders: [
        { rank: 1, displayName: 'Example Viewer', count: 31 },
        { rank: 2, displayName: 'CozySloth', count: 29 },
        { rank: 3, displayName: 'Early Bird', count: 27 },
        { rank: 4, displayName: 'Night Owl', count: 24 },
        { rank: 5, displayName: 'Night Wanderer', count: 21 },
      ],
      title: 'VILLAGE ROLL CALL • PREVIEW',
      text: '1. Example Viewer (7) • 2. CozySloth (5) • 3. Early Bird (4)',
      durationMs: boundedPreviewInteger(addOn.settings['cardSeconds'], 5, 3_600, 20) * 1_000,
      preview: true,
    };
  }
  if (addOn.moduleId === 'thsv.village-polls') {
    return {
      cardKind: 'village-polls', state: 'open', question: 'Which cozy community activity should we choose for the next village night?',
      totalVotes: 42, openedAt: new Date().toISOString(), closesAt: new Date(Date.now() + 90_000).toISOString(), winnerIndexes: [], preview: true,
      options: [
        { index: 1, label: 'Community game night', votes: 16, percentage: 38, platforms: { twitch: 7, youtube: 4, kick: 3, tiktok: 2 } },
        { index: 2, label: 'Movie watch-along', votes: 11, percentage: 26, platforms: { twitch: 4, youtube: 3, kick: 2, tiktok: 2 } },
        { index: 3, label: 'Creative build challenge', votes: 8, percentage: 19, platforms: { twitch: 3, youtube: 2, kick: 2, tiktok: 1 } },
        { index: 4, label: 'Chill story night', votes: 7, percentage: 17, platforms: { twitch: 2, youtube: 2, kick: 1, tiktok: 2 } },
      ],
      durationMs: boundedPreviewInteger(addOn.settings['resultSeconds'], 5, 60, 12) * 1_000,
      style: {
        layout: previewEnum(addOn.settings['layout'], ['compact', 'full'], 'compact'),
        showPercentages: addOn.settings['showPercentages'] !== false, showVoteCounts: addOn.settings['showVoteCounts'] !== false,
        showTimer: addOn.settings['showTimer'] !== false, showPlatformBreakdown: addOn.settings['showPlatformBreakdown'] === true,
        transition: previewEnum(addOn.settings['transition'], ['slide', 'fade', 'pop'], 'slide'),
        backgroundColor: previewColor(addOn.settings['backgroundColor'], '#111923'),
        backgroundOpacity: typeof addOn.settings['backgroundOpacity'] === 'number' ? Math.max(0.2, Math.min(0.95, addOn.settings['backgroundOpacity'])) : 0.72,
        accentColor: previewColor(addOn.settings['accentColor'], '#7ff5cc'), textColor: previewColor(addOn.settings['textColor'], '#ffffff'),
      },
    };
  }
  if (addOn.moduleId === 'thsv.chat-play-pack' && previewMode === 'trivia') return {
    cardKind: 'chat-play-game', gameKind: 'trivia', gameName: 'Trivia',
    prompt: 'Which planet is known as the Red Planet?', choices: ['Venus', 'Mars', 'Jupiter', 'Mercury'],
    instruction: 'Answer with !answer', durationMs: 60_000, presentationMode: 'single', preview: true,
  };
  if (addOn.moduleId === 'thsv.chat-play-pack' && previewMode === 'unscramble') return {
    cardKind: 'chat-play-game', gameKind: 'unscramble', gameName: 'Unscramble',
    prompt: 'EGVILAL', hint: 'A small community or settlement', instruction: 'Answer with !answer',
    durationMs: 60_000, presentationMode: 'single', preview: true,
  };
  if (addOn.moduleId === 'thsv.chat-play-pack' && previewMode === 'duel') return {
    cardKind: 'chat-play-game', gameKind: 'duel', gameName: 'Viewer Duel',
    challenger: 'Example Viewer', opponent: 'CozySloth', instruction: 'Use !accept or !decline',
    durationMs: 60_000, presentationMode: 'single', preview: true,
  };
  if (addOn.moduleId === 'thsv.chat-play-pack') return {
    cardKind: 'chat-play-winner', gameName: 'Viewer Duel', points: 50,
    winner: { displayName: 'Example Viewer With A Long Display Name', platform: 'twitch', avatarUrl: '' },
    durationMs: 60_000, presentationMode: 'single', preview: true,
  };
  // Goal Bars: the saved goals with example progress split into platform colours.
  if (addOn.moduleId === 'thsv.goal-bars') {
    const fallbackLabels = ['Followers', 'Subs', 'Tips'];
    const examples = [[{ platform: 'twitch', value: 41 }, { platform: 'youtube', value: 18 }, { platform: 'kick', value: 9 }], [{ platform: 'twitch', value: 11 }, { platform: 'youtube', value: 4 }], [{ platform: 'tips', value: 35 }]];
    const goals = [1, 2, 3].filter((index) => addOn.settings[`goal${String(index)}Enabled`] !== undefined ? addOn.settings[`goal${String(index)}Enabled`] === true : index <= 2).map((index) => {
      const start = boundedPreviewInteger(addOn.settings[`goal${String(index)}Start`], 0, 1_000_000_000, 0);
      const segments = examples[index - 1] ?? [];
      const current = start + segments.reduce((total, segment) => total + segment.value, 0);
      const target = Math.max(current + 1, boundedPreviewInteger(addOn.settings[`goal${String(index)}Target`], 1, 1_000_000_000, [100, 25, 100][index - 1] ?? 100));
      return { index, label: previewText(addOn.settings[`goal${String(index)}Label`], fallbackLabels[index - 1] ?? 'Goal'), title: previewText(addOn.settings[`goal${String(index)}Title`], ''), current, target, start, segments, lastContributor: addOn.settings['showLastContributor'] === false ? '' : 'Example Viewer', lastPlatform: 'twitch' };
    });
    return { title: previewText(addOn.settings['overlayTitle'], 'Goals'), goals, preview: true };
  }
  // Streamer Punishments: the tracker panel with the saved exercises and an example owed count.
  if (addOn.moduleId === 'thsv.streamer-punishments' && previewMode === 'countdown') {
    const exercise = (Array.isArray(addOn.settings['exercises']) ? addOn.settings['exercises'] : ['Pushups | 10 | 250 |'])
      .map((line) => typeof line === 'string' ? line.split('|')[0]?.trim() ?? '' : '').find(Boolean) ?? 'Pushups';
    const graceSeconds = boundedPreviewInteger(addOn.settings['graceSeconds'], 5, 600, 30);
    const size = previewEnum(addOn.settings['countdownSize'], ['small', 'medium', 'large'], 'small');
    return {
      label: `10 ${exercise.toUpperCase()} IN`, remainingSeconds: graceSeconds, maximumSeconds: graceSeconds, running: true, live: true, livePlatforms: ['twitch'],
      contextText: 'from Example Viewer', warning: true, critical: false, lastReason: 'punishment grace', badgeText: 'PUNISHMENT', preview: true, templatePreview: true,
      ...(size === 'large' ? {} : { variant: 'compact', size, position: previewEnum(addOn.settings['countdownPosition'], ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'], 'top-right') }),
    };
  }
  if (addOn.moduleId === 'thsv.streamer-punishments') {
    const exercises = (Array.isArray(addOn.settings['exercises']) ? addOn.settings['exercises'] : ['Pushups | 10 | 250 |', 'Situps | 15 | 200 |', 'Squats | 15 | 200 |'])
      .map((line) => typeof line === 'string' ? line.split('|')[0]?.trim() ?? '' : '').filter(Boolean).slice(0, 6);
    const rows = exercises.map((name, index) => ({ name, owed: index === 0 ? 20 : index === 2 ? 15 : 0, month: [140, 60, 95, 30, 20, 10][index] ?? 0 }));
    if (addOn.settings['beanEnabled'] === true) rows.push({ name: 'Beans', owed: 1, month: 4 });
    return { visible: true, title: 'PUNISHMENTS', monthLabel: new Date().toLocaleString('en-US', { month: 'long' }).toUpperCase(), rows, now: rows[0] ? `NOW: 10 ${rows[0].name.toUpperCase()}` : '', position: previewEnum(addOn.settings['trackerPosition'], ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'bottom-left'), preview: true };
  }
  if (addOn.moduleId === 'thsv.magic-eight-ball') {
    const answers = Array.isArray(addOn.settings['answers']) ? addOn.settings['answers'].filter((answer): answer is string => typeof answer === 'string' && answer.trim() !== '') : [];
    return { title: `🎱 ${previewText(addOn.settings['overlayTitle'], 'Magic 8-Ball')}`, text: `Example Viewer: Will we win this round?\n${answers[0]?.trim() ?? 'Outlook good.'}`, platform: 'twitch', durationMs: boundedPreviewInteger(addOn.settings['overlaySeconds'], 3, 60, 8) * 1_000, presentationMode: 'single', preview: true };
  }
  // Translate: the bilingual caption card (the streamer's words, then each translation).
  if (addOn.moduleId === 'thsv.user-translate') return {
    cardKind: 'bilingual-caption', title: '', text: 'Welcome in, everyone!\n¡Bienvenidos a todos!',
    lines: [{ kind: 'original', language: 'en', text: 'Welcome in, everyone! Grab a snack and get comfy.' }, { kind: 'translation', language: 'es', text: '¡Bienvenidos a todos! Tomen un bocadillo y pónganse cómodos.' }],
    durationMs: 12_000, presentationMode: 'single', preview: true,
    style: { backgroundMode: 'solid', backgroundColor: '#000000', backgroundOpacity: 0.72, accentColor: '#ffd84d', textColor: '#ffffff', fontFamily: 'broadcast' },
  };
  if (addOn.moduleId !== 'thsv.viewer-spotlight') return { title: addOn.name, text: 'Overlay connection and scoped publication are working.', durationMs: 5_000, preview: true };
  const settings = addOn.settings;
  const fields: string[] = [];
  const stats: Array<{ label: string; value: string }> = [];
  const addField = (label: string, value: string, legacy: string): void => { stats.push({ label, value }); fields.push(legacy); };
  if (settings['showPoints'] !== false) addField('Points', '2,450', '2,450 points');
  if (settings['showLevel'] !== false) addField('Level', '25', 'Level 25');
  if (settings['showLatestAchievement'] !== false) addField('Achievement', 'Community Supporter', 'Community Supporter');
  if (settings['showObservedSessions'] === true) addField('Sessions', '14', '14 observed sessions');
  if (settings['showObservedMessages'] === true) addField('Messages', '328', '328 observed messages');
  if (settings['showObservedCommands'] === true) addField('Commands', '41', '41 observed commands');
  if (settings['showEngagementScore'] === true) addField('Engagement', '512', '512 engagement score');
  if (settings['showSeasonRank'] === true) addField('Monthly Rank', '#3 of 24', '#3 of 24 this month');
  const platform = settings['showPlatformBadge'] === false ? '' : ' • Twitch';
  return {
    cardKind: 'viewer-spotlight',
    platform: 'twitch',
    title: `Preview Viewer${platform}`,
    text: fields.join(' • ') || 'Viewer card preview',
    front: {
      displayName: 'Preview Viewer', platformLabel: settings['showPlatformBadge'] === false ? '' : 'Twitch',
    },
    stats,
    durationMs: boundedPreviewInteger(settings['durationSeconds'], 3, 60, 10) * 1_000,
    presentationMode: previewEnum(settings['displayMode'], ['single', 'fade-carousel', 'credits-scroll'], 'single'),
    preview: true,
    style: {
      backgroundMode: previewEnum(settings['backgroundMode'], ['glass', 'solid', 'none'], 'glass'),
      backgroundColor: previewColor(settings['backgroundColor'], '#140d1f'),
      backgroundOpacity: typeof settings['backgroundOpacity'] === 'number' && Number.isFinite(settings['backgroundOpacity']) ? Math.max(0, Math.min(1, settings['backgroundOpacity'])) : 0.94,
      accentColor: previewColor(settings['accentColor'], '#7ff5cc'),
      textColor: previewColor(settings['textColor'], '#ffffff'),
      fontFamily: previewEnum(settings['fontFamily'], ['broadcast', 'display', 'serif', 'mono'], 'broadcast'),
    },
  };
}

function previewText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? Array.from(value.trim()).slice(0, 80).join('') : fallback;
}

function boundedPreviewInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return Number.isSafeInteger(value) ? Math.max(minimum, Math.min(maximum, value as number)) : fallback;
}

function previewColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value) ? value : fallback;
}

function previewEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && allowed.includes(value as T) ? value as T : fallback;
}

/** The last few automatic restarts the tray recorded, newest first. */
async function recentAutoRestarts(path: string): Promise<readonly { readonly at: string; readonly reason: string }[]> {
  let text: string;
  try { text = await readFile(path, 'utf8'); } catch { return []; }
  return text.split(/\r?\n/u).slice(-200).flatMap((line) => {
    try {
      const value = JSON.parse(line) as Record<string, unknown>;
      return typeof value['at'] === 'string' && !Number.isNaN(Date.parse(value['at'])) && typeof value['reason'] === 'string' ? [{ at: value['at'], reason: value['reason'].slice(0, 40) }] : [];
    } catch { return []; }
  }).reverse().slice(0, 5);
}

const REHEARSAL_STEP_MS = 3_000;
// Dress rehearsal: two typical alerts per platform, of which only the creator's own platforms are shown.
const DRESS_REHEARSAL_ALERTS: readonly (readonly [string, string])[] = [
  ['twitch', 'follow'], ['twitch', 'subscription'], ['youtube', 'membership'], ['youtube', 'super-chat'], ['kick', 'follow'], ['kick', 'gift-subscription'],
  ['tiktok', 'follow'], ['tiktok', 'gift'], ['facebook', 'milestone'],
];
const REHEARSAL_ALERTS: readonly (readonly [string, string])[] = [['twitch', 'follow'], ['twitch', 'subscription'], ['twitch', 'raid'], ['twitch', 'cheer'], ['youtube', 'super-chat'], ['kick', 'gift-subscription']];

function isValidPlatformAlertType(platform: string, alertType: string): boolean {
  if (!(ALERT_PLATFORM_VALUES as readonly string[]).includes(platform)) return false;
  return (PLATFORM_ALERT_TYPES[platform as (typeof ALERT_PLATFORM_VALUES)[number]] as readonly string[]).includes(alertType);
}

function buildChatPreview(platform: string): NormalizedEvent {
  return buildNormalizedEvent({ eventType: 'chat.message', platform, adapter: 'wizard-preview', sourceEventName: 'Overlay test chat sample', sourceEventId: `wizard-${randomUUID()}`, channel: { name: 'Preview Channel' }, user: { name: 'preview_viewer', displayName: 'Preview Villager', actorType: 'human', roles: ['viewer'] }, payload: { message: 'Welcome to the village! This is a local overlay test.' }, simulated: true });
}

/** A test alert. `amount` (from a variant alert's Test button) sets the number the variant matches on. */
function buildAlertPreview(platform: string, alertType: string, amount?: number): NormalizedEvent {
  const eventTypes: Readonly<Record<string, string>> = {
    follow: 'channel.follow', subscription: 'channel.subscription', membership: 'channel.membership',
    'gift-subscription': 'channel.gift-subscription', gift: 'engagement.gift', donation: 'engagement.donation',
    cheer: 'engagement.cheer', 'super-chat': 'engagement.super-chat', raid: 'channel.raid', milestone: 'engagement.milestone',
  };
  const payloads: Readonly<Record<string, Readonly<Record<string, string | number>>>> = {
    follow: {}, subscription: { tier: 'Tier 1', message: 'Simulated subscription alert' }, membership: { tier: 'Member' },
    'gift-subscription': { tier: 'Tier 1', quantity: 5 }, gift: { itemName: 'Berry', quantity: 12 },
    donation: { amount: '5.00', currency: 'USD', message: 'Simulated support' }, cheer: { quantity: 100, message: 'Simulated cheer' },
    'super-chat': { amount: '5.00', currency: 'USD', message: 'Simulated Super Chat' }, raid: { quantity: 25 },
    milestone: { metric: 'followers', value: 1000 },
  };
  return buildNormalizedEvent({
    eventType: eventTypes[alertType] ?? 'engagement.milestone', platform,
    adapter: 'wizard-preview', sourceEventName: `Wizard ${platform} ${alertType} preview`, sourceEventId: `wizard-${randomUUID()}`,
    channel: { name: 'Preview Channel' }, ...(alertType === 'milestone' ? {} : { user: { name: 'preview_viewer', displayName: 'Preview Viewer', actorType: 'human' as const, roles: [] } }),
    payload: { ...(payloads[alertType] ?? {}), ...(amount === undefined ? {} : previewAmountPayload(alertType, amount)) }, simulated: true,
  });
}

function previewAmountPayload(alertType: string, amount: number): Readonly<Record<string, string | number>> {
  const count = Math.max(1, Math.min(1_000_000, Math.round(amount)));
  switch (alertType) {
    case 'donation': case 'super-chat': return { amount: amount.toFixed(2) };
    case 'cheer': case 'gift': case 'gift-subscription': case 'raid': return { quantity: count };
    case 'milestone': return { value: Math.max(0, Math.round(amount)) };
    case 'subscription': case 'membership': return { months: count };
    default: return {};
  }
}

const WIZARD_ASSETS: Readonly<Record<string, { readonly file: string; readonly contentType: string }>> = {
  '/wizard': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/wizard/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/wizard/app.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/addons.js': { file: 'addons.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/setup-checklist.js': { file: 'setup-checklist.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/your-data.js': { file: 'your-data.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/ui-refresh.js': { file: 'ui-refresh.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/wizard/emote-preview.svg': { file: 'emote-preview.svg', contentType: 'image/svg+xml; charset=utf-8' },
  '/wizard/streambridge-logo.svg': { file: 'streambridge-logo.svg', contentType: 'image/svg+xml; charset=utf-8' },
  '/wizard/stream-info-tools.js': { file: 'stream-info-tools.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/bug-report.js': { file: 'bug-report.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/i18n.js': { file: 'i18n.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/page-theme.js': { file: 'page-theme.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/dialog.js': { file: 'dialog.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/button-tones.js': { file: 'button-tones.js', contentType: 'text/javascript; charset=utf-8' },
  // One word list per Wizard language; English needs none.
  ...Object.fromEntries(['es', 'de', 'fr', 'it', 'pt-BR', 'ja', 'ko', 'zh-CN'].map((code) => [`/wizard/i18n/${code}.js`, { file: `i18n/${code}.js`, contentType: 'text/javascript; charset=utf-8' }])),
  '/wizard/stream-info': { file: 'stream-info.html', contentType: 'text/html; charset=utf-8' },
  '/wizard/stream-info.js': { file: 'stream-info.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/stream-info.css': { file: 'stream-info.css', contentType: 'text/css; charset=utf-8' },
  '/wizard/jukebox': { file: 'jukebox-remote.html', contentType: 'text/html; charset=utf-8' },
  '/wizard/jukebox-remote.js': { file: 'jukebox-remote.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/jukebox-remote.css': { file: 'jukebox-remote.css', contentType: 'text/css; charset=utf-8' },
  '/wizard/panel': { file: 'control-panel.html', contentType: 'text/html; charset=utf-8' },
  '/wizard/control-panel.js': { file: 'control-panel.js', contentType: 'text/javascript; charset=utf-8' },
  '/wizard/control-panel.css': { file: 'control-panel.css', contentType: 'text/css; charset=utf-8' },
};

const OVERLAY_ASSETS: Readonly<Record<string, { readonly file: string; readonly contentType: string }>> = {
  '/overlay': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/chat': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/chat/dock': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/alerts': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/captions': { file: 'captions.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/captions.js': { file: 'captions.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/captions.css': { file: 'captions.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/theme.js': { file: 'overlay-theme.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/theme.css': { file: 'overlay-theme.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/frame.js': { file: 'overlay-frame.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/clip-window': { file: 'clip-window.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/clip-window.js': { file: 'clip-window.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/emote-wall': { file: 'emote-wall.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/emote-wall.js': { file: 'emote-wall.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/emote-wall.css': { file: 'emote-wall.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/viewers': { file: 'viewers.html', contentType: 'text/html; charset=utf-8' },
  '/overlay/viewers.js': { file: 'viewers.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/viewers.css': { file: 'viewers.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/app.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-0.9.5.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-0.9.6.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-0.9.8.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-0.9.9.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.0.0.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.1.0.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.2.1.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.3.1.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.1.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.2.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.3.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.4.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.5.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.6.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.7.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.4.8.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.5.0.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.5.1.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/app-1.5.2.js': { file: 'app.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/alert-queue-1.2.2.js': { file: 'alert-queue.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/alert-queue-1.2.3.js': { file: 'alert-queue.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/alert-queue-1.2.4.js': { file: 'alert-queue.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/alert-queue-1.2.5.js': { file: 'alert-queue.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-0.9.8.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-0.9.9.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.0.0.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.1.0.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.2.1.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.3.1.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.3.3.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.3.4.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.3.5.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/worker-1.3.6.js': { file: 'worker.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-0.9.5.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-0.9.6.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-0.9.8.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-0.9.9.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.0.0.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.1.0.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.1.1.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.2.1.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.1.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.2.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.3.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.4.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.5.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.6.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.3.7.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.4.0.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.4.1.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.4.2.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.4.3.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/styles-1.4.4.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/addons/host.js': { file: 'addon-host.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/addons/host.css': { file: 'addon-host.css', contentType: 'text/css; charset=utf-8' },
  '/overlay/addons/critters.js': { file: 'critters.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/addons/critter-stage.js': { file: 'critter-stage.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/addons/snap.js': { file: 'snap.js', contentType: 'text/javascript; charset=utf-8' },
  '/overlay/combined.js': { file: 'combined.js', contentType: 'text/javascript; charset=utf-8' },
};

const CRITTER_STAGE_FILE = /^\/overlay\/addons\/critter-stage\/(?:stage\.json|[a-z]{1,30}(?:-[a-z]{1,10})?\.webm)$/u;

interface RequestBody { readonly text: string; readonly bytes: number; }

function wizardTabLease(request: IncomingMessage): string {
  const value = request.headers['x-thsv-wizard-tab'];
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value) ? value.toLowerCase() : '';
}

async function readBody(request: IncomingMessage, maximumBytes: number): Promise<RequestBody> {
  const contentEncoding = (request.headers['content-encoding'] ?? 'identity').trim().toLowerCase();
  if (contentEncoding !== '' && contentEncoding !== 'identity') throw new UnsupportedContentEncodingError('Compressed request bodies are not accepted; send identity-encoded JSON.');
  const length = Number(request.headers['content-length'] ?? 0);
  if (Number.isFinite(length) && length > maximumBytes) throw new PayloadTooLargeError(`Payload exceeds ${String(maximumBytes)} bytes`);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    total += buffer.length;
    if (total > maximumBytes) throw new PayloadTooLargeError(`Payload exceeds ${String(maximumBytes)} bytes`);
    chunks.push(buffer);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), bytes: total };
}

const MAX_OVERLAY_ASSET_BYTES = 2_000_000;
const MAX_OVERLAY_VIDEO_ASSET_BYTES = 5_000_000;
const MAX_ALERT_VARIANT_VIDEO_ASSET_BYTES = 60_000_000;
// Base64 adds a third, plus the JSON around it.
const MAX_ALERT_VARIANT_VIDEO_PAYLOAD_BYTES = 81_000_000;
const MAX_OVERLAY_ASSET_FILES = 300;
// Room for several full-length variant alert videos next to card backgrounds and sounds.
const MAX_OVERLAY_ASSET_TOTAL_BYTES = 500_000_000;
let overlayAssetWriteChain: Promise<void> = Promise.resolve();

async function storeOverlayAsset(encoded: string, contentType: string, extension: string, directory: string, maxBytes: number = MAX_OVERLAY_ASSET_BYTES): Promise<{ filename: string; bytes: Buffer }> {
  if (encoded.length > Math.ceil(maxBytes / 3) * 4 || !isCanonicalBase64(encoded)) throw new OverlayAssetError('Overlay asset data is not valid canonical base64.');
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > maxBytes) throw new OverlayAssetError(`Overlay assets must be between 1 byte and ${String(Math.round(maxBytes / 1_000_000))} MB.`);
  if (!matchesDeclaredAssetType(bytes, contentType)) throw new OverlayAssetError('Overlay asset content does not match its declared media type.');
  const filename = `${createHash('sha256').update(bytes).digest('hex')}.${extension}`;
  let release!: () => void;
  const previous = overlayAssetWriteChain;
  overlayAssetWriteChain = new Promise<void>((resolveWrite) => { release = resolveWrite; });
  await previous;
  try {
    await mkdir(directory, { recursive: true });
    const target = join(directory, filename);
    try { await stat(target); return { filename, bytes }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const entries = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isFile() && /^[a-f0-9]{64}\.(?:mp3|wav|ogg|png|jpg|webp|gif|mp4|webm)$/u.test(entry.name));
    if (entries.length >= MAX_OVERLAY_ASSET_FILES) throw new OverlayAssetError(`Overlay asset storage is limited to ${String(MAX_OVERLAY_ASSET_FILES)} files.`);
    const sizes = await Promise.all(entries.map(async (entry) => (await stat(join(directory, entry.name))).size));
    if (sizes.reduce((sum, size) => sum + size, 0) + bytes.length > MAX_OVERLAY_ASSET_TOTAL_BYTES) throw new OverlayAssetError(`Overlay asset storage is limited to ${String(MAX_OVERLAY_ASSET_TOTAL_BYTES / 1_000_000)} MB.`);
    await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
    return { filename, bytes };
  } finally { release(); }
}

function isCanonicalBase64(value: string): boolean {
  // A flat character check: the grouped pattern this replaced overflowed the stack on files of a few MB.
  return value.length > 0 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/u.test(value);
}

function matchesDeclaredAssetType(bytes: Buffer, contentType: string): boolean {
  if (contentType === 'image/png') return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === 'image/webp') return bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (contentType === 'image/gif') return bytes.length >= 6 && bytes.subarray(0, 4).toString('ascii') === 'GIF8' && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
  if (contentType === 'video/mp4') return bytes.length >= 8 && bytes.subarray(4, 8).toString('ascii') === 'ftyp';
  if (contentType === 'video/webm') return bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (contentType === 'audio/wav' || contentType === 'audio/x-wav') return bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WAVE';
  if (contentType === 'audio/ogg') return bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'OggS';
  if (contentType === 'audio/mpeg') return bytes.length >= 3 && (bytes.subarray(0, 3).toString('ascii') === 'ID3' || (bytes[0] === 0xff && (bytes[1] ?? 0) >= 0xe0));
  return false;
}

function isValidationError(error: unknown): boolean {
  return error !== null && typeof error === 'object' && (error as Record<string, unknown>)['name'] === 'ZodError';
}

function isSameOriginUrl(origin: string, host: string | undefined): boolean {
  if (host === undefined) return false;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && url.host === host && url.username.length === 0 && url.password.length === 0;
  } catch { return false; }
}

/** The optional JSON body of the overlay tools ({"app": "sprigcast"}); an empty or broken body means no choice. */
function overlayToolBody(text: string): unknown { try { return text.trim() === '' ? {} : JSON.parse(text) as unknown; } catch { return {}; } }
