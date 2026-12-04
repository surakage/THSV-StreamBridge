import type { NormalizedEvent } from '../../schemas/event.js';
import { z } from 'zod';
import { CORE_CONTRACT_VERSION } from '../contracts/v2/common.js';
import { moduleManifestV2Schema, type ModuleManifestV2 } from '../contracts/v2/module-manifest.js';
import type { ModuleHealthStatusV2 } from '../contracts/v2/health.js';
import type { Logger } from '../services/logger.js';
import type { ChatGuardAdminRequestV1, ChatGuardAdminResultV1, CommunityAnalyticsAdminRequestV1, ControlPanelRequestV1, ControlPanelResultV1, CommunityAnalyticsAdminResultV1, FollowerPulseAdminRequestV1, FollowerPulseAdminResultV1, ModuleRuntimeContextV2, QuoteVaultAdminRequestV1, QuoteVaultAdminResultV1, ViewerFoundationAdminRequestV1, ViewerFoundationAdminResultV1, ViewerSpotlightAdminRequestV1, ViewerSpotlightAdminResultV1, VillageDrawAdminRequestV1, VillageDrawAdminResultV1, VillageJukeboxAdminRequestV1, VillageJukeboxAdminResultV1 } from '../contracts/v2/addon-capability.js';
import { AddOnCapabilityBroker, type ModuleCapabilityGrant } from './addon-capability-broker.js';
import { isIgnoredBotAction } from './automated-senders.js';

export interface FrameworkModule {
  readonly manifest: ModuleManifestV2;
  readonly required: boolean;
  /** Assigned by the verified package loader. Add-on code cannot expand this grant. */
  readonly capabilityGrant?: ModuleCapabilityGrant;
  /** The add-on's own creator-saved settings, validated against its configurationSchema with defaults applied. Assigned by the loader; not settable by add-on code. */
  readonly settings?: Readonly<Record<string, unknown>>;
  start?(context: ModuleRuntimeContextV2): Promise<void>;
  stop?(context: ModuleRuntimeContextV2): Promise<void>;
  onEvent?(event: NormalizedEvent, context: ModuleRuntimeContextV2): Promise<void>;
  /** Host-invoked only for the verified Chat Guard module before local chat presentation. */
  inspectChatDisplay?(event: NormalizedEvent, context: ModuleRuntimeContextV2): Promise<boolean>;
  /** Host-only administration; never exposed through ModuleRuntimeContextV2. */
  administerCommunityAnalytics?(request: CommunityAnalyticsAdminRequestV1, context: ModuleRuntimeContextV2): Promise<CommunityAnalyticsAdminResultV1>;
  administerQuoteVault?(request: QuoteVaultAdminRequestV1, context: ModuleRuntimeContextV2): Promise<QuoteVaultAdminResultV1>;
  administerViewerSpotlight?(request: ViewerSpotlightAdminRequestV1, context: ModuleRuntimeContextV2): Promise<ViewerSpotlightAdminResultV1>;
  administerChatGuard?(request: ChatGuardAdminRequestV1, context: ModuleRuntimeContextV2): Promise<ChatGuardAdminResultV1>;
  administerVillageDraw?(request: VillageDrawAdminRequestV1, context: ModuleRuntimeContextV2): Promise<VillageDrawAdminResultV1>;
  administerVillageJukebox?(request: VillageJukeboxAdminRequestV1, context: ModuleRuntimeContextV2): Promise<VillageJukeboxAdminResultV1>;
  administerFollowerPulse?(request: FollowerPulseAdminRequestV1, context: ModuleRuntimeContextV2): Promise<FollowerPulseAdminResultV1>;
  /** Host-only Control Panel hook: the add-on's live status, or one creator action. */
  controlPanel?(request: ControlPanelRequestV1, context: ModuleRuntimeContextV2): Promise<ControlPanelResultV1>;
}

interface ModuleRuntimeState {
  module: FrameworkModule;
  readonly context: ModuleRuntimeContextV2;
  status: 'stopped' | 'healthy' | 'failed';
  message: string | undefined;
}

