import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test, acceptStreamBridgeDialogs } from './fixtures.js';
import { STREAMBRIDGE_VERSION } from '../../bridge/version.js';

async function unlock(page: Page): Promise<void> {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
}

test('fresh installer opens a focused guided setup without exposing advanced tools', async ({ page }) => {
  await page.goto('/wizard/?guided=1');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await expect(page.locator('#workspace')).toHaveAttribute('data-workspace-mode', 'guided');
  await expect(page.locator('#guided-setup-progress')).toHaveText(/^[2-4] of 6 complete$/u); // Evidence-based steps can finish while the fresh Bridge is still starting.
  await expect(page.locator('.workspace > nav .nav:visible')).toHaveText([
    'Start Here', 'Setup Checklist', 'Platforms', 'Streamer.bot', 'Overlays', 'Widgets', 'Extensions', 'Test & Finish', 'Lock',
  ]);
  await expect(page.getByRole('button', { name: 'Diagnostics', exact: true })).toBeHidden();

  // Evidence can tick a step on its own once per second, so a click can land just after it and untick it; retry until all six stick.
  await expect(async () => {
    for (const checkbox of await page.locator('[data-setup-step] input[type="checkbox"]:not(:disabled)').all()) {
      if (!(await checkbox.isChecked())) await checkbox.click();
    }
    await expect(page.locator('#guided-setup-progress')).toHaveText('6 of 6 complete', { timeout: 1_500 });
  }).toPass();
  await page.getByRole('button', { name: 'Finish Setup' }).click();
  await expect(page.locator('#workspace')).toHaveAttribute('data-workspace-mode', 'management');
  await expect(page.getByRole('button', { name: 'Add-ons', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Extensions', exact: true })).toBeVisible();
  await expect(page.locator('[data-view="diagnostics"]')).toHaveText('Diagnostics');
});

test('normal Wizard openings show every management page even after an older guided preference', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('thsv.streambridge.wizard.workspace-mode.v1', 'guided'));
  await unlock(page);

  await expect(page.locator('#workspace')).toHaveAttribute('data-workspace-mode', 'management');
  await expect(page.getByRole('button', { name: 'Timed Actions', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Extensions', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Viewer Foundation', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Community Analytics', exact: true })).toBeVisible();
});

test('built-in live captions expose no-import setup, full styling, and unsaved preview', async ({ page }) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Closed Captions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Closed Captions' })).toBeVisible();
  await expect(page.getByText('No Streamer.bot import is required.')).toBeVisible();
  await expect(page.getByLabel('Live-caption Source')).toHaveValue(/\/overlay\/captions$/u);
  const panel = page.locator('[data-panel="live-captions"]');
  await expect(panel.getByLabel('Enable Microphone Live Captions')).toBeVisible();
  await expect(panel.getByLabel('Accent Corrections, One per Line')).toBeHidden();
  await expect(panel.getByLabel('Use close alternate recognition phrases when an accent correction matches')).toBeChecked();
  await expect(panel.getByLabel('Mask Common Profanity in Captions')).toBeChecked();
  // Tuning (confidence, accent corrections, timing) folds under More Options.
  await panel.locator('#live-captions-form details.more-options > summary').click();
  await panel.getByLabel('Accent Corrections, One per Line').fill('hidden slot village => Hidden Sloth Village');
  await panel.getByLabel('Additional Words or Phrases to Mask').fill('heck no');
  await panel.locator('summary').filter({ hasText: '2. Text' }).click();
  await panel.locator('summary').filter({ hasText: '3. Placement' }).click();
  await panel.getByLabel('Font Size (pixels)', { exact: true }).fill('72');
  await panel.locator('select[name="backgroundMode"]').selectOption('highlight');
  expect(await panel.locator(':invalid').evaluateAll((elements) => elements.map((element) => element.getAttribute('name')))).toEqual([]);
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('#live-captions-state')).toContainText('including unsaved design changes');
  await panel.getByLabel('Accent Corrections, One per Line').fill('missing separator');
  await page.getByRole('button', { name: 'Save Captions' }).click();
  await expect(page.locator('#live-captions-state')).toHaveText('Accent correction line 1 must use heard => intended.');
});

test('diagnostics exposes the seamless operations center and its safety boundaries', async ({ page }) => {
  await page.route('**/wizard/api/operations/drift', async (route) => await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ issues: [], components: [], repairable: false }),
  }));
  await unlock(page);
  await page.getByRole('button', { name: 'Live Confidence', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Live Confidence', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rehearse' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Repair' })).toBeDisabled();
  await expect(page.locator('#operational-timeline-list')).toBeVisible();
  await expect(page.locator('#post-stream-report')).toBeVisible();
  await expect(page.locator('#operations-state')).toContainText(/Health (?:ready|needs attention).*installed-state.*redacted events retained/iu);
  await page.getByRole('button', { name: 'Troubleshooting', exact: true }).click();
  await expect(page.getByText('Log Storage', { exact: true })).toBeVisible();
  // Help under settings shows with Tips on.
  if (await page.locator('html').getAttribute('data-tips') !== 'on') await page.locator('#tips-toggle').click();
  await expect(page.getByText('Set log budgets, preview, then prune archives only.')).toBeVisible();
});

test('developer pages stay out of the sidebar until Troubleshooting turns them on', async ({ page }) => {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  const nav = page.locator('.workspace > nav');
  await expect(nav.locator('[data-view="release-readiness"]')).toBeHidden();
  await expect(nav.locator('[data-view="live-acceptance"]')).toBeHidden();
  await expect(nav.locator('[data-view="ownership"]')).toBeHidden();
  await nav.locator('[data-view="troubleshooting"]').click();
  await page.getByLabel('Show developer pages in the sidebar').check();
  await expect(nav.locator('[data-view="release-readiness"]')).toBeVisible();
  await nav.locator('[data-view="release-readiness"]').click();
  // A remembered developer page does not reopen once the pages are hidden again.
  await page.evaluate(() => { localStorage.setItem('thsv.wizard.developer-pages', 'off'); });
  await page.reload();
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters').catch(() => undefined);
  await page.getByRole('button', { name: 'Unlock' }).click().catch(() => undefined);
  await expect(page.locator('[data-panel="overview"]')).toBeVisible();
  await expect(nav.locator('[data-view="release-readiness"]')).toBeHidden();
});

test('tray reminder deep links open and focus the live-acceptance checklist', async ({ page }) => {
  await page.goto('/wizard/?view=diagnostics&focus=live-acceptance');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await expect(page.locator('[data-panel="live-acceptance"]')).toBeVisible();
  await expect(page.locator('#live-acceptance-list')).toBeVisible();
  await expect(page.locator('#live-acceptance-list select').first()).toBeFocused({ timeout: 10_000 });
  await expect(page).toHaveURL(/\/wizard\/$/u);
});

