import type { Page } from '@playwright/test';
import { expect, isolatedServerRoot, test, acceptStreamBridgeDialogs } from './fixtures.js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { STREAMBRIDGE_VERSION } from '../../bridge/version.js';
import { installAddOnArchive as installAddOnPackage } from '../../bridge/services/addon-package-manager.js';

async function openAddOnTab(page: Page, moduleId: string, tab: 'settings' | 'streamerbot' | 'overlay' | 'data' | 'status'): Promise<void> {
  await page.locator(`[data-addon-id="${moduleId}"] [data-addon-tab="${tab}"]`).click();
}

async function packageAddOn(root: string): Promise<Uint8Array> {
  const descriptorBytes = await readFile(join(root, 'module-package.json'));
  const descriptor = JSON.parse(descriptorBytes.toString('utf8')) as { files: Array<{ path: string }> };
  const entries: Record<string, Uint8Array> = { 'module-package.json': descriptorBytes };
  for (const file of descriptor.files) entries[file.path] = await readFile(join(root, ...file.path.split('/')));
  return zipSync(entries, { level: 9 });
}

// Extensions are built in: StreamBridge materialises their packages on disk itself (startup, or turning a
// group on), and creators cannot upload packages. Tests place a package the same way, through the package
// manager on the isolated Bridge's data root, then open Extensions with that component selected.
async function installAddOnArchive(page: Page, archive: Uint8Array, filename: string, moduleId: string): Promise<void> {
  void filename;
  const root = isolatedServerRoot(page.url());
  const installed = await installAddOnPackage(archive, join(root, 'addons', 'packages'), true, {}, { stateRoot: join(root, 'addons', 'state') });
  expect(installed.descriptor.manifest.moduleId).toBe(moduleId);
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect.poll(async () => await page.evaluate(`state.addOns.some((addOn) => addOn.moduleId === ${JSON.stringify(moduleId)})`), { timeout: 20_000 }).toBe(true);
  await page.evaluate(`state.selectedAddOnId = ${JSON.stringify(moduleId)}; renderAddOns();`);
  await expect(page.locator(`[data-addon-id="${moduleId}"]`)).toBeVisible();
  // The first card shown starts a one-time Streamer.bot action scan that redraws the card when it returns; wait for it
  // so a test's typing (a new row, a search) is not redrawn away under a loaded full-suite run.
  await page.waitForFunction('state.addOnActionScan !== "running"');
  await page.evaluate('new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))');
}

async function installPackagedAddOn(page: Page, root: string, filename: string, moduleId: string): Promise<void> {
  await installAddOnArchive(page, await packageAddOn(root), filename, moduleId);
}

async function unlockWizard(page: Page): Promise<void> {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
}

test('launcher ticket unlocks the wizard once without leaving the secret in browser history', async ({ page, request }) => {
  const response = await request.post('/wizard/api/unlock-tickets', { headers: { authorization: 'Bearer playwright-control-token-with-32-characters' } });
  expect(response.status()).toBe(201);
  const { ticket } = await response.json() as { ticket: string };
  await page.goto(`/wizard/#unlock=${ticket}`);
  await expect(page.locator('#mode')).toContainText('Authenticated');
  await expect(page.locator('#login')).toHaveClass(/hidden/u);
  expect(page.url()).toBe(`${new URL(page.url()).origin}/wizard/`);
  const replay = await request.post('/wizard/api/unlock', { data: { ticket } });
  expect(replay.status()).toBe(401);
});

test('wizard prepares and starts a verified offline Bridge update without manual extraction', async ({ page }) => {
  const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.route('**/wizard/api/updates/check', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    checkedAt: new Date().toISOString(), currentVersion: STREAMBRIDGE_VERSION, available: true, updateAvailable: true, latestVersion: '3.6.0', releaseName: 'THSV StreamBridge 3.6.0', releaseUrl: 'https://github.com/surakage/THSV-StreamBridge/releases/tag/v3.6.0', publishedAt: '2026-08-15T12:00:00Z', releaseNotes: 'Update center improvements.',
    archive: { name: 'THSV-StreamBridge-3.6.0.zip', url: 'https://github.com/surakage/THSV-StreamBridge/releases/download/v3.6.0/THSV-StreamBridge-3.6.0.zip', size: 40_000_000 },
    checksum: { name: 'THSV-StreamBridge-3.6.0.zip.sha256', url: 'https://github.com/surakage/THSV-StreamBridge/releases/download/v3.6.0/THSV-StreamBridge-3.6.0.zip.sha256', size: 100 },
  }) }));
  await page.route('**/wizard/api/updates/stage', async (route) => {
    requests.push({ path: 'stage', body: route.request().postDataJSON() as Record<string, unknown> });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '3.6.0', archiveName: 'THSV-StreamBridge-3.6.0.zip', archivePath: 'C:\\Updates\\THSV-StreamBridge-3.6.0.zip', sha256: 'a'.repeat(64), provenance: 'verified', repository: 'surakage/THSV-StreamBridge', workflow: 'release.yml@v3.6.0', applyReady: true }) });
  });
  await page.route('**/wizard/api/updates/apply', async (route) => {
    requests.push({ path: 'apply', body: route.request().postDataJSON() as Record<string, unknown> });
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ accepted: true, version: '3.6.0', installRoot: 'C:\\THSV StreamBridge', message: 'The verified updater started. StreamBridge will restart and reopen the wizard.' }) });
  });
  await acceptStreamBridgeDialogs(page);
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  // The same release also opens the update pop-up on unlock; postpone it to use the Overview buttons.
  await page.getByRole('dialog', { name: 'Update Available' }).getByRole('button', { name: 'Later' }).click({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Check Updates' }).click();
  await page.getByRole('button', { name: /Download & prepare/u }).click();
  await expect(page.getByRole('button', { name: 'Install verified update' })).toBeVisible();
  await page.getByRole('button', { name: 'Install verified update' }).click();
  await expect(page.locator('#update-state')).toContainText('restart and reopen the wizard');
  expect(requests).toEqual([
    { path: 'stage', body: { version: '3.6.0', approvedByCreator: true } },
    { path: 'apply', body: { version: '3.6.0', approvedByCreator: true } },
  ]);
});