export interface CommandDirectoryModuleSource {
  readonly moduleId: string;
  readonly moduleName: string;
  readonly status: 'stopped' | 'healthy' | 'failed';
  readonly commandsProvided: ModuleManifestV2['commandsProvided'];
  /** Kept inside the host. Consumers must read only explicitly allowlisted keys. */
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface RunningModuleSnapshot {
  readonly moduleId: string;
  readonly status: 'stopped' | 'healthy' | 'failed';
  readonly settings: Readonly<Record<string, unknown>>;
  readonly approvedActionIds: readonly string[];
}

/** A module that takes at least this long to stop is named in the log. */
const SLOW_MODULE_STOP_MS = 500;

export class ModuleRegistry {
  private readonly states = new Map<string, ModuleRuntimeState>();
  private readonly order: readonly string[];

  private readonly broker: AddOnCapabilityBroker;

  public constructor(modules: readonly FrameworkModule[], private readonly logger: Logger, private readonly optionalModuleTimeoutMs = 5_000, broker?: AddOnCapabilityBroker) {
    this.broker = broker ?? new AddOnCapabilityBroker(logger, 'data/addons/.state');
    for (const module of modules) {
      const manifest = moduleManifestV2Schema.parse(module.manifest);
      if (this.states.has(manifest.moduleId)) throw new Error(`Module ${manifest.moduleId} is registered more than once.`);
      if (module.capabilityGrant !== undefined && module.capabilityGrant.moduleId !== manifest.moduleId) throw new Error(`Capability grant for ${module.capabilityGrant.moduleId} cannot be assigned to ${manifest.moduleId}.`);
      const normalized = { ...module, manifest };
      const context = this.broker.contextFor(normalized.capabilityGrant ?? { moduleId: manifest.moduleId, permissions: [], approvedActionIds: [] }, normalized.settings ?? {}, manifest.dependencies);
      this.states.set(manifest.moduleId, { module: normalized, context, status: 'stopped', message: undefined });
    }
    this.order = resolveModuleOrder(this.states);
  }

  public async start(): Promise<void> {
    for (const moduleId of this.order) {
      const state = this.states.get(moduleId);
      if (state === undefined) continue;
      const unavailableDependency = state.module.manifest.dependencies.find((dependency) => this.states.get(dependency)?.status !== 'healthy');
      if (unavailableDependency !== undefined) {
        state.status = 'failed';
        state.message = `Dependency ${unavailableDependency} is unavailable.`;
        this.logger.error('Framework module dependency is unavailable', { moduleId, dependency: unavailableDependency });
        continue;
      }
      try {
        await this.runWithIsolation(state.module, 'start', state.module.start === undefined ? undefined : () => state.module.start?.(state.context));
        state.status = 'healthy';
        state.message = undefined;
        this.logger.info('Framework module started', { moduleId, version: state.module.manifest.version });
      } catch (error) {
        state.status = 'failed';
        state.message = error instanceof Error ? error.message : String(error);
        await this.cleanupFailedModule(state, 'startup failure');
        this.logger.error('Framework module failed to start; other modules remain active', { moduleId, required: state.module.required, error });
      }
    }
  }

  public async stop(): Promise<void> {
    for (const moduleId of [...this.order].reverse()) {
      const state = this.states.get(moduleId);
      if (state === undefined || state.status === 'stopped') continue;
      if (state.status === 'healthy') {
        const began = Date.now();
        try { await this.runWithIsolation(state.module, 'stop', state.module.stop === undefined ? undefined : () => state.module.stop?.(state.context)); }
        catch (error) { this.logger.warn('Framework module stop failed', { moduleId, error }); }
        // Modules stop one after another, so one slow module delays every restart and update. Name it.
        const elapsedMs = Date.now() - began;
        if (elapsedMs >= SLOW_MODULE_STOP_MS) this.logger.warn('Framework module was slow to stop', { moduleId, elapsedMs });
      }
      this.broker.cleanup(moduleId);
      state.status = 'stopped';
      state.message = undefined;
    }
  }