test('connection center explains a stopped Streamer.bot session and offers safe recovery', async ({ page }) => {
  const stoppedReadiness = {
    readiness: {
      status: 'not-ready', ready: false,
      adapters: [
        { name: 'twitch', state: 'connected' },
        { name: 'youtube', state: 'disabled' },
      ],
      outputs: [{ name: 'streamerbot', state: 'reconnecting', lastError: 'connect ECONNREFUSED 127.0.0.1:8081' }],
      modules: [{ moduleId: 'core.chat', status: 'healthy' }, { moduleId: 'core.alerts', status: 'healthy' }],
    },
    launcher: {
      supported: true, configured: true, executable: 'C:\\Tools\\Streamer.bot.exe', executableExists: true,
      websocketPort: 8081, state: 'stopped', message: 'Streamer.bot is configured but its WebSocket server is not currently listening.', optionalApps: {},
    },
    configuration: { state: 'active', restartRequired: false, activatedAt: '2026-08-18T12:00:00.000Z' },
  };
  await page.route('**/wizard/api/readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(stoppedReadiness) }));
  await page.route('**/wizard/api/preflight', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...stoppedReadiness, ready: false, obsInventory: { configured: false, ready: true, sources: [], discovered: [], reconciliations: [] } }) }));
  await unlock(page);

  await expect(page.locator('#connection-center-badge')).toHaveText('Streamer.bot offline');
  await expect(page.locator('#connection-center-summary')).toHaveText('StreamBridge is running, but Streamer.bot delivery is disconnected.');
  await expect(page.locator('#connection-streamerbot-detail')).toContainText('port 8081');
  await expect(page.getByRole('button', { name: 'Start Streamer.bot', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open Settings' }).click();
  await expect(page.locator('[data-panel="streamerbot"]')).toBeVisible();
});

test('direct scene profiles stay secret and identify native versus fallback tests', async ({ page }) => {
  const profile = { id: '11111111-1111-4111-8111-111111111111', name: 'OBS Portrait', provider: 'obs', url: 'ws://127.0.0.1:4456', enabled: true, hasCredential: true, credentialVerifiedAt: '2026-08-25T12:00:00.000Z', rotationReminderDays: 90, credentialReminderDue: false, latencyWarningMs: 1500 };
  await page.route('**/wizard/api/broadcast-connections/discover', async (route) => { const input = route.request().postDataJSON() as { provider?: string; port?: number }; const custom = input.port !== undefined; await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mutationFree: true, scope: custom ? 'single-explicit-loopback-port' : 'documented-loopback-defaults-only', candidates: [{ provider: input.provider ?? 'obs', url: custom ? `ws://127.0.0.1:${String(input.port)}` : 'ws://127.0.0.1:4455', listening: true, profileConfigured: false, application: { configured: true, running: true, processId: 44 } }] }) }); });
  await page.route('**/wizard/api/broadcast-connections/acceptance', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mutationFree: true, results: [{ provider: 'obs', outcome: 'passed', executable: 'obs64.exe', processId: 44, latencyMs: 12, message: 'Direct OBS WebSocket connected.' }, { provider: 'meld', outcome: 'not-installed', message: 'Meld is not selected.' }], history: { receiptCount: 2, comparison: { regressions: [], summary: 'No installed-app acceptance regressions detected.' } } }) }));
  await page.route('**/wizard/api/broadcast-connections/import/validate', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ valid: true, connections: [{ id: profile.id, name: profile.name, provider: profile.provider, url: profile.url, enabled: true, credentialRequired: true, credentialStatus: 'reentry-required' }] }) }));
  await page.route('**/wizard/api/broadcast-connections/import', async (route) => {
    const body = route.request().postDataJSON() as { credentials?: Record<string, string> };
    expect(body.credentials?.[profile.id]).toBe('replacement-secret');
    return await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ supported: true, credentialProtection: 'windows-dpapi-current-user', connections: [profile], runtime: { subscriptionsActive: true, attention: { level: 'ready' }, connections: [{ ...profile, state: 'connected' }], events: [] } }) });
  });
  await page.route('**/wizard/api/broadcast-connections', async (route) => {
    if (route.request().url().endsWith('/export')) return await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ format: 'thsv-broadcast-connections-metadata-v1', exportedAt: '2026-08-25T12:00:00.000Z', connections: [{ ...profile, credentialRequired: true }] }) });
    if (route.request().method() === 'GET') return await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ supported: true, credentialProtection: 'windows-dpapi-current-user', connections: [profile], runtime: { subscriptionsActive: true, connections: [{ ...profile, state: 'connected', reconnectCount: 0, lastLatencyMs: 18 }], events: [{ timestamp: '2026-08-25T12:00:00.000Z', connectionId: profile.id, connectionName: profile.name, provider: 'obs', type: 'connected', latencyMs: 18, sceneCount: 4 }] } }) });
    return await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ supported: true, credentialProtection: 'windows-dpapi-current-user', connections: [profile], runtime: { subscriptionsActive: true, connections: [{ ...profile, state: 'connected' }], events: [] } }) });
  });
  await page.route('**/wizard/api/broadcast-connections/test', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ available: true, transport: 'direct-websocket', message: 'Direct OBS WebSocket connected and returned 4 scene(s).' }) }));
  await page.route('**/wizard/api/broadcast-connections/export', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ format: 'thsv-broadcast-connections-metadata-v1', exportedAt: '2026-08-25T12:00:00.000Z', secretPolicy: 'Credentials are never exported.', connections: [{ id: profile.id, name: profile.name, provider: profile.provider, url: profile.url, enabled: true, credentialRequired: true }] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Scene Connections', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Connections', exact: true })).toBeVisible();
  await expect(page.locator('#direct-provider-guidance')).toContainText('Tools → WebSocket Server Settings');
  // The form follows the chosen app: SprigCast pairs instead of taking a password, and switching clears a typed one.
  await page.route('**/wizard/api/broadcast-connections/sprigcast-address', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ found: true, url: 'ws://127.0.0.1:4456/sprigcast' }) }));
  const directForm = page.locator('#direct-connection-form');
  await directForm.locator('input[name="credential"]').fill('typed-for-obs');
  await directForm.locator('select[name="provider"]').selectOption('sprigcast');
  await expect(directForm.locator('input[name="name"]')).toHaveAttribute('placeholder', 'SprigCast main');
  await expect(directForm.locator('input[name="url"]')).toHaveValue('ws://127.0.0.1:4456/sprigcast');
  await expect(directForm.locator('input[name="credential"]')).toBeHidden();
  await expect(directForm.locator('input[name="pairingCode"]')).toBeVisible();
  await directForm.locator('select[name="provider"]').selectOption('meld');
  await expect(directForm.locator('input[name="url"]')).toHaveValue('ws://127.0.0.1:13376');
  await expect(directForm.locator('input[name="credential"]')).toHaveValue('');
  await expect(directForm).toContainText('Meld normally does not need one.');
  await directForm.locator('select[name="provider"]').selectOption('obs');
  await expect(directForm).toContainText('Copy it from OBS');
  await expect(directForm.locator('input[name="pairingCode"]')).toBeHidden();
  await expect(page.locator('#direct-connection-list')).toContainText('credential verified');
  await expect(page.locator('#direct-connection-list')).not.toContainText(/password|token-value/iu);
  await expect(page.locator('#direct-connection-events')).toContainText('18 ms');
  // Discovery, checks and backups are folded into their own labelled sections.
  // Discovery, checks and backups sit together under one Advanced fold.
  await page.locator('details.connection-tools > summary').click();
  await page.locator('[data-disclosure-key="panel:streamerbot:find"] > summary').click();
  await page.getByRole('button', { name: 'Find Apps' }).click();
  await expect(page.locator('#direct-connection-discovery')).toContainText('exact configured process PID 44');
  await page.getByRole('button', { name: 'Prefill only' }).click();
  await expect(page.locator('#direct-connection-form input[name="url"]')).toHaveValue('ws://127.0.0.1:4455');
  await page.locator('#custom-direct-discovery-form input[name="port"]').fill('4457');
  await page.getByRole('button', { name: 'Check Port' }).click();
  await expect(page.locator('#direct-connection-discovery')).toContainText('ws://127.0.0.1:4457');
  await page.getByRole('button', { name: 'Test Apps' }).click();
  await expect(page.locator('#broadcast-vendor-acceptance')).toContainText('obs64.exe · PID 44');
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(page.locator('#direct-connections-state')).toContainText('Native direct connection');
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#direct-connection-form input[name="credential"]')).toHaveValue('');
  await expect(page.locator('#direct-connection-form select[name="rotationReminderDays"]')).toHaveValue('90');
  await expect(page.locator('#direct-connection-form input[name="latencyWarningMs"]')).toHaveValue('1500');
  await page.locator('[data-disclosure-key="panel:streamerbot:backup"] > summary').click(); const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export Profiles' }).click(); const download = await downloadPromise; const exported = await readFile(await download.path(), 'utf8'); expect(exported).toContain('thsv-broadcast-connections-metadata-v1'); expect(exported).not.toContain('token-value'); expect(exported).not.toContain('never-plain');
  await page.locator('#direct-connections-import-file').setInputFiles({ name: 'connections.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
  await expect(page.locator('#direct-connections-import-form')).toBeVisible();
  await page.locator(`[data-import-credential="${profile.id}"]`).fill('replacement-secret');
  await page.locator('#direct-connections-import-form input[name="approvedByCreator"]').check();
  await page.getByRole('button', { name: 'Protect and Import Profiles' }).click();
  await expect(page.locator('#direct-connections-import-form')).toBeHidden();
});

