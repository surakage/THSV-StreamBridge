import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { timedActionsSchema, type PlatformConfig } from '../../schemas/config.js';
import { TimedActionsAdapter } from '../../bridge/adapters/timed-actions-adapter.js';
import { livePlatformsFrom, sendingPlatformsFrom } from '../../bridge/services/sprigcast-direct-scene-client.js';
import { silentLogger } from '../helpers.js';
import type { NormalizedEvent } from '../../schemas/event.js';

const TURNED_ON = ['twitch', 'youtube', 'kick', 'tiktok'];
const place = (id: string, service: string, on: boolean) => ({ id, name: service, service, shape: 'horizontal', state: on ? 'live' : 'stopped', on });

describe('platforms SprigCast really sends to', () => {
  it('counts only places that are on', () => {
    const sending = sendingPlatformsFrom({ on: true, places: [place('a', 'twitch', true), place('b', 'youtube', false), place('c', 'kick', false), place('d', 'tiktok', true)] }, { places: [] });
    expect(sending).toEqual({ platforms: ['twitch', 'tiktok'], testOnly: [] });
    expect(livePlatformsFrom(TURNED_ON, sending)).toEqual(['twitch', 'tiktok']);
  });

  it('treats a Twitch bandwidth test on its own as a test stream', () => {
    const sending = sendingPlatformsFrom({ on: true, places: [place('a', 'twitch', true), place('b', 'youtube', false)] }, { places: [{ id: 'a', service: 'twitch', bandwidth_test: true }] });
    expect(sending).toEqual({ platforms: [], testOnly: ['twitch'] });
    expect(livePlatformsFrom(TURNED_ON, sending)).toBe('test');
  });

  it('leaves a test place out when other places are really live', () => {
    const sending = sendingPlatformsFrom({ on: true, places: [place('a', 'twitch', true), place('b', 'youtube', true)] }, { places: [{ id: 'a', bandwidth_test: true }] });
    expect(livePlatformsFrom(TURNED_ON, sending)).toEqual(['youtube']);
  });

  it('keeps every turned-on platform when SprigCast cannot say', () => {
    expect(sendingPlatformsFrom({ on: true }, {})).toBeUndefined();
    expect(sendingPlatformsFrom({ on: true, places: [{ id: 'a', name: 'Twitch', on: true }] }, {})).toBeUndefined();
    expect(livePlatformsFrom(TURNED_ON, undefined)).toEqual(TURNED_ON);
    // Places still starting (none on yet): nothing to go by, so nothing is dropped.
    expect(livePlatformsFrom(TURNED_ON, { platforms: [], testOnly: [] })).toEqual(TURNED_ON);
  });
});

describe('timed chat messages during a stream', () => {
  const platformConfig: PlatformConfig = { enabled: true, inputEnabled: true, outputEnabled: false, adapter: 'timed-actions', capabilities: ['timedActions'], reconnect: { enabled: false, initialDelayMs: 10, maxDelayMs: 10, maxAttempts: 0 } };
  let root = '';
  afterEach(async () => { vi.useRealTimers(); if (root !== '') await rm(root, { recursive: true, force: true }); });

  const makeAdapter = async (deliveryPlatforms: string[]) => {
    root = await mkdtemp(join(tmpdir(), 'timed-live-'));
    const config = timedActionsSchema.parse({ stateFile: join(root, 'state.json'), definitions: [{
      id: 'socials', name: 'Socials', enabled: true, intervalMode: 'fixed', everyMinutes: 10, firstRunAfterMinutes: 10, missedRunPolicy: 'skip',
      selection: { mode: 'fixed' }, payload: { message: 'slothbloom-and-me' },
      target: { provider: 'run-existing-action', actionId: '7d107c29-1127-5bb1-ae8b-6f04d89a71d4', actionName: 'Timed Message Output', approvedByCreator: true, deliveryPlatforms },
    }] });
    return new TimedActionsAdapter('timers', platformConfig, config, () => 0.5);
  };

  it('only reaches the chats of platforms that are live', async () => {
    vi.useFakeTimers(); vi.setSystemTime('2026-12-05T18:00:00Z');
    const adapter = await makeAdapter(['twitch', 'youtube', 'kick', 'tiktok']);
    const events: NormalizedEvent[] = [];
    try {
      await adapter.start({ logger: silentLogger, emit: async (event) => { events.push(event as NormalizedEvent); return { accepted: true }; } });
      await adapter.recoverLiveSession(['twitch']);
      await vi.advanceTimersByTimeAsync(600_000);
      await vi.waitFor(() => expect(events).toHaveLength(1));
      expect(events[0]?.payload['deliveryPlatforms']).toEqual(['twitch']);
    } finally { await adapter.stop(); }
  });

  it('skips a run whose chats are all offline', async () => {
    vi.useFakeTimers(); vi.setSystemTime('2026-12-05T18:00:00Z');
    const adapter = await makeAdapter(['kick']);
    const events: NormalizedEvent[] = [];
    try {
      await adapter.start({ logger: silentLogger, emit: async (event) => { events.push(event as NormalizedEvent); return { accepted: true }; } });
      await adapter.recoverLiveSession(['twitch']);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(events).toHaveLength(0);
    } finally { await adapter.stop(); }
  });

  it('backs off when sending fails and gives up on that run after about a minute', async () => {
    vi.useFakeTimers(); vi.setSystemTime('2026-12-05T18:00:00Z');
    const adapter = await makeAdapter(['twitch']);
    let attempts = 0;
    try {
      await adapter.start({ logger: silentLogger, emit: async () => { attempts += 1; throw new Error('Streamer.bot is closed'); } });
      await adapter.recoverLiveSession(['twitch']);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(attempts).toBe(1);
      // 1 + 2 + 4 + 8 + 16 + 32 s of retries: 7 tries in all, then nothing until the next run.
      await vi.advanceTimersByTimeAsync(63_000);
      expect(attempts).toBe(7);
      // Saving the skipped run is real file work, so wait for the next run to be armed before moving the clock.
      await vi.waitFor(() => expect((adapter as unknown as { timers: Map<string, unknown> }).timers.has('socials')).toBe(true), { timeout: 10_000 });
      await vi.advanceTimersByTimeAsync(400_000);
      expect(attempts).toBe(7);
      // The next run (20 minutes in) tries again.
      await vi.advanceTimersByTimeAsync(137_000);
      expect(attempts).toBe(8);
    } finally { await adapter.stop(); }
  });
});
