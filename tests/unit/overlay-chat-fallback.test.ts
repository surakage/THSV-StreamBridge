import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AddOnCapabilityBroker } from '../../bridge/core/addon-capability-broker.js';
import { overlayChatMessage, overlayOutputPlan, type OverlayOutputMode } from '../../bridge/core/overlay-chat-fallback.js';
import type { AddOnOutboundMessageRequestV2 } from '../../bridge/contracts/v2/addon-capability.js';
import { OverlayOutputStore } from '../../bridge/services/overlay-output-store.js';
import { silentLogger } from '../helpers.js';

const GREETING = 'thsv.chatter-greeting';

function setup(mode: OverlayOutputMode, overlayOpen: boolean, live: readonly string[] = ['twitch', 'kick']) {
  const publish = vi.fn(async () => undefined);
  const route = vi.fn(async (request: AddOnOutboundMessageRequestV2) => [{ platform: request.sourcePlatform ?? 'twitch', accepted: true, parts: 1 }] as const);
  return { publish, route, dependencies: { publishOverlay: publish, routeOutboundMessage: route, overlayOutput: { mode: () => mode, overlayOpen: () => overlayOpen, livePlatforms: () => live } } };
}

async function flush(): Promise<void> { await new Promise((resolve) => setTimeout(resolve, 0)); }

describe('overlay results in chat', () => {
  it('words the result cards and leaves drawing-only topics alone', () => {
    expect(overlayChatMessage(GREETING, `${GREETING}.greeting.show`, { greeting: 'Welcome in, Otter!' })).toBe('Welcome in, Otter!');
    expect(overlayChatMessage('thsv.first-five', 'thsv.first-five.card.show', { title: 'FIRST FIVE', text: '1. Otter' })).toBe('FIRST FIVE - 1. Otter');
    expect(overlayChatMessage('thsv.village-hydration-station', 'thsv.village-hydration-station.hydration.update', { notice: { text: 'Time for a sip!' } })).toBe('💧 Time for a sip!');
    expect(overlayChatMessage('thsv.local-clock', 'thsv.local-clock.clock.update', { time: '9:00' })).toBeUndefined();
    expect(overlayChatMessage(GREETING, `${GREETING}.greeting.show`, { greeting: 'Hi', templatePreview: true })).toBeUndefined();
    expect(overlayChatMessage('thsv.village-roll-call', 'thsv.village-roll-call.card.show', { mode: 'preview', title: 'x', text: 'y' })).toBeUndefined();
  });

  it('lets Chat First speak only when its own chat message is off', () => {
    const payload = { latest: 'kick', entries: [{ platform: 'kick', platformLabel: 'Kick', name: 'Otter' }] };
    expect(overlayChatMessage('thsv.chat-first', 'thsv.chat-first.firsts.update', payload, { chatMessage: true })).toBeUndefined();
    expect(overlayChatMessage('thsv.chat-first', 'thsv.chat-first.firsts.update', payload, { chatMessage: false })).toBe('🥇 Otter was first in Kick!');
  });

  it('plans each mode', () => {
    expect(overlayOutputPlan('auto', true)).toEqual({ overlay: true, chat: false });
    expect(overlayOutputPlan('auto', false)).toEqual({ overlay: true, chat: true });
    expect(overlayOutputPlan('overlay', false)).toEqual({ overlay: true, chat: false });
    expect(overlayOutputPlan('chat', true)).toEqual({ overlay: false, chat: true });
    expect(overlayOutputPlan('both', true)).toEqual({ overlay: true, chat: true });
  });

  it('sends the result to the chat that triggered it when no overlay page is open', async () => {
    const { publish, route, dependencies } = setup('auto', false);
    const broker = new AddOnCapabilityBroker(silentLogger, await mkdtemp(join(tmpdir(), 'thsv-overlay-chat-')), dependencies);
    const context = broker.contextFor({ moduleId: GREETING, permissions: ['overlay.publish'], approvedActionIds: [] });
    await broker.runWithTrigger({ platform: 'youtube', metadata: { simulated: false } }, async () => { await context.overlay.publish(`${GREETING}.greeting.show`, { greeting: 'Welcome in, Otter!' }); });
    await flush();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(route).toHaveBeenCalledWith({ message: 'Welcome in, Otter!', routing: 'source', sourcePlatform: 'youtube', overflow: 'split' }, expect.anything());
  });

  it('keeps quiet when the overlay is open, and skips the overlay in Chat mode', async () => {
    const open = setup('auto', true);
    const quiet = new AddOnCapabilityBroker(silentLogger, await mkdtemp(join(tmpdir(), 'thsv-overlay-chat-')), open.dependencies).contextFor({ moduleId: GREETING, permissions: ['overlay.publish'], approvedActionIds: [] });
    await quiet.overlay.publish(`${GREETING}.greeting.show`, { greeting: 'Hi' }); await flush();
    expect(open.route).not.toHaveBeenCalled(); expect(open.publish).toHaveBeenCalledTimes(1);

    const chat = setup('chat', true);
    const chatOnly = new AddOnCapabilityBroker(silentLogger, await mkdtemp(join(tmpdir(), 'thsv-overlay-chat-')), chat.dependencies).contextFor({ moduleId: GREETING, permissions: ['overlay.publish'], approvedActionIds: [] });
    await chatOnly.overlay.publish(`${GREETING}.greeting.show`, { greeting: 'Hi' }); await flush();
    expect(chat.publish).not.toHaveBeenCalled();
    expect(chat.route).toHaveBeenCalledWith({ message: 'Hi', routing: 'selected', selectedPlatforms: ['twitch', 'kick'], overflow: 'split' }, expect.anything());
  });

  it('says a repeated result once and never posts test events', async () => {
    const { route, dependencies } = setup('chat', false);
    const broker = new AddOnCapabilityBroker(silentLogger, await mkdtemp(join(tmpdir(), 'thsv-overlay-chat-')), dependencies);
    const context = broker.contextFor({ moduleId: 'thsv.village-hydration-station', permissions: ['overlay.publish'], approvedActionIds: [] });
    const topic = 'thsv.village-hydration-station.hydration.update';
    await context.overlay.publish(topic, { notice: { text: 'Sip!' } });
    await context.overlay.publish(topic, { notice: { text: 'Sip!' } });
    await broker.runWithTrigger({ platform: 'twitch', metadata: { simulated: true } }, async () => { await context.overlay.publish(topic, { notice: { text: 'Test sip' } }); });
    await flush();
    expect(route).toHaveBeenCalledTimes(1);
  });

  it('saves the choice per extension and refuses unknown ones', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'thsv-overlay-output-')), 'overlay-output.json');
    const store = new OverlayOutputStore(path);
    expect(store.mode(GREETING)).toBe('auto');
    await store.set(GREETING, 'chat');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ [GREETING]: 'chat' });
    expect(new OverlayOutputStore(path).mode(GREETING)).toBe('chat');
    await expect(store.set('thsv.local-clock', 'chat')).rejects.toThrow('no overlay result');
    await expect(store.set(GREETING, 'loud')).rejects.toThrow('Pick Auto');
  });
});