test('overlay setup assistant gives host-specific sources and remembers checked layers', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await unlock(page);
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();

  await expect(page.locator('#overlay-setup-assistant')).toBeVisible();
  await expect(page.locator('#widget-source-checklist [data-overlay-source="core-chat"]')).toContainText('500 × 900');
  await expect(page.locator('#overlay-source-checklist [data-overlay-source="core-chat"]')).toHaveCount(0);
  await expect(page.locator('[data-panel="overlay-widgets"] .emote-wall-builder')).toHaveCount(0);
  await expect(page.locator('[data-panel="stream-widgets"] .emote-wall-builder')).toHaveCount(1);
  await expect(page.locator('[data-panel="stream-widgets"] .viewer-counter-builder')).toHaveCount(1);
  await expect(page.locator('#overlay-source-checklist [data-overlay-source="core-alerts"]')).toContainText('1920 × 1080');
  await expect(page.locator('#overlay-source-core-chat')).toHaveValue(/\/overlay\/chat$/u);
  await expect(page.locator('#overlay-source-core-alerts')).toHaveValue(/\/overlay\/alerts$/u);
  await expect(page.locator('#overlay-setup-state')).toContainText('Sources stay clear until something happens');
  const sourceCount = await page.locator('#overlay-source-checklist [data-overlay-source]').count();
  expect(sourceCount).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#overlay-setup-progress')).toHaveText(`0 of ${String(sourceCount)} checked`);
  const cards = page.locator('#overlay-source-checklist .overlay-card');
  await expect(cards.first().getByRole('button', { name: 'Test' })).toBeVisible();
  await expect(cards.first().getByRole('button', { name: 'Customize' })).toBeVisible();
  const cardSizes = await cards.evaluateAll((items) => items.map((item) => `${String(Math.round(item.getBoundingClientRect().width))}x${String(Math.round(item.getBoundingClientRect().height))}`));
  expect(new Set(cardSizes).size).toBe(1);

  // Add all, starter scenes and Save power work in OBS and SprigCast (with blooms), and the pick is the same one Extensions use.
  await page.locator('#overlay-host').selectOption('sprigcast');
  await expect(page.locator('.overlay-add-all')).toBeVisible();
  await expect(page.locator('#overlay-add-all-obs')).toHaveText('Add All to SprigCast');
  await expect(page.locator('#overlay-starter-scenes-hint')).toContainText('Ending SprigCast blooms');
  await expect(page.locator('#overlay-save-power-obs')).toHaveText('Save Power');
  await page.locator('#overlay-host').selectOption('meld');
  await expect(page.locator('#overlay-host-instructions')).toContainText('add a Browser layer');
  await expect(page.locator('.overlay-add-all')).toBeHidden();
  await expect.poll(async () => await page.evaluate('state.streamingApp?.app')).toBe('meld');
  await page.locator('[data-overlay-source="core-alerts"] [data-overlay-verified]').check();
  await expect(page.locator('#overlay-setup-progress')).toHaveText(`1 of ${String(sourceCount)} checked`);

  await page.reload();
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Chat Overlay', exact: true }).click();
  await expect(page.locator('#overlay-host')).toHaveValue('meld');
  await expect(page.locator('[data-overlay-source="core-alerts"] [data-overlay-verified]')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('pre-stream check requires healthy local evidence and an automatically verified trigger contract', async ({ page }) => {
  let inspectionCalls = 0;
  let triggersReady = false;
  let speakerRunning = false;
  await page.route('**/wizard/api/preflight', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    ready: speakerRunning,
    readiness: {
      status: 'ready', ready: true,
      adapters: [{ name: 'twitch', state: 'connected' }, { name: 'youtube', state: 'disabled' }],
      outputs: [{ name: 'streamerbot', state: 'connected' }],
      modules: [{ moduleId: 'core.chat', status: 'healthy' }, { moduleId: 'core.alerts', status: 'healthy' }],
    },
    launcher: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: {} },
    launcherPreflight: { ready: true, checks: [] }, broadcastAutomation: {}, obsInventory: { configured: false, ready: true, sources: [], discovered: [], reconciliations: [] },
    compatibilityFeed: { state: 'verified-cache', available: true, provenanceVerified: true, tag: 'streamerbot-compat-1.1.0-alpha.4', digest: 'a'.repeat(64), installed: ['1.1.0-alpha.4'], expiryState: 'warning', daysRemaining: 6, warning: 'Verified compatibility data expires in 6 days. Connect before then to refresh it.' },
    logLifecycle: { available: true, state: 'critical', totalBytes: 30, budgetBytes: 100, usagePercent: 30, fileCount: 3, compressedCount: 1, storage: { active: { bytes: 25, budgetBytes: 25, usagePercent: 100, state: 'critical', fileCount: 2 }, archive: { bytes: 5, budgetBytes: 75, usagePercent: 7, state: 'healthy', fileCount: 1 } } },
    speakerBotReadiness: { required: true, ready: speakerRunning, configured: true, enabled: true, running: speakerRunning, modules: ['thsv.voice-relay'], detail: speakerRunning ? 'Speaker.bot is running for every enabled voice feature.' : 'An enabled voice feature requires Speaker.bot to be running.' },
  }) }));
  await page.route('**/wizard/api/streamerbot-launcher/start-all', async (route) => { speakerRunning = true; await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ output: 'Required tools started.', warnings: [], status: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: { speakerbot: { configured: true, enabled: true, running: true } } } }) }); });
  await page.route('**/wizard/api/readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    readiness: {
      status: 'ready', ready: true,
      adapters: [{ name: 'twitch', state: 'connected' }, { name: 'youtube', state: 'disabled' }],
      outputs: [{ name: 'streamerbot', state: 'connected' }],
      modules: [{ moduleId: 'core.chat', status: 'healthy' }, { moduleId: 'core.alerts', status: 'healthy' }],
    },
    launcher: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: {} },
  }) }));
  await page.route('**/wizard/api/inspect', async (route) => {
    inspectionCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      available: true, inspectedAt: '2026-08-18T12:00:00.000Z', requests: [{ method: 'GetActions' }, { method: 'GetCommands' }], actions: [], commands: [],
    }) });
  });
  await page.route('**/wizard/api/streamerbot/triggers', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    available: true, ready: triggersReady, canSave: !triggersReady, streamerBotVersion: '1.0.7', supportedStreamerBotVersion: '1.0.7', versionCompatible: true,
    actions: [], issues: { missingActions: [], disabledActions: [], missingTriggers: triggersReady ? [] : [{ actionName: 'THSV Twitch - Intake', type: 133 }], duplicateEnabledTriggers: [] },
    repairPlan: triggersReady ? { repairable: true, total: 0 } : { repairable: true, total: 1, created: 1, reenabled: 0, disabledDuplicates: 0, enabledActions: 0 },
    connectionExplanation: triggersReady ? 'All supported trigger contracts are installed once and enabled.' : 'One supported trigger is missing.',
    versionAliases: { aliases: {}, unavailable: {} }, moduleState: [], activity: {},
  }) }));
  await unlock(page);
  await expect.poll(() => inspectionCalls).toBe(1);
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Diagnostics', exact: true })).toBeVisible();
  const grid = page.locator('#pre-stream-grid');
  await expect(page.locator('#pre-stream-title')).toHaveText('Needs Attention');
  await expect(page.locator('#pre-stream-count')).toHaveText(/^\d+ of 17 checks passed$/u);
  await expect(page.locator('#pre-stream-badge')).toHaveText('2 steps left');
  // Only problems are listed up front, each with one fix button; passed checks wait in a closed fold.
  const attention = grid.locator('.ready-attention > .ready-row');
  await expect(attention.filter({ hasText: 'Speaker.bot voice delivery' })).toHaveCount(1);
  await expect(attention.filter({ hasText: 'Import and triggers verified' })).toHaveCount(1);
  await expect(attention.filter({ hasText: 'Log storage budget' })).toContainText('Active 25 B of 25 B · archives 5 B of 75 B.');
  await expect(grid.locator('progress[aria-label="Highest log storage lane 100 percent used"]')).toBeVisible();
  for (const row of await attention.all()) expect(await row.locator('button').count()).toBeLessThanOrEqual(1);
  const passedFold = grid.locator('details.ready-passed');
  await expect(passedFold).not.toHaveAttribute('open', '');
  await expect(passedFold.locator('summary')).toHaveText(/^Passed Checks \(\d+\)$/u);
  await expect(grid.locator('.ready-passed-list .ready-row').filter({ hasText: 'Streamer.bot inspection' })).toContainText('2 read-only inspection requests completed.');
  await passedFold.locator('summary').click();
  for (const group of ['Bridge & Streamer.bot', 'Platforms', 'Features', 'OBS & scenes']) await expect(passedFold.locator('h5', { hasText: group })).toBeVisible();
  await expect(passedFold).toContainText('Add-on action grants');
  await expect(passedFold).toContainText('Signed Streamer.bot compatibility data');
  await expect(passedFold).toContainText('expires in 6 days');
  await expect(passedFold).toContainText('Critical overlay connections');
  await expect(passedFold).toContainText('Timed-action schedule canary');
  await expect(passedFold).toContainText('Configured broadcast scenes');
  await page.getByRole('button', { name: 'Start required tools' }).click();
  await expect(passedFold).toContainText('Speaker.bot is running for every enabled voice feature.');
  await expect(page.locator('#pre-stream-badge')).toHaveText('1 step left');

  await expect(page.getByLabel(/Streamer\.bot import verified/u)).not.toBeChecked();
  await expect(page.getByLabel(/Streamer\.bot import verified/u)).toBeDisabled();
  triggersReady = true;
  await page.getByRole('button', { name: 'Run Check', exact: true }).click();
  await expect(page.locator('#pre-stream-title')).toHaveText('Ready to stream');
  await expect(page.locator('#pre-stream-badge')).toHaveText('All set');
  await expect(page.getByLabel(/Streamer\.bot import verified/u)).toBeChecked();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page.locator('[data-setup-step="test"] input')).toBeChecked();
});

test('diagnostics explains periodic acceptance, OBS reconciliation, and report regressions', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  let reminders = { notificationsSnoozed: false } as { notificationsSnoozed: boolean; snoozedUntil?: string };
  const obsInventory = { configured: true, ready: false, requiredCount: 1, readyRequiredCount: 0, sources: [{ id: 'alerts-main', label: 'Alerts', scene: 'Old Live', surface: '/overlay/alerts:alerts', minimumCount: 1, required: true, visibleCount: 0, ready: false }], discovered: [], reconciliations: [{ sourceId: 'alerts-main', label: 'Alerts', reason: 'Detected the same StreamBridge surface in scene “Live”.', suggested: { scene: 'Live', surface: '/overlay/alerts:alerts', connectedCount: 1, visibleCount: 1 } }] };
  await page.route('**/wizard/api/readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ readiness: { status: 'ready', ready: true, adapters: [], outputs: [], modules: [] }, launcher: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: {} }, provenance: { version: '4.0.1', installation: 'verified-portable-release' }, obsInventory }) }));
  await page.route('**/wizard/api/preflight', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ready: false, readiness: { status: 'ready', ready: true, adapters: [], outputs: [], modules: [] }, launcher: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: {} }, provenance: { version: '4.0.1', installation: 'verified-portable-release' }, obsInventory }) }));
  await page.route('**/wizard/api/obs-source-inventory', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(obsInventory) }));
    await page.route('**/wizard/api/live-acceptance', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ checks: [{ id: 'bridge-startup', label: 'Bridge startup and recovery', guidance: 'Confirm recovery.', requiresGenuineEvent: false, recheckAfterDays: 90 }, { id: 'provider-reconnect', label: 'Provider reconnect', guidance: 'Confirm reconnect.', requiresGenuineEvent: false, recheckAfterDays: 90 }], evidence: [], reminders, audit: [{ id: 'audit-1', checkId: 'bridge-startup', kind: 'binding-migrated', recordedAt: '2026-08-21T00:00:00.000Z', changes: ['Legacy acceptance binding migrated to scoped content fingerprints.'] }], confirmations: { 'bridge-startup': { checkId: 'bridge-startup', status: 'due', due: true, dueAt: '2026-08-20T00:00:00.000Z', dueReason: 'Periodic live acceptance is due after 90 days.', note: 'Passed.', confirmedAt: '2026-05-22T00:00:00.000Z' }, 'provider-reconnect': { checkId: 'provider-reconnect', status: 'accepted', dueSoon: true, dueAt: '2026-08-30T00:00:00.000Z', dueSoonReason: 'Periodic live acceptance is due within 14 days.', note: 'Passed.', confirmedAt: '2026-06-01T00:00:00.000Z' } } }) }));
  await page.route('**/wizard/api/live-acceptance/reminders', async (route) => { const body = route.request().postDataJSON() as { action: string; hours?: number }; reminders = body.action === 'resume' ? { notificationsSnoozed: false } : { notificationsSnoozed: true, snoozedUntil: '2026-08-22T00:00:00.000Z' }; await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reminders) }); });
  await page.route('**/wizard/api/pre-stream-report', async (route) => await route.fulfill({ contentType: 'application/json', headers: { 'content-disposition': 'attachment; filename="THSV-StreamBridge-pre-stream-test.json"' }, body: JSON.stringify({ schemaVersion: 1, generatedAt: '2026-08-21T00:00:00.000Z', build: { version: '4.0.2' }, readiness: { ready: true } }) }));
  await page.route('**/wizard/api/pre-stream-report/compare', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ changed: true, regressions: 1, improvements: 0, unchanged: false, summary: '1 regression requires attention.', changes: [{ label: 'Bridge readiness', before: 'true', after: 'false', severity: 'regression' }] }) }));
  await unlock(page);
  await expect(page.locator('#overview-acceptance')).toContainText('2 live checks need attention');
  await expect(page.locator('#overview-acceptance')).toContainText('1 due, 1 due soon');
  await page.getByRole('button', { name: 'Live Acceptance', exact: true }).click();
    await expect(page.locator('#live-acceptance-list')).toContainText('Periodic recheck due');
    await expect(page.locator('#live-acceptance-list')).toContainText('Recheck due soon');
  await expect(page.locator('#live-acceptance-audit')).toContainText('binding migrated');
  await page.getByRole('button', { name: 'Snooze 1h' }).click();
  await expect(page.locator('#live-acceptance-reminder-state')).toContainText('Snoozed until');
  await page.getByRole('button', { name: 'Resume Reminders' }).click();
  await expect(page.locator('#live-acceptance-reminder-state')).toHaveText('Notifications are active.');
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  await page.getByText('Expected Sources', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use detected replacement' })).toBeVisible();
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await expect(page.locator('[data-panel="diagnostics"] .ready-reports')).not.toHaveAttribute('open', '');
  await page.getByText('Reports', { exact: true }).click();
  await page.locator('#pre-stream-baseline-file').setInputFiles({ name: 'earlier.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 1 })) });
  await expect(page.locator('#pre-stream-comparison')).toContainText('1 regression requires attention.');
  await expect(page.locator('#pre-stream-comparison')).toContainText('Bridge readiness');
  await page.getByLabel('Keep up to five sanitized reports in this browser').check();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Report' }).click();
  await downloadPromise;
  await expect(page.locator('#pre-stream-history')).toContainText('StreamBridge 4.0.2');
  await page.getByRole('button', { name: 'Compare now' }).click();
  await expect(page.locator('#pre-stream-comparison')).toContainText('baseline remains in optional local browser history');
});

test('local report history shows the newest three and folds the rest under Show older', async ({ page }) => {
  const reports = Array.from({ length: 8 }, (_, index) => ({ savedAt: new Date(Date.UTC(2026, 9, 20 - index, 18)).toISOString(), report: { schemaVersion: 1, build: { version: `4.1.${String(30 - index)}` }, readiness: { ready: index % 2 === 0 } } }));
  await page.addInitScript((items) => {
    localStorage.setItem('thsv.streambridge.wizard.pre-stream-history-enabled.v1', 'true');
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('thsv.streambridge.wizard.pre-stream-history.v1', JSON.stringify(items)); sessionStorage.setItem('seeded', '1'); }
  }, reports);
  await unlock(page);
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await page.getByText('Reports', { exact: true }).click();
  const history = page.locator('#pre-stream-history');
  // The stored history is capped at five; three show as one-line rows and two wait under Show older.
  await expect(history.locator(':scope > .ready-history-list > .ready-history-row')).toHaveCount(3);
  await expect(history.locator(':scope > .ready-history-list')).toContainText('StreamBridge 4.1.30');
  await expect(history.locator('details.ready-more > summary')).toHaveText('Show older (2)');
  await expect(history.locator('details.ready-more .ready-history-row')).toHaveCount(2);
  await expect(history.locator('details.ready-more')).not.toHaveAttribute('open', '');
  await expect(history).not.toContainText('4.1.25');
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('thsv.streambridge.wizard.pre-stream-history.v1') ?? '[]') as unknown[]).length)).toBe(5);
  await history.locator('details.ready-more > summary').click();
  await expect(history.locator('details.ready-more .ready-history-row').last()).toContainText('StreamBridge 4.1.26');
});