  public async publish(event: NormalizedEvent, blockedModuleIds: ReadonlySet<string> = new Set()): Promise<void> {
    const commandTarget = event.eventType === 'command.received' && typeof event.payload['targetModuleId'] === 'string'
      ? event.payload['targetModuleId']
      : undefined;
    this.broker.observeEvent(event);
    if (isIgnoredBotAction(event)) return;
    for (const moduleId of this.order) {
      if (blockedModuleIds.has(moduleId)) continue;
      const state = this.states.get(moduleId);
      if (state?.status !== 'healthy' || state.module.onEvent === undefined) continue;
      if (!state.module.manifest.eventSubscriptions.includes(event.eventType)) continue;
      if (!listensToPlatform(state.module.settings, event.platform)) continue;
      if (commandTarget !== undefined && state.module.manifest.commandsProvided.length > 0 && moduleId !== commandTarget) continue;
      try { await this.runWithIsolation(state.module, 'event handler', () => this.broker.runWithTrigger(event, () => state.module.onEvent?.(event, state.context))); }
      catch (error) {
        // A slow handler (for example a chat post that waits on several platforms) only delays this module; the work
        // still finishes in the background. Stopping the module for it would break it for the rest of the stream, so a
        // timeout is a warning. A handler that throws still stops the module as before.
        if (error instanceof ModuleTimeoutError) {
          this.logger.warn('Framework module event handler was slow; event delivery continued and the module keeps running', { moduleId, eventId: event.eventId, eventType: event.eventType, timeoutMs: this.optionalModuleTimeoutMs });
          continue;
        }
        state.status = 'failed';
        state.message = error instanceof Error ? error.message : String(error);
        await this.cleanupFailedModule(state, 'event-handler failure');
        this.logger.error('Framework module event handler failed; event delivery continues', { moduleId, eventId: event.eventId, eventType: event.eventType, required: state.module.required, error });
      }
    }
  }

  public async chatDisplayBlocked(event: NormalizedEvent, blockedModuleIds: ReadonlySet<string> = new Set()): Promise<boolean> {
    if (event.eventType !== 'chat.message' || blockedModuleIds.has('thsv.chat-guard')) return false;
    const state = this.states.get('thsv.chat-guard');
    if (state?.status !== 'healthy' || state.module.inspectChatDisplay === undefined) return false;
    try {
      return await withTimeout(state.module.inspectChatDisplay(event, state.context), this.optionalModuleTimeoutMs, 'Chat Guard display inspection');
    } catch (error) {
      this.logger.warn('Chat Guard display inspection failed; the event remains available to normal delivery', { eventId: event.eventId, error });
      return false;
    }
  }

  public ready(): boolean {
    return [...this.states.values()].every((state) => !state.module.required || state.status === 'healthy');
  }

  public readinessFailures(): readonly Readonly<{ moduleId: string; status: string; message: string }>[] {
    return this.order.flatMap((moduleId) => {
      const state = this.states.get(moduleId);
      if (state === undefined || !state.module.required || state.status === 'healthy') return [];
      return [{ moduleId, status: state.status, message: state.message ?? 'Required module is not healthy.' }];
    });
  }

  public statuses(): readonly ModuleHealthStatusV2[] {
    const checkedAt = new Date().toISOString();
    return this.order.map((moduleId) => {
      const state = this.states.get(moduleId);
      if (state === undefined) throw new Error(`Module state disappeared: ${moduleId}`);
      const status = state.status === 'failed' ? 'failed' : state.status;
      const failures = state.message === undefined ? [] : [{ checkId: `${moduleId}.runtime`, message: state.message }];
      return {
        contractVersion: CORE_CONTRACT_VERSION,
        moduleId,
        status,
        checkedAt,
        failures,
        ...(state.message === undefined ? {} : { message: state.message }),
      };
    });
  }

