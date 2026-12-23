import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page, Route } from '@playwright/test';
import { expect, test } from './fixtures.js';

declare global {
  interface Window {
    __thsvPublishAddOnEvent?: (payload: unknown) => void;
    __thsvSentAddOnMessages?: unknown[];
  }
}

const token = 'playwright-control-token-with-32-characters';

function oneSecondWaveFile(): Buffer {
  const sampleRate = 44_100;
  const samples = Buffer.alloc(sampleRate * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

async function fixture(name: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(`tests/fixtures/${name}`, 'utf8')) as Record<string, unknown>;
}

async function simulate(request: APIRequestContext, input: Record<string, unknown>, suffix: string): Promise<void> {
  const source = input['source'] as Record<string, unknown>;
  const eventId = `${String(input['eventId'])}-${randomUUID()}-${suffix}`;
  const response = await request.post('/simulate', {
    headers: { authorization: `Bearer ${token}` },
    data: { ...input, eventId, source: { ...source, eventId } },
  });
  expect(response.status()).toBe(202);
}

async function installAddOnOverlayTransport(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'SharedWorker', { configurable: true, value: undefined });
    class TestWebSocket extends EventTarget {
      static readonly OPEN = 1;
      readonly readyState = TestWebSocket.OPEN;

      constructor() {
        super();
        window.__thsvPublishAddOnEvent = (payload: unknown) => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
        queueMicrotask(() => this.dispatchEvent(new Event('open')));
      }

      send(data: string): void {
        // Lifecycle reports are recorded so tests can assert what the overlay told the add-on.
        try { (window.__thsvSentAddOnMessages ??= []).push(JSON.parse(data)); } catch { /* Ignore non-JSON frames. */ }
      }
      close(): void { this.dispatchEvent(new Event('close')); }
    }
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: TestWebSocket });
  });
}

test('wizard presents the safe Streamer.bot launcher as a guided connection workflow', async ({ page }) => {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill(token);
  await page.locator('#login-form button').click();
  await page.locator('[data-view="streamerbot"]').click();
  await expect(page.getByRole('heading', { name: 'Launcher' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Detect Automatically' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose Streamer.bot.exe' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start All' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Streamer.bot' })).toBeVisible();
  // The start-up programs sit in a folded section so the launcher part stays short.
  await page.locator('[data-disclosure-key="panel:streamerbot:launch-apps"] > summary').click();
  await expect(page.getByRole('heading', { name: 'Program List' })).toBeVisible();
  await expect(page.getByLabel('OBS Executable')).toBeVisible();
  await expect(page.getByLabel('Speaker.bot Executable')).toBeVisible();
  // Folders and shortcuts fold under More Options so the launcher shows only what setup needs.
  await page.locator('details.launcher-extra > summary').click();
  await expect(page.getByRole('button', { name: 'Desktop Shortcut' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Folder' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy Target' })).toBeVisible();
  await expect(page.getByLabel('Stream Deck One-Button Target')).toHaveAttribute('readonly', '');
  await expect(page.locator('#streamerbot-launcher-state')).toContainText(/Safe launcher|Streamer\.bot/u);
  await page.locator('[data-view="overview"]').click();
  await expect(page.getByRole('button', { name: 'Download Key' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy Token' })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Key' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('THSV StreamBridge Recovery Key.txt');
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  expect(await readFile(downloadPath, 'utf8')).toContain(`Control token: ${token}`);
});

async function publishViewerSpotlightCard(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.evaluate((cardPayload) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1',
    kind: 'addon.publish',
    moduleId: 'thsv.viewer-spotlight',
    topic: 'thsv.viewer-spotlight.card.show',
    payload: cardPayload,
  }), payload);
}

/** How much of the Critter Catch stage is drawn (pixels that aren't see-through). */
async function stageInk(page: Page): Promise<number> {
  return await page.locator('#cc-stage').evaluate((canvas) => {
    const data = (canvas as HTMLCanvasElement).getContext('2d')?.getImageData(0, 0, (canvas as HTMLCanvasElement).width, (canvas as HTMLCanvasElement).height).data ?? new Uint8ClampedArray();
    let ink = 0; for (let index = 3; index < data.length; index += 4) if ((data[index] ?? 0) > 40) ink += 1;
    return ink;
  });
}

async function publishAddOnEvent(page: Page, moduleId: string, topic: string, payload: Record<string, unknown>): Promise<void> {
  await page.evaluate(({ moduleId: eventModuleId, topic: eventTopic, payload: eventPayload }) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1',
    kind: 'addon.publish',
    moduleId: eventModuleId,
    topic: eventTopic,
    payload: eventPayload,
  }), { moduleId, topic, payload });
}

test('built-in live captions render bounded plain text with creator styling', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/captions');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-live-captions-v1',
    kind: 'caption.show',
    payload: {
      text: '<b>Readable creator speech</b>', durationMs: 30_000,
      style: { fontFamily: 'serif', fontSizePx: 72, fontWeight: 800, textColor: '#ffffff', textAlign: 'center', outlineColor: '#000000', outlineWidthPx: 2, backgroundMode: 'highlight', backgroundColor: '#101722', backgroundOpacity: 0.9, paddingPx: 20, borderRadiusPx: 18, shadowEnabled: true, shadowColor: '#000000', shadowBlurPx: 12, shadowOffsetXpx: 0, shadowOffsetYpx: 4, position: 'top', maximumWidthPercent: 80, maximumLines: 2, animation: 'fade' },
    },
  }));
  await expect(page.locator('#caption')).toBeVisible();
  await expect(page.locator('#caption-text')).toHaveText('<b>Readable creator speech</b>');
  await expect(page.locator('#caption')).toHaveAttribute('data-background', 'highlight');
  await expect(page.locator('#caption-stage')).toHaveAttribute('data-position', 'top');
  await expect(page.locator('#caption')).toHaveCSS('font-size', '72px');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-live-captions-v1', kind: 'caption.show',
    payload: {
      text: Array(80).fill('bounded').join(' '), durationMs: 30_000,
      style: { fontFamily: 'serif', fontSizePx: 72, fontWeight: 800, textColor: '#ffffff', textAlign: 'center', outlineColor: '#000000', outlineWidthPx: 2, backgroundMode: 'highlight', backgroundColor: '#101722', backgroundOpacity: 0.9, paddingPx: 20, borderRadiusPx: 18, shadowEnabled: true, shadowColor: '#000000', shadowBlurPx: 12, shadowOffsetXpx: 0, shadowOffsetYpx: 4, position: 'top', maximumWidthPercent: 80, maximumLines: 2, animation: 'fade' },
    },
  }));
  const bounded = await page.locator('#caption').evaluate((element) => {
    const style = getComputedStyle(element);
    return element.getBoundingClientRect().height <= Number.parseFloat(style.lineHeight) * 2 + 1;
  });
  expect(bounded).toBe(true);
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-live-captions-v1', kind: 'caption.clear' }));
  await expect(page.locator('#caption')).toBeHidden();
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-live-captions-v1', kind: 'caption.show',
    payload: { text: 'This delayed caption must stay hidden', durationMs: 30_000, expiresAt: '2000-01-01T00:00:00.000Z', style: {} },
  }));
  await expect(page.locator('#caption')).toBeHidden();
  await expect(page.locator('#caption-text')).toHaveText('');
});

test('Ad Break Companion uses a compact bounded browser source and fades away cleanly', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/ad-break', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 480, height: 180 });
  await page.goto('/overlay/ad-break');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await publishAddOnEvent(page, 'thsv.ad-break-companion', 'thsv.ad-break-companion.timer.update', {
    variant: 'ad-break', phase: 'scheduled', label: 'AD BREAK IN', remainingSeconds: 60, maximumSeconds: 60,
    remainingText: '01:00', running: true, live: true, badgeText: 'UPCOMING', lastReason: 'A quick break is coming up',
    contextText: 'Twitch - 3 snoozes available', warning: false, critical: false,
    preview: true,
    style: { fontFamily: 'broadcast', backgroundMode: 'glass', backgroundColor: '#101722', backgroundOpacity: 0.9, accentColor: '#f4c95d', textColor: '#ffffff', mutedColor: '#d9e2ef', warningColor: '#f4c95d', criticalColor: '#ff6b7d', liveColor: '#f4c95d', borderColor: '#f4c95d', showProgressBar: true },
  });
  const shell = page.locator('#timer-shell');
  await expect(shell).toBeVisible();
  await expect(shell).toHaveAttribute('data-variant', 'ad-break');
  await expect(page.locator('#timer-time')).toHaveText('01:00');
  const layout = await shell.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { width: bounds.width, height: bounds.height, inside: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 };
  });
  expect(layout).toMatchObject({ inside: true, bounded: true });
  expect(layout.width).toBeLessThanOrEqual(440);
  expect(layout.height).toBeLessThanOrEqual(160);
  await publishAddOnEvent(page, 'thsv.ad-break-companion', 'thsv.ad-break-companion.timer.hide', {});
  await expect(shell).toBeVisible();
  await publishAddOnEvent(page, 'thsv.ad-break-companion', 'thsv.ad-break-companion.timer.update', {
    variant: 'ad-break', phase: 'active', label: 'AD BREAK', remainingSeconds: 90, maximumSeconds: 90,
    remainingText: '01:30', running: true, live: true, badgeText: 'IN PROGRESS', lastReason: 'The stream will be right back',
    contextText: 'Twitch - scheduled break', warning: false, critical: false,
    style: { fontFamily: 'broadcast', backgroundMode: 'glass', backgroundColor: '#101722', backgroundOpacity: 0.9, accentColor: '#f4c95d', textColor: '#ffffff', mutedColor: '#d9e2ef', warningColor: '#f4c95d', criticalColor: '#ff6b7d', liveColor: '#f4c95d', borderColor: '#f4c95d', showProgressBar: true },
  });
  await expect(page.locator('#timer-time')).toHaveText('01:30');
  const activeLayout = await shell.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { width: bounds.width, height: bounds.height, inside: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight };
  });
  expect(activeLayout).toMatchObject({ inside: true });
  expect(activeLayout.width).toBeLessThanOrEqual(440);
  expect(activeLayout.height).toBeLessThanOrEqual(160);
  await publishAddOnEvent(page, 'thsv.ad-break-companion', 'thsv.ad-break-companion.timer.hide', {});
  await expect(shell).toHaveClass(/timer-fading/u);
  await expect(shell).toBeHidden({ timeout: 2_000 });
});

test('wizard stays readable at a narrow width and remembers its selected theme', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 850 });
  await page.goto('/wizard/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(?:dark|light)$/u);
  const initialTheme = await page.locator('html').getAttribute('data-theme');
  await page.locator('#theme-toggle').click();
  const selectedTheme = initialTheme === 'dark' ? 'light' : 'dark';
  await expect(page.locator('html')).toHaveAttribute('data-theme', selectedTheme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', selectedTheme);
  await expect(page.locator('header')).toHaveCSS('flex-direction', 'column');
  expect(await page.locator('body').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#connection-configuration')).toHaveText('Active');
  await expect(page.locator('[data-panel="overview"] > .page-header')).toBeVisible();
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.locator('[data-view="chat-overlay"]').click();
  const narrowSaveLayout = await page.locator('#chat-overlay-form').evaluate((form) => {
    const preview = form.querySelector('#chat-preview-card');
    const saveRow = form.querySelector('.guided-save-row');
    if (!(preview instanceof HTMLElement) || !(saveRow instanceof HTMLElement)) throw new Error('Chat preview or save row is missing.');
    const previewBounds = preview.getBoundingClientRect();
    const saveBounds = saveRow.getBoundingClientRect();
    return {
      position: getComputedStyle(saveRow).position,
      followsPreview: saveBounds.top >= previewBounds.bottom,
      noHorizontalOverflow: form.scrollWidth <= form.clientWidth + 1,
    };
  });
  expect(narrowSaveLayout).toEqual({ position: 'static', followsPreview: true, noHorizontalOverflow: true });
});

test('wizard exposes automatic commands and one shared non-repeating timed-message list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();

  await page.locator('[data-view="command-sync"]').click();
  await expect(page.locator('[data-panel="command-sync"] h2')).toHaveText('Commands');
  await expect(page.locator('#command-directory-catalog')).toBeVisible();
  await expect(page.locator('#command-directory-search')).toBeVisible();
  await page.locator('[data-disclosure-key="panel:command-sync:moderator-directory"] > summary').click();
  await expect(page.locator('#moderator-command-directory-catalog')).toBeVisible();
  await expect(page.locator('#moderator-command-directory-state')).toContainText('never published');
  await page.locator('#expand-command-directory').click();
  const commandRows = page.locator('.command-center-list article');
  expect(await commandRows.count()).toBeGreaterThan(0);
  // Sharing folds under Share List; open it to check where it sits.
  await page.locator('details.command-directory-share > summary').click();
  const commandLayout = await page.locator('[data-disclosure-key="panel:command-sync:viewer-directory"]').evaluate((card) => {
    const catalog = card.querySelector('#command-directory-catalog')?.getBoundingClientRect();
    const sharing = card.querySelector('.command-directory-sharing')?.getBoundingClientRect();
    const codes = [...card.querySelectorAll('.command-center-list code')];
    return {
      sharingBelowCatalog: Boolean(catalog && sharing && sharing.top >= catalog.bottom),
      commandsStayOnOneLine: codes.every((code) => getComputedStyle(code).whiteSpace === 'nowrap'),
      descriptionsAreNotClipped: [...card.querySelectorAll('.command-center-description')].every((description) => {
        const style = getComputedStyle(description);
        return style.whiteSpace === 'normal' && style.overflow !== 'hidden' && style.textOverflow !== 'ellipsis';
      }),
      noHorizontalOverflow: card.scrollWidth <= card.clientWidth + 1,
    };
  });
  expect(commandLayout).toEqual({ sharingBelowCatalog: true, commandsStayOnOneLine: true, descriptionsAreNotClipped: true, noHorizontalOverflow: true });
  const firstCommand = await commandRows.first().locator('code').innerText();
  await page.locator('#command-directory-search').fill(firstCommand);
  expect(await page.locator('.command-center-list article:not([hidden])').count()).toBeGreaterThan(0);
  await page.locator('#command-directory-search').fill('');
  await page.setViewportSize({ width: 620, height: 900 });
  const narrowCommandLayout = await page.locator('[data-disclosure-key="panel:command-sync:viewer-directory"]').evaluate((card) => {
    const urlGrid = card.querySelector('.command-directory-url-grid');
    const commandRow = card.querySelector('.command-center-list article');
    if (!(urlGrid instanceof HTMLElement) || !(commandRow instanceof HTMLElement)) throw new Error('Command directory layout is incomplete.');
    return {
      noHorizontalOverflow: card.scrollWidth <= card.clientWidth + 1,
      urlColumns: getComputedStyle(urlGrid).gridTemplateColumns.split(' ').length,
      rowColumns: getComputedStyle(commandRow).gridTemplateColumns.split(' ').length,
    };
  });
  expect(narrowCommandLayout).toEqual({ noHorizontalOverflow: true, urlColumns: 1, rowColumns: 1 });
  await expect(page.locator('[data-panel="command-sync"] .transaction[aria-hidden="true"]')).toBeHidden();
  await expect(page.locator('#command-sync-state')).toContainText('Loaded from your extensions');
  if (await page.locator('#new-command-batch-entry').isVisible()) {
  await page.locator('#new-command-batch-entry').click();
  const commandForm = page.locator('#design-command');
  await expect(commandForm.locator('[name="actionName"]')).toBeVisible();
  await expect(commandForm.locator(':scope > details.guided-form-section')).toHaveCount(3);
  await expect(commandForm.locator('[data-guided-section="command-basics"]')).toHaveAttribute('open', '');
  await expect(commandForm.locator('[data-guided-section="command-response"]')).toHaveAttribute('open', '');
  await expect(commandForm.locator('[data-guided-section="command-safety"]')).not.toHaveAttribute('open', '');
  await expect(commandForm.locator('[name="responseMode"]')).toHaveValue('platform-message');
  await expect(commandForm.locator('[name="template"] option')).toHaveCount(28);
  for (const bundled of ['chat-play-control','chat-play-guess','chat-play-answer','chat-play-predict','coin-flip','chat-play-slots','chat-play-roulette','chat-play-rps','chat-play-duel','chat-play-accept','chat-play-decline']) {
    await expect(commandForm.locator(`[name="template"] option[value="${bundled}"]`)).toHaveCount(0);
  }
  await expect(commandForm.locator('[name="template"] option[value="free-games"]')).toHaveText('Free Games Discord guide — YouTube + TikTok');
  await expect(commandForm.locator('[name="template"] option[value="village-jukebox-request"]')).toHaveText('Jukebox request — Multi-platform');
  await expect(commandForm.locator('[name="template"] option[value="village-jukebox-skip"]')).toHaveText('Jukebox moderator skip — Multi-platform');
  await expect(commandForm.locator('[name="template"] option[value="weather"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="discord"]')).toHaveCount(1);
  for (const removed of ['rules', 'love', 'specs', 'emotes', 'bot']) {
    await expect(commandForm.locator(`[name="template"] option[value="${removed}"]`)).toHaveCount(0);
  }
  await expect(commandForm.locator('[name="template"] option[value="viewer-card"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="lurk"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="timezone"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="commands-help"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="magic-8-ball"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="game-suggestion"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="random-joke"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="hug"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="prize-wheel"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="creator-counter"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="custom-counter"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="creator-poll"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="template"] option[value="creator-vote"]')).toHaveCount(0);
  for (const direct of ['village-draw-info','village-draw-enter','village-draw-tickets','village-draw-balance']) {
    await expect(commandForm.locator(`[name="template"] option[value="${direct}"]`)).toHaveCount(0);
  }
  await expect(commandForm.locator('[name="template"] option[value="account-age"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="uptime"]')).toHaveCount(1);
  await expect(commandForm.locator('[name="template"] option[value="follow-age"]')).toBeEnabled();
  await expect(commandForm.locator('[name="commandDeliveryPlatform"]')).toHaveCount(0);
  await expect(commandForm.locator('[name="commandSource"][value="tiktok"]')).toHaveCount(1);
  await commandForm.locator('[name="template"]').selectOption('socials');
  await expect(page.locator('#command-template-support')).toContainText('Multi-platform');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('socials');
  await expect(commandForm.locator('[name="actionName"]')).toHaveValue('THSV Command - Socials');
  await expect(commandForm.locator('[name="messageYoutube"]')).toHaveValue(/replace-link/u);
  await expect(commandForm.locator('[name="messageTiktok"]')).toHaveValue(/replace-link/u);
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(4);
  await commandForm.locator('[name="template"]').selectOption('game-suggestion');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('suggest');
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/thsv\.command\.game-suggestions\.v1/u);
  await commandForm.locator('[name="template"]').selectOption('prize-wheel');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('spinwheel');
  await expect(commandForm.locator('[name="minimumRole"]')).toHaveValue('moderator');
  await expect(commandForm.locator('[name="responseMode"]')).toHaveValue('none');
  await expect(commandForm.locator('[name="customScript"]')).not.toHaveValue(/C:\\Users\\/u);
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(4);
  await commandForm.locator('[name="template"]').selectOption('account-age');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('accountage');
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/api\.twitch\.tv\/helix\/users/u);
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(1);
  await expect(commandForm.locator('[name="commandSource"][value="twitch"]')).toBeChecked();
  await commandForm.locator('[name="template"]').selectOption('uptime');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('uptime');
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/api\.twitch\.tv\/helix\/streams/u);
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(1);
  await expect(commandForm.locator('[name="commandSource"][value="twitch"]')).toBeChecked();
  await commandForm.locator('[name="template"]').selectOption('follow-age');
  await expect(commandForm.locator('[name="name"]')).toHaveValue('followage');
  await expect(commandForm.locator('[name="actionName"]')).toHaveValue('THSV Command - Follow Age');
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(1);
  await expect(commandForm.locator('[name="commandSource"][value="twitch"]')).toBeChecked();
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/api\.twitch\.tv\/helix\/channels\/followers/u);
  await expect(commandForm.locator('[name="globalCooldown"]')).toHaveValue('3');
  await expect(commandForm.locator('[name="userCooldown"]')).toHaveValue('15');
  await expect(page.locator('#command-template-support')).toContainText('Twitch only');
  await commandForm.locator('[name="template"]').selectOption('lurk');
  await expect(commandForm.locator('[name="responseMode"]')).toHaveValue('custom-script');
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/thsv\.command\.lurk\.v1/u);
  await commandForm.locator('[name="template"]').selectOption('timezone');
  await expect(commandForm.locator('[name="actionName"]')).toHaveValue('THSV Command - Streamer Time');
  await expect(commandForm.locator('[name="customScript"]')).toHaveValue(/TimeZoneInfo\.Local/u);
  await expect(commandForm.locator('[name="commandSource"]:checked')).toHaveCount(4);
  await commandForm.locator('[name="template"]').selectOption('game-suggestion');
  await commandForm.locator('button[type="submit"]').click();
  await page.locator('#approve-batch').check();
  await page.locator('#generate-batch').click();
  const generatedSuggestion = page.locator('#command-generation-result pre');
  await expect(generatedSuggestion).toContainText('CPH.SetGlobalVar(suggestionsKey');
  await expect(generatedSuggestion).toContainText('return userName + " suggested \\"" + suggestion + "\\". It is now on the game list!";');
  }

  await page.locator('[data-view="timed-actions"]').click();
  await page.locator('#new-timed-action-entry').click();
  const timedForm = page.locator('#timed-action-form');
  await expect(timedForm.locator('[name="id"]')).toHaveValue('social-rotation');
  await expect(timedForm.locator('[name="selectionMode"]')).toHaveValue('platform-shuffle');
  await expect(timedForm.locator('[name="actionId"]')).toHaveValue('7d107c29-1127-5bb1-ae8b-6f04d89a71d4');
  await expect(timedForm.locator('[name="deliveryPlatform"]:checked')).toHaveCount(5);
  // Everyday fields are on screen; the rest fold under More options.
  await expect(timedForm.locator('details.form-section')).toHaveCount(1);
  await expect(timedForm.locator('details.form-section[open]')).toHaveCount(0);
  await expect(timedForm.locator('[name="name"]')).toBeVisible();
  await expect(timedForm.locator('[name="intervalMode"]')).toBeVisible();
  await expect(timedForm.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(page.locator('#timed-action-readiness')).toContainText('non-repeating rotations for 5 platforms');
  await expect(page.locator('#timed-platform-message-editor')).toBeHidden();
  await expect(page.locator('#timed-shared-messages')).toBeVisible();
  await expect(timedForm.locator('[name="template"] option[value="community-links"]')).toHaveCount(1);
  await expect(timedForm.locator('[name="template"] option[value="rules-help"]')).toHaveCount(1);
  await expect(timedForm.locator('[name="template"] option[value="support"]')).toHaveCount(1);
  await expect(timedForm.locator('[name="template"] option[value="schedule"]')).toHaveCount(1);
  // Every group has its own box for each place picked under Post in.
  const twitchBox = timedForm.locator('[data-timed-group-platform="0:twitch"]');
  await expect(twitchBox).toHaveValue(/Enjoying the stream/u);
  await expect(timedForm.locator('[data-timed-group="0"] [data-timed-group-platform]')).toHaveCount(5);
  await twitchBox.fill('One complete Twitch message.\nA second Twitch message.');
  await timedForm.getByRole('button', { name: 'Copy Twitch to all' }).click();
  await expect(timedForm.locator('[data-timed-group-platform="0:youtube"]')).toHaveValue('One complete Twitch message.\nA second Twitch message.');
  await timedForm.locator('[data-timed-group-platform="0:youtube"]').fill('A YouTube-only message.\nAnother YouTube message.');
  await timedForm.locator('#add-timed-message-group').click();
  await timedForm.locator('[data-timed-group-name="1"]').fill('Community links');
  await timedForm.locator('[data-timed-group-platform="1:twitch"]').fill('Join the Discord community.');
  await expect(timedForm.locator('[data-timed-box-count="0:youtube"]')).toHaveText('2 · 200 max');
  await expect(page.locator('#timed-action-summary')).toContainText('Each place shuffles its own messages from every group');
  await timedForm.locator('[name="deliveryPlatform"][value="kick"]').uncheck();
  await expect(timedForm.locator('[data-timed-group-platform="0:kick"]')).toHaveCount(0);
  await expect(timedForm.locator('[data-timed-group-platform="1:twitch"]')).toHaveValue('Join the Discord community.');
  await expect(page.locator('#timed-platform-message-editor')).toBeHidden();
  await timedForm.locator('[name="intervalMode"]').selectOption('random');
  await expect(timedForm.locator('[data-timed-fixed]')).toBeHidden();
  await expect(timedForm.locator('[data-timed-random]')).toHaveCount(2);
  await expect(page.locator('#timed-action-summary')).toContainText('random minutes');

  await timedForm.locator('summary').filter({ hasText: 'More Options' }).click();
  await timedForm.locator('[name="template"]').selectOption('community-links');
  await page.locator('#apply-timer-template').click();
  await expect(timedForm.locator('[name="enabled"]')).not.toBeChecked();
  await expect(timedForm.locator('[data-timed-group-platform="0:twitch"]')).toHaveValue(/replace-with-your-discord-link/u);
});