test('the overlay check lives on Overlays with numbered setup steps', async ({ page }) => {
  await page.route('**/wizard/api/overlay-layout', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ available: true, warningCount: 1, canvas: { width: 1920, height: 1080 }, scenes: [
    { name: 'Live', warnings: [{ sources: ['StreamBridge Alerts', 'Camera'], detail: 'StreamBridge Alerts covers Camera.', fix: 'Move one of them.' }], boxes: [{ name: 'Camera', role: 'camera', x: 1400, y: 700, width: 480, height: 340 }, { name: 'StreamBridge Alerts', role: 'overlay', x: 1300, y: 600, width: 600, height: 300 }] },
    { name: 'Break', warnings: [], boxes: [{ name: 'StreamBridge Chat', role: 'overlay', x: 40, y: 200, width: 500, height: 800 }] },
  ] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await expect(page.locator('[data-panel="diagnostics"]')).not.toContainText('Do your overlays overlap?');
  await expect(page.locator('[data-panel="diagnostics"] #check-overlay-layout')).toHaveCount(0);

  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  const panel = page.locator('[data-panel="overlay-widgets"]');
  await expect(panel.locator('.overlay-flow > .overlay-flow-step :is(.overlay-flow-body > h4, .overlay-check-head h4)')).toHaveText(['Streaming App', 'Add Overlays', 'Overlap Check']);
  await expect(panel.locator('.page-sections')).toHaveCount(0);
  await expect(panel.getByText('Expected Sources', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Check Layout' }).click();
  await expect(page.locator('#overlay-layout-summary')).toHaveText('1 overlap found in 1 scene(s).');
  await expect(page.locator('#overlay-layout-summary')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('#overlay-layout-results .layout-scene.has-warning')).toContainText('StreamBridge Alerts covers Camera.');
  await expect(page.locator('#overlay-layout-results .layout-scene')).toHaveCount(2);
});

test('guided Overlays opens the overlay setup steps and ticking every source completes the step', async ({ page }) => {
  await page.goto('/wizard/?guided=1');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#workspace')).toHaveAttribute('data-workspace-mode', 'guided');
  await expect(page.locator('[data-setup-step="overlays"] input')).not.toBeChecked();
  await page.locator('[data-setup-step="overlays"]').getByRole('button', { name: 'Set Up Overlays' }).click();
  await expect(page.locator('[data-panel="overlay-widgets"]')).toBeVisible();
  await expect(page.locator('[data-view="overlay-widgets"]')).toHaveText('Overlays');
  await expect(page.locator('#overlay-source-checklist [data-overlay-source]').first()).toBeVisible();
  for (const checkbox of await page.locator('#overlay-source-checklist [data-overlay-verified]').all()) await checkbox.check();
  await page.getByRole('button', { name: 'Open Widgets' }).click();
  for (const checkbox of await page.locator('#widget-source-checklist [data-overlay-verified]').all()) await checkbox.check();
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  await expect(page.locator('[data-overlay-step="sources"]')).toHaveClass(/is-done/u);
  await page.getByRole('button', { name: 'Start Here', exact: true }).click();
  await expect(page.locator('[data-setup-step="overlays"] input')).toBeChecked();
});

test('wizard uses the wide canvas, keeps cards aligned, and confirms local controls', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await unlock(page);
  const shell = await page.locator('.shell').boundingBox();
  const content = await page.locator('.content').boundingBox();
  expect(shell?.width ?? 0).toBeGreaterThan(1840);
  expect(content?.width ?? 0).toBeGreaterThan(1540);

  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect(page.locator('[data-panel="addons"] .broadcast-app-card')).toHaveCount(4);
  const cardHeights = await page.locator('[data-panel="addons"] .broadcast-app-card').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().height));
  expect(new Set(cardHeights.map((height) => Math.round(height))).size).toBe(1);

  await page.getByRole('button', { name: 'Commands', exact: true }).click();
  await page.getByRole('button', { name: 'Expand All' }).click();
  await expect(page.locator('#wizard-feedback')).toContainText('Expand All applied in this page.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('every sidebar destination opens exactly one matching Wizard panel', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  await unlock(page);
  const destinations = [
    ['Overview', 'overview', 'Start Here'],
    ['Setup Checklist', 'setup-checklist', 'Setup Checklist'],
    ['Platforms', 'platforms', 'Platforms'],
    ['Streamer.bot', 'streamerbot', 'Streamer.bot Connection'],
    ['Commands', 'command-sync', 'Commands'],
    ['Timed Actions', 'timed-actions', 'Timed Actions'],
    ['Chat Overlay', 'chat-overlay', 'Chat Overlay'],
    ['Alerts', 'alerts', 'Alerts'],
    ['Viewer Foundation', 'viewer-foundation', 'Viewer Foundation'],
    ['Community Analytics', 'community-analytics', 'Community Analytics'],
    ['All Extensions', 'addons', 'Extensions'],
    ['Blockers', 'blockers', 'Blockers'],
    ['Ownership', 'ownership', 'Ownership Registry'],
    ['Release Readiness', 'release-readiness', 'Release Readiness'],
    ['Overlays', 'overlay-widgets', 'Overlays'],
    ['Widgets', 'stream-widgets', 'Widgets'],
    ['Diagnostics', 'diagnostics', 'Diagnostics'],
  ] as const;

  for (const [label, panel, heading] of destinations) {
    const navigation = page.locator(`[data-view="${panel}"]`);
    await expect(navigation).toHaveText(label);
    await expect(navigation).toBeEnabled();
    await navigation.click();
    await expect(navigation).toHaveClass(/active/u);
    await expect(page.locator(`[data-panel="${panel}"]`)).toBeVisible();
    await expect(page.locator(`[data-panel="${panel}"] h2`)).toHaveText(heading);
    await expect(page.locator('[data-panel]:not(.hidden)')).toHaveCount(1);
  }
});

test('release readiness combines lifecycle, PR checks, post-release evidence, and protected approvals without publishing', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  await page.route('**/wizard/api/release-readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '4.0.3', checkedAt: '2026-08-20T12:00:00.000Z', githubStatusSource: 'cache', usingCachedGitHubStatus: true, githubApi: { available: true, source: 'cache', cacheAgeMinutes: 45, stale: false, rateLimitAvailable: true, limit: 60, remaining: 41, resetAt: '2026-08-20T13:00:00.000Z' }, localLifecycle: { currentTag: 'v4.0.3', previousTag: 'v4.0.2', previousChecksumVerified: true, previousProvenanceVerified: true, creatorDataPreserved: true, encryptedRecoveryBundleVerified: true }, pullRequest: { available: false, message: 'Refresh GitHub Status to inspect the open release-candidate PR.' }, checks: [], canaries: [], repositoryProtection: { available: false, message: 'Refresh GitHub Status to audit repository controls.' }, releaseHandoff: { tag: 'v4.0.3', exactMainReady: false, instructions: 'Merge and refresh.' }, postReleaseSmoke: { available: false, message: 'Post-release verification begins automatically after publication.' }, summary: { lifecycleReady: true, checksGreen: false, canariesFresh: false, postReleaseVerified: false, repositoryProtectionsReady: false, readyForCreatorReview: false }, remainingCreatorApprovals: ['Review and merge the pull request.', 'Approve the protected streambridge-tag environment deployment.', 'Approve the protected streambridge-release environment deployment.'] }) }));
  await page.route('**/wizard/api/release-readiness/refresh', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '4.0.3', checkedAt: '2026-08-21T12:00:00.000Z', githubStatusSource: 'live', usingCachedGitHubStatus: false, githubApi: { available: true, source: 'live', cacheAgeMinutes: 0, stale: false, rateLimitAvailable: true, limit: 60, remaining: 39, resetAt: '2026-08-21T13:00:00.000Z' }, localLifecycle: { currentTag: 'v4.0.3', previousTag: 'v4.0.2', previousChecksumVerified: true, previousProvenanceVerified: true, creatorDataPreserved: true, encryptedRecoveryBundleVerified: true }, pullRequest: { available: true, number: 9, title: 'Prepare StreamBridge 4.0.3', url: 'https://github.com/surakage/THSV-StreamBridge/pull/9', branch: 'codex/release-4.0.3-seamless', sha: 'a'.repeat(40) }, checks: [{ name: 'windows', status: 'completed', conclusion: 'success' }], canaries: [{ name: 'Public release attestation canary', schedule: 'daily', latestConclusion: 'success', lastSuccessAt: '2026-08-21T11:00:00.000Z', ageHours: 1, fresh: true, incident: { state: 'recovered', failureCount: 2, durationHours: 3 }, recentRuns: [{ id: 44, conclusion: 'success', completedAt: '2026-08-21T11:00:00.000Z' }] }], repositoryProtection: { available: true, mainProtected: true, immutableReleases: true, immutableEnforcedByOwner: false, activeRulesetCount: 1, rulesetsUrl: 'https://github.com/surakage/THSV-StreamBridge/settings/rules', immutableReleasesUrl: 'https://github.com/surakage/THSV-StreamBridge/settings/releases' }, releaseHandoff: { tag: 'v4.0.3', candidateSha: 'a'.repeat(40), expectedMainSha: 'a'.repeat(40), exactMainReady: true, instructions: 'Copy exact inputs.', tagWorkflowUrl: 'https://github.com/surakage/THSV-StreamBridge/actions/workflows/prepare-release-tag.yml', commitUrl: `https://github.com/surakage/THSV-StreamBridge/commit/${'a'.repeat(40)}` }, postReleaseSmoke: { available: true, tag: 'v4.0.3', previousTag: 'v4.0.2', conclusion: 'success', reinstall: '4.0.3', rollbackProtectionVerified: true, creatorDataPreserved: true, url: 'https://github.com/surakage/THSV-StreamBridge/actions/runs/91', evidenceUrl: 'https://github.com/surakage/THSV-StreamBridge/actions/runs/91#artifacts' }, summary: { lifecycleReady: true, checksGreen: true, canariesFresh: true, postReleaseVerified: true, repositoryProtectionsReady: true, readyForCreatorReview: true }, remainingCreatorApprovals: ['Review and merge the pull request.', 'Approve the protected streambridge-tag environment deployment.', 'Approve the protected streambridge-release environment deployment.'] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Release Readiness', exact: true }).click();
  await expect(page.locator('#release-readiness-summary')).toContainText('Needs review');
  await expect(page.locator('#release-readiness-state')).toContainText('last successful GitHub status');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#release-readiness-checks')).toContainText('PR #9');
  await expect(page.locator('#release-readiness-summary')).toContainText('Ready for creator');
  await expect(page.locator('#release-readiness-summary')).toContainText('Verified');
  await expect(page.locator('#release-readiness-summary')).toContainText('Repository Protection');
  await expect(page.locator('#release-readiness-handoff')).toContainText('Exact main confirmed');
  await expect(page.locator('#release-readiness-handoff')).toContainText('a'.repeat(40));
  await expect(page.locator('#release-readiness-protection')).toContainText('Immutable releases: true');
  await expect(page.locator('#release-readiness-api')).toContainText('39 of 60 requests remaining');
  await expect(page.locator('#release-readiness-canaries')).toContainText('Last incident recovered after 3h');
  await expect(page.locator('#release-readiness-canaries')).toContainText('Recent run history');
  await expect(page.locator('#release-readiness-lifecycle')).toContainText('Encrypted recovery restored: true');
  await expect(page.locator('#release-readiness-post-release')).toContainText('Rollback protection: true');
  await expect(page.getByRole('link', { name: 'Download retained evidence' })).toHaveAttribute('href', /#artifacts$/u);
  await expect(page.locator('#release-readiness-state')).toContainText('Live GitHub status checked');
  await expect(page.locator('#release-readiness-approvals')).toContainText('protected streambridge-tag');
  await expect(page.locator('#release-readiness-approvals')).toContainText('protected streambridge-release');
});

test('release readiness shows certificate preflight freshness and renewal state without certificate identity', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  await page.route('**/wizard/api/release-readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '4.0.9', githubStatusSource: 'cache', localLifecycle: { available: false }, pullRequest: { available: false }, checks: [], canaries: [], signingCertificatePreflight: { available: true, fresh: true, ageHours: 2, expiryState: 'warning', daysRemaining: 45, conclusion: 'success', url: 'https://github.test/actions/400' }, repositoryProtection: { available: false }, releaseHandoff: { tag: 'v4.0.9' }, postReleaseSmoke: { available: false }, summary: { lifecycleReady: false, checksGreen: false, canariesFresh: false, postReleaseVerified: false, repositoryProtectionsReady: false, readyForCreatorReview: false }, remainingCreatorApprovals: [] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Release Readiness', exact: true }).click();
  await expect(page.locator('#release-readiness-signing')).toContainText('Renewal warning');
  await expect(page.locator('#release-readiness-signing')).toContainText('Evidence age: 2h');
  await expect(page.locator('#release-readiness-signing')).toContainText('Days remaining: 45');
  await expect(page.locator('#release-readiness-signing')).not.toContainText(/thumbprint|subject/iu);
});

test('release readiness presents intentional unsigned mode as ready', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  await page.route('**/wizard/api/release-readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '4.0.9', githubStatusSource: 'cache', localLifecycle: { available: false }, pullRequest: { available: false }, checks: [], canaries: [], signingCertificatePreflight: { available: true, fresh: true, ageHours: 1, signingMode: 'unsigned', expiryState: 'not-applicable', conclusion: 'success', message: 'Windows signing is intentionally disabled.', url: 'https://github.test/actions/410' }, repositoryProtection: { available: false }, releaseHandoff: { tag: 'v4.0.9' }, postReleaseSmoke: { available: false }, summary: { lifecycleReady: false, checksGreen: false, canariesFresh: false, postReleaseVerified: false, repositoryProtectionsReady: false, readyForCreatorReview: false }, remainingCreatorApprovals: [] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Release Readiness', exact: true }).click();
  await expect(page.locator('#release-readiness-signing')).toContainText('Unsigned by design');
  await expect(page.locator('#release-readiness-signing')).toContainText('Signing mode: unsigned');
  await expect(page.locator('#release-readiness-signing')).not.toContainText('Days remaining');
});

test('release readiness links the exact toolchain promotion attestation', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.developer-pages', 'on'); });
  const attestationUrl = 'https://github.com/surakage/THSV-StreamBridge/attestations/12345';
  await page.route('**/wizard/api/release-readiness', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '4.0.9', githubStatusSource: 'cache', localLifecycle: { available: false }, pullRequest: { available: true, number: 10, title: 'Promote toolchain', branch: 'automation/toolchain-major-1', url: 'https://github.test/pr/10', promotionAttestationUrl: attestationUrl }, checks: [], canaries: [], signingCertificatePreflight: { available: false }, repositoryProtection: { available: false }, releaseHandoff: { tag: 'v4.0.9' }, postReleaseSmoke: { available: false }, summary: { lifecycleReady: false, checksGreen: false, canariesFresh: false, postReleaseVerified: false, repositoryProtectionsReady: false, readyForCreatorReview: false }, remainingCreatorApprovals: [] }) }));
  await unlock(page);
  await page.getByRole('button', { name: 'Release Readiness', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open promotion attestation' })).toHaveAttribute('href', attestationUrl);
});