test('wizard explains extensions and configures declarative add-ons safely', async ({ page }) => {
  test.setTimeout(45_000);
  await page.goto('/wizard/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(?:dark|light)$/u);
  const initialTheme = await page.locator('html').getAttribute('data-theme');
  await page.locator('#theme-toggle').click();
  const selectedTheme = initialTheme === 'dark' ? 'light' : 'dark';
  await expect(page.locator('html')).toHaveAttribute('data-theme', selectedTheme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', selectedTheme);
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
  await expect(page.locator('.workspace > nav .nav-group')).toHaveText(['Home', 'Connections', 'Chat', 'On Stream', 'Extensions', 'Health']);
  await expect(page.locator('[data-panel="overview"] .page-kicker')).toHaveText('Home');
  const versionCard = page.locator('#overview-cards .stat').filter({ hasText: 'Version' });
  await expect(versionCard).toContainText(STREAMBRIDGE_VERSION);
  await expect(page.locator('#overview-cards .stat').filter({ hasText: 'Preview' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Community Analytics', exact: true }).click();
  await expect(page.locator('[data-panel="community-analytics"]')).toContainText('Installed and updated with THSV StreamBridge');
  await expect(page.locator('[data-panel="community-analytics"]')).toContainText('Always installed');
  await expect(page.locator('[data-panel="community-analytics"] [data-addon-settings="thsv.community-analytics"]')).toBeVisible();
  await expect(page.locator('[data-panel="community-analytics"] [data-analytics-admin-output]')).toBeVisible();
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Extensions', exact: true })).toBeVisible();
  await expect(page.locator('[data-panel="addons"] > .page-header')).toBeVisible();
  // Every feature is built in: there is no package upload, inbox, trusted-publisher or recovery section.
  for (const removed of ['#addon-install-form', '#addon-discovered-list', '#trusted-publisher-form', '#preview-addon-recovery', '[data-disclosure-key="panel:addons:package-tools"]']) await expect(page.locator(removed)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check Updates' })).toBeVisible();
  await expect(page.locator('#addon-update-state')).not.toBeEmpty();
  await expect(page.getByRole('heading', { name: 'More extensions', exact: true })).toHaveCount(0);

  const root = 'examples/addons/declarative-settings';
  const archive = zipSync({
    'module-package.json': await readFile(join(root, 'module-package.json')),
    'schemas/config.json': await readFile(join(root, 'schemas/config.json')),
    'ui/settings.json': await readFile(join(root, 'ui/settings.json')),
  });
  await installAddOnArchive(page, archive, 'settings.thsv-addon', 'sample.declarative-settings');
  await expect(page.getByRole('article').getByText('Declarative Settings Example 1.0.0', { exact: true })).toBeVisible();
  // A component change waits for a restart; mark one the way enabling or saving a component does.
  await page.evaluate(`markAddOnRestartRequired('sample.declarative-settings')`);
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect(page.locator('#addon-state')).toContainText('built-in extension');
  await expect(page.getByRole('heading', { name: 'Built-in extension groups' })).toBeVisible();
  await expect(page.getByText('7 groups', { exact: true })).toBeVisible();
  await expect(page.locator('[data-main-feature]')).toHaveCount(7);
  await expect(page.locator('[data-toggle-feature-family]')).toHaveCount(7);
  await expect(page.locator('#addon-state')).toContainText('7 built-in extension groups');
  await page.evaluate(`(() => {
    const template = state.addOns.find((candidate) => candidate.moduleId === 'sample.declarative-settings');
    state.addOns.push({ ...structuredClone(template), moduleId: 'thsv.voice-relay', name: 'Voice Relay', enabled: true });
    renderAddOns();
  })()`);
  await page.getByRole('button', { name: 'Configure Voice & Language' }).click();
  await expect(page.locator('#addon-selector')).toHaveValue('thsv.voice-relay');
  await expect(page.locator('[data-addon-id="thsv.voice-relay"]')).toBeVisible();
  const extensionNav = page.getByRole('navigation', { name: 'Extension components' });
  await expect(extensionNav.locator('[data-extension-nav-addon="thsv.voice-relay"]')).toHaveAttribute('aria-current', 'true');
  await extensionNav.getByLabel('Find a component').fill('no such component');
  await expect(extensionNav).toContainText('No component matches that search.');
  await extensionNav.getByLabel('Find a component').fill('voice relay');
  await expect(extensionNav.locator('[data-extension-nav-addon]')).toHaveCount(1);
  const voiceCard = page.locator('[data-addon-id="thsv.voice-relay"]');
  await expect(voiceCard.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
  await voiceCard.getByRole('tab', { name: 'Settings' }).press('End');
  await expect(voiceCard.getByRole('tab', { name: 'Status' })).toBeFocused();
  await expect(voiceCard.locator('[data-addon-tab-panel="status"]')).toBeVisible();
  await expect(voiceCard.locator('[data-addon-tab-panel="settings"]')).toBeHidden();
  await page.evaluate('renderAddOns();');
  await expect(page.locator('[data-addon-id="thsv.voice-relay"]').getByRole('tab', { name: 'Status' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Find a component')).toHaveValue('voice relay');
  await page.getByLabel('Find a component').fill('');
  await page.evaluate(`state.addOns = state.addOns.filter((candidate) => candidate.moduleId !== 'thsv.voice-relay'); renderAddOns();`);
  const groupDetails = page.locator('.main-feature-details');
  await groupDetails.nth(0).locator('summary').click();
  await expect(groupDetails.nth(0)).toHaveAttribute('open', '');
  await groupDetails.nth(1).locator('summary').click();
  await expect(groupDetails.nth(1)).toHaveAttribute('open', '');
  await expect(groupDetails.nth(0)).not.toHaveAttribute('open', '');
  const migrationRows = await page.evaluate(`state.featureMigrations = [{ moduleId: 'sample.declarative-settings', name: 'Declarative Settings Example', sourceVersion: '0.9.0', discoveredAt: '2026-08-15T00:00:00.000Z', originalEnabled: false, installed: true, currentlyEnabled: false, status: 'pending', stagedData: true, stagedFiles: 3, stagedBytes: 2048, activeData: false }, { moduleId: 'thsv.automated-shoutouts', name: 'thsv.automated-shoutouts', sourceVersion: '3.5.0', discoveredAt: '2026-08-15T00:00:00.000Z', originalEnabled: true, installed: true, currentlyEnabled: true, status: 'imported', dataImported: true, stagedData: false, stagedFiles: 0, stagedBytes: 0, activeData: false }]; renderAddOns(); document.querySelectorAll('[data-feature-migration]').length;`);
  expect(migrationRows).toBe(2);
  const migration = page.locator('[data-feature-migration="sample.declarative-settings"]');
  await expect(page.getByRole('heading', { name: 'Choose what comes into the full Bridge' })).toBeVisible();
  await expect(migration).toContainText('3 saved files · 2 KB');
  await expect(migration.getByLabel('Import saved settings and history')).toBeChecked();
  await expect(migration.getByLabel('Enable component after restart')).not.toBeChecked();
  await expect(migration.getByRole('button', { name: 'Apply this migration' })).toBeEnabled();
  const friendlyMigration = page.locator('[data-feature-migration="thsv.automated-shoutouts"]');
  await expect(friendlyMigration).toContainText('Automated Shoutouts');
  await expect(friendlyMigration).not.toContainText('thsv.automated-shoutouts');
  await expect(friendlyMigration).toContainText('Previous version 3.5.0');
  await expect(friendlyMigration).toContainText('No saved data found');
  await expect(friendlyMigration).toContainText('Imported');
  await page.evaluate('state.featureMigrations = []; renderAddOns();');
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect(page.locator('[data-addon-id="sample.declarative-settings"] .addon-card-status')).toContainText('Restart required');
  await expect(page.locator('[data-addon-id="sample.declarative-settings"] .addon-runtime-summary')).toContainText('restart StreamBridge');
  await expect(page.getByRole('button', { name: 'Apply changes and verify' })).toBeVisible();
  await page.evaluate(`(() => {
    const nextStart = new Date(Date.parse(state.addOnRuntime.startedAt) + 1000).toISOString();
    syncAddOnRestartState(nextStart);
    renderAddOns();
  })()`);
  await expect(page.locator('[data-addon-id="sample.declarative-settings"] .addon-card-status')).not.toContainText('Restart required');
  await expect(page.locator('[data-addon-id="sample.declarative-settings"] .addon-card-status')).toContainText('Not loaded');
  await openAddOnTab(page, 'sample.declarative-settings', 'status');
  await page.getByText('Package and publisher details', { exact: true }).click();
  await expect(page.getByText('THSV StreamBridge Project', { exact: false })).toBeVisible();
  await expect(page.getByText('saves its own data on this PC', { exact: false })).toBeVisible();
  await page.evaluate(`state.addOnUpdates = { available: true, updateCount: 1, revokedCount: 0, addOns: [{ moduleId: 'sample.declarative-settings', name: 'Declarative Settings Example', installedVersion: '1.0.0', latestVersion: '1.1.0', state: 'update-available', sha256: '${'a'.repeat(64)}', downloadUrl: 'https://github.com/surakage/THSV-StreamBridge/releases/download/v2.4.1/sample.zip' }] }; renderAddOns();`);
  await expect(page.getByText('Update available.', { exact: false })).toBeVisible();
  await expect(page.getByText('Latest authenticated version: 1.1.0.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update safely' })).toBeVisible();
  // The two-step inbox review path is gone along with the inbox list.
  await expect(page.getByRole('button', { name: 'Download for review' })).toHaveCount(0);
  await expect(page.getByText('Saved settings and private state remain intact', { exact: false })).toBeVisible();

  await openAddOnTab(page, 'sample.declarative-settings', 'settings');
  const addOnHeading = page.locator('[data-addon-settings] [name="heading"]');
  await addOnHeading.fill('My private add-on setting');
  await page.locator('[data-addon-settings] select[name="accent"]').selectOption('green');
  await page.getByRole('button', { name: 'Save All' }).click();
  await expect(page.locator('#wizard-feedback')).toContainText('Settings saved for sample.declarative-settings');
  await expect(page.locator('#wizard-feedback')).toHaveAttribute('data-kind', 'success');
  await expect(page.locator('#addon-state')).toContainText('Restart StreamBridge');
  await expect(addOnHeading).toHaveValue('My private add-on setting');
  await expect(page.locator('body')).not.toContainText('<script>');
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  await page.evaluate(`(() => {
    const addOn = state.addOns.find((candidate) => candidate.moduleId === 'sample.declarative-settings');
    addOn.configurationSchema.properties.destinations = { type: 'array', title: 'Destinations', items: { type: 'string', enum: ['twitch', 'youtube'] }, minItems: 1, maxItems: 2 };
    addOn.settings.destinations = ['twitch'];
    addOn.settingsUi = {
      intro: 'Choose the common settings first, then open advanced options only when needed.',
      sections: [
        { title: '1. Quick start', description: 'Common choices', open: true, fields: ['enabled', 'destinations'] },
        { title: '2. Advanced', description: 'Open only when needed', fields: ['heading', 'accent'] },
        { title: '3. Privacy', description: 'Review the provider before enabling.', notice: 'Only explicitly requested text leaves StreamBridge.', links: [{ label: 'Read provider terms', url: 'https://example.com/terms' }], fields: [] },
      ],
      fields: { heading: { visibleWhen: { field: 'enabled', equals: true } } },
    };
    renderAddOns();
  })()`);
  const guidedSettings = page.locator('[data-addon-settings="sample.declarative-settings"]');
  const quickStart = guidedSettings.locator('summary').filter({ hasText: 'Quick start' });
  const advanced = guidedSettings.locator('summary').filter({ hasText: 'Advanced' });
  await expect(quickStart).toBeVisible();
  await expect(advanced).toBeVisible();
  await expect(guidedSettings.getByText('Choose the common settings first', { exact: false })).toBeVisible();
  await expect(guidedSettings.getByLabel('Twitch')).toBeChecked();
  await expect(guidedSettings.getByLabel('YouTube')).not.toBeChecked();
  await expect(guidedSettings.getByLabel('Heading')).not.toBeVisible();
  await guidedSettings.getByRole('button', { name: 'Expand All' }).click();
  await expect(guidedSettings.locator('.addon-settings-section[open]')).toHaveCount(3);
  await guidedSettings.getByRole('button', { name: 'Collapse All' }).click();
  await expect(guidedSettings.locator('.addon-settings-section[open]')).toHaveCount(0);
  await quickStart.click();
  await advanced.click();
  await expect(guidedSettings.getByLabel('Heading')).toBeVisible();
  await guidedSettings.locator('summary').filter({ hasText: 'Privacy' }).click();
  await expect(guidedSettings.getByText('Only explicitly requested text leaves StreamBridge.')).toBeVisible();
  await expect(guidedSettings.getByRole('link', { name: 'Read provider terms' })).toHaveAttribute('href', 'https://example.com/terms');

  await page.evaluate(`(() => {
    const template = state.addOns.find((candidate) => candidate.moduleId === 'sample.declarative-settings');
    const voice = JSON.parse(JSON.stringify(template));
    voice.moduleId = 'thsv.voice-relay'; voice.name = 'Voice Relay'; voice.settings = { voiceAlias: 'THSV Male' };
    const hydration = JSON.parse(JSON.stringify(template));
    hydration.moduleId = 'thsv.village-hydration-station'; hydration.name = 'Hydration Station';
    hydration.configurationSchema.properties = {
      speakerEnabled: { type: 'boolean', title: 'Speaker.bot announcements' },
      voiceAlias: { type: 'string', title: 'Speaker.bot voice alias', maxLength: 80 },
    };
    hydration.settings = { speakerEnabled: true, voiceAlias: '' };
    hydration.settingsUi = { order: ['speakerEnabled', 'voiceAlias'], sections: [{ id: 'controls', title: 'Voice', open: true, fields: ['speakerEnabled', 'voiceAlias'] }] };
    state.addOns.push(voice, hydration); state.selectedAddOnId = hydration.moduleId; renderAddOns();
  })()`);
  const hydrationTriggerReadiness = page.locator('[data-addon-id="thsv.village-hydration-station"] .addon-trigger-readiness');
  await expect(hydrationTriggerReadiness).toContainText('No voice setup');
  await expect(hydrationTriggerReadiness).toContainText('Hydration does not use Voice Control');
  const hydrationVoiceAlias = page.locator('[data-addon-settings="thsv.village-hydration-station"] input[name="voiceAlias"]');
  await expect(hydrationVoiceAlias).toHaveValue('THSV Male');
  await page.evaluate(`(() => { const hydration = state.addOns.find((candidate) => candidate.moduleId === 'thsv.village-hydration-station'); hydration.settings.voiceAlias = 'Hydration Custom'; renderAddOns(); })()`);
  await expect(page.locator('[data-addon-settings="thsv.village-hydration-station"] input[name="voiceAlias"]')).toHaveValue('Hydration Custom');
  await page.evaluate(`(() => { state.liveActions = []; state.addOns = state.addOns.filter((candidate) => !['thsv.voice-relay', 'thsv.village-hydration-station'].includes(candidate.moduleId)); state.selectedAddOnId = 'sample.declarative-settings'; renderAddOns(); })()`);
});

test('wizard configures translation, alert, timer, and scene add-ons', async ({ page, context }) => {
  test.setTimeout(60_000);
  await unlockWizard(page);
  const origin = new URL(page.url()).origin;
  await installPackagedAddOn(page, 'addons/user-translate', 'user-translate.thsv-addon', 'thsv.user-translate');
  const userTranslateSettings = page.locator('[data-addon-settings="thsv.user-translate"]');
  await expect(page.getByRole('article').getByText(`Translate ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.user-translate"] .addon-quick-summary')).toContainText('included commands');
  await expect(page.locator('[data-addon-id="thsv.user-translate"] .addon-quick-summary')).not.toContainText('Setup stepsNone');
  await expect(userTranslateSettings.getByText('One translation add-on, one Streamer.bot action.', { exact: false })).toBeVisible();
  await expect(userTranslateSettings.locator('input[name="enabledPlatforms"][value="twitch"]')).toBeChecked();
  await expect(userTranslateSettings.locator('input[name="enabledPlatforms"][value="youtube"]')).toBeChecked();
  await expect(userTranslateSettings.locator('input[name="enabledPlatforms"][value="kick"]')).toBeChecked();
  await expect(userTranslateSettings.locator('input[name="enabledPlatforms"][value="tiktok"]')).toBeChecked();
  const automaticSection = userTranslateSettings.locator('.addon-settings-section').filter({ hasText: 'Automatically translate these viewer names or IDs' });
  await expect(userTranslateSettings.getByLabel('Translation mode')).toHaveValue('manual');
  await expect(automaticSection).toBeHidden();
  await userTranslateSettings.getByLabel('Translation mode').selectOption('both');
  await expect(automaticSection).toBeVisible();
  await automaticSection.locator('summary').click();
  await expect(userTranslateSettings.getByLabel('Automatically translate these viewer names or IDs')).toBeVisible();
  const quickStartSection = userTranslateSettings.locator('.addon-settings-section').filter({ hasText: 'Choose how translation works' });
  await expect(quickStartSection).toHaveAttribute('open', '');
  await quickStartSection.locator('summary').click();
  await expect(quickStartSection).not.toHaveAttribute('open', '');
  await userTranslateSettings.getByRole('button', { name: 'Save All' }).click();
  await expect(page.locator('#addon-state')).toContainText('Settings saved for thsv.user-translate');
  await expect(page.locator('[data-addon-settings="thsv.user-translate"] .addon-settings-section').filter({ hasText: 'Choose how translation works' })).not.toHaveAttribute('open', '');
  await userTranslateSettings.locator('summary').filter({ hasText: 'Privacy review' }).click();
  await expect(userTranslateSettings.getByText('Only public chat text is sent', { exact: false })).toBeVisible();
  const providerTerms = userTranslateSettings.getByRole('link', { name: 'MyMemory terms' });
  await expect(providerTerms).toHaveAttribute('href', 'https://mymemory.translated.net/terms-and-conditions');
  await expect(providerTerms).toHaveAttribute('rel', 'noreferrer noopener');
  await openAddOnTab(page, 'thsv.user-translate', 'streamerbot');
  const triggerStatus = page.locator('[data-addon-id="thsv.user-translate"] .addon-trigger-readiness .status-chip');
  await expect(triggerStatus).toBeVisible();
  expect(await triggerStatus.evaluate((element) => {
    const style = getComputedStyle(element);
    return { display: style.display, whiteSpace: style.whiteSpace, singleLine: element.scrollHeight <= element.clientHeight };
  })).toEqual({ display: 'flex', whiteSpace: 'nowrap', singleLine: true });
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  await installPackagedAddOn(page, 'addons/automated-shoutouts', 'automated-shoutouts.thsv-addon', 'thsv.automated-shoutouts');
  const shoutoutSettings = page.locator('[data-addon-settings="thsv.automated-shoutouts"]');
  await expect(page.getByRole('article').getByText(`Automated Shoutouts ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.automated-shoutouts"] .addon-runtime-summary')).toContainText('Overlay not connected');
  await expect(shoutoutSettings.locator('summary')).toHaveCount(9);
  await shoutoutSettings.locator('summary').filter({ hasText: 'Platform-colored visual cards' }).click();
  await expect(shoutoutSettings.getByLabel('Show a platform-colored visual card')).toBeChecked();
  await expect(shoutoutSettings.locator('input[name="twitchVisualTriggers"]:checked')).toHaveCount(3);
  await expect(shoutoutSettings.getByRole('checkbox', { name: 'Mod shoutouts', exact: true })).toBeChecked();
  await expect(shoutoutSettings.getByRole('checkbox', { name: 'Daily welcomes', exact: true })).toBeChecked();
  await expect(shoutoutSettings.locator('input[name="overlayPlatforms"]:checked')).toHaveCount(4);
  await expect(page.locator('[data-addon-overlay-url="thsv.automated-shoutouts"]')).toHaveValue(`${origin}/overlay/shoutouts`);
  await page.locator('[data-card-placement="thsv.automated-shoutouts"][data-card-placement-key="cardPosition"]').selectOption('bottom-right', { force: true });
  await page.locator('[data-card-placement="thsv.automated-shoutouts"][data-card-placement-key="cardScale"]').selectOption('large', { force: true });
  await expect(page.locator('[data-addon-overlay-url="thsv.automated-shoutouts"]')).toHaveValue(`${origin}/overlay/shoutouts?cardPosition=bottom-right&cardScale=large`);
  await shoutoutSettings.getByLabel('Show a platform-colored visual card').uncheck();
  await expect(shoutoutSettings.locator('input[name="overlayPlatforms"]').first()).not.toBeVisible();
  await shoutoutSettings.getByLabel('Show a platform-colored visual card').check();
  // Help under settings shows with Tips on.
  if (await page.locator('html').getAttribute('data-tips') !== 'on') await page.locator('#tips-toggle').click();
  await expect(shoutoutSettings.getByText('No clips are retrieved or played', { exact: false })).toBeVisible();
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  await installPackagedAddOn(page, 'addons/subathon-timer', 'subathon-timer.thsv-addon', 'thsv.subathon-timer');
  const subathonSettings = page.locator('[data-addon-settings="thsv.subathon-timer"]');
  await expect(page.getByRole('article').getByText(`Subathon Timer ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(subathonSettings.locator('summary')).toHaveCount(11);
  await expect(subathonSettings.getByLabel('Enable Subathon Timer')).toBeChecked();
  await expect(subathonSettings.locator('input[name="enabledPlatforms"]')).toHaveCount(8);
  await expect(subathonSettings.locator('input[name="enabledPlatforms"][value="streamlabs"]')).toBeChecked();
  await expect(subathonSettings.locator('input[name="enabledPlatforms"][value="kofi"]')).toBeChecked();
  await expect(subathonSettings.locator('input[name="enabledPlatforms"][value="streamelements"]')).toBeChecked();
  await subathonSettings.locator('summary').filter({ hasText: 'Manual controls' }).click();
  await expect(subathonSettings.getByText('Choose how Streamer.bot actions', { exact: false })).toBeVisible();
  await subathonSettings.locator('summary').filter({ hasText: 'Overlay layout' }).click();
  await expect(subathonSettings.getByLabel('Overlay background style')).toHaveValue('glass');
  await expect(page.locator('[data-addon-overlay-url="thsv.subathon-timer"]')).toHaveValue(`${origin}/overlay/subathon`);
  await subathonSettings.locator('summary').filter({ hasText: 'Review before enabling' }).click();
  await expect(subathonSettings.getByText('Import the Subathon Timer package', { exact: false })).toBeVisible();
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  const subathonOverlay = await context.newPage();
  await subathonOverlay.goto(`${origin}/overlay/subathon`);
  await expect(subathonOverlay.locator('#timer-shell')).toBeAttached();
  await expect(subathonOverlay.getByText('LIVE', { exact: true })).toBeAttached();
  await subathonOverlay.close();

  await installPackagedAddOn(page, 'addons/starting-soon-countdown', 'starting-soon-countdown.thsv-addon', 'thsv.starting-soon-countdown');
  const countdownSettings = page.locator('[data-addon-settings="thsv.starting-soon-countdown"]');
  await expect(page.getByRole('article').getByText(`Stream Launch Countdown ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(countdownSettings.locator('summary')).toHaveCount(6);
  await expect(countdownSettings.locator('input[name="durationMinutes"]')).toHaveValue('10');
  await countdownSettings.locator('[data-disclosure-key="addon:thsv.starting-soon-countdown:settings:finish"] > summary').click();
  await expect(countdownSettings.getByLabel('Message shown when the countdown ends')).toHaveValue('The stream is starting now!');
  await expect(countdownSettings.getByLabel('Optional completion tone')).toHaveValue('soft-chime');
  await countdownSettings.locator('summary').filter({ hasText: 'Optional scene switch' }).click();
  await expect(countdownSettings.getByLabel('Run an approved Streamer.bot action at zero')).not.toBeChecked();
  await countdownSettings.locator('summary').filter({ hasText: 'Overlay layout' }).click();
  await expect(countdownSettings.getByLabel('Background style')).toHaveValue('glass');
  await expect(page.locator('[data-addon-overlay-url="thsv.starting-soon-countdown"]')).toHaveValue(`${origin}/overlay/countdown`);
  const countdownOverlay = await context.newPage();
  await countdownOverlay.goto(`${origin}/overlay/countdown`);
  await expect(countdownOverlay.locator('#timer-shell')).toBeAttached();
  await openAddOnTab(page, 'thsv.starting-soon-countdown', 'overlay');
  await page.locator('[data-addon-id="thsv.starting-soon-countdown"]').getByText('Open overlay & test', { exact: true }).click();
  await page.locator('[data-addon-id="thsv.starting-soon-countdown"] [data-preview-addon-overlay="thsv.starting-soon-countdown"]').click();
  await expect(page.locator('#wizard-feedback')).toContainText('Exact-template preview sent for thsv.starting-soon-countdown');
  await expect(page.locator('#wizard-feedback')).toHaveAttribute('data-kind', 'success');
  await expect(countdownOverlay.locator('#timer-shell')).toBeVisible();
  await expect(countdownOverlay.locator('#timer-label')).toHaveText('STARTING SOON');
  await expect(countdownOverlay.locator('#timer-time')).toHaveText('10:00');
  await countdownOverlay.waitForTimeout(1_100);
  await expect(countdownOverlay.locator('#timer-shell')).toBeVisible();
  await page.locator('[data-addon-id="thsv.starting-soon-countdown"] [data-hide-addon-overlay="thsv.starting-soon-countdown"]').click();
  await expect(countdownOverlay.locator('#timer-shell')).toBeHidden();
  await countdownOverlay.close();

  await installPackagedAddOn(page, 'addons/scene-actions', 'scene-actions.thsv-addon', 'thsv.scene-actions');
  const sceneSettings = page.locator('[data-addon-settings="thsv.scene-actions"]');
  await expect(page.getByRole('article').getByText(`Scene Actions ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible({ timeout: 15_000 });
  const sceneTriggerStatus = page.locator('[data-addon-id="thsv.scene-actions"] .addon-trigger-readiness');
  await expect(sceneTriggerStatus).toContainText('Not checked');
  await expect(sceneTriggerStatus).toContainText('OBS Studio > Scene Changed');
  await page.evaluate(`state.liveActions = [{
    id: '18bdc91c-64eb-4787-8be9-6a921b272943', name: 'THSV Scene Actions - Intake',
    group: 'THSV Addon - Scene Actions', enabled: true, triggerCount: 3
  }]; renderAddOns();`);
  await expect(page.locator('[data-addon-id="thsv.scene-actions"] .addon-trigger-readiness')).toContainText('Ready');
  await expect(page.locator('[data-addon-id="thsv.scene-actions"] .addon-trigger-readiness')).toContainText('3 attached triggers reported');
  await page.evaluate(`state.liveActions = [{
    id: '18bdc91c-64eb-4787-8be9-6a921b272943', name: 'THSV Scene Actions - Intake',
    group: 'Old Combined Add-ons', enabled: true, triggerCount: 3
  }]; renderAddOns();`);
  await expect(page.locator('[data-addon-id="thsv.scene-actions"] .addon-trigger-readiness')).toContainText('Setup needed');
  await expect(page.locator('[data-addon-id="thsv.scene-actions"] .addon-trigger-readiness')).toContainText('instead of its expected "THSV Addon - Scene Actions" group');
  await page.evaluate(`state.liveActions = [{
    id: '18bdc91c-64eb-4787-8be9-6a921b272943', name: 'THSV Scene Actions - Intake',
    group: 'THSV Addon - Scene Actions', enabled: true, triggerCount: 3
  }]; renderAddOns();`);
  await sceneSettings.locator('summary').filter({ hasText: 'Scene mappings' }).click();
  await expect(sceneSettings.getByText('Scene-to-action mappings')).toBeVisible();
  await expect(sceneSettings.locator('[data-scene-mapping-row]')).toHaveCount(4);
  await expect(sceneSettings.locator('[data-scene-mapping-field="sceneName"]').first()).toHaveValue('role:starting');
  await expect(sceneSettings.locator('[data-scene-mapping-field="actionId"]').first()).toHaveValue('68fa3646-8b6c-4ef0-bf96-19474de8b620');
  await sceneSettings.getByRole('button', { name: 'Add Mapping' }).click();
  await expect(sceneSettings.locator('[data-scene-mapping-row]')).toHaveCount(5);
  const addedMapping = sceneSettings.locator('[data-scene-mapping-row]').last();
  await addedMapping.locator('[data-scene-mapping-field="provider"]').selectOption('meld');
  await addedMapping.locator('[data-scene-mapping-field="sceneName"]').fill('Intermission');
  await addedMapping.locator('[data-scene-mapping-field="actionId"]').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Save All' }).click();
  await expect(page.locator('[data-addon-settings="thsv.scene-actions"] [data-scene-mapping-row]')).toHaveCount(5);
  await expect(page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).resolves.toBe(true);

  await page.getByRole('button', { name: 'Alerts', exact: true }).click();
  await page.locator('[data-panel="alerts"] summary').filter({ hasText: 'Donations' }).click();
  const kofiIntegration = page.locator('#kofi-integration-content .kofi-donations-integration');
  await expect(kofiIntegration.getByText('Built-in donation provider', { exact: true })).toBeVisible();
  await expect(kofiIntegration.getByText('Installed and updated with THSV StreamBridge', { exact: true })).toBeVisible();
  await expect(kofiIntegration).toContainText('select Ko-fi Donations when creating the one universal Streamer.bot import');
  await expect(kofiIntegration.locator('[data-addon-settings="thsv.kofi-donations"]')).toBeVisible();
  await page.evaluate('state.liveActions = [];');
});

test('Stream Break & End Guard derives its cadence and selects detected scenes without typing', async ({ page }) => {
  test.setTimeout(45_000);
  const detectedScenes = { refreshAvailable: true, providers: {
    obs: { scenes: ['BRB', 'Gameplay', 'Stream Ending'], connections: [] },
    meld: { scenes: ['Meld Break', 'Meld Live', 'Meld Ending'], connections: [] },
    streamlabs: { scenes: ['SLOBS Break', 'SLOBS Live', 'SLOBS Ending'], connections: [] },
  } };
  await page.route('**/wizard/api/scene-catalog*', async (route) => {
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(detectedScenes) });
  });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/stream-session-guard', 'stream-session-guard.thsv-addon', 'thsv.stream-session-guard');
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  // Opening Extensions reloads the list and redraws it; wait for that, or it can redraw over the choices made below.
  await expect(page.locator('#addon-state')).not.toHaveAttribute('aria-busy', 'true');
  const available = await page.evaluate(`state.addOns.some((candidate) => candidate.moduleId === 'thsv.stream-session-guard')`);
  expect(available).toBe(true);
  await page.evaluate(`state.selectedAddOnId = 'thsv.stream-session-guard'; state.sceneCatalog = ${JSON.stringify(detectedScenes)}; renderAddOns();`);

  const settings = page.locator('[data-addon-settings="thsv.stream-session-guard"]');
  await expect(settings).toBeVisible();
  await settings.locator('select[name="provider"]').selectOption('meld');
  await settings.locator('summary').filter({ hasText: 'Plan the stream length' }).click();
  await expect(settings.getByLabel('Maximum stream length (minutes)')).toHaveValue('240');
  await settings.locator('summary').filter({ hasText: 'Schedule breaks' }).click();
  await expect(settings.getByLabel('Break schedule')).toHaveValue('automatic');
  await expect(settings.getByLabel('Manual break interval (minutes)')).not.toBeVisible();
  await expect(settings.getByLabel('Break length (minutes)')).toHaveValue('5');
  await expect(settings.getByLabel('Exact scene name')).toHaveCount(0);

  const breakPicker = settings.locator('[data-scene-name-picker]').filter({ has: page.locator('legend', { hasText: 'Break scene' }) });
  await expect(breakPicker.getByLabel('Detected scene').locator('option')).toHaveText(['Choose a detected scene…', 'Meld Break', 'Meld Ending', 'Meld Live', 'Starting scene (follows Scene roles, not set yet)', 'Main live scene (follows Scene roles, not set yet)', 'Just Chatting scene (follows Scene roles, not set yet)', 'Break scene (follows Scene roles, not set yet)', 'Ending scene (follows Scene roles, not set yet)']);
  await breakPicker.getByLabel('Detected scene').selectOption('Meld Break');
  await expect(breakPicker.getByLabel('Detected scene')).toHaveValue('Meld Break');
  await breakPicker.getByRole('button', { name: 'Refresh scenes' }).click();
  await expect(breakPicker.locator('[data-scene-catalog-status]')).toHaveText('3 exact Meld Studio scene names available. Select one from the detected list.');
});

test('wizard configures raid scouting and chat safety add-ons', async ({ page }) => {
  test.setTimeout(45_000);
  const detectedScenes = { refreshAvailable: true, providers: { obs: { scenes: ['📁 Stream Ending', '🎞 Ending Soon'], connections: [] }, meld: { scenes: [], connections: [] }, streamlabs: { scenes: [], connections: [] } } };
  await page.route('**/wizard/api/scene-catalog*', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(detectedScenes) }));
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/raid-scout', 'raid-scout.thsv-addon', 'thsv.raid-scout');
  const raidScoutSettings = page.locator('[data-addon-settings="thsv.raid-scout"]');
  await expect(page.getByRole('article').getByText(`Raid Scout ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.raid-scout"] .addon-trigger-readiness')).toContainText('No direct trigger needed');
  await expect(raidScoutSettings.locator('summary')).toHaveCount(16);
  await expect(raidScoutSettings.getByLabel('Enable Raid Scout')).toBeChecked();
  await expect(raidScoutSettings.getByLabel('Raid confirmation mode')).toHaveValue('required');
  await expect(raidScoutSettings.getByLabel('Show each search phase on the Raid Scout overlay')).toBeChecked();
  await expect(raidScoutSettings.getByLabel('Play one random clip before starting the confirmed raid')).not.toBeChecked();
  await expect(raidScoutSettings.getByLabel('Ending-scene broadcast app').locator('option')).toHaveText(['OBS Studio']);
  await page.evaluate(`state.broadcastConnections = { connections: [{ provider: 'meld', enabled: true }, { provider: 'streamlabs', enabled: true }] }; renderAddOns();`);
  const renderedRaidScoutSettings = page.locator('[data-addon-settings="thsv.raid-scout"]');
  await renderedRaidScoutSettings.getByLabel('Start raid search').selectOption('scene-change');
  const endingScenePicker = renderedRaidScoutSettings.locator('[data-scene-name-picker]');
  await expect(endingScenePicker.getByLabel('Detected scene')).toBeVisible();
  await expect(endingScenePicker.getByLabel('Detected scene').locator('option')).toHaveText(['Choose a detected scene…', '🎞 Ending Soon', '📁 Stream Ending', 'Starting scene (follows Scene roles, not set yet)', 'Main live scene (follows Scene roles, not set yet)', 'Just Chatting scene (follows Scene roles, not set yet)', 'Break scene (follows Scene roles, not set yet)', 'Ending scene (follows Scene roles, not set yet)']);
  await endingScenePicker.getByLabel('Detected scene').selectOption('📁 Stream Ending');
  await expect(endingScenePicker.getByLabel('Exact scene name')).toHaveValue('📁 Stream Ending');
  await raidScoutSettings.locator('summary').filter({ hasText: 'Where to search' }).click();
  await expect(raidScoutSettings.getByLabel('Search preferred channels')).toBeChecked();
  await raidScoutSettings.locator('summary').filter({ hasText: 'Preferred channels and viewer suggestions' }).click();
  await expect(raidScoutSettings.getByLabel('Permanent preferred Twitch channels')).toBeVisible();
  await expect(raidScoutSettings.getByLabel('Let viewers suggest channels')).not.toBeChecked();
  await expect(raidScoutSettings.getByLabel('Twitch suggestion reward ID')).not.toBeVisible();
  await raidScoutSettings.getByLabel('Let viewers suggest channels').check();
  await expect(raidScoutSettings.getByLabel('Twitch suggestion reward ID')).toBeVisible();
  await expect(raidScoutSettings.getByLabel('Maximum viewer suggestions per stream')).toHaveValue('20');
  // Help under settings shows with Tips on.
  if (await page.locator('html').getAttribute('data-tips') !== 'on') await page.locator('#tips-toggle').click();
  await expect(raidScoutSettings.getByText('Suggestions clear after the stream', { exact: false })).toBeVisible();
  await raidScoutSettings.getByLabel('Search preferred channels').uncheck();
  await expect(raidScoutSettings.getByLabel('Permanent preferred Twitch channels')).not.toBeVisible();
  await raidScoutSettings.locator('summary').filter({ hasText: 'Search limits' }).click();
  await raidScoutSettings.getByLabel('Search followed live channels').uncheck();
  await expect(raidScoutSettings.getByLabel('Maximum followed candidates')).not.toBeVisible();
  await expect(raidScoutSettings.getByLabel('Maximum same-category candidates')).toBeVisible();
  await raidScoutSettings.locator('summary').filter({ hasText: 'Confirmation and chat messages' }).click();
  const noCandidateMessage = raidScoutSettings.locator('textarea[name="noCandidateMessage"]');
  await expect(noCandidateMessage).not.toBeVisible();
  await raidScoutSettings.getByLabel('Post a no-candidate message in Twitch chat').check();
  await expect(noCandidateMessage).toBeVisible();
  await raidScoutSettings.locator('summary').filter({ hasText: 'Optional automatic broadcast ending' }).click();
  await raidScoutSettings.getByLabel('End the broadcast after the raid attempt').check();
  const broadcastApplication = raidScoutSettings.getByLabel('Broadcast application');
  await expect(broadcastApplication).toHaveValue('obs');
  await expect(broadcastApplication.locator('option')).toHaveText(['OBS Studio (including Aitum outputs)', 'Meld Studio', 'Streamlabs Desktop']);
  await broadcastApplication.selectOption('meld');
  await expect(broadcastApplication).toHaveValue('meld');
  await broadcastApplication.selectOption('streamlabs');
  await expect(broadcastApplication).toHaveValue('streamlabs');
  await expect(raidScoutSettings.getByLabel('Provider Stop Streaming action')).toBeVisible();
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  await installPackagedAddOn(page, 'addons/chat-guard', 'chat-guard.thsv-addon', 'thsv.chat-guard');
  const chatGuardSettings = page.locator('[data-addon-settings="thsv.chat-guard"]');
  await expect(page.getByRole('article').getByText(`Chat Guard ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.chat-guard"] .addon-trigger-readiness')).toContainText('Moderation import optional');
  await expect(page.locator('[data-addon-id="thsv.chat-guard"] .addon-trigger-readiness')).toContainText('!guardtrust');
  await expect(chatGuardSettings.locator(':scope > details')).toHaveCount(7);
  await expect(chatGuardSettings).toContainText('Start with safe observation');
  await expect(chatGuardSettings.locator('summary').filter({ hasText: 'Safe beginner setup' })).toBeVisible();
  await expect(chatGuardSettings.locator('summary').filter({ hasText: 'Common spam checks' })).toBeVisible();
  await expect(chatGuardSettings.getByLabel('Turn on safe observation')).not.toBeChecked();
  await page.evaluate(`state.addOns.find((addOn) => addOn.moduleId === 'thsv.chat-guard').enabled = true; renderAddOns();`);
  await openAddOnTab(page, 'thsv.chat-guard', 'data');
  await expect(page.getByText('Optional: trust a specific viewer', { exact: true })).toBeVisible();
  await expect(page.getByText('Moderation dashboard', { exact: true })).toBeVisible();
  await expect(chatGuardSettings.getByLabel('Allow Chat Guard to take automatic actions')).toHaveCount(1);
  await expect(chatGuardSettings.getByLabel('Confirm that I want automatic moderation')).toHaveCount(1);
  await expect(page.locator('[data-disclosure-key="addon:thsv.chat-guard:approved-actions"]')).toContainText('Observation-only users can leave this empty');
  await page.getByText('Optional: trust a specific viewer', { exact: true }).click();
  await expect(page.getByText(/Reply to the viewer's message/u)).toBeVisible();
  await page.getByText('Manual stable-ID fallback', { exact: true }).click();
  await expect(page.locator('[data-chat-guard-trust-form]').getByLabel('Friendly label')).toBeVisible();
  await page.getByText('Moderation dashboard', { exact: true }).click();
  const moderationFilters = page.locator('[data-chat-guard-incident-filters]');
  await expect(moderationFilters.getByLabel('Platform')).toHaveValue('');
  await expect(moderationFilters.getByLabel('Matched rule')).toHaveValue('');
  await expect(moderationFilters.getByLabel('Review')).toHaveValue('');
  await expect(moderationFilters.getByLabel('Action outcome')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Download Report' })).toBeVisible();
  await page.getByText('Test current rules safely', { exact: true }).click();
  await expect(page.getByLabel('Sample public-chat message')).toBeVisible();
  await expect(page.getByLabel('Prior matching messages')).toHaveValue('0');
  await page.getByText('Temporary link permit', { exact: true }).click();
  await expect(page.locator('[data-chat-guard-permit-form]').getByLabel('Stable platform user ID')).toBeVisible();
  await page.getByText('Review by incident ID', { exact: true }).click();
  await expect(page.getByLabel('Decision')).toHaveValue('confirmed');
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.evaluate(`(() => {
    state.addOnRuntime = {
      ...(state.addOnRuntime || {}),
      mainFeatures: {
        ...(state.addOnRuntime?.mainFeatures || {}),
        communityRewards: { sessionActive: true, redemptions: 7, operations: 4, failures: 0, capabilityFailures: 0 },
        communityMessaging: { sessionActive: true, messagesObserved: 23, operations: 5, failures: 1, capabilityFailures: 2, outboundPending: 2 },
      },
      browserOverlay: {
        ...(state.addOnRuntime?.browserOverlay || {}),
        presentationPolicy: { contractVersion: '1.0.0' },
        presentationQueue: { active: null, queued: [{ owner: 'thsv.first-five' }] },
      },
    };
    renderAddOns();
  })()`);
  await expect(page.locator('[data-main-feature="community-rewards"]')).toContainText('7 redemption events · 1 queued overlay');
  await expect(page.locator('[data-main-feature="community-messaging"]')).toContainText('23 chat events · 3 reported issues');
  await expect(page.locator('.main-feature-details')).toHaveCount(7);
  const messagingFeature = page.locator('[data-main-feature="community-messaging"]');
  await messagingFeature.locator('summary').click();
  await expect(messagingFeature).toContainText('Pending sends');
  await expect(messagingFeature).toContainText('2');
  await expect(messagingFeature).toContainText('Shoutouts queued; delivery background');
  await expect(page.locator('[data-main-feature="community-rewards"]')).toContainText('Foreground queue');
  await expect(messagingFeature.getByRole('button', { name: 'Chat Guard' })).toBeVisible();
});

test('wizard configures clip, executable, and hydration add-ons', async ({ page, context }) => {
  test.setTimeout(60_000);
  await unlockWizard(page);
  const origin = new URL(page.url()).origin;
  await installPackagedAddOn(page, 'addons/clip-library-cache', 'clip-library-cache.thsv-addon', 'thsv.clip-library-cache');
  await expect(page.getByRole('article').getByText(`Clip Library Cache ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-main-feature="clip-engine"]')).toContainText('Clip Engine');
  await expect(page.locator('[data-main-feature="clip-engine"]')).toContainText('Clip Library Cache');
  await expect(page.getByLabel('Manage a built-in extension component').locator('optgroup[label="Clip Engine"]')).toHaveCount(1);
  await expect(page.locator('[data-addon-id="thsv.clip-library-cache"] .addon-trigger-readiness')).toContainText('Clip Engine foundation');
  await expect(page.locator('[data-addon-settings="thsv.clip-library-cache"]')).toContainText('The shared clip list for Random Clip Player');
  await expect(page.locator('[data-addon-settings="thsv.clip-library-cache"]')).toContainText('Nothing appears on stream');

  await installPackagedAddOn(page, 'addons/clip-courier', 'clip-courier.thsv-addon', 'thsv.clip-courier');
  await expect(page.getByRole('article').getByText(`Clip Courier ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.clip-courier"] .addon-trigger-readiness')).toContainText('Connect !clip and Discord');
  await expect(page.locator('[data-addon-id="thsv.clip-courier"] .addon-trigger-readiness')).toContainText('30 or 60');
  await expect(page.locator('[data-addon-id="thsv.clip-courier"] .addon-trigger-readiness')).toContainText('No old-library posting');
  await expect(page.locator('[data-addon-id="thsv.clip-courier"] .addon-trigger-readiness')).toContainText('Approve Create Clip below');
  await expect(page.locator('[data-addon-settings="thsv.clip-courier"] select[name="webhookId"][data-discord-webhook-picker]')).toHaveCount(1);
  // Webhook pickers stay a dropdown (not a row of pill buttons), so a long webhook list scrolls instead of wrapping.
  await expect(page.locator('[data-addon-settings="thsv.clip-courier"] select[name="webhookId"]')).not.toHaveAttribute('data-segmented', 'true');
  await expect(page.locator('[data-addon-settings="thsv.clip-courier"] select[name="webhookId"]')).toBeVisible();
  await expect(page.locator('[data-addon-settings="thsv.clip-courier"]')).toContainText('viewer types !clip');
  await expect(page.locator('[data-addon-settings="thsv.clip-courier"]')).not.toContainText('Publish an existing clip');

  await installPackagedAddOn(page, 'addons/village-draw', 'village-draw.thsv-addon', 'thsv.village-draw');
  await expect(page.getByRole('article').getByText(`Giveaway Draw ${STREAMBRIDGE_VERSION}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Built-in extensions', exact: true })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'More extensions', exact: true })).toHaveCount(0);
  // Giveaway Draw ships inside Community Play, so it is listed in that group rather than under More extensions.
  await expect(page.locator('.installed-addon-card').filter({ hasText: 'Giveaway Draw' })).toHaveCount(0);
  await expect(page.getByLabel('Manage a built-in extension component')).toHaveValue('thsv.village-draw');
  await expect(page.locator('[data-main-feature] [data-select-feature-addon="thsv.village-draw"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Extensions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Built-in extension groups', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'More extensions', exact: true })).toHaveCount(0);
  const villageDrawSettings = page.locator('[data-addon-settings="thsv.village-draw"]');
  await expect(villageDrawSettings).toContainText('casual community giveaways');
  await villageDrawSettings.locator('summary').filter({ hasText: 'Who can enter?' }).click();
  await expect(villageDrawSettings.getByLabel('Entry method')).toHaveValue('free-single');
  await expect(villageDrawSettings.getByLabel('Viewer Foundation points per ticket')).toBeHidden();
  await villageDrawSettings.getByLabel('Entry method').selectOption('points-multiple');
  await expect(villageDrawSettings.getByLabel('Viewer Foundation points per ticket')).toBeVisible();
  await expect(villageDrawSettings.getByLabel('Maximum tickets per viewer')).toBeVisible();
  await expect(page.locator('[data-addon-id="thsv.village-draw"] .addon-trigger-readiness')).toContainText('Use the existing chat intakes');
  await expect(page.locator('[data-addon-id="thsv.village-draw"] .addon-trigger-readiness')).toContainText('Direct chat commands');
  await page.evaluate(`state.addOns.find((addOn) => addOn.moduleId === 'thsv.village-draw').enabled = true; renderAddOns();`);
  await openAddOnTab(page, 'thsv.village-draw', 'data');
  await expect(page.getByText('Run the giveaway', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Giveaway' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Redraw' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Panel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refund' })).toBeVisible();
  expect(await page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);

  const executableRoot = 'examples/addons/no-op';
  const descriptor = JSON.parse(await readFile(join(executableRoot, 'module-package.json'), 'utf8')) as { permissions: string[] };
  descriptor.permissions.push('streamerbot.run-approved-action', 'overlay.publish');
  const executableArchive = zipSync({
    'module-package.json': Buffer.from(`${JSON.stringify(descriptor, null, 2)}\n`),
    'dist/index.js': await readFile(join(executableRoot, 'dist/index.js')),
    'schemas/config.json': await readFile(join(executableRoot, 'schemas/config.json')),
  });
  await installAddOnArchive(page, executableArchive, 'no-op.thsv-addon', 'sample.no-op');
  await expect(page.getByRole('article').getByText('Sample No-Op Add-On 1.0.0', { exact: true })).toBeVisible();
  await openAddOnTab(page, 'sample.no-op', 'streamerbot');
  await page.getByText('Approve Streamer.bot actions', { exact: true }).click();
  await expect(page.getByText('Your saved action grants remain active.', { exact: false })).toBeVisible();
  // A live-action scan or extension reload still in flight can redraw over these test actions, so set them until they stick.
  await expect(async () => {
    await expect(page.locator('#addon-state')).not.toHaveAttribute('aria-busy', 'true');
    // The automatic Streamer.bot action scan replaces state.liveActions when it finishes, so let it finish first.
    expect(await page.evaluate('state.addOnActionScan')).not.toBe('running');
    await page.evaluate(`state.liveActions = [
    { id: 'ad3cf90f-b320-5ae2-a493-485a5485e0ce', name: 'THSV Addon - Random Clip Player - Get Clip Download', group: 'THSV Addon - Random Clip Player', enabled: true },
    { id: 'f89e397b-7106-5101-a620-b0f5da4facf9', name: 'THSV Addon - Random Clip Player - Get Clips', group: 'THSV Addon - Random Clip Player', enabled: true },
    { id: 'e32d29f1-fc2a-58e5-a1f2-a7731f29d940', name: 'THSV Command - Lurk', group: 'THSV StreamBridge - Commands', enabled: true },
  ]; renderAddOns();`);
    await expect(page.locator('[data-addon-action-group="sample.no-op"]')).toHaveValue('THSV Addon - Random Clip Player', { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText('No actions approved yet.')).toBeVisible();
  // With no recommended action for this add-on, the manual picker opens on its own after the scan.
  await expect(page.locator('[data-addon-action-grants="sample.no-op"] > details')).toHaveAttribute('open', '');
  const groupPicker = page.locator('[data-addon-action-group="sample.no-op"]');
  const actionPicker = page.locator('[data-addon-action-picker="sample.no-op"]');
  await expect(groupPicker).toHaveValue('THSV Addon - Random Clip Player');
  await expect(actionPicker.locator('option')).toHaveCount(3);
  await expect(actionPicker).not.toContainText('THSV Command - Lurk');
  await groupPicker.selectOption('THSV StreamBridge - Commands');
  await expect(actionPicker.locator('option')).toHaveCount(2);
  await expect(actionPicker).toContainText('THSV Command - Lurk');
  await expect(actionPicker).not.toContainText('Random Clip Player');
  await groupPicker.selectOption('THSV Addon - Random Clip Player');
  await actionPicker.selectOption('f89e397b-7106-5101-a620-b0f5da4facf9');
  await page.getByRole('button', { name: 'Add selected action' }).click();
  await expect(page.locator('.addon-approved-actions')).toContainText('THSV Addon - Random Clip Player - Get Clips');
  await expect(page.locator('.addon-approved-actions')).toContainText('THSV Addon - Random Clip Player');
  await page.evaluate('state.liveActions = []; renderAddOns();');
  await expect(page.locator('.addon-approved-actions')).toContainText('THSV Addon - Random Clip Player - Get Clips');
  await expect(page.locator('.addon-approved-actions')).toContainText('saved grant remains active; status not checked this session');
  await expect(page.getByRole('button', { name: 'Refresh Actions' })).toBeVisible();
  await page.evaluate(`state.liveActions = [{
    id: 'f89e397b-7106-5101-a620-b0f5da4facf9', name: 'My Clip Lookup',
    group: 'Creator Clip Tools', enabled: true
  }]; renderAddOns();`);
  await expect(page.locator('.addon-approved-actions')).toContainText('My Clip Lookup');
  await expect(page.locator('.addon-approved-actions')).toContainText('renamed from THSV Addon - Random Clip Player - Get Clips');
  await expect(page.locator('.addon-approved-actions')).toContainText('moved from THSV Addon - Random Clip Player');
  await acceptStreamBridgeDialogs(page, { times: 1 });
  await page.getByRole('button', { name: 'Save Grants' }).click();
  await expect(page.locator('#wizard-feedback')).toContainText('Action grants saved for sample.no-op', { timeout: 15_000 });
  await openAddOnTab(page, 'sample.no-op', 'overlay');
  await page.getByText('Open overlay & test', { exact: true }).click();
  const overlayUrl = await page.locator('[data-addon-overlay-url="sample.no-op"]').inputValue();
  expect(overlayUrl).toBe(`${origin}/overlay/addons/sample.no-op`);
  const overlay = await context.newPage();
  await overlay.goto(overlayUrl);
  await expect(overlay.getByText('LIVE', { exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'Show Template' }).click();
  await expect(page.locator('#addon-state')).toContainText('Exact-template preview sent for sample.no-op');
  await expect(overlay.getByText('Overlay connection and scoped publication are working.')).toBeVisible();
  await overlay.close();

  await installPackagedAddOn(page, 'addons/village-hydration-station', 'village-hydration-station.thsv-addon', 'thsv.village-hydration-station');
  await page.locator('#addon-selector').selectOption('thsv.village-hydration-station');
  const hydrationCard = page.locator('[data-addon-id="thsv.village-hydration-station"]');
  const visualEditor = hydrationCard.locator('[data-overlay-live-editor="thsv.village-hydration-station"]');
  await expect(visualEditor.getByText('See each change on the real overlay')).toBeVisible();
  await expect(hydrationCard.locator('[data-overlay-visual-target="Water fill inside the bottle or glass"]')).toContainText('Overlay area: Water fill inside the bottle or glass');
  await expect(visualEditor.locator('[data-overlay-draft-state]')).toContainText('Draft preview - not saved');
  const editorOverlay = page.frameLocator('[data-overlay-editor-frame="thsv.village-hydration-station"]');
  await expect(editorOverlay.getByText('PREVIEW', { exact: true })).toBeAttached();
  await expect(editorOverlay.locator('#hydration-shell')).toBeVisible();
  await hydrationCard.locator('input[name="waterColor"]').evaluate((element) => {
    (element as HTMLInputElement).value = '#1266ee';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(visualEditor.locator('[data-overlay-draft-state]')).toContainText('Draft preview - not saved');
  await expect.poll(async () => editorOverlay.locator('#hydration-shell').evaluate((element) => element.style.getPropertyValue('--hydration-water'))).toBe('#1266ee');
  expect(await page.evaluate(`state.addOns.find((candidate) => candidate.moduleId === 'thsv.village-hydration-station').settings.waterColor`)).not.toBe('#1266ee');
  await openAddOnTab(page, 'thsv.village-hydration-station', 'overlay');
  await hydrationCard.getByText('Open overlay & test', { exact: true }).click();
  const hydrationOverlay = await context.newPage();
  await hydrationOverlay.goto(`${origin}/overlay/addons/thsv.village-hydration-station`);
  await hydrationCard.getByRole('button', { name: 'Show Template' }).click();
  await expect(hydrationOverlay.locator('#hydration-shell')).toBeVisible();
  await expect(hydrationOverlay.locator('#hydration-progress')).toHaveAttribute('style', /width:\s*50%/u);
  await hydrationOverlay.close();
});

test('Community Analytics keeps the creator snapshot simple and responsive', async ({ page }) => {
  await page.route('**/wizard/api/community-analytics/admin', async (route) => await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      operation: 'status', trackedViewerCount: 42, retainedSessionCount: 8, engagementScoreEnabled: true, scoreSeason: '2026-08', rankCohortSize: 12,
      current: { startedAt: Date.parse('2026-08-11T19:00:00-05:00'), approximate: false, livePlatforms: ['twitch', 'youtube', 'kick', 'tiktok'], uniqueViewers: 17, counters: { messages: 128, commands: 9, follows: 3, subscriptions: 2, memberships: 1, giftSubscriptions: 2, gifts: 4, cheers: 2, superChats: 1, raids: 1, rewardRedemptions: 6 } },
      recentSessions: [{ startedAt: Date.parse('2026-08-10T19:00:00-05:00'), endedAt: Date.parse('2026-08-10T22:25:00-05:00'), approximate: false, uniqueViewers: 31, counters: { messages: 244, commands: 16, follows: 4 } }],
    }),
  }));
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Community Analytics', exact: true }).click();
  const card = page.locator('[data-panel="community-analytics"] .community-analytics-integration');
  await expect(card.getByText('Always installed', { exact: true })).toBeVisible();
  await expect(card.locator('summary').filter({ hasText: 'Count community activity' })).toBeVisible();
  await expect(card.locator('summary').filter({ hasText: 'Optional participation score' })).toBeVisible();
  await expect(card.locator('summary').filter({ hasText: 'Advanced: exclusions and storage' })).toBeVisible();
  await expect(card.getByText('Live now', { exact: true })).toBeVisible();
  await expect(card.locator('.analytics-key-metrics article')).toHaveCount(3);
  await expect(card.getByText('137', { exact: true })).toBeVisible();
  await expect(card.getByText('22', { exact: true })).toBeVisible();
  await expect(card.getByText('Recent streams', { exact: true })).toBeVisible();
  await expect(card.locator('.analytics-details')).not.toHaveAttribute('open', '');
  await expect(card.getByText('Download detailed reports', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 520, height: 900 });
  await expect(page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).resolves.toBe(true);
});

test('Quote Vault exposes a responsive creator-managed quote library', async ({ page }) => {
  const requests: Array<Record<string, unknown>> = [];
  await page.route('**/wizard/api/quote-vault/admin', async (route) => {
    const request = route.request().postDataJSON() as Record<string, unknown>;
    requests.push(request);
    const approved = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, quotedName: index === 0 ? 'Streamer' : `Villager ${String(index + 1)}`, text: index === 0 ? 'The approved quote' : `Scalable quote number ${String(index + 1)}`, sourcePlatform: index % 2 === 0 ? 'twitch' : 'youtube', submittedBy: 'Moderator', submittedAt: '2026-08-11T19:00:00.000Z', approvedAt: '2026-08-11T19:01:00.000Z', status: 'approved' }));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      contractVersion: '1.0.0', action: request.operation, counts: { approved: approved.length, pending: 1, recoverable: 1 }, capacity: { approved: 100, pending: 20 },
      pending: [{ id: 101, quotedName: 'Viewer', text: 'Please review this quote', sourcePlatform: 'youtube', submittedBy: 'VillageViewer', submittedAt: '2026-08-11T20:00:00.000Z', status: 'pending' }],
      approved,
      deleted: [{ id: 102, quotedName: 'Streamer', text: 'Recoverable quote', sourcePlatform: 'kick', submittedBy: 'Streamer', submittedAt: '2026-08-10T19:00:00.000Z', deletedAt: '2026-08-11T18:00:00.000Z', status: 'deleted' }],
    }) });
  });
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
  await installPackagedAddOn(page, 'addons/quote-vault', 'quote-vault.thsv-addon', 'thsv.quote-vault');
  const card = page.locator('[data-addon-id="thsv.quote-vault"]');
  await openAddOnTab(page, 'thsv.quote-vault', 'data');
  await expect(card.getByText('Quote library', { exact: true })).toBeVisible();
  await expect(card.locator('[data-quote-vault-row]')).toHaveCount(12);
  await expect(card.getByText('Page 1 of 3', { exact: true })).toBeVisible();
  await card.getByLabel('Search quotes').fill('approved quote');
  await expect(card.locator('[data-quote-vault-row]')).toHaveCount(1);
  await expect(card.getByText('The approved quote', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Clear filters' }).click();
  await card.getByRole('tab', { name: /Needs review/u }).click();
  await expect(card.getByText('Please review this quote', { exact: true })).toBeVisible();
  await card.getByRole('tab', { name: /Approved/u }).click();
  await card.locator('[data-quote-vault-add-form] [name="quotedName"]').fill('Creator');
  await card.locator('[data-quote-vault-add-form] [name="text"]').fill('Added from the wizard');
  await card.getByRole('button', { name: 'Add Quote' }).click();
  await expect.poll(() => requests.some((request) => request.operation === 'add' && request.text === 'Added from the wizard')).toBe(true);
  await card.getByText('Export or import quotes', { exact: true }).click();
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^streambridge-quotes-\d{4}-\d{2}-\d{2}\.csv$/u);
  await card.locator('[data-quote-vault-import-form] input[type="file"]').setInputFiles({ name: 'quotes.csv', mimeType: 'text/csv', buffer: Buffer.from('Quote,Author,Date\n"Hello, village",@Sloth,2025-03-01\nSecond line,Owl,\n') });
  await card.getByRole('button', { name: 'Import Quotes' }).click();
  await page.locator('dialog.thsv-dialog[open] button[type=submit]').click();
  await expect.poll(() => requests.find((request) => request.operation === 'import')?.['quotes']).toEqual([{ text: 'Hello, village', quotedName: 'Sloth', submittedAt: '2025-03-01T00:00:00.000Z' }, { text: 'Second line', quotedName: 'Owl' }]);
  await page.setViewportSize({ width: 520, height: 900 });
  await expect(page.locator('.content').evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).resolves.toBe(true);
});

test('approval step scans Streamer.bot and approves the recommended action in one click', async ({ page }) => {
  test.setTimeout(60_000);
  const activateLens = { id: '5b0c7a42-3f1d-4c55-9a1e-2d6f8e4b7c10', name: 'THSV Extension - Face Filters - Activate Lens', group: 'THSV Extension - Face Filters', enabled: true, owned: false };
  const deactivateLens = { id: 'c3a7e2d4-6b1f-4f0a-8e52-9d4b7a1c6e38', name: 'THSV Extension - Face Filters - Deactivate Lens', group: 'THSV Extension - Face Filters', enabled: true, owned: false };
  const voiceActions = ['Set Voice', 'Voice Off', 'Report Voice'].map((label, index) => ({ id: `1213ef34-35b6-4384-a4db-1ad573bd44f${String(index)}`, name: `THSV Extension - Face Filters - ${label}`, group: 'THSV Extension - Face Filters', enabled: true, owned: false }));
  let scans = 0;
  await page.route('**/wizard/api/inspect', async (route) => {
    scans += 1;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ available: true, inspectedAt: new Date().toISOString(), requests: [], actions: [activateLens, deactivateLens, ...voiceActions, { id: 'e32d29f1-fc2a-58e5-a1f2-a7731f29d940', name: 'THSV Command - Lurk', group: 'THSV StreamBridge - Commands', enabled: true }], commands: [] }) });
  });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/face-filters', 'face-filters.thsv-addon', 'thsv.face-filters');
  await openAddOnTab(page, 'thsv.face-filters', 'streamerbot');
  await page.getByText('Approve Streamer.bot actions', { exact: true }).click();
  const grants = page.locator('[data-addon-action-grants="thsv.face-filters"]');
  await expect(grants.locator('.addon-recommended-actions')).toContainText('found in Streamer.bot');
  // Found, so the manual picker stays closed.
  await expect(grants.locator(':scope > details')).not.toHaveAttribute('open', '');
  await acceptStreamBridgeDialogs(page, { times: 1 });
  await grants.getByRole('button', { name: 'Approve recommended (5)' }).click();
  await expect(page.locator('#wizard-feedback')).toContainText('Action grants saved for thsv.face-filters', { timeout: 15_000 });
  await expect(grants.locator('.addon-recommended-actions')).toContainText('approved');
  expect(scans).toBe(1);
});

test('row-list rows saved in an older column layout open in the matching boxes', async ({ page, request }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 2200, height: 1200 });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/face-filters', 'face-filters.thsv-addon', 'thsv.face-filters');
  // A Face Filters lens saved before the Kick and Voicemod boxes existed: Name | lens | !command | reward ID | seconds.
  const saved = await request.put('/wizard/api/addons/thsv.face-filters/settings', {
    headers: { authorization: 'Bearer playwright-control-token-with-32-characters', 'content-type': 'application/json' },
    data: { enabled: false, lenses: ['Banana | Banana | !banana | twitch-banana | 15'] },
  });
  expect(saved.ok()).toBe(true);
  await page.reload();
  await unlockWizard(page);
  await openAddOnTab(page, 'thsv.face-filters', 'settings');
  const cells = page.locator('[data-row-list-editor]').first().locator('[data-row-list-row]').first().locator('[data-row-list-cell]');
  await expect(cells).toHaveCount(7);
  const values = await cells.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(values).toEqual(['Banana', 'Banana', '!banana', 'twitch-banana', '', '15', '']);
});

test('Scene Gates rows use dropdowns and pick Streamer.bot commands by name', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 2200, height: 1200 });
  const hydrate = { id: '0f9a1d6e-1111-4c4c-8a8a-123456789abc', name: '!hydrate', enabled: true, managed: false };
  await page.route('**/wizard/api/inspect', async (route) => {
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ available: true, inspectedAt: new Date().toISOString(), requests: [], actions: [], commands: [hydrate] }) });
  });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/scene-gates', 'scene-gates.thsv-addon', 'thsv.scene-gates');
  await openAddOnTab(page, 'thsv.scene-gates', 'settings');
  const editor = page.locator('[data-addon-settings="thsv.scene-gates"] [data-row-list-editor]');
  await editor.getByRole('button', { name: 'Refresh Commands' }).click();
  await expect(editor.locator('[data-row-list-commands-status]')).toContainText('1 Streamer.bot commands to pick from.');
  await expect(editor.locator('#row-list-streamerbot-commands option')).toHaveAttribute('label', '!hydrate');
  await editor.getByRole('button', { name: 'Add Gate' }).click();
  const row = editor.locator('[data-row-list-row]').first();
  await expect(row.locator('select')).toHaveCount(2);
  await row.getByLabel('Name').fill('Hydrate');
  await row.getByLabel('Command or reward ID', { exact: true }).fill(hydrate.id);
  await expect(row.locator('[data-row-list-note]')).toHaveText('Command: !hydrate');
  await row.getByLabel('Allowed scenes').fill('role:chatting, Music');
  await expect(editor.locator('textarea[name="gates"]')).toHaveValue(`on | Hydrate | command | ${hydrate.id} | role:chatting, Music | `);
  await row.getByLabel('Type').selectOption('check-only');
  await expect(editor.locator('textarea[name="gates"]')).toHaveValue(`on | Hydrate | check-only | ${hydrate.id} | role:chatting, Music | `);
});

test('wizard saves an extension whose layout hides some settings (Prize Wheel)', async ({ page }) => {
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/prize-wheel', 'prize-wheel.thsv-addon', 'thsv.prize-wheel');
  await openAddOnTab(page, 'thsv.prize-wheel', 'settings');
  const wheelSettings = page.locator('[data-addon-settings="thsv.prize-wheel"]');
  await expect(wheelSettings.locator('[name="wheelTitle"]')).toHaveCount(0);
  await wheelSettings.locator('input[name="deliveryPlatforms"][value="facebook"]').check();
  await wheelSettings.getByRole('button', { name: 'Save All' }).click();
  await expect(page.locator('#addon-state')).toContainText('Settings saved for thsv.prize-wheel');
});

test('points list shows names and platforms, edits one viewer at a time and deletes everyone after a confirmation', async ({ page }) => {
  const requests: Array<Record<string, unknown>> = [];
  let cleared = false;
  const rows = [
    { viewerId: 'tiktok-a885e0c5b8e022ad1c467d06', name: '', login: '', platform: 'tiktok', points: 46, level: 1, lastSeenAt: Date.now() - 3 * 86_400_000, linked: false },
    { viewerId: 'twitch-c6241f44c0341803701b3551', name: 'CozySloth', login: 'cozysloth', platform: 'twitch', points: 41, level: 1, lastSeenAt: Date.now() - 600_000, linked: false },
    { viewerId: 'kick-a41b8a91a40fd7bfab121690', name: 'MossyMuffin', login: 'mossymuffin', platform: 'kick', points: 35, level: 1, lastSeenAt: Date.now() - 7_200_000, linked: false },
  ];
  await page.route('**/wizard/api/viewer-foundation/admin', async (route) => {
    const request = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>; requests.push(request);
    if (request['operation'] === 'fill-names') return route.fulfill({ json: { operation: 'fill-names', filled: 0, missing: 1 } });
    if (request['operation'] === 'delete-all') { cleared = true; return route.fulfill({ json: { operation: 'delete-all', removed: 3, removedWaiting: 0 } }); }
    const shown = cleared ? [] : rows;
    return route.fulfill({ json: { operation: 'list', currencyName: 'Acorns', total: shown.length, totalViewers: shown.length, maximumViewers: 2000, page: 1, pages: 1, pageSize: 50, rows: shown, pending: [], pendingTotal: 0 } });
  });
  await unlockWizard(page);
  await page.getByRole('button', { name: 'Viewer Foundation', exact: true }).click();
  const list = page.locator('.points-manager').first();
  await expect(list.locator('.points-row')).toHaveCount(3);
  expect(requests[0]).toEqual({ operation: 'fill-names' });
  const nameless = list.locator('.points-row').first();
  await expect(nameless).toContainText('TikTok viewer (name shows after their next chat)');
  await expect(nameless).not.toContainText('a885e0c5');
  await expect(list.locator('.points-row').nth(1)).toContainText('CozySloth');
  await expect(list.locator('.points-row').nth(1)).toContainText('Twitch');
  await expect(list.locator('[data-points-editor]:visible')).toHaveCount(0);
  await list.locator('.points-row').nth(1).getByRole('button', { name: 'Change' }).click();
  await expect(list.locator('[data-points-editor]:visible')).toHaveCount(1);
  await expect(list.locator('.points-row').nth(1).getByRole('button', { name: 'Take away' })).toBeVisible();
  await list.getByText('Delete everyone', { exact: true }).click();
  await list.getByRole('button', { name: 'Delete all viewers' }).click();
  await expect(list.locator('[data-points-clear-confirm]')).toContainText('Delete all 3 viewers and their points?');
  await list.getByRole('button', { name: 'Yes, delete everyone' }).click();
  await expect(list.locator('[data-points-status]')).toContainText('Deleted 3 viewers');
  await expect(list.locator('.points-row')).toHaveCount(0);
  expect(requests.some((item) => item['operation'] === 'delete-all' && item['approvedByCreator'] === true)).toBe(true);
});

test('extension setup follows the picked streaming app (Streamer Punishments in Meld)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 2200, height: 1200 });
  const meld = { choice: 'meld', app: 'meld', connected: ['meld'], configured: ['meld'], operations: {}, extensions: {} };
  await page.route('**/wizard/api/streaming-app', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(meld) }));
  const checked: unknown[] = [];
  await page.route('**/wizard/api/streaming-app/effects/check', async (route) => {
    checked.push(route.request().postDataJSON());
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ app: 'meld', connected: true, effects: [
      { name: 'Blackout', kind: 'blackout', status: 'ready', detail: 'Found the effect on the layer.', canCreate: false },
      { name: 'Pixelate', kind: 'pixelate', status: 'needs-setup', detail: 'No effect named THSV Pixelate.', canCreate: false },
      { name: 'Barrel roll', kind: 'barrel-roll', status: 'not-available', detail: 'Meld cannot turn a layer.', canCreate: false },
    ] }) });
  });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/streamer-punishments', 'streamer-punishments.thsv-addon', 'thsv.streamer-punishments');
  await expect.poll(async () => await page.evaluate('state.streamingApp?.app')).toBe('meld');
  await page.evaluate('renderAddOns()');
  await openAddOnTab(page, 'thsv.streamer-punishments', 'settings');
  const card = page.locator('[data-addon-id="thsv.streamer-punishments"]');
  const editor = page.locator('[data-addon-settings="thsv.streamer-punishments"] [data-row-list-editor]').first();
  await expect(editor.locator('.row-list-head')).toContainText('Meld layer');
  await expect(editor.locator('.row-list-head')).toContainText('Meld effect');
  // The list starts empty; Add Examples fills in three ideas, once.
  await expect(editor.locator('[data-row-list-row]')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Add Examples' }).click();
  await expect(editor.locator('[data-row-list-row]')).toHaveCount(3);
  await editor.getByRole('button', { name: 'Add Examples' }).click();
  await expect(editor.locator('[data-row-list-row]')).toHaveCount(3);
  // Only Meld's steps are listed, without their "Meld only:" prefix.
  const steps = card.locator('.setup-checklist li');
  await expect(steps.filter({ hasText: 'On each layer, add one Meld effect' })).toHaveCount(1);
  await expect(steps.filter({ hasText: 'Streamer.bot package' })).toHaveCount(0);
  await expect(steps.filter({ hasText: 'only:' })).toHaveCount(0);
  await editor.getByRole('button', { name: 'Check in Meld Studio' }).click();
  await expect(editor.locator('[data-streaming-effects-status]')).toHaveText('1 of 3 effects ready in Meld Studio.');
  await expect(editor.locator('[data-streaming-effect="Barrel roll"] .status-chip')).toHaveText('Not available in Meld Studio');
  await expect(editor.locator('[data-streaming-effect="Pixelate"]')).toContainText('add a pixelate or blur effect');
  expect(checked[0]).toMatchObject({ effects: [{ name: 'Blackout', source: 'Camera', filter: 'Blackout' }, { name: 'Pixelate' }, { name: 'Barrel roll' }] });
});