test('wizard applies editable chat and alert wording presets without changing other platforms', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await page.locator('[data-view="chat-overlay"]').click();
  await page.locator('#chat-overlay-form > details.more-options').evaluate((fold) => { (fold as HTMLDetailsElement).open = true; }); // Names, events and ignored names fold under More Options.
  await page.locator('#chat-overlay-form details.form-section').filter({ hasText: '4. Events' }).locator('summary').click();

  await page.locator('#chat-event-platform').selectOption('youtube');
  await page.locator('#chat-event-style').selectOption('hype');
  await page.locator('#apply-chat-event-style').click();
  await expect(page.locator('[data-event-template="subscriber"]')).toHaveValue(/LET'S GO!/u);
  await page.locator('#chat-event-platform').selectOption('twitch');
  await expect(page.locator('[data-event-template="follow"]')).toHaveValue('{actor} followed');

  await page.locator('[data-view="alerts"]').click();
  await expect(page.locator('[data-select-alert="youtube:gift"]')).toHaveText('Jewels Gift');
  await expect(page.locator('[data-select-alert="kick:gift"]')).toHaveText('Gift');
  await expect(page.locator('[data-select-alert="tiktok:gift"]')).toHaveText('Gift');
  await page.locator('[data-select-alert="youtube:super-chat"]').click();
  await page.locator('#alert-profile-form [name="alertStyle"]').selectOption('warm');
  await page.locator('#apply-alert-style').click();
  await expect(page.locator('#alert-profile-form [name="titleTemplate"]')).toHaveValue(/thank you!/u);
  await expect(page.locator('#alert-profile-form [name="showThankYou"]')).toBeChecked();
  await expect(page.locator('#alert-profile-form [name="thankYouTemplate"]')).toHaveValue('Thank you for supporting the stream, {actor}!');
  await expect(page.locator('#preview-alert-thank-you')).toContainText('Thank you for supporting the stream');
  await expect(page.locator('#alert-preview-card')).toHaveAttribute('data-platform', 'youtube');
  await expect(page.locator('.preview-alert-event')).toContainText('SUPER CHAT');
  await expect(page.locator('#alert-profile-form [name="detailTemplate"]')).toHaveValue('{message}');
});

test('wizard remembers collapsed sections after a page reload', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await page.locator('[data-view="chat-overlay"]').click();

  const layoutSection = page.locator('#chat-overlay-form details.form-section').filter({ hasText: '1. Layout' });
  await expect(layoutSection).toHaveAttribute('open', '');
  await layoutSection.locator('summary').click();
  await expect(layoutSection).not.toHaveAttribute('open', '');

  await page.reload();
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await page.locator('[data-view="chat-overlay"]').click();
  await expect(page.locator('#chat-overlay-form details.form-section').filter({ hasText: '1. Layout' })).not.toHaveAttribute('open', '');
});

test('wizard progressively reveals advanced blocker, alert, and add-on controls', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();

  await page.locator('[data-view="blockers"]').click();
  await page.locator('#new-blocker-entry').click();
  const blockerForm = page.locator('#add-filter');
  await expect(blockerForm.locator(':scope > details.guided-form-section')).toHaveCount(3);
  await expect(blockerForm.locator('[name="moduleIds"]')).toBeHidden();
  await blockerForm.locator('[name="scope"]').selectOption('module');
  await blockerForm.locator('[data-guided-section="blocker-limits"] summary').click();
  await expect(blockerForm.locator('[name="moduleIds"]')).toBeVisible();

  await page.locator('[data-view="alerts"]').click();
  await page.locator('[data-select-alert="twitch:follow"]').click();
  const alertForm = page.locator('#alert-profile-form');
  await expect(alertForm.locator(':scope > details.guided-form-section')).toHaveCount(5);
  await alertForm.locator('[data-guided-section="alert-appearance"] summary').click();
  await expect(alertForm.locator('[name="cardTransition"]')).toHaveValue('slide-vertical');
  await alertForm.locator('[name="cardTransition"]').selectOption('fade');
  await expect(page.locator('#alert-preview-card')).toHaveAttribute('data-transition', 'fade');
  await alertForm.locator('[data-guided-section="alert-sound"] summary').click();
  await alertForm.locator('[name="customSoundFile"]').setInputFiles({ name: 'one-second.wav', mimeType: 'audio/wav', buffer: oneSecondWaveFile() });
  await expect(alertForm.locator('[name="soundMode"]')).toHaveValue('custom');
  await expect(alertForm.locator('[name="durationMs"]')).toHaveValue('2000');
  await expect(page.locator('#alert-state')).toContainText('track plus 1 second');
  await expect(alertForm.locator('[name="customSoundFile"]')).toHaveValue(/one-second\.wav$/u);
  await page.locator('[data-select-alert="youtube:super-chat"]').click();
  await expect(alertForm.locator('[name="customSoundFile"]')).toHaveValue('');
  await expect(alertForm.locator('[name="soundMode"]')).toHaveValue('none');
  await expect(alertForm.locator('[name="durationMs"]')).toHaveValue('');
  await expect(alertForm.locator('[name="aggregationWindowMs"]')).toBeHidden();
  await alertForm.locator('[data-guided-section="alert-aggregation"] summary').click();
  await alertForm.locator('[name="aggregationMode"]').selectOption('sum-quantity');
  await expect(alertForm.locator('[name="aggregationWindowMs"]')).toBeVisible();

  await expect(page.locator('[data-view="rewards"]')).toHaveCount(0);
  await expect(page.locator('[data-panel="rewards"]')).toHaveCount(0);

  await page.locator('[data-view="addons"]').click();
  await expect(page.locator('[data-view="addon-marketplace"]')).toHaveCount(0);
  await expect(page.locator('[data-disclosure-key="panel:addons:package-tools"]')).toHaveCount(0);
  // Settings and docs point creators to "Connections > Scene Roles", its own page next to Extensions.
  await expect(page.locator('[data-panel="addons"] #scene-roles')).toHaveCount(0);
  await page.locator('[data-view="scene-roles"]').click();
  const sceneRoles = page.locator('[data-panel="scene-roles"] #scene-roles');
  await expect(sceneRoles).toBeVisible();
  await expect(sceneRoles.locator('[data-scene-role-fields] > [data-scene-name-picker]')).toHaveCount(5);
  // Each role card carries its own nested-scene picker for the scene it nests (for example a 🟠 scene).
  await expect(sceneRoles.locator('[data-scene-role-fields] .nested-scene-picker')).toHaveCount(5);
  await expect(sceneRoles.locator('[name="nested-live"]')).toBeVisible();
  await expect(page.locator('#scene-roles')).toHaveCount(1);
});

test('wizard shows only the selected platform events and exposes platform color modes', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await page.locator('[data-view="chat-overlay"]').click();

  const form = page.locator('#chat-overlay-form');
  await expect(form.locator('[name="eventCategory"]')).toHaveCount(0);
  await expect(form.locator('[name="messageColorMode"]')).toHaveValue('platform');
  await expect(form.locator('[name="platformColorTwitch"]')).toHaveValue('#321b52');
  await expect(form.locator('[name="platformColorYoutube"]')).toHaveValue('#571313');
  await expect(form.locator('[name="platformColorKick"]')).toHaveValue('#153e12');
  await expect(form.locator('[name="platformColorTiktok"]')).toHaveValue('#10272c');

  // Live chat preview reflects settings without staging or connecting to an overlay.
  // "Layout & text" is open by default; other settings sections start collapsed.
  await expect(page.locator('#chat-preview-list .preview-chat-message')).toHaveCount(6);
  await expect(page.locator('#chat-preview-list img.preview-chat-emote')).toHaveCount(1);
  await expect(page.locator('#chat-preview-list img.preview-chat-emote')).toHaveAttribute('alt','SampleSloth');
  await expect(page.locator('#chat-preview-list .preview-chat-event .preview-chat-name')).toHaveText('New follower');
  await expect(page.locator('#chat-preview-list .preview-chat-event .preview-chat-body')).toHaveText('ExampleFollower followed the channel. 🎉');
  await expect(page.locator('#chat-preview-card')).toHaveAttribute('data-layout', 'regular');
  const regularPreview = await page.locator('#chat-preview-list .preview-chat-message').first().evaluate((message) => {
    const identity = message.querySelector('.preview-chat-identity');
    return {
      width: message.getBoundingClientRect().width,
      listWidth: message.parentElement?.getBoundingClientRect().width ?? 0,
      identityDivider: identity ? getComputedStyle(identity).borderBottomWidth : '0px',
    };
  });
  expect(regularPreview.width).toBeGreaterThan(regularPreview.listWidth * .95);
  expect(regularPreview.identityDivider).not.toBe('0px');
  await form.locator('.chat-layout-options label').filter({ hasText: 'Bubble' }).click();
  await expect(page.locator('#chat-preview-card')).toHaveAttribute('data-layout', 'bubble');
  await expect(page.locator('#chat-layout-size-value')).toContainText('1920 × 1080');
  const compactPreview = await page.locator('#chat-preview-list').evaluate((list) => {
    const twitch = list.querySelector<HTMLElement>('.platform-twitch');
    const youtube = list.querySelector<HTMLElement>('.platform-youtube');
    if (!twitch || !youtube) throw new Error('Expected Twitch and YouTube preview bubbles');
    return {
      twitchLeft: twitch.getBoundingClientRect().left,
      youtubeLeft: youtube.getBoundingClientRect().left,
      twitchWidth: twitch.getBoundingClientRect().width,
      listWidth: list.getBoundingClientRect().width,
      radius: getComputedStyle(twitch).borderTopLeftRadius,
    };
  });
  expect(compactPreview.twitchWidth).toBeLessThan(compactPreview.listWidth * .9);
  expect(compactPreview.youtubeLeft).toBeGreaterThan(compactPreview.twitchLeft);
  expect(compactPreview.radius).toBe('15px');
  await form.locator('.chat-layout-options label').filter({ hasText: 'Minimal' }).click();
  await expect(page.locator('#chat-preview-card')).toHaveAttribute('data-layout', 'minimal');
  await expect(page.locator('#chat-preview-list .preview-chat-message').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('#chat-preview-list .preview-chat-avatar').first()).toHaveCSS('display', 'none');
  await expect(page.locator('#chat-preview-list .preview-chat-body').first()).toHaveCSS('display', 'inline');
  await form.locator('.chat-layout-options label').filter({ hasText: 'Classic Chat' }).click();
  await expect(page.locator('#chat-preview-card')).toHaveAttribute('data-layout', 'classic');
  await expect(form.locator('[name="messageColorMode"]')).not.toBeVisible();
  await expect(page.locator('#classic-chat-note')).not.toHaveClass(/hidden/u);
  await form.locator('[name="orientation"]').selectOption('horizontal');
  await form.locator('[name="newMessagePosition"]').selectOption('start');
  await form.locator('[name="animation"]').selectOption('fade');
  await form.locator('[name="textAlign"]').selectOption('center');
  await expect(page.locator('#chat-preview-list')).toHaveAttribute('data-orientation', 'horizontal');
  await expect(page.locator('#chat-preview-list')).toHaveAttribute('data-new-message-position', 'start');
  await expect(page.locator('#chat-preview-list')).toHaveAttribute('data-animation', 'fade');
  await expect(page.locator('#chat-preview-list')).toHaveAttribute('data-text-align', 'center');
  await page.locator('#chat-overlay-form > details.more-options').evaluate((fold) => { (fold as HTMLDetailsElement).open = true; }); // Names, events and ignored names fold under More Options.
  await form.locator('summary').filter({ hasText: '3. Names' }).click();
  await form.locator('[name="showProfilePictures"]').uncheck();
  await expect(page.locator('#chat-preview-list .preview-chat-avatar')).toHaveCount(0);

  await form.locator('summary').filter({ hasText: '4. Events' }).click();
  await form.locator('[name="showEvents"]').uncheck();
  await expect(page.locator('#chat-preview-list .preview-chat-message')).toHaveCount(5);
  await page.locator('#chat-event-platform').selectOption('youtube');
  await expect(page.locator('[data-platform-event]')).toHaveCount(7);
  await expect(page.locator('#chat-event-template-editor')).toContainText('New subscriber (free)');
  await expect(page.locator('#chat-event-template-editor')).toContainText('New paid member');
  await expect(page.locator('#chat-event-template-editor')).toContainText('Jewels Gift');
  await expect(page.locator('#chat-event-template-editor')).not.toContainText('Raid');

  await page.locator('#chat-event-platform').selectOption('tiktok');
  await expect(page.locator('[data-platform-event]')).toHaveCount(4);
  await expect(page.locator('#chat-event-template-editor')).toContainText('Like milestone (every 100)');
  await expect(page.locator('#chat-event-template-editor')).toContainText('%subMonth%');
  await expect(page.locator('#chat-event-template-editor [disabled]')).toHaveCount(0);
});

test('wizard skips the restart when staged settings already match the active configuration', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#export-config')).toHaveAttribute('data-ready', 'true');
  await page.locator('#export-config').click();
  await expect(page.locator('#transfer-state')).toContainText('currently committed settings');
  await page.locator('#import-config').click();
  await expect(page.locator('[data-global-commit]')).toBeVisible();
  await page.locator('[data-global-commit]').click();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'committed');
  await expect(page.locator('#global-change-bar')).toContainText('Configuration already active');
  await expect(page.locator('[data-global-restart]')).toHaveCount(0);
  await expect(page.locator('#connection-configuration')).toHaveText('Active');
});

test('wizard automatically stages safe configuration imports and provides a real JSON download', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();

  await expect(page.locator('#begin')).toHaveCount(0);
  await expect(page.locator('#transaction-state')).toContainText('No unsaved changes');
  await page.locator('#export-config').click();
  await expect(page.locator('#transfer-state')).toContainText('currently committed settings');
  const preview = await page.locator('#transfer').inputValue();
  const exported = JSON.parse(preview) as Record<string, unknown>;
  expect(exported).toMatchObject({ format: 'thsv.streambridge.wizard-configuration', version: 1 });
  expect(exported).toHaveProperty('platforms');
  expect(exported).toHaveProperty('filters');
  expect(exported).toHaveProperty('timedActions');
  expect(exported).toHaveProperty('chatSettings');
  expect(exported).toHaveProperty('alertSettings');
  expect(preview).not.toContain('controlToken');
  expect(preview).not.toContain('passwordEnv');
  expect(preview).not.toContain('streamerbot');
  const exportedPlatforms = exported['platforms'] as Record<string, Record<string, unknown>>;
  const twitchPlatform = exportedPlatforms['twitch'];
  if (twitchPlatform === undefined) throw new Error('Expected the Twitch platform in the configuration export.');
  const changedPreview = JSON.stringify({ ...exported, platforms: { ...exportedPlatforms, twitch: { ...twitchPlatform, enabled: twitchPlatform['enabled'] !== true } } });

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#download-config').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^thsv-streambridge-configuration-.*\.json$/u);
  await expect(page.locator('#transfer-state')).toHaveText('Safe configuration JSON downloaded.');

  await page.locator('#import-file').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(changedPreview),
  });
  await expect(page.locator('#transfer-state')).toContainText('Loaded backup.json');
  await page.locator('#import-config').click();
  await expect(page.locator('#transfer-state')).toHaveText('Import staged. Review and commit to save it.');
  await expect(page.locator('#transaction-state')).toContainText('Pending changes:');
  await expect(page.locator('#commit')).toBeEnabled();
  await expect(page.locator('#cancel')).toBeEnabled();
  await expect(page.locator('#global-change-bar')).toBeVisible();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'pending');
  await expect(page.locator('#global-change-bar')).toContainText('Unsaved Changes');
  await expect(page.locator('#global-change-bar')).toContainText('Save');

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await expect(page.locator('[data-global-commit]')).toBeVisible();

  let releaseDiscard = (): void => {};
  let markDiscardIntercepted = (): void => {};
  const discardIntercepted = new Promise<void>((resolve) => { markDiscardIntercepted = resolve; });
  const holdDiscard = async (route: Route): Promise<void> => {
    const release = new Promise<void>((resolve) => { releaseDiscard = resolve; });
    markDiscardIntercepted();
    await release;
    await route.continue();
  };
  const discardPattern = '**/wizard/api/transactions/*/cancel';
  await page.route(discardPattern, holdDiscard);
  await page.locator('#cancel').click();
  await discardIntercepted;
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'discarding');
  await expect(page.locator('#global-change-bar')).toContainText('Discarding');
  await expect(page.locator('#global-change-bar')).toContainText('Saved settings are not being changed');
  await expect(page.locator('[data-global-commit]')).toBeDisabled();
  await expect(page.locator('#lock')).toBeDisabled();
  releaseDiscard();
  await expect(page.locator('#transaction-state')).toHaveText('Draft cancelled; no configuration was changed.');
  await page.unroute(discardPattern, holdDiscard);
  await expect(page.locator('#commit')).toBeDisabled();
  await expect(page.locator('#global-change-bar')).toBeHidden();

  await page.locator('#import-config').click();
  await expect(page.locator('[data-global-commit]')).toBeVisible();
  let releaseCommit = (): void => {};
  let markCommitIntercepted = (): void => {};
  const commitIntercepted = new Promise<void>((resolve) => { markCommitIntercepted = resolve; });
  const holdCommit = async (route: Route): Promise<void> => {
    const release = new Promise<void>((resolve) => { releaseCommit = resolve; });
    markCommitIntercepted();
    await release;
    await route.continue();
  };
  const commitPattern = '**/wizard/api/transactions/*/commit';
  await page.route(commitPattern, holdCommit);
  await page.locator('[data-global-commit]').click();
  await commitIntercepted;
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'saving');
  await expect(page.locator('#global-change-bar')).toContainText('Saving safely');
  await expect(page.locator('#global-change-bar')).toContainText('Creating a backup');
  await expect(page.locator('[data-global-commit]')).toBeDisabled();
  await expect(page.locator('[data-global-discard]')).toBeDisabled();
  await expect(page.locator('#lock')).toBeDisabled();
  await expect(page.locator('[data-panel="overview"]')).toHaveAttribute('aria-busy', 'true');
  releaseCommit();
  await expect(page.locator('#transaction-state')).toContainText('Saved with a local backup');
  await page.unroute(commitPattern, holdCommit);
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'committed');
  await expect(page.locator('#global-change-bar')).toContainText('Activate the new settings');
  await expect(page.locator('#connection-configuration')).toHaveText('Restart needed');
  await expect(page.locator('#connection-center-badge')).toHaveText('Restart needed');
  await expect(page.locator('[data-global-restart]')).toHaveText('Restart safely');
  await page.route('**/wizard/api/restart', (route) => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ accepted: true, message: 'StreamBridge is restarting. A fresh unlocked Wizard window will open automatically.' }) }));
  await page.locator('[data-global-restart]').click();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'restarting');
  await expect(page.locator('#global-change-bar')).toContainText('Activating your saved settings');
});

test('wizard clears an abandoned empty draft when it is unlocked again', async ({ page, request }) => {
  const authorization = { authorization: `Bearer ${token}` };
  const draftResponse = await request.post('/wizard/api/transactions', { headers: authorization });
  expect(draftResponse.status()).toBe(201);
  const draft = await draftResponse.json() as { id: string; stagedChanges: unknown[] };
  expect(draft.stagedChanges).toHaveLength(0);

  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#transaction-state')).toHaveText('Cleared an abandoned empty draft. No saved setting was changed.');
  await expect(page.locator('#global-change-bar')).toBeHidden();
  await expect(page.locator('#commit')).toBeDisabled();
  await expect(page.locator('#cancel')).toBeDisabled();

  await expect.poll(async()=> (await request.get('/wizard/api/overview', { headers: authorization })).status()).toBe(200);
  const overviewResponse = await request.get('/wizard/api/overview', { headers: authorization });
  const overviewText = await overviewResponse.text();
  expect(overviewResponse.ok(), `Overview failed with ${String(overviewResponse.status())}: ${overviewText}`).toBe(true);
  const overview = JSON.parse(overviewText) as { transactions: Array<{ id: string; status: string }> };
  expect(overview.transactions).toContainEqual(expect.objectContaining({ id: draft.id, status: 'cancelled' }));
  expect(overview.transactions.filter((transaction) => transaction.status === 'draft')).toHaveLength(0);
});