test('Viewer Foundation is a dedicated required Bridge integration', async ({ page }) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Viewer Foundation', exact: true }).click();
  await expect(page.locator('#viewer-foundation-state')).toContainText('Built in. Your data is kept');
  await expect(page.locator('[data-panel="viewer-foundation"]')).toContainText('Always installed');
  await expect(page.locator('[data-panel="viewer-foundation"]')).toContainText('Foundation settings');
  await expect(page.locator('[data-panel="viewer-foundation"]')).toContainText('Advanced: accounts, corrections & privacy');
  await expect(page.locator('[data-panel="viewer-foundation"] [data-remove-addon]')).toHaveCount(0);
  await page.locator('[data-panel="viewer-foundation"]').getByRole('textbox', { name: /^Points name/u }).fill('Village Points');
  await page.getByRole('button', { name: 'Save foundation settings' }).click();
  await expect(page.locator('#wizard-feedback')).toContainText('Viewer Foundation settings saved');
});

test('Viewer Foundation points list shows names and changes points', async ({ page }) => {
  const requests: Record<string, unknown>[] = [];
  let points = 120;
  await page.route('**/wizard/api/viewer-foundation/admin', async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    requests.push(request);
    if (request['operation'] === 'correct') points += Number(request['amount']);
    const body = request['operation'] === 'correct'
      ? { points, currencyName: 'Acorns' }
      : { rows: [{ viewerId: 'twitch-cozy', name: 'CozySloth', platform: 'twitch', points, level: 2, lastSeenAt: Date.now() }], pending: [{ key: 'any:nightowl', name: 'NightOwl', platform: '', points: 75, at: Date.now() }], pendingTotal: 1, total: 1, page: 1, pages: 1, maximumViewers: 2000, currencyName: 'Acorns' };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await unlock(page);
  await page.getByRole('button', { name: 'Viewer Foundation', exact: true }).click();
  const list = page.locator('[data-panel="viewer-foundation"] .points-manager');
  await list.getByRole('button', { name: 'Refresh' }).click();
  await expect(list.locator('[data-points-viewer="twitch-cozy"]')).toContainText('CozySloth');
  await expect(list.locator('[data-points-pending="any:nightowl"]')).toContainText('waiting for their first chat');
  await list.locator('[data-points-viewer="twitch-cozy"] [data-points-open]').click();
  await list.locator('[data-points-viewer="twitch-cozy"] [data-points-amount]').fill('30');
  await list.locator('[data-points-viewer="twitch-cozy"] [data-points-change="add"]').click();
  await expect(list.locator('[data-points-status]')).toContainText('1 viewer');
  await expect(list.locator('[data-points-viewer="twitch-cozy"] .points-total strong')).toHaveText('150');
  expect(requests).toContainEqual(expect.objectContaining({ operation: 'correct', viewerId: 'twitch-cozy', adjustment: 'add', amount: 30, approvedByCreator: true }));
});

test('Your data backs up everything, exports one extension and stages a restore', async ({ page }) => {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  let pending: Record<string, unknown> | null = null;
  const backup = 'streambridge-data-2026-11-06T12-00-00Z-daily.json';
  const bundle = { format: 'thsv-streambridge-data', version: 1, createdAt: '2026-11-06T12:00:00.000Z', appVersion: '4.1.51', configuration: { format: 'thsv.streambridge.wizard-configuration', version: 1 }, addOns: { 'thsv.quote-vault': { name: 'Quote Vault', data: { approved: [] } } } };
  await page.route('**/wizard/api/data**', async (route) => {
    const url = new URL(route.request().url()).pathname;
    const body = (route.request().method() === 'POST' ? route.request().postDataJSON() : {}) as Record<string, unknown>;
    requests.push({ url, body });
    const reply = (value: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
    if (url === '/wizard/api/data') return reply({ modules: [{ moduleId: 'thsv.quote-vault', name: 'Quote Vault', dataBytes: 2048, dataUpdatedAt: '2026-11-06T11:00:00.000Z', hasSettings: true }, { moduleId: 'thsv.local-clock', name: 'Local Clock', dataBytes: 0, dataUpdatedAt: '', hasSettings: false }], backups: [{ filename: backup, createdAt: '2026-11-06T12:00:00.000Z', bytes: 4096, kind: 'daily' }], automaticBackupsKept: 14, pendingRestore: pending });
    if (url === '/wizard/api/data/export') return reply(bundle);
    if (url === '/wizard/api/data/preview') return reply({ createdAt: bundle.createdAt, appVersion: '4.1.51', hasConfiguration: true, modules: [{ moduleId: 'thsv.quote-vault', name: 'Quote Vault', installed: true, hasData: true, hasSettings: false, dataBytes: 20, currentDataBytes: 2048 }, { moduleId: 'thsv.gone', name: 'Old Extension', installed: false, hasData: true, hasSettings: false, dataBytes: 5, currentDataBytes: 0 }] });
    if (url === '/wizard/api/data/restore') { pending = { modules: [{ moduleId: 'thsv.quote-vault', name: 'Quote Vault' }] }; return reply({ staged: 1, modules: [], skipped: [], safetyBackup: 'x', restartRequired: true }); }
    if (url === '/wizard/api/data/restore/cancel') { pending = null; return reply({ cancelled: true }); }
    return reply({});
  });
  await unlock(page);
  const card = page.locator('#your-data');
  await expect(card).toContainText('Extension Data');
  await expect(card.getByRole('button', { name: 'Download Backup' })).toBeVisible();
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Download Backup' }).click();
  expect((await download).suggestedFilename()).toMatch(/^streambridge-backup-\d{4}-\d{2}-\d{2}\.json$/u);
  await card.getByText('Export One Extension').click();
  await expect(card.locator('.your-data-row', { hasText: 'Quote Vault' })).toContainText('2 KB saved');
  await expect(card.locator('.your-data-row', { hasText: 'Local Clock' })).toHaveCount(0);
  await card.getByText('Saved Backups').click();
  await card.locator(`[data-your-data-restore-backup="${backup}"]`).click();
  await expect(card.locator('.your-data-restore')).toContainText('Old Extension');
  await expect(card.locator('.your-data-choices input[value="thsv.gone"]')).toBeDisabled();
  await acceptStreamBridgeDialogs(page, { times: 1 });
  await card.getByRole('button', { name: 'Restore on next start' }).click();
  await expect(card.locator('#your-data-state')).toContainText('1 extension will be restored when StreamBridge restarts');
  await expect(card.locator('.your-data-pending')).toContainText('Restore waiting for a restart');
  expect(requests.find((item) => item.url === '/wizard/api/data/restore')?.body).toMatchObject({ backup, moduleIds: ['thsv.quote-vault'], data: true, settings: true, approvedByCreator: true });
  await card.getByRole('button', { name: 'Cancel restore' }).click();
  await expect(card.locator('.your-data-pending')).toHaveCount(0);
});

test('wizard remains fluid on laptops and bounded on ultrawide monitors', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await unlock(page);
  const laptopShell = await page.locator('.shell').boundingBox();
  const laptopContent = await page.locator('.content').boundingBox();
  expect(laptopShell?.width ?? 0).toBeGreaterThan(1300);
  expect(laptopContent?.width ?? 0).toBeGreaterThan(1050);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.setViewportSize({ width: 3440, height: 1440 });
  const ultrawideShell = await page.locator('.shell').boundingBox();
  expect(ultrawideShell?.width ?? 0).toBeGreaterThan(2100);
  expect(ultrawideShell?.width ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(2201);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('extension details resize only their own card and keep complete names visible', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await unlock(page);
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();

  const cards = page.locator('.main-feature-card');
  await expect(cards).toHaveCount(7);
  const closedHeights = await cards.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().height)));
  await cards.first().locator('summary').click();
  const openedHeights = await cards.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().height)));
  expect(openedHeights[0]).toBeGreaterThan((closedHeights[0] ?? 0) + 50);
  expect(openedHeights.slice(1)).toEqual(closedHeights.slice(1));

  const clippedHeadings = await cards.locator('h4').evaluateAll((headings) => headings.filter((heading) => heading.scrollWidth > heading.clientWidth + 1).map((heading) => heading.textContent.trim()));
  expect(clippedHeadings).toEqual([]);
  const clippedComponents = await cards.first().locator('.main-feature-component-list button').evaluateAll((buttons) => buttons.filter((button) => button.scrollWidth > button.clientWidth + 1).map((button) => button.textContent.trim()));
  expect(clippedComponents).toEqual([]);
});