  /**
   * Returns host-owned module metadata for the effective command registry.
   * Settings remain in-process and are never serialized by the public directory;
   * the registry reads only its explicit command-name and enable-toggle keys.
   */
  public commandDirectorySources(): readonly CommandDirectoryModuleSource[] {
    return this.order.map((moduleId) => {
      const state = this.states.get(moduleId);
      if (state === undefined) throw new Error(`Module state disappeared: ${moduleId}`);
      return Object.freeze({
        moduleId,
        moduleName: state.module.manifest.name,
        status: state.status,
        commandsProvided: state.module.manifest.commandsProvided,
        settings: state.module.settings ?? Object.freeze({}),
      });
    });
  }

  /**
   * What one loaded add-on is running with right now: its health, the settings it loaded at start
   * and its live approved action IDs. Kept inside the host; callers read only the keys they need.
   */
  public runningModule(moduleId: string): RunningModuleSnapshot | undefined {
    const state = this.states.get(moduleId);
    if (state === undefined) return undefined;
    return Object.freeze({ moduleId, status: state.status, settings: state.module.settings ?? Object.freeze({}), approvedActionIds: this.broker.approvedActionIdsFor(moduleId) });
  }

  public capabilityDiagnostics(): Readonly<Record<string, unknown>> { return this.broker.diagnostics(); }

  /** Gives a running add-on new settings without a restart (the Control Panel's live edits). */
  public updateSettings(moduleId: string, settings: Readonly<Record<string, unknown>>): void {
    const state = this.states.get(moduleId);
    if (state?.status !== 'healthy') throw new Error('That extension is not running. Enable it and restart StreamBridge.');
    const frozen = Object.freeze({ ...settings });
    this.broker.updateSettings(moduleId, frozen);
    state.module = { ...state.module, settings: frozen };
  }

  /**
   * The Control Panel: an add-on's status, or one creator action. A button that maps to the add-on's existing
   * creator-control event is delivered straight to it; anything else goes to the add-on's own hook, if it has one.
   */
  public async controlPanel(moduleId: string, request: ControlPanelRequestV1, controlEvent?: NormalizedEvent): Promise<ControlPanelResultV1> {
    const parsed = controlPanelRequestSchema.parse(request) as ControlPanelRequestV1;
    const state = this.states.get(moduleId);
    if (state?.status !== 'healthy') throw new Error('That extension is not running. Enable it and restart StreamBridge.');
    if (parsed.operation === 'action' && controlEvent !== undefined) {
      if (state.module.onEvent === undefined || !state.module.manifest.eventSubscriptions.includes(controlEvent.eventType)) throw new Error('That extension has no controls here.');
      const onEvent = state.module.onEvent.bind(state.module);
      await withTimeout(this.broker.runWithTrigger(controlEvent, () => onEvent(controlEvent, state.context)), this.optionalModuleTimeoutMs, `${state.module.manifest.name} controls`);
      return Object.freeze({});
    }
    if (state.module.controlPanel !== undefined) {
      const result = await withTimeout(state.module.controlPanel(parsed, state.context), this.optionalModuleTimeoutMs, `${state.module.manifest.name} controls`);
      return Object.freeze(controlPanelResultSchema.parse(result));
    }
    if (parsed.operation !== 'action') return Object.freeze({});
    throw new Error('That extension has no controls here.');
  }

  public resetCoordination(resource?: string): Readonly<Record<string, unknown>> { return this.broker.resetCoordination(resource); }

  public administerViewerFoundation(request: ViewerFoundationAdminRequestV1): Promise<ViewerFoundationAdminResultV1> {
    return this.broker.administerViewerFoundation(request);
  }