test('wizard restores a protected configuration draft after the page is reopened', async ({ page, request }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#website-companion-card')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Send current settings' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Review website draft' })).toBeHidden();

  const authorization = { authorization: `Bearer ${token}` };
  await expect.poll(async () => (await request.get('/wizard/api/overview', { headers: authorization })).status()).toBe(200);
  const overviewResponse = await request.get('/wizard/api/overview', { headers: authorization });
  expect(overviewResponse.ok()).toBe(true);
  const overview = await overviewResponse.json() as { configuration: {
    platforms: Record<string, { enabled: boolean; inputEnabled: boolean; outputEnabled: boolean }>;
    filters: { enabled: boolean; rules: unknown[] };
    timedActions: { stateFile: string; definitions: unknown[] };
    chatSettings: { brandLabel: string; maxChatMessages: number; showBots: boolean; chat: Record<string, unknown> };
    alertSettings: { maxAlertQueue: number; alertDurationMs: number; overlayGapMs: number; showSimulated: boolean; alerts: Record<string, unknown> };
  } };
  const twitch = overview.configuration.platforms['twitch'];
  if (twitch === undefined) throw new Error('Expected the Twitch platform in the Wizard overview.');
  const draftResponse = await request.post('/wizard/api/transactions', { headers: authorization });
  expect(draftResponse.status()).toBe(201);
  const draft = await draftResponse.json() as { id: string };
  const stagedResponse = await request.post(`/wizard/api/transactions/${draft.id}/stage`, {
    headers: authorization,
    data: { kind: 'platform', platform: 'twitch', enabled: !twitch.enabled, inputEnabled: twitch.inputEnabled, outputEnabled: twitch.outputEnabled },
  });
  expect(stagedResponse.ok()).toBe(true);
  const recoveredRule = { id: 'recovered-draft-test', name: 'Recovered draft test rule', enabled: true, scope: 'display', moduleIds: [], platforms: [], actorTypes: [], target: 'message', match: { kind: 'contains', value: 'recovery-test', caseSensitive: false } };
  const filtersResponse = await request.post(`/wizard/api/transactions/${draft.id}/stage`, {
    headers: authorization,
    data: { kind: 'filters', filters: { ...overview.configuration.filters, rules: [...overview.configuration.filters.rules, recoveredRule] } },
  });
  expect(filtersResponse.ok()).toBe(true);
  const recoveredTimer = { id: 'recovered-draft-timer', name: 'Recovered draft timer', enabled: false, intervalMode: 'fixed', everyMinutes: 30, missedRunPolicy: 'skip', payload: {}, selection: { mode: 'fixed' }, gates: { requireLive: true, platforms: [], scenes: [], activity: { minimumMessages: 0, windowMinutes: 5 } }, target: { provider: 'event-only' } };
  const timerResponse = await request.post(`/wizard/api/transactions/${draft.id}/stage`, {
    headers: authorization,
    data: { kind: 'timed-actions', timedActions: { ...overview.configuration.timedActions, definitions: [...overview.configuration.timedActions.definitions, recoveredTimer] } },
  });
  expect(timerResponse.ok()).toBe(true);
  const chatResponse = await request.post(`/wizard/api/transactions/${draft.id}/stage`, {
    headers: authorization,
    data: { kind: 'chat-overlay', chatSettings: { ...overview.configuration.chatSettings, brandLabel: 'Recovered Draft Brand' } },
  });
  expect(chatResponse.ok()).toBe(true);
  const alertsResponse = await request.post(`/wizard/api/transactions/${draft.id}/stage`, {
    headers: authorization,
    data: { kind: 'alerts', alertSettings: { ...overview.configuration.alertSettings, showSimulated: !overview.configuration.alertSettings.showSimulated } },
  });
  expect(alertsResponse.ok()).toBe(true);

  await page.reload();
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#transaction-state')).toContainText('Recovered pending changes from an earlier Wizard tab');
  await expect(page.locator('#global-change-bar')).toBeVisible();
  await expect(page.locator('#global-change-bar')).toContainText('use only one editing tab at a time');
  await expect(page.locator('#global-change-bar')).toContainText('Twitch platform');
  await expect(page.locator('[data-global-commit]')).toBeEnabled();
  await page.locator('[data-review-panel="platforms"]').click();
  await expect(page.locator('[data-panel="platforms"]')).toBeVisible();
  await expect(page.locator('[data-platform="twitch"] input[data-flag="enabled"]')).toBeChecked({ checked: !twitch.enabled });
  await page.locator('[data-review-panel="blockers"]').click();
  await expect(page.locator('#blocker-tree')).toContainText('Recovered draft test rule');
  await page.locator('[data-review-panel="timed-actions"]').click();
  await expect(page.locator('#timed-action-tree')).toContainText('Recovered draft timer');
  await page.locator('[data-review-panel="chat-overlay"]').click();
  await expect(page.locator('#chat-overlay-form [name="brandLabel"]')).toHaveValue('Recovered Draft Brand');
  await page.locator('[data-review-panel="alerts"]').click();
  await expect(page.locator('#alert-global-form [name="showSimulated"]')).toBeChecked({ checked: !overview.configuration.alertSettings.showSimulated });

  const exitWarningPromise = page.waitForEvent('dialog');
  const guardedReloadPromise = page.reload();
  const exitWarning = await exitWarningPromise;
  expect(exitWarning.type()).toBe('beforeunload');
  await exitWarning.accept();
  await guardedReloadPromise;
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#transaction-state')).toContainText('Recovered pending changes from an earlier Wizard tab');

  await page.locator('#lock').click();
  await expect(page.locator('dialog.thsv-dialog[open]')).toContainText('pending changes will stay protected');
  await page.locator('dialog.thsv-dialog[open] button[type=submit]').click();
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#login-state')).toContainText('pending changes are still protected');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#transaction-state')).toContainText('Recovered pending changes from an earlier Wizard tab');

  await page.locator('[data-global-discard]').click();
  await expect(page.locator('#transaction-state')).toHaveText('Draft cancelled; no configuration was changed.');
  await expect(page.locator('#global-change-bar')).toBeHidden();
  await expect(page.locator('#commit')).toBeDisabled();
});

test('wizard removes a newly created empty draft when its first change is rejected', async ({ page, request }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await page.locator('[data-view="platforms"]').click();

  const enabledToggle = page.locator('[data-platform="twitch"] input[data-flag="enabled"]');
  const originalEnabled = await enabledToggle.isChecked();
  const stagePattern = '**/wizard/api/transactions/*/stage';
  await page.route(stagePattern, (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Rejected first change.' }) }));
  await enabledToggle.click();

  await expect(page.locator('#transaction-state')).toContainText('No pending draft was left behind');
  await expect(enabledToggle).toBeChecked({ checked: originalEnabled });
  await expect(page.locator('#global-change-bar')).toBeHidden();
  await expect(page.locator('#commit')).toBeDisabled();
  await expect(page.locator('#cancel')).toBeDisabled();
  const overviewResponse = await request.get('/wizard/api/overview', { headers: { authorization: `Bearer ${token}` } });
  expect(overviewResponse.ok()).toBe(true);
  const overview = await overviewResponse.json() as { transactions: Array<{ status: string }> };
  expect(overview.transactions.filter((transaction) => transaction.status === 'draft')).toHaveLength(0);
  await page.unroute(stagePattern);
});

test('wizard restores the last server-confirmed draft after a staged change is rejected', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await page.locator('[data-view="platforms"]').click();

  const enabledToggle = page.locator('[data-platform="twitch"] input[data-flag="enabled"]');
  const inputToggle = page.locator('[data-platform="twitch"] input[data-flag="inputEnabled"]');
  const originalEnabled = await enabledToggle.isChecked();
  const originalInput = await inputToggle.isChecked();
  const stagePattern = '**/wizard/api/transactions/*/stage';
  let releaseFirstStage = (): void => {};
  let markFirstStageIntercepted = (): void => {};
  const firstStageIntercepted = new Promise<void>((resolve) => { markFirstStageIntercepted = resolve; });
  const holdFirstStage = async (route: Route): Promise<void> => {
    const release = new Promise<void>((resolve) => { releaseFirstStage = resolve; });
    markFirstStageIntercepted();
    await release;
    await route.continue();
  };
  await page.route(stagePattern, holdFirstStage);
  await enabledToggle.click();
  await firstStageIntercepted;
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'staging');
  await expect(page.locator('#global-change-bar')).toContainText('Validating your settings');
  await expect(page.locator('#lock')).toBeDisabled();
  releaseFirstStage();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'pending');
  await expect(enabledToggle).toBeChecked({ checked: !originalEnabled });
  await page.unroute(stagePattern, holdFirstStage);

  let rejected = false;
  let releaseRejectedStage = (): void => {};
  let markStageIntercepted = (): void => {};
  const stageIntercepted = new Promise<void>((resolve) => { markStageIntercepted = resolve; });
  await page.route(stagePattern, async (route) => {
    if (rejected) { await route.continue(); return; }
    rejected = true;
    const release = new Promise<void>((resolve) => { releaseRejectedStage = resolve; });
    markStageIntercepted();
    await release;
    await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Rejected by the validation test.' }) });
  });
  // The receive switch lives under the card's Advanced fold.
  await page.locator('[data-platform="twitch"] .platform-advanced summary').click();
  await inputToggle.click();
  await stageIntercepted;
  await expect(page.locator('[data-panel="platforms"]')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#lock')).toBeDisabled();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'staging');
  await expect(page.locator('[data-global-commit]')).toBeDisabled();
  await expect(page.locator('[data-global-discard]')).toBeDisabled();
  releaseRejectedStage();
  await expect(page.locator('#transaction-state')).toContainText('That change was not staged');
  await expect(page.locator('[data-panel="platforms"]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#transaction-state')).toContainText('last server-confirmed draft');
  await expect(enabledToggle).toBeChecked({ checked: !originalEnabled });
  await expect(inputToggle).toBeChecked({ checked: originalInput });
  await expect(page.locator('#global-change-bar')).toContainText('Twitch platform');

  await page.locator('[data-global-discard]').click();
  await expect(page.locator('#global-change-bar')).toBeHidden();
  await expect(enabledToggle).toBeChecked({ checked: originalEnabled });
  await expect(inputToggle).toBeChecked({ checked: originalInput });
});

test('wizard keeps one protected draft when a second authenticated tab tries to edit', async ({ page, context, request }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill(token);
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();

  const secondPage = await context.newPage();
  await secondPage.goto('/wizard/');
  await secondPage.locator('#token').fill(token);
  await secondPage.locator('#login-form button').click();
  await expect(secondPage.locator('#workspace')).toBeVisible();
  const firstTabLease = await page.evaluate(() => sessionStorage.getItem('thsv.streambridge.wizard.tab.v1'));
  const secondTabLease = await secondPage.evaluate(() => sessionStorage.getItem('thsv.streambridge.wizard.tab.v1'));
  expect(secondTabLease).not.toBe(firstTabLease);

  await page.locator('[data-view="platforms"]').click();
  const firstEnabledToggle = page.locator('[data-platform="twitch"] input[data-flag="enabled"]');
  const originalEnabled = await firstEnabledToggle.isChecked();
  await firstEnabledToggle.click();
  await expect(page.locator('#global-change-bar')).toContainText('Twitch platform');
  await expect(page.locator('#transaction-state')).toContainText('Pending changes: 1 section(s) staged');

  await secondPage.locator('.nav-group[data-nav-group="connections"]').click();
  await secondPage.locator('[data-view="platforms"]').click();
  const secondEnabledToggle = secondPage.locator('[data-platform="twitch"] input[data-flag="enabled"]');
  const secondInputToggle = secondPage.locator('[data-platform="twitch"] input[data-flag="inputEnabled"]');
  const originalInput = await secondInputToggle.isChecked();
  // The receive switch lives under the card's Advanced fold.
  await secondPage.locator('[data-platform="twitch"] .platform-advanced summary').click();
  await secondInputToggle.click();

  await expect(secondPage.locator('#transaction-state')).toContainText('Another browser tab already holds the configuration mutation lease');
  await expect(secondPage.locator('#transaction-state')).toContainText('last server-confirmed draft');
  await expect(secondEnabledToggle).toBeChecked({ checked: !originalEnabled });
  await expect(secondInputToggle).toBeChecked({ checked: originalInput });
  await expect(secondPage.locator('#global-change-bar')).toContainText('Twitch platform');

  await secondEnabledToggle.click();
  await expect(secondPage.locator('#transaction-state')).toContainText('Another browser tab owns this protected draft');
  await expect(secondEnabledToggle).toBeChecked({ checked: !originalEnabled });

  const overviewResponse = await request.get('/wizard/api/overview', { headers: { authorization: `Bearer ${token}` } });
  expect(overviewResponse.ok()).toBe(true);
  const overview = await overviewResponse.json() as { transactions: Array<{ status: string; stagedChanges: unknown[] }> };
  const activeDrafts = overview.transactions.filter((transaction) => transaction.status === 'draft');
  expect(activeDrafts).toHaveLength(1);
  expect(activeDrafts[0]?.stagedChanges).toHaveLength(1);

  await secondPage.close();
  await page.locator('[data-global-discard]').click();
  await expect(page.locator('#global-change-bar')).toBeHidden();
  await expect(firstEnabledToggle).toBeChecked({ checked: originalEnabled });
});

test('chat remains bottom-aligned, bounded, crisp, and unclipped at 1920x1080', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/chat');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const input = await fixture('twitch-chat.json');
  for (let index = 0; index < 12; index += 1) {
    const user = input['user'] as Record<string, unknown>;
    await simulate(request, {
      ...input,
      user: {
        ...user,
        displayName: `Extremely Long Creator Display Name ${String(index)} That Must Wrap Cleanly`,
        avatarUrl: 'https://example.com/avatar.png', roles: ['moderator'],
        badges: [{ id: 'moderator', label: 'Moderator', iconUrl: 'https://example.com/badge.png' }],
      },
      payload: { message: `Message ${String(index)} — Unicode 🦥 and a long uninterrupted token abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz` },
    }, `chat-${String(index)}`);
  }
  await expect(page.locator('#chat .message')).toHaveCount(12);
  await expect(page.locator('#chat .message').last().locator('.display-name')).toHaveCSS('white-space', 'nowrap');
  await expect(page.locator('#chat .message').last().locator('.role', { hasText: 'MOD' })).toHaveCount(1);
  await expect(page.locator('#chat .message').last().getByText('Moderator', { exact: true })).toHaveCount(0);
  await expect(page.locator('#chat .message').last().locator('.display-name')).toHaveCSS('color', 'rgb(255, 209, 102)');
  const layout = await page.locator('.chat-shell').evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, bottom: bounds.bottom, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
  });
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(1920);
  expect(layout.bottom).toBeLessThanOrEqual(1080);
  expect(layout.bottom).toBeGreaterThan(900);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
  expect(await page.evaluate("getComputedStyle(document.body).backgroundColor")).toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({ path: testInfo.outputPath('chat-1920x1080.png') });
});

test('chat renders emote fragments inline and falls back to their text code when an image fails', async ({ page, request }) => {
  await page.route('https://static-cdn.jtvnw.net/**', async (route) => await route.fulfill({ status: 404 }));
  await page.goto('/overlay/chat');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const input = await fixture('twitch-chat.json');
  await simulate(request, { ...input, payload: { message: 'Hello Kappa', fragments: [
    { type: 'text', text: 'Hello ' },
    { type: 'emote', name: 'Kappa', imageUrl: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0', provider: 'twitch' },
  ] } }, 'emote-fallback');
  const body = page.locator('#chat .message').last().locator('.body');
  await expect(body).toHaveText('Hello Kappa');
  await expect(body.locator('img.chat-emote')).toHaveCount(0);
});

test('emote wall floats chat emotes and skips the platforms it is told to leave out', async ({ page, request }) => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.route('https://static-cdn.jtvnw.net/**', async (route) => await route.fulfill({ status: 200, contentType: 'image/png', body: pixel }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/overlay/emote-wall?life=30&minSpeed=20&maxSpeed=20&moves=zoom');
  const input = await fixture('twitch-chat.json');
  const kappa = { type: 'emote', name: 'Kappa', imageUrl: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0', provider: 'twitch' };
  // Each retry adds its own two emotes (they live 30 s), so check the increase rather than the total.
  await expect(async () => {
    const before = await page.locator('img.wall-emote').count();
    await simulate(request, { ...input, payload: { message: 'Kappa Kappa', fragments: [kappa, { type: 'text', text: ' ' }, kappa] } }, 'emote-wall');
    await expect(page.locator('img.wall-emote')).toHaveCount(before + 2, { timeout: 2_000 });
  }).toPass({ timeout: 10_000 });

  await page.goto('/overlay/emote-wall?platforms=kick');
  await page.waitForTimeout(500);
  await simulate(request, { ...input, payload: { message: 'Kappa', fragments: [kappa] } }, 'emote-wall-filtered');
  await page.waitForTimeout(800);
  await expect(page.locator('img.wall-emote')).toHaveCount(0);

  // With no real emotes known yet, a stream moment is skipped: the coloured sample faces never show on stream.
  await page.goto('/overlay/emote-wall?fx=raid:explosion&fxCount=12');
  await page.evaluate(() => { localStorage.removeItem('thsv.emote-wall.recent'); });
  await page.reload();
  await page.waitForTimeout(500);
  await simulate(request, await fixture('twitch-raid.json'), 'emote-wall-raid-no-emotes');
  await page.waitForTimeout(800);
  expect(await page.locator('img.fx-emote[src^="data:"]').count()).toBe(0);
  // Emotes chat used are remembered across a reload and feed the next effect.
  await page.evaluate(() => { localStorage.setItem('thsv.emote-wall.recent', JSON.stringify(['https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0'])); });
  await page.reload();
  await page.waitForTimeout(500);
  await simulate(request, { ...(await fixture('twitch-raid.json')) }, 'emote-wall-raid-remembered');
  await expect.poll(async () => await page.locator('img.fx-emote[src^="https://static-cdn.jtvnw.net/"]').count(), { timeout: 3_000 }).toBeGreaterThanOrEqual(12);

  // Stream moments set off the chosen event effect with the streamer's own emotes.
  await page.goto('/overlay/emote-wall?fx=raid:explosion&fxCount=12&fxEmotes=https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0');
  await page.waitForTimeout(500);
  const raid = await fixture('twitch-raid.json');
  await simulate(request, raid, 'emote-wall-raid-effect');
  // Only the effect is checked here: other browser tests share this bridge and may post chat emotes at the same time.
  await expect.poll(async () => await page.locator('img.fx-emote').count(), { timeout: 3_000 }).toBeGreaterThanOrEqual(12);
});

test('wide bubble chat scatters bubbles safely and minimal chat wraps complete display names', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const input = await fixture('twitch-chat.json');
  const baseUser = input['user'] as Record<string, unknown>;

  await page.goto('/overlay/chat?layout=bubble');
  await expect(page.locator('#status')).toHaveText('LIVE');
  for (let index = 0; index < 8; index += 1) {
    await simulate(request, { ...input, user: { ...baseUser, displayName: `Scattered Viewer ${String(index)}` }, payload: { message: `Bubble ${String(index)} appears in a safe screen region.` } }, `scatter-${String(index)}`);
  }
  const bubbles = page.locator('#chat .message');
  await expect(bubbles).toHaveCount(8);
  await expect(bubbles.last()).toHaveCSS('opacity', '1');
  const bubbleLayout = await bubbles.evaluateAll((elements) => elements.map((element) => {
    const bounds = element.getBoundingClientRect();
    const overlaps = elements.some((candidate) => {
      if (candidate === element) return false;
      const candidateBounds = candidate.getBoundingClientRect();
      return bounds.left < candidateBounds.right && bounds.right > candidateBounds.left && bounds.top < candidateBounds.bottom && bounds.bottom > candidateBounds.top;
    });
    return { slot: (element as HTMLElement).dataset.bubbleSlot, left: Math.round(bounds.left), top: Math.round(bounds.top), inside: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight, overlaps };
  }));
  expect(new Set(bubbleLayout.map((entry) => entry.slot)).size).toBe(8);
  expect(new Set(bubbleLayout.map((entry) => `${String(entry.left)}:${String(entry.top)}`)).size).toBe(8);
  expect(bubbleLayout.every((entry) => entry.inside), JSON.stringify(bubbleLayout)).toBe(true);
  expect(bubbleLayout.every((entry) => !entry.overlaps), JSON.stringify(bubbleLayout)).toBe(true);
  await expect(bubbles.first().locator('.display-name')).toHaveCSS('text-overflow', 'ellipsis');
  await expect(bubbles.first().locator('.display-name')).toHaveCSS('white-space', 'nowrap');
  await page.screenshot({ path: testInfo.outputPath('chat-bubble-scattered-1920x1080.png') });

  await page.goto('/overlay/chat?layout=minimal');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await simulate(request, { ...input, user: { ...baseUser, displayName: 'An Extraordinarily Long Village Display Name That Must Remain Fully Visible' }, payload: { message: 'Minimal chat keeps the complete name readable at large font sizes.' } }, 'minimal-long-name');
  const name = page.locator('#chat .display-name');
  await expect(name).toHaveText('An Extraordinarily Long Village Display Name That Must Remain Fully Visible');
  await expect(name).toHaveCSS('text-overflow', 'ellipsis');
  await expect(name).toHaveCSS('white-space', 'nowrap');
  expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('chat-minimal-full-name-1920x1080.png') });

  await page.setViewportSize({ width: 480, height: 480 });
  await page.goto('/overlay/chat?layout=minimal');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate("document.documentElement.style.setProperty('--chat-font-size', '24px')");
  await simulate(request, { ...input, user: { ...baseUser, displayName: 'Pencui' }, payload: { message: 'emote only chat' } }, 'minimal-square-chat');
  await simulate(request, {
    ...input,
    eventType: 'reward.redemption',
    user: { ...baseUser, displayName: 'VoodooLilo' },
    payload: { rewardId: 'fan-crown', rewardTitle: 'Pencui holds the Fan Crown', rewardCost: 100, requiresUserInput: false, input: '', redemptionId: 'minimal-square-reward' },
  }, 'minimal-square-reward');
  const minimalRows = page.locator('#chat .message');
  await expect(minimalRows).toHaveCount(2);
  const minimalLayout = await minimalRows.evaluateAll((rows) => rows.map((row) => {
    const identity = row.querySelector('.identity') as HTMLElement;
    const displayName = row.querySelector('.display-name') as HTMLElement;
    const body = row.querySelector('.body') as HTMLElement;
    const identityBounds = identity.getBoundingClientRect();
    const nameBounds = displayName.getBoundingClientRect();
    const bodyBounds = body.getBoundingClientRect();
    const nameStyle = getComputedStyle(displayName);
    return {
      bounded: row.scrollWidth <= row.clientWidth + 1,
      bodyDisplay: getComputedStyle(body).display,
      identityExtraWidth: Math.round(identityBounds.width - nameBounds.width),
      firstLineGap: Math.round(bodyBounds.left - identityBounds.right),
      nameLines: Math.round(nameBounds.height / Number.parseFloat(nameStyle.lineHeight)),
    };
  }));
  expect(minimalLayout.every((row) => row.bounded && row.bodyDisplay === 'inline' && row.identityExtraWidth <= 2 && row.firstLineGap <= 7 && row.nameLines === 1), JSON.stringify(minimalLayout)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('chat-minimal-square-inline.png') });
});