test('standard tablet and mobile widths keep every revised page inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await unlock(page);
  for (const destination of ['Overview', 'Setup Checklist', 'Streamer.bot', 'Commands']) {
    // A nav button may carry an open-item count badge (CSS ::after), which becomes part of its accessible name.
    const name = new RegExp(`^${destination.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: \\d+)?$`);
    await page.getByRole('button', { name }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Overlays', exact: true }).click();
  await expect(page.locator('#overlay-source-checklist [data-overlay-source="core-alerts"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);

  await page.getByRole('button', { name: 'Alerts', exact: true }).click();
  await page.locator('[data-panel="alerts"] summary').getByText('Donations', { exact: true }).click();
  const donationBounds = await page.locator('#kofi-integration-content').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left, right: box.right, width: box.width, viewport: document.documentElement.clientWidth };
  });
  expect(donationBounds.left).toBeGreaterThanOrEqual(-1);
  expect(donationBounds.right).toBeLessThanOrEqual(donationBounds.viewport + 1);
  expect(donationBounds.width).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  const wrappedNavigation = await page.locator('.workspace > nav .nav').evaluateAll((buttons) => buttons.filter((button) => button.scrollHeight > button.clientHeight + 1 || button.scrollWidth > button.clientWidth + 1).map((button) => button.textContent.trim()));
  expect(wrappedNavigation).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('wizard does not bleed horizontally at a narrow dock-like width', async ({ page }) => {
  await page.setViewportSize({ width: 520, height: 900 });
  await unlock(page);
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const clipped = await page.locator('button:visible').evaluateAll((buttons) => buttons.filter((button) => {
    const box = button.getBoundingClientRect();
    return box.left < -1 || box.right > document.documentElement.clientWidth + 1;
  }).map((button) => button.textContent.trim()));
  expect(clipped).toEqual([]);
});

test('Go-Live Check on Overview runs the read-only check and shows its headline', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await unlock(page);
  const card = page.locator('#go-live-check');
  await expect(card.getByRole('heading', { name: 'Go-Live Check' })).toBeVisible();
  await expect(page.locator('#go-live-badge')).toHaveText('Not checked');
  await card.getByRole('button', { name: 'Check Now' }).click();
  await expect(page.locator('#go-live-badge')).not.toHaveText(/Not checked|Checking/u);
  await expect(page.locator('#go-live-summary')).toContainText('checks passed');
  await card.getByRole('button', { name: 'See Details' }).click();
  await expect(page.locator('#pre-stream-check')).toBeVisible();
});

test('fresh setup creates one selective Streamer.bot import and exposes its trigger guide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await unlock(page);
  await page.getByRole('button', { name: 'Streamer.bot Import', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Import', exact: true })).toBeVisible();
  await expect(page.locator('[data-import-kind="core"] input')).toHaveCount(13);
  await expect(page.locator('[data-import-kind="core"] input:checked')).toHaveCount(13);
  // Every feature ships built in; only built-in integrations such as Ko-fi wait until they are turned on.
  await expect(page.locator('[data-import-kind="addon"] input')).toHaveCount(1);
  expect(await page.locator('[data-import-kind="addon"] input:disabled').count()).toBeGreaterThan(0);
  // The trigger checklist is readable before downloading, for creators re-importing a single package.
  await expect(page.getByRole('button', { name: 'Trigger Contract' })).toBeEnabled();
  await expect(page.locator('#universal-trigger-list')).toContainText('After every import, add these triggers again');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Import' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`THSV-StreamBridge-Universal-Setup-${STREAMBRIDGE_VERSION}.sb`);
  await expect(page.locator('#universal-import-state')).toContainText('Import it, save Streamer.bot, then verify here');
  await expect(page.getByRole('button', { name: 'Verify Import' })).toBeEnabled();
  await page.getByRole('button', { name: 'Trigger Contract' }).click();
  await expect(page.locator('#universal-trigger-guide')).toHaveAttribute('open', '');
  await expect(page.locator('#universal-trigger-list')).toContainText('Native Platform Intake');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('universal import recovery previews, repairs, restarts, and verifies the trigger contract', async ({ page }) => {
  let ready = false;
  const triggerStatus = (): Record<string, unknown> => ({
    available: true, ready, canSave: !ready, streamerBotVersion: '1.0.7', supportedStreamerBotVersion: '1.0.7', versionCompatible: true,
    actions: [], versionAliases: { aliases: {}, unavailable: {} }, activity: {}, moduleState: [],
    issues: { missingActions: [], disabledActions: [], missingTriggers: ready ? [] : Array.from({ length: 29 }, (_, type) => ({ actionName: 'THSV Intake', type })), duplicateEnabledTriggers: [] },
    repairPlan: ready ? { repairable: true, total: 0, created: 0, reenabled: 0, disabledDuplicates: 0, enabledActions: 0 } : { repairable: true, total: 29, created: 29, reenabled: 0, disabledDuplicates: 0, enabledActions: 0 },
    connectionExplanation: ready ? 'All supported trigger contracts are installed once and enabled.' : '29 supported triggers are missing.',
  });
  await page.route('**/wizard/api/streamerbot/triggers', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(triggerStatus()) }));
  await page.route('**/wizard/api/streamerbot/triggers/reconcile', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ approvedByCreator: true });
    ready = true;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ reconciled: true, changed: 29, changes: { repairable: true, total: 29, created: 29, reenabled: 0, disabledDuplicates: 0, enabledActions: 0 }, backup: { integrity: 'verified' }, status: triggerStatus() }) });
  });
  await page.route('**/wizard/api/streamerbot/triggers/backups', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ backups: [] }) }));
  await page.route('**/wizard/api/streamerbot-launcher/start', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ output: 'Streamer.bot is ready.', status: { supported: true, configured: true, executableExists: true, websocketPort: 8081, state: 'ready', optionalApps: {} } }) }));
  await page.route('**/wizard/api/test-all-integrations', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ready: true, checks: [], suppressed: [] }) }));
  await acceptStreamBridgeDialogs(page);
  await unlock(page);
  await page.getByRole('button', { name: 'Streamer.bot Import', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Import' }).click();
  await downloadPromise;
  await page.getByRole('button', { name: 'Verify Import' }).click();
  await expect(page.locator('#universal-import-recovery')).toContainText('29 previewed changes');
  await expect(page.getByRole('button', { name: 'Back Up, Repair, Restart & Verify' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back Up, Repair, Restart & Verify' }).click();
  await expect(page.locator('#universal-import-state')).toContainText('Recovered 29 items');
  await expect(page.locator('#universal-import-recovery')).toContainText('Import, triggers, and add-on approvals are ready');
});

test('Restart Bridge still goes through when another Wizard tab is stuck holding the change turn', async ({ page, context }) => {
  test.setTimeout(60_000);
  let restartCalls = 0; let healthCalls = 0;
  await page.route('**/wizard/api/restart', async (route) => { restartCalls += 1; await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ accepted: true }) }); });
  await unlock(page);
  // A second tab (asleep or stuck) takes the shared turn for changes and never gives it back.
  const stuck = await context.newPage();
  await stuck.goto(page.url());
  await stuck.evaluate(() => { void navigator.locks.request('thsv-streambridge-wizard-mutable', { mode: 'exclusive' }, async () => await new Promise(() => undefined)); });
  await page.bringToFront();
  await page.route('**/health', async (route) => { healthCalls += 1; if (healthCalls <= 2) await route.fulfill({ status: 503, body: 'restarting' }); else await route.continue(); });
  await acceptStreamBridgeDialogs(page, { times: 1 });
  await page.locator('#restart-bridge').click();
  await expect(page.locator('#wizard-feedback-message')).toHaveText('StreamBridge restarted. Your saved settings are active.', { timeout: 45_000 });
  expect(restartCalls).toBe(1);
});