  public async administerCommunityAnalytics(request: CommunityAnalyticsAdminRequestV1): Promise<CommunityAnalyticsAdminResultV1> {
    const parsed = communityAnalyticsAdminSchema.parse(request) as CommunityAnalyticsAdminRequestV1;
    const state = this.states.get('thsv.community-analytics');
    if (state?.status !== 'healthy' || state.module.administerCommunityAnalytics === undefined) throw new Error('Community Analytics is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerCommunityAnalytics(parsed, state.context), this.optionalModuleTimeoutMs, 'Community Analytics administration');
    return Object.freeze(communityAnalyticsAdminResultSchema.parse(result));
  }

  public async administerQuoteVault(request: QuoteVaultAdminRequestV1): Promise<QuoteVaultAdminResultV1> {
    const parsed = quoteVaultAdminSchema.parse(request) as QuoteVaultAdminRequestV1;
    const state = this.states.get('thsv.quote-vault');
    if (state?.status !== 'healthy' || state.module.administerQuoteVault === undefined) throw new Error('Quote Vault is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerQuoteVault(parsed, state.context), this.optionalModuleTimeoutMs, 'Quote Vault administration');
    return Object.freeze(quoteVaultAdminResultSchema.parse(result));
  }

  public async administerViewerSpotlight(request: ViewerSpotlightAdminRequestV1): Promise<ViewerSpotlightAdminResultV1> {
    const parsed = viewerSpotlightAdminSchema.parse(request) as ViewerSpotlightAdminRequestV1;
    const state = this.states.get('thsv.viewer-spotlight');
    if (state?.status !== 'healthy' || state.module.administerViewerSpotlight === undefined) throw new Error('Viewer Spotlight is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerViewerSpotlight(parsed, state.context), this.optionalModuleTimeoutMs, 'Viewer Spotlight administration');
    return Object.freeze(viewerSpotlightAdminResultSchema.parse(result));
  }

  public async administerChatGuard(request: ChatGuardAdminRequestV1): Promise<ChatGuardAdminResultV1> {
    const parsed = chatGuardAdminSchema.parse(request) as ChatGuardAdminRequestV1;
    const state = this.states.get('thsv.chat-guard');
    if (state?.status !== 'healthy' || state.module.administerChatGuard === undefined) throw new Error('Chat Guard is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerChatGuard(parsed, state.context), this.optionalModuleTimeoutMs, 'Chat Guard administration');
    return Object.freeze(chatGuardAdminResultSchema.parse(result));
  }

  public async administerVillageJukebox(request: VillageJukeboxAdminRequestV1): Promise<VillageJukeboxAdminResultV1> {
    const parsed = villageJukeboxAdminSchema.parse(request) as VillageJukeboxAdminRequestV1;
    const state = this.states.get('thsv.village-jukebox');
    if (state?.status !== 'healthy' || state.module.administerVillageJukebox === undefined) throw new Error('Jukebox is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerVillageJukebox(parsed, state.context), this.optionalModuleTimeoutMs, 'Jukebox controls');
    return Object.freeze(villageJukeboxAdminResultSchema.parse(result));
  }

  public async administerVillageDraw(request: VillageDrawAdminRequestV1): Promise<VillageDrawAdminResultV1> {
    const parsed = villageDrawAdminSchema.parse(request) as VillageDrawAdminRequestV1;
    const state = this.states.get('thsv.village-draw');
    if (state?.status !== 'healthy' || state.module.administerVillageDraw === undefined) throw new Error('Giveaway Draw is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerVillageDraw(parsed, state.context), this.optionalModuleTimeoutMs, 'Giveaway Draw administration');
    return Object.freeze(villageDrawAdminResultSchema.parse(result));
  }

  public async administerFollowerPulse(request: FollowerPulseAdminRequestV1): Promise<FollowerPulseAdminResultV1> {
    const parsed = followerPulseAdminSchema.parse(request) as FollowerPulseAdminRequestV1;
    const state = this.states.get('thsv.follower-pulse');
    if (state?.status !== 'healthy' || state.module.administerFollowerPulse === undefined) throw new Error('Follower Pulse is unavailable. Enable it and restart StreamBridge.');
    const result = await withTimeout(state.module.administerFollowerPulse(parsed, state.context), this.optionalModuleTimeoutMs, 'Follower Pulse administration');
    return Object.freeze(followerPulseAdminResultSchema.parse(result));
  }

  private async cleanupFailedModule(state: ModuleRuntimeState, reason: string): Promise<void> {
    const moduleId = state.module.manifest.moduleId;
    try {
      await this.runWithIsolation(state.module, 'failure cleanup', state.module.stop === undefined ? undefined : () => state.module.stop?.(state.context));
    } catch (error) {
      this.logger.warn('Framework module failure cleanup did not finish cleanly', { moduleId, reason, error });
    } finally {
      this.broker.cleanup(moduleId);
    }
  }

  private async runWithIsolation(module: FrameworkModule, operation: string, callback: (() => Promise<void> | undefined) | undefined): Promise<void> {
    if (callback === undefined) return;
    const pending = callback();
    if (pending === undefined || module.required) { await pending; return; }
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { reject(new ModuleTimeoutError(`Optional module ${module.manifest.moduleId} ${operation} exceeded ${String(this.optionalModuleTimeoutMs)}ms.`)); }, this.optionalModuleTimeoutMs); }),
      ]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }
}

/** An optional module ran past its time limit (as opposed to throwing). */
class ModuleTimeoutError extends Error {}

const viewerIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u);
const villageDrawAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('open'), approvedByCreator: z.literal(true), minutes: z.number().int().min(0).max(180).optional() }).strict(),
  ...(['pause', 'resume', 'close', 'draw', 'end', 'cancel', 'reset'] as const).map((operation) => z.object({ operation: z.literal(operation), approvedByCreator: z.literal(true) }).strict()),
  ...(['confirm', 'redraw'] as const).map((operation) => z.object({ operation: z.literal(operation), approvedByCreator: z.literal(true), viewerId: viewerIdSchema.optional() }).strict()),
  z.object({ operation: z.literal('remove'), approvedByCreator: z.literal(true), viewerId: viewerIdSchema }).strict(),
]);
const villageJukeboxAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('volume'), volume: z.number().min(0).max(1) }).strict(),
  ...(['status', 'skip', 'stop', 'pause', 'resume', 'clear', 'approve-all', 'test-key'] as const).map((operation) => z.object({ operation: z.literal(operation) }).strict()),
  ...(['remove', 'play-next', 'play-now', 'replay', 'approve'] as const).map((operation) => z.object({ operation: z.literal(operation), requestId: z.string().min(1).max(100) }).strict()),
  ...(['block', 'unblock'] as const).map((operation) => z.object({ operation: z.literal(operation), video: z.string().min(1).max(300), title: z.string().max(200).optional() }).strict()),
]);
const controlPanelValueSchema = z.union([z.string().max(2_000), z.number(), z.boolean()]);
const controlPanelRequestSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('settings-changed') }).strict(),
  z.object({ operation: z.literal('action'), action: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/u), values: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/u), controlPanelValueSchema).refine((value) => Object.keys(value).length <= 12, 'Too many values.').optional() }).strict(),
]);
const controlPanelResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 262_144, 'The control result exceeded the safe response size.');
const villageJukeboxAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 262_144, 'Jukebox controls result exceeded the safe response size.');
const villageDrawAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Giveaway Draw administration result exceeded the safe response size.');
const followerPulseAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('reconcile'), approvedByCreator: z.literal(true) }).strict(),
]);
const followerPulseAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Follower Pulse administration result exceeded the safe response size.');
const communityAnalyticsAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('export'), viewerId: viewerIdSchema }).strict(),
  z.object({ operation: z.literal('delete'), viewerId: viewerIdSchema, approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('report'), reportKind: z.enum(['session-json', 'viewers-csv']) }).strict(),
]);
const communityAnalyticsAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Community Analytics administration result exceeded the safe response size.');
const quoteVaultAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('sync-import'), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('add'), quotedName: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(400), sourcePlatform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('edit'), quoteId: z.number().int().min(1), quotedName: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(400), approvedByCreator: z.literal(true) }).strict(),
  ...(['approve', 'delete', 'restore'] as const).map((operation) => z.object({ operation: z.literal(operation), quoteId: z.number().int().min(1), approvedByCreator: z.literal(true) }).strict()),
  z.object({ operation: z.literal('import'), quotes: z.array(z.object({ text: z.string().max(1_000), quotedName: z.string().max(200), sourcePlatform: z.string().max(20).optional(), submittedAt: z.string().max(40).optional(), gameName: z.string().max(200).optional() }).strip()).min(1).max(300), approvedByCreator: z.literal(true) }).strict(),
]);
const quoteVaultAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Quote Vault administration result exceeded the safe response size.');
const viewerSpotlightAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('stream-score'), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('display'), platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']), userId: z.string().trim().min(1).max(256), displayName: z.string().trim().min(1).max(80), avatarUrl: z.url().max(2_048).refine((value) => new URL(value).protocol === 'https:', 'avatarUrl must use HTTPS').optional(), sendDiscord: z.boolean().optional(), approvedByCreator: z.literal(true) }).strict(),
]);
const viewerSpotlightAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Viewer Spotlight administration result exceeded the safe response size.');
const chatGuardAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('incidents'), platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']).optional(), rule: z.enum(['ban-term', 'blocked-term', 'blocked-domain', 'unapproved-domain', 'excessive-links', 'excessive-caps', 'repeated-characters', 'long-message', 'repeated-message']).optional(), review: z.enum(['unreviewed', 'confirmed', 'false-positive']).optional(), enforcementStatus: z.enum(['none', 'dispatched', 'succeeded', 'failed', 'unsupported']).optional(), offset: z.number().int().min(0).max(1_000).optional(), limit: z.number().int().min(1).max(100).optional() }).strict(),
  z.object({ operation: z.literal('test'), message: z.string().trim().min(1).max(2_000), priorMatchingMessages: z.number().int().min(0).max(9) }).strict(),
  z.object({ operation: z.literal('trust-add'), platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']), userId: z.string().trim().min(1).max(256), label: z.string().trim().min(1).max(80), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('trust-remove'), accountKey: z.string().regex(/^[a-f0-9]{64}$/u), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('permit'), platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']), userId: z.string().trim().min(1).max(256), durationMinutes: z.number().int().min(1).max(1_440), maximumUses: z.number().int().min(1).max(20), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('clear-permits'), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('review'), incidentId: z.string().regex(/^[a-f0-9]{64}$/u), decision: z.enum(['confirmed', 'false-positive']), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('clear'), approvedByCreator: z.literal(true) }).strict(),
]);
const chatGuardAdminResultSchema = z.record(z.string().min(1).max(100), z.json()).refine((value) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= 65_536, 'Chat Guard administration result exceeded the safe response size.');