test('compact cropped chat and alert storms stay within their containers after reconnect', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 500, height: 800 });
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate("document.body.dataset.layout = 'condensed'");
  const chat = await fixture('kick-chat.json');
  for (let index = 0; index < 10; index += 1) await simulate(request, { ...chat, payload: { message: `Compact message ${String(index)} with enough text to wrap but never overflow the dock.` } }, `compact-${String(index)}`);
  await expect(page.locator('#chat .message')).toHaveCount(10);
  expect(await page.locator('.overlay').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  const dockLayout = await page.locator('.chat-shell').evaluate((shell) => {
    const shellBounds = shell.getBoundingClientRect();
    const childBounds = [...shell.children].map((child) => child.getBoundingClientRect());
    return {
      fillsViewport: Math.abs(shellBounds.width - innerWidth) <= 1,
      childrenFillShell: childBounds.every((bounds) => Math.abs(bounds.left - shellBounds.left) <= 1 && Math.abs(bounds.right - shellBounds.right) <= 1),
      bounded: shell.scrollWidth <= shell.clientWidth + 1 && shell.scrollHeight <= shell.clientHeight + 1,
    };
  });
  expect(dockLayout).toEqual({ fillsViewport: true, childrenFillShell: true, bounded: true });

  await page.reload();
  await expect(page.locator('#status')).toHaveText('LIVE');
  await simulate(request, chat, 'after-reconnect');
  await expect(page.locator('#chat .message')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('chat-compact-reconnect.png') });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/alerts');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const alert = await fixture('youtube-super-chat.json');
  for (let index = 0; index < 25; index += 1) {
    const user = alert['user'] as Record<string, unknown>;
    await simulate(request, { ...alert, user: { ...user, displayName: `Long Supporter Name ${String(index)} That Must Never Be Clipped`, avatarUrl: 'https://example.com/avatar.png' } }, `alert-${String(index)}`);
  }
  await expect(page.locator('.alert')).toHaveCount(1);
  await expect(page.locator('.alert-thank-you')).toHaveCount(1);
  await expect(page.locator('.alert-viewer-message')).toHaveCount(1);
  const textOrder = await page.locator('.alert-copy').evaluate((copy) => [...copy.children].map((child) => child.className || child.tagName.toLowerCase()));
  expect(textOrder.indexOf('alert-thank-you')).toBeLessThan(textOrder.indexOf('alert-viewer-message'));
  expect(await page.locator('.alert').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 520, height: 320 });
  await page.waitForTimeout(100);
  const fittedTitle = await page.locator('.alert h2').evaluate((title) => {
    const style = getComputedStyle(title);
    const detail = title.parentElement?.querySelector('.alert-thank-you');
    return {
      lines: Math.round(title.getBoundingClientRect().height / Number.parseFloat(style.lineHeight)),
      fontSize: Number.parseFloat(style.fontSize),
      separated: detail ? title.getBoundingClientRect().bottom <= detail.getBoundingClientRect().top : true,
    };
  });
  expect(fittedTitle.lines).toBeLessThanOrEqual(2);
  expect(fittedTitle.fontSize).toBeGreaterThanOrEqual(16);
  expect(fittedTitle.separated).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('alert-storm.png') });
});

test('Classic Chat renders a bounded card-free four-platform conversation', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 520, height: 760 });
  await page.goto('/overlay/chat/dock?layout=classic');
  await expect(page.locator('#status')).toHaveText('LIVE');

  for (const [index, fixtureName] of ['twitch-chat.json', 'youtube-chat.json', 'kick-chat.json', 'tiktok-tikfinity-chat.json'].entries()) {
    const input = await fixture(fixtureName);
    const payload = input['payload'] as Record<string, unknown>;
    await simulate(request, { ...input, payload: { ...payload, message: `Classic chat message ${String(index + 1)} stays readable without a card background.` } }, `classic-${String(index)}`);
  }

  const messages = page.locator('#chat .message');
  await expect(messages).toHaveCount(4);
  for (const message of await messages.all()) {
    await expect(message).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(message).toHaveCSS('border-top-width', '0px');
    await expect(message.locator('.body')).toHaveCSS('display', 'inline');
  }
  expect(await page.locator('.chat-feed').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('chat-classic-four-platforms.png') });
});

test('chat dock keeps stable typography and one-line names at its minimum and maximum widths', async ({ page, request }) => {
  const input = await fixture('twitch-chat.json');
  const user = input['user'] as Record<string, unknown>;
  await page.setViewportSize({ width: 280, height: 640 });
  await page.goto('/overlay/chat/dock?layout=classic');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await simulate(request, { ...input, user: { ...user, displayName: 'An Extremely Long Village Creator Display Name' }, payload: { message: 'This message body is allowed to wrap while the username always stays on one line.' } }, 'dock-minimum-name');
  await expect(page.locator('#chat .message')).toHaveCount(1);
  const minimum = await page.locator('.overlay').evaluate((overlay) => {
    const name = overlay.querySelector('.display-name') as HTMLElement;
    const body = overlay.querySelector('.body') as HTMLElement;
    const nameStyle = getComputedStyle(name);
    return { width: overlay.getBoundingClientRect().width, fontSize: Number.parseFloat(nameStyle.fontSize), nameLines: Math.round(name.getBoundingClientRect().height / Number.parseFloat(nameStyle.lineHeight)), nameWhiteSpace: nameStyle.whiteSpace, bodyWhiteSpace: getComputedStyle(body).whiteSpace };
  });
  expect(minimum.width).toBe(320);
  expect(minimum.fontSize).toBeCloseTo(16 * .94, 1);
  expect(minimum).toMatchObject({ nameLines: 1, nameWhiteSpace: 'nowrap', bodyWhiteSpace: 'normal' });

  await page.setViewportSize({ width: 1_100, height: 700 });
  expect(await page.locator('.overlay').evaluate((overlay) => overlay.getBoundingClientRect().width)).toBe(760);
  await expect(page.locator('.display-name')).toHaveCSS('white-space', 'nowrap');
});

test('chat dock switches to a compact reply bar in small panels such as SprigCast Chat', async ({ page, request }, testInfo) => {
  await page.route('**/overlay/chat/dock/config', async (route) => await route.fulfill({ json: {
    enabled: true, platforms: ['twitch', 'youtube'], characterLimits: { twitch: 500, youtube: 200, kick: 500, tiktok: 150, facebook: 500 },
  } }));
  await page.setViewportSize({ width: 330, height: 450 });
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await expect(page.locator('body')).toHaveAttribute('data-compact', 'true');
  await expect(page.locator('#dock-composer')).toBeVisible();
  await expect(page.locator('#dock-target option[value="all"]')).toHaveText('All chats');
  const compact = await page.evaluate(() => {
    const box = (selector: string) => (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
    const target = box('#dock-target'); const message = box('#dock-message'); const send = box('#dock-send');
    return {
      header: box('.chat-header').height, composer: box('#dock-composer').height, feed: box('.chat-feed').height,
      oneRow: Math.abs(target.bottom - message.bottom) <= 2 && Math.abs(send.bottom - message.bottom) <= 2 && target.right <= message.left && message.right <= send.left,
      helpHidden: box('#dock-send-status').width <= 1, labelHidden: box('.dock-target-label').width <= 1,
      helpText: document.getElementById('dock-send-status')?.textContent ?? '',
      noSideScroll: document.documentElement.scrollWidth <= innerWidth + 1,
    };
  });
  expect(compact.header, JSON.stringify(compact)).toBeLessThanOrEqual(40);
  expect(compact.composer, JSON.stringify(compact)).toBeLessThanOrEqual(56);
  expect(compact.feed, JSON.stringify(compact)).toBeGreaterThanOrEqual(330);
  expect(compact).toMatchObject({ oneRow: true, helpHidden: true, labelHidden: true, noSideScroll: true });
  expect(compact.helpText).toContain('Streamer.bot prefers your creator account');
  await simulate(request, { ...(await fixture('twitch-chat.json')), payload: { message: 'hi sloths' } }, 'compact-line');
  const line = page.locator('#chat .message').filter({ hasText: 'hi sloths' });
  await expect(line).toHaveCount(1);
  for (const hidden of ['.avatar-frame', '.platform', '.role']) {
    for (const element of await line.locator(hidden).all()) await expect(element).toBeHidden();
  }
  const row = await line.evaluate((message) => {
    const name = message.querySelector('.display-name') as HTMLElement;
    return { height: message.getBoundingClientRect().height, nameColor: getComputedStyle(name).color, background: getComputedStyle(message).backgroundColor };
  });
  expect(row.height, JSON.stringify(row)).toBeLessThanOrEqual(28);
  expect(row).toMatchObject({ nameColor: 'rgb(255, 209, 102)', background: 'rgba(0, 0, 0, 0)' });
  await page.locator('#dock-message').fill('A longer reply that wraps onto a second line in the compact bar so it grows a little.');
  expect(await page.locator('#dock-message').evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(40);
  await page.screenshot({ path: testInfo.outputPath('chat-dock-compact-sprigcast.png') });

  await page.goto('/overlay/chat/dock?compact=0');
  await expect(page.locator('body')).toHaveAttribute('data-compact', 'false');
  await expect(page.locator('.dock-target-label')).toBeVisible();

  await page.setViewportSize({ width: 680, height: 800 });
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('body')).toHaveAttribute('data-compact', 'false');
  await expect(page.locator('#dock-target option[value="all"]')).toHaveText('All live chats');
  await expect(page.locator('#dock-send-status')).toBeVisible();
  await page.goto('/overlay/chat/dock?compact=1');
  await expect(page.locator('body')).toHaveAttribute('data-compact', 'true');
});

test('runtime chat layouts are distinct cards, speech bubbles, nameplates, and chat rows', async ({ page, request }) => {
  await page.setViewportSize({ width: 680, height: 800 });
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await simulate(request, await fixture('twitch-chat.json'), 'layout-twitch');
  await simulate(request, await fixture('youtube-chat.json'), 'layout-youtube');
  const first = page.locator('#chat .message.platform-twitch');
  const youtube = page.locator('#chat .message.platform-youtube');

  await page.evaluate("document.body.dataset.layout = 'regular'");
  await expect(first.locator('.identity')).toHaveCSS('border-bottom-width', '1px');
  expect(await first.evaluate((message) => message.getBoundingClientRect().width / (message.parentElement?.getBoundingClientRect().width ?? 1))).toBeGreaterThan(.95);

  await page.evaluate("document.body.dataset.layout = 'bubble'");
  // Check where the bubbles sit, not the computed keyword: newer Chromium reports flex-start as flow-start.
  const edges = (message: Element) => { const box = message.getBoundingClientRect(); const parent = (message.parentElement ?? message).getBoundingClientRect(); return { left: box.left - parent.left, right: parent.right - box.right }; };
  await expect.poll(async () => (await first.evaluate(edges)).left).toBeLessThan(24);
  await expect.poll(async () => (await youtube.evaluate(edges)).right).toBeLessThan(24);
  expect((await youtube.evaluate(edges)).left).toBeGreaterThan((await first.evaluate(edges)).left);
  expect(await first.evaluate((message) => message.getBoundingClientRect().width / (message.parentElement?.getBoundingClientRect().width ?? 1))).toBeLessThan(.9);

  await page.evaluate("document.body.dataset.layout = 'minimal'");
  await expect(first).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(first.locator('.avatar-frame')).toHaveCSS('display', 'none');
  await expect(first.locator('.platform')).toHaveCSS('display', 'none');
  await expect(first.locator('.body')).toHaveCSS('display', 'inline');

  await page.evaluate("document.body.dataset.layout = 'classic'");
  await expect(first).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(first.locator('.avatar-frame')).not.toHaveCSS('display', 'none');
  await expect(first.locator('.body')).toHaveCSS('display', 'inline');
});

test('all chat platforms use accessible contrasting names, one moderator badge, and full-width bounded cards', async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 680, height: 800 });
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const cases = [
    ['twitch', 'twitch-chat.json', 'rgb(255, 209, 102)'],
    ['youtube', 'youtube-chat.json', 'rgb(114, 229, 255)'],
    ['kick', 'kick-chat.json', 'rgb(216, 180, 255)'],
    ['tiktok', 'tiktok-tikfinity-chat.json', 'rgb(255, 143, 171)'],
  ] as const;
  for (const [platform, fixtureName] of cases) {
    const input = await fixture(fixtureName);
    const user = input['user'] as Record<string, unknown>;
    const message = `${platform} readability check with enough text to verify the wider native chat card.`;
    await simulate(request, {
      ...input,
      user: { ...user, roles: ['moderator'], nameColor: '#168a63', badges: [{ id: 'moderator', label: 'Moderator' }] },
      payload: { message },
    }, `readability-${platform}`);
    await expect(page.locator('#chat .body').filter({ hasText: message })).toHaveCount(1);
  }
  for (const [platform, , color] of cases) {
    const card = page.locator(`#chat .message.platform-${platform}`);
    await expect(card.locator('.display-name')).toHaveCSS('color', color);
    await expect(card.locator('.role', { hasText: 'MOD' })).toHaveCount(1);
    await expect(card.getByText('Moderator', { exact: true })).toHaveCount(0);
  }
  await expect(page.locator('#chat .message')).toHaveCount(4);
  await page.waitForTimeout(300);
  const layout = await page.locator('#chat .message').evaluateAll((cards) => cards.map((card) => {
    const bounds = card.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, bottom: bounds.bottom, width: bounds.width };
  }));
  expect(layout.every((card) => card.left >= 7 && card.right <= 673 && card.bottom <= 792), JSON.stringify(layout)).toBe(true);
  expect(new Set(layout.map((card) => Math.round(card.width))).size).toBe(1);
  expect(layout[0]?.width, JSON.stringify(layout)).toBeGreaterThanOrEqual(660);

  for (const [platform, fixtureName] of cases) {
    const input = await fixture(fixtureName);
    const message = `${platform} second row checks upward overflow without cutting the newest card.`;
    await simulate(request, { ...input, payload: { message } }, `overflow-${platform}`);
    await expect(page.locator('#chat .body').filter({ hasText: message })).toHaveCount(1);
  }
  await page.waitForTimeout(300);
  const overflowLayout = await page.locator('#chat .message').evaluateAll((cards) => cards.map((card) => {
    const bounds = card.getBoundingClientRect();
    return { top: bounds.top, bottom: bounds.bottom, text: card.textContent || '' };
  }));
  expect(overflowLayout).toHaveLength(8);
  await expect(page.locator('#chat')).toHaveClass(/chat-overflowing/u);
  expect(overflowLayout[0]?.top).toBeLessThan(8);
  expect(overflowLayout.at(-1)?.bottom).toBeLessThanOrEqual(792);
  expect(overflowLayout.at(-1)?.text).toContain('tiktok second row');
  await page.screenshot({ path: testInfo.outputPath('chat-all-platform-readability.png') });
});

test('chat shows at most three channel badges, most important first, and drops global event badges', async ({ page, request }) => {
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const input = await fixture('twitch-chat.json');
  const user = input['user'] as Record<string, unknown>;
  const message = 'badge limit check';
  await simulate(request, {
    ...input,
    user: { ...user, roles: ['vip', 'subscriber'], badges: [
      { id: 'twitch-recap-2025', label: 'twitch-recap-2025' }, { id: 'ace-combat-8-nugget', label: 'ace-combat-8-nugget' },
      { id: 'hype-train', label: 'hype-train' }, { id: 'bits', label: 'bits' }, { id: 'subscriber', label: 'subscriber' }, { id: 'vip', label: 'vip' },
    ] },
    payload: { message },
  }, 'badge-limit');
  const card = page.locator('#chat .message').filter({ has: page.locator('.body', { hasText: message }) });
  await expect(card).toHaveCount(1);
  await expect(card.locator('.role.badge')).toHaveText(['vip', 'subscriber', 'bits']);
});

test('chat plays a Twitch GIF from GIPHY instead of showing its bracketed caption', async ({ page, request }) => {
  const gifUrl = 'https://media1.giphy.com/media/lFk9vYnLxSwb7w5gnM/giphy.gif';
  // A one-pixel GIF stands in for GIPHY so the test never leaves this PC.
  await page.route('https://media1.giphy.com/**', async (route) => await route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64') }));
  await page.goto('/overlay/chat/dock');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const input = await fixture('twitch-chat.json');
  const caption = '[Working Together GIF by Variety]';
  await simulate(request, { ...input, payload: { message: caption, fragments: [{ type: 'gif', url: gifUrl, text: caption }] } }, 'chat-gif');
  const gif = page.locator('#chat img.chat-gif');
  await expect(gif).toHaveCount(1);
  await expect(gif).toHaveAttribute('src', gifUrl);
  await expect(gif).toHaveAttribute('alt', caption);
  await expect(page.locator('#chat .body').filter({ hasText: caption })).toHaveCount(0);
});

test('Viewer Spotlight stays crisp and bounded with long names, maximum fields, missing avatars, crops, and transparency', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.viewer-spotlight', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.viewer-spotlight');
  await expect(page.locator('#status')).toHaveText('LIVE');

  const longTitle = `${'Very Long Unicode Viewer Name 🢥 '.repeat(4)}• Twitch`;
  const maximumFields = '999,999 points • Level 999 • 9,999 observed sessions • 99,999 observed messages • 99,999 observed commands';
  await publishViewerSpotlightCard(page, {
    title: longTitle,
    text: maximumFields,
    durationMs: 60_000,
    style: { backgroundMode: 'solid', backgroundColor: '#241438', backgroundOpacity: 1, accentColor: '#8fffe0', textColor: '#ffffff', fontFamily: 'broadcast' },
  });
  await expect(page.locator('#card')).toBeVisible();
  await expect(page.locator('#card-image')).toBeHidden();
  const fullLayout = await page.locator('#card').evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const title = element.querySelector('#card-title');
    const text = element.querySelector('#card-text');
    return {
      inside: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight,
      bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
      titleSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      textSize: text ? Number.parseFloat(getComputedStyle(text).fontSize) : 0,
    };
  });
  expect(fullLayout).toMatchObject({ inside: true, bounded: true });
  expect(fullLayout.titleSize).toBeGreaterThanOrEqual(22);
  expect(fullLayout.textSize).toBeGreaterThanOrEqual(16);
  await page.screenshot({ path: testInfo.outputPath('viewer-spotlight-1920x1080.png') });

  await page.setViewportSize({ width: 520, height: 280 });
  const croppedLayout = await page.locator('#card').evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return {
      inside: bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight,
      bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
    };
  });
  expect(croppedLayout).toEqual({ inside: true, bounded: true });
  await page.screenshot({ path: testInfo.outputPath('viewer-spotlight-cropped.png') });

  await publishViewerSpotlightCard(page, {
    title: 'Transparent Viewer Card', text: maximumFields, durationMs: 60_000,
    style: { backgroundMode: 'none', backgroundColor: '#241438', backgroundOpacity: 0, accentColor: '#ffffff', textColor: '#ffffff', fontFamily: 'serif' },
  });
  const transparentStyle = await page.locator('#card').evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, shadow: style.boxShadow, border: style.borderColor };
  });
  expect(transparentStyle).toEqual({ background: 'rgba(0, 0, 0, 0)', shadow: 'none', border: 'rgba(0, 0, 0, 0)' });
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');

  await publishViewerSpotlightCard(page, { title: 'Fade card', text: 'Animated without changing layout', durationMs: 8_000, presentationMode: 'fade-carousel' });
  await expect(page.locator('#card')).toHaveAttribute('data-presentation', 'fade-carousel');
  await publishViewerSpotlightCard(page, { title: 'Credits card', text: 'Moves vertically inside the fixed browser canvas', durationMs: 10_000, presentationMode: 'credits-scroll' });
  await expect(page.locator('#card')).toHaveAttribute('data-presentation', 'credits-scroll');

  await page.reload();
  await expect(page.locator('#status')).toHaveText('LIVE');
  await expect(page.locator('#card')).toBeHidden();
  await publishViewerSpotlightCard(page, { title: 'Reconnected cleanly', text: 'One fresh card after reconnect', durationMs: 60_000 });
  await expect(page.locator('#card-title')).toHaveText('Reconnected cleanly');
  await expect(page.locator('#card-text')).toHaveText('One fresh card after reconnect');
});

test('Stream Labels selects one persistent label or a bounded combined panel', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.stream-labels**', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 900, height: 260 });
  await page.goto('/overlay/addons/thsv.stream-labels?label=follower');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const payload = {
    labels: {
      follower: { key: 'follower', title: 'Latest Follower', value: 'A Very Long Example Follower Name That Still Wraps Safely', platform: 'twitch' },
      member: { key: 'member', title: 'Latest Member', value: 'Example Member · 12 months', platform: 'youtube' },
      support: { key: 'support', title: 'Latest Support', value: 'Example Supporter · 100.00 USD', platform: 'youtube' },
    },
    style: { showLabelTitle: true, showPlatform: true, backgroundMode: 'glass', backgroundColor: '#101820', backgroundOpacity: 0.88, accentColor: '#7ff5cc', textColor: '#ffffff', fontFamily: 'broadcast', fontSize: 42, textAlign: 'left' },
  };
  await page.evaluate((value) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.stream-labels',
    topic: 'thsv.stream-labels.labels.update', payload: value,
  }), payload);
  await expect(page.locator('.stream-label')).toHaveCount(1);
  await expect(page.locator('.stream-label:visible')).toHaveCount(1);
  await expect(page.locator('.stream-label-value:visible')).toHaveText('A Very Long Example Follower Name That Still Wraps Safely');
  const bounds = await page.locator('.stream-label:visible').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 };
  });
  expect(bounds).toEqual({ inside: true, bounded: true });
  await page.screenshot({ path: testInfo.outputPath('stream-label-follower.png') });

  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto('/overlay/addons/thsv.stream-labels?label=all');
  await page.evaluate((value) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.stream-labels',
    topic: 'thsv.stream-labels.labels.update', payload: value,
  }), payload);
  await expect(page.locator('.stream-label:visible')).toHaveCount(3);
  const combined = await page.locator('#label-shell').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 };
  });
  expect(combined).toEqual({ inside: true, bounded: true });
});

test('Roll Call leaderboard card remains readable in a cropped OBS source', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-roll-call', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 680, height: 260 });
  await page.goto('/overlay/addons/thsv.village-roll-call');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1',
    kind: 'addon.publish',
    moduleId: 'thsv.village-roll-call',
    topic: 'thsv.village-roll-call.card.show',
    payload: {
      cardKind: 'village-roll-call', mode: 'preview', headline: 'Roll Call', monthLabel: 'July 2026',
      subtitle: 'Monthly check-in leaderboard',
      leaders: [
        { rank: 1, displayName: 'A Very Long Villager Display Name', count: 31 },
        { rank: 2, displayName: 'Example Viewer', count: 30 },
        { rank: 3, displayName: 'CozySloth', count: 29 },
        { rank: 4, displayName: 'Night Owl', count: 28 },
        { rank: 5, displayName: 'Early Bird', count: 27 },
      ],
      durationMs: 60_000,
    },
  }));
  await expect(page.locator('#roll-call-shell')).toBeVisible();
  await expect(page.locator('.roll-call-place')).toHaveCount(3);
  await expect(page.locator('.roll-call-runner')).toHaveCount(2);
  const bounds = await page.locator('#roll-call-shell').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
      bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1,
    };
  });
  expect(bounds).toEqual({ inside: true, bounded: true });
});

