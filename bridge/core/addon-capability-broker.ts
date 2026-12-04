import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, rename, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { jsonValueV2Schema } from '../contracts/v2/common.js';
import { addOnPermissionV2Schema, type AddOnPermissionV2 } from '../contracts/v2/addon-package.js';
import { isProtectedFrameworkActionId, type AddOnActionArgumentsV2, type AddOnRewardAdministrationRequestV2, type AddOnCoordinationGrantV2, type AddOnCoordinationRequestV2, type AddOnCoordinationSnapshotV2, type AddOnCoordinationTicketV2, type AddOnDiscordPostRequestV2, type AddOnDiscordPostResultV2, type AddOnDiscordWebhookV2, type AddOnMediaSlotLeaseV2, type AddOnMediaSlotRequestV2, type AddOnMediaSlotStateV2, type AddOnOutboundMessageDeliveryV2, type AddOnOutboundMessageRequestV2, type AddOnOverlayLifecycleV2, type AddOnOverlayPublishOptionsV2, type AddOnPrivateStateV2, type AddOnProviderDonationRequestV2, type AddOnScheduledTaskV2, type CommunityAnalyticsProviderV1, type CommunityAnalyticsSessionProjectionV1, type CommunityAnalyticsViewerProjectionV1, type ModuleRuntimeContextV2, type ViewerFoundationAdminRequestV1, type ViewerFoundationAdminResultV1, type ViewerFoundationMutationRequestV1, type ViewerFoundationNameHintV1, type ViewerFoundationMutationResultV1, type ViewerFoundationProjectionQueryV1, type ViewerFoundationProjectionV1, type ViewerFoundationProviderV1, type ViewerFoundationPointsRewardRequestV1 } from '../contracts/v2/addon-capability.js';
import type { AddOnBroadcastAppStateV2, AddOnBroadcastEffectV2, AddOnScenesV2, AddOnSnapshotCaptureRequestV2 } from '../contracts/v2/addon-capability.js';
import type { RewardAdministrationRequest } from './reward-administration.js';
import { createSceneRoles, type SceneRoleMap } from './scene-roles.js';
import type { ClipMediaCacheRequest, ClipMediaCacheResult } from '../services/clip-media-cache.js';
import type { NormalizedEvent } from '../../schemas/event.js';
import { writeJsonAtomic } from '../services/atomic-state.js';
import { archiveTrackerRollover } from '../services/monthly-tracker-reports.js';
import type { Logger } from '../services/logger.js';
import { addOnRelayAuthorizer } from '../services/addon-relay-authorizer.js';
import { VOICE_RELAY_MODULE_ID, VOICE_RELAY_SPEAK_ACTION_ID } from '../contracts/voice-relay-handoff.js';
import { overlayChatMessage, overlayOutputPlan, type OverlayOutputMode } from './overlay-chat-fallback.js';