test('streaming-app setup is translated and reworded in other languages (German, SprigCast)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 2200, height: 1200 });
  await page.addInitScript(() => { localStorage.setItem('thsv.wizard.language', 'de'); (window as unknown as { __thsvEnabledLanguages: string[] }).__thsvEnabledLanguages = ['en', 'de']; });
  const sprigcast = { choice: 'sprigcast', app: 'sprigcast', connected: ['sprigcast'], configured: ['sprigcast'], operations: {}, extensions: {} };
  await page.route('**/wizard/api/streaming-app', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify(sprigcast) }));
  await page.goto('/wizard/');
  await page.locator('#token').fill('playwright-control-token-with-32-characters');
  await page.locator('#login-form button').click();
  await expect(page.locator('#workspace')).toBeVisible();
  const root = isolatedServerRoot(page.url());
  await installAddOnPackage(await packageAddOn('addons/random-clip-player'), join(root, 'addons', 'packages'), true, {}, { stateRoot: join(root, 'addons', 'state') });
  await installAddOnPackage(await packageAddOn('addons/streamer-punishments'), join(root, 'addons', 'packages'), true, {}, { stateRoot: join(root, 'addons', 'state') });
  await page.locator('[data-view="addons"]').first().click();
  await expect.poll(async () => await page.evaluate('state.addOns.some((addOn) => addOn.moduleId === "thsv.streamer-punishments")'), { timeout: 20_000 }).toBe(true);
  await page.evaluate('state.selectedAddOnId = "thsv.streamer-punishments"; renderAddOns();');
  await page.locator('[data-addon-id="thsv.streamer-punishments"] [data-addon-tab="settings"]').click();
  const editor = page.locator('[data-addon-settings="thsv.streamer-punishments"] [data-row-list-editor]').first();
  await expect(editor.getByRole('button', { name: 'In SprigCast prüfen' })).toBeVisible();
  await expect(editor.locator('.row-list-head')).toContainText('SprigCast-Quelle');
  // A translated step that names OBS-only words is reworded for SprigCast after it is translated.
  await page.evaluate('state.selectedAddOnId = "thsv.random-clip-player"; renderAddOns();');
  const steps = page.locator('[data-addon-id="thsv.random-clip-player"] .setup-checklist li');
  await expect(steps.filter({ hasText: 'Webseiten-Quelle /overlay/clips' })).toHaveCount(1);
  await expect(steps.filter({ hasText: 'Browserquelle' })).toHaveCount(0);
  // The overlay tools speak of SprigCast blooms, in German too.
  await page.locator('[data-view="overlay-widgets"]').first().click();
  await expect(page.locator('#overlay-add-all-obs')).toHaveText('Alle zu SprigCast hinzufügen');
  await expect(page.locator('#overlay-starter-scenes-obs')).toHaveText('Blooms erstellen');
});