test('Hydration Station uses the exact bounded fill template', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-hydration-station', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 520, height: 620 });
  await page.goto('/overlay/addons/thsv.village-hydration-station');
  await publishAddOnEvent(page, 'thsv.village-hydration-station', 'thsv.village-hydration-station.hydration.update', {
    cardKind: 'hydration-station', displayMode: 'volume', sipAnimation: false, visible: true, title: 'Water Goal', totalOunces: 32, goalOunces: 64, percentage: 50,
    nextReminderAt: Date.now() + 45 * 60_000, showNumbers: true, showNextReminder: true, live: true, templatePreview: true,
    notice: { kind: 'preview', text: 'Hydration check. Time for a sip of water.' },
    style: { containerStyle: 'bottle', backgroundMode: 'glass', backgroundColor: '#0b1720', backgroundOpacity: .9, waterColor: '#55d6ff', waterHighlightColor: '#b8f3ff', accentColor: '#7ff5cc', textColor: '#ffffff', mutedColor: '#c9e7ef' },
  });
  const shell = page.locator('#hydration-shell');
  await expect(shell).toBeVisible();
  await expect(page.locator('#hydration-title')).toHaveText('Water Goal');
  await expect(page.locator('#hydration-total')).toHaveText('32');
  await expect(page.locator('#hydration-percent')).toHaveText('50%');
  await expect(page.locator('#hydration-progress')).toHaveAttribute('style', /width:\s*50%/u);
  await expect(page.locator('#hydration-notice-text')).toContainText('Hydration check');
  const titleBounds = await page.locator('#hydration-title').evaluate((element) => ({
    clipped: element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1,
    lineHeight: getComputedStyle(element).lineHeight,
  }));
  expect(titleBounds.clipped).toBe(false);
  expect(Number.parseFloat(titleBounds.lineHeight)).toBeGreaterThan(25);
  const bounds = await shell.evaluate((element) => { const box = element.getBoundingClientRect(); return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  expect(bounds).toEqual({ inside: true, bounded: true });
  const fill = await page.locator('#hydration-liquid').evaluate((element) => { const liquid = element.getBoundingClientRect(); const vessel = element.parentElement?.getBoundingClientRect(); return vessel ? liquid.height / vessel.height : 0; });
  expect(fill).toBeGreaterThan(.45); expect(fill).toBeLessThan(.55);
  await page.screenshot({ path: testInfo.outputPath('hydration-station-clean.png') });
  await page.setViewportSize({ width: 300, height: 360 });
  const compactBounds = await shell.evaluate((element) => { const box = element.getBoundingClientRect(); return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  expect(compactBounds).toEqual({ inside: true, bounded: true });
});

test('Hydration Station plays the sip-break animation at a reminder', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-hydration-station', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto('/overlay/addons/thsv.village-hydration-station');
  await publishAddOnEvent(page, 'thsv.village-hydration-station', 'thsv.village-hydration-station.hydration.update', {
    cardKind: 'hydration-station', displayMode: 'reminder', sipAnimation: true, visible: true, live: true, durationMs: 14_000, showNextReminder: true, nextReminderAt: Date.now() + 45 * 60_000,
    notice: { kind: 'automatic', text: 'Hydration check! Take a little sip and stay cozy.' },
    style: { containerStyle: 'bottle', backgroundMode: 'glass', backgroundColor: '#0b1720', backgroundOpacity: .9, waterColor: '#55d6ff', waterHighlightColor: '#b8f3ff', accentColor: '#7ff5cc', textColor: '#ffffff', mutedColor: '#c9e7ef' },
  });
  const shell = page.locator('#hydration-shell');
  await expect(shell).toHaveAttribute('data-sip', 'on');
  await expect(shell).toHaveClass(/sip-play/u);
  await expect(page.locator('#hydration-sip-title')).toHaveText('Sip break!');
  await expect(page.locator('#hydration-sip-line')).toHaveText('Time to take a sip. You thirsty?');
  await expect(page.locator('.sip-scene')).toBeVisible();
  await page.waitForTimeout(2_000);
  const rising = await page.locator('.sip-water').evaluate((element) => element.getBoundingClientRect().height / (element.parentElement?.getBoundingClientRect().height ?? 1));
  expect(rising).toBeGreaterThan(.5);
  await page.screenshot({ path: testInfo.outputPath('hydration-sip-rising.png') });
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: testInfo.outputPath('hydration-sip-sipping.png') });
  await page.waitForTimeout(2_500);
  const settled = await page.locator('.sip-water').evaluate((element) => element.getBoundingClientRect().height / (element.parentElement?.getBoundingClientRect().height ?? 1));
  expect(settled).toBeLessThan(rising);
  const bounds = await shell.evaluate((element) => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; });
  expect(bounds).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('hydration-sip-done.png') });
});

test('Local Clock shows the text, digital and analog styles in the chosen time zone and keeps ticking', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.local-clock', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.clock.install({ time: new Date('2025-10-19T15:44:01Z') });
  await page.goto('/overlay/addons/thsv.local-clock');
  const clock = (clockStyle: string, extra: Record<string, unknown> = {}) => publishAddOnEvent(page, 'thsv.local-clock', 'thsv.local-clock.clock.update', {
    cardKind: 'local-clock', visible: true, clockStyle, timeZone: 'America/Chicago', hourFormat: '12', showSeconds: true, showDate: true, label: '', uppercase: true, clockSize: 'medium',
    style: { textColor: '#ffffff', accentColor: '#f5c56b', backgroundMode: 'none', backgroundColor: '#140d1f' }, ...extra,
  });
  const shell = page.locator('#clock-shell');
  await clock('text');
  await expect(page.locator('#clock-text')).toHaveText('SUN 19 OCT 2025 10:44:01 AM');
  await page.clock.runFor(2_000);
  await expect(page.locator('#clock-text')).toHaveText('SUN 19 OCT 2025 10:44:03 AM');
  await page.screenshot({ path: testInfo.outputPath('local-clock-text.png') });
  await clock('digital', { label: 'My local time', backgroundMode: 'glass', style: { textColor: '#ffffff', accentColor: '#f5c56b', backgroundMode: 'glass', backgroundColor: '#140d1f' } });
  await expect(page.locator('#clock-digital-main')).toHaveText('10:44');
  await expect(page.locator('#clock-digital-period')).toHaveText('AM');
  await expect(page.locator('#clock-digital-date')).toHaveText('Sun, 19 Oct');
  await expect(page.locator('#clock-label')).toHaveText('My local time');
  await page.screenshot({ path: testInfo.outputPath('local-clock-digital.png') });
  await clock('analog', { hourFormat: '24' });
  await expect(page.locator('.clock-face')).toBeVisible();
  const minuteTurn = await page.locator('#clock-minute-hand').evaluate((element) => element.style.transform);
  expect(minuteTurn).toMatch(/^rotate\(26[45]/u);
  await page.screenshot({ path: testInfo.outputPath('local-clock-analog.png') });
  const bounds = await shell.evaluate((element) => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; });
  expect(bounds).toBe(true);
  await publishAddOnEvent(page, 'thsv.local-clock', 'thsv.local-clock.clock.hide', {});
  await expect(shell).toBeHidden();
});

test('Reward Timers counts down by itself, empties the bar and drops a finished timer', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.reward-timers', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  // The clock is installed a minute early and then paused at noon, so only runFor moves time: a slow runner
  // cannot let real seconds tick past the values asserted below.
  await page.clock.install({ time: new Date('2026-11-04T11:59:00Z') });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.reward-timers');
  await page.clock.pauseAt(new Date('2026-11-04T12:00:00Z'));
  const now = new Date('2026-11-04T12:00:00Z').getTime();
  await publishAddOnEvent(page, 'thsv.reward-timers', 'thsv.reward-timers.timers.update', {
    cardKind: 'reward-timers', visible: true, position: 'top-right', maxOnScreen: 2, showAvatar: true, accentColor: '#7ee0ff',
    timers: [
      { id: 'hat on', label: 'Hat on', viewer: 'Otter', platform: 'kick', avatarUrl: 'http://insecure.example/a.png', startedAt: now - 10_000, endsAt: now + 20_000 },
      { id: 'streamer muted', label: 'Streamer muted', viewer: 'Sloth Explorer', platform: 'twitch', avatarUrl: '', startedAt: now - 60_000, endsAt: now + 240_000 },
      { id: 'no swearing', label: 'No swearing', viewer: 'Leaf', platform: 'youtube', avatarUrl: '', startedAt: now, endsAt: now + 600_000 },
    ],
  });
  const panel = page.locator('#reward-timers');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.reward-timer')).toHaveCount(2);
  await expect(panel.locator('.reward-timer-label')).toHaveText(['Hat on', 'Streamer muted']);
  await expect(panel.locator('.reward-timer-time')).toHaveText(['0:20', '4:00']);
  await expect(panel.locator('.reward-timer img')).toHaveCount(0);
  await expect(panel.locator('.panel-badge-kick')).toHaveText('K');
  const width = async (index: number) => Number.parseFloat(await panel.locator('.reward-timer-fill').nth(index).evaluate((element) => element.style.width));
  expect(await width(1)).toBeCloseTo(80, 0);
  await page.screenshot({ path: testInfo.outputPath('reward-timers.png') });
  await page.clock.runFor(15_000);
  await expect(panel.locator('.reward-timer-time').first()).toHaveText('0:05');
  await expect(panel.locator('.reward-timer').first()).toHaveAttribute('data-ending', 'true');
  await page.clock.runFor(6_000);
  await expect(panel.locator('.reward-timer-label')).toHaveText(['Streamer muted', 'No swearing']);
  const bounds = await panel.evaluate((element) => { const box = element.getBoundingClientRect(); return box.right <= innerWidth && box.top >= 0; });
  expect(bounds).toBe(true);
  await publishAddOnEvent(page, 'thsv.reward-timers', 'thsv.reward-timers.timers.hide', {});
  await expect(panel).toBeHidden();
});

test('Chat First shows one spot per platform as a row, a podium and a timed card', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.chat-first', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.clock.install({ time: new Date('2026-11-04T12:00:00Z') });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.chat-first');
  const now = new Date('2026-11-04T12:00:00Z').getTime();
  const entries = [
    { platform: 'twitch', platformLabel: 'Twitch', name: 'Sloth Explorer', avatarUrl: '', count: 3, at: now - 30_000 },
    { platform: 'youtube', platformLabel: 'YouTube', name: 'Canopy Friend', avatarUrl: '', count: 1, at: now - 90_000 },
    { platform: 'kick', platformLabel: 'Kick', name: 'Leaf Runner', avatarUrl: '', count: 7, at: now - 10_000 },
  ];
  const card = (extra: Record<string, unknown>) => publishAddOnEvent(page, 'thsv.chat-first', 'thsv.chat-first.firsts.update', {
    cardKind: 'chat-first', visible: true, title: 'First in chat', layout: 'row', position: 'top-left', showCount: true, displayMode: 'stream', shownAt: now, hideAfterMs: 0, latest: 'kick', entries, ...extra,
  });
  const shell = page.locator('#chat-first');
  await card({});
  await expect(shell).toBeVisible();
  await expect(page.locator('#chat-first-title')).toHaveText('First in chat');
  await expect(shell.locator('.chat-first-name')).toHaveText(['Sloth Explorer', 'Canopy Friend', 'Leaf Runner']);
  await expect(shell.locator('.chat-first-meta')).toHaveText(['Twitch · 3x first', 'YouTube · 1x first', 'Kick · 7x first']);
  await expect(shell.locator('[data-latest="true"] .chat-first-name')).toHaveText('Leaf Runner');
  await page.screenshot({ path: testInfo.outputPath('chat-first-row.png') });
  await card({ layout: 'podium', position: 'bottom-center' });
  // Place 1 goes to whoever chatted first overall (YouTube here), in the middle and highest.
  await expect(shell.locator('[data-place="1"] .chat-first-name')).toHaveText('Canopy Friend');
  const tops: Record<string, number> = await shell.locator('.chat-first-entry').evaluateAll((items) => Object.fromEntries(items.map((item) => [(item as HTMLElement).dataset.place ?? '', item.getBoundingClientRect().top])));
  expect(tops['1'] ?? 0).toBeLessThan(tops['2'] ?? 0);
  expect(tops['2'] ?? 0).toBeLessThan(tops['3'] ?? 0);
  const bounds = await shell.evaluate((element) => { const box = element.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight; });
  expect(bounds).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('chat-first-podium.png') });
  await card({ layout: 'column', showCount: false, displayMode: 'timed', hideAfterMs: 5_000 });
  await expect(shell.locator('.chat-first-meta').first()).toHaveText('Twitch');
  await page.clock.runFor(6_000);
  await expect(shell).toBeHidden();
  // A reloaded source given an old timed card keeps it hidden.
  await card({ displayMode: 'timed', hideAfterMs: 5_000, shownAt: now - 60_000 });
  await expect(shell).toBeHidden();
  await card({});
  await publishAddOnEvent(page, 'thsv.chat-first', 'thsv.chat-first.firsts.hide', {});
  await expect(shell).toBeHidden();
});

test('Hydration Station fades out and hides after a reminder', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-hydration-station', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.goto('/overlay/addons/thsv.village-hydration-station');
  await publishAddOnEvent(page, 'thsv.village-hydration-station', 'thsv.village-hydration-station.hydration.update', {
    cardKind: 'hydration-station', displayMode: 'reminder', sipAnimation: true, visible: true, live: true, durationMs: 1_000,
    notice: { kind: 'automatic', text: 'Hydration check! Take a little sip and stay cozy.' },
  });
  const shell = page.locator('#hydration-shell');
  await expect(shell).toBeVisible();
  await expect(shell).toHaveClass(/hydration-leaving/u, { timeout: 3_000 });
  await expect(shell).toBeHidden({ timeout: 3_000 });
  await expect(shell).not.toHaveClass(/hydration-leaving/u);
});

test('Fan Crown keeps a long holder name and season details inside a cropped OBS source', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.fan-crown', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 760, height: 500 }); await page.goto('/overlay/addons/thsv.fan-crown');
  await publishAddOnEvent(page, 'thsv.fan-crown', 'thsv.fan-crown.card.show', {
    cardKind: 'fan-crown', state: 'held', eventTitle: 'CROWN CAPTURED', seasonMonth: '2026-08', currentCost: 1_250, durationMs: 60_000,
    holder: { displayName: 'Example Viewer With A Really Long Display Name', platform: 'twitch', avatarUrl: '', claimedAt: new Date(Date.now() - 18 * 60_000).toISOString(), captures: 4, totalSpent: 2_750 },
    leaders: [{ rank: 1, displayName: 'Example Viewer', totalSpent: 2_750 }, { rank: 2, displayName: 'CozySloth', totalSpent: 2_100 }, { rank: 3, displayName: 'Night Owl', totalSpent: 1_600 }],
    style: { backgroundMode: 'glass', backgroundColor: '#201335', backgroundOpacity: .82, accentColor: '#f4cc63', textColor: '#ffffff', fontFamily: 'broadcast' },
  });
  await expect(page.locator('#fan-crown-shell')).toBeVisible(); await expect(page.locator('#fan-crown-name')).toHaveText('Example Viewer With A Really Long Display Name'); await expect(page.locator('#fan-crown-name')).toHaveAttribute('data-length', 'very-long');
  const bounds = await page.locator('#fan-crown-shell').evaluate((element) => { const box = element.getBoundingClientRect(); return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  expect(bounds).toEqual({ inside: true, bounded: true }); await expect(page.locator('.fan-crown-leader')).toHaveCount(3); await page.screenshot({ path: testInfo.outputPath('fan-crown-crest.png') });
});

test('Chat Polls stays compact, translucent, and bounded while results update', async ({ page }, testInfo) => {
  // This test checks an overlay's own colors, which only apply with the universal theme off.
  await page.route('**/overlay/theme', async (route) => await route.fulfill({ json: { enabled: false } }));
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-polls', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 720, height: 520 });
  await page.goto('/overlay/addons/thsv.village-polls');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.village-polls', topic: 'thsv.village-polls.poll.update',
    payload: {
      cardKind: 'village-polls', state: 'open', question: 'Which cozy community activity should we choose for the next village night?', totalVotes: 42,
      closesAt: new Date(Date.now() + 90_000).toISOString(), winnerIndexes: [], durationMs: 60_000,
      options: [
        { index: 1, label: 'Community game night', votes: 16, percentage: 38, platforms: { twitch: 7, youtube: 4, kick: 3, tiktok: 2 } },
        { index: 2, label: 'Movie watch-along', votes: 11, percentage: 26, platforms: { twitch: 4, youtube: 3, kick: 2, tiktok: 2 } },
        { index: 3, label: 'Creative build challenge', votes: 8, percentage: 19, platforms: { twitch: 3, youtube: 2, kick: 2, tiktok: 1 } },
        { index: 4, label: 'Chill story night', votes: 7, percentage: 17, platforms: { twitch: 2, youtube: 2, kick: 1, tiktok: 2 } },
      ],
      style: { layout: 'compact', backgroundColor: '#111923', backgroundOpacity: 0.55, accentColor: '#7ff5cc', textColor: '#ffffff', showPercentages: true, showVoteCounts: true, showTimer: true, showPlatformBreakdown: true, transition: 'slide' },
    },
  }));
  await expect(page.locator('#poll-shell')).toBeVisible();
  await expect(page.locator('.poll-option')).toHaveCount(4);
  const bounds = await page.locator('#poll-shell').evaluate((element) => {
    const box = element.getBoundingClientRect(); const board = element.querySelector('.poll-board'); const background = board ? getComputedStyle(board).backgroundColor : '';
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1, width: box.width, background };
  });
  expect(bounds.inside).toBe(true); expect(bounds.bounded).toBe(true); expect(bounds.width).toBeLessThanOrEqual(590); expect(bounds.background).toContain('0.55');
  await page.screenshot({ path: testInfo.outputPath('village-polls-compact.png') });
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.village-polls', topic: 'thsv.village-polls.poll.update',
    payload: {
      cardKind: 'village-polls', state: 'closed', question: 'Which cozy community activity should we choose?', totalVotes: 10, winnerIndexes: [0], durationMs: 1_000,
      options: [{ index: 1, label: 'Community game night', votes: 7, percentage: 70 }, { index: 2, label: 'Movie watch-along', votes: 3, percentage: 30 }],
      style: { layout: 'compact', backgroundColor: '#111923', backgroundOpacity: 0.55, accentColor: '#7ff5cc', textColor: '#ffffff', transition: 'slide' },
    },
  }));
  await expect(page.locator('#poll-shell')).toHaveClass(/poll-leaving/u);
  await expect(page.locator('#poll-status')).toHaveText('WINNER', { timeout: 1_200 });
  await expect(page.locator('.poll-option[data-winner="true"]')).toHaveCount(1);
  await expect(page.locator('#poll-shell')).toBeHidden({ timeout: 2_500 });
});

test('Giveaway Draw cycles locally and reveals a bounded translucent prize ticket', async ({ page }, testInfo) => {
  // This test checks an overlay's own colors, which only apply with the universal theme off.
  await page.route('**/overlay/theme', async (route) => await route.fulfill({ json: { enabled: false } }));
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-draw', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 720, height: 420 }); await page.goto('/overlay/addons/thsv.village-draw');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.village-draw', topic: 'thsv.village-draw.card.show',
    payload: { cardKind: 'village-draw', phase: 'winner', giveawayName: 'Village Summer Draw', prizeName: 'A Cozy Game Bundle and Limited Village Keepsake', winnerMessage: 'The village has chosen!',
      winner: { displayName: 'Example Viewer With A Long Display Name', platform: 'twitch', avatarUrl: '' }, entrants: ['CozySloth', 'Early Bird', 'Night Owl'], entrantCount: 42, ticketCount: 84,
      durationMs: 60_000, drawAnimationMs: 2_000, style: { layout: 'compact', backgroundColor: '#10201b', backgroundOpacity: .62, accentColor: '#ffd166', textColor: '#ffffff', fontFamily: 'broadcast', showConfetti: true, showPrizeImage: true, showWinnerAvatar: true, showPlatformBadge: true, showEntryCount: true, playWinnerTone: false } },
  }));
  await expect(page.locator('#draw-shell')).toBeVisible(); await expect(page.locator('#draw-status')).toHaveText('DRAWING…');
  await expect(page.locator('#draw-status')).toHaveText('WINNING TICKET', { timeout: 3_000 });
  await expect(page.locator('#draw-name')).toHaveText('Example Viewer With A Long Display Name'); await expect(page.locator('#draw-confetti i')).toHaveCount(18);
  const bounds = await page.locator('#draw-shell').evaluate((element) => { const box = element.getBoundingClientRect(); const ticket = element.querySelector('.draw-ticket'); return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1, width: box.width, background: ticket ? getComputedStyle(ticket).backgroundColor : '' }; });
  expect(bounds.inside).toBe(true); expect(bounds.bounded).toBe(true); expect(bounds.width).toBeLessThanOrEqual(620); expect(bounds.background).toContain('0.62');
  await expect(page.locator('#draw-name')).toHaveAttribute('data-length', 'long');
  await page.screenshot({ path: testInfo.outputPath('village-draw-prize-ticket.png') });
});

