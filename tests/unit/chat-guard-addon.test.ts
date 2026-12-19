import { describe, expect, it, vi } from 'vitest';
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access -- executable add-ons intentionally export plain JavaScript */
// @ts-expect-error executable add-on entrypoints are intentionally plain JavaScript
import chatGuard, { administerChatGuard, processChatGuardEvent, sanitizeChatGuardState, shouldBlockChatGuardDisplay, summarizeChatGuardState } from '../../addons/chat-guard/dist/index.js';

function event(message: string, overrides: Record<string, unknown> = {}) { return { eventId: `event-${message}`, eventType: 'chat.message', platform: 'twitch', receivedAt: '2026-07-26T12:00:00.000Z', user: { id: 'stable-user-id', name: 'Visible Name', displayName: 'Visible Name', actorType: 'human', roles: [] }, payload: { message }, metadata: { simulated: false }, ...overrides }; }
function runtime(settings: Record<string, unknown> = {}) { let state: Record<string, unknown> = {}; return { value: () => state, context: { settings: { enabled: true, ...settings }, state: { read: vi.fn(async () => state), write: vi.fn(async (value: Record<string, unknown>) => { state = value; }) }, streamerbot: { runApprovedAction: vi.fn(async () => undefined) }, chat: { send: vi.fn(async () => [{ platform: 'twitch', accepted: true, parts: 1 }]) } } }; }