test('Restart Bridge restarts from the header and reconnects the same tab', async ({ page }) => {
  let restartBody: unknown;
  let healthCalls = 0;
  await page.route('**/wizard/api/restart', async (route) => {
    restartBody = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ accepted: true, message: 'StreamBridge is restarting. This tab reconnects by itself in a few seconds.' }) });
  });
  await unlock(page);
  await expect(page.locator('#restart-bridge')).toBeVisible();
  // The Bridge answers its health check again after a short gap, as during a real restart.
  await page.route('**/health', async (route) => { healthCalls += 1; if (healthCalls <= 2) await route.fulfill({ status: 503, body: 'restarting' }); else await route.continue(); });
  await acceptStreamBridgeDialogs(page, { times: 1 });
  await page.locator('#restart-bridge').click();
  await expect(page.locator('#wizard-feedback-message')).toHaveText('StreamBridge restarted. Your saved settings are active.', { timeout: 20_000 });
  expect(restartBody).toEqual({ approvedByCreator: true, reopenWizard: false });
  expect(page.context().pages()).toHaveLength(1);
});

test('Stream Setup lists Facebook like Main platform, and Bridge updates shows the running version and app', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/wizard/api/facebook', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ configured: true, enabled: true, state: 'connected' }) }));
  await page.route('**/wizard/api/updates/install-when-idle', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ enabled: true, streamingApp: 'sprigcast', installed: { version: '4.1.117', at: '2026-11-17T05:00:00.000Z', automatic: false }, lastInstalled: { version: '4.1.108', at: '2026-11-16T11:00:00.000Z' } }) }));
  await unlock(page);
  const facebook = page.locator('[data-start-platform="facebook"]');
  // Every Main platform choice has its box, Facebook included (the rest follow the test Bridge's own platforms).
  await expect(page.locator('#start-main-platform option[value="facebook"]')).toHaveCount(1);
  await expect(facebook.locator('xpath=..')).not.toHaveClass(/hidden/u);
  await expect(facebook).toBeChecked();
  const note = page.locator('#idle-updates-note');
  await expect(note).toContainText('never while SprigCast streams or records');
  await expect(note).toContainText('Installed version: 4.1.117, installed on');
  await expect(note).not.toContainText('4.1.108');
});

test('Start here keeps one streaming app pick and saves it for the whole Bridge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  let saved: unknown;
  let info: Record<string, unknown> = { choice: 'auto', app: 'obs', connected: ['obs'], configured: ['sprigcast', 'obs'], operations: {}, extensions: {} };
  await page.route('**/wizard/api/streaming-app', async (route) => {
    if (route.request().method() === 'POST') { saved = route.request().postDataJSON(); info = { ...info, choice: 'sprigcast', app: 'sprigcast', connected: ['sprigcast', 'obs'], launcher: { changed: true }, extensionsFollowing: ['thsv.stream-session-guard'] }; }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(info) });
  });
  await unlock(page);
  const select = page.locator('#streaming-app-main');
  const note = page.locator('#streaming-app-main-state');
  await expect(select).toHaveValue('auto');
  await expect(note).toContainText('Not picked yet. StreamBridge uses OBS Studio for now');
  await select.selectOption('sprigcast');
  await expect(page.locator('#wizard-feedback-message')).toContainText('Extensions now use SprigCast. Start All Streaming Tools now opens it');
  await expect(page.locator('#wizard-feedback-message')).toContainText('Raid Scout and Stream Session Guard follow your pick');
  expect(saved).toEqual({ app: 'sprigcast' });
  await expect(select).toHaveValue('sprigcast');
  await expect(note).toHaveText('SprigCast is connected.');
});

test('scene pickers list SprigCast blooms tidily: main blooms first, sections A to Z, no separators', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await unlock(page);
  const catalog = { providers: {
    sprigcast: { scenes: ['🔴 Gameplay', '🔴 Be Right Back', '🟣 Webcam Cap', 'Bloom', 'Late Bloom'], groups: [
      { name: 'Main Scenes', main: true, scenes: ['🔴 Be Right Back', '🔴 Gameplay'] },
      { name: 'Capture Scenes', scenes: ['🟣 Webcam Cap'] },
      { name: '', scenes: ['Bloom'] },
    ] },
    obs: { scenes: ['🎚 Main Scenes 🎚', '🔴 Live', 'Alpha', '━━━━'] },
  } };
  await page.evaluate(`state.sceneCatalog = ${JSON.stringify(catalog)}`);
  const read = async (provider: string): Promise<Array<[string, string[]]>> => {
    const html = await page.evaluate(`catalogSceneOptions(${JSON.stringify(provider)})`);
    return await page.evaluate((markup) => { const select = document.createElement('select'); select.innerHTML = String(markup); return [...select.querySelectorAll('optgroup')].map((group): [string, string[]] => [group.label, [...group.querySelectorAll('option')].map((option) => option.value)]); }, html);
  };
  const groups = { sprigcast: await read('sprigcast'), obs: await read('obs') };
  expect(groups.sprigcast).toEqual([
    ['Main blooms', ['🔴 Be Right Back', '🔴 Gameplay']],
    ['Capture Scenes', ['🟣 Webcam Cap']],
    ['Other blooms', ['Bloom', 'Late Bloom']],
    ['Scene roles: follow what you set in Connections > Scene Roles', ['role:starting', 'role:live', 'role:chatting', 'role:break', 'role:ending']],
  ]);
  expect(groups.obs.flatMap(([, scenes]) => scenes)).not.toContain('🎚 Main Scenes 🎚');
  expect(groups.obs.flatMap(([, scenes]) => scenes)).not.toContain('━━━━');
});