test('Punishments tracker stays in its corner beside other overlays and can be shown on its own', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.streamer-punishments*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/overlay/addons/thsv.streamer-punishments');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const publish = async (topic: string, payload: Record<string, unknown>) => await page.evaluate(([topicName, body]) => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.streamer-punishments', topic: topicName, payload: body }), [topic, payload] as const);
  const tracker = { visible: true, title: 'PUNISHMENTS', monthLabel: 'SEPTEMBER', position: 'bottom-left', now: 'NOW: 10 PUSHUPS', rows: [{ name: 'Pushups', owed: 10, month: 40 }, { name: 'Situps', owed: 0, month: 15 }, { name: 'Squats', owed: 15, month: 1200 }, { name: 'Beans', owed: 1, month: 3 }] };
  await publish('thsv.streamer-punishments.tracker.update', tracker);
  await expect(page.locator('#tracker-shell')).toBeVisible();
  await expect(page.locator('.tracker-row')).toHaveCount(4);
  await expect(page.locator('#tracker-now')).toHaveText('NOW: 10 PUSHUPS');
  // A countdown on the same overlay leaves the tracker up.
  await publish('thsv.streamer-punishments.timer.update', { label: 'DO 10 PUSHUPS', remainingSeconds: 0, maximumSeconds: 1, running: false, live: true, remainingText: '00:00', variant: 'compact', size: 'small', position: 'top-right' });
  await expect(page.locator('#tracker-shell')).toBeVisible();
  // The compact countdown sits small in its corner, clear of the gameplay and the tracker.
  // Measured after its short fade-in slide finishes.
  await expect.poll(async () => await page.locator('#timer-shell').evaluate((element) => { const rect = element.getBoundingClientRect(); return { width: rect.width, right: innerWidth - rect.right, top: rect.top, belowHalf: rect.bottom < innerHeight / 2 }; })).toMatchObject({ width: 360, right: 24, top: 24, belowHalf: true });
  const box = await page.locator('#tracker-shell').evaluate((element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, bottom: innerHeight - rect.bottom, inside: rect.right <= innerWidth && rect.top >= 0, clipped: [...element.querySelectorAll('*')].some((child) => child.scrollWidth > child.clientWidth + 1 && getComputedStyle(child).textOverflow !== 'ellipsis') }; });
  expect(box).toMatchObject({ left: 24, bottom: 24, inside: true, clipped: false });
  await page.screenshot({ path: testInfo.outputPath('punishments-tracker.png') });
  await publish('thsv.streamer-punishments.tracker.update', { ...tracker, visible: false });
  await expect(page.locator('#tracker-shell')).toBeHidden();
  await page.goto('/overlay/addons/thsv.streamer-punishments?tracker=off');
  await publish('thsv.streamer-punishments.tracker.update', tracker);
  await expect(page.locator('#tracker-shell')).toBeHidden();
  // ?tracker=only on a full-canvas page keeps the panel its normal size in its corner, not stretched over the page.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.streamer-punishments?tracker=only');
  await publish('thsv.streamer-punishments.tracker.update', tracker);
  await expect(page.locator('#tracker-shell')).toBeVisible();
  const only = await page.locator('#tracker-shell').evaluate((element) => { const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height, left: rect.left, bottom: innerHeight - rect.bottom }; });
  expect(only.width).toBeLessThanOrEqual(400); expect(only.height).toBeLessThan(400); expect(only.left).toBeLessThan(60); expect(only.bottom).toBeLessThan(60);
});

test('Prize Wheel spins equal slices, reveals the fixed winner, and remains bounded when cropped in OBS', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.prize-wheel', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 680, height: 680 });
  await page.goto('/overlay/addons/thsv.prize-wheel');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.prize-wheel',
    topic: 'thsv.prize-wheel.wheel.spin',
    payload: {
      title: 'PICK TONIGHT’S GAME',
      options: ['Cozy Game', 'Story Game', 'Community Night', 'Wildcard', 'Retro Game', 'Challenge Run', 'Viewer Choice', 'New Release', 'Speedrun', 'Surprise'],
      winnerIndex: 7, winner: 'New Release', spinDurationMs: 1_000, winnerDurationMs: 60_000, sequence: 1,
      style: { backgroundColor: '#101521', wheelColors: ['#7c3aed', '#0891b2', '#16a34a', '#ea580c'], textColor: '#ffffff', accentColor: '#ffd166', winnerColor: '#7ff5cc' },
    },
  }));
  await expect(page.locator('#wheel-shell')).toBeVisible();
  await expect(page.locator('.wheel-option')).toHaveCount(10);
  await expect(page.locator('.wheel-stud')).toHaveCount(10);
  await expect(page.locator('#wheel-result')).toHaveClass(/revealed/u, { timeout: 2_000 });
  await expect(page.locator('#wheel-winner')).toHaveText('New Release');
  // Every name runs along the middle of its own slice and fits inside it.
  const labels = await page.evaluate(() => {
    const wheel = (document.getElementById("wheel") as HTMLElement).getBoundingClientRect();
    const cx = wheel.left + wheel.width / 2; const cy = wheel.top + wheel.height / 2;
    const winner = (document.querySelectorAll(".wheel-option")[7] as HTMLElement).getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.wheel-option')].map((label) => {
      const box = label.getBoundingClientRect();
      const angle = (Math.atan2(box.left + box.width / 2 - cx, cy - (box.top + box.height / 2)) * 180 / Math.PI + 360) % 360;
      return { angle, fits: label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1, winnerUpright: winner.height > winner.width };
    });
  });
  labels.forEach((label, index) => {
    const expected = ((index - 7) * 36 + 360) % 360;
    expect(Math.min(Math.abs(label.angle - expected), 360 - Math.abs(label.angle - expected))).toBeLessThan(6);
    expect(label.fits).toBe(true);
  });
  expect(labels[7]?.winnerUpright).toBe(true);
  // Only the wheel shows: no panel, border or heading around it.
  const panel = await page.locator('.wheel-panel').evaluate((element) => { const style = getComputedStyle(element); return { background: style.backgroundColor, image: style.backgroundImage, border: style.borderTopWidth, shadow: style.boxShadow }; });
  expect(panel).toEqual({ background: 'rgba(0, 0, 0, 0)', image: 'none', border: '0px', shadow: 'none' });
  await expect(page.locator('#wheel-title')).toBeHidden();
  const fullBounds = await page.locator('#wheel-shell').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 };
  });
  expect(fullBounds).toEqual({ inside: true, bounded: true });
  await page.screenshot({ path: testInfo.outputPath('prize-wheel-680.png') });
  await page.setViewportSize({ width: 420, height: 420 });
  const croppedBounds = await page.locator('#wheel-shell').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 };
  });
  expect(croppedBounds).toEqual({ inside: true, bounded: true });
  await page.screenshot({ path: testInfo.outputPath('prize-wheel-cropped.png') });
});

test('The universal theme restyles open overlays over saved per-overlay colors, and switching it off restores them', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.test-theme', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.goto('/overlay/addons/thsv.test-theme');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.test-theme', topic: 'thsv.test-theme.card.show',
    payload: { title: 'Themed title', text: 'Themed text', durationMs: 60_000, style: { accentColor: '#ff0000', textColor: '#00ff00', backgroundColor: '#0000ff', backgroundMode: 'solid', fontFamily: 'mono' } },
  }));
  const title = page.locator('#card strong').first();
  await expect(title).toHaveText('Themed title');
  // The built-in default theme is on from the start.
  await expect(title).toHaveCSS('color', 'rgb(233, 189, 88)');
  const theme = { enabled: true, panelColor: '#112233', panelOpacity: 100, accentColor: '#abcdef', highlightColor: '#fedcba', textColor: '#eeeeee', mutedColor: '#bbbbbb', bodyFont: 'mono', titleFont: 'display' };
  await page.evaluate((payload) => window.__thsvPublishAddOnEvent?.({ kind: 'overlay.theme', payload }), theme);
  await expect(title).toHaveCSS('color', 'rgb(171, 205, 239)');
  await expect(page.locator('#card')).toHaveCSS('background-color', 'rgb(17, 34, 51)');
  expect(await title.evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Impact');
  await page.evaluate((payload) => window.__thsvPublishAddOnEvent?.({ kind: 'overlay.theme', payload }), { ...theme, enabled: false });
  await expect(title).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(page.locator('#card')).toHaveCSS('background-color', 'rgb(0, 0, 255)');
});

test('The Bridge saves the overlay theme for every overlay page and can reset it', async ({ page }) => {
  await page.goto('/wizard/');
  await page.locator('#token').fill('playwright-control-token-with-32-characters');
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  await page.locator('.workspace > nav .nav[data-view="overlay-widgets"]').click();
  const form = page.locator('#overlay-theme-form');
  await expect(form.locator('[name="accentColor"]')).toHaveValue('#e9bd58');
  await form.locator('[name="accentColor"]').fill('#112233');
  await form.locator('[name="titleFont"]').selectOption('display');
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('#overlay-theme-status')).toHaveText('Theme saved.');
  const saved = await (await page.request.get('/overlay/theme')).json() as Record<string, unknown>;
  expect(saved).toMatchObject({ enabled: true, accentColor: '#112233', titleFont: 'display' });
  await page.locator('#overlay-theme-reset').click();
  await expect(page.locator('#overlay-theme-status')).toHaveText('Back to the default theme.');
  await expect(form.locator('[name="accentColor"]')).toHaveValue('#e9bd58');
});

test('Chat First, Local Clock and captions stay inside their browser source in every layout', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.test-fit*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const inside = async (selector: string): Promise<boolean> => await page.locator(selector).evaluate((element) => { const box = element.getBoundingClientRect(); return box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1; });
  const entries = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].map((platform, index) => ({ platform, platformLabel: platform, name: `Viewer ${String(index)}`, count: 1, at: index + 1 }));
  for (const [layout, width, height] of [['column', 1120, 260], ['row', 410, 560], ['podium', 410, 560]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/overlay/addons/thsv.test-fit');
    await expect(page.locator('#status')).toHaveText('LIVE');
    await page.evaluate((payload) => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.test-fit', topic: 'thsv.test-fit.firsts.update', payload }), { visible: true, title: 'First in chat', layout, position: 'top-left', displayMode: 'stream', entries });
    await expect(page.locator('#chat-first')).toBeVisible();
    await expect.poll(async () => await inside('#chat-first')).toBe(true);
  }
  await page.setViewportSize({ width: 410, height: 260 });
  await page.goto('/overlay/addons/thsv.test-fit');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.test-fit', topic: 'thsv.test-fit.clock.update', payload: { visible: true, style: {} } }));
  await expect(page.locator('#clock-shell')).toBeVisible();
  await expect.poll(async () => await inside('#clock-shell')).toBe(true);
  await page.setViewportSize({ width: 984, height: 110 });
  await page.goto('/overlay/captions');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-live-captions-v1', kind: 'caption.show', payload: { text: 'These are the words a creator says out loud on stream, long enough to wrap onto a second line of captions here.', durationMs: 30_000, style: { fontSizePx: 42, maximumLines: 3, backgroundMode: 'solid' } } }));
  await expect(page.locator('#caption')).toBeVisible();
  await expect.poll(async () => await inside('#caption')).toBe(true);
});

test('The universal theme leaves big countdown numbers in the timer font so tightly cropped sources do not cut them off', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.starting-soon-countdown', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.goto('/overlay/addons/thsv.starting-soon-countdown');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.starting-soon-countdown', topic: 'thsv.starting-soon-countdown.timer.update', payload: { label: 'STARTING SOON', remainingSeconds: 299, maximumSeconds: 600, running: false, style: { fontFamily: 'display' } } }));
  await expect(page.locator('#timer-time')).toHaveText('04:59');
  await expect(page.locator('html')).toHaveAttribute('data-overlay-theme', 'on');
  expect(await page.locator('#timer-time').evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Impact');
  expect(await page.locator('#timer-label').evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Inter');
});

function localhostUrl(baseURL: string | undefined, path: string): string {
  const url = new URL(path, baseURL);
  url.hostname = 'localhost';
  return url.href;
}

function lifecyclePhases(messages: unknown[] | undefined, playbackId: string): string[] {
  return (messages ?? []).filter((message): message is { kind: string; playbackId: string; phase: string } => typeof message === 'object' && message !== null
    && (message as { kind?: unknown }).kind === 'addon.lifecycle' && (message as { playbackId?: unknown }).playbackId === playbackId).map((message) => message.phase);
}

test('Raid Scout reopens a 127.0.0.1 OBS source on localhost and plays the raid clip in the Twitch embed', async ({ page, baseURL }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route((url) => url.pathname === '/overlay/addons/thsv.raid-scout', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const embedRequests: string[] = [];
  await page.route('https://clips.twitch.tv/**', async (route) => {
    embedRequests.push(route.request().url());
    await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>clip</title><p>clip</p>' });
  });
  expect(new URL(baseURL ?? '').hostname).toBe('127.0.0.1');
  await page.goto('/overlay/addons/thsv.raid-scout?obsScene=Ending');
  await page.waitForURL((url) => url.hostname === 'localhost' && url.pathname === '/overlay/addons/thsv.raid-scout' && url.searchParams.get('obsScene') === 'Ending');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.raid-scout',
    topic: 'thsv.raid-scout.media.play',
    payload: { playbackId: 'raid-embed-1', embedUrl: 'https://clips.twitch.tv/embed?clip=Brave-Clip_42&parent=example.com', durationMs: 12_000, muted: false, title: 'Target clip' },
  }));
  await expect(page.locator('#embed-media')).toBeVisible();
  await expect(page.locator('#media')).toBeHidden();
  const source = new URL(await page.locator('#embed-media').getAttribute('src') ?? '');
  expect(`${source.origin}${source.pathname}`).toBe('https://clips.twitch.tv/embed');
  expect([...source.searchParams.entries()]).toEqual([['clip', 'Brave-Clip_42'], ['parent', 'localhost'], ['autoplay', 'true'], ['muted', 'false']]);
  await expect.poll(() => embedRequests.length).toBeGreaterThan(0);
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'raid-embed-1')).toEqual(['loading', 'started']);
});

test('an add-on overlay on an IP host reports a Twitch clip embed failure at once instead of framing a refused player', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.random-clip-player', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  let embedRequested = false;
  await page.route('https://clips.twitch.tv/**', async (route) => { embedRequested = true; await route.abort(); });
  await page.goto('/overlay/addons/thsv.random-clip-player');
  expect(new URL(page.url()).hostname).toBe('127.0.0.1');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.play', {
    playbackId: 'embed-ip-host', embedUrl: 'https://clips.twitch.tv/embed?clip=Brave-Clip_42', durationMs: 12_000,
  });
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'embed-ip-host')).toEqual(['failed']);
  await expect(page.locator('#embed-media')).toBeHidden();
  expect(embedRequested).toBe(false);
});

test('Raid Scout mounts a locally cached native clip URL without an iframe handshake or blob conversion', async ({ page, baseURL }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.raid-scout', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.route('**/overlay/cache/raid-preview.mp4', async (route) => await route.fulfill({ contentType: 'video/mp4', body: Buffer.from([0, 0, 0, 0]) }));
  await page.goto(localhostUrl(baseURL, '/overlay/addons/thsv.raid-scout'));
  await page.locator('#media').evaluate((element) => {
    const media = element as HTMLVideoElement;
    let source = '';
    Object.defineProperty(media, 'src', { configurable: true, get: () => source, set: (value) => { source = String(value); } });
    Object.defineProperty(media, 'readyState', { configurable: true, get: () => HTMLMediaElement.HAVE_ENOUGH_DATA });
    media.load = () => undefined;
    media.play = async () => { media.dispatchEvent(new Event('playing')); };
  });
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.raid-scout',
    topic: 'thsv.raid-scout.media.play',
    payload: { playbackId: 'raid-clip-1', url: '/overlay/cache/raid-preview.mp4', durationMs: 60_000, muted: true, title: 'One raid preview' },
  }));
  await expect(page.locator('#embed-media')).toBeHidden();
  await expect(page.locator('#media')).toBeVisible();
  expect(await page.locator('#media').evaluate((element) => new URL((element as HTMLVideoElement).src).pathname)).toBe('/overlay/cache/raid-preview.mp4');
  await expect(page.locator('#media-shell')).toHaveClass(/media-playing/u);
  await expect(page.locator('#media-shell')).not.toHaveClass(/media-canvas-active/u);
  await expect(page.locator('#media-canvas')).toBeHidden();
  await expect(page.locator('#media-title')).toHaveText('One raid preview');
  await expect(page.locator('#media-title')).toHaveClass(/media-title-live/u);

  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.raid-scout',
    topic: 'thsv.raid-scout.media.stop', payload: { fade: true },
  }));
  await expect(page.locator('#media-shell')).toHaveClass(/fading/u);
  await expect(page.locator('#media-shell')).toBeHidden({ timeout: 2_000 });
});

test('a clip in a SprigCast video source draws only the frame and reports what SprigCast says', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.random-clip-player', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const videoRequests: string[] = [];
  await page.route('**/overlay/cache/**', async (route) => { videoRequests.push(route.request().url()); await route.fulfill({ contentType: 'video/mp4', body: Buffer.from([0]) }); });
  await page.goto('/overlay/addons/thsv.random-clip-player');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.play', {
    playbackId: 'sprig-clip-1', url: '/overlay/cache/sprig.mp4', durationMs: 20_000, title: 'Played in SprigCast', externalVideo: 'sprigcast', appVideo: true,
  });
  const shell = page.locator('#media-shell');
  await expect(shell).toHaveClass(/media-external/u);
  await expect(page.locator('#media-title')).toBeVisible();
  // The video area is see-through so the SprigCast video under the page shows.
  expect(await shell.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.locator('#media').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
  expect(videoRequests).toEqual([]);
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.external', { playbackId: 'other-clip', state: 'playing' });
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'sprig-clip-1')).toEqual(['loading']);
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.external', { playbackId: 'sprig-clip-1', state: 'playing', durationMs: 20_000 });
  await expect(shell).toHaveClass(/media-playing/u);
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.external', { playbackId: 'sprig-clip-1', state: 'ended' });
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'sprig-clip-1')).toEqual(['loading', 'started', 'ended']);
  await expect(shell).toBeHidden({ timeout: 3_000 });
  await expect(shell).not.toHaveClass(/media-external/u);
});

test('a raid target clip on SprigCast shows its still picture for the clip length instead of Twitch\'s player', async ({ page }) => {
  await page.clock.install();
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route((url) => url.pathname === '/overlay/addons/thsv.raid-scout', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  let embedRequested = false;
  await page.route('https://clips.twitch.tv/**', async (route) => { embedRequested = true; await route.abort(); });
  await page.route('https://static-cdn.jtvnw.net/**', async (route) => await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' }));
  await page.goto('/overlay/addons/thsv.raid-scout');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  await publishAddOnEvent(page, 'thsv.raid-scout', 'thsv.raid-scout.media.play', {
    playbackId: 'raid-still-1', embedUrl: 'https://clips.twitch.tv/embed?clip=Brave-Clip_42', posterUrl: 'https://static-cdn.jtvnw.net/still.svg', durationMs: 12_000, title: 'Target clip', stillOnly: true,
  });
  await expect(page.locator('#media-shell')).toHaveClass(/media-still/u);
  await expect(page.locator('#embed-media')).toBeHidden();
  expect(await page.locator('#media').getAttribute('poster')).toBe('https://static-cdn.jtvnw.net/still.svg');
  await expect(page.locator('#media-title')).toHaveText('Target clip');
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'raid-still-1')).toEqual(['loading', 'started']);
  await page.clock.fastForward(12_500);
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'raid-still-1')).toEqual(['loading', 'started', 'ended']);
  expect(embedRequested).toBe(false);
});

test('a raid target clip in SprigCast\'s Edge window leaves the Twitch player out of the page', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route((url) => url.pathname === '/overlay/addons/thsv.raid-scout', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  let embedRequested = false;
  await page.route('https://clips.twitch.tv/**', async (route) => { embedRequested = true; await route.abort(); });
  await page.goto('/overlay/addons/thsv.raid-scout');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  await publishAddOnEvent(page, 'thsv.raid-scout', 'thsv.raid-scout.media.play', {
    playbackId: 'raid-edge-1', embedUrl: 'https://clips.twitch.tv/embed?clip=Brave-Clip_42', durationMs: 12_000, title: 'Target clip', externalVideo: 'sprigcast', appVideo: true,
  });
  const shell = page.locator('#media-shell');
  await expect(shell).toHaveClass(/media-external/u);
  await expect(page.locator('#embed-media')).toBeHidden();
  await publishAddOnEvent(page, 'thsv.raid-scout', 'thsv.raid-scout.media.external', { playbackId: 'raid-edge-1', state: 'playing', durationMs: 12_000 });
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'raid-edge-1')).toEqual(['loading', 'started']);
  await publishAddOnEvent(page, 'thsv.raid-scout', 'thsv.raid-scout.media.external', { playbackId: 'raid-edge-1', state: 'ended' });
  await expect.poll(async () => lifecyclePhases(await page.evaluate(() => window.__thsvSentAddOnMessages), 'raid-edge-1')).toEqual(['loading', 'started', 'ended']);
  expect(embedRequested).toBe(false);
});

test('the raid clip window loads Twitch\'s player for the clip and reports its size', async ({ page }) => {
  const html = await readFile('overlays/browser/clip-window.html', 'utf8'); const js = await readFile('overlays/browser/clip-window.js', 'utf8');
  await page.route((url) => url.pathname === '/overlay/clip-window', async (route) => await route.fulfill({ contentType: 'text/html', body: html }));
  await page.route((url) => url.pathname === '/overlay/clip-window.js', async (route) => await route.fulfill({ contentType: 'text/javascript', body: js }));
  let embed = '';
  await page.route('https://clips.twitch.tv/**', async (route) => { embed = route.request().url(); await route.fulfill({ contentType: 'text/html', body: '<p>player</p>' }); });
  const ready: string[] = [];
  await page.route((url) => url.pathname === '/overlay/clip-window/ready', async (route) => { ready.push(route.request().url()); await route.fulfill({ status: 204 }); });
  await page.goto(`/overlay/clip-window?token=${'a'.repeat(32)}&clip=Brave-Clip_42&end=15000`);
  await expect(page).toHaveTitle('StreamBridge Raid Clip');
  await expect.poll(() => ready.length).toBe(1);
  expect(new URL(embed).searchParams.get('clip')).toBe('Brave-Clip_42');
  expect(new URL(embed).searchParams.get('parent')).toBe('localhost');
  const report = new URL(ready[0] ?? '').searchParams;
  expect(Number(report.get('iw'))).toBeGreaterThan(0); expect(report.get('token')).toBe('a'.repeat(32));
});

test('native clip playback tolerates a transient buffer stall without skipping', async ({ page }) => {
  await page.clock.install();
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.random-clip-player', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.route('**/overlay/cache/random-preview.mp4', async (route) => await route.fulfill({ contentType: 'video/mp4', body: Buffer.from([0, 0, 0, 0]) }));
  await page.goto('/overlay/addons/thsv.random-clip-player');
  await expect(page.locator('#media-title')).toHaveCSS('display', 'none');
  await page.locator('#media').evaluate((element) => {
    const media = element as HTMLVideoElement;
    let source = '';
    let readyState: number = HTMLMediaElement.HAVE_ENOUGH_DATA;
    Object.defineProperty(media, 'src', { configurable: true, get: () => source, set: (value) => { source = String(value); } });
    Object.defineProperty(media, 'readyState', { configurable: true, get: () => readyState, set: (value) => { readyState = Number(value); } });
    Object.defineProperty(media, 'duration', { configurable: true, get: () => 60 });
    Object.defineProperty(media, 'currentTime', { configurable: true, get: () => 5 });
    media.load = () => undefined;
    media.play = async () => { media.dispatchEvent(new Event('playing')); };
  });
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.play', {
    playbackId: 'random-clip-stall-1', url: '/overlay/cache/random-preview.mp4', durationMs: 60_000, muted: true, title: 'A compact transient title',
  });
  await expect(page.locator('#media-shell')).toHaveClass(/media-playing/u);
  await expect(page.locator('#media-title')).toBeVisible();

  await page.locator('#media').evaluate((element) => {
    const media = element as HTMLVideoElement;
    Object.defineProperty(media, 'readyState', { configurable: true, get: () => HTMLMediaElement.HAVE_CURRENT_DATA });
    media.dispatchEvent(new Event('waiting'));
  });
  await page.clock.fastForward(6_000);
  await expect(page.locator('#media-shell')).toBeVisible();
  await expect(page.locator('#media-shell')).toHaveClass(/media-playing/u);
  await expect(page.locator('#media-title')).toHaveCSS('display', 'none');
});