describe('Chat Guard add-on', () => {
  it('withholds blocked YouTube drug spam before local overlay presentation', async () => {
    const testRuntime = runtime({ blockedTerms: ['crack', 'cocaine'] });
    const unsafe = event('crack cocaine crack cocaine', { platform: 'youtube', user: { id: 'youtube-user', name: 'viewer', actorType: 'human', roles: [] } });
    await expect(shouldBlockChatGuardDisplay(unsafe, testRuntime.context, 1_000)).resolves.toBe(true);
    await expect(shouldBlockChatGuardDisplay(event('ordinary conversation', { platform: 'youtube', user: { id: 'youtube-user', name: 'viewer', actorType: 'human', roles: [] } }), testRuntime.context, 1_000)).resolves.toBe(false);
    expect(testRuntime.value()).toEqual({});
  });

  it('uses whole-word matching for single terms to avoid ordinary-word false positives', async () => {
    const testRuntime = runtime({ blockedTerms: ['meth', 'crack'] });
    await expect(processChatGuardEvent(event('That method is cracking me up'), testRuntime.context, 1_000)).resolves.toMatchObject({ flagged: false });
    await expect(processChatGuardEvent(event('meth and crack', { eventId: 'whole-word-match' }), testRuntime.context, 2_000)).resolves.toMatchObject({ flagged: true, rules: ['blocked-term'] });
  });

  it('flags the default Kick chatbot-ad spam phrases', async () => {
    const testRuntime = runtime();
    const kick = (message: string, eventId: string) => event(message, { eventId, platform: 'kick', user: { id: 'kick-bot', name: 'spam-bot', actorType: 'human', roles: [] } });
    await expect(processChatGuardEvent(kick('Make your stream fire with "Bot Liva com" @1e7b5d', 'liva'), testRuntime.context, 1_000)).resolves.toMatchObject({ flagged: true, rules: ['ban-term', 'blocked-term'] });
    await expect(processChatGuardEvent(kick('With AI-powered chatbots, your chat stays active around the clock. (If you do not wish to receive any more messages, type !noads in the chat)', 'noads'), testRuntime.context, 2_000)).resolves.toMatchObject({ flagged: true, rules: expect.arrayContaining(['blocked-term']) });
    await expect(processChatGuardEvent(kick('Your chat stays online 24/7 with our AI service at livacom. To stop receiving messages, simply type !noads', 'ai-wave'), testRuntime.context, 2_500)).resolves.toMatchObject({ flagged: true, rules: expect.arrayContaining(['ban-term']) });
    await expect(processChatGuardEvent(kick('anyone know a good bot for chat?', 'ordinary-bot'), testRuntime.context, 3_000)).resolves.toMatchObject({ flagged: false });
    await expect(processChatGuardEvent(kick('olivia commented on my clip', 'ordinary-name'), testRuntime.context, 4_000)).resolves.toMatchObject({ flagged: false });
  });

  it('warns first and escalates a continuous repeat offender to one timeout', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'warn', repeatOffenderTimeoutEnabled: true, repeatOffenderThreshold: 3, repeatOffenderWindowSeconds: 600, repeatOffenderTimeoutSeconds: 600, maximumEnforcementsPerMinute: 20, perUserEnforcementCooldownSeconds: 60 });
    await expect(processChatGuardEvent(event('flag once', { eventId: 'repeat-one', platform: 'youtube' }), testRuntime.context, 1_000)).resolves.toMatchObject({ enforcement: 'succeeded' });
    await expect(processChatGuardEvent(event('flag twice', { eventId: 'repeat-two', platform: 'youtube' }), testRuntime.context, 2_000)).resolves.toMatchObject({ enforcement: 'unsupported' });
    await expect(processChatGuardEvent(event('flag three times', { eventId: 'repeat-three', platform: 'youtube' }), testRuntime.context, 3_000)).resolves.toMatchObject({ enforcement: 'dispatched' });
    expect(testRuntime.context.chat.send).toHaveBeenCalledTimes(1);
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledOnce();
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledWith('9b8d5b4a-6a6f-4f63-a09a-85bddc872ea9', expect.objectContaining({ chatGuardPlatform: 'youtube', chatGuardMode: 'timeout', chatGuardTimeoutSeconds: 600, chatGuardReason: expect.stringContaining('repeat-offender') }));
  });

  it('bans spam-bot phrases on the selected platforms while the everyday mode stays Warn', async () => {
    const testRuntime = runtime({ banTerms: ['bot liva', '!noads'], banPlatforms: ['kick'], blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'warn', enforcementPlatforms: ['twitch'], enforcedRules: ['blocked-term'], maximumEnforcementsPerMinute: 20 });
    const kick = (id: string) => ({ platform: 'kick', eventId: id, source: { eventId: `msg-${id}` }, user: { id: `kick-${id}`, name: `spammer-${id}`, actorType: 'human', roles: [] } });
    const spam = event('Make your stream fire with "Bot Liva com" @1e7b5d', kick('one'));
    await expect(shouldBlockChatGuardDisplay(spam, testRuntime.context, 1_000)).resolves.toBe(true);
    await expect(processChatGuardEvent(spam, testRuntime.context, 1_000)).resolves.toMatchObject({ flagged: true, rules: ['ban-term'], enforcement: 'dispatched' });
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledWith('9b8d5b4a-6a6f-4f63-a09a-85bddc872ea9', expect.objectContaining({ chatGuardPlatform: 'kick', chatGuardMode: 'ban', chatGuardUserId: 'kick-one' }));
    await expect(processChatGuardEvent(event('type !noads in the chat', { ...kick('two'), platform: 'youtube' }), testRuntime.context, 2_000)).resolves.toMatchObject({ rules: ['ban-term'], enforcement: 'not-selected' });
    await expect(processChatGuardEvent(event('flag here', kick('three')), testRuntime.context, 3_000)).resolves.toMatchObject({ rules: ['blocked-term'], enforcement: 'not-selected' });
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledOnce();
    expect(testRuntime.context.chat.send).not.toHaveBeenCalled();
  });

  it('bans a previously warned viewer once a spam-bot phrase matches, but never twice', async () => {
    const testRuntime = runtime({ banTerms: ['bot liva'], blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'warn', repeatOffenderTimeoutEnabled: false, maximumEnforcementsPerMinute: 20 });
    const kick = (id: string) => ({ platform: 'kick', eventId: id, source: { eventId: `msg-${id}` }, user: { id: 'kick-repeat', name: 'spammer', actorType: 'human', roles: [] } });
    await expect(processChatGuardEvent(event('flag', kick('a')), testRuntime.context, 1_000)).resolves.toMatchObject({ enforcement: 'succeeded' });
    await expect(processChatGuardEvent(event('bot liva', kick('b')), testRuntime.context, 2_000)).resolves.toMatchObject({ enforcement: 'dispatched' });
    await expect(processChatGuardEvent(event('bot liva again', kick('c')), testRuntime.context, 3_000)).resolves.toMatchObject({ enforcement: 'unsupported' });
    await expect(processChatGuardEvent(event('bot liva', kick('d')), runtime({ banTerms: ['bot liva'], blockedTerms: [], enforcementEnabled: true, creatorApprovedEnforcement: false, enforcementMode: 'warn' }).context, 4_000)).resolves.toMatchObject({ rules: ['ban-term'], enforcement: 'none' });
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledOnce();
  });

  it('applies a local timeout on TikTok and suppresses later messages without claiming native moderation', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'warn', enforcementPlatforms: ['tiktok'], repeatOffenderTimeoutEnabled: true, repeatOffenderThreshold: 3, repeatOffenderWindowSeconds: 600, repeatOffenderTimeoutSeconds: 600, maximumEnforcementsPerMinute: 20, perUserEnforcementCooldownSeconds: 60 });
    const tiktok = { platform: 'tiktok', user: { id: 'tiktok-user', name: 'viewer', actorType: 'human', roles: [] } };
    await expect(processChatGuardEvent(event('flag once', { ...tiktok, eventId: 'tiktok-one' }), testRuntime.context, 1_000)).resolves.toMatchObject({ enforcement: 'succeeded' });
    await expect(processChatGuardEvent(event('flag twice', { ...tiktok, eventId: 'tiktok-two' }), testRuntime.context, 2_000)).resolves.toMatchObject({ enforcement: 'unsupported' });
    await expect(processChatGuardEvent(event('flag three times', { ...tiktok, eventId: 'tiktok-three' }), testRuntime.context, 3_000)).resolves.toMatchObject({ enforcement: 'local-timeout' });
    await expect(shouldBlockChatGuardDisplay(event('ordinary follow-up', { ...tiktok, eventId: 'tiktok-four' }), testRuntime.context, 4_000)).resolves.toBe(true);
    await expect(processChatGuardEvent(event('ordinary follow-up', { ...tiktok, eventId: 'tiktok-four' }), testRuntime.context, 4_000)).resolves.toMatchObject({ enforcement: 'local-timeout-active' });
    expect(testRuntime.context.streamerbot.runApprovedAction).not.toHaveBeenCalled();
  });

  it('flags configured signals while enforcement stays off by default', async () => {
    const testRuntime = runtime({ blockedTerms: ['unsafe term'], maximumLinks: 1, minimumCapsLetters: 4, maximumCapsPercent: 75, maximumCharacterRun: 3, maximumMessageCharacters: 40 });
    const result = await processChatGuardEvent(event('UNSAFE TERM AAAAA HTTPS://ONE.TEST HTTPS://TWO.TEST THIS MESSAGE IS DELIBERATELY LONG'), testRuntime.context, 1000);
    expect(result).toMatchObject({ flagged: true, enforcement: 'none' });
    expect(result.rules).toEqual(expect.arrayContaining(['blocked-term', 'excessive-links', 'excessive-caps', 'repeated-characters', 'long-message']));
    expect(chatGuard.manifest.actionsProvided).toEqual([{ id: 'chat-guard.moderate', name: 'THSV Addon - Chat Guard - Moderate' }, { id: 'chat-guard.trust-viewer', name: 'THSV Addon - Chat Guard - Trust Viewer' }]); expect(chatGuard.manifest.requiredCapabilities).toEqual([]);
  });

  it('detects bounded repeated messages only at the configured threshold', async () => {
    const testRuntime = runtime({ detectLinks: false, detectCaps: false, detectRepeatedCharacters: false, detectLongMessages: false, repeatMessageCount: 3, repeatWindowSeconds: 30 });
    expect((await processChatGuardEvent(event('same', { eventId: 'one' }), testRuntime.context, 1000)).flagged).toBe(false);
    expect((await processChatGuardEvent(event('same', { eventId: 'two' }), testRuntime.context, 2000)).flagged).toBe(false);
    expect((await processChatGuardEvent(event('same', { eventId: 'three' }), testRuntime.context, 3000)).rules).toContain('repeated-message');
    expect((await processChatGuardEvent(event('same', { eventId: 'four' }), testRuntime.context, 40_000)).flagged).toBe(false);
  });

  it('normalizes exact domain policy and matches subdomains without broad text checks', async () => {
    const blockedRuntime = runtime({ blockedDomains: ['Example.COM'], detectLinks: false, detectCaps: false, detectRepeatedCharacters: false, detectLongMessages: false, detectRepeatedMessages: false });
    expect((await processChatGuardEvent(event('visit https://safe.example.com/path'), blockedRuntime.context, 1000)).rules).toContain('blocked-domain');
    const allowedRuntime = runtime({ allowedDomains: ['trusted.test'], detectLinks: false, detectCaps: false, detectRepeatedCharacters: false, detectLongMessages: false, detectRepeatedMessages: false });
    expect((await processChatGuardEvent(event('visit https://media.trusted.test/path'), allowedRuntime.context, 1000)).flagged).toBe(false);
    expect((await processChatGuardEvent(event('visit https://untrusted.test/path', { eventId: 'untrusted' }), allowedRuntime.context, 2000)).rules).toContain('unapproved-domain');
    expect((await processChatGuardEvent(event('the words example.com without a URL', { eventId: 'plain-text' }), blockedRuntime.context, 2000)).flagged).toBe(false);
  });

  it('skips private-shaped types, simulations, bots, ignored accounts, and trusted roles', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], ignoredAccounts: ['twitch|ignored'] });
    expect(await processChatGuardEvent(event('flag', { eventType: 'chat.private-message' }), testRuntime.context, 1000)).toBeUndefined();
    expect(await processChatGuardEvent(event('flag', { metadata: { simulated: true } }), testRuntime.context, 2000)).toBeUndefined();
    expect(await processChatGuardEvent(event('flag', { user: { id: 'bot', name: 'Bot', actorType: 'bot', roles: [] } }), testRuntime.context, 3000)).toBeUndefined();
    expect(await processChatGuardEvent(event('flag', { user: { id: 'ignored', name: 'Ignored', actorType: 'human', roles: [] } }), testRuntime.context, 4000)).toBeUndefined();
    expect(await processChatGuardEvent(event('flag', { user: { id: 'mod', name: 'Mod', actorType: 'human', roles: ['MOD'] } }), testRuntime.context, 5000)).toBeUndefined();
    expect(testRuntime.context.state.write).not.toHaveBeenCalled();
  });

  it('ignores preinstalled platform name rules when a relay misses bot classification', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], ignoredAccounts: ['twitch|name:nightbot'] });
    await expect(processChatGuardEvent(event('flag', { user: { id: 'unverified-id', name: 'NightBot', displayName: 'Nightbot', actorType: 'human', roles: [] } }), testRuntime.context, 1000)).resolves.toBeUndefined();
    expect(testRuntime.context.state.write).not.toHaveBeenCalled();
  });

  it('persists hashes and rule metadata without raw messages, names, or account IDs', async () => {
    const testRuntime = runtime({ blockedTerms: ['private phrase'] });
    await processChatGuardEvent(event('a private phrase from chat'), testRuntime.context, 1000);
    const serialized = JSON.stringify(testRuntime.value());
    expect(serialized).toContain('blocked-term'); expect(serialized).toContain('twitch');
    expect(serialized).not.toContain('private phrase'); expect(serialized).not.toContain('Visible Name'); expect(serialized).not.toContain('stable-user-id');
  });

  it('bounds and expires incident state while returning aggregate-only status', () => {
    const hash = 'a'.repeat(64); const state = sanitizeChatGuardState({ salt: 'b'.repeat(64), observations: Array.from({ length: 100 }, (_, index) => ({ accountHash: hash, messageHash: hash, at: index + 9000 })), processed: Array.from({ length: 100 }, (_, index) => ({ id: hash, at: index + 9000 })), incidents: Array.from({ length: 100 }, (_, index) => ({ id: hash, accountHash: hash, messageHash: hash, at: index + 9000, platform: 'twitch', rules: ['excessive-links'] })) }, { retentionHours: 1, retainedIncidents: 10, maximumTrackedObservations: 50 }, 10_000);
    expect(state.incidents).toHaveLength(10); expect(state.observations).toHaveLength(50); expect(state.processed).toHaveLength(50); expect(JSON.stringify(state).length).toBeLessThanOrEqual(48_000);
    expect(summarizeChatGuardState(state, { retentionHours: 1, retainedIncidents: 10, maximumTrackedObservations: 50 }, 10_000)).toMatchObject({ mode: 'observe', incidentCount: 10, byRule: { 'excessive-links': 10 }, byPlatform: { twitch: 10 } });
  });

  it('returns aggregate provider capability status and clears retained observations only with approval', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'] });
    await processChatGuardEvent(event('flag this message'), testRuntime.context, 1000);
    const status = await administerChatGuard({ operation: 'status' }, testRuntime.context, 2000);
    expect(status).toMatchObject({ mode: 'observe', incidentCount: 1, byRule: { 'blocked-term': 1 }, providerCapabilities: { twitch: { observe: true, warn: true, delete: true, timeout: true, ban: true }, youtube: { delete: false }, tiktok: { timeout: false } } });
    expect(JSON.stringify(status)).not.toContain('flag this message'); expect(JSON.stringify(status)).not.toContain('stable-user-id');
    const incidentId = status.recentIncidents[0].incidentId;
    await expect(administerChatGuard({ operation: 'review', incidentId, decision: 'false-positive', approvedByCreator: true }, testRuntime.context, 2000)).resolves.toMatchObject({ incidentId, decision: 'false-positive', enforcementPerformed: false });
    await expect(administerChatGuard({ operation: 'status' }, testRuntime.context, 2000)).resolves.toMatchObject({ byReview: { unreviewed: 0, confirmed: 0, 'false-positive': 1 }, recentIncidents: [{ incidentId, review: 'false-positive' }] });
    const beforeTest = JSON.stringify(testRuntime.value());
    await expect(administerChatGuard({ operation: 'test', message: 'flag sample text', priorMatchingMessages: 2 }, testRuntime.context, 2000)).resolves.toMatchObject({ operation: 'test', flagged: true, rules: expect.arrayContaining(['blocked-term', 'repeated-message']), persisted: false, enforcementPerformed: false });
    expect(JSON.stringify(testRuntime.value())).toBe(beforeTest);
    await expect(administerChatGuard({ operation: 'clear', approvedByCreator: false }, testRuntime.context, 2000)).rejects.toThrow('Creator approval');
    await expect(administerChatGuard({ operation: 'clear', approvedByCreator: true }, testRuntime.context, 2000)).resolves.toMatchObject({ removedIncidents: 1, enforcementPerformed: false });
    await expect(administerChatGuard({ operation: 'status' }, testRuntime.context, 2000)).resolves.toMatchObject({ incidentCount: 0, trackedObservationCount: 0 });
  });

  it('provides a filtered, paginated, privacy-safe moderation dashboard', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'warn' });
    await processChatGuardEvent(event('flag twitch', { eventId: 'dashboard-twitch' }), testRuntime.context, 1_000);
    await processChatGuardEvent(event('flag youtube', { eventId: 'dashboard-youtube', platform: 'youtube', user: { id: 'youtube-private-id', name: 'Private Name', actorType: 'human', roles: [] } }), testRuntime.context, 2_000);
    const firstPage = await administerChatGuard({ operation: 'incidents', offset: 0, limit: 1 }, testRuntime.context, 3_000);
    expect(firstPage).toMatchObject({ operation: 'incidents', totalMatching: 2, offset: 0, limit: 1, hasMore: true, nextOffset: 1,
      incidents: [expect.objectContaining({ platform: 'youtube', review: 'unreviewed', viewerFingerprint: expect.stringMatching(/^[a-f0-9]{12}$/u), enforcement: { mode: 'warn', status: 'succeeded', error: '' } })] });
    const filtered = await administerChatGuard({ operation: 'incidents', platform: 'twitch', rule: 'blocked-term', review: 'unreviewed', enforcementStatus: 'succeeded', offset: 0, limit: 25 }, testRuntime.context, 3_000);
    expect(filtered).toMatchObject({ totalMatching: 1, hasMore: false, incidents: [expect.objectContaining({ platform: 'twitch', rules: ['blocked-term'] })] });
    const serialized = JSON.stringify({ firstPage, filtered });
    expect(serialized).not.toContain('flag twitch'); expect(serialized).not.toContain('flag youtube');
    expect(serialized).not.toContain('youtube-private-id'); expect(serialized).not.toContain('Private Name');
  });

  it('uses creator-approved temporary link permits once without bypassing unrelated rules or storing account IDs', async () => {
    const testRuntime = runtime({ blockedDomains: ['blocked.test'], detectLinks: false, detectCaps: false, detectRepeatedCharacters: false, detectLongMessages: false, detectRepeatedMessages: false });
    await expect(administerChatGuard({ operation: 'permit', platform: 'twitch', userId: 'stable-user-id', durationMinutes: 15, maximumUses: 1, approvedByCreator: true }, testRuntime.context, 1000)).resolves.toMatchObject({ activePermitCount: 1, maximumUses: 1, enforcementPerformed: false });
    expect(JSON.stringify(testRuntime.value())).not.toContain('stable-user-id');
    await expect(processChatGuardEvent(event('https://blocked.test/first', { eventId: 'permit-first' }), testRuntime.context, 2000)).resolves.toMatchObject({ flagged: false, permitApplied: true });
    await expect(processChatGuardEvent(event('https://blocked.test/second', { eventId: 'permit-second' }), testRuntime.context, 3000)).resolves.toMatchObject({ flagged: true, permitApplied: false, rules: ['blocked-domain'] });
    await administerChatGuard({ operation: 'permit', platform: 'twitch', userId: 'stable-user-id', durationMinutes: 15, maximumUses: 2, approvedByCreator: true }, testRuntime.context, 4000);
    await expect(administerChatGuard({ operation: 'clear-permits', approvedByCreator: true }, testRuntime.context, 5000)).resolves.toMatchObject({ removedPermits: 1, enforcementPerformed: false });
    await expect(administerChatGuard({ operation: 'status' }, testRuntime.context, 5000)).resolves.toMatchObject({ activePermitCount: 0 });
  });

  it('manages deliberate trusted stable IDs and masks them in wizard status', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'] });
    await expect(administerChatGuard({ operation: 'trust-add', platform: 'twitch', userId: 'private-stable-user-123456', label: 'Helpful Mod', approvedByCreator: true }, testRuntime.context, 1000)).resolves.toMatchObject({ trustedAccountCount: 1 });
    await expect(processChatGuardEvent(event('flag', { user: { id: 'private-stable-user-123456', name: 'Different Name', actorType: 'human', roles: [] } }), testRuntime.context, 2000)).resolves.toBeUndefined();
    const status = await administerChatGuard({ operation: 'status' }, testRuntime.context, 3000);
    expect(status.trustedAccounts).toEqual([expect.objectContaining({ platform: 'twitch', label: 'Helpful Mod', idSuffix: '123456' })]);
    expect(JSON.stringify(status)).not.toContain('private-stable-user-123456');
    await expect(administerChatGuard({ operation: 'trust-remove', accountKey: status.trustedAccounts[0].accountKey, approvedByCreator: true }, testRuntime.context, 4000)).resolves.toMatchObject({ removed: 1, trustedAccountCount: 0 });
  });

  it('trusts a replied-to stable viewer through the intake-owned moderator command', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'] });
    await chatGuard.onEvent({
      eventType: 'command.received', platform: 'twitch', metadata: { simulated: false },
      user: { id: 'moderator-id', name: 'mod', displayName: 'Mod', actorType: 'human', roles: ['moderator'] },
      payload: { command: 'guardtrust', replyUserId: 'trusted-stable-id', replyUserName: 'Helpful Viewer' },
    }, testRuntime.context);
    const status = await administerChatGuard({ operation: 'status' }, testRuntime.context, 3000);
    expect(status.trustedAccounts).toEqual([expect.objectContaining({ platform: 'twitch', label: 'Helpful Viewer', idSuffix: 'ble-id' })]);
    expect(JSON.stringify(status)).not.toContain('trusted-stable-id');
  });

  it('requires both approval gates, caps actions, and never enforces simulations', async () => {
    const testRuntime = runtime({ blockedTerms: ['flag'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'timeout', maximumEnforcementsPerMinute: 1 });
    await expect(processChatGuardEvent(event('flag once'), testRuntime.context, 1000)).resolves.toMatchObject({ enforcement: 'dispatched' });
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledWith('9b8d5b4a-6a6f-4f63-a09a-85bddc872ea9', expect.objectContaining({ chatGuardPlatform: 'twitch', chatGuardMode: 'timeout', chatGuardUserId: 'stable-user-id' }));
    await expect(processChatGuardEvent(event('flag twice', { eventId: 'second' }), testRuntime.context, 2000)).resolves.toMatchObject({ enforcement: 'unsupported' });
    expect(testRuntime.context.streamerbot.runApprovedAction).toHaveBeenCalledTimes(1);
    const simulation = runtime({ blockedTerms: ['flag'], includeSimulated: true, enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'ban' });
    await expect(processChatGuardEvent(event('flag simulation', { eventId: 'sim', metadata: { simulated: true } }), simulation.context, 1000)).resolves.toMatchObject({ enforcement: 'none' });
    expect(simulation.context.streamerbot.runApprovedAction).not.toHaveBeenCalled();
  });

  it('limits enforcement by selected platform, selected signals, threshold, and per-viewer cooldown', async () => {
    const policy = runtime({ blockedTerms: ['flag'], blockedDomains: ['blocked.test'], enforcementEnabled: true, creatorApprovedEnforcement: true, enforcementMode: 'timeout', enforcementPlatforms: ['twitch'], enforcedRules: ['blocked-domain'], minimumRuleMatches: 1, maximumEnforcementsPerMinute: 20, perUserEnforcementCooldownSeconds: 60 });
    await expect(processChatGuardEvent(event('flag only'), policy.context, 1000)).resolves.toMatchObject({ flagged: true, enforcement: 'below-threshold' });
    await expect(processChatGuardEvent(event('https://blocked.test', { eventId: 'domain-one' }), policy.context, 2000)).resolves.toMatchObject({ enforcement: 'dispatched' });
    await expect(processChatGuardEvent(event('https://blocked.test/again', { eventId: 'domain-two' }), policy.context, 3000)).resolves.toMatchObject({ enforcement: 'unsupported' });
    await expect(processChatGuardEvent(event('https://blocked.test/youtube', { eventId: 'domain-youtube', platform: 'youtube' }), policy.context, 70_000)).resolves.toMatchObject({ enforcement: 'not-selected' });
    expect(policy.context.streamerbot.runApprovedAction).toHaveBeenCalledTimes(1);
  });
});