test('Soundboard adds a sound file from this PC into its row and Random Sound takes a folder path', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 2200, height: 1300 });
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/soundboard', 'soundboard.thsv-addon', 'thsv.soundboard');
  await openAddOnTab(page, 'thsv.soundboard', 'settings');
  const editor = page.locator('[data-addon-settings="thsv.soundboard"] [data-row-list-editor]');
  await expect(editor.locator('[data-row-list-row]')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Add Sound' }).click();
  const row = editor.locator('[data-row-list-row]').first();
  const wav = Buffer.alloc(44 + 800); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 800, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8_000, 24); wav.writeUInt32LE(8_000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(800, 40); wav.fill(128, 44);
  await row.locator('[data-row-list-sound-file]').setInputFiles({ name: 'air_horn.wav', mimeType: 'audio/wav', buffer: wav });
  await expect(page.locator('#addon-state')).toContainText('air_horn.wav added. Save to keep it.');
  await expect(row.getByLabel('Name')).toHaveValue('air horn');
  await expect(row.locator('[data-row-list-sound-note]')).toHaveText('Sound file added (WAV).');
  await row.getByLabel('Chat Command').fill('airhorn');
  await expect(editor.locator('textarea[name="sounds"]')).toHaveValue(/^air horn \| \/overlay\/assets\/[a-f0-9]{64}\.wav \| {2}\| airhorn \| {2}\| $/u);
  await editor.screenshot({ path: testInfo.outputPath('soundboard-row.png') });
  await installPackagedAddOn(page, 'addons/random-sound', 'random-sound.thsv-addon', 'thsv.random-sound');
  await openAddOnTab(page, 'thsv.random-sound', 'settings');
  const folders = page.locator('[data-addon-settings="thsv.random-sound"] [data-row-list-editor]');
  await folders.getByRole('button', { name: 'Add Folder' }).click();
  const folderRow = folders.locator('[data-row-list-row]').first();
  await folderRow.getByLabel('Name').fill('Funny');
  await folderRow.getByLabel('Folder', { exact: true }).fill('C:\\Sounds\\Funny');
  await expect(folders.locator('textarea[name="folders"]')).toHaveValue('Funny | C:\\Sounds\\Funny |  |  |  | ');
  await folders.screenshot({ path: testInfo.outputPath('random-sound-row.png') });
});

test('redemption card overlays pick a size and show one link with one Copy button', async ({ page }) => {
  await unlockWizard(page);
  await installPackagedAddOn(page, 'addons/village-roll-call', 'village-roll-call.thsv-addon', 'thsv.village-roll-call');
  const card = page.locator('[data-addon-id="thsv.village-roll-call"]');
  await openAddOnTab(page, 'thsv.village-roll-call', 'overlay');
  await card.locator('details:not([open]) > summary').evaluateAll((list) => list.forEach((summary) => (summary as HTMLElement).click()));
  const link = card.locator('[data-addon-overlay-url="thsv.village-roll-call:picked"]');
  await expect(link).toHaveValue(/\/overlay\/addons\/thsv\.village-roll-call\?cardSize=compact$/);
  await expect(card.locator('[data-copy-addon-overlay="thsv.village-roll-call:picked"]')).toHaveCount(1);
  await card.locator('[data-overlay-size-select]').selectOption({ label: 'Regular vertical' });
  await expect(link).toHaveValue(/cardSize=regular&cardOrientation=vertical$/);
  await expect(card.locator('[data-overlay-size-hint]')).toHaveText('Source size: 574 × 980');
  await expect(card.getByText('Share One Source', { exact: true })).toBeVisible();
});