const MODULE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;
const ACTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const OVERLAY_TOPIC_SUFFIX = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*){0,3}$/u;
const MAXIMUM_JSON_BYTES = 65_536;
// Private state holds per-viewer records (Viewer Foundation keeps up to 500 viewers, Community Analytics up to 2,000),
// so it gets more room than event payloads. A module is warned in the log at 75% so growth is seen before saves fail.
const MAXIMUM_STATE_JSON_BYTES = 1_048_576;
const STATE_WARNING_BYTES = MAXIMUM_STATE_JSON_BYTES * 0.75;
// The write limit is measured on compact JSON, but the file is saved indented, so a state that passed the write check can
// be larger on disk. Reading allows that indentation; anything bigger than this is not a file the broker wrote.
const MAXIMUM_STATE_FILE_BYTES = MAXIMUM_STATE_JSON_BYTES * 8;
const MAXIMUM_RECORD_KEYS = 100;
const MAXIMUM_ARGUMENTS = 50;
const MINIMUM_DELAY_MS = 1_000;
const MAXIMUM_DELAY_MS = 86_400_000;
const MAXIMUM_TIMERS_PER_MODULE = 16;
const TASK_TIMEOUT_MS = 5_000;
const MAXIMUM_PENDING_ACTIONS_PER_MODULE = 2;
const MAXIMUM_ACTIONS_PER_MINUTE = 30;
const addOnRewardAdministrationSchema = z.object({
  platform: z.literal('twitch'),
  operation: z.enum(['enable', 'disable', 'cancel']),
  rewardId: z.string().trim().min(1).max(256),
  redemptionId: z.string().trim().min(1).max(256).optional(),
}).strict().refine((request) => request.operation !== 'cancel' || request.redemptionId !== undefined, 'Refunding a redemption needs its redemptionId.');
const MAXIMUM_OUTBOUND_REQUESTS_PER_MINUTE = 10;
const MAXIMUM_PROVIDER_EVENTS_PER_MINUTE = 120;
const MAXIMUM_PENDING_DISCORD_POSTS_PER_MODULE = 3;
const MAXIMUM_DISCORD_POSTS_PER_MINUTE = 30;
const discordSnowflakeSchema = z.string().regex(/^\d{5,30}$/u);
const discordPostRequestSchema = z.object({
  webhookId: z.string().regex(/^[a-z0-9-]{1,64}$/u),
  content: z.string().max(2_000).optional(),
  username: z.string().max(80).optional(),
  avatarUrl: z.url().max(2_048).refine((value) => value.startsWith('https://'), 'Discord avatar links must use https.').optional(),
  embeds: z.array(z.record(z.string().min(1).max(100), jsonValueV2Schema)).max(10).optional(),
  threadId: discordSnowflakeSchema.optional(),
  threadName: z.string().max(100).optional(),
  forumTagIds: z.array(discordSnowflakeSchema).max(5).optional(),
  mentionRoleIds: z.array(discordSnowflakeSchema).max(3).optional(),
}).strict();
const MINIMUM_MEDIA_LEASE_MS = 1_000;
// Long enough for a full requested video (Jukebox allows up to an hour).
const MAXIMUM_MEDIA_LEASE_MS = 3_600_000;
const MAXIMUM_MEDIA_PRIORITY = 100;
const MEDIA_LISTENER_TIMEOUT_MS = 2_000;
const COORDINATION_RESOURCE = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*){0,3}$/u;
const MAXIMUM_COORDINATION_TIMEOUT_MS = 600_000;
const MAXIMUM_COORDINATION_COOLDOWN_MS = 86_400_000;
const MAXIMUM_COORDINATION_QUEUE = 100;
const COORDINATION_LISTENER_TIMEOUT_MS = 2_000;
const VIEWER_FOUNDATION_MODULE_ID = 'thsv.viewer-foundation';
const COMMUNITY_ANALYTICS_MODULE_ID = 'thsv.community-analytics';
const VIEWER_PROVIDER_TIMEOUT_MS = 2_000;
const jsonRecordSchema = z.record(z.string().min(1).max(100), jsonValueV2Schema);
const providerDonationSchema = z.object({
  sourceEventId: z.string().trim().min(1).max(256),
  sourceEventType: z.string().trim().min(1).max(100),
  receivedAt: z.iso.datetime({ offset: true }),
  channelName: z.string().trim().min(1).max(256),
  supporterName: z.string().trim().min(1).max(256),
  amount: z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/u),
  currency: z.string().regex(/^[A-Z]{3}$/u),
  message: z.string().max(2_000).optional(),
  simulated: z.boolean(),
}).strict();
const pointsRewardSchema = z.object({
  platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']),
  sourceEventId: z.string().trim().min(1).max(200),
  receivedAt: z.iso.datetime({ offset: true }),
  channelName: z.string().trim().min(1).max(256).optional(),
  user: z.object({
    id: z.string().trim().min(1).max(256),
    name: z.string().trim().min(1).max(256),
    displayName: z.string().trim().min(1).max(256).optional(),
    roles: z.array(z.string().max(64)).max(32).optional(),
  }).strict(),
  rewardId: z.string().trim().min(1).max(256),
  rewardTitle: z.string().trim().min(1).max(256),
  cost: z.number().int().min(0).max(1_000_000),
  currencyName: z.string().trim().min(1).max(40),
  viewerId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u),
  input: z.string().max(2_000).optional(),
  simulated: z.boolean(),
}).strict();
const mediaSlotRequestSchema = z.object({ durationMs: z.number().int().min(MINIMUM_MEDIA_LEASE_MS).max(MAXIMUM_MEDIA_LEASE_MS), priority: z.number().int().min(0).max(MAXIMUM_MEDIA_PRIORITY) }).strict();
const coordinationRequestSchema = z.object({
  resource: z.string().regex(COORDINATION_RESOURCE),
  mode: z.enum(['exclusive', 'queueable', 'independent', 'background']),
  priority: z.number().int().min(0).max(100).default(50),
  timeoutMs: z.number().int().min(1_000).max(MAXIMUM_COORDINATION_TIMEOUT_MS).default(60_000),
  cooldownMs: z.number().int().min(0).max(MAXIMUM_COORDINATION_COOLDOWN_MS).default(0),
  skippable: z.boolean().default(false),
}).strict();
const overlayPublishOptionsSchema = z.object({ lane: z.enum(['foreground', 'media', 'timer', 'persistent', 'preview', 'independent']) }).strict();
const mediaCacheRequestSchema = z.object({ sourceUrl: z.url(), cacheKey: z.string().trim().min(1).max(200), ttlSeconds: z.number().int().min(60).max(86_400), maximumBytes: z.number().int().min(1_048_576).max(52_428_800) }).strict();
const TRUSTED_TWITCH_CLIP_ASSET = /^clips-media-assets\d*\.twitch\.tv$/u;
const TRUSTED_TWITCH_CLIP_CLOUDFRONT = /^d1ndex63qxojbr\.cloudfront\.net$/u;
const PROVIDER_MODULES: Readonly<Record<string, string>> = Object.freeze({ 'thsv.kofi-donations': 'kofi' });
const viewerIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u);
const viewerProjectionQuerySchema = z.object({
  viewerId: viewerIdSchema.optional(),
  platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']).optional(),
  userId: z.string().trim().min(1).max(256).optional(),
}).strict().superRefine((query, context) => {
  const byViewer = query.viewerId !== undefined;
  const byAccount = query.platform !== undefined && query.userId !== undefined;
  if (byViewer === byAccount) context.addIssue({ code: 'custom', message: 'Supply exactly one viewerId or one platform/userId account pair.' });
  if ((query.platform === undefined) !== (query.userId === undefined)) context.addIssue({ code: 'custom', message: 'platform and userId must be supplied together.' });
});
const achievementSchema = z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u), label: z.string().trim().min(1).max(80), points: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).strict();
const viewerProjectionSchema = z.object({ contractVersion: z.literal('1.0.0'), viewerId: viewerIdSchema, linked: z.boolean(), currencyName: z.string().min(1).max(40).optional(), points: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), level: z.number().int().positive().max(1_000_000), nextLevelAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), achievements: z.array(achievementSchema).max(20).optional(), latestAchievement: achievementSchema.optional() }).strict();
const viewerMutationSchema = z.object({ viewerId: viewerIdSchema, operation: z.enum(['add', 'spend', 'refund']), amount: z.number().int().min(1).max(1_000_000), reason: z.string().trim().min(1).max(200), idempotencyKey: z.string().trim().min(1).max(128) }).strict();
const viewerMutationResultSchema = viewerProjectionSchema.extend({ operation: z.enum(['add', 'spend', 'refund']), amount: z.number().int().min(1).max(1_000_000), previousPoints: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), duplicate: z.boolean() }).strict();
function parsedViewerProjection(value: unknown): ViewerFoundationProjectionV1 {
  const parsed = viewerProjectionSchema.parse(value);
  return Object.freeze({ contractVersion: parsed.contractVersion, viewerId: parsed.viewerId, linked: parsed.linked, ...(parsed.currencyName === undefined ? {} : { currencyName: parsed.currencyName }), points: parsed.points, level: parsed.level, nextLevelAt: parsed.nextLevelAt, ...(parsed.achievements === undefined ? {} : { achievements: Object.freeze(parsed.achievements.map((item) => Object.freeze(item))) }), ...(parsed.latestAchievement === undefined ? {} : { latestAchievement: Object.freeze(parsed.latestAchievement) }) });
}
function parsedViewerMutation(value: unknown): ViewerFoundationMutationResultV1 {
  const parsed = viewerMutationResultSchema.parse(value); const projection = parsedViewerProjection({ contractVersion: parsed.contractVersion, viewerId: parsed.viewerId, linked: parsed.linked, ...(parsed.currencyName === undefined ? {} : { currencyName: parsed.currencyName }), points: parsed.points, level: parsed.level, nextLevelAt: parsed.nextLevelAt, ...(parsed.achievements === undefined ? {} : { achievements: parsed.achievements }), ...(parsed.latestAchievement === undefined ? {} : { latestAchievement: parsed.latestAchievement }) });
  return Object.freeze({ ...projection, operation: parsed.operation, amount: parsed.amount, previousPoints: parsed.previousPoints, duplicate: parsed.duplicate });
}
const viewerAdminSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('status') }).strict(),
  z.object({ operation: z.literal('list'), query: z.string().max(80).optional(), sort: z.enum(['points', 'recent', 'name']).optional(), page: z.number().int().min(1).max(1_000).optional(), pageSize: z.number().int().min(10).max(100).optional() }).strict(),
  z.object({ operation: z.literal('export-all'), page: z.number().int().min(1).max(1_000).optional() }).strict(),
  z.object({ operation: z.literal('bulk-add'), amount: z.number().int().min(1).max(1_000_000), scope: z.enum(['all', 'recent']), sinceMinutes: z.number().int().min(1).max(1_440).optional(), reason: z.string().trim().max(200).optional(), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('import'), mode: z.enum(['add', 'higher', 'replace']), dryRun: z.boolean(), approvedByCreator: z.boolean().optional(), reason: z.string().trim().max(200).optional(),
    rows: z.array(z.object({ viewerId: z.string().max(64).optional(), name: z.string().max(80).optional(), login: z.string().max(80).optional(), platform: z.string().max(16).optional(), points: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict()).max(3_000) }).strict(),
  z.object({ operation: z.literal('undo-import'), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('pending-set'), key: z.string().min(3).max(100), amount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('pending-delete'), key: z.string().min(3).max(100), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('search'), viewerId: viewerIdSchema.optional(), platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']).optional(), userId: z.string().trim().min(1).max(256).optional() }).strict()
    .superRefine((value, context) => {
      const byViewer = value.viewerId !== undefined;
      const byAccount = value.platform !== undefined && value.userId !== undefined;
      if (byViewer === byAccount || ((value.platform === undefined) !== (value.userId === undefined))) context.addIssue({ code: 'custom', message: 'Search by exactly one Viewer Foundation ID or one platform/stable-user-ID pair.' });
    }),
  z.object({ operation: z.literal('export'), viewerId: viewerIdSchema }).strict(),
  z.object({ operation: z.literal('fill-names') }).strict(),
  z.object({ operation: z.literal('delete-all'), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('delete'), viewerId: viewerIdSchema, approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('correct'), viewerId: viewerIdSchema, adjustment: z.enum(['add', 'remove', 'reset', 'set']), amount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(), reason: z.string().trim().min(3).max(200), approvedByCreator: z.literal(true) }).strict()
    .superRefine((value, context) => {
      if (value.adjustment !== 'reset' && value.amount === undefined) context.addIssue({ code: 'custom', message: 'Add, remove and set corrections require an amount.' });
      if ((value.adjustment === 'add' || value.adjustment === 'remove') && value.amount !== undefined && (value.amount < 1 || value.amount > 1_000_000)) context.addIssue({ code: 'custom', message: 'Add and remove between 1 and 1,000,000 points.' });
      if (value.adjustment === 'reset' && value.amount !== undefined) context.addIssue({ code: 'custom', message: 'Reset corrections must not include an amount.' });
    }),
  z.object({ operation: z.literal('undo-correction'), auditId: z.string().regex(/^[a-f0-9]{32}$/u), reason: z.string().trim().min(3).max(200), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('audit'), limit: z.number().int().min(1).max(100).optional() }).strict(),
  z.object({ operation: z.literal('link-audit'), linkAction: z.enum(['add', 'remove']), viewerId: viewerIdSchema, platform: z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']), userId: z.string().trim().min(1).max(256), reason: z.string().trim().min(3).max(200), approvedByCreator: z.literal(true) }).strict(),
  z.object({ operation: z.literal('import-legacy'), migrationDigest: z.string().regex(/^[a-f0-9]{64}$/u), approvedByCreator: z.literal(true), legacyViewers: z.array(z.object({ viewerId: viewerIdSchema, points: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), lastAwardAt: z.record(z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/u), z.number().int().nonnegative()).refine((value) => Object.keys(value).length <= 50) }).strict()).max(500) }).strict(),
]);
const analyticsCountersSchema = z.object({ messages: z.number().int().nonnegative(), commands: z.number().int().nonnegative(), follows: z.number().int().nonnegative(), subscriptions: z.number().int().nonnegative(), memberships: z.number().int().nonnegative(), giftSubscriptions: z.number().int().nonnegative(), gifts: z.number().int().nonnegative(), cheers: z.number().int().nonnegative(), superChats: z.number().int().nonnegative(), raids: z.number().int().nonnegative(), rewardRedemptions: z.number().int().nonnegative() }).strict();
const analyticsViewerProjectionSchema = z.object({ contractVersion: z.literal('1.0.0'), viewerId: viewerIdSchema, observed: z.boolean(), firstSeenAt: z.number().int().nonnegative().optional(), lastSeenAt: z.number().int().nonnegative().optional(), sessions: z.number().int().nonnegative(), counters: analyticsCountersSchema, activeSession: z.boolean(), activeLastSeenAt: z.number().int().nonnegative().optional(), scoreSeason: z.string().regex(/^\d{4}-\d{2}$/u).optional(), engagementScore: z.number().int().nonnegative().optional(), seasonRank: z.number().int().positive().optional(), rankCohortSize: z.number().int().nonnegative().optional() }).strict();
const analyticsSessionProjectionSchema = z.object({ contractVersion: z.literal('1.0.0'), active: z.boolean(), startedAt: z.number().int().nonnegative().optional(), approximate: z.boolean(), livePlatforms: z.array(z.enum(['twitch', 'youtube', 'kick', 'tiktok', 'facebook'])).max(5), uniqueViewers: z.number().int().nonnegative(), counters: analyticsCountersSchema, retainedSessionCount: z.number().int().nonnegative().max(100) }).strict();

export interface ModuleCapabilityGrant {
  readonly moduleId: string;
  readonly permissions: readonly AddOnPermissionV2[];
  readonly approvedActionIds: readonly string[];
}
const OVERLAY_CHAT_PLATFORMS = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'] as const;
type OverlayChatPlatform = typeof OVERLAY_CHAT_PLATFORMS[number];

interface ActiveModuleCapabilityGrant extends ModuleCapabilityGrant { readonly generation: number; readonly dependencies: readonly string[] }

export interface AddOnCapabilityBrokerDependencies {
  /** The creator's scene-role mapping from the active configuration, read on every access. */
  readonly sceneRoles?: () => SceneRoleMap | undefined;
  readonly runStreamerBotAction?: (actionId: string, argumentsValue: AddOnActionArgumentsV2, signal: AbortSignal) => Promise<void>;
  /** Sends a Twitch reward enable, disable or refund through the Reward Administration action. */
  readonly administerReward?: (request: RewardAdministrationRequest) => Promise<void>;
  readonly prepareStreamerBotAction?: (moduleId: string, actionId: string, argumentsValue: AddOnActionArgumentsV2) => Promise<{ readonly argumentsValue: AddOnActionArgumentsV2; readonly dispose: (accepted: boolean) => Promise<void> }>;
  readonly publishOverlay?: (moduleId: string, topic: string, payload: Readonly<Record<string, unknown>>, options?: AddOnOverlayPublishOptionsV2) => Promise<void>;
  readonly subscribeOverlayLifecycle?: (moduleId: string, listener: (event: AddOnOverlayLifecycleV2) => void) => () => void;
  readonly routeOutboundMessage?: (request: AddOnOutboundMessageRequestV2, signal: AbortSignal) => Promise<readonly AddOnOutboundMessageDeliveryV2[]>;
  readonly publishProviderEvent?: (event: NormalizedEvent) => Promise<void>;
  readonly cacheClipMedia?: (moduleId: string, request: ClipMediaCacheRequest, signal: AbortSignal) => Promise<ClipMediaCacheResult>;
  /** Snap: takes one picture through OBS and keeps it for the overlay. */
  readonly captureSnapshot?: (moduleId: string, request: AddOnSnapshotCaptureRequestV2) => Promise<{ readonly photoId: string; readonly photoUrl: string; readonly token: string }>;
  /** Random Sound: lists the sound files in a folder on this PC and gives each one a private overlay address. */
  readonly listAudioFolder?: (moduleId: string, folder: string) => Promise<{ readonly folder: string; readonly files: readonly { readonly name: string; readonly url: string; readonly bytes: number }[]; readonly skipped: number }>;
  /** The creator's streaming app (OBS, SprigCast, Meld or Streamlabs) through Scene connections. */
  readonly broadcast?: BrokerBroadcastControl;
  /** Is the creator's streaming app streaming now? undefined before the first answer. Read on every access. */
  readonly streamingLive?: () => boolean | undefined;
  /** The creator's configured community name; blank falls back to the broadcaster channel name. Read on every access. */
  readonly communityName?: () => string;
  /**
   * Overlay results in chat: the creator's choice per extension, whether one of its overlay pages is open now,
   * and the platforms that are live (for results with no chat message behind them, such as a timed reminder).
   */
  readonly overlayOutput?: {
    mode(moduleId: string): OverlayOutputMode;
    overlayOpen(moduleId: string): boolean;
    livePlatforms(): readonly string[];
  };
  /** The shared Discord webhook list. Add-ons only ever pass an ID; the URL never leaves it. */
  readonly discordWebhooks?: {
    options(): readonly AddOnDiscordWebhookV2[];
    post(webhookId: string, request: Omit<AddOnDiscordPostRequestV2, 'webhookId'>, signal: AbortSignal): Promise<AddOnDiscordPostResultV2>;
  };
}

export interface BrokerBroadcastControl {
  app(): Promise<AddOnBroadcastAppStateV2>;
  switchScene(sceneName: string): Promise<void>;
  setFilter(sourceName: string, filterName: string, enabled: boolean): Promise<void>;
  stopStreaming(): Promise<void>;
  spinSource(sourceName: string, seconds: number): Promise<void>;
  runEffect(effect: AddOnBroadcastEffectV2, target: string, seconds: number): Promise<void>;
}
const BROADCAST_EFFECTS: readonly AddOnBroadcastEffectV2[] = ['blackout', 'pixelate', 'barrel-roll'];
const BROADCAST_TIMEOUT_MS = 10_000;

export const DEFAULT_COMMUNITY_NAME = 'the community';
const COMMUNITY_CHANNEL_PLATFORMS = new Set(['twitch', 'youtube', 'kick', 'tiktok', 'facebook']);
// Adapters fall back to these when a relay omits the broadcaster, so they never name a community.
const PLACEHOLDER_CHANNEL_NAMES = new Set(['twitch', 'youtube', 'kick', 'tiktok', 'facebook', 'streamlabs', 'streamelements', 'kofi', 'system', 'local', 'obs', 'preview channel', 'unknown']);

interface CapabilityAudit {
  granted: number;
  denied: number;
  failed: number;
  lastOperation?: string;
  lastResult?: 'granted' | 'denied' | 'failed';
  lastAt?: string;
}

interface ScheduledEntry { readonly moduleId: string; readonly timer: NodeJS.Timeout }
interface ActionActivity { pending: number; readonly startedAt: number[]; readonly controllers: Set<AbortController> }
interface OutboundActivity { pending: number; readonly startedAt: number[]; readonly controllers: Set<AbortController> }
interface ViewerDeletionListener { readonly grant: ActiveModuleCapabilityGrant; readonly listener: (viewerId: string) => void | Promise<void> }
interface MediaSlotListener { readonly grant: ActiveModuleCapabilityGrant; readonly listener: (state: AddOnMediaSlotStateV2) => void | Promise<void> }
interface MediaSlotLease { readonly grant: ActiveModuleCapabilityGrant; readonly leaseId: string; readonly priority: number; readonly expiresAt: number; readonly timer: NodeJS.Timeout }
interface CoordinationEntry {
  readonly grant: ActiveModuleCapabilityGrant;
  readonly requestId: string;
  readonly request: z.infer<typeof coordinationRequestSchema>;
  readonly queuedAt: number;
  readonly resolve: (grant: AddOnCoordinationGrantV2) => void;
  readonly reject: (error: Error) => void;
  queueTimer?: NodeJS.Timeout;
}
interface CoordinationLease {
  readonly entry: CoordinationEntry;
  readonly leaseId: string;
  readonly startedAt: number;
  readonly expiresAt: number;
  readonly timer: NodeJS.Timeout;
}
interface CoordinationListener { readonly grant: ActiveModuleCapabilityGrant; readonly listener: (snapshot: AddOnCoordinationSnapshotV2) => void | Promise<void> }
interface CapabilityIncident {
  readonly moduleId: string;
  readonly permission: AddOnPermissionV2;
  readonly operation: string;
  readonly firstAt: string;
  lastAt: string;
  count: number;
  recoveredAt?: string;
}

export class CapabilityDeniedError extends Error {
  public constructor(public readonly moduleId: string, public readonly permission: AddOnPermissionV2, message: string) {
    super(message); this.name = 'CapabilityDeniedError';
  }
}

export class AddOnCapabilityBroker {
  private readonly audits = new Map<string, CapabilityAudit>();
  private readonly capabilityIncidents = new Map<string, CapabilityIncident>();
  private readonly scheduled = new Map<string, ScheduledEntry>();
  private readonly actionActivity = new Map<string, ActionActivity>();
  private readonly rewardAdministrationActivity = new Map<string, number[]>();
  private readonly streamerBotOfflineModules = new Set<string>();
  private readonly overlaySubscriptions = new Map<string, Set<() => void>>();
  private readonly outboundActivity = new Map<string, OutboundActivity>();
  private readonly discordActivity = new Map<string, OutboundActivity>();
  private readonly providerEventStarts = new Map<string, number[]>();
  private readonly generations = new Map<string, number>();
  // Live source of truth for each module's creator-approved Streamer.bot action IDs. Seeded from
  // the install record when the module's context is created and replaced by the wizard's approval
  // save, so approvals and revocations apply to the running module without a restart.
  private readonly liveApprovedActionIds = new Map<string, readonly string[]>();
  /** Each add-on's current settings. The Control Panel can change a few fields while it runs. */
  private readonly liveSettings = new Map<string, Readonly<Record<string, unknown>>>();
  /** The event an extension is handling now, so an overlay result sent to chat goes back to the chat it came from. */
  private readonly trigger = new AsyncLocalStorage<Pick<NormalizedEvent, 'platform' | 'metadata'>>();
  private readonly lastOverlayChat = new Map<string, { readonly message: string; readonly at: number }>();
  private viewerFoundationProvider: { readonly grant: ActiveModuleCapabilityGrant; readonly provider: ViewerFoundationProviderV1 } | undefined;
  private readonly viewerDeletionListeners = new Map<string, Set<ViewerDeletionListener>>();
  private communityAnalyticsProvider: { readonly grant: ActiveModuleCapabilityGrant; readonly provider: CommunityAnalyticsProviderV1 } | undefined;
  private mediaSlotLease: MediaSlotLease | undefined;
  private readonly mediaSlotListeners = new Map<string, Set<MediaSlotListener>>();
  private readonly coordinationQueues = new Map<string, CoordinationEntry[]>();
  private readonly coordinationLeases = new Map<string, CoordinationLease>();
  private readonly coordinationListeners = new Map<string, Set<CoordinationListener>>();
  private readonly coordinationCooldowns = new Map<string, number>();
  private readonly stateSizeWarned = new Set<string>();
  // Each module's last known state, so a read during a stream does not open, parse and re-check the file every time.
  // The file's size and change time are compared on each use, so a restore or an edit made outside the broker is still seen.
  private readonly stateWrites = new Map<string, Promise<void>>();
  private readonly stateCache = new Map<string, { readonly value: Record<string, z.infer<typeof jsonValueV2Schema>>; readonly json: string; readonly mtimeMs: number; readonly size: number }>();
  private lastBroadcasterChannelName: string | undefined;

  public constructor(private readonly logger: Logger, private readonly stateRoot: string, private readonly dependencies: AddOnCapabilityBrokerDependencies = {}) {
    this.scenes = createSceneRoles(() => this.dependencies.sceneRoles?.());
  }

  /** Read-only scene roles shared by every add-on context. */
  public readonly scenes: AddOnScenesV2;

  /** Replaces the settings a running add-on reads from its context (the Control Panel's live edits). */
  public updateSettings(moduleId: string, settings: Readonly<Record<string, unknown>>): void {
    if (!this.liveSettings.has(moduleId)) throw new Error('That add-on is not loaded.');
    this.liveSettings.set(moduleId, Object.freeze({ ...settings }));
  }

  public contextFor(rawGrant: ModuleCapabilityGrant, settings: Readonly<Record<string, unknown>> = {}, dependencies: readonly string[] = []): ModuleRuntimeContextV2 {
    const validatedGrant = validateGrant(rawGrant);
    const generation = (this.generations.get(validatedGrant.moduleId) ?? 0) + 1;
    this.generations.set(validatedGrant.moduleId, generation);
    const grant: ActiveModuleCapabilityGrant = Object.freeze({ ...validatedGrant, generation, dependencies: Object.freeze([...dependencies]) });
    const permissions = Object.freeze([...grant.permissions]);
    this.liveApprovedActionIds.set(grant.moduleId, grant.approvedActionIds);
    const has = (permission: AddOnPermissionV2): boolean => permissions.includes(permission);
    const communityName = (): string => this.communityName();
    const streamingLive = (): boolean | undefined => { try { return this.dependencies.streamingLive === undefined ? undefined : this.dependencies.streamingLive(); } catch { return undefined; } };
    const currentApprovedActionIds = (): readonly string[] => this.approvedActionIdsFor(grant.moduleId);
    this.liveSettings.set(grant.moduleId, Object.freeze({ ...settings }));
    const currentSettings = (): Readonly<Record<string, unknown>> => this.liveSettings.get(grant.moduleId) ?? Object.freeze({});
    const context: ModuleRuntimeContextV2 = {
      moduleId: grant.moduleId,
      grantedPermissions: permissions,
      get approvedActionIds(): readonly string[] { return currentApprovedActionIds(); },
      has,
      get settings(): Readonly<Record<string, unknown>> { return currentSettings(); },
      scenes: this.scenes,
      state: Object.freeze({
        read: () => this.readState(grant),
        write: (value: AddOnPrivateStateV2) => this.writeState(grant, value),
      }),
      streamerbot: Object.freeze({
        runApprovedAction: (actionId: string, argumentsValue: AddOnActionArgumentsV2 = {}) => this.runAction(grant, actionId, argumentsValue),
        administerReward: (request: AddOnRewardAdministrationRequestV2) => this.administerReward(grant, request),
      }),
      schedule: Object.freeze({
        after: (delayMs: number, task: AddOnScheduledTaskV2) => this.schedule(grant, delayMs, task),
        cancel: (taskId: string) => this.cancel(grant, taskId),
      }),
      overlay: Object.freeze({
        publish: (topic: string, payload: Readonly<Record<string, z.infer<typeof jsonValueV2Schema>>>, options?: AddOnOverlayPublishOptionsV2) => this.publishOverlay(grant, topic, payload, options),
        onLifecycle: (listener: (event: AddOnOverlayLifecycleV2) => void) => this.subscribeOverlayLifecycle(grant, listener),
      }),
      mediaSlot: Object.freeze({
        current: () => this.currentMediaSlot(grant),
        acquire: (request: AddOnMediaSlotRequestV2) => this.acquireMediaSlot(grant, request),
        release: (leaseId: string) => this.releaseMediaSlot(grant, leaseId),
        onChange: (listener: (state: AddOnMediaSlotStateV2) => void | Promise<void>) => this.subscribeMediaSlot(grant, listener),
      }),
      mediaCache: Object.freeze({ fetch: (request: ClipMediaCacheRequest) => this.cacheMedia(grant, request) }),
      snapshot: Object.freeze({ capture: (request: AddOnSnapshotCaptureRequestV2) => this.captureSnapshot(grant, request) }),
      audioFolder: Object.freeze({ list: (folder: string) => this.listAudioFolder(grant, folder) }),
      broadcast: Object.freeze({
        app: () => this.broadcastCall(grant, 'broadcast.app', async (control) => await control.app()),
        switchScene: (sceneName: string) => this.broadcastCall(grant, 'broadcast.switch-scene', async (control) => { await control.switchScene(broadcastName(sceneName, 'scene')); }),
        setFilter: (sourceName: string, filterName: string, enabled: boolean) => this.broadcastCall(grant, 'broadcast.set-filter', async (control) => { await control.setFilter(broadcastName(sourceName, 'source'), broadcastName(filterName, 'filter'), enabled); }),
        spinSource: (sourceName: string, seconds: number) => this.broadcastCall(grant, 'broadcast.spin-source', async (control) => {
          if (typeof seconds !== 'number' || !Number.isFinite(seconds)) throw new Error('seconds must be a number.');
          await control.spinSource(broadcastName(sourceName, 'source'), Math.max(1, Math.min(5, seconds)));
        }),
        stopStreaming: () => this.broadcastCall(grant, 'broadcast.stop-streaming', async (control) => { await control.stopStreaming(); }),
        runEffect: (effect: AddOnBroadcastEffectV2, target: string, seconds: number) => this.broadcastCall(grant, 'broadcast.run-effect', async (control) => {
          if (!BROADCAST_EFFECTS.includes(effect)) throw new Error('effect must be blackout, pixelate or barrel-roll.');
          if (typeof seconds !== 'number' || !Number.isFinite(seconds)) throw new Error('seconds must be a number.');
          await control.runEffect(effect, broadcastName(target, 'target'), Math.max(1, Math.min(600, Math.round(seconds))));
        }),
      }),
      coordination: Object.freeze({
        request: (request: AddOnCoordinationRequestV2) => this.requestCoordination(grant, request),
        release: (leaseId: string) => this.releaseCoordination(grant, leaseId, 'completed'),
        cancel: (requestId: string) => this.cancelCoordination(grant, requestId),
        current: (resource: string) => this.currentCoordination(grant, resource),
        onChange: (listener: (snapshot: AddOnCoordinationSnapshotV2) => void | Promise<void>) => this.subscribeCoordination(grant, listener),
      }),
      chat: Object.freeze({ send: (request: AddOnOutboundMessageRequestV2) => this.sendChat(grant, request) }),
      discord: Object.freeze({
        webhooks: () => this.discordWebhooks(grant),
        post: (request: AddOnDiscordPostRequestV2) => this.postDiscord(grant, request),
      }),
      provider: Object.freeze({ publishDonation: (request: AddOnProviderDonationRequestV2) => this.publishProviderDonation(grant, request) }),
      viewerFoundation: Object.freeze({
        provide: (provider: ViewerFoundationProviderV1) => this.provideViewerFoundation(grant, provider),
        getProjection: (query: ViewerFoundationProjectionQueryV1) => this.getViewerProjection(grant, query),
        mutate: (request: ViewerFoundationMutationRequestV1) => this.mutateViewerFoundation(grant, request),
        notifyDeleted: (viewerId: string) => this.notifyViewerDeleted(grant, viewerId),
        onDeleted: (listener: (viewerId: string) => void | Promise<void>) => this.subscribeViewerDeleted(grant, listener),
        publishPointsReward: (request: ViewerFoundationPointsRewardRequestV1) => this.publishPointsReward(grant, request),
      }),
      communityAnalytics: Object.freeze({
        provide: (provider: CommunityAnalyticsProviderV1) => this.provideCommunityAnalytics(grant, provider),
        getViewerProjection: (viewerId: string) => this.getCommunityAnalyticsViewerProjection(grant, viewerId),
        getSessionProjection: () => this.getCommunityAnalyticsSessionProjection(grant),
      }),
      community: Object.freeze({ get name(): string { return communityName(); } }),
      streaming: Object.freeze({ get live(): boolean | undefined { return streamingLive(); } }),
    };
    return Object.freeze(context);
  }

  /** The community name add-ons should use now: configured name, else the last real broadcaster channel, else a generic phrase. */
  public communityName(): string {
    let configured = '';
    try { configured = (this.dependencies.communityName?.() ?? '').trim(); } catch { /* Fall back to the observed channel. */ }
    return configured.slice(0, 60) || this.lastBroadcasterChannelName || DEFAULT_COMMUNITY_NAME;
  }

  /** Remembers the broadcaster channel of a live platform event so add-ons can name the community without configuration. */
  /** Runs an extension's event handler (and the timers it starts) with the event as its trigger. */
  public runWithTrigger<T>(event: Pick<NormalizedEvent, 'platform' | 'metadata'>, callback: () => T): T {
    return this.trigger.run(event, callback);
  }

  public observeEvent(event: Pick<NormalizedEvent, 'platform' | 'channel' | 'metadata'>): void {
    if (event.metadata.simulated || !COMMUNITY_CHANNEL_PLATFORMS.has(event.platform)) return;
    const name = event.channel.name.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 60);
    if (name === '' || PLACEHOLDER_CHANNEL_NAMES.has(name.toLowerCase())) return;
    this.lastBroadcasterChannelName = name;
  }

  public cleanup(moduleId: string): void {
    this.generations.set(moduleId, (this.generations.get(moduleId) ?? 0) + 1);
    for (const [taskId, entry] of this.scheduled) {
      if (entry.moduleId !== moduleId) continue;
      clearTimeout(entry.timer); this.scheduled.delete(taskId);
    }
    const activity = this.actionActivity.get(moduleId);
    if (activity !== undefined) {
      for (const controller of activity.controllers) controller.abort(new Error(`Add-on ${moduleId} stopped before its Streamer.bot action completed.`));
      this.actionActivity.delete(moduleId);
    }
    for (const unsubscribe of this.overlaySubscriptions.get(moduleId) ?? []) unsubscribe();
    this.overlaySubscriptions.delete(moduleId);
    this.mediaSlotListeners.delete(moduleId);
    if (this.mediaSlotLease?.grant.moduleId === moduleId) {
      clearTimeout(this.mediaSlotLease.timer); this.mediaSlotLease = undefined;
      void this.notifyMediaSlotChanged();
    }
    this.cleanupCoordination(moduleId);
    const outbound = this.outboundActivity.get(moduleId);
    if (outbound !== undefined) for (const controller of outbound.controllers) controller.abort(new Error(`Add-on ${moduleId} stopped before its outbound chat request completed.`));
    this.outboundActivity.delete(moduleId);
    for (const controller of this.discordActivity.get(moduleId)?.controllers ?? []) controller.abort(new Error(`Add-on ${moduleId} stopped before its Discord post completed.`));
    this.discordActivity.delete(moduleId);
    this.providerEventStarts.delete(moduleId);
    this.viewerDeletionListeners.delete(moduleId);
    if (this.viewerFoundationProvider?.grant.moduleId === moduleId) this.viewerFoundationProvider = undefined;
    if (this.communityAnalyticsProvider?.grant.moduleId === moduleId) this.communityAnalyticsProvider = undefined;
  }

  public diagnostics(): Readonly<Record<string, unknown>> {
    return {
      stateRoot: resolve(this.stateRoot),
      scheduledTasks: this.scheduled.size,
      actionRequests: Object.fromEntries([...this.actionActivity.entries()].map(([moduleId, activity]) => [moduleId, { pending: activity.pending, startsInCurrentWindow: activity.startedAt.filter((startedAt) => startedAt >= Date.now() - 60_000).length }])),
      outboundRequests: Object.fromEntries([...this.outboundActivity.entries()].map(([moduleId, activity]) => [moduleId, { pending: activity.pending, startsInCurrentWindow: activity.startedAt.filter((time) => time >= Date.now() - 60_000).length }])),
      providerEvents: Object.fromEntries([...this.providerEventStarts.entries()].map(([moduleId, starts]) => [moduleId, { startsInCurrentWindow: starts.filter((time) => time >= Date.now() - 60_000).length }])),
      viewerFoundation: { available: this.viewerFoundationProvider !== undefined, providerModuleId: this.viewerFoundationProvider?.grant.moduleId },
      viewerDeletionSubscribers: this.viewerDeletionListeners.size,
      communityAnalytics: { available: this.communityAnalyticsProvider !== undefined, providerModuleId: this.communityAnalyticsProvider?.grant.moduleId },
      mediaSlot: this.mediaSlotSnapshot(),
      coordination: Object.fromEntries([...new Set([...this.coordinationQueues.keys(), ...[...this.coordinationLeases.values()].map((lease) => lease.entry.request.resource)])].map((resource) => [resource, this.coordinationSnapshot(resource)])),
      limits: { maximumJsonBytes: MAXIMUM_JSON_BYTES, maximumRecordKeys: MAXIMUM_RECORD_KEYS, maximumArguments: MAXIMUM_ARGUMENTS, minimumDelayMs: MINIMUM_DELAY_MS, maximumDelayMs: MAXIMUM_DELAY_MS, maximumTimersPerModule: MAXIMUM_TIMERS_PER_MODULE, taskTimeoutMs: TASK_TIMEOUT_MS, maximumPendingActionsPerModule: MAXIMUM_PENDING_ACTIONS_PER_MODULE, maximumActionsPerMinute: MAXIMUM_ACTIONS_PER_MINUTE, maximumOutboundRequestsPerMinute: MAXIMUM_OUTBOUND_REQUESTS_PER_MINUTE, maximumProviderEventsPerMinute: MAXIMUM_PROVIDER_EVENTS_PER_MINUTE },
      modules: Object.fromEntries([...this.audits.entries()].map(([moduleId, audit]) => [moduleId, { ...audit }])),
      incidents: [...this.capabilityIncidents.values()].map((incident) => ({ ...incident, active: incident.recoveredAt === undefined })),
    };
  }

  /** Host-only emergency recovery. This is never exposed to add-on code. */
  public resetCoordination(resource?: string): Readonly<Record<string, unknown>> {
    if (resource !== undefined && !COORDINATION_RESOURCE.test(resource)) throw new Error('Invalid coordination resource.');
    const resources = resource === undefined
      ? new Set([...this.coordinationQueues.keys(), ...[...this.coordinationLeases.values()].map((lease) => lease.entry.request.resource)])
      : new Set([resource]);
    let cancelledQueued = 0; let cancelledActive = 0;
    for (const currentResource of resources) {
      const queue = this.coordinationQueues.get(currentResource) ?? [];
      this.coordinationQueues.delete(currentResource);
      for (const entry of queue) {
        if (entry.queueTimer !== undefined) clearTimeout(entry.queueTimer);
        entry.reject(new Error(`Coordination resource ${currentResource} was reset by the creator.`));
        cancelledQueued += 1;
      }
      for (const lease of [...this.coordinationLeases.values()]) {
        if (lease.entry.request.resource !== currentResource) continue;
        clearTimeout(lease.timer); this.coordinationLeases.delete(lease.leaseId); cancelledActive += 1;
      }
      void this.notifyCoordinationChanged(currentResource);
    }
    for (const key of [...this.coordinationCooldowns.keys()]) {
      if (resource === undefined || key.endsWith(`:${resource}`)) this.coordinationCooldowns.delete(key);
    }
    const mediaSlotCleared = this.mediaSlotLease !== undefined;
    if (this.mediaSlotLease !== undefined) { clearTimeout(this.mediaSlotLease.timer); this.mediaSlotLease = undefined; void this.notifyMediaSlotChanged(); }
    this.logger.warn('Add-on coordination reset by creator', { resource: resource ?? 'all', cancelledQueued, cancelledActive, mediaSlotCleared });
    return Object.freeze({ reset: true, resource: resource ?? 'all', cancelledQueued, cancelledActive, mediaSlotCleared });
  }

  private async readState(grant: ActiveModuleCapabilityGrant): Promise<AddOnPrivateStateV2> {
    this.require(grant, 'state.private', 'state.read');
    const path = this.statePath(grant.moduleId);
    try {
      const information = await stat(path);
      if (!information.isFile() || information.size > MAXIMUM_STATE_FILE_BYTES) throw new Error('Private add-on state is not a regular bounded file.');
      const cached = this.stateCache.get(grant.moduleId);
      if (cached !== undefined && cached.mtimeMs === information.mtimeMs && cached.size === information.size) {
        this.record(grant.moduleId, 'state.read', 'granted');
        // A copy, so a module that changes what it read without saving never changes what the next read returns.
        return Object.freeze(structuredClone(cached.value));
      }
      const source = await readFile(path, 'utf8');
      let decoded: unknown;
      try { decoded = JSON.parse(source) as unknown; }
      catch (error) { return await this.recoverInvalidState(grant, path, error); }
      let parsed: Record<string, z.infer<typeof jsonValueV2Schema>>;
      try { parsed = parseRecord(decoded, 'Private add-on state'); }
      catch (error) { return await this.recoverInvalidState(grant, path, error); }
      this.record(grant.moduleId, 'state.read', 'granted');
      this.stateCache.set(grant.moduleId, { value: parsed, json: JSON.stringify(parsed), mtimeMs: information.mtimeMs, size: information.size });
      return Object.freeze(structuredClone(parsed));
    } catch (error) {
      this.stateCache.delete(grant.moduleId);
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') { this.record(grant.moduleId, 'state.read', 'granted'); return Object.freeze({}); }
      this.record(grant.moduleId, 'state.read', 'failed'); throw error;
    }
  }

  private async recoverInvalidState(grant: ActiveModuleCapabilityGrant, path: string, error: unknown): Promise<AddOnPrivateStateV2> {
    const quarantinePath = `${path}.corrupt-${new Date().toISOString().replace(/[:.]/gu, '-')}-${randomUUID()}.json`;
    this.stateCache.delete(grant.moduleId);
    await rename(path, quarantinePath);
    await writeJsonAtomic(path, {});
    this.record(grant.moduleId, 'state.read', 'failed');
    this.logger.warn('Invalid add-on private state was quarantined and reset safely', { moduleId: grant.moduleId, quarantinePath, error });
    return Object.freeze({});
  }

  private async cacheMedia(grant: ActiveModuleCapabilityGrant, request: ClipMediaCacheRequest): Promise<ClipMediaCacheResult> {
    this.require(grant, 'media.cache', 'media.cache.fetch');
    const parsed = mediaCacheRequestSchema.parse(request);
    const host = new URL(parsed.sourceUrl).hostname.toLowerCase();
    if (!(host === 'twitchcdn.net' || host.endsWith('.twitchcdn.net') || host === 'ttvnw.net' || host.endsWith('.ttvnw.net') || TRUSTED_TWITCH_CLIP_ASSET.test(host) || TRUSTED_TWITCH_CLIP_CLOUDFRONT.test(host))) { this.record(grant.moduleId, 'media.cache.fetch', 'denied'); throw new CapabilityDeniedError(grant.moduleId, 'media.cache', 'Media cache accepts only Twitch CDN URLs.'); }
    if (this.dependencies.cacheClipMedia === undefined) { this.record(grant.moduleId, 'media.cache.fetch', 'failed'); throw new Error('Clip media caching is not available yet.'); }
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(new Error('Clip media cache request timed out.')), 35_000);
    try { const result = await this.dependencies.cacheClipMedia(grant.moduleId, parsed, controller.signal); this.record(grant.moduleId, 'media.cache.fetch', 'granted'); return Object.freeze(result); }
    catch (error) { this.record(grant.moduleId, 'media.cache.fetch', 'failed'); throw error; }
    finally { clearTimeout(timeout); }
  }

  private async listAudioFolder(grant: ActiveModuleCapabilityGrant, folder: string): Promise<{ readonly folder: string; readonly files: readonly { readonly name: string; readonly url: string; readonly bytes: number }[]; readonly skipped: number }> {
    this.require(grant, 'audio.folder', 'audio.folder.list');
    if (typeof folder !== 'string' || folder.length > 400) { this.record(grant.moduleId, 'audio.folder.list', 'denied'); throw new CapabilityDeniedError(grant.moduleId, 'audio.folder', 'folder must be a path of at most 400 characters.'); }
    if (this.dependencies.listAudioFolder === undefined) { this.record(grant.moduleId, 'audio.folder.list', 'failed'); throw new Error('Sound folders are not available yet.'); }
    try { const result = await this.dependencies.listAudioFolder(grant.moduleId, folder); this.record(grant.moduleId, 'audio.folder.list', 'granted'); return Object.freeze({ folder: result.folder, files: Object.freeze(result.files.map((file) => Object.freeze({ ...file }))), skipped: result.skipped }); }
    catch (error) { this.record(grant.moduleId, 'audio.folder.list', 'failed'); throw error; }
  }

  private async captureSnapshot(grant: ActiveModuleCapabilityGrant, request: AddOnSnapshotCaptureRequestV2): Promise<{ readonly photoId: string; readonly photoUrl: string; readonly token: string }> {
    this.require(grant, 'media.snapshot', 'media.snapshot.capture');
    if (this.dependencies.captureSnapshot === undefined) { this.record(grant.moduleId, 'media.snapshot.capture', 'failed'); throw new Error('Snap pictures are not available yet.'); }
    try { const result = await this.dependencies.captureSnapshot(grant.moduleId, request); this.record(grant.moduleId, 'media.snapshot.capture', 'granted'); return Object.freeze({ ...result }); }
    catch (error) { this.record(grant.moduleId, 'media.snapshot.capture', 'failed'); throw error; }
  }

  private async broadcastCall<T>(grant: ActiveModuleCapabilityGrant, operation: string, run: (control: BrokerBroadcastControl) => Promise<T>): Promise<T> {
    this.require(grant, 'broadcast.control', operation);
    const control = this.dependencies.broadcast;
    if (control === undefined) { this.record(grant.moduleId, operation, 'failed'); throw new Error('Streaming app control is not available yet.'); }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([run(control), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { reject(new Error('The streaming app did not answer in time.')); }, BROADCAST_TIMEOUT_MS); })]);
      this.record(grant.moduleId, operation, 'granted');
      return result;
    } catch (error) { this.record(grant.moduleId, operation, 'failed'); throw error; }
    finally { if (timer !== undefined) clearTimeout(timer); }
  }

  /** Saves run one at a time per module, so the remembered copy always matches the file that was written last. */
  private async writeState(grant: ActiveModuleCapabilityGrant, value: AddOnPrivateStateV2): Promise<void> {
    this.require(grant, 'state.private', 'state.write');
    const previous = this.stateWrites.get(grant.moduleId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.writeStateNow(grant, value));
    this.stateWrites.set(grant.moduleId, next);
    void next.catch(() => undefined).finally(() => { if (this.stateWrites.get(grant.moduleId) === next) this.stateWrites.delete(grant.moduleId); });
    await next;
  }

  private async writeStateNow(grant: ActiveModuleCapabilityGrant, value: AddOnPrivateStateV2): Promise<void> {
    const parsed = parseRecord(value, 'Private add-on state');
    const json = JSON.stringify(parsed);
    const bytes = Buffer.byteLength(json);
    if (bytes > MAXIMUM_STATE_JSON_BYTES) throw new Error(`Private add-on state exceeds ${String(MAXIMUM_STATE_JSON_BYTES)} bytes.`);
    if (bytes > STATE_WARNING_BYTES && !this.stateSizeWarned.has(grant.moduleId)) {
      this.stateSizeWarned.add(grant.moduleId);
      this.logger.warn('Add-on private state is close to its size limit', { moduleId: grant.moduleId, bytes, limitBytes: MAXIMUM_STATE_JSON_BYTES });
    }
    try {
      // Saving exactly what is already on disk is skipped: many modules save after every event even when nothing changed.
      const path = this.statePath(grant.moduleId);
      const cached = this.stateCache.get(grant.moduleId);
      if (cached?.json === json) {
        const information = await stat(path).catch(() => undefined);
        if (information?.mtimeMs === cached.mtimeMs && information.size === cached.size) { this.record(grant.moduleId, 'state.write', 'granted'); return; }
      }
      if (['thsv.first-five', 'thsv.fan-crown', 'thsv.village-roll-call', 'thsv.community-analytics', 'thsv.lurk-tracker', 'thsv.chat-play-pack', 'thsv.critter-catch'].includes(grant.moduleId)) {
        const previous = await this.readState(grant);
        if (await archiveTrackerRollover(resolve(this.stateRoot, '..', '..', 'reports', 'monthly'), grant.moduleId, previous, parsed)) this.logger.info('Monthly tracker recap saved before reset', { moduleId: grant.moduleId });
      }
      await writeJsonAtomic(path, parsed);
      const written = await stat(path).catch(() => undefined);
      if (written === undefined) this.stateCache.delete(grant.moduleId);
      else this.stateCache.set(grant.moduleId, { value: parsed, json, mtimeMs: written.mtimeMs, size: written.size });
      this.record(grant.moduleId, 'state.write', 'granted');
    }
    catch (error) { this.stateCache.delete(grant.moduleId); this.record(grant.moduleId, 'state.write', 'failed'); throw error; }
  }

  /** The module's current creator-approved action IDs (live; reflects saves made after start). */
  public approvedActionIdsFor(moduleId: string): readonly string[] {
    return this.liveApprovedActionIds.get(moduleId) ?? [];
  }

  /**
   * Replaces a running module's approved Streamer.bot action IDs after the creator saved a new
   * grant. Returns false when no context exists for the module in this run (it is not loaded),
   * in which case the saved install record applies when it next loads.
   */
  public updateApprovedActionIds(moduleId: string, actionIds: readonly string[]): boolean {
    if (!this.liveApprovedActionIds.has(moduleId)) return false;
    const validated = validateGrant({ moduleId, permissions: [], approvedActionIds: actionIds });
    this.liveApprovedActionIds.set(moduleId, validated.approvedActionIds);
    this.logger.info('Add-on Streamer.bot action approvals applied live', { moduleId, approvedActions: validated.approvedActionIds.length });
    return true;
  }

  private async administerReward(grant: ActiveModuleCapabilityGrant, request: AddOnRewardAdministrationRequestV2): Promise<void> {
    this.require(grant, 'rewards.administer', 'streamerbot.administerReward');
    const parsed = addOnRewardAdministrationSchema.safeParse(request);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Reward administration request is invalid.');
    if (this.dependencies.administerReward === undefined) return this.deny(grant.moduleId, 'rewards.administer', 'streamerbot.administerReward', 'Reward administration needs Streamer.bot output and the Reward Administration action.');
    const cutoff = Date.now() - 60_000;
    const recent = (this.rewardAdministrationActivity.get(grant.moduleId) ?? []).filter((at) => at >= cutoff);
    if (recent.length >= MAXIMUM_ACTIONS_PER_MINUTE) return this.deny(grant.moduleId, 'rewards.administer', 'streamerbot.administerReward', `The add-on exceeded ${String(MAXIMUM_ACTIONS_PER_MINUTE)} reward changes per minute.`);
    this.rewardAdministrationActivity.set(grant.moduleId, [...recent, Date.now()]);
    try {
      await this.dependencies.administerReward({ ...parsed.data, approvedByCreator: true });
      this.record(grant.moduleId, 'rewards.administer', 'granted');
    } catch (error) {
      this.record(grant.moduleId, 'rewards.administer', 'failed');
      throw error;
    }
  }

  private async runAction(grant: ActiveModuleCapabilityGrant, actionId: string, argumentsValue: AddOnActionArgumentsV2): Promise<void> {
    this.require(grant, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action');
    if (!ACTION_ID.test(actionId) || !this.approvedActionIdsFor(grant.moduleId).includes(actionId)) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', 'The requested Streamer.bot action ID is not creator-approved for this add-on.');
    if (isProtectedFrameworkActionId(actionId)) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', 'Add-ons cannot dispatch StreamBridge framework actions.');
    const parsed = parseRecord(argumentsValue, 'Streamer.bot action arguments');
    if (Object.keys(parsed).length > MAXIMUM_ARGUMENTS) throw new Error(`Streamer.bot action arguments may contain at most ${String(MAXIMUM_ARGUMENTS)} keys.`);
    assertBoundedJson(parsed, 'Streamer.bot action arguments');
    if (this.dependencies.runStreamerBotAction === undefined) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', 'Streamer.bot action dispatch is unavailable.');
    if (grant.moduleId === VOICE_RELAY_MODULE_ID && actionId.toLowerCase() === VOICE_RELAY_SPEAK_ACTION_ID && this.dependencies.prepareStreamerBotAction === undefined) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', 'Voice Relay secure speech handoff is unavailable.');
    const activity = this.actionActivity.get(grant.moduleId) ?? { pending: 0, startedAt: [], controllers: new Set<AbortController>() };
    const cutoff = Date.now() - 60_000;
    while ((activity.startedAt[0] ?? Number.POSITIVE_INFINITY) < cutoff) activity.startedAt.shift();
    if (activity.pending >= MAXIMUM_PENDING_ACTIONS_PER_MODULE) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', `The add-on already has ${String(MAXIMUM_PENDING_ACTIONS_PER_MODULE)} pending Streamer.bot actions.`);
    if (activity.startedAt.length >= MAXIMUM_ACTIONS_PER_MINUTE) return this.deny(grant.moduleId, 'streamerbot.run-approved-action', 'streamerbot.run-approved-action', `The add-on exceeded ${String(MAXIMUM_ACTIONS_PER_MINUTE)} Streamer.bot actions per minute.`);
    const controller = new AbortController(); activity.pending += 1; activity.startedAt.push(Date.now()); activity.controllers.add(controller); this.actionActivity.set(grant.moduleId, activity);
    const relayToken = addOnRelayAuthorizer.issue(grant.moduleId);
    // The matching "accepted" or "failed" line carries the duration, so the start is only logged when debugging.
    this.logger.debug('Add-on Streamer.bot action dispatch started', { moduleId: grant.moduleId, actionId });
    const dispatchStartedAt = Date.now();
    let accepted = false;
    let disposePreparedAction: (accepted: boolean) => Promise<void> = async () => undefined;
    try {
      const prepared = this.dependencies.prepareStreamerBotAction === undefined
        ? { argumentsValue: parsed, dispose: disposePreparedAction }
        : await this.dependencies.prepareStreamerBotAction(grant.moduleId, actionId, parsed);
      disposePreparedAction = prepared.dispose;
      await this.dependencies.runStreamerBotAction(actionId, { ...prepared.argumentsValue, thsvAddonRelayToken: relayToken }, controller.signal);
      accepted = true;
      this.record(grant.moduleId, 'streamerbot.run-approved-action', 'granted');
      if (this.streamerBotOfflineModules.delete(grant.moduleId)) this.logger.info('Add-on Streamer.bot actions are reaching Streamer.bot again', { moduleId: grant.moduleId });
      this.logger.info('Add-on Streamer.bot action dispatch accepted', { moduleId: grant.moduleId, actionId, durationMs: Date.now() - dispatchStartedAt });
    }
    catch (error) {
      this.record(grant.moduleId, 'streamerbot.run-approved-action', 'failed');
      // While Streamer.bot is closed, periodic add-ons fail every few minutes. Report the outage once
      // per add-on and keep the repeats at debug level so real failures stay visible in the log.
      if (error instanceof Error && error.message === 'Streamer.bot is unavailable') {
        if (this.streamerBotOfflineModules.has(grant.moduleId)) this.logger.debug('Add-on Streamer.bot action skipped while Streamer.bot is unavailable', { moduleId: grant.moduleId, actionId });
        else { this.streamerBotOfflineModules.add(grant.moduleId); this.logger.warn('Add-on Streamer.bot actions are waiting for Streamer.bot to reconnect', { moduleId: grant.moduleId, actionId }); }
      } else if (error instanceof Error && error.name === 'VoiceRelayUnconfirmedError') this.logger.warn('Speaker.bot is holding a read-out', { moduleId: grant.moduleId, actionId, detail: error.message });
      else this.logger.error('Add-on Streamer.bot action dispatch failed', { moduleId: grant.moduleId, actionId, error });
      throw error;
    }
    finally {
      await disposePreparedAction(accepted).catch((error: unknown) => this.logger.warn('Prepared Streamer.bot action cleanup failed', { moduleId: grant.moduleId, actionId, error }));
      activity.pending -= 1; activity.controllers.delete(controller);
    }
  }

  private schedule(grant: ActiveModuleCapabilityGrant, delayMs: number, task: () => void | Promise<void>): string {
    this.require(grant, 'schedule.bounded', 'schedule.after');
    if (!Number.isInteger(delayMs) || delayMs < MINIMUM_DELAY_MS || delayMs > MAXIMUM_DELAY_MS) throw new Error(`Scheduled delays must be integer milliseconds from ${String(MINIMUM_DELAY_MS)} through ${String(MAXIMUM_DELAY_MS)}.`);
    if (typeof task !== 'function') throw new Error('Scheduled task must be a function.');
    const active = [...this.scheduled.values()].filter((entry) => entry.moduleId === grant.moduleId).length;
    if (active >= MAXIMUM_TIMERS_PER_MODULE) return this.deny(grant.moduleId, 'schedule.bounded', 'schedule.after', `The add-on already has the maximum ${String(MAXIMUM_TIMERS_PER_MODULE)} scheduled tasks.`);
    const taskId = randomUUID();
    const timer = setTimeout(() => {
      this.scheduled.delete(taskId);
      void this.runScheduledTask(grant, taskId, task);
    }, delayMs);
    this.scheduled.set(taskId, { moduleId: grant.moduleId, timer });
    this.record(grant.moduleId, 'schedule.after', 'granted');
    return taskId;
  }

  private cancel(grant: ActiveModuleCapabilityGrant, taskId: string): boolean {
    this.require(grant, 'schedule.bounded', 'schedule.cancel');
    const moduleId = grant.moduleId;
    const entry = this.scheduled.get(taskId);
    if (entry === undefined || entry.moduleId !== moduleId) return false;
    clearTimeout(entry.timer); this.scheduled.delete(taskId); this.record(moduleId, 'schedule.cancel', 'granted'); return true;
  }

  private async runScheduledTask(grant: ActiveModuleCapabilityGrant, taskId: string, task: () => void | Promise<void>): Promise<void> {
    const moduleId = grant.moduleId;
    if (!this.isActive(grant)) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        Promise.resolve().then(task),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`Scheduled add-on task ${taskId} exceeded ${String(TASK_TIMEOUT_MS)} ms.`)), TASK_TIMEOUT_MS); }),
      ]);
      this.record(moduleId, 'schedule.fire', 'granted');
    } catch (error) {
      this.record(moduleId, 'schedule.fire', 'failed');
      this.logger.error('Scheduled add-on task failed', { moduleId, taskId, error });
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }

  private async publishOverlay(grant: ActiveModuleCapabilityGrant, topic: string, payload: Readonly<Record<string, unknown>>, options?: AddOnOverlayPublishOptionsV2): Promise<void> {
    this.require(grant, 'overlay.publish', 'overlay.publish');
    const suffix = topic.startsWith(`${grant.moduleId}.`) ? topic.slice(grant.moduleId.length + 1) : '';
    if (!OVERLAY_TOPIC_SUFFIX.test(suffix)) throw new Error(`Overlay topic must begin with ${grant.moduleId}. and use dotted identifiers.`);
    const parsed = parseRecord(payload, 'Overlay payload'); assertBoundedJson(parsed, 'Overlay payload');
    const parsedOptions = options === undefined ? undefined : overlayPublishOptionsSchema.parse(options);
    const chatMessage = overlayChatMessage(grant.moduleId, topic, parsed, this.liveSettings.get(grant.moduleId) ?? {});
    if (chatMessage !== undefined && this.dependencies.overlayOutput !== undefined) {
      const output = this.dependencies.overlayOutput;
      const plan = overlayOutputPlan(output.mode(grant.moduleId), output.overlayOpen(grant.moduleId));
      if (plan.chat) void this.sendOverlayResultToChat(grant.moduleId, chatMessage, parsed);
      if (!plan.overlay) { this.record(grant.moduleId, 'overlay.publish', 'granted'); return; }
    }
    if (this.dependencies.publishOverlay === undefined) return this.deny(grant.moduleId, 'overlay.publish', 'overlay.publish', 'The hosted add-on overlay contract is not available yet.');
    try {
      if (parsedOptions === undefined) await this.dependencies.publishOverlay(grant.moduleId, topic, parsed);
      else await this.dependencies.publishOverlay(grant.moduleId, topic, parsed, parsedOptions);
      this.record(grant.moduleId, 'overlay.publish', 'granted');
    }
    catch (error) { this.record(grant.moduleId, 'overlay.publish', 'failed'); throw error; }
  }

  private requestCoordination(grant: ActiveModuleCapabilityGrant, request: AddOnCoordinationRequestV2): AddOnCoordinationTicketV2 {
    this.require(grant, 'coordination.use', 'coordination.request');
    const parsed = coordinationRequestSchema.parse(request);
    const cooldownUntil = this.coordinationCooldowns.get(`${grant.moduleId}:${parsed.resource}`) ?? 0;
    if (cooldownUntil > Date.now()) return this.deny(grant.moduleId, 'coordination.use', 'coordination.request', `Coordination resource ${parsed.resource} is cooling down for this add-on.`);
    const queuedCount = [...this.coordinationQueues.values()].reduce((total, entries) => total + entries.length, 0);
    if (queuedCount >= MAXIMUM_COORDINATION_QUEUE) return this.deny(grant.moduleId, 'coordination.use', 'coordination.request', 'The shared coordination queue is full.');
    const requestId = randomUUID();
    let resolveReady!: (value: AddOnCoordinationGrantV2) => void;
    let rejectReady!: (error: Error) => void;
    const ready = new Promise<AddOnCoordinationGrantV2>((resolvePromise, rejectPromise) => { resolveReady = resolvePromise; rejectReady = rejectPromise; });
    const entry: CoordinationEntry = { grant, requestId, request: parsed, queuedAt: Date.now(), resolve: resolveReady, reject: rejectReady };
    const blocking = this.blockingCoordinationLease(parsed.resource);
    const immediate = parsed.mode === 'independent' || parsed.mode === 'background' || blocking === undefined;
    if (immediate) {
      this.activateCoordination(entry);
      this.record(grant.moduleId, 'coordination.request', 'granted');
      return Object.freeze({ requestId, status: 'active' as const, ready });
    }
    if (parsed.priority > blocking.entry.request.priority) {
      this.endCoordinationLease(blocking, 'skipped', false);
      this.activateCoordination(entry);
      this.record(grant.moduleId, 'coordination.request', 'granted');
      return Object.freeze({ requestId, status: 'active' as const, ready });
    }
    const queue = this.coordinationQueues.get(parsed.resource) ?? [];
    queue.push(entry);
    queue.sort((left, right) => right.request.priority - left.request.priority || left.queuedAt - right.queuedAt);
    this.coordinationQueues.set(parsed.resource, queue);
    entry.queueTimer = setTimeout(() => {
      const activeQueue = this.coordinationQueues.get(parsed.resource) ?? [];
      const index = activeQueue.findIndex((candidate) => candidate.requestId === requestId);
      if (index < 0) return;
      activeQueue.splice(index, 1);
      if (activeQueue.length === 0) this.coordinationQueues.delete(parsed.resource);
      entry.reject(new Error(parsed.skippable ? `Skippable coordination request ${requestId} expired in the queue.` : `Coordination request ${requestId} timed out in the queue.`));
      this.record(grant.moduleId, 'coordination.timeout', 'failed');
      void this.notifyCoordinationChanged(parsed.resource);
    }, parsed.timeoutMs);
    this.record(grant.moduleId, 'coordination.request', 'granted');
    void this.notifyCoordinationChanged(parsed.resource);
    return Object.freeze({ requestId, status: 'queued' as const, ready });
  }

  private activateCoordination(entry: CoordinationEntry): void {
    if (entry.queueTimer !== undefined) clearTimeout(entry.queueTimer);
    const leaseId = randomUUID();
    const startedAt = Date.now();
    const expiresAt = startedAt + entry.request.timeoutMs;
    const timer = setTimeout(() => {
      const lease = this.coordinationLeases.get(leaseId);
      if (lease !== undefined) this.endCoordinationLease(lease, 'timed-out');
    }, entry.request.timeoutMs);
    const lease: CoordinationLease = { entry, leaseId, startedAt, expiresAt, timer };
    this.coordinationLeases.set(leaseId, lease);
    entry.resolve(Object.freeze({ requestId: entry.requestId, leaseId, resource: entry.request.resource, mode: entry.request.mode, priority: entry.request.priority, startedAt: new Date(startedAt).toISOString(), expiresAt: new Date(expiresAt).toISOString() }));
    void this.notifyCoordinationChanged(entry.request.resource);
  }

  private async releaseCoordination(grant: ActiveModuleCapabilityGrant, leaseId: string, result: 'completed' | 'cancelled'): Promise<boolean> {
    this.require(grant, 'coordination.use', 'coordination.release');
    if (!ACTION_ID.test(leaseId)) throw new Error('Coordination leaseId must be a UUID.');
    const lease = this.coordinationLeases.get(leaseId);
    if (lease === undefined || lease.entry.grant.moduleId !== grant.moduleId) return false;
    this.endCoordinationLease(lease, result);
    this.record(grant.moduleId, 'coordination.release', 'granted');
    return true;
  }

  private async cancelCoordination(grant: ActiveModuleCapabilityGrant, requestId: string): Promise<boolean> {
    this.require(grant, 'coordination.use', 'coordination.cancel');
    if (!ACTION_ID.test(requestId)) throw new Error('Coordination requestId must be a UUID.');
    for (const [resource, queue] of this.coordinationQueues) {
      const index = queue.findIndex((entry) => entry.requestId === requestId && entry.grant.moduleId === grant.moduleId);
      if (index < 0) continue;
      const [entry] = queue.splice(index, 1);
      if (entry?.queueTimer !== undefined) clearTimeout(entry.queueTimer);
      entry?.reject(new Error(`Coordination request ${requestId} was cancelled.`));
      if (queue.length === 0) this.coordinationQueues.delete(resource);
      this.record(grant.moduleId, 'coordination.cancel', 'granted');
      await this.notifyCoordinationChanged(resource);
      return true;
    }
    const lease = [...this.coordinationLeases.values()].find((candidate) => candidate.entry.requestId === requestId && candidate.entry.grant.moduleId === grant.moduleId);
    if (lease === undefined) return false;
    this.endCoordinationLease(lease, 'cancelled');
    this.record(grant.moduleId, 'coordination.cancel', 'granted');
    return true;
  }

  private currentCoordination(grant: ActiveModuleCapabilityGrant, resource: string): AddOnCoordinationSnapshotV2 {
    this.require(grant, 'coordination.use', 'coordination.current');
    if (!COORDINATION_RESOURCE.test(resource)) throw new Error('Invalid coordination resource.');
    this.record(grant.moduleId, 'coordination.current', 'granted');
    return this.coordinationSnapshot(resource);
  }

  private subscribeCoordination(grant: ActiveModuleCapabilityGrant, listener: (snapshot: AddOnCoordinationSnapshotV2) => void | Promise<void>): () => void {
    this.require(grant, 'coordination.use', 'coordination.onChange');
    if (typeof listener !== 'function') throw new Error('Coordination listener must be a function.');
    const entry: CoordinationListener = { grant, listener };
    const listeners = this.coordinationListeners.get(grant.moduleId) ?? new Set<CoordinationListener>();
    listeners.add(entry); this.coordinationListeners.set(grant.moduleId, listeners);
    this.record(grant.moduleId, 'coordination.onChange', 'granted');
    let active = true;
    return () => { if (!active) return; active = false; listeners.delete(entry); if (listeners.size === 0) this.coordinationListeners.delete(grant.moduleId); };
  }

  private coordinationSnapshot(resource: string): AddOnCoordinationSnapshotV2 {
    const active = [...this.coordinationLeases.values()].filter((lease) => lease.entry.request.resource === resource).map((lease) => Object.freeze({ moduleId: lease.entry.grant.moduleId, leaseId: lease.leaseId, mode: lease.entry.request.mode, priority: lease.entry.request.priority, expiresAt: new Date(lease.expiresAt).toISOString() }));
    const queued = (this.coordinationQueues.get(resource) ?? []).map((entry) => Object.freeze({ moduleId: entry.grant.moduleId, requestId: entry.requestId, mode: entry.request.mode, priority: entry.request.priority }));
    return Object.freeze({ resource, active: Object.freeze(active), queued: Object.freeze(queued) });
  }

  private blockingCoordinationLease(resource: string): CoordinationLease | undefined {
    return [...this.coordinationLeases.values()].find((lease) => lease.entry.request.resource === resource && (lease.entry.request.mode === 'exclusive' || lease.entry.request.mode === 'queueable'));
  }

  private endCoordinationLease(lease: CoordinationLease, _result: 'completed' | 'cancelled' | 'timed-out' | 'skipped', processQueue = true): void {
    clearTimeout(lease.timer);
    this.coordinationLeases.delete(lease.leaseId);
    if (lease.entry.request.cooldownMs > 0) this.coordinationCooldowns.set(`${lease.entry.grant.moduleId}:${lease.entry.request.resource}`, Date.now() + lease.entry.request.cooldownMs);
    if (processQueue) this.processCoordinationQueue(lease.entry.request.resource);
    void this.notifyCoordinationChanged(lease.entry.request.resource);
  }

  private processCoordinationQueue(resource: string): void {
    if (this.blockingCoordinationLease(resource) !== undefined) return;
    const queue = this.coordinationQueues.get(resource);
    if (queue === undefined || queue.length === 0) return;
    const entry = queue.shift();
    if (queue.length === 0) this.coordinationQueues.delete(resource);
    if (entry !== undefined && this.isActive(entry.grant)) this.activateCoordination(entry);
    else if (entry !== undefined) { if (entry.queueTimer !== undefined) clearTimeout(entry.queueTimer); entry.reject(new Error(`Add-on ${entry.grant.moduleId} stopped while waiting for coordination.`)); this.processCoordinationQueue(resource); }
  }

  private cleanupCoordination(moduleId: string): void {
    const affected = new Set<string>();
    this.coordinationListeners.delete(moduleId);
    for (const [resource, queue] of this.coordinationQueues) {
      const removed = queue.filter((entry) => entry.grant.moduleId === moduleId);
      if (removed.length === 0) continue;
      affected.add(resource);
      for (const entry of removed) { if (entry.queueTimer !== undefined) clearTimeout(entry.queueTimer); entry.reject(new Error(`Add-on ${moduleId} stopped while waiting for coordination.`)); }
      const remaining = queue.filter((entry) => entry.grant.moduleId !== moduleId);
      if (remaining.length === 0) this.coordinationQueues.delete(resource); else this.coordinationQueues.set(resource, remaining);
    }
    for (const lease of [...this.coordinationLeases.values()]) {
      if (lease.entry.grant.moduleId !== moduleId) continue;
      affected.add(lease.entry.request.resource); this.endCoordinationLease(lease, 'cancelled', false);
    }
    for (const key of [...this.coordinationCooldowns.keys()]) if (key.startsWith(`${moduleId}:`)) this.coordinationCooldowns.delete(key);
    for (const resource of affected) { this.processCoordinationQueue(resource); void this.notifyCoordinationChanged(resource); }
  }

  private async notifyCoordinationChanged(resource: string): Promise<void> {
    const snapshot = this.coordinationSnapshot(resource);
    for (const listeners of this.coordinationListeners.values()) for (const entry of [...listeners]) {
      if (!this.isActive(entry.grant)) continue;
      try { await withTimeout(Promise.resolve(entry.listener(snapshot)), COORDINATION_LISTENER_TIMEOUT_MS, `Coordination listener for ${entry.grant.moduleId}`); }
      catch (error) { this.record(entry.grant.moduleId, 'coordination.onChange', 'failed'); this.logger.warn('Add-on coordination listener failed', { moduleId: entry.grant.moduleId, resource, error }); }
    }
  }

  private currentMediaSlot(grant: ActiveModuleCapabilityGrant): AddOnMediaSlotStateV2 {
    this.require(grant, 'media.exclusive', 'mediaSlot.current');
    this.expireMediaSlotIfNeeded();
    this.record(grant.moduleId, 'mediaSlot.current', 'granted');
    return this.mediaSlotSnapshot();
  }

  private async acquireMediaSlot(grant: ActiveModuleCapabilityGrant, request: AddOnMediaSlotRequestV2): Promise<AddOnMediaSlotLeaseV2> {
    this.require(grant, 'media.exclusive', 'mediaSlot.acquire');
    const parsed = mediaSlotRequestSchema.parse(request);
    this.expireMediaSlotIfNeeded();
    const current = this.mediaSlotLease;
    if (current !== undefined && current.grant.moduleId !== grant.moduleId && current.priority >= parsed.priority) {
      this.record(grant.moduleId, 'mediaSlot.acquire', 'denied');
      return Object.freeze({ acquired: false, ...this.mediaSlotSnapshot() });
    }
    if (current !== undefined) clearTimeout(current.timer);
    const leaseId = randomUUID(); const expiresAt = Date.now() + parsed.durationMs;
    const timer = setTimeout(() => {
      if (this.mediaSlotLease?.leaseId !== leaseId) return;
      this.mediaSlotLease = undefined;
      void this.notifyMediaSlotChanged();
    }, parsed.durationMs);
    this.mediaSlotLease = { grant, leaseId, priority: parsed.priority, expiresAt, timer };
    this.record(grant.moduleId, 'mediaSlot.acquire', 'granted');
    await this.notifyMediaSlotChanged();
    return Object.freeze({ acquired: true, ownerModuleId: grant.moduleId, leaseId, priority: parsed.priority, expiresAt: new Date(expiresAt).toISOString() });
  }

  private async releaseMediaSlot(grant: ActiveModuleCapabilityGrant, leaseId: string): Promise<boolean> {
    this.require(grant, 'media.exclusive', 'mediaSlot.release');
    if (!ACTION_ID.test(leaseId)) throw new Error('Media slot leaseId must be a UUID.');
    const current = this.mediaSlotLease;
    if (current === undefined || current.grant.moduleId !== grant.moduleId || current.leaseId !== leaseId) return false;
    clearTimeout(current.timer); this.mediaSlotLease = undefined;
    this.record(grant.moduleId, 'mediaSlot.release', 'granted');
    await this.notifyMediaSlotChanged();
    return true;
  }

  private subscribeMediaSlot(grant: ActiveModuleCapabilityGrant, listener: (state: AddOnMediaSlotStateV2) => void | Promise<void>): () => void {
    this.require(grant, 'media.exclusive', 'mediaSlot.onChange');
    if (typeof listener !== 'function') throw new Error('Media slot listener must be a function.');
    const entry: MediaSlotListener = { grant, listener };
    const listeners = this.mediaSlotListeners.get(grant.moduleId) ?? new Set<MediaSlotListener>();
    listeners.add(entry); this.mediaSlotListeners.set(grant.moduleId, listeners);
    this.record(grant.moduleId, 'mediaSlot.onChange', 'granted');
    let active = true;
    return () => { if (!active) return; active = false; listeners.delete(entry); if (listeners.size === 0) this.mediaSlotListeners.delete(grant.moduleId); };
  }

  private mediaSlotSnapshot(): AddOnMediaSlotStateV2 {
    const lease = this.mediaSlotLease;
    return lease === undefined ? Object.freeze({}) : Object.freeze({ ownerModuleId: lease.grant.moduleId, leaseId: lease.leaseId, priority: lease.priority, expiresAt: new Date(lease.expiresAt).toISOString() });
  }

  private expireMediaSlotIfNeeded(): void {
    if (this.mediaSlotLease === undefined || this.mediaSlotLease.expiresAt > Date.now()) return;
    clearTimeout(this.mediaSlotLease.timer); this.mediaSlotLease = undefined;
    void this.notifyMediaSlotChanged();
  }

  private async notifyMediaSlotChanged(): Promise<void> {
    const snapshot = this.mediaSlotSnapshot();
    for (const listeners of this.mediaSlotListeners.values()) {
      for (const entry of [...listeners]) {
        if (!this.isActive(entry.grant)) continue;
        try { await withTimeout(Promise.resolve(entry.listener(snapshot)), MEDIA_LISTENER_TIMEOUT_MS, `Media slot listener for ${entry.grant.moduleId}`); }
        catch (error) { this.record(entry.grant.moduleId, 'mediaSlot.onChange', 'failed'); this.logger.warn('Add-on media slot listener failed', { moduleId: entry.grant.moduleId, error }); }
      }
    }
  }

  private subscribeOverlayLifecycle(grant: ActiveModuleCapabilityGrant, listener: (event: AddOnOverlayLifecycleV2) => void): () => void {
    this.require(grant, 'overlay.publish', 'overlay.lifecycle.subscribe');
    if (typeof listener !== 'function') throw new Error('Overlay lifecycle listener must be a function.');
    if (this.dependencies.subscribeOverlayLifecycle === undefined) return this.deny(grant.moduleId, 'overlay.publish', 'overlay.lifecycle.subscribe', 'Overlay lifecycle reports are unavailable.');
    const unsubscribeDependency = this.dependencies.subscribeOverlayLifecycle(grant.moduleId, listener);
    const subscriptions = this.overlaySubscriptions.get(grant.moduleId) ?? new Set<() => void>();
    let active = true;
    const unsubscribe = (): void => { if (!active) return; active = false; unsubscribeDependency(); subscriptions.delete(unsubscribe); };
    subscriptions.add(unsubscribe); this.overlaySubscriptions.set(grant.moduleId, subscriptions); this.record(grant.moduleId, 'overlay.lifecycle.subscribe', 'granted');
    return unsubscribe;
  }

  private async sendChat(grant: ActiveModuleCapabilityGrant, request: AddOnOutboundMessageRequestV2): Promise<readonly AddOnOutboundMessageDeliveryV2[]> {
    this.require(grant, 'chat.send', 'chat.send');
    if (this.dependencies.routeOutboundMessage === undefined) return this.deny(grant.moduleId, 'chat.send', 'chat.send', 'Outbound chat routing is unavailable.');
    const activity = this.outboundActivity.get(grant.moduleId) ?? { pending: 0, startedAt: [], controllers: new Set<AbortController>() };
    const cutoff = Date.now() - 60_000;
    while ((activity.startedAt[0] ?? Number.POSITIVE_INFINITY) < cutoff) activity.startedAt.shift();
    if (activity.pending >= MAXIMUM_PENDING_ACTIONS_PER_MODULE) return this.deny(grant.moduleId, 'chat.send', 'chat.send', `The add-on already has ${String(MAXIMUM_PENDING_ACTIONS_PER_MODULE)} pending outbound message requests.`);
    if (activity.startedAt.length >= MAXIMUM_OUTBOUND_REQUESTS_PER_MINUTE) return this.deny(grant.moduleId, 'chat.send', 'chat.send', `The add-on exceeded ${String(MAXIMUM_OUTBOUND_REQUESTS_PER_MINUTE)} outbound message requests per minute.`);
    const controller = new AbortController(); activity.pending += 1; activity.startedAt.push(Date.now()); activity.controllers.add(controller); this.outboundActivity.set(grant.moduleId, activity);
    const messageDigest = createHash('sha256').update(request.message).digest('hex').slice(0, 16);
    const routing = { moduleId: grant.moduleId, routing: request.routing, sourcePlatform: request.sourcePlatform, selectedPlatforms: request.selectedPlatforms, messageBytes: Buffer.byteLength(request.message, 'utf8'), messageDigest };
    this.logger.debug('Add-on outbound chat dispatch started', routing);
    const chatStartedAt = Date.now();
    try {
      const result = await this.dependencies.routeOutboundMessage(request, controller.signal);
      this.record(grant.moduleId, 'chat.send', 'granted');
      this.logger.info('Add-on outbound chat dispatch completed', { ...routing, durationMs: Date.now() - chatStartedAt, deliveries: result });
      return result;
    }
    catch (error) {
      this.record(grant.moduleId, 'chat.send', 'failed');
      this.logger.error('Add-on outbound chat dispatch failed', { ...routing, durationMs: Date.now() - chatStartedAt, error });
      throw error;
    }
    finally { activity.pending -= 1; activity.controllers.delete(controller); }
  }

  /**
   * Says an overlay result in chat for the creator (their own choice in the wizard, so no chat.send grant is
   * needed). It goes to the chat that triggered it, or to every live platform for a result with no chat behind
   * it. The same message from the same extension within 20 seconds is said once, so a panel that redraws does
   * not repeat itself. Test events are never posted.
   */
  private async sendOverlayResultToChat(moduleId: string, message: string, payload: Readonly<Record<string, unknown>>): Promise<void> {
    const route = this.dependencies.routeOutboundMessage; const output = this.dependencies.overlayOutput;
    if (route === undefined || output === undefined) return;
    const trigger = this.trigger.getStore();
    if (trigger?.metadata.simulated === true) return;
    const now = Date.now(); const last = this.lastOverlayChat.get(moduleId);
    if (last !== undefined && last.message === message && now - last.at < 20_000) return;
    this.lastOverlayChat.set(moduleId, { message, at: now });
    const sourcePlatform = OVERLAY_CHAT_PLATFORMS.find((platform) => platform === trigger?.platform) ?? OVERLAY_CHAT_PLATFORMS.find((platform) => platform === payload['platform']);
    const live = output.livePlatforms().filter((platform): platform is OverlayChatPlatform => (OVERLAY_CHAT_PLATFORMS as readonly string[]).includes(platform));
    const request: AddOnOutboundMessageRequestV2 = sourcePlatform !== undefined
      ? { message, routing: 'source', sourcePlatform, overflow: 'split' }
      : { message, routing: 'selected', selectedPlatforms: live, overflow: 'split' };
    if (request.routing === 'selected' && live.length === 0) return;
    const controller = new AbortController(); const timer = setTimeout(() => { controller.abort(); }, 30_000);
    try {
      const deliveries = await route(request, controller.signal);
      this.logger.info('Overlay result sent to chat', { moduleId, routing: request.routing, platforms: deliveries.filter((delivery) => delivery.accepted).map((delivery) => delivery.platform) });
    }
    catch (error) { this.logger.warn('Overlay result could not be sent to chat', { moduleId, error }); }
    finally { clearTimeout(timer); }
  }

  private discordWebhooks(grant: ActiveModuleCapabilityGrant): readonly AddOnDiscordWebhookV2[] {
    this.require(grant, 'discord.post', 'discord.webhooks');
    const options = this.dependencies.discordWebhooks?.options() ?? [];
    this.record(grant.moduleId, 'discord.webhooks', 'granted');
    return Object.freeze(options.map((option) => Object.freeze({ id: option.id, name: option.name })));
  }

  private async postDiscord(grant: ActiveModuleCapabilityGrant, request: AddOnDiscordPostRequestV2): Promise<AddOnDiscordPostResultV2> {
    this.require(grant, 'discord.post', 'discord.post');
    const parsed = discordPostRequestSchema.parse(request);
    if (parsed.embeds !== undefined) assertBoundedJson({ embeds: parsed.embeds }, 'Discord embeds');
    const vault = this.dependencies.discordWebhooks;
    if (vault === undefined) return this.deny(grant.moduleId, 'discord.post', 'discord.post', 'Discord posting is unavailable.');
    const activity = this.discordActivity.get(grant.moduleId) ?? { pending: 0, startedAt: [], controllers: new Set<AbortController>() };
    const cutoff = Date.now() - 60_000;
    while ((activity.startedAt[0] ?? Number.POSITIVE_INFINITY) < cutoff) activity.startedAt.shift();
    if (activity.pending >= MAXIMUM_PENDING_DISCORD_POSTS_PER_MODULE) return this.deny(grant.moduleId, 'discord.post', 'discord.post', `The add-on already has ${String(MAXIMUM_PENDING_DISCORD_POSTS_PER_MODULE)} Discord posts waiting.`);
    if (activity.startedAt.length >= MAXIMUM_DISCORD_POSTS_PER_MINUTE) return this.deny(grant.moduleId, 'discord.post', 'discord.post', `The add-on exceeded ${String(MAXIMUM_DISCORD_POSTS_PER_MINUTE)} Discord posts per minute.`);
    const controller = new AbortController(); activity.pending += 1; activity.startedAt.push(Date.now()); activity.controllers.add(controller); this.discordActivity.set(grant.moduleId, activity);
    const { webhookId, ...message } = parsed;
    try {
      const result = await vault.post(webhookId, Object.fromEntries(Object.entries(message).filter(([, value]) => value !== undefined)), controller.signal);
      this.record(grant.moduleId, 'discord.post', result.ok ? 'granted' : 'failed');
      if (!result.ok) this.logger.warn('Add-on Discord post was not delivered', { moduleId: grant.moduleId, webhookId, error: result.error });
      return Object.freeze({ ...result });
    }
    catch (error) {
      this.record(grant.moduleId, 'discord.post', 'failed');
      this.logger.error('Add-on Discord post failed', { moduleId: grant.moduleId, webhookId, error });
      return Object.freeze({ ok: false, error: 'Discord could not be reached.' });
    }
    finally { activity.pending -= 1; activity.controllers.delete(controller); }
  }

  private async publishProviderDonation(grant: ActiveModuleCapabilityGrant, request: AddOnProviderDonationRequestV2): Promise<void> {
    this.require(grant, 'provider.events.publish', 'provider.events.publishDonation');
    const platform = PROVIDER_MODULES[grant.moduleId];
    if (platform === undefined) return this.deny(grant.moduleId, 'provider.events.publish', 'provider.events.publishDonation', 'This add-on is not assigned a provider event namespace.');
    if (this.dependencies.publishProviderEvent === undefined) return this.deny(grant.moduleId, 'provider.events.publish', 'provider.events.publishDonation', 'Provider event ingestion is unavailable.');
    const parsed = providerDonationSchema.parse(request);
    const starts = this.providerEventStarts.get(grant.moduleId) ?? [];
    const cutoff = Date.now() - 60_000;
    while ((starts[0] ?? Number.POSITIVE_INFINITY) < cutoff) starts.shift();
    if (starts.length >= MAXIMUM_PROVIDER_EVENTS_PER_MINUTE) return this.deny(grant.moduleId, 'provider.events.publish', 'provider.events.publishDonation', `The provider exceeded ${String(MAXIMUM_PROVIDER_EVENTS_PER_MINUTE)} accepted events per minute.`);
    starts.push(Date.now()); this.providerEventStarts.set(grant.moduleId, starts);
    const sourceIdHash = createHash('sha256').update(`${platform}:${parsed.sourceEventId}`).digest('hex');
    const message = parsed.message?.replace(/[\p{Cc}\s]+/gu, ' ').trim();
    const event: NormalizedEvent = {
      schemaVersion: '1.0.0',
      eventId: `addon-provider-${platform}-${sourceIdHash}`,
      eventType: 'engagement.donation',
      platform,
      source: { adapter: `addon-provider-${platform}`, eventId: parsed.sourceEventId, eventName: parsed.sourceEventType },
      receivedAt: parsed.receivedAt,
      channel: { name: parsed.channelName },
      user: { name: parsed.supporterName, displayName: parsed.supporterName, actorType: 'human', roles: [] },
      payload: { amount: parsed.amount, currency: parsed.currency, ...(message === undefined || message === '' ? {} : { message }) },
      metadata: { simulated: parsed.simulated },
    };
    try { await this.dependencies.publishProviderEvent(event); this.record(grant.moduleId, 'provider.events.publishDonation', 'granted'); }
    catch (error) { this.record(grant.moduleId, 'provider.events.publishDonation', 'failed'); throw error; }
  }

  /** Viewer Foundation already took the points; this hands the purchase to every reward extension as a normal reward redemption. */
  private async publishPointsReward(grant: ActiveModuleCapabilityGrant, request: ViewerFoundationPointsRewardRequestV1): Promise<void> {
    this.require(grant, 'viewer.foundation.provide', 'viewer.foundation.publishPointsReward');
    if (grant.moduleId !== VIEWER_FOUNDATION_MODULE_ID) return this.deny(grant.moduleId, 'viewer.foundation.provide', 'viewer.foundation.publishPointsReward', 'Only thsv.viewer-foundation may publish points rewards.');
    if (this.dependencies.publishProviderEvent === undefined) return this.deny(grant.moduleId, 'viewer.foundation.provide', 'viewer.foundation.publishPointsReward', 'Event ingestion is unavailable.');
    const parsed = pointsRewardSchema.parse(request);
    const starts = this.providerEventStarts.get(grant.moduleId) ?? [];
    const cutoff = Date.now() - 60_000;
    while ((starts[0] ?? Number.POSITIVE_INFINITY) < cutoff) starts.shift();
    if (starts.length >= MAXIMUM_PROVIDER_EVENTS_PER_MINUTE) return this.deny(grant.moduleId, 'viewer.foundation.provide', 'viewer.foundation.publishPointsReward', `More than ${String(MAXIMUM_PROVIDER_EVENTS_PER_MINUTE)} points rewards in one minute.`);
    starts.push(Date.now()); this.providerEventStarts.set(grant.moduleId, starts);
    const sourceIdHash = createHash('sha256').update(`${parsed.platform}:${parsed.sourceEventId}`).digest('hex');
    const input = parsed.input?.replace(/[\p{Cc}\s]+/gu, ' ').trim();
    const event: NormalizedEvent = {
      schemaVersion: '1.0.0',
      eventId: `points-reward-${sourceIdHash}`,
      eventType: 'reward.redemption',
      platform: parsed.platform,
      source: { adapter: 'viewer-foundation-points', eventId: `points-${sourceIdHash.slice(0, 48)}`, eventName: 'PointsRewardRedemption' },
      receivedAt: parsed.receivedAt,
      channel: { name: parsed.channelName ?? parsed.platform },
      user: { id: parsed.user.id, name: parsed.user.name, ...(parsed.user.displayName === undefined ? {} : { displayName: parsed.user.displayName }), actorType: 'human', roles: [...(parsed.user.roles ?? [])] },
      payload: {
        rewardId: parsed.rewardId, rewardTitle: parsed.rewardTitle, rewardCost: parsed.cost, requiresUserInput: false,
        ...(input === undefined || input === '' ? {} : { input }),
        redemptionId: `points-${sourceIdHash.slice(0, 48)}`,
        // Nothing on Twitch or Kick to fulfil or refund: the points live in Viewer Foundation.
        supportedOperations: [], verifiedTransport: true,
        pointsReward: true, pointsViewerId: parsed.viewerId, pointsCost: parsed.cost, currencyName: parsed.currencyName,
      },
      metadata: { simulated: parsed.simulated },
    };
    try { await this.dependencies.publishProviderEvent(event); this.record(grant.moduleId, 'viewer.foundation.publishPointsReward', 'granted'); }
    catch (error) { this.record(grant.moduleId, 'viewer.foundation.publishPointsReward', 'failed'); throw error; }
  }

  private provideViewerFoundation(grant: ActiveModuleCapabilityGrant, provider: ViewerFoundationProviderV1): () => void {
    this.require(grant, 'viewer.foundation.provide', 'viewer.foundation.provide');
    if (grant.moduleId !== VIEWER_FOUNDATION_MODULE_ID) return this.deny(grant.moduleId, 'viewer.foundation.provide', 'viewer.foundation.provide', 'Only thsv.viewer-foundation may provide the Viewer Foundation service.');
    if (typeof provider !== 'object' || typeof provider.getProjection !== 'function' || typeof provider.mutate !== 'function' || typeof provider.administer !== 'function') throw new Error('Viewer Foundation provider must implement getProjection, mutate, and administer.');
    if (this.viewerFoundationProvider !== undefined) throw new Error('Viewer Foundation already has an active provider.');
    const entry = { grant, provider: Object.freeze(provider) };
    this.viewerFoundationProvider = entry; this.record(grant.moduleId, 'viewer.foundation.provide', 'granted');
    return () => { if (this.viewerFoundationProvider === entry) this.viewerFoundationProvider = undefined; };
  }

  private async getViewerProjection(grant: ActiveModuleCapabilityGrant, query: ViewerFoundationProjectionQueryV1): Promise<ViewerFoundationProjectionV1 | undefined> {
    this.requireViewerConsumer(grant, 'viewer.foundation.read', 'viewer.foundation.getProjection');
    const parsedValue = viewerProjectionQuerySchema.parse(query);
    const parsed: ViewerFoundationProjectionQueryV1 = parsedValue.viewerId === undefined
      ? { platform: parsedValue.platform as 'twitch' | 'youtube' | 'kick' | 'tiktok' | 'facebook', userId: parsedValue.userId as string }
      : { viewerId: parsedValue.viewerId };
    const provider = this.activeViewerProvider(grant);
    try {
      const result = await withTimeout(provider.getProjection(parsed), VIEWER_PROVIDER_TIMEOUT_MS, 'Viewer Foundation projection');
      this.record(grant.moduleId, 'viewer.foundation.getProjection', 'granted');
      return result === undefined ? undefined : parsedViewerProjection(result);
    } catch (error) { this.record(grant.moduleId, 'viewer.foundation.getProjection', 'failed'); throw error; }
  }

  private async mutateViewerFoundation(grant: ActiveModuleCapabilityGrant, request: ViewerFoundationMutationRequestV1): Promise<ViewerFoundationMutationResultV1> {
    this.requireViewerConsumer(grant, 'viewer.foundation.mutate', 'viewer.foundation.mutate');
    const parsed = viewerMutationSchema.parse(request);
    const provider = this.activeViewerProvider(grant);
    try {
      const result = await withTimeout(provider.mutate({ ...parsed, callerModuleId: grant.moduleId }), VIEWER_PROVIDER_TIMEOUT_MS, 'Viewer Foundation mutation');
      this.record(grant.moduleId, 'viewer.foundation.mutate', 'granted');
      return parsedViewerMutation(result);
    } catch (error) { this.record(grant.moduleId, 'viewer.foundation.mutate', 'failed'); throw error; }
  }

  private subscribeViewerDeleted(grant: ActiveModuleCapabilityGrant, listener: (viewerId: string) => void | Promise<void>): () => void {
    this.requireViewerConsumer(grant, 'viewer.foundation.read', 'viewer.foundation.onDeleted');
    if (typeof listener !== 'function') throw new Error('Viewer deletion listener must be a function.');
    const entry: ViewerDeletionListener = { grant, listener };
    const listeners = this.viewerDeletionListeners.get(grant.moduleId) ?? new Set<ViewerDeletionListener>();
    listeners.add(entry); this.viewerDeletionListeners.set(grant.moduleId, listeners);
    let active = true;
    const unsubscribe = (): void => {
      if (!active) return; active = false; listeners.delete(entry);
      if (listeners.size === 0) this.viewerDeletionListeners.delete(grant.moduleId);
    };
    this.record(grant.moduleId, 'viewer.foundation.onDeleted', 'granted');
    return unsubscribe;
  }

  private async notifyViewerDeleted(grant: ActiveModuleCapabilityGrant, viewerId: string): Promise<void> {
    this.require(grant, 'viewer.foundation.provide', 'viewer.foundation.notifyDeleted');
    if (grant.moduleId !== VIEWER_FOUNDATION_MODULE_ID) return this.deny(grant.moduleId, 'viewer.foundation.provide', 'viewer.foundation.notifyDeleted', 'Only thsv.viewer-foundation may publish viewer deletion notices.');
    const parsedViewerId = viewerIdSchema.parse(viewerId);
    for (const listeners of this.viewerDeletionListeners.values()) {
      for (const entry of [...listeners]) {
        if (!this.isActive(entry.grant)) continue;
        try {
          await withTimeout(Promise.resolve(entry.listener(parsedViewerId)), VIEWER_PROVIDER_TIMEOUT_MS, `Viewer deletion cleanup for ${entry.grant.moduleId}`);
          this.record(entry.grant.moduleId, 'viewer.foundation.deleteCleanup', 'granted');
        } catch (error) {
          this.record(entry.grant.moduleId, 'viewer.foundation.deleteCleanup', 'failed');
          this.logger.error('Viewer deletion cleanup failed in a dependent add-on', { moduleId: entry.grant.moduleId, error });
        }
      }
    }
    this.record(grant.moduleId, 'viewer.foundation.notifyDeleted', 'granted');
  }

  /** Authenticated core/wizard entry point. Add-on contexts intentionally receive no reference to it. */
  public async administerViewerFoundation(request: ViewerFoundationAdminRequestV1): Promise<ViewerFoundationAdminResultV1> {
    const parsed = viewerAdminSchema.parse(request) as ViewerFoundationAdminRequestV1;
    const entry = this.viewerFoundationProvider;
    if (entry === undefined || !this.isActive(entry.grant)) throw new Error('Viewer Foundation is unavailable. Enable it and restart StreamBridge.');
    const request_ = parsed.operation === 'fill-names' ? { ...parsed, names: await this.viewerNamesFromOtherExtensions() } : parsed;
    const result = await withTimeout(entry.provider.administer(request_), VIEWER_PROVIDER_TIMEOUT_MS, 'Viewer Foundation administration');
    const validated = jsonRecordSchema.parse(result);
    if (Buffer.byteLength(JSON.stringify(validated), 'utf8') > MAXIMUM_JSON_BYTES) throw new Error('Viewer Foundation administration result exceeded the safe response size.');
    this.record(VIEWER_FOUNDATION_MODULE_ID, `viewer.foundation.admin.${parsed.operation}`, 'granted');
    return Object.freeze(validated);
  }

  private requireViewerConsumer(grant: ActiveModuleCapabilityGrant, permission: 'viewer.foundation.read' | 'viewer.foundation.mutate', operation: string): void {
    this.require(grant, permission, operation);
    if (!grant.dependencies.includes(VIEWER_FOUNDATION_MODULE_ID)) this.deny(grant.moduleId, permission, operation, 'Viewer Foundation consumers must declare thsv.viewer-foundation as a module dependency.');
  }

  private activeViewerProvider(grant: ActiveModuleCapabilityGrant): ViewerFoundationProviderV1 {
    const entry = this.viewerFoundationProvider;
    if (entry === undefined || !this.isActive(entry.grant)) return this.deny(grant.moduleId, 'viewer.foundation.read', 'viewer.foundation.provider', 'Viewer Foundation is unavailable.');
    return entry.provider;
  }

  private provideCommunityAnalytics(grant: ActiveModuleCapabilityGrant, provider: CommunityAnalyticsProviderV1): () => void {
    this.require(grant, 'community.analytics.provide', 'community.analytics.provide');
    if (grant.moduleId !== COMMUNITY_ANALYTICS_MODULE_ID) return this.deny(grant.moduleId, 'community.analytics.provide', 'community.analytics.provide', 'Only thsv.community-analytics may provide the Community Analytics service.');
    if (typeof provider !== 'object' || typeof provider.getViewerProjection !== 'function' || typeof provider.getSessionProjection !== 'function') throw new Error('Community Analytics provider must implement viewer and session projections.');
    if (this.communityAnalyticsProvider !== undefined) throw new Error('Community Analytics already has an active provider.');
    const entry = { grant, provider: Object.freeze(provider) };
    this.communityAnalyticsProvider = entry; this.record(grant.moduleId, 'community.analytics.provide', 'granted');
    return () => { if (this.communityAnalyticsProvider === entry) this.communityAnalyticsProvider = undefined; };
  }

  private async getCommunityAnalyticsViewerProjection(grant: ActiveModuleCapabilityGrant, viewerId: string): Promise<CommunityAnalyticsViewerProjectionV1> {
    this.requireAnalyticsConsumer(grant, 'community.analytics.getViewerProjection'); const parsedViewerId = viewerIdSchema.parse(viewerId); const provider = this.activeAnalyticsProvider(grant);
    try { const result = await withTimeout(provider.getViewerProjection(parsedViewerId), VIEWER_PROVIDER_TIMEOUT_MS, 'Community Analytics viewer projection'); this.record(grant.moduleId, 'community.analytics.getViewerProjection', 'granted'); return Object.freeze(analyticsViewerProjectionSchema.parse(result)) as CommunityAnalyticsViewerProjectionV1; }
    catch (error) { this.record(grant.moduleId, 'community.analytics.getViewerProjection', 'failed'); throw error; }
  }

  private async getCommunityAnalyticsSessionProjection(grant: ActiveModuleCapabilityGrant): Promise<CommunityAnalyticsSessionProjectionV1> {
    this.requireAnalyticsConsumer(grant, 'community.analytics.getSessionProjection'); const provider = this.activeAnalyticsProvider(grant);
    try { const result = await withTimeout(provider.getSessionProjection(), VIEWER_PROVIDER_TIMEOUT_MS, 'Community Analytics session projection'); this.record(grant.moduleId, 'community.analytics.getSessionProjection', 'granted'); return Object.freeze(analyticsSessionProjectionSchema.parse(result)) as CommunityAnalyticsSessionProjectionV1; }
    catch (error) { this.record(grant.moduleId, 'community.analytics.getSessionProjection', 'failed'); throw error; }
  }

  private requireAnalyticsConsumer(grant: ActiveModuleCapabilityGrant, operation: string): void {
    this.require(grant, 'community.analytics.read', operation);
    if (!grant.dependencies.includes(COMMUNITY_ANALYTICS_MODULE_ID)) this.deny(grant.moduleId, 'community.analytics.read', operation, 'Community Analytics consumers must declare thsv.community-analytics as a module dependency.');
  }

  private activeAnalyticsProvider(grant: ActiveModuleCapabilityGrant): CommunityAnalyticsProviderV1 {
    const entry = this.communityAnalyticsProvider;
    if (entry === undefined || !this.isActive(entry.grant)) return this.deny(grant.moduleId, 'community.analytics.read', 'community.analytics.provider', 'Community Analytics is unavailable.');
    return entry.provider;
  }

  /**
   * Names other extensions saved next to a viewer: a Viewer Foundation ID with a display name (Lurk Tracker,
   * Stream Bingo, leaderboards), or a platform account with a name. Viewer Foundation uses them to fill in
   * records saved before it kept names. Read-only; nothing here leaves the PC.
   */
  private async viewerNamesFromOtherExtensions(): Promise<ViewerFoundationNameHintV1[]> {
    const root = resolve(this.stateRoot); const names: ViewerFoundationNameHintV1[] = []; const seen = new Set<string>();
    let folders: string[];
    try { folders = (await readdir(root, { withFileTypes: true })).filter((item) => item.isDirectory() && item.name !== VIEWER_FOUNDATION_MODULE_ID && !item.name.startsWith('.')).map((item) => item.name); } catch { return names; }
    const add = (hint: ViewerFoundationNameHintV1): void => {
      const key = `${hint.viewerId ?? ''}\u0000${hint.platform ?? ''}\u0000${hint.userId ?? ''}`;
      if (names.length >= 20_000 || seen.has(key)) return; seen.add(key); names.push(hint);
    };
    const text = (value: unknown, limit: number): string => typeof value === 'string' ? value.trim().slice(0, limit) : '';
    const walk = (value: unknown, depth: number, keyName = ''): void => {
      if (depth > 8 || value === null || typeof value !== 'object' || names.length >= 20_000) return;
      if (Array.isArray(value)) { for (const item of value.slice(0, 5_000)) walk(item, depth + 1); return; }
      const record = value as Record<string, unknown>;
      const name = text(record['displayName'], 80) || text(record['name'], 80) || text(record['userName'], 80) || text(record['username'], 80);
      if (name) {
        const viewerId = text(record['viewerId'], 64) || (/^vf:/u.test(keyName) ? keyName.slice(3, 67) : '');
        if (/^[a-z][a-z0-9-]{0,63}$/u.test(viewerId)) add({ viewerId, name });
        const platform = text(record['platform'], 16).toLowerCase(); const rawUser = text(record['userId'], 256) || text(record['providerUserId'], 256);
        const prefixed = /^(twitch|youtube|kick|tiktok|facebook):(?:id:)?(.+)$/u.exec(rawUser) ?? /^(twitch|youtube|kick|tiktok|facebook):id:(.+)$/u.exec(keyName);
        if (prefixed) add({ platform: prefixed[1] as NonNullable<ViewerFoundationNameHintV1['platform']>, userId: prefixed[2] ?? '', name });
        else if (/^(twitch|youtube|kick|tiktok|facebook)$/u.test(platform) && rawUser) add({ platform: platform as NonNullable<ViewerFoundationNameHintV1['platform']>, userId: rawUser, name });
      }
      for (const [key, item] of Object.entries(record).slice(0, 5_000)) walk(item, depth + 1, key);
    };
    for (const moduleId of folders) {
      try {
        const path = this.statePath(moduleId); const info = await stat(path);
        if (info.size > 4 * 1024 * 1024) continue;
        walk(JSON.parse(await readFile(path, 'utf8')) as unknown, 0);
      } catch { /* an extension without saved state, or one that cannot be read, simply adds no names */ }
    }
    return names;
  }

  private statePath(moduleId: string): string {
    const root = resolve(this.stateRoot); const path = resolve(root, moduleId, 'runtime-state.json');
    if (!path.startsWith(root.replace(/[\\/]+$/u, '') + sep)) throw new Error('Add-on state path escaped its private root.');
    return path;
  }

  private require(grant: ActiveModuleCapabilityGrant, permission: AddOnPermissionV2, operation: string): void {
    if (!this.isActive(grant)) this.deny(grant.moduleId, permission, operation, `Add-on ${grant.moduleId} is no longer running.`);
    if (!grant.permissions.includes(permission)) this.deny(grant.moduleId, permission, operation, `Add-on ${grant.moduleId} was not granted ${permission}.`);
  }

  private isActive(grant: ActiveModuleCapabilityGrant): boolean { return this.generations.get(grant.moduleId) === grant.generation; }

  private deny(moduleId: string, permission: AddOnPermissionV2, operation: string, message: string): never {
    this.record(moduleId, operation, 'denied');
    const key = `${moduleId}\u0000${operation}`;
    const now = new Date().toISOString();
    const current = this.capabilityIncidents.get(key);
    if (current === undefined || current.recoveredAt !== undefined || current.permission !== permission) {
      this.capabilityIncidents.set(key, { moduleId, permission, operation, firstAt: now, lastAt: now, count: 1 });
      this.logger.warn('Add-on capability denied; repeated attempts will be consolidated', { moduleId, permission, operation });
    } else {
      current.count += 1;
      current.lastAt = now;
    }
    throw new CapabilityDeniedError(moduleId, permission, message);
  }

  private record(moduleId: string, operation: string, result: 'granted' | 'denied' | 'failed'): void {
    const audit = this.audits.get(moduleId) ?? { granted: 0, denied: 0, failed: 0 };
    audit[result] += 1; audit.lastOperation = operation; audit.lastResult = result; audit.lastAt = new Date().toISOString(); this.audits.set(moduleId, audit);
    if (result === 'granted') {
      const incident = this.capabilityIncidents.get(`${moduleId}\u0000${operation}`);
      if (incident !== undefined && incident.recoveredAt === undefined) {
        incident.recoveredAt = audit.lastAt;
        this.logger.info('Add-on capability incident recovered', { moduleId, permission: incident.permission, operation, count: incident.count, firstAt: incident.firstAt, lastAt: incident.lastAt, recoveredAt: incident.recoveredAt });
      }
    }
  }
}