test('a scene list picker keeps the picked scene so Add Scene adds it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await unlock(page);
  await page.evaluate(`state.sceneCatalog = ${JSON.stringify({ providers: { obs: { scenes: ['🔴 Gameplay', 'BRB'] } } })};
    const form = document.createElement('form'); form.id = 'zz-scene-list-test';
    form.innerHTML = renderSceneListPicker('scenes', 'Only on these scenes', ['role:live'], '') + renderSceneNamePicker('exerciseScene', 'Scene for exercises', '', '', { compact: true });
    document.body.prepend(form); attachSceneCatalogPickers(form);`);
  const picker = page.locator('#zz-scene-list-test [data-scene-list-picker]');
  await picker.locator('[data-scene-catalog-select]').selectOption('🔴 Gameplay');
  await expect(picker.locator('[data-scene-catalog-select]')).toHaveValue('🔴 Gameplay');
  await picker.locator('[data-add-catalog-scene]').click();
  await expect(picker.locator('textarea')).toHaveValue('role:live\n🔴 Gameplay');
});

test('the readiness overlay line reads the overlays from the picked streaming app', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/wizard/api/streaming-app/browser-sources', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ app: 'sprigcast', supported: true, connected: true, sources: [{ name: 'Chat', url: 'http://127.0.0.1:8787/overlay/chat?layout=vertical' }] }) }));
  await unlock(page);
  const card = page.locator('#go-live-check');
  await card.getByRole('button', { name: 'Check Now' }).click();
  await expect(page.locator('#go-live-badge')).not.toHaveText(/Not checked|Checking/u);
  await card.getByRole('button', { name: 'See Details' }).click();
  await expect(page.locator('#pre-stream-check')).toContainText(/1 of \d+ overlays are in SprigCast\. Missing: .*StreamBridge Alerts/u);
});

test('the menu shows six groups and opens one group at a time', async ({ page }) => {
  await page.goto('/wizard/');
  await page.evaluate(() => document.querySelector('style[data-test-nav-expanded]')?.remove());
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  const nav = page.locator('.workspace > nav');
  await expect(nav.locator('.nav-group')).toHaveText(['Home', 'Connections', 'Chat', 'On Stream', 'Extensions', 'Health']);
  await expect(nav.locator('[data-view="overview"]')).toBeVisible();
  await expect(nav.locator('[data-view="timed-actions"]')).toBeHidden();
  await nav.locator('.nav-group[data-nav-group="chat"]').click();
  await expect(page.locator('[data-panel="command-sync"]')).toBeVisible();
  await expect(nav.locator('.nav-group[data-nav-group="chat"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.locator('[data-view="overview"]')).toBeHidden();
  await nav.locator('[data-view="timed-actions"]').click();
  await expect(page.locator('[data-panel="timed-actions"]')).toBeVisible();
  await expect(nav.locator('.nav-group[data-nav-group="chat"]')).toHaveClass(/active/);
});

test('Extensions search and On / Off chips narrow the extension groups', async ({ page }) => {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.locator('[data-view="addons"]').click();
  const rows = page.locator('.main-feature-card[data-feature-state]');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  await page.getByLabel('Search extensions').fill('clip');
  await expect(page.locator('.main-feature-card[data-feature-state]:visible')).toHaveCount(1);
  await expect(page.locator('.main-feature-card[data-feature-state]:visible h4')).toHaveText('Clip Engine');
  await page.getByLabel('Search extensions').fill('');
  await page.locator('[data-feature-filter="on"]').click();
  await expect(page.locator('[data-feature-filter="on"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.main-feature-card[data-feature-state="off"]:visible')).toHaveCount(0);
  await page.locator('[data-feature-filter="all"]').click();
  await expect(page.locator('.main-feature-card[data-feature-state]:visible')).toHaveCount(total);
});

test('long pages split into tabs and rare settings fold under More options', async ({ page }) => {
  await unlock(page);
  await page.evaluate(() => delete document.documentElement.dataset.allTabs);
  await page.getByRole('button', { name: 'Scene Connections', exact: true }).click();
  const panel = page.locator('[data-panel="scene-connections"]');
  const tabs = panel.getByRole('tablist', { name: 'Page parts' });
  await expect(tabs.getByRole('tab')).toHaveText(['Connections', 'Scene Lights']);
  await expect(tabs.getByRole('tab', { name: 'Connections' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.locator('#key-lights')).toBeHidden();
  await tabs.getByRole('tab', { name: 'Scene Lights' }).click();
  await expect(panel.locator('#key-lights')).toBeVisible();
  await expect(panel.locator('.direct-connections-card')).toBeHidden();
  // Jumping to a field on a hidden tab switches to that tab.
  await panel.locator('#direct-connection-form [name="name"]').evaluate((input) => (input as HTMLInputElement).focus());
  await expect(panel.locator('.direct-connections-card')).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Connections' })).toHaveAttribute('aria-selected', 'true');
  const more = panel.locator('#direct-connection-form > details.more-options');
  await expect(more.locator('summary')).toHaveText('More Options');
  await expect(panel.getByLabel('Latency Warning Threshold')).toBeHidden();
  await more.locator('summary').click();
  await expect(panel.getByLabel('Latency Warning Threshold')).toBeVisible();
  // Pressing Save Connection is the approval; no extra tick box.
  await expect(panel.locator('#direct-connection-form [name="approvedByCreator"]')).toBeChecked();
});

test('timers start from a ready-made one, widgets add to OBS in one click, buttons show their color', async ({ page }) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Timed Actions', exact: true }).click();
  const starts = page.locator('#timed-action-editor-empty .quick-starts');
  await expect(starts.getByRole('button')).toHaveText(['Socials', 'Community', 'Rules', 'Support', 'Schedule', 'Hydrate', 'Stretch', 'Blank']);
  await starts.getByRole('button', { name: 'Hydrate' }).click();
  await expect(page.locator('#timed-action-form [name="name"]')).toHaveValue('Hydration reminder');
  await expect(page.locator('#timed-action-form button[type="submit"]')).toHaveAttribute('data-tone', 'save');

  let added: unknown;
  await page.route('**/wizard/api/broadcast-connections/obs/add-overlays', async (route) => { added = route.request().postDataJSON(); await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ sceneName: 'StreamBridge Overlays', sceneCreated: true, added: ['StreamBridge Chat'], skipped: [], connectionName: 'OBS' }) }); });
  await page.getByRole('button', { name: 'Widgets', exact: true }).click();
  const card = page.locator('#widget-source-checklist .overlay-card-actions').first();
  await card.getByRole('button', { name: 'Add to OBS' }).click();
  await expect.poll(() => (added as { sceneName?: string } | undefined)?.sceneName).toBe('StreamBridge Overlays');
  expect((added as { sources: { width: number }[] }).sources).toHaveLength(1);
  await page.getByRole('button', { name: 'Alerts', exact: true }).click();
  await page.locator('[data-panel="alerts"] [data-overlay-add-app="core-alerts"]').click();
  await expect.poll(() => (added as { sources: { name: string; width: number }[] }).sources[0]?.width).toBe(1920);
});

test('Scene Roles shows its scene pickers when opened before Extensions', async ({ page }) => {
  await unlock(page);
  await page.evaluate(() => (window as unknown as { activatePanel: (id: string) => boolean }).activatePanel('scene-roles'));
  await expect(page.locator('#scene-roles-form [data-scene-role-fields] > [data-scene-name-picker]')).toHaveCount(5);
});

test('long help text shows two lines and opens with Show More', async ({ page }) => {
  await unlock(page);
  await page.evaluate(() => (window as unknown as { activatePanel: (id: string) => boolean }).activatePanel('addons'));
  await page.evaluate(() => {
    const note = document.createElement('p');
    note.id = 'long-help-sample';
    note.textContent = Array.from({ length: 40 }, (_, index) => `word${String(index)}`).join(' ');
    document.querySelector('.view[data-panel="addons"]')?.append(note);
  });
  const note = page.locator('#long-help-sample');
  await expect(note).toHaveClass(/auto-clamp/);
  const inner = note.locator('.clamp-inner');
  await expect(inner).toHaveCSS('-webkit-line-clamp', '2');
  await note.getByRole('button', { name: 'Show More' }).click();
  await expect(inner).toHaveClass(/expanded/);
  await expect(note.getByRole('button', { name: 'Show Less' })).toBeVisible();
});

test('the same help line under several fields shows once per section', async ({ page }) => {
  await unlock(page);
  await page.evaluate(() => (window as unknown as { activatePanel: (id: string) => boolean }).activatePanel('addons'));
  await page.evaluate(() => {
    const section = document.createElement('section');
    section.id = 'repeat-help-sample';
    section.innerHTML = '<small>Add, rename or test webhooks under Discord Webhooks.</small><small>Add, rename or test webhooks under Discord Webhooks.</small>';
    document.querySelector('.view[data-panel="addons"]')?.append(section);
  });
  const help = page.locator('#repeat-help-sample small');
  await expect(help.nth(0)).toBeVisible();
  await expect(help.nth(1)).toBeHidden();
});

test('help under settings hides until Tips is switched on, and Tips is remembered', async ({ page }) => {
  await unlock(page);
  await page.getByRole('button', { name: 'Troubleshooting', exact: true }).click();
  await expect(page.getByText('Log Storage', { exact: true })).toBeVisible();
  const help = page.getByText('Set log budgets, preview, then prune archives only.');
  const tips = page.locator('#tips-toggle');
  await expect(tips).toHaveAttribute('aria-pressed', 'false');
  await expect(help).toBeHidden();
  await tips.click();
  await expect(tips).toHaveAttribute('aria-pressed', 'true');
  await expect(help).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-tips', 'on');
});