test('media template previews use the production frame and remain visible until explicitly hidden', async ({ page }) => {
  // This test checks an overlay's own colors, which only apply with the universal theme off.
  await page.route('**/overlay/theme', async (route) => await route.fulfill({ json: { enabled: false } }));
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.random-clip-player', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.goto('/overlay/addons/thsv.random-clip-player');
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.play', {
    templatePreview: true,
    playbackId: 'template-thsv.random-clip-player',
    title: 'Random Clip Player - exact media template',
    style: { backgroundColor: '#102030', accentColor: '#abcdef', textColor: '#fedcba', fontFamily: 'broadcast' },
  });

  await expect(page.locator('#media-shell')).toBeVisible();
  await expect(page.locator('#media-shell')).toHaveClass(/media-template-preview/u);
  await expect(page.locator('#media-title')).toHaveText('Random Clip Player - exact media template');
  await expect(page.locator('#media-shell')).toHaveCSS('--media-accent', '#abcdef');
  await page.waitForTimeout(1_100);
  await expect(page.locator('#media-shell')).toBeVisible();

  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.preview.hide', { force: true });
  await expect(page.locator('#media-shell')).toBeHidden();
});

test('Jukebox mounts only a bounded official YouTube player with creator styling', async ({ page }) => {
  // This test checks an overlay's own colors, which only apply with the universal theme off.
  await page.route('**/overlay/theme', async (route) => await route.fulfill({ json: { enabled: false } }));
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.village-jukebox', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.route('https://www.youtube.com/embed/**', async (route) => await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>youtube</title>' }));
  await page.goto('/overlay/addons/thsv.village-jukebox');
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.village-jukebox',
    topic: 'thsv.village-jukebox.media.play',
    payload: {
      playbackId: 'jukebox-request-1', embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ', durationMs: 212_000, muted: false, volume: 0.7,
      title: 'A safe test song — Example Artist • requested by Village Viewer',
      style: { backgroundColor: '#101820', accentColor: '#7ff5cc', textColor: '#ffffff', fontFamily: 'broadcast' },
    },
  }));
  await expect(page.locator('#embed-media')).toBeVisible();
  const source = await page.locator('#embed-media').getAttribute('src');
  expect(source).toContain('/embed/dQw4w9WgXcQ');
  expect(source).toContain('autoplay=1');
  expect(source).toContain('enablejsapi=1');
  expect(source).toContain('origin=http%3A%2F%2F127.0.0.1');
  await expect(page.locator('#media')).toBeHidden();
  await expect(page.locator('#media-title')).toHaveText('A safe test song — Example Artist • requested by Village Viewer');
  await expect(page.locator('#media-shell')).toHaveCSS('--media-accent', '#7ff5cc');

  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.village-jukebox',
    topic: 'thsv.village-jukebox.media.play', payload: { playbackId: 'bad-host', embedUrl: 'https://example.com/embed/dQw4w9WgXcQ' },
  }));
  expect(await page.locator('#embed-media').getAttribute('src')).toBe(source);
});

test('a card follows the position and size chosen in its browser source URL', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.magic-eight-ball**', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.magic-eight-ball?cardPosition=bottom-right&cardScale=large');
  await publishAddOnEvent(page, 'thsv.magic-eight-ball', 'thsv.magic-eight-ball.card.show', { title: 'Magic 8-Ball', text: 'Ana: will I win?\nIt is certain.', durationMs: 8_000 });
  await expect(page.locator('#card')).toBeVisible();
  const box = await page.locator('#card').evaluate((element) => { const rect = element.getBoundingClientRect(); return { right: Math.round(innerWidth - rect.right), bottom: Math.round(innerHeight - rect.bottom), left: rect.left, top: rect.top, width: rect.width }; });
  expect(box.left).toBeGreaterThan(400);
  expect(box.top).toBeGreaterThan(540);
  expect(box.right).toBeLessThan(80);
  expect(box.bottom).toBeLessThan(80);
  expect(box.width).toBeGreaterThan(1000);
  const fontSize = await page.locator('#card-text').evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  expect(fontSize).toBeGreaterThan(30);
});

test('Automated Shoutouts renders a fixed creator signal-boost card', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/shoutouts', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 760, height: 460 });
  await page.goto('/overlay/shoutouts');
  await publishAddOnEvent(page, 'thsv.automated-shoutouts', 'thsv.automated-shoutouts.card.show', {
    cardKind: 'shoutout-spotlight', trigger: 'raid', presentation: 'creator', platform: 'twitch', text: 'Go show this creator some love!', creator: { displayName: 'Example Creator With A Long Name', userName: 'example_creator', category: 'Just Chatting', channelUrl: 'https://twitch.tv/example_creator', avatarUrl: '', viewers: 42 }, durationMs: 10_000,
  });
  await expect(page.locator('#shoutout-shell')).toBeVisible();
  await expect(page.locator('#shoutout-name')).toHaveText('Example Creator With A Long Name');
  await expect(page.locator('#shoutout-category')).toHaveText('Just Chatting');
  await expect(page.locator('#shoutout-viewers')).toHaveText('42 RAIDERS');
  const bounds = await page.locator('#shoutout-shell').evaluate((element) => { const box = element.getBoundingClientRect(); return { ratio: Math.round(box.width / box.height * 100) / 100, inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  expect(bounds).toEqual({ ratio: 1.78, inside: true, bounded: true });

  await page.setViewportSize({ width: 600, height: 327 });
  await publishAddOnEvent(page, 'thsv.automated-shoutouts', 'thsv.automated-shoutouts.card.show', {
    cardKind: 'shoutout-spotlight', trigger: 'first-chat', presentation: 'creator', platform: 'twitch',
    text: 'Go show chompchompletsplay some love! They stream Just Chatting. https://twitch.tv/chompchompletsplay',
    creator: { displayName: 'chompchompletsplay', userName: 'chompchompletsplay', category: 'Just Chatting', channelUrl: 'https://twitch.tv/chompchompletsplay', avatarUrl: '', viewers: 0 }, durationMs: 10_000,
  });
  await expect(page.locator('#shoutout-name')).toHaveAttribute('data-length', 'long');
  await expect(page.locator('#shoutout-message')).toBeHidden();
  const compactBounds = await page.locator('#shoutout-shell').evaluate((element) => {
    const card = element.querySelector('.shoutout-card')?.getBoundingClientRect();
    const footer = element.querySelector('footer')?.getBoundingClientRect();
    const body = element.querySelector('.shoutout-body')?.getBoundingClientRect();
    return { bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1, separated: Boolean(card && footer && body && body.bottom <= footer.top && footer.bottom <= card.bottom) };
  });
  expect(compactBounds).toEqual({ bounded: true, separated: true });

  for (const platform of ['youtube', 'kick', 'tiktok']) {
    await publishAddOnEvent(page, 'thsv.automated-shoutouts', 'thsv.automated-shoutouts.card.show', {
      cardKind: 'shoutout-spotlight', trigger: 'first-chat', presentation: 'welcome', platform,
      text: `Welcome Example Viewer from ${platform}!`, creator: { displayName: 'Example Viewer', userName: 'example_viewer', category: '', channelUrl: '', avatarUrl: '', viewers: 0 }, durationMs: 10_000,
    });
    await expect(page.locator('#shoutout-shell')).toHaveAttribute('data-platform', platform);
    await expect(page.locator('#shoutout-shell')).toHaveAttribute('data-presentation', 'welcome');
    await expect(page.locator('#shoutout-message')).toContainText(`Welcome Example Viewer from ${platform}!`);
    await expect(page.locator('#shoutout-reason')).toHaveText('NEW VILLAGER');
  }
});

test('Chat Play renders game rounds and a compact universal winner card', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.chat-play-pack', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 660, height: 380 });
  await page.goto('/overlay/addons/thsv.chat-play-pack');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await publishAddOnEvent(page, 'thsv.chat-play-pack', 'thsv.chat-play-pack.result.show', {
    cardKind: 'chat-play-game', gameKind: 'trivia', gameName: 'Trivia', prompt: 'Which planet is known as the Red Planet?', choices: ['Venus', 'Mars', 'Jupiter', 'Mercury'], instruction: 'Answer with !answer', durationMs: 300_000,
  });
  await expect(page.locator('#chat-play-game-shell')).toBeVisible();
  await expect(page.locator('#chat-play-game-name')).toHaveText('Trivia');
  await expect(page.locator('#chat-play-choices')).toContainText('2. Mars');
  const gameBounds = await page.locator('#chat-play-game-shell').evaluate((element) => { const box = element.getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height), inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  await publishAddOnEvent(page, 'thsv.chat-play-pack', 'thsv.chat-play-pack.result.show', {
    cardKind: 'chat-play-winner', gameName: 'Trivia', points: 50, winner: { displayName: 'Example Viewer With A Long Display Name', platform: 'youtube', avatarUrl: '' }, durationMs: 10_000,
  });
  await expect(page.locator('#chat-play-game-shell')).toBeHidden();
  await expect(page.locator('#chat-play-winner-shell')).toBeVisible();
  await expect(page.locator('#chat-play-winner-name')).toHaveText('Example Viewer With A Long Display Name');
  await expect(page.locator('#chat-play-winner-points')).toHaveText('+50');
  const winnerBounds = await page.locator('#chat-play-winner-shell').evaluate((element) => { const box = element.getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height), inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, bounded: element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1 }; });
  expect(gameBounds).toEqual(winnerBounds);
  expect(winnerBounds).toMatchObject({ inside: true, bounded: true });
});

test('generic add-on host renders viewer-queue contracts', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.viewer-lobby', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));

  await page.goto('/overlay/addons/thsv.viewer-lobby');
  await expect(page.locator('#status')).toHaveText('LIVE');
  await publishAddOnEvent(page, 'thsv.viewer-lobby', 'thsv.viewer-lobby.queue.update', {
    status: 'open', count: 2,
    entries: [
      { position: 1, displayName: 'Alex', platform: 'twitch', state: 'selected' },
      { position: 2, displayName: 'Sam', platform: 'youtube', state: 'waiting' },
    ],
  });
  await expect(page.locator('#card')).toBeVisible();
  await expect(page.locator('#card-title')).toHaveText('Play Lobby');
  await expect(page.locator('#card-text .lobby-summary')).toHaveText('OPEN · 2 participants');
  await expect(page.locator('#card-text .lobby-row')).toHaveCount(2);
  const selectedRow = page.locator('#card-text .lobby-row[data-selected="true"]');
  await expect(selectedRow.locator('.lobby-rank')).toHaveText('UP NEXT');
  await expect(selectedRow.locator('.lobby-name')).toHaveText('Alex');
  await expect(selectedRow.locator('.lobby-platform')).toHaveText('TWITCH');
  const waitingRow = page.locator('#card-text .lobby-row[data-selected="false"]');
  await expect(waitingRow.locator('.lobby-name')).toHaveText('Sam');
  await expect(waitingRow.locator('.lobby-platform')).toHaveText('YOUTUBE');
  // Each player gets their own row (the rows used to run together on one line).
  const [selectedBox, waitingBox] = [await selectedRow.boundingBox(), await waitingRow.boundingBox()];
  expect(waitingBox?.y ?? 0).toBeGreaterThanOrEqual((selectedBox?.y ?? 0) + (selectedBox?.height ?? 1));
  await expect(selectedRow.locator('.lobby-platform')).toHaveAttribute('data-platform', 'twitch');
});

test('chat display names keep room for descenders in every layout (no clipped g, y, p)', async ({ page, request }) => {
  const input = await fixture('twitch-chat.json');
  const user = input['user'] as Record<string, unknown>;
  for (const layout of ['regular', 'condensed', 'bubble', 'minimal', 'classic']) {
    await page.setViewportSize({ width: 387, height: 704 });
    await page.goto(`/overlay/chat?layout=${layout}&fontSizePx=18`);
    await expect(page.locator('#status')).toHaveText('LIVE');
    const before = await page.locator('#chat .message').count();
    await simulate(request, { ...input, user: { ...user, displayName: `gyp_jiggly_${layout}`, roles: [] }, payload: { message: 'hey there' } }, `descender-${layout}`);
    await expect(page.locator('#chat .message')).toHaveCount(before + 1);
    const name = page.locator('#chat .message').last().locator('.display-name');
    const overflow = await name.evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(overflow, `${layout} name is clipped`).toBeLessThanOrEqual(0);
  }
});

test('End Credits roll once on load and stop with the closing line in the middle', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.end-credits**', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/overlay/addons/thsv.end-credits');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const payload = {
    headline: "That's a wrap!", subtitle: 'Thank you for hanging out today', endMessage: 'Thanks for watching!', preview: false,
    sections: [
      { key: 'followers', title: 'New Followers', names: [{ name: 'Ada', platform: 'twitch' }, { name: 'Grace', platform: 'youtube' }] },
      { key: 'gifters', title: 'Gifters', names: [{ name: 'Generous Gifter', platform: 'kick', count: 5 }] },
      { key: 'raiders', title: 'Raiders', names: [] },
    ],
    style: { autoRollOnShow: true, loop: false, scrollSpeed: 300, columns: 2, platformColors: true, backgroundMode: 'none', fontFamily: 'broadcast', fontSize: 38 },
  };
  await page.evaluate((value) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.end-credits',
    topic: 'thsv.end-credits.credits.update', payload: value,
  }), payload);
  await expect(page.locator('#credits-shell')).toBeVisible();
  await expect(page.locator('.credits-section')).toHaveCount(2);
  await expect(page.locator('.credits-name[data-platform="kick"]')).toHaveText('Generous Gifter×5');
  await expect(page.locator('#credits-track')).toHaveAttribute('data-state', 'finished', { timeout: 15_000 });
  const centre = await page.locator('.credits-end').evaluate((element) => { const box = element.getBoundingClientRect(); return Math.round(box.top + box.height / 2 - innerHeight / 2); });
  expect(Math.abs(centre)).toBeLessThanOrEqual(2);
  await page.screenshot({ path: testInfo.outputPath('end-credits-finished.png') });
  // A later list waits for the next scene show instead of restarting the roll.
  await page.evaluate((value) => window.__thsvPublishAddOnEvent?.({
    contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.end-credits',
    topic: 'thsv.end-credits.credits.update', payload: value,
  }), { ...payload, sections: [{ key: 'followers', title: 'New Followers', names: [{ name: 'Late Follower', platform: 'twitch' }] }] });
  await expect(page.locator('#credits-track')).toHaveAttribute('data-state', 'finished');
  await page.evaluate(() => dispatchEvent(new CustomEvent('obsSourceActiveChanged', { detail: { active: true } })));
  await expect(page.locator('.credits-name')).toHaveText(['Late Follower']);
  await page.evaluate(() => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.end-credits', topic: 'thsv.end-credits.credits.hide', payload: {} }));
  await expect(page.locator('#credits-shell')).toBeHidden();
});

test('Polls & Predictions draw a live poll and a resolved prediction side by side', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.polls-predictions**', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/overlay/addons/thsv.polls-predictions');
  await expect(page.locator('#status')).toHaveText('LIVE');
  const closesAt = new Date(Date.now() + 95_000).toISOString();
  const publish = async (topic: string, payload: unknown) => await page.evaluate(({ topicName, value }) => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.polls-predictions', topic: topicName, payload: value }), { topicName: topic, value: payload });
  const style = { showPercentages: true, showCounts: true, showTimer: true, votesLabel: 'votes', pointsLabel: 'points', playSounds: false, soundVolume: 0, position: 'top-right' };
  await publish('thsv.polls-predictions.polls.update', {
    cards: [
      { key: 'poll:twitch:a', kind: 'poll', platform: 'twitch', phase: 'open', title: 'Which game next?', choices: [{ title: 'Cozy farming', count: 42, percentage: 60 }, { title: 'Puzzle night', count: 28, percentage: 40 }], total: 70, winners: [], closesAt },
      { key: 'prediction:twitch:b', kind: 'prediction', platform: 'twitch', phase: 'resolved', title: 'Boss first try?', choices: [{ title: 'Yes', count: 1200, percentage: 57.1, color: 'blue' }, { title: 'No', count: 900, percentage: 42.9, color: 'pink' }], total: 2100, winners: [1] },
    ],
    style,
  });
  await expect(page.locator('#vote-board')).toBeVisible();
  await expect(page.locator('.vote-card')).toHaveCount(2);
  await expect(page.locator('.vote-card').first().locator('.vote-status')).toHaveText('VOTING OPEN');
  await expect(page.locator('.vote-timer').first()).toHaveText(/^1:3\d$/u);
  await expect(page.locator('.vote-card').nth(1).locator('.vote-choice[data-winner="true"] .vote-choice-name')).toHaveText('No');
  await expect(page.locator('.vote-card').nth(1).locator('.vote-choice-result').first()).toHaveText('57% · 1,200 points');
  const box = await page.locator('#vote-board').boundingBox();
  expect(box && box.x + box.width).toBeGreaterThan(1180);
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('polls-predictions.png') });
  await publish('thsv.polls-predictions.polls.hide', {});
  await expect(page.locator('#vote-board')).toBeHidden();
});

test('built-in overlay wording follows the StreamBridge language, including text written later', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/strings', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ PUNISHMENTS: 'STRAFEN', OWED: 'OFFEN', 'Play Lobby': 'Spiel-Lobby', OPEN: 'OFFEN', '{count} participants': '{count} Teilnehmer', 'UP NEXT': 'ALS NÄCHSTES' }) }));
  await page.route('**/overlay/addons/thsv.viewer-lobby*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.goto('/overlay/addons/thsv.viewer-lobby');
  await expect(page.locator('#status')).toHaveText('LIVE');
  // Static wording in the page is translated as soon as the strings arrive.
  await expect(page.locator('.tracker-header strong').first()).toHaveText('STRAFEN');
  await publishAddOnEvent(page, 'thsv.viewer-lobby', 'thsv.viewer-lobby.queue.update', { status: 'open', count: 2, entries: [{ entryId: 'a', displayName: 'Alex', platform: 'twitch', position: 1, state: 'selected' }, { entryId: 'b', displayName: 'Sam', platform: 'youtube', position: 2, state: 'waiting' }] });
  await expect(page.locator('#card-title')).toHaveText('Spiel-Lobby');
  await expect(page.locator('#card-text .lobby-summary')).toHaveText('OFFEN · 2 Teilnehmer');
  await expect(page.locator('#card-text .lobby-row[data-selected="true"] .lobby-rank')).toHaveText('ALS NÄCHSTES');
  // A viewer's own name is never touched.
  await expect(page.locator('#card-text .lobby-name').first()).toHaveText('Alex');
});

test('Critter Catch shows the moving 3D critter and plays a Basket catch', async ({ page }, testInfo) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const base = {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-1', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000,
    critter: { number: 1, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Forest', art: 'pinecub', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  };
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, status: 'wild', throws: [] });
  await expect(page.locator('#critter-catch')).toBeVisible();
  await expect(page.locator('#cc-name')).toHaveText('A wild Pinecub');
  // The moving 3D critter, the same one SprigCast shows, drawn on the stage.
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  await page.waitForTimeout(1_800);
  expect(await stageInk(page)).toBeGreaterThan(2_000);
  await page.screenshot({ path: testInfo.outputPath('critter-catch-wild.png') });
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, status: 'caught', remainingMs: 0, throws: [{ id: 't1', keeper: 'Ana', platform: 'twitch', jar: 'honey', ok: true, wobbles: 3, fled: false }] });
  await expect(page.locator('#cc-keeper-name')).toHaveText('Ana');
  await expect(page.locator('#cc-field')).toHaveAttribute('data-banner', 'caught', { timeout: 10_000 });
  await page.screenshot({ path: testInfo.outputPath('critter-catch-caught.png') });
});

test('Critter Catch shows the next critter after the last one was caught', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const base = {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-a', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000, status: 'wild',
    critter: { number: 1, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Forest', art: 'pinecub', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  };
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [] });
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  await page.waitForTimeout(1_800);
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, status: 'caught', remainingMs: 0, throws: [{ id: 't1', keeper: 'Ana', platform: 'twitch', jar: 'jar', ok: true, wobbles: 1, fled: false }] });
  await expect(page.locator('#critter-catch')).toBeHidden({ timeout: 15_000 });
  // A new visitor wanders in: its picture must be on screen, not only its name.
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, spawnId: 'visit-b', throws: [], critter: { ...base.critter, number: 2, name: 'Mushmop', type: 'Moss', art: 'mushmop' } });
  await expect(page.locator('#cc-name')).toHaveText('A wild Mushmop');
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  await page.waitForTimeout(1_800);
  expect(await stageInk(page)).toBeGreaterThan(2_000);
  await expect.poll(async () => await page.locator('#cc-plate').evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
});

test('Critter Catch names a critter only once it has walked in', async ({ page }) => {
  // Seen live 2026-11-27: the name plate flashed while the art loaded, hid for the walk-in, then came back.
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.route('**/overlay/addons/critter-stage/pinecub.webm', async (route) => { await new Promise((done) => setTimeout(done, 700)); await route.continue(); });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const plateOpacity = async () => await page.locator('#cc-plate').evaluate((element) => getComputedStyle(element).opacity);
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-plate', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000, status: 'wild', throws: [],
    critter: { number: 1, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Forest', art: 'pinecub', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  });
  await expect(page.locator('#critter-catch')).toBeVisible();
  // While the art is still loading there is no critter, so no name either.
  expect(await page.locator('#cc-field').getAttribute('data-film')).not.toBe('3d');
  expect(await plateOpacity()).toBe('0');
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  expect(await plateOpacity()).toBe('0'); // walking in
  await expect.poll(plateOpacity, { timeout: 5_000 }).toBe('1');
});

test('Critter Catch keeps the critter\'s own colours after it breaks free of a Basket', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const base = {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-2', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000, status: 'wild',
    critter: { number: 2, name: 'Mushmop', rarity: 'common', rarityName: 'Common', type: 'Moss', art: 'mushmop', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  };
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [] });
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  await page.waitForTimeout(1_800);
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [{ id: 't1', keeper: 'Bo', platform: 'tiktok', jar: 'jar', ok: false, wobbles: 1, fled: false }] });
  await expect(page.locator('#cc-field')).toHaveAttribute('data-banner', 'missed', { timeout: 10_000 });
  await page.waitForTimeout(800);
  // The swirl's brightness(3) must not stay on the critter after it pops back out.
  await expect.poll(async () => await page.locator('#cc-art').evaluate((element) => getComputedStyle(element).filter)).toBe('none');
});