async function withTimeout<T>(pending: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([pending, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`${label} exceeded ${String(timeoutMs)} ms.`)), timeoutMs); })]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

function validateGrant(value: ModuleCapabilityGrant): ModuleCapabilityGrant {
  if (!MODULE_ID.test(value.moduleId)) throw new Error('Invalid add-on module ID for capability grant.');
  const permissions = z.array(addOnPermissionV2Schema).max(20).parse(value.permissions);
  if (new Set(permissions).size !== permissions.length) throw new Error('Capability permissions must be unique.');
  const approvedActionIds = z.array(z.string().regex(ACTION_ID)).max(50).parse(value.approvedActionIds);
  if (new Set(approvedActionIds).size !== approvedActionIds.length) throw new Error('Approved Streamer.bot action IDs must be unique.');
  if (approvedActionIds.some(isProtectedFrameworkActionId)) throw new Error('StreamBridge framework actions cannot be granted to an add-on.');
  return Object.freeze({ moduleId: value.moduleId, permissions: Object.freeze([...permissions]), approvedActionIds: Object.freeze([...approvedActionIds]) });
}

// Add-ons are plain JavaScript, so state and payloads often carry `undefined` fields (an empty
// optional slot). Everything here is stored or sent as JSON, which drops those fields anyway, so
// normalize through JSON first instead of rejecting the whole write.
function jsonNormalized(value: unknown): unknown {
  // JSON.stringify returns undefined for a top-level undefined or function; keep the value so the schema rejects it.
  try { const text = JSON.stringify(value) as string | undefined; return text === undefined ? value : JSON.parse(text) as unknown; } catch { return value; }
}

function parseRecord(value: unknown, label: string): Record<string, z.infer<typeof jsonValueV2Schema>> {
  const result = jsonRecordSchema.safeParse(jsonNormalized(value));
  if (!result.success) throw new Error(`${label} must be a JSON object containing bounded JSON values.`);
  if (Object.keys(result.data).length > MAXIMUM_RECORD_KEYS) throw new Error(`${label} may contain at most ${String(MAXIMUM_RECORD_KEYS)} keys.`);
  return result.data;
}

function assertBoundedJson(value: unknown, label: string, limit = MAXIMUM_JSON_BYTES): number {
  const bytes = Buffer.byteLength(JSON.stringify(value));
  if (bytes > limit) throw new Error(`${label} exceeds ${String(limit)} bytes.`);
  return bytes;
}

function broadcastName(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length === 0 || text.length > 256) throw new Error(`The ${label} name must be 1 to 256 characters.`);
  return text;
}