async function withTimeout<T>(pending: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([pending, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`${label} exceeded ${String(timeoutMs)}ms.`)), timeoutMs); })]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

function resolveModuleOrder(states: ReadonlyMap<string, ModuleRuntimeState>): readonly string[] {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const result: string[] = [];
  const visit = (moduleId: string): void => {
    if (visited.has(moduleId)) return;
    if (visiting.has(moduleId)) throw new Error(`Module dependency cycle includes ${moduleId}.`);
    const state = states.get(moduleId);
    if (state === undefined) throw new Error(`Module dependency ${moduleId} is not installed.`);
    visiting.add(moduleId);
    for (const dependency of state.module.manifest.dependencies) {
      if (!states.has(dependency)) {
        if (state.module.required) throw new Error(`Module dependency ${dependency} is not installed.`);
        continue;
      }
      visit(dependency);
    }
    visiting.delete(moduleId);
    visited.add(moduleId);
    result.push(moduleId);
  };
  for (const moduleId of states.keys()) visit(moduleId);
  return result;
}

const LISTEN_PLATFORMS: ReadonlySet<string> = new Set(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']);

/**
 * An extension with a "Platforms it works on" setting (listenPlatforms) only hears events from the ticked
 * platforms, so a streamer on one platform can run it there alone. Events from other sources always pass.
 */
export function listensToPlatform(settings: Readonly<Record<string, unknown>> | undefined, platform: string): boolean {
  if (!LISTEN_PLATFORMS.has(platform)) return true;
  const chosen = settings?.['listenPlatforms'];
  return !Array.isArray(chosen) || chosen.includes(platform);
}