test('Critter Catch lets a catch finish before a critter sent meanwhile walks in, and "Broke free!" shows as the Basket breaks', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const base = {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-3', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000, status: 'wild', preview: true,
    critter: { number: 2, name: 'Mushmop', rarity: 'common', rarityName: 'Common', type: 'Moss', art: 'mushmop', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  };
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [] });
  await expect(page.locator('#cc-field')).toHaveAttribute('data-film', '3d');
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [{ id: 't1', keeper: 'Bo', jar: 'jar', ok: false, wobbles: 1, fled: false }] });
  await page.waitForTimeout(1_500);
  // A moderator sends Pinecub while Bo's Jar is still in the air: Mushmop's catch plays on to its end first.
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, spawnId: 'visit-4', preview: false, critter: { number: 106, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Moss', art: 'pinecub', glimmer: false }, throws: [] });
  await expect(page.locator('#cc-name')).toContainText('Mushmop');
  // The banner comes as the Basket bursts (struggle ends about 5.9 s after the throw), not a second after it.
  const shownAt = Date.now();
  await expect(page.locator('#cc-field')).toHaveAttribute('data-banner', 'missed', { timeout: 15_000 });
  await expect(page.locator('#cc-name')).toContainText('Mushmop');
  await expect(page.locator('#cc-field')).toHaveAttribute('data-banner', '', { timeout: 5_000 });
  expect(Date.now() - shownAt).toBeGreaterThan(1_500);
  await expect(page.locator('#cc-name')).toContainText('Pinecub', { timeout: 6_000 });
});

test('A dress rehearsal test gets an answer from the page, and Critter Catch reports its colours after breaking free', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  const base = {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'rehearsal-1-critters', rehearsalId: 'rehearsal-1-critters', templatePreview: true, preview: true,
    position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch', remainingMs: 60_000, durationMs: 90_000, status: 'wild',
    critter: { number: 106, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Moss', art: 'pinecub', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  };
  const reports = async () => await page.evaluate(() => (window.__thsvSentAddOnMessages ?? []).filter((message) => (message as { kind?: string }).kind === 'addon.rehearsal')) as Array<Record<string, unknown>>;
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [] });
  await expect.poll(async () => (await reports()).filter((report) => report['phase'] === 'shown').length).toBe(1);
  expect((await reports())[0]).toMatchObject({ moduleId: 'thsv.critter-catch', rehearsalId: 'rehearsal-1-critters', host: 'browser', visible: true });
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', { ...base, throws: [{ id: 'miss', keeper: 'Dress Rehearsal', jar: 'honey', ok: false, wobbles: 1 }] });
  // The walk-in (2.4 s), the Basket's fall, beam and rocks (5 s) and the break-free (2.9 s) play in full first.
  await expect.poll(async () => (await reports()).find((report) => report['phase'] === 'check'), { timeout: 20_000 }).toMatchObject({ check: 'critter-colours', ok: true });
});

test('Critter Catch falls back to the drawn critter where the 3D films can\'t play', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.critter-catch', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.route('**/overlay/addons/critter-stage/*.webm', async (route) => await route.abort());
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/overlay/addons/thsv.critter-catch');
  await publishAddOnEvent(page, 'thsv.critter-catch', 'thsv.critter-catch.critters.update', {
    moduleId: 'thsv.critter-catch', cardKind: 'critter-catch', visible: true, spawnId: 'visit-drawn', position: 'bottom-right', size: 'medium', showKeepers: true, hint: 'Type !catch',
    remainingMs: 90_000, durationMs: 90_000, status: 'wild', throws: [],
    critter: { number: 1, name: 'Pinecub', rarity: 'common', rarityName: 'Common', type: 'Forest', art: 'pinecub', glimmer: false },
    labels: { wild: 'A wild', glimmer: 'Glimmer', caught: 'Caught!', brokeFree: 'Broke free!', ranOff: 'It ran off!', jars: { jar: 'Jar', honey: 'Honey Jar', moon: 'Moon Jar' } },
  });
  await expect(page.locator('#cc-art svg')).toHaveCount(1);
  expect(await page.locator('#cc-art svg *').count()).toBeGreaterThan(10);
  await expect(page.locator('#cc-art .prop')).toHaveCount(0);
  await expect.poll(async () => await page.locator('#cc-art').evaluate((element) => getComputedStyle(element).visibility), { timeout: 5_000 }).toBe('visible');
});

test('A vertical Punishment Countdown page sized to its window shows the whole compact card', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.streamer-punishments*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 412, height: 182 });
  await page.goto('/overlay/addons/thsv.streamer-punishments?tracker=off&overlayOrientation=vertical');
  await expect(page.locator('#status')).toHaveText('LIVE');
  for (const position of ['top-right', 'bottom-left', 'top-center']) {
    await page.evaluate((body) => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: 'thsv.streamer-punishments', topic: 'thsv.streamer-punishments.timer.update', payload: body }), { label: '10 PUSHUPS IN', badge: 'PUNISHMENT', remainingSeconds: 30, maximumSeconds: 30, running: true, live: true, remainingText: '00:00:30', variant: 'compact', size: 'small', position });
    // The saved corner doesn't push the card off a page that is sized to it.
    await expect.poll(async () => await page.locator('.timer-card').first().evaluate((element) => { const rect = element.getBoundingClientRect(); return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && rect.width > innerWidth * 0.9; })).toBe(true);
  }
});

test('Chat First on a vertical page wraps five names into columns that fit without shrinking', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.chat-first*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const now = Date.now();
  const names = ['Sloth Explorer With A Long Name', 'Canopy Friend', 'Leaf Runner', 'Moss Keeper', 'Ember Fox'];
  const entries = ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].map((platform, index) => ({ platform, platformLabel: platform, name: names[index], avatarUrl: '', count: index + 1, at: now - index * 1000 }));
  // A short wide vertical-canvas box (738x301) gets three columns; a narrow one (410x600) stacks one column.
  for (const [width, height, columns] of [[738, 301, 3], [410, 600, 1]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/overlay/addons/thsv.chat-first?overlayOrientation=vertical');
    await expect(page.locator('#status')).toHaveText('LIVE');
    await publishAddOnEvent(page, 'thsv.chat-first', 'thsv.chat-first.firsts.update', { cardKind: 'chat-first', visible: true, title: 'First in chat', layout: 'row', position: 'top-left', showCount: true, displayMode: 'stream', shownAt: now, hideAfterMs: 0, latest: 'kick', entries });
    await expect(page.locator('.chat-first-entry')).toHaveCount(5);
    await expect.poll(async () => await page.locator('#chat-first').evaluate((element) => { const box = element.getBoundingClientRect(); return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, scale: element.style.scale || '1' }; })).toEqual({ inside: true, scale: '1' });
    const lefts = await page.locator('.chat-first-entry').evaluateAll((items) => new Set(items.map((item) => Math.round(item.getBoundingClientRect().left))).size);
    expect(lefts).toBe(columns);
  }
});

test('Overlay text stays readable on a small page: no run-together, clipped or cut-off text', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const samples: Record<string, { topic: string; payload: Record<string, unknown> }> = {"thsv.scoreboard": {"topic": "scoreboard.update", "payload": {"title": "Today's stream", "position": "top-right", "money": "", "rows": [{"id": "follows", "label": "Follows", "today": 18, "platforms": [{"platform": "twitch", "value": 11}, {"platform": "youtube", "value": 4}, {"platform": "kick", "value": 3}], "record": 25, "newRecord": false}, {"id": "subs", "label": "Subs & members", "today": 6, "platforms": [{"platform": "twitch", "value": 4}, {"platform": "youtube", "value": 2}], "record": 6, "newRecord": true}, {"id": "giftedSubs", "label": "Gifted Subs", "today": 10, "platforms": [{"platform": "twitch", "value": 10}], "record": 20, "newRecord": false}, {"id": "bits", "label": "Bits", "today": 1200, "platforms": [{"platform": "twitch", "value": 1200}], "record": 3000, "newRecord": false}, {"id": "tips", "label": "Tips & Super Chats", "today": 45, "platforms": [{"platform": "tips", "value": 25}, {"platform": "youtube", "value": 20}], "record": 120, "newRecord": false}, {"id": "raids", "label": "Raids", "today": 1, "platforms": [{"platform": "twitch", "value": 1}], "record": 3, "newRecord": false}, {"id": "chatters", "label": "Chatters", "today": 52, "platforms": [{"platform": "twitch", "value": 30}, {"platform": "youtube", "value": 12}, {"platform": "kick", "value": 10}], "record": 52, "newRecord": true}], "preview": true, "templatePreview": true}}, "thsv.village-polls": {"topic": "poll.update", "payload": {"cardKind": "village-polls", "state": "open", "question": "Which cozy community activity should we choose for the next village night?", "totalVotes": 42, "openedAt": "2026-11-20T17:55:48.006Z", "closesAt": "2026-11-20T17:57:18.006Z", "winnerIndexes": [], "preview": true, "options": [{"index": 1, "label": "Community game night", "votes": 16, "percentage": 38, "platforms": {"twitch": 7, "youtube": 4, "kick": 3, "tiktok": 2}}, {"index": 2, "label": "Movie watch-along", "votes": 11, "percentage": 26, "platforms": {"twitch": 4, "youtube": 3, "kick": 2, "tiktok": 2}}, {"index": 3, "label": "Creative build challenge", "votes": 8, "percentage": 19, "platforms": {"twitch": 3, "youtube": 2, "kick": 2, "tiktok": 1}}, {"index": 4, "label": "Chill story night", "votes": 7, "percentage": 17, "platforms": {"twitch": 2, "youtube": 2, "kick": 1, "tiktok": 2}}], "durationMs": 12000, "style": {"layout": "compact", "showPercentages": true, "showVoteCounts": true, "showTimer": true, "showPlatformBreakdown": false, "transition": "slide", "backgroundColor": "#111923", "backgroundOpacity": 0.72, "accentColor": "#7ff5cc", "textColor": "#ffffff"}}}, "thsv.village-roll-call": {"topic": "card.show", "payload": {"cardKind": "village-roll-call", "mode": "preview", "headline": "Roll Call", "subtitle": "Monthly check-in leaderboard", "monthLabel": "CURRENT SEASON", "leaders": [{"rank": 1, "displayName": "Example Viewer", "count": 31}, {"rank": 2, "displayName": "CozySloth", "count": 29}, {"rank": 3, "displayName": "Early Bird", "count": 27}, {"rank": 4, "displayName": "Night Owl", "count": 24}, {"rank": 5, "displayName": "Night Wanderer", "count": 21}], "title": "VILLAGE ROLL CALL \u2022 PREVIEW", "text": "1. Example Viewer (7) \u2022 2. CozySloth (5) \u2022 3. Early Bird (4)", "durationMs": 20000, "preview": true}}};
  samples['thsv.streamer-punishments'] = { topic: 'tracker.update', payload: { visible: true, title: 'PUNISHMENTS', monthLabel: 'NOVEMBER', position: 'bottom-left', now: 'NOW: 10 PUSHUPS', rows: [{ name: 'Pushups', owed: 20, month: 140 }, { name: 'Situps', owed: 0, month: 60 }] } };
  for (const [moduleId, sample] of Object.entries(samples)) for (const [width, height] of [[420, 240], [410, 288]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/overlay/addons/${moduleId}${moduleId === 'thsv.streamer-punishments' ? '?tracker=only' : ''}`);
    await expect(page.locator('#status')).toHaveText('LIVE');
    await page.evaluate(([id, topic, payload]) => window.__thsvPublishAddOnEvent?.({ contractVersion: 'thsv-addon-overlay-v1', kind: 'addon.publish', moduleId: id, topic: `${id}.${topic}`, payload }), [moduleId, sample.topic, sample.payload] as const);
    await page.waitForTimeout(900);
    const problems = await page.evaluate(() => {
      const out: string[] = [];
      const leaves = [...document.querySelectorAll('body *')].filter((el) => { const box = el.getBoundingClientRect(); const style = getComputedStyle(el); return [...el.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? '').trim()) && box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && !el.closest('.hidden,#status'); });
      for (const el of leaves) {
        const box = el.getBoundingClientRect(); const name = el.textContent.trim().slice(0, 30);
        if (el.scrollWidth > el.clientWidth + 2) out.push(`clipped or spilling: ${name}`);
        if (box.right > innerWidth + 1 || box.bottom > innerHeight + 1 || box.left < -1 || box.top < -1) out.push(`off the page: ${name}`);
      }
      return out;
    });
    expect(problems, `${moduleId} at ${String(width)}x${String(height)}`).toEqual([]);
  }
});

test('Soundboard and Random Sound play sounds on their page, with the overlap limit and stop', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  await page.addInitScript(() => {
    const record = window as unknown as { __thsvSounds: { src: string; volume: number; paused: boolean }[] };
    record.__thsvSounds = [];
    HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) { record.__thsvSounds.push({ src: this.src, volume: this.volume, paused: false }); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function stop(this: HTMLMediaElement) { const entry = record.__thsvSounds.find((sound) => sound.src === this.src && !sound.paused); if (entry) entry.paused = true; };
  });
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.soundboard', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  // One second of silence, so each sound loads like a real file.
  const wav = Buffer.alloc(44 + 8_000); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 8_000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8_000, 24); wav.writeUInt32LE(8_000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8_000, 40); wav.fill(128, 44);
  await page.route('**/overlay/assets/*.mp3', async (route) => await route.fulfill({ contentType: 'audio/wav', body: wav }));
  await page.goto('/overlay/addons/thsv.soundboard');
  const sound = (name: string, extra: Record<string, unknown> = {}) => publishAddOnEvent(page, 'thsv.soundboard', 'thsv.soundboard.sound.play', { url: `/overlay/assets/${name.repeat(64)}.mp3`, volume: 0.4, overlap: true, maxAtOnce: 2, ...extra });
  const played = async () => await page.evaluate(() => (window as unknown as { __thsvSounds: { src: string; volume: number; paused: boolean }[] }).__thsvSounds);
  await sound('a'); await sound('b');
  await expect.poll(async () => (await played()).length).toBe(2);
  expect((await played())[0]).toMatchObject({ volume: 0.4, paused: false });
  // A third sound past "most at once" stops the oldest one.
  await sound('c');
  await expect.poll(async () => (await played()).filter((entry) => entry.paused).map((entry) => entry.src.slice(-8))).toEqual(['aaaa.mp3']);
  // Not letting sounds overlap stops everything playing first.
  await sound('d', { overlap: false });
  await expect.poll(async () => (await played()).filter((entry) => !entry.paused).map((entry) => entry.src.slice(-8))).toEqual(['dddd.mp3']);
  // Only this PC's pages or https links are played.
  await publishAddOnEvent(page, 'thsv.soundboard', 'thsv.soundboard.sound.play', { url: 'http://example.com/x.mp3' });
  await publishAddOnEvent(page, 'thsv.soundboard', 'thsv.soundboard.sound.stop', {});
  await expect.poll(async () => (await played()).filter((entry) => !entry.paused).length).toBe(0);
  expect((await played()).length).toBe(4);
  await expect(page.locator('body')).not.toContainText('mp3');
});

test('a combined page hosts several extension pages in one source and passes the streaming app signals on', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  await page.addInitScript(() => { if (window.parent === window) Object.defineProperty(window, 'obsstudio', { configurable: true, value: { pluginVersion: 'test', getCurrentScene: (callback: (scene: { name: string }) => void) => callback({ name: 'Gameplay' }) } }); });
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  const combinedHtml = (await readFile('overlays/browser/combined.html', 'utf8')).replace('__MODULES__', 'thsv.fan-crown,thsv.first-five,not a module');
  const combinedJs = await readFile('overlays/browser/combined.js', 'utf8');
  await page.route('**/overlay/combined/redemption-cards**', async (route) => await route.fulfill({ contentType: 'text/html', body: combinedHtml }));
  await page.route('**/overlay/combined.js', async (route) => await route.fulfill({ contentType: 'text/javascript', body: combinedJs }));
  await page.route('**/overlay/addons/thsv.*', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  await page.setViewportSize({ width: 700, height: 410 });
  await page.goto('/overlay/combined/redemption-cards?cardSize=compact');
  const frames = page.locator('iframe');
  await expect(frames).toHaveCount(2);
  await expect(frames.nth(0)).toHaveAttribute('src', '/overlay/addons/thsv.fan-crown?cardSize=compact');
  await expect(frames.nth(1)).toHaveAttribute('src', '/overlay/addons/thsv.first-five?cardSize=compact');
  for (const index of [0, 1]) await expect(frames.nth(index).contentFrame().locator('#status')).toHaveText('LIVE');
  const fanCrown = page.frames().find((frame) => frame.url().includes('thsv.fan-crown'));
  if (fanCrown === undefined) throw new Error('Fan Crown frame missing');
  // The frame uses the streaming app's helper from the combined page and hears its show/hide signal.
  expect(await fanCrown.evaluate(() => (window as unknown as { obsstudio?: { pluginVersion?: string } }).obsstudio?.pluginVersion)).toBe('test');
  await fanCrown.evaluate(() => { (window as unknown as { __heard?: unknown }).__heard = undefined; addEventListener('obsSourceVisibleChanged', (event) => { (window as unknown as { __heard?: unknown }).__heard = (event as CustomEvent).detail; }); });
  await page.evaluate(() => dispatchEvent(new CustomEvent('obsSourceVisibleChanged', { detail: { visible: false } })));
  await expect.poll(() => fanCrown.evaluate(() => (window as unknown as { __heard?: unknown }).__heard)).toEqual({ visible: false });
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  // Frames must stay see-through: an iframe whose colour scheme differs from the page's is painted opaque.
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('iframe') as Element).colorScheme)).toBe(await fanCrown.evaluate(() => getComputedStyle(document.documentElement).colorScheme));
  // The streaming app's custom CSS lands on the combined page; each card frame gets a copy, kept up to date.
  await page.addStyleTag({ content: '.fan-crown-name { color: rgb(1, 2, 3) !important; }' });
  await expect.poll(() => fanCrown.evaluate(() => [...document.querySelectorAll('style[data-combined-host-css]')].map((node) => node.textContent).join(''))).toContain('rgb(1, 2, 3)');
});

test('Random Clip Player shows the category cover art joined to a creator-coloured clip border, wherever it is placed', async ({ page }) => {
  await installAddOnOverlayTransport(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  const hostHtml = await readFile('overlays/browser/addon-host.html', 'utf8');
  await page.route('**/overlay/addons/thsv.random-clip-player', async (route) => await route.fulfill({ contentType: 'text/html', body: hostHtml }));
  const picture = (fill: string, label: string, width: number, height: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="${fill}"/><stop offset="1" stop-color="#111"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="50%" fill="#fff" font-family="sans-serif" font-size="${String(Math.round(height / 9))}" font-weight="800" text-anchor="middle">${label}</text></svg>`;
  await page.route('https://clips.example/poster.jpg', async (route) => await route.fulfill({ contentType: 'image/svg+xml', body: picture('#2b6cb0', 'CLIP', 1280, 720) }));
  await page.route('https://static-cdn.jtvnw.net/ttv-boxart/**', async (route) => {
    if (route.request().url().includes('/404-')) { await route.fulfill({ status: 404, body: '' }); return; }
    await route.fulfill({ contentType: 'image/svg+xml', body: picture('#d53f8c', 'GAME', 285, 380) });
  });
  await page.goto('/overlay/addons/thsv.random-clip-player');
  await page.waitForFunction(() => typeof window.__thsvPublishAddOnEvent === 'function');
  const shots = process.env.COVER_SHOTS;
  const play = async (playbackId: string, coverArt: Record<string, unknown> | undefined, frame: Record<string, unknown>): Promise<void> => {
    await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.play', {
      playbackId, stillOnly: true, posterUrl: 'https://clips.example/poster.jpg', title: 'Big Play', durationMs: 60_000, frame, ...(coverArt ? { coverArt } : {}),
    });
  };

  await play('cover-1', { url: 'https://static-cdn.jtvnw.net/ttv-boxart/509658-285x380.jpg', position: 'bottom-right', offsetX: 0, offsetY: 0, size: 30 }, { color: '#a970ff', width: 6 });
  const cover = page.locator('#media-cover');
  await expect(cover).toBeVisible();
  const shell = await page.locator('#media-shell').boundingBox();
  const art = await cover.boundingBox();
  if (!shell || !art) throw new Error('The clip or its cover art has no box.');
  // Flush in the corner, the art's outer edge is the clip border's outer edge: one frame.
  expect(Math.abs((shell.x + shell.width) - (art.x + art.width))).toBeLessThan(1.5);
  expect(Math.abs((shell.y + shell.height) - (art.y + art.height))).toBeLessThan(1.5);
  expect(art.height / shell.height).toBeGreaterThan(0.28);
  // The whole frame stays on the page, so the art is never cut off at the bottom.
  expect(shell.y + shell.height).toBeLessThanOrEqual(720);
  expect(await cover.evaluate((element) => getComputedStyle(element).borderTopColor)).toBe('rgb(169, 112, 255)');
  expect(await page.locator('#media-shell').evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('6px');
  if (shots) await page.screenshot({ path: `${shots}/cover-bottom-right.png` });

  await play('cover-2', { url: 'https://static-cdn.jtvnw.net/ttv-boxart/33214-285x380.jpg', position: 'top-left', offsetX: 6, offsetY: 10, size: 40 }, { color: '#4fd88f', width: 10 });
  await expect(cover).toBeVisible();
  const moved = await cover.boundingBox();
  const shell2 = await page.locator('#media-shell').boundingBox();
  if (!moved || !shell2) throw new Error('The moved cover art has no box.');
  expect(moved.x).toBeGreaterThan(shell2.x + 20);
  expect(moved.y).toBeGreaterThan(shell2.y + 20);
  expect(await cover.evaluate((element) => getComputedStyle(element).borderTopColor)).toBe('rgb(79, 216, 143)');
  if (shots) await page.screenshot({ path: `${shots}/cover-moved.png` });

  await play('cover-3', { url: 'https://static-cdn.jtvnw.net/ttv-boxart/33214-285x380.jpg', position: 'bottom-left', offsetX: 0, offsetY: 0, size: 30 }, { width: 0 });
  await expect(cover).toBeVisible();
  expect(await page.locator('#media-shell').evaluate((element) => getComputedStyle(element).borderTopColor)).toBe('rgba(0, 0, 0, 0)');
  if (shots) await page.screenshot({ path: `${shots}/cover-no-border.png` });

  // A category Twitch has no picture for shows nothing, and the art leaves with the clip.
  await play('cover-4', { url: 'https://static-cdn.jtvnw.net/ttv-boxart/404-285x380.jpg', position: 'bottom-right', offsetX: 0, offsetY: 0, size: 30 }, { color: '#a970ff', width: 6 });
  await expect(cover).toBeHidden();
  await publishAddOnEvent(page, 'thsv.random-clip-player', 'thsv.random-clip-player.media.stop', {});
  await expect(page.locator('#media-shell')).toBeHidden();
  await expect(cover).toBeHidden();
});
