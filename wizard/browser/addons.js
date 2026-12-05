async function fetchAddOnRuntimeDiagnostics() {
  try {
    const response = await fetch('/diagnostics');
    if (!response.ok) throw new Error(`Runtime diagnostics failed (${response.status})`);
    return await response.json();
  } catch {
    return null;
  }
}

function counted(value, singular, plural = `${singular}s`) {
  return `${value} ${value === 1 ? singular : plural}`;
}

async function waitForAddOnOverlayClient(moduleId, timeoutMs = 1_500) {
  const deadline = Date.now() + timeoutMs;
  do {
    const runtime = await fetchAddOnRuntimeDiagnostics();
    if (runtime) state.addOnRuntime = runtime;
    const clients = state.addOnRuntime?.browserOverlay?.addOnClients?.[moduleId] || 0;
    if (clients > 0 || Date.now() >= deadline) return clients;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  return 0;
}

function prepareExtensionAndAddOnWorkspace() {
  const panel = document.querySelector('[data-panel="addons"]');
  const nav = document.querySelector('[data-view="addons"]');
  if (!panel) return;
  if (nav) nav.textContent = 'All Extensions';
  const title = panel.querySelector('.title-row h2');
  const intro = panel.querySelector('.title-row .clamp-text');
  if (title) title.textContent = 'Extensions';
  if (intro) intro.textContent = 'Every feature in one place. Turn on what you use, then restart.';
  const sections = [...panel.querySelectorAll(':scope > section.transaction')];
  const inventoryHeading = sections.find((section) => section.querySelector('#addon-list'))?.querySelector('h3');
  if (inventoryHeading) inventoryHeading.textContent = 'Manage';
}

function bindViewerFoundationPage() {
  const panel = document.querySelector('[data-panel="viewer-foundation"]');
  const form = panel?.querySelector('[data-addon-settings="thsv.viewer-foundation"]');
  if (form) {
    form.addEventListener('submit', saveAddOnSettings);
    form.querySelectorAll('[data-addon-sections]').forEach((button) => button.addEventListener('click', () => {
      const open = button.dataset.addonSections === 'expand';
      form.querySelectorAll('.addon-settings-section').forEach((section) => { section.open = open; });
    }));
    form.addEventListener('change', () => updateAddOnFieldVisibility(form));
    updateAddOnFieldVisibility(form);
  }
  bindPointsManager();
  panel?.querySelector('[data-viewer-admin-status]')?.addEventListener('click', refreshViewerFoundationStatus);
  panel?.querySelector('[data-viewer-admin-audit]')?.addEventListener('click', refreshViewerFoundationAudit);
  panel?.querySelector('[data-viewer-search-id-form]')?.addEventListener('submit', searchViewerFoundationId);
  panel?.querySelector('[data-viewer-search-account-form]')?.addEventListener('submit', searchViewerFoundationAccount);
  panel?.querySelector('[data-viewer-link-form]')?.addEventListener('submit', addViewerFoundationLink);
  panel?.querySelectorAll('[data-viewer-link-remove]').forEach((button) => button.addEventListener('click', removeViewerFoundationLink));
  panel?.querySelector('[data-viewer-export-form]')?.addEventListener('submit', exportViewerFoundationRecord);
  panel?.querySelector('[data-viewer-correction-form]')?.addEventListener('submit', correctViewerFoundationRecord);
  panel?.querySelector('[data-viewer-undo-form]')?.addEventListener('submit', undoViewerFoundationCorrection);
  panel?.querySelector('[data-viewer-delete-form]')?.addEventListener('submit', deleteViewerFoundationRecord);
  panel?.querySelector('[data-viewer-migration-preview]')?.addEventListener('click', previewViewerFoundationMigration);
  panel?.querySelector('[data-viewer-migration-apply]')?.addEventListener('click', applyViewerFoundationMigration);
}

function renderViewerFoundationPage() {
  const content = byId('viewer-foundation-content');
  const integration = state.viewerFoundation;
  if (!content) return;
  if (!integration) { content.innerHTML = '<p class="notice">Viewer Foundation information is unavailable. Refresh after confirming StreamBridge is running.</p>'; return; }
  const fields = renderAddOnSettings(integration);
  const settingsIntro = typeof integration.settingsUi?.intro === 'string' && integration.settingsUi.intro.trim()
    ? integration.settingsUi.intro : 'Choose how viewer identity, activity, progression, and commands work across the Bridge.';
  content.innerHTML = `<article class="item addon-card viewer-foundation-integration"><div class="addon-card-header"><div><p class="addon-kicker">Required Bridge integration</p><h3>${safe(integration.name)} <small>${safe(integration.version)}</small></h3><p class="addon-version">Installed and updated with THSV StreamBridge</p></div><div class="addon-card-status"><span class="status-chip status-ready">Always installed</span>${renderAddOnRuntimeStatus(integration)}</div></div><p class="addon-description">${safe(integration.description)}</p><div class="foundation-principles"><span><strong>One identity</strong><small>Stable account IDs across enabled platforms</small></span><span><strong>One balance</strong><small>Shared points authority for Bridge features</small></span><span><strong>Private by design</strong><small>No chat text, display names, avatars, or OAuth data</small></span></div><details class="form-section addon-settings-shell addon-step" data-disclosure-key="integration:viewer-foundation:settings" open><summary><span><strong>Foundation settings</strong><small>Viewer points and levels for every feature.</small></span></summary><form class="addon-settings" data-addon-settings="thsv.viewer-foundation"><div class="addon-settings-heading"><p class="addon-settings-intro">${safe(settingsIntro)}</p><div class="button-row"><button type="button" class="ghost compact" data-addon-sections="expand">Expand All</button><button type="button" class="ghost compact" data-addon-sections="collapse">Collapse All</button></div></div>${fields}<div class="addon-settings-save"><button type="submit">Save foundation settings</button><small>Your data is kept. Restart once to apply.</small></div></form></details>${renderViewerFoundationAdmin(integration)}</article>`;
  restoreDisclosureStates(content);
  bindViewerFoundationPage();
}

async function loadViewerFoundation() {
  const status = byId('viewer-foundation-state');
  if (!status) return;
  status.setAttribute('aria-busy', 'true');
  status.textContent = 'Loading the built-in viewer foundation…';
  try {
    const result = await api('/wizard/api/viewer-foundation');
    state.viewerFoundation = result.integration;
    renderViewerFoundationPage();
    status.textContent = 'Built in. Your data is kept.';
  } catch (error) {
    state.viewerFoundation = null;
    renderViewerFoundationPage();
    status.textContent = `Viewer Foundation is unavailable: ${error.message}`;
  } finally { status.removeAttribute('aria-busy'); }
}

function bindCommunityAnalyticsPage() {
  const panel = document.querySelector('[data-panel="community-analytics"]');
  const form = panel?.querySelector('[data-addon-settings="thsv.community-analytics"]');
  if (form) {
    form.addEventListener('submit', saveAddOnSettings);
    form.querySelectorAll('[data-addon-sections]').forEach((button) => button.addEventListener('click', () => {
      const open = button.dataset.addonSections === 'expand';
      form.querySelectorAll('.addon-settings-section').forEach((section) => { section.open = open; });
    }));
    form.addEventListener('change', () => updateAddOnFieldVisibility(form));
    updateAddOnFieldVisibility(form);
  }
  panel?.querySelector('[data-analytics-admin-status]')?.addEventListener('click', refreshCommunityAnalyticsStatus);
  panel?.querySelector('[data-analytics-export-form]')?.addEventListener('submit', exportCommunityAnalyticsRecord);
  panel?.querySelector('[data-analytics-delete-form]')?.addEventListener('submit', deleteCommunityAnalyticsRecord);
  panel?.querySelectorAll('[data-analytics-report]').forEach((button) => button.addEventListener('click', downloadCommunityAnalyticsReport));
  if (panel?.querySelector('[data-analytics-admin-output]')) void refreshCommunityAnalyticsStatus();
}

function renderCommunityAnalyticsPage() {
  const content = byId('community-analytics-content');
  const integration = state.communityAnalytics;
  if (!content) return;
  if (!integration) { content.innerHTML = '<p class="notice">Community Analytics information is unavailable. Refresh after confirming StreamBridge is running.</p>'; return; }
  const fields = renderAddOnSettings(integration);
  const settingsIntro = typeof integration.settingsUi?.intro === 'string' && integration.settingsUi.intro.trim()
    ? integration.settingsUi.intro : 'Choose which private cross-platform activity is counted and retained locally.';
  content.innerHTML = `<article class="item addon-card community-analytics-integration"><div class="addon-card-header"><div><p class="addon-kicker">Built-in Bridge integration</p><h3>${safe(integration.name)} <small>${safe(integration.version)}</small></h3><p class="addon-version">Installed and updated with THSV StreamBridge</p></div><div class="addon-card-status"><span class="status-chip status-ready">Always installed</span>${renderAddOnRuntimeStatus(integration)}</div></div><p class="addon-description">${safe(integration.description)}</p><div class="foundation-principles"><span><strong>Private counts</strong><small>No names, chat text, avatars, or financial amounts</small></span><span><strong>Shared insight</strong><small>Viewer Spotlight and future features use one provider</small></span><span><strong>Bounded history</strong><small>Automatic limits prevent unbounded local growth</small></span></div><details class="form-section addon-settings-shell addon-step" data-disclosure-key="integration:community-analytics:settings" open><summary><span><strong>Analytics settings</strong><small>Private activity counts for your community.</small></span></summary><form class="addon-settings" data-addon-settings="thsv.community-analytics"><div class="addon-settings-heading"><p class="addon-settings-intro">${safe(settingsIntro)}</p><div class="button-row"><button type="button" class="ghost compact" data-addon-sections="expand">Expand All</button><button type="button" class="ghost compact" data-addon-sections="collapse">Collapse All</button></div></div>${fields}<div class="addon-settings-save"><button type="submit">Save analytics settings</button><small>Your history is kept. Restart once to apply.</small></div></form></details>${renderCommunityAnalyticsAdmin(integration)}</article>`;
  restoreDisclosureStates(content);
  bindCommunityAnalyticsPage();
}

async function loadCommunityAnalytics() {
  const status = byId('community-analytics-state');
  if (!status) return;
  status.setAttribute('aria-busy', 'true');
  status.textContent = 'Loading built-in Community Analytics…';
  try {
    const result = await api('/wizard/api/community-analytics');
    state.communityAnalytics = result.integration;
    renderCommunityAnalyticsPage();
    status.textContent = 'Built in. Your data is kept.';
  } catch (error) {
    state.communityAnalytics = null;
    renderCommunityAnalyticsPage();
    status.textContent = `Community Analytics is unavailable: ${error.message}`;
  } finally { status.removeAttribute('aria-busy'); }
}

function bindKofiDonationsIntegration() {
  const content = byId('kofi-integration-content');
  const form = content?.querySelector('[data-addon-settings="thsv.kofi-donations"]');
  if (!form) return;
  form.addEventListener('submit', saveAddOnSettings);
  form.querySelectorAll('[data-addon-sections]').forEach((button) => button.addEventListener('click', () => {
    const open = button.dataset.addonSections === 'expand';
    form.querySelectorAll('.addon-settings-section').forEach((section) => { section.open = open; });
  }));
  form.addEventListener('change', () => updateAddOnFieldVisibility(form));
  updateAddOnFieldVisibility(form);
}

function renderKofiDonationsIntegration() {
  const content = byId('kofi-integration-content');
  const integration = state.kofiDonations;
  if (!content) return;
  if (!integration) { content.innerHTML = '<p class="notice">Ko-fi provider information is unavailable. Refresh after confirming StreamBridge is running.</p>'; return; }
  const fields = renderAddOnSettings(integration);
  const settingsIntro = typeof integration.settingsUi?.intro === 'string' && integration.settingsUi.intro.trim()
    ? integration.settingsUi.intro : 'Connect Ko-fi through Streamer.bot, then choose the public information its alerts may display.';
  const enabled = integration.settings?.enabled === true;
  content.innerHTML = `<article class="item addon-card kofi-donations-integration"><div class="addon-card-header"><div><p class="addon-kicker">Built-in donation provider</p><h3>${safe(integration.name)} <small>${safe(integration.version)}</small></h3><p class="addon-version">Installed and updated with THSV StreamBridge</p></div><div class="addon-card-status"><span class="status-chip ${enabled ? 'status-ready' : 'status-neutral'}">${enabled ? 'Intake enabled' : 'Intake off'}</span>${renderAddOnRuntimeStatus(integration)}</div></div><p class="addon-description">${safe(integration.description)}</p><details class="form-section addon-settings-shell addon-step" data-disclosure-key="integration:kofi-donations:settings" open><summary><span><strong>Ko-fi connection and privacy</strong><small>Enable intake only after Streamer.bot has received the verified Ko-fi webhook.</small></span></summary><form class="addon-settings" data-addon-settings="thsv.kofi-donations"><div class="addon-settings-heading"><p class="addon-settings-intro">${safe(settingsIntro)}</p><div class="button-row"><button type="button" class="ghost compact" data-addon-sections="expand">Expand All</button><button type="button" class="ghost compact" data-addon-sections="collapse">Collapse All</button></div></div>${fields}<div class="addon-settings-save"><button type="submit">Save Ko-fi provider settings</button><small>Restart once to apply.</small></div></form></details></article>`;
  restoreDisclosureStates(content);
  bindKofiDonationsIntegration();
}

async function loadKofiDonationsIntegration() {
  const content = byId('kofi-integration-content');
  if (!content) return;
  try {
    const result = await api('/wizard/api/kofi-donations');
    state.kofiDonations = result.integration;
  } catch {
    state.kofiDonations = null;
  }
  renderKofiDonationsIntegration();
}

async function loadAddOns() {
  prepareExtensionAndAddOnWorkspace();
  const status = byId('addon-state');
  status.setAttribute('aria-busy', 'true');
  status.textContent = 'Verifying installed extensions...';
  try {
    const [result, runtime, sceneCatalog, discordWebhooks, streamingApp, overlayOutput] = await Promise.all([
      api('/wizard/api/addons'),
      fetchAddOnRuntimeDiagnostics(),
      api('/wizard/api/scene-catalog').catch(() => null),
      api('/wizard/api/discord-webhooks').catch(() => null),
      api('/wizard/api/streaming-app').catch(() => null),
      api('/wizard/api/overlay-output').catch(() => null),
    ]);
    state.overlayOutput = overlayOutputMap(overlayOutput);
    state.sceneCatalog = sceneCatalog;
    state.streamingApp = streamingApp;
    state.discordWebhooks = Array.isArray(discordWebhooks?.webhooks) ? discordWebhooks.webhooks : [];
    let acceptanceResult = { acceptance: {} };
    try { acceptanceResult = await api('/wizard/api/addons/acceptance'); }
    catch (error) {
      // A 2.5 wizard can be hot-updated over a 2.4 service. Inventory and settings remain usable;
      // only the newer creator-facing acceptance ledger stays unavailable until the core updates.
      if (!/not found/iu.test(String(error?.message || error))) throw error;
    }
    state.addOns = result.addOns;
    // The free and Pro split is only labelled during the beta; an older service without the plan shows no labels.
    try { state.plan = (await api('/wizard/api/licence'))?.plan ?? null; } catch { state.plan = null; }
    if (typeof setOverlaySetupInventory === 'function') setOverlaySetupInventory(state.addOns);
    state.addOnFeatureFamilies = Array.isArray(result.featureFamilies) ? result.featureFamilies : Array.isArray(runtime?.mainFeatures?.catalog) ? runtime.mainFeatures.catalog : [];
    state.featureMigrations = Array.isArray(result.featureMigrations) ? result.featureMigrations : [];
    state.addOnRuntime = runtime;
    const activatedModuleIds = syncAddOnRestartState(runtime?.startedAt);
    state.addOnAcceptance = acceptanceResult.acceptance || {};
    if (!state.addOnActionDrafts) state.addOnActionDrafts = {};
    if (!state.addOnActionGroupDrafts) state.addOnActionGroupDrafts = {};
    if (!state.addOnActionNameCache) state.addOnActionNameCache = loadAddOnActionNameCache();
    const installedIds = new Set(state.addOns.map((addOn) => addOn.moduleId));
    for (const id of Object.keys(state.addOnActionDrafts)) if (!installedIds.has(id)) delete state.addOnActionDrafts[id];
    for (const id of Object.keys(state.addOnActionGroupDrafts)) if (!installedIds.has(id)) delete state.addOnActionGroupDrafts[id];
    if (state.selectedAddOnId && !state.addOns.some((addOn) => addOn.moduleId === state.selectedAddOnId)) state.selectedAddOnId = '';
    if (!state.selectedAddOnId && state.addOns.length) state.selectedAddOnId = state.addOns[0].moduleId;
    renderAddOns();
    renderSceneRoles();
    void refreshSceneCatalogOnOpen();
    const pending = state.addOnRestartRequiredIds.size;
    const runtimeSummary = runtime ? `${runtime.ready ? 'Everything is running' : 'Something needs attention (see Diagnostics)'}; ${counted(runtime.browserOverlay?.clients || 0, 'overlay')} open in OBS or a browser.` : 'Status is unavailable right now; your saved settings still work.';
    const managed = managedExtensionIds();
    const extensionCount = state.addOns.filter((addOn) => managed.has(addOn.moduleId)).length;
    const installedAddOnCount = state.addOns.length - extensionCount;
    const switchedOn = state.addOns.filter((addOn) => addOn.enabled === true).length;
    status.textContent = `${counted(state.addOnFeatureFamilies.length, 'built-in extension group')}, ${counted(switchedOn, 'extension')} switched on${installedAddOnCount ? ` (plus ${counted(installedAddOnCount, 'stand-alone extension')})` : ''}. ${runtimeSummary}${pending ? ` Restart StreamBridge to apply ${counted(pending, 'pending component change')}.` : ''}`;
    if (activatedModuleIds.length > 0) void verifyActivatedAddOnChanges(activatedModuleIds);
  } catch (error) {
    state.addOns = [];
    state.addOnFeatureFamilies = [];
    state.featureMigrations = [];
    state.addOnRuntime = null;
    renderAddOns();
    status.textContent = `Inventory unavailable: ${error.message}. Nothing was changed. Confirm StreamBridge is running, then press Refresh.`;
  } finally {
    status.removeAttribute('aria-busy');
  }
}

const ADD_ON_RESTART_STORAGE_KEY = 'thsv-addon-restart-required-v1';

function readAddOnRestartState() {
  try {
    const value = JSON.parse(sessionStorage.getItem(ADD_ON_RESTART_STORAGE_KEY) || 'null');
    return value && Array.isArray(value.moduleIds) ? value : { startedAt: '', moduleIds: [] };
  } catch {
    return { startedAt: '', moduleIds: [] };
  }
}

function syncAddOnRestartState(startedAt) {
  const pending = readAddOnRestartState();
  if (pending.startedAt && startedAt && pending.startedAt !== startedAt) {
    sessionStorage.removeItem(ADD_ON_RESTART_STORAGE_KEY);
    state.addOnRestartRequiredIds = new Set();
    return pending.moduleIds;
  }
  state.addOnRestartRequiredIds = new Set(pending.moduleIds);
  return [];
}

async function verifyActivatedAddOnChanges(moduleIds) {
  try {
    const result = await api('/wizard/api/preflight');
    const actionIssues = (result.addOnActionReadiness?.actions || []).filter((item) => moduleIds.includes(item.moduleId) && !item.ready);
    const sceneIssues = (result.sceneConfiguration?.checks || []).filter((item) => moduleIds.includes(item.moduleId) && !item.ready);
    const ready = actionIssues.length === 0 && sceneIssues.length === 0;
    reportAddOnFeedback(ready
      ? `Applied and verified ${moduleIds.length} changed feature${moduleIds.length === 1 ? '' : 's'} without sending visible overlay, chat, raid, ad, or broadcast commands.`
      : `Changes are active, but verification found ${actionIssues.length} action issue${actionIssues.length === 1 ? '' : 's'} and ${sceneIssues.length} scene issue${sceneIssues.length === 1 ? '' : 's'}. Open Diagnostics before streaming.`, ready ? 'success' : 'warning');
  } catch (error) { reportAddOnFeedback(`Changes are active, but the post-restart verification could not finish: ${error.message}`, 'warning'); }
}

function markAddOnRestartRequired(moduleId) {
  state.addOnRestartRequiredIds.add(moduleId);
  sessionStorage.setItem(ADD_ON_RESTART_STORAGE_KEY, JSON.stringify({
    startedAt: state.addOnRuntime?.startedAt || readAddOnRestartState().startedAt || '',
    moduleIds: [...state.addOnRestartRequiredIds],
  }));
}

function renderPendingAddOnChanges() {
  if (state.addOnRestartRequiredIds.size === 0) return '';
  const affected = [...state.addOnRestartRequiredIds].map((moduleId) => state.addOns.find((item) => item.moduleId === moduleId)?.name || moduleId);
  return `<section class="notice addon-pending-activation" role="status"><strong>Restart required</strong><p>Saved changes are waiting for: ${affected.map(safe).join(', ')}. The active runtime and your current settings stay unchanged until an offline restart.</p><button type="button" data-apply-addon-changes>Apply changes and verify</button></section>`;
}

function reportAddOnFeedback(message, kind = 'success', button) {
  const status = button?.closest?.('[data-panel="viewer-foundation"]') ? byId('viewer-foundation-state') : byId('addon-state');
  if (status) status.textContent = message;
  showWizardFeedback(message, kind, button);
}

function addOnRuntimeModule(moduleId) {
  return state.addOnRuntime?.modules?.find((module) => module.moduleId === moduleId);
}

function renderAddOnRuntimeStatus(addOn) {
  if (addOn.health === 'rejected') return '<span class="status-chip status-warning">Package rejected</span>';
  if (state.addOnRestartRequiredIds.has(addOn.moduleId)) return '<span class="status-chip status-neutral">Restart required</span>';
  if (!addOn.enabled) return '<span class="status-chip status-neutral">Disabled</span>';
  const runtime = addOnRuntimeModule(addOn.moduleId);
  if (!state.addOnRuntime) return '<span class="status-chip status-neutral">Runtime unknown</span>';
  if (!runtime) return '<span class="status-chip status-warning">Not loaded</span>';
  if (runtime.status === 'healthy') return '<span class="status-chip status-ready">Runtime healthy</span>';
  return `<span class="status-chip status-warning">${safe(addOnOptionLabel(runtime.status || 'Needs Attention'))}</span>`;
}

function renderAddOnRuntimeSummary(addOn) {
  if (addOn.health === 'rejected') return '';
  const pending = state.addOnRestartRequiredIds.has(addOn.moduleId);
  const runtime = addOnRuntimeModule(addOn.moduleId);
  const moduleMessage = pending
    ? '<strong>Saved change pending:</strong> restart StreamBridge, then refresh this page to verify the active module.'
    : !addOn.enabled
      ? '<strong>Module disabled:</strong> enable it and restart StreamBridge before testing.'
      : runtime?.status === 'healthy'
        ? '<strong>Module:</strong> healthy in the running StreamBridge process.'
        : runtime
          ? `<strong>Module needs attention:</strong> ${safe(runtime.message || addOnOptionLabel(runtime.status || 'unknown status'))}.`
          : '<strong>Module not loaded:</strong> restart StreamBridge. If it remains missing, inspect the package status and daily log.';
  const addOnOverlayClients = state.addOnRuntime?.browserOverlay?.addOnClients?.[addOn.moduleId] || 0;
  const overlayMessage = addOn.permissions.includes('overlay.publish')
    ? addOnOverlayClients > 0
      ? `<span><strong>Overlay connected:</strong> ${safe(addOnOverlayClients)} browser-source instance${addOnOverlayClients === 1 ? '' : 's'} registered for this extension. Send a preview below for a final visual check.</span>`
      : state.addOnRuntime?.browserOverlay?.clients > 0
        ? '<span><strong>This overlay is not connected:</strong> the shared transport is running for another source, but this extension did not register an OBS browser source. Add or refresh its URL below.</span>'
        : '<span><strong>Overlay not connected:</strong> add or open the browser-source URL below, then send a preview. Saving settings alone cannot make OBS display it.</span>'
    : '';
  const serviceMessage = !state.addOnRuntime
    ? '<span><strong>Runtime diagnostics unavailable:</strong> refresh the page after confirming StreamBridge is running.</span>'
    : state.addOnRuntime.ready
      ? ''
      : '<span><strong>Bridge not ready:</strong> review Connections and Diagnostics before testing this extension.</span>';
  const tone = pending || !addOn.enabled || !runtime || runtime.status !== 'healthy' || (addOn.permissions.includes('overlay.publish') && addOnOverlayClients === 0) ? 'warning' : 'ready';
  return `<div class="addon-runtime-summary status-${tone}" role="status"><span>${moduleMessage}</span>${overlayMessage}${serviceMessage}</div>`;
}

// A platform the streamer has not turned on under Platforms. Its tick does nothing until it is turned on.
function platformTurnedOff(entry) {
  const platforms = typeof state === 'object' ? state?.overview?.configuration?.platforms : undefined;
  return ['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].includes(entry) && platforms?.[entry] !== undefined && platforms[entry].enabled !== true;
}
function addOnOptionLabel(value) {
  const knownLabels = { youtube: 'YouTube', tiktok: 'TikTok', tikfinity: 'TikFinity', streamerbot: 'Streamer.bot', streamelements: 'StreamElements', kofi: 'Ko-fi' };
  const normalized = String(value).toLowerCase();
  return knownLabels[normalized] || String(value).replaceAll('-', ' ').replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

function addOnVisibilityAttributes(ui) {
  const condition = ui?.visibleWhen;
  if (!condition || typeof condition.field !== 'string') return '';
  if (Object.hasOwn(condition, 'equals')) return ` data-addon-visible-field="${safe(condition.field)}" data-addon-visible-value="${safe(JSON.stringify(condition.equals))}"`;
  if (Array.isArray(condition.in) && condition.in.length > 0) return ` data-addon-visible-field="${safe(condition.field)}" data-addon-visible-values="${safe(JSON.stringify(condition.in))}"`;
  return '';
}

function safeAddOnLink(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function renderAddOnTrustLinks(trust = {}) {
  const links = [
    ['Source', trust.sourceUrl],
    ['Support', trust.supportUrl],
    ['Updates', trust.updateManifestUrl],
    ['Revocations', trust.revocationListUrl],
  ].map(([label, value]) => {
    const href = safeAddOnLink(value);
    return href ? `<a href="${safe(href)}" target="_blank" rel="noreferrer noopener">${safe(label)}</a>` : '';
  }).filter(Boolean).join('');
  const publisher = trust.publisherId ? `<small><strong>Publisher ID:</strong> ${safe(trust.publisherId)}</small>` : '';
  if (!links && !publisher) return '<p class="notice">No publisher update or revocation metadata is declared.</p>';
  return `<div class="addon-trust-links">${publisher}${links ? `<div class="button-row">${links}</div>` : ''}</div>`;
}

function renderAddOnUpdate(addOn) {
  const update = state.addOnUpdates?.addOns?.find((entry) => entry.moduleId === addOn.moduleId);
  if (!update) return '';
  const labels = {
    current: 'Current',
    'update-available': 'Update Available',
    'requires-newer-core': 'Core update required',
    'publisher-mismatch': 'Publisher mismatch',
    revoked: 'Revoked',
    'not-listed': 'Not in official index',
    rejected: 'Local package rejected',
  };
  const version = update.latestVersion ? ` Latest authenticated version: ${update.latestVersion}.` : '';
  const warning = update.warning ? ` ${update.warning}` : '';
  const archive = update.archiveName ? `<small><strong>Verified release package:</strong> ${safe(update.archiveName)}</small>` : '';
  const checksum = update.sha256 ? `<small><strong>Published SHA-256:</strong> <code>${safe(update.sha256)}</code></small>` : '';
  const download = update.state === 'update-available' && update.latestVersion
    ? `<div class="button-row"><button type="button" class="compact" data-install-addon-update="${safe(update.moduleId)}" data-install-addon-version="${safe(update.latestVersion)}">Update safely</button></div><small><strong>Update safely</strong> verifies both release layers, publisher identity, compatibility, and package hashes before replacing only this component's code. Saved settings and private state remain intact; restart StreamBridge once after all chosen updates.</small>`
    : '';
  return `<div class="notice addon-update-result" data-addon-update-state="${safe(update.state)}"><strong>${safe(labels[update.state] || update.state)}.</strong>${safe(version + warning)}${archive}${checksum}${download}</div>`;
}

function renderAddOnField(name, schema, value, ui = {}) {
  const type = schema.type;
  const label = safe(schema.title || name);
  const help = schema.description ? `<small>${safe(schema.description)}</small>` : '';
  const visualTarget = addOnVisualSettingTarget(name, schema);
  const visualHelp = visualTarget ? `<small class="overlay-field-target"><span aria-hidden="true">&#9678;</span><strong>Overlay area:</strong> ${safe(visualTarget)}</small>` : '';
  const fullRow = type === 'array' || schema.format === 'multiline' || ui.fullRow === true;
  const wrapper = (content) => `<div class="addon-setting ${fullRow ? 'full-row' : ''}${visualTarget ? ' overlay-visual-setting' : ''}"${visualTarget ? ` data-overlay-visual-target="${safe(visualTarget)}"` : ''}${addOnVisibilityAttributes(ui)}>${content}${visualHelp}</div>`;
  if (ui.control === 'scene-mappings') return wrapper(renderSceneMappingEditor(name, value, help));
  if (ui.control === 'row-list' && Array.isArray(ui.columns) && ui.columns.length > 0) return wrapper(renderRowListEditor(name, label, value, help, ui, schema));
  if (ui.control === 'scene-list') return wrapper(renderSceneListPicker(name, label, value, help));
  if (ui.control === 'scene-name') return wrapper(renderSceneNamePicker(name, label, value, help, ui));
  if (ui.control === 'obs-source') return wrapper(`<fieldset class="obs-source-picker" data-obs-source-picker><legend>${label}</legend><label>Pick from OBS<select data-obs-source-select><option value="">Press Refresh to list OBS sources and scenes</option></select></label><label>Exact name<input name="${safe(name)}" type="text" value="${safe(value ?? '')}" maxlength="256" data-obs-source-input></label>${help}<span class="button-row"><button type="button" class="ghost compact" data-refresh-obs-sources>Refresh</button></span><small data-obs-source-status></small></fieldset>`);
  if (ui.control === 'discord-webhook') return wrapper(`<label>${label}<select name="${safe(name)}" data-discord-webhook-picker>${discordWebhookOptions(value || '', ui.emptyLabel)}</select>${help}<small>Add, rename or test webhooks under Discord &gt; Webhooks. Only the name is shown here.</small></label>`);
  if (ui.control === 'streamerbot-action') return wrapper(`<label>${label}<select name="${safe(name)}">${inspectedActionOptions(value || '')}</select>${help}<small>Refresh Streamer.bot actions first. The selected action must also be approved in this extension's action-grants section.</small></label>`);
  if (type === 'array' && Array.isArray(schema.items?.enum)) {
    const selected = new Set(Array.isArray(value) ? value : []);
    return wrapper(`<fieldset class="addon-choice-field"><legend>${label}</legend><div class="addon-choice-grid${schema.items.enum.length > 8 ? ' is-long' : ''}">${schema.items.enum.map((entry) => `<label class="addon-choice" title="${safe(ui.labels?.[entry] || addOnOptionLabel(entry))}"><input name="${safe(name)}" type="checkbox" value="${safe(entry)}" data-addon-enum-list="true" ${selected.has(entry) ? 'checked' : ''}><span>${safe(ui.labels?.[entry] || addOnOptionLabel(entry))}${platformTurnedOff(entry) ? ' <small class="addon-choice-off">not turned on</small>' : ''}</span></label>`).join('')}</div>${help}</fieldset>`);
  }
  if (Array.isArray(schema.enum)) {
    const entries = ['autoStartProvider', 'endBroadcastProvider'].includes(name) ? schema.enum.filter((entry) => enabledSceneProviders(value).includes(entry)) : schema.enum;
    return wrapper(`<label>${label}<select name="${safe(name)}">${entries.map((entry) => `<option value="${safe(entry)}" ${entry === value ? 'selected' : ''}>${safe(ui.labels?.[entry] || addOnOptionLabel(entry))}</option>`).join('')}</select>${help}</label>`);
  }
  if (type === 'boolean') return wrapper(`<label class="addon-toggle"><span><strong>${label}</strong>${help}</span><input name="${safe(name)}" type="checkbox" role="switch" ${value === true ? 'checked' : ''}><i aria-hidden="true"></i></label>`);
  if (type === 'number' || type === 'integer') return wrapper(`<label>${label}<input name="${safe(name)}" type="number" ${type === 'integer' ? 'step="1"' : 'step="any"'} value="${safe(value ?? '')}" ${Number.isFinite(schema.minimum) ? `min="${safe(schema.minimum)}"` : ''} ${Number.isFinite(schema.maximum) ? `max="${safe(schema.maximum)}"` : ''}>${help}</label>`);
  if (type === 'array') return wrapper(`<label>${label}<textarea name="${safe(name)}" rows="${safe(Number.isInteger(ui.rows) ? ui.rows : 4)}" data-addon-string-list="true" placeholder="One item per line">${safe(Array.isArray(value) ? value.join('\n') : '')}</textarea>${help}<small>Enter one item per line. Empty and duplicate entries are rejected.</small></label>`);
  if (schema.format === 'multiline') return wrapper(`<label>${label}<textarea name="${safe(name)}" rows="${safe(Number.isInteger(ui.rows) ? ui.rows : 4)}" maxlength="${safe(Number.isInteger(schema.maxLength) ? schema.maxLength : 2000)}">${safe(value ?? '')}</textarea>${help}</label>`);
  if (schema.format === 'color') return wrapper(`<label>${label}<input name="${safe(name)}" type="color" value="${safe(value || '#6f42c1')}">${help}</label>`);
  // Chat messages and templates are long sentences: show them whole in a box that grows, but keep them one line.
  if (isMessageSetting(name, schema)) return wrapper(`<label>${label}<textarea name="${safe(name)}" rows="1" data-single-line maxlength="${safe(Number.isInteger(schema.maxLength) ? schema.maxLength : 500)}">${safe(value ?? '')}</textarea>${help}</label>`);
  return wrapper(`<label>${label}<input name="${safe(name)}" type="text" value="${safe(value ?? '')}" maxlength="${safe(Number.isInteger(schema.maxLength) ? schema.maxLength : 500)}">${help}</label>`);
}

function isMessageSetting(name, schema) {
  if (schema.type !== 'string' || /(?:Id|Ids|Url|Key|Token|Color|Name|Command|Prefix)$/u.test(name)) return false;
  return /(?:Message|Template|Reply|Text|Announcement|Prompt)$/u.test(name) || (Number.isInteger(schema.maxLength) && schema.maxLength >= 160);
}

function fitSingleLineBox(box) {
  box.style.height = 'auto';
  box.style.height = `${box.scrollHeight + 2}px`;
}

// One-line messages: Enter never adds a line break, pasted line breaks become spaces, and the box fits its text.
document.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target instanceof HTMLTextAreaElement && event.target.dataset.singleLine !== undefined) event.preventDefault(); });
document.addEventListener('input', (event) => {
  const box = event.target;
  if (!(box instanceof HTMLTextAreaElement) || box.dataset.singleLine === undefined) return;
  if (/[\r\n]/u.test(box.value)) box.value = box.value.replace(/\s*[\r\n]+\s*/gu, ' ');
  fitSingleLineBox(box);
});
new MutationObserver(() => { for (const box of document.querySelectorAll('textarea[data-single-line]:not([data-fitted])')) { if (!box.offsetParent) continue; box.dataset.fitted = ''; fitSingleLineBox(box); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'] });

// Scene roles: the creator maps each stream phase to one of their own scenes once, and add-on
// settings that say "role:break" (the shipped defaults) follow that mapping.
const SCENE_ROLE_FIELDS = [
  ['starting', 'Starting scene', 'Before you go live, e.g. a Starting Soon countdown.'],
  ['live', 'Main live scene', 'Your usual on-stream scene, e.g. Gameplay.'],
  ['chatting', 'Just Chatting scene', 'Your talking or camera scene, if separate from the main one.'],
  ['break', 'Break scene', 'Be right back. Break timers switch here and clips play here.'],
  ['ending', 'Ending scene', 'End of stream. Stream limits, clips and auto-raid use it.'],
];
// The scene a role scene nests its sources from ("🟠 Gameplay" inside "🔴 Gameplay"). Going live on it
// starts or stops nothing. It sits inside the role's card, so its own picker pairs its select and input.
function renderNestedScenePicker(role, value) {
  return `<fieldset class="scene-name-picker compact nested-scene-picker" data-scene-name-picker><legend>Nested scene (ignored)</legend><label>Detected scene<select data-scene-catalog-select>${catalogSceneOptions('obs', value, '', false, false)}</select></label><label>Exact scene name<input name="nested-${safe(role)}" type="text" value="${safe(value)}" maxlength="500" placeholder="Optional, e.g. 🟠 scene" data-scene-name-input data-provider-field=""></label><small>The scene this one nests. If it goes live, nothing starts or stops.</small></fieldset>`;
}
function savedSceneRoles() {
  const staged = (state.draft?.stagedChanges || []).filter((change) => change.kind === 'scene-roles').pop();
  return staged?.sceneRoles || state.overview?.configuration?.sceneRoles || {};
}
function renderSceneRoles() {
  const form = byId('scene-roles-form'); if (!form) return;
  const roles = savedSceneRoles();
  const nested = roles.nestedScenes && typeof roles.nestedScenes === 'object' ? roles.nestedScenes : {};
  form.querySelector('[data-scene-role-fields]').innerHTML = SCENE_ROLE_FIELDS.map(([role, label, help]) => renderSceneNamePicker(role, safe(label), roles[role] || '', `<small>${safe(help)}</small>`, { noRoles: true, compact: true }).replace(/<\/fieldset>$/u, `${renderNestedScenePicker(role, nested[role] || '')}</fieldset>`)).join('');
  const nesting = form.querySelector('[data-nesting-scene-prefixes]');
  if (nesting) nesting.innerHTML = `<label>Also ignore any scene that starts with (optional)<input name="nestingScenePrefixes" type="text" maxlength="120" placeholder="e.g. 🟠" value="${safe((Array.isArray(roles.nestingScenePrefixes) ? roles.nestingScenePrefixes : []).join(' '))}"><small>Only for nested scenes not picked above. Enter just the start of their names, such as 🟠, not whole scene names. Separate several with spaces.</small></label>`;
  const actions = form.querySelector('[data-scene-role-actions]'); if (actions && !actions.childElementCount) actions.innerHTML = '<button type="button" class="ghost compact" data-refresh-scene-catalog>Refresh Scenes</button><small>Pick each scene from OBS or type its exact name. Leave a role blank if you do not use it.</small>';
  attachSceneCatalogPickers(form); attachObsSourcePickers(form); populateSceneCatalogControls(form);
}
byId('scene-roles-form')?.addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.target; const status = byId('scene-roles-state');
  const nestingScenePrefixes = [...new Set(String(form.elements.namedItem('nestingScenePrefixes')?.value || '').split(/[\s,]+/u).map((prefix) => prefix.slice(0, 20)).filter(Boolean))].slice(0, 10);
  const nestedScenes = Object.fromEntries(SCENE_ROLE_FIELDS.map(([role]) => [role, String(form.elements.namedItem(`nested-${role}`)?.value || '').trim().slice(0, 200)]));
  const sceneRoles = { ...Object.fromEntries(SCENE_ROLE_FIELDS.map(([role]) => [role, String(form.elements.namedItem(role)?.value || '').trim().slice(0, 200)])), nestedScenes, nestingScenePrefixes };
  try {
    await stageConfigurationChange({ kind: 'scene-roles', sceneRoles });
    status.textContent = 'Scene roles staged. Save with Backup, then restart StreamBridge to apply them.';
  } catch (error) { status.textContent = error.message; }
});

async function refreshSceneCatalogOnOpen() {
  if (state.sceneCatalogRefreshRequested || state.sceneCatalog?.refreshAvailable !== true) return;
  state.sceneCatalogRefreshRequested = true;
  try {
    await Promise.allSettled(enabledSceneProviders().map((provider) => api('/wizard/api/scene-catalog/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, connectionIndex: 0 }) })));
    await new Promise((resolve) => setTimeout(resolve, 500));
    state.sceneCatalog = await api('/wizard/api/scene-catalog'); populateSceneCatalogControls(document);
  } catch { /* Existing observations and manual entry remain available. */ }
}

const sceneProviderLabels = { obs: 'OBS Studio', sprigcast: 'SprigCast', streamlabs: 'Streamlabs Desktop', meld: 'Meld Studio' };
// Separator scenes ("🎚 Main Scenes 🎚", "--- Capture ---") and plain lines only mark sections; they are never listed.
function decorativeSceneName(scene){const name=String(scene).trim();const compact=name.replace(/[\s\d._-]/gu,'');if(compact.length>0&&/^[━─═—–│┃┄┅┈┉┊┋┌┐└┘├┤┬┴┼*~=+#|]+$/u.test(compact))return true;return /^([^\p{L}\p{N}\s]+)\s*.*?\p{L}.*?\s*\1$/u.test(name)}
// Sorts "🔴 Gameplay" as "Gameplay", so emoji marks don't decide the order.
function sceneSortKey(scene){return String(scene).replace(/^[^\p{L}\p{N}]+/u,'').trim()||String(scene)}
function bySceneName(left,right){return sceneSortKey(left).localeCompare(sceneSortKey(right),undefined,{sensitivity:'base'})||left.localeCompare(right)}
function currentScenes(provider){return new Set((state.sceneCatalog?.providers?.[provider]?.connections||[]).map((connection)=>connection.currentScene).filter(Boolean))}
function catalogScenes(provider) { return (Array.isArray(state.sceneCatalog?.providers?.[provider]?.scenes) ? state.sceneCatalog.providers[provider].scenes : []).filter((scene)=>!decorativeSceneName(scene)); }
// The picker's groups, in order, as [label, scenes]. SprigCast sends tidy groups (main blooms first, then each of
// the creator's sections A to Z); other apps are grouped by what is on now and what looks likely.
function categorizedScenes(provider,selected='',query=''){
  const normalized=query.trim().toLocaleLowerCase();const matches=(scene)=>!normalized||scene.toLocaleLowerCase().includes(normalized);
  const tidy=state.sceneCatalog?.providers?.[provider]?.groups;
  if(Array.isArray(tidy)&&tidy.length){
    const word=provider==='sprigcast'?'blooms':'scenes';const listed=new Set();const entries=[];
    for(const group of tidy){const scenes=(Array.isArray(group.scenes)?group.scenes:[]).filter((scene)=>!decorativeSceneName(scene));for(const scene of scenes)listed.add(scene);const label=group.main?`Main ${word}`:group.name?String(group.name):`Other ${word}`;entries.push([label,scenes.filter(matches)])}
    const extra=catalogScenes(provider).filter((scene)=>!listed.has(scene)).sort(bySceneName);
    if(extra.length){const other=entries.find(([label])=>label===`Other ${word}`);if(other)other[1]=[...other[1],...extra.filter(matches)].sort(bySceneName);else entries.push([`Other ${word}`,extra.filter(matches)])}
    return entries;
  }
  const current=currentScenes(provider);const groups={Current:[],Used:[],Likely:[],Other:[]};
  for(const scene of [...catalogScenes(provider)].sort(bySceneName)){if(!matches(scene))continue;const group=current.has(scene)?'Current':scene===selected?'Used':/(start|soon|brb|break|end|raid|game|chat|ad|countdown)/iu.test(scene)?'Likely':'Other';groups[group].push(scene)}
  return Object.entries(groups);
}
// A role entry follows whatever scene you set for that role in Connections > Scene Roles, so it keeps working when you
// rename or swap scenes. It is listed apart from the scenes so it doesn't look like a second copy of them.
function sceneRoleOptions(selected=''){const roles=savedSceneRoles();return `<optgroup label="Scene roles: follow what you set in Connections > Scene Roles">${SCENE_ROLE_FIELDS.map(([role,label])=>{const value=`role:${role}`;const mapped=String(roles[role]||'');return `<option value="${value}" ${value===selected?'selected':''}>${mapped?`${safe(label)} (follows Scene roles, now ${safe(mapped)})`:`${safe(label)} (follows Scene roles, not set yet)`}</option>`}).join('')}</optgroup>`}
function catalogSceneOptions(provider, selected = '',query='',preserveSaved=false,includeRoles=true) { const groups=categorizedScenes(provider,selected,query);const scenes=groups.flatMap(([,entries])=>entries);const count=scenes.length;const roleToken=includeRoles&&/^role:(starting|live|chatting|break|ending)$/u.test(selected);const saved=preserveSaved&&selected&&!roleToken&&!scenes.includes(selected)?`<optgroup label="Saved — refresh required"><option value="${safe(selected)}" selected>${safe(selected)}</option></optgroup>`:'';return `<option value="">${count ? 'Choose a detected scene…' : query?'No matching scenes':'No scenes detected yet'}</option>${saved}${groups.filter(([,entries])=>entries.length).map(([label,entries])=>`<optgroup label="${safe(label)}">${entries.map((scene)=>`<option value="${safe(scene)}" ${scene === selected ? 'selected' : ''}>${safe(scene)}</option>`).join('')}</optgroup>`).join('')}${includeRoles?sceneRoleOptions(selected):''}`; }
function enabledSceneProviders(selected = '') {
  const enabled = new Set(['obs', selected]);
  for (const connection of state.broadcastConnections?.connections || []) if (connection.enabled === true) enabled.add(connection.provider);
  return [...enabled].filter((provider) => sceneProviderLabels[provider]);
}
function sceneProviderOptions(selected = 'obs') { return enabledSceneProviders(selected).map((provider) => `<option value="${provider}" ${provider === selected ? 'selected' : ''}>${sceneProviderLabels[provider]}</option>`).join(''); }
function renderSceneListPicker(name, label, value, help) {
  return `<fieldset class="scene-catalog-picker" data-scene-list-picker><legend>${label}</legend><textarea name="${safe(name)}" rows="4" data-addon-string-list="true" placeholder="One exact scene name per line">${safe(Array.isArray(value) ? value.join('\n') : '')}</textarea>${help}<div class="scene-catalog-controls"><label>Broadcast app<select data-scene-catalog-provider>${sceneProviderOptions()}</select></label><label>Detected scene<select data-scene-catalog-select>${catalogSceneOptions('obs')}</select></label><button type="button" class="ghost compact" data-add-catalog-scene>Add Scene</button><button type="button" class="ghost compact" data-refresh-scene-catalog>Refresh Scenes</button></div><small data-scene-catalog-status>Manual entry stays available. OBS supports a full read-only refresh; Meld and Streamlabs learn exact names as scene changes are observed.</small></fieldset>`;
}
function renderSceneNamePicker(name, label, value, help, ui) {
  const detectedOnly = ui.requireDetected === true;
  // Compact pickers (Scene roles) share one Refresh button and drop the per-field filter and status.
  if (ui.compact === true) return `<fieldset class="scene-name-picker compact" data-scene-name-picker><legend>${label}</legend><label>Detected scene<select data-scene-catalog-select>${catalogSceneOptions("obs", value ?? "", "", false, ui.noRoles !== true)}</select></label><label>Exact scene name<input name="${safe(name)}" type="text" value="${safe(value ?? "")}" maxlength="500" data-scene-name-input data-provider-field=""></label>${help}</fieldset>`;
  const selectAttributes = detectedOnly ? ` name="${safe(name)}" data-scene-name-input data-provider-field="${safe(ui.providerField || '')}"` : '';
  const manual = detectedOnly ? '' : `<label>Exact scene name<input name="${safe(name)}" type="text" value="${safe(value ?? '')}" maxlength="500" data-scene-name-input data-provider-field="${safe(ui.providerField || '')}"></label>`;
  const status = detectedOnly ? 'Choose a scene detected from the connected broadcast app. Refreshing never changes the active scene.' : 'Select a categorized exact name above, or keep the manual value for a scene that has not been observed yet. Decorative separators are hidden.';
  return `<fieldset class="scene-name-picker" data-scene-name-picker><legend>${label}</legend><label>Filter list<input type="search" data-scene-catalog-search placeholder="Search current, used, likely, or other scenes"></label><label>Detected scene<select data-scene-catalog-select${selectAttributes}>${catalogSceneOptions('obs', value ?? '', '', detectedOnly, ui.noRoles !== true)}</select></label>${manual}${help}<span class="button-row"><button type="button" class="ghost compact" data-refresh-scene-catalog>Refresh Scenes</button></span><small data-scene-catalog-status>${status}</small></fieldset>`;
}
function providerForSceneInput(input) {
  const provider = providerForSceneInputRaw(input);
  // "Same as my streaming app" (and a field without its own app setting) lists the scenes of the streaming app you picked.
  return provider === 'auto' ? (state.streamingApp?.app || 'obs') : provider;
}
function providerForSceneInputRaw(input) {
  const form = input.closest('form'); const providerField = input.dataset.providerField;
  return (providerField && form?.elements.namedItem(providerField)?.value) || input.closest('[data-scene-mapping-row]')?.querySelector('[data-scene-mapping-field="provider"]')?.value || 'auto';
}
function populateSceneCatalogControls(root = document) {
  root.querySelectorAll('[data-scene-list-picker]').forEach((picker) => { const provider = picker.querySelector('[data-scene-catalog-provider]').value; const select = picker.querySelector('[data-scene-catalog-select]'); const picked = select.value; select.innerHTML = catalogSceneOptions(provider); if (picked && [...select.options].some((option) => option.value === picked)) select.value = picked; });
  root.querySelectorAll('[data-scene-name-input]').forEach((input) => { const picker = input.closest('[data-scene-name-picker]'); const select = picker?.querySelector('[data-scene-catalog-select]'); const query=picker?.querySelector('[data-scene-catalog-search]')?.value||'';if (select) select.innerHTML = catalogSceneOptions(providerForSceneInput(input), input.value,query,input.tagName==='SELECT',!input.closest('#scene-roles-form')); });
}
async function refreshSceneCatalog(button) {
  const picker = button.closest('[data-scene-list-picker]'); const input = button.closest('.addon-setting, [data-scene-mapping-row]')?.querySelector('[data-scene-name-input]');
  const provider = picker?.querySelector('[data-scene-catalog-provider]')?.value || (input ? providerForSceneInput(input) : 'obs');
  const detectedOnly = input?.tagName === 'SELECT';
  const status = button.closest('.addon-setting, [data-scene-mapping-row]')?.querySelector('[data-scene-catalog-status]');
  button.disabled = true; if (status) status.textContent = `Requesting ${sceneProviderLabels[provider]} scenes without changing the active scene…`;
  try {
    await api('/wizard/api/scene-catalog/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, connectionIndex: 0 }) });
    await new Promise((resolve) => setTimeout(resolve, 500));
    state.sceneCatalog = await api('/wizard/api/scene-catalog'); populateSceneCatalogControls(button.closest('form') || document);
    const count = catalogScenes(provider).length; if (status) status.textContent = `${count} exact ${sceneProviderLabels[provider]} scene name${count === 1 ? '' : 's'} available.${detectedOnly ? ' Select one from the detected list.' : ' Manual entry remains available.'}`;
  } catch (error) { if (status) status.textContent = `${error.message} Previously detected scenes${detectedOnly ? '' : ' and manual entry'} are unchanged.`; }
  finally { button.disabled = false; }
}
/** Fills the source picker (Snap) from the sources and scenes OBS or SprigCast reports, without changing anything there. */
async function refreshObsSources(button) {
  const picker = button.closest('[data-obs-source-picker]'); const select = picker?.querySelector('[data-obs-source-select]'); const status = picker?.querySelector('[data-obs-source-status]');
  if (!picker || !select) return;
  button.disabled = true; if (status) status.textContent = 'Asking your streaming app for its sources…';
  try {
    const options = await api('/wizard/api/discord-screenshots/capture-options');
    const sources = Array.isArray(options.obsSources) ? options.obsSources : []; const scenes = Array.isArray(options.obsScenes) ? options.obsScenes : [];
    const group = (title, names) => names.length ? `<optgroup label="${safe(title)}">${names.map((entry) => `<option value="${safe(entry)}">${safe(entry)}</option>`).join('')}</optgroup>` : '';
    select.innerHTML = `<option value="">Choose…</option>${group('Sources', sources)}${group('Scenes', scenes)}`;
    if (status) status.textContent = sources.length || scenes.length ? `${String(sources.length)} sources and ${String(scenes.length)} scenes found.` : 'Nothing was listed. Check that OBS or SprigCast is connected under Scene Connections.';
  } catch (error) { if (status) status.textContent = error.message; }
  finally { button.disabled = false; }
}
function attachObsSourcePickers(form) {
  form.querySelectorAll('[data-refresh-obs-sources]:not([data-obs-source-attached])').forEach((button) => { button.dataset.obsSourceAttached = 'true'; button.addEventListener('click', () => refreshObsSources(button)); });
  form.querySelectorAll('[data-obs-source-select]:not([data-obs-source-attached])').forEach((select) => { select.dataset.obsSourceAttached = 'true'; select.addEventListener('change', () => { const input = select.closest('[data-obs-source-picker]')?.querySelector('[data-obs-source-input]'); if (!input || !select.value) return; input.value = select.value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }); });
}
function attachSceneCatalogPickers(form) {
  form.querySelectorAll('[data-scene-catalog-search]:not([data-scene-catalog-attached])').forEach((input)=>{input.dataset.sceneCatalogAttached='true';input.addEventListener('input',()=>populateSceneCatalogControls(form))});
  form.querySelectorAll('[data-scene-catalog-provider]:not([data-scene-catalog-attached])').forEach((select) => { select.dataset.sceneCatalogAttached = 'true'; select.addEventListener('change', () => populateSceneCatalogControls(form)); });
  form.querySelectorAll('[data-scene-name-picker] [data-scene-catalog-select]:not([data-scene-catalog-attached])').forEach((select) => { select.dataset.sceneCatalogAttached = 'true'; select.addEventListener('change', () => { const input = select.closest('[data-scene-name-picker]')?.querySelector('[data-scene-name-input]'); if (!input || !select.value) return; input.value = select.value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }); });
  form.querySelectorAll('[data-refresh-scene-catalog]:not([data-scene-catalog-attached])').forEach((button) => { button.dataset.sceneCatalogAttached = 'true'; button.addEventListener('click', () => refreshSceneCatalog(button)); });
  form.querySelectorAll('[data-add-catalog-scene]:not([data-scene-catalog-attached])').forEach((button) => { button.dataset.sceneCatalogAttached = 'true'; button.addEventListener('click', () => {
    const picker = button.closest('[data-scene-list-picker]'); const selected = picker.querySelector('[data-scene-catalog-select]').value; const textarea = picker.querySelector('textarea'); if (!selected) return;
    const values = textarea.value.split(/\r?\n/u).map((entry) => entry.trim()).filter(Boolean); if (!values.includes(selected)) textarea.value = [...values, selected].join('\n'); textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }); });
  if (form.dataset.sceneCatalogChangeAttached !== 'true') { form.dataset.sceneCatalogChangeAttached = 'true'; form.addEventListener('change', (event) => { const name = event.target.name || ''; if (event.target.matches('[data-scene-mapping-field="provider"]') || (name !== '' && form.querySelector(`[data-provider-field="${CSS.escape(name)}"]`))) populateSceneCatalogControls(form); }); }
  populateSceneCatalogControls(form);
}

function addOnVisualSettingTarget(name, schema = {}) {
  const normalized = String(name).toLocaleLowerCase();
  const exact = {
    watercolor: 'Water fill inside the bottle or glass',
    waterhighlightcolor: 'Water surface, wave, and bubble highlights',
    warningcolor: 'Warning state, countdown emphasis, and warning badge',
    criticalcolor: 'Final countdown and critical-status emphasis',
    livecolor: 'Live state badge and active status accent',
    bordercolor: 'Outer card border and divider lines',
    overlaybordercolor: 'Outer card border and divider lines',
    overlaybackgroundcolor: 'Main overlay card background',
    backgroundcolor: 'Main overlay card background',
    overlaybackgroundopacity: 'Transparency of the main overlay card background',
    backgroundopacity: 'Transparency of the main overlay card background',
    overlayaccentcolor: 'Borders, progress bars, badges, and highlighted details',
    accentcolor: 'Borders, progress bars, badges, and highlighted details',
    overlaytextcolor: 'Primary headings, names, timers, and numbers',
    textcolor: 'Primary headings, names, timers, and numbers',
    overlaymutedcolor: 'Secondary labels, captions, and supporting text',
    mutedcolor: 'Secondary labels, captions, and supporting text',
    overlayfontfamily: 'All text in this overlay',
    fontfamily: 'All text in this overlay',
    overlayfontsize: 'Primary overlay text size',
    fontsize: 'Primary overlay text size',
    containerstyle: 'Shape of the main visual container',
    backgroundmode: 'Background treatment behind the overlay content',
    overlaybackgroundmode: 'Background treatment behind the overlay content',
    layout: 'Arrangement of the overlay content',
    alignment: 'Position and alignment of the overlay content',
    textalignment: 'Alignment of headings, names, and supporting text',
    shownumbers: 'Water total, goal, and percentage numbers',
    shownextreminder: 'Next-reminder status line',
    showprogress: 'Progress bar and completion amount',
  };
  if (exact[normalized]) return exact[normalized];
  if (/background.*color|color.*background/u.test(normalized)) return 'Background of the matching card, panel, or surface';
  if (/accent.*color|color.*accent/u.test(normalized)) return 'Matching borders, badges, progress, and highlighted details';
  if (/title.*color|heading.*color/u.test(normalized)) return 'Title and heading text';
  if (/text.*color|color.*text/u.test(normalized)) return 'Matching text in the rendered overlay';
  if (/border.*color|outline.*color/u.test(normalized)) return 'Matching border or outline';
  if (/progress.*color/u.test(normalized)) return 'Progress bar or completion indicator';
  if (schema.format === 'color') return `${String(schema.title || name)} elements in the rendered overlay`;
  if (/opacity/u.test(normalized)) return 'Transparency of the matching overlay surface';
  if (/font.*size|size.*font/u.test(normalized)) return 'Size of the matching overlay text';
  if (/font/u.test(normalized)) return 'Typography used by the rendered overlay';
  if (/color/u.test(normalized)) return 'The matching color in the rendered overlay';
  return '';
}

function addOnSupportsVisualEditor(addOn) {
  if (!addOn.enabled || addOn.health !== 'installed' || !addOn.permissions?.includes('overlay.publish')) return false;
  return orderedAddOnProperties(addOn).some(([name, schema]) => Boolean(addOnVisualSettingTarget(name, schema)));
}

function renderAddOnVisualEditor(addOn) {
  if (!addOnSupportsVisualEditor(addOn)) return '';
  const overlayPath = ADD_ON_OVERLAY_PATHS[addOn.moduleId] || `/overlay/addons/${addOn.moduleId}`;
  const portrait = ['thsv.village-hydration-station'].includes(addOn.moduleId);
  return `<section class="overlay-live-editor${portrait ? ' is-portrait' : ''}" data-overlay-live-editor="${safe(addOn.moduleId)}"><div class="overlay-editor-heading"><div><span class="preview-label">Live appearance editor</span><strong>See each change on the real overlay</strong><small>Draft preview only. Nothing is saved, staged, or sent to OBS until you use the controls below.</small></div><span class="status-chip status-neutral" data-overlay-draft-state>Loading preview...</span></div><div class="overlay-editor-frame-shell"><iframe data-overlay-editor-frame="${safe(addOn.moduleId)}" title="${safe(addOn.name)} appearance preview" src="${safe(overlayPath)}?editor=wizard" loading="eager"></iframe></div><p class="overlay-editor-note">Fields marked <span aria-hidden="true">&#9678;</span> change that part of the overlay. Edits show here right away; press <strong>Save All</strong> when it looks right.</p></section>`;
}

function parseSceneMappingRows(value) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => { try { const parsed = JSON.parse(entry); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null; } catch { return null; } }).filter(Boolean).slice(0, 50);
}

function sceneActionOptions(selectedId = '') {
  const prohibited = new Set(['143fce1d-c5b0-4108-b766-ee2d0249e2d4', '18bdc91c-64eb-4787-8be9-6a921b272943']);
  const starterActions = [
    { id: '68fa3646-8b6c-4ef0-bf96-19474de8b620', name: 'THSV Scene - Starting Soon', group: 'THSV Addon - Scene Actions', enabled: true },
    { id: '93ff064c-dd73-44fd-9a7e-f0b9499e4760', name: 'THSV Scene - Just Chatting', group: 'THSV Addon - Scene Actions', enabled: true },
    { id: '6f22b156-ad06-42c2-bc5d-92ce89c02510', name: 'THSV Scene - Gameplay', group: 'THSV Addon - Scene Actions', enabled: true },
    { id: '8b58b594-06c3-45e9-9fc1-f2655b02b92f', name: 'THSV Scene - Be Right Back', group: 'THSV Addon - Scene Actions', enabled: true },
    { id: 'c7f5238b-33e1-4095-9dbe-06a331218c74', name: 'THSV Scene - Ending Soon', group: 'THSV Addon - Scene Actions', enabled: true },
  ];
  const byId = new Map(starterActions.map((action) => [action.id, action]));
  for (const action of state.liveActions) if (!prohibited.has(action.id.toLowerCase())) byId.set(action.id, action);
  const actions = [...byId.values()].sort((left, right) => actionGroupName(left).localeCompare(actionGroupName(right)) || left.name.localeCompare(right.name));
  const hasSelected = actions.some((action) => action.id === selectedId); const remembered = state.addOnActionNameCache?.[selectedId];
  const unavailable = selectedId && !hasSelected ? `<option value="${safe(selectedId)}" selected>${safe(remembered?.name || 'Saved action')} — ${safe(selectedId)}</option>` : '';
  return `<option value="">Choose a Streamer.bot action…</option>${unavailable}${actions.map((action) => `<option value="${safe(action.id)}" ${action.id === selectedId ? 'selected' : ''}>${safe(actionGroupName(action))} — ${safe(action.name)}</option>`).join('')}`;
}

/** Options for a shared Discord webhook picker. The links stay encrypted in StreamBridge; only IDs and names reach the page. */
function discordWebhookOptions(selectedId = '', emptyLabel = '') {
  const webhooks = Array.isArray(state.discordWebhooks) ? state.discordWebhooks : [];
  const options = [`<option value="">${safe(emptyLabel || 'Choose a webhook…')}</option>`];
  for (const webhook of webhooks) {
    const note = webhook.enabled === false ? ' (turned off)' : webhook.ready === false ? ' (link missing)' : '';
    options.push(`<option value="${safe(webhook.id)}" ${webhook.id === selectedId ? 'selected' : ''}>${safe(`${webhook.name}${note}`)}</option>`);
  }
  if (selectedId && !webhooks.some((webhook) => webhook.id === selectedId)) options.push(`<option value="${safe(selectedId)}" selected>Removed webhook, choose another</option>`);
  return options.join('');
}

function inspectedActionOptions(selectedId = '') {
  const prohibited = new Set([
    '143fce1d-c5b0-4108-b766-ee2d0249e2d4', '18bdc91c-64eb-4787-8be9-6a921b272943',
    '6a78d950-17b5-4a98-9de7-1a5b4275f31c', 'e924f0ad-36c1-4687-8c05-c39466d06963',
    'b2a5681e-329a-40ac-9ce3-57d249ba80fe', 'c3a739c4-dfdc-455b-a377-bf9d72f4cd30',
    '74d1914e-8b75-4cb6-90f6-977a77803082',
  ]);
  const actions = state.liveActions.filter((action) => !prohibited.has(action.id.toLowerCase()))
    .sort((left, right) => actionGroupName(left).localeCompare(actionGroupName(right)) || left.name.localeCompare(right.name));
  const hasSelected = actions.some((action) => action.id === selectedId); const remembered = state.addOnActionNameCache?.[selectedId];
  const unavailable = selectedId && !hasSelected ? `<option value="${safe(selectedId)}" selected>${safe(remembered?.name || 'Saved action')} - ${safe(selectedId)}</option>` : '';
  const prompt = actions.length ? 'Choose an inspected Streamer.bot action...' : 'Refresh Streamer.bot actions to choose...';
  return `<option value="">${prompt}</option>${unavailable}${actions.map((action) => `<option value="${safe(action.id)}" ${action.id === selectedId ? 'selected' : ''}>${safe(actionGroupName(action))} - ${safe(action.name)}</option>`).join('')}`;
}

function renderSceneMappingRow(mapping = {}) {
  const provider = ['obs', 'streamlabs', 'meld'].includes(mapping.provider) ? mapping.provider : 'obs'; const delay = Number.isInteger(mapping.delaySeconds) ? Math.min(60, Math.max(0, mapping.delaySeconds)) : 0;
  const id = typeof mapping.id === 'string' && mapping.id ? mapping.id : `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return `<article class="scene-mapping-row" data-scene-mapping-row data-scene-mapping-id="${safe(id)}"><div class="title-row"><label class="addon-toggle"><span><strong>Mapping enabled</strong></span><input type="checkbox" role="switch" data-scene-mapping-field="enabled" ${mapping.enabled !== false ? 'checked' : ''}><i aria-hidden="true"></i></label><button type="button" class="danger ghost" data-remove-scene-mapping>Remove</button></div><div class="scene-mapping-grid"><label>Provider<select data-scene-mapping-field="provider"><option value="obs" ${provider === 'obs' ? 'selected' : ''}>OBS Studio</option><option value="streamlabs" ${provider === 'streamlabs' ? 'selected' : ''}>Streamlabs Desktop</option><option value="meld" ${provider === 'meld' ? 'selected' : ''}>Meld Studio</option></select></label><label>Exact scene name<input type="text" maxlength="256" required data-scene-mapping-field="sceneName" data-scene-name-input value="${safe(mapping.sceneName || '')}" placeholder="Starting Soon" list="scene-mapping-catalog-${safe(id)}"><datalist id="scene-mapping-catalog-${safe(id)}" data-scene-catalog-list>${catalogScenes(provider).map((scene) => `<option value="${safe(scene)}"></option>`).join('')}</datalist><span class="button-row"><button type="button" class="ghost compact" data-refresh-scene-catalog>Refresh Scenes</button></span><small data-scene-catalog-status>Choose a detected exact name or keep typing a custom one.</small></label><label>Connection name (optional)<input type="text" maxlength="256" data-scene-mapping-field="connectionName" value="${safe(mapping.connectionName || '')}" placeholder="Any connection"></label><label>Wait before action (seconds)<input type="number" min="0" max="60" step="1" data-scene-mapping-field="delaySeconds" value="${safe(delay)}"></label><label class="full-row">Streamer.bot target action<select required data-scene-mapping-field="actionId">${sceneActionOptions(mapping.actionId || '')}</select><small>Approve this same action in the section below before restarting StreamBridge.</small></label></div></article>`;
}

function renderSceneMappingEditor(name, value, help) {
  const rows = parseSceneMappingRows(value);
  return `<fieldset class="scene-mapping-editor" data-scene-mapping-editor><legend>Scene-to-action mappings</legend><p>One scene can run one or more approved actions. Use the optional connection name only when two connections reuse the same scene name.</p><textarea class="hidden" aria-hidden="true" tabindex="-1" name="${safe(name)}" data-addon-string-list="true">${safe(Array.isArray(value) ? value.join('\n') : '')}</textarea><div data-scene-mapping-list>${rows.map(renderSceneMappingRow).join('')}</div><button type="button" class="ghost" data-add-scene-mapping>Add Mapping</button>${help}<small>Mappings use stable action IDs, so renaming a target action in Streamer.bot does not break it.</small></fieldset>`;
}

function syncSceneMappingEditor(editor) {
  const textarea = editor.querySelector('textarea[name="mappings"]');
  const mappings = [...editor.querySelectorAll('[data-scene-mapping-row]')].map((row) => ({ id: row.dataset.sceneMappingId, enabled: row.querySelector('[data-scene-mapping-field="enabled"]').checked, provider: row.querySelector('[data-scene-mapping-field="provider"]').value, connectionName: row.querySelector('[data-scene-mapping-field="connectionName"]').value.trim(), sceneName: row.querySelector('[data-scene-mapping-field="sceneName"]').value.trim(), actionId: row.querySelector('[data-scene-mapping-field="actionId"]').value, delaySeconds: Number(row.querySelector('[data-scene-mapping-field="delaySeconds"]').value) }));
  textarea.value = mappings.map((mapping) => JSON.stringify(mapping)).join('\n'); return mappings;
}

function attachSceneMappingEditor(editor) {
  editor.addEventListener('input', () => syncSceneMappingEditor(editor)); editor.addEventListener('change', () => syncSceneMappingEditor(editor));
  editor.querySelector('[data-add-scene-mapping]').addEventListener('click', () => { const list = editor.querySelector('[data-scene-mapping-list]'); if (list.children.length >= 50) { byId('addon-state').textContent = 'Scene Actions supports at most 50 mappings.'; return; } list.insertAdjacentHTML('beforeend', renderSceneMappingRow()); attachSceneCatalogPickers(editor.closest('form')); syncSceneMappingEditor(editor); });
  editor.addEventListener('click', (event) => { const button = event.target.closest('[data-remove-scene-mapping]'); if (!button) return; button.closest('[data-scene-mapping-row]').remove(); syncSceneMappingEditor(editor); });
}

// Row list: an array of " | "-separated strings edited as one line of labelled boxes per item.
// The hidden textarea keeps the saved value identical to the plain one-item-per-line format.
function rowListColumns(ui) {
  // ui.appColumns: { meld: { "1": { label, hint, placeholder } } } relabels columns for the creator's streaming app.
  const overrides = ui.appColumns && typeof ui.appColumns === 'object' ? ui.appColumns[currentStreamingApp()] : undefined;
  return ui.columns.slice(0, 8).map((base, position) => ({ ...base, ...(overrides && typeof overrides[String(position)] === 'object' ? overrides[String(position)] : {}) })).map((column) => ({
    label: String(column?.label || ''), hint: String(column?.hint || ''), placeholder: String(column?.placeholder || ''),
    type: column?.type === 'number' ? 'number' : column?.type === 'sound' ? 'sound' : 'text', maxLength: Number.isInteger(column?.maxLength) ? column.maxLength : 120,
    min: Number.isFinite(column?.min) ? column.min : undefined, max: Number.isFinite(column?.max) ? column.max : undefined,
    width: /^[0-9.]+(fr|rem)$/u.test(String(column?.width || '')) ? column.width : '1fr', required: column?.required === true,
    ...(column?.type === 'select' && Array.isArray(column.options) && column.options.length > 0 ? {
      type: 'select', options: column.options.slice(0, 20).map((option) => ({ value: String(option?.value ?? ''), label: String(option?.label ?? option?.value ?? '') })),
    } : {}),
    suggestions: column?.suggestions === 'streamerbot-commands' ? 'streamerbot-commands' : '',
  }));
}

// Streamer.bot commands from the last inspection, for row-list boxes that take a command ID.
function liveStreamerBotCommands() {
  return (Array.isArray(state.liveCommands) ? state.liveCommands : []).filter((command) => command && typeof command.id === 'string' && command.id)
    .slice().sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')));
}

function rowListSuggestionNote(column, value) {
  if (column.suggestions !== 'streamerbot-commands') return '';
  const command = liveStreamerBotCommands().find((candidate) => candidate.id.toLowerCase() === String(value || '').trim().toLowerCase());
  return command ? `Command: ${command.name}${command.enabled === false ? ' (off right now)' : ''}` : '';
}

// Button names stay one or two words in Title Case: "reward or gift" shows as "Add Reward".
function rowListButtonNoun(label) { const word = String(label || 'item').trim().split(/\s+/u)[0] || 'item'; return word.charAt(0).toUpperCase() + word.slice(1); }

function renderRowListRow(columns, values = [], itemLabel = 'item') {
  const cells = columns.map((column, position) => {
    if (column.type === 'select') {
      const current = String(values[position] ?? '');
      const known = column.options.some((option) => option.value === current);
      const extra = current && !known ? `<option value="${safe(current)}" selected>${safe(current)}</option>` : '';
      return `<label class="row-list-cell"><span class="row-list-cell-label">${safe(column.label)}</span><select data-row-list-cell="${position}" aria-label="${safe(column.label)}">${extra}${column.options.map((option) => `<option value="${safe(option.value)}" ${option.value === current ? 'selected' : ''}>${safe(option.label)}</option>`).join('')}</select></label>`;
    }
    // A sound: its address is kept in the box; Choose File adds a sound from this PC and Test plays it here.
    if (column.type === 'sound') {
      const current = String(values[position] ?? '');
      return `<div class="row-list-cell row-list-sound"><span class="row-list-cell-label">${safe(column.label)}</span><input type="text" data-row-list-cell="${position}" value="${safe(current)}" placeholder="${safe(column.placeholder || 'Choose a file')}" aria-label="${safe(column.label)}" maxlength="${safe(column.maxLength)}"><span class="row-list-sound-buttons"><button type="button" class="ghost compact" data-row-list-sound-choose>Choose File</button><input type="file" accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg" data-row-list-sound-file hidden><button type="button" class="ghost compact" data-row-list-sound-test aria-label="Test this sound">Test</button></span><small class="row-list-cell-note" data-row-list-sound-note>${safe(rowListSoundNote(current))}</small></div>`;
    }
    const suggestions = column.suggestions === 'streamerbot-commands' ? ' list="row-list-streamerbot-commands"' : '';
    const note = column.suggestions ? `<small class="row-list-cell-note" data-row-list-note>${safe(rowListSuggestionNote(column, values[position]))}</small>` : '';
    const limits = column.type === 'number'
      ? ` inputmode="numeric" step="1"${column.min === undefined ? '' : ` min="${safe(column.min)}"`}${column.max === undefined ? '' : ` max="${safe(column.max)}"`}`
      : ` maxlength="${safe(column.maxLength)}"`;
    return `<label class="row-list-cell"><span class="row-list-cell-label">${safe(column.label)}</span><input type="${column.type}" data-row-list-cell="${position}" value="${safe(values[position] ?? '')}" placeholder="${safe(column.placeholder)}" aria-label="${safe(column.label)}"${limits}${suggestions}${column.required ? ' required' : ''}>${note}</label>`;
  }).join('');
  return `<div class="row-list-row" data-row-list-row>${cells}<button type="button" class="ghost danger compact row-list-remove" data-remove-row-list-row aria-label="Remove this ${safe(itemLabel)}">Remove</button></div>`;
}

function rowListSoundNote(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^\/overlay\/assets\/[a-f0-9]{64}\.(?:mp3|wav|ogg)$/u.test(text)) return `Sound file added (${text.split('.').pop().toUpperCase()}).`;
  return /^https:\/\//u.test(text) ? 'Sound from a web link.' : 'Choose a file: this is not a sound StreamBridge can play.';
}

// Plays a row's sound in the Wizard itself, so the creator can check it before saving.
let rowListSoundPreview;
function testRowListSound(url) {
  rowListSoundPreview?.pause();
  if (!url) { byId('addon-state').textContent = 'Choose a sound file first.'; return; }
  rowListSoundPreview = new Audio(new URL(url, location.origin).href);
  rowListSoundPreview.play().catch(() => { byId('addon-state').textContent = 'That sound could not be played here. Choose the file again.'; });
}

async function pickRowListSound(input) {
  const file = input.files?.[0]; const cell = input.closest('.row-list-sound'); const box = cell?.querySelector('[data-row-list-cell]');
  if (!file || !box) return;
  const status = byId('addon-state');
  const type = file.type || ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' })[file.name.split('.').pop().toLowerCase()] || '';
  if (!['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg'].includes(type)) { status.textContent = 'Choose an MP3, WAV or OGG file.'; input.value = ''; return; }
  status.textContent = `Adding ${file.name}...`;
  try {
    const typed = file.type === type ? file : new File([file], file.name, { type });
    box.value = await uploadOverlayAsset(typed, 'sound');
    const row = cell.closest('[data-row-list-row]'); const name = row?.querySelector('[data-row-list-cell="0"]');
    if (name && !name.value.trim()) name.value = file.name.replace(/\.[^.]+$/u, '').replace(/[_-]+/gu, ' ').trim().slice(0, 60);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    status.textContent = `${file.name} added. Save to keep it.`;
  } catch (error) { status.textContent = error instanceof Error ? error.message : String(error); }
  finally { input.value = ''; }
}

const STREAMING_EFFECT_GUIDES = Object.freeze({
  obs: {
    blackout: 'Right-click the source > Filters > + Color Correction. Name it like the Filter box (for example THSV Blackout), set Brightness to -1 and Contrast to -4, then click the eye to turn it off. Or press Set it up for me.',
    pixelate: 'Install the free Composite Blur plugin. Add a Composite Blur filter to the source, pick Pixelate, name it like the Filter box, and turn it off.',
    'barrel-roll': 'Install the free Move plugin. Add a Move Source filter that turns the source 360 degrees, with a duration a few seconds shorter than the effect seconds. Name it like the Filter box and turn it off.',
    filter: 'Add any filter to the source, name it exactly like the Filter box, and turn it off. StreamBridge turns it on for the effect seconds.',
  },
  sprigcast: {
    blackout: 'Add the Hide it plugin in SprigCast under Tools › Plugin store. Type the source (or sprig) name in the Source box and leave Filter empty: SprigCast blacks it out by itself.',
    pixelate: 'Add the Hide it plugin in SprigCast under Tools › Plugin store. Type the source (or sprig) name in the Source box and leave Filter empty.',
    'barrel-roll': 'Add the Barrel Roll plugin in SprigCast under Tools › Plugin store. Type the source (or sprig) name in the Source box and leave Filter empty.',
    filter: 'Add the filter to the source in SprigCast, name it exactly like the Filter box, and turn it off.',
  },
  meld: {
    blackout: 'In Meld, select the layer, add an effect that darkens it (for example a colour adjustment with brightness at its lowest), rename the effect like the Effect box (for example THSV Blackout), and switch it off.',
    pixelate: 'In Meld, select the layer, add a pixelate or blur effect, rename it like the Effect box, and switch it off.',
    'barrel-roll': 'Meld cannot turn a layer, so Barrel roll is not available. Remove that row or swap it for another effect.',
    filter: 'In Meld, add the effect to the layer, rename it exactly like the Effect box, and switch it off. StreamBridge switches it on for the effect seconds.',
  },
  streamlabs: {
    blackout: 'Right-click the source > Filters > Add filter > Color Correction. Name it like the Filter box (for example THSV Blackout), turn Brightness all the way down, and switch it off. Or press Set it up for me.',
    pixelate: 'Right-click the source > Filters and add a filter that hides detail, name it like the Filter box, and switch it off.',
    'barrel-roll': 'Nothing to set up: StreamBridge turns the source one full circle. Type the source name and leave Filter empty.',
    filter: 'Right-click the source > Filters, add the filter, name it exactly like the Filter box, and switch it off.',
  },
});
const STREAMING_EFFECT_KINDS = Object.freeze([['blackout', 'Blackout'], ['pixelate', 'Pixelate'], ['barrel-roll', 'Barrel roll'], ['filter', 'Any other effect']]);
const STREAMING_EFFECT_STATUS = Object.freeze({ ready: ['Ready', 'status-ready'], 'needs-setup': ['Needs setup', 'status-warning'], 'not-available': ['Not available', 'status-error'], unchecked: ['Not checked', 'status-neutral'] });
/** Under a screen-effects list (ui.streamingAppEffects): check each effect in the creator's app, how-tos, and "Set it up for me". */
function renderStreamingEffectsPanel(ui) {
  if (ui.streamingAppEffects !== true) return '';
  const app = currentStreamingApp();
  if (!app) return '<div class="streaming-effects notice" data-keep-app-words>Pick your streaming app at the top of Extensions. The effect boxes, checks and how-tos then match it.</div>';
  const appName = streamingAppName(app); const guides = STREAMING_EFFECT_GUIDES[app] || {};
  return `<div class="streaming-effects" data-streaming-effects data-keep-app-words><div class="streaming-effects-head"><strong>Effects in ${safe(appName)}</strong><button type="button" class="ghost compact" data-check-streaming-effects>Check in ${safe(appName)}</button></div>`
    + `<p class="streaming-effects-status" data-streaming-effects-status>Press Check to see which effects are ready in ${safe(appName)}.</p><ul class="streaming-effects-list" data-streaming-effects-list></ul>`
    + `<details class="streaming-effects-guide"><summary>How to make each effect in ${safe(appName)}</summary><dl>${STREAMING_EFFECT_KINDS.map(([kind, title]) => `<dt>${safe(title)}</dt><dd>${safe(guides[kind] || '')}</dd>`).join('')}</dl><small>StreamBridge knows an effect by its name or filter: names with Blackout, Pixel, or Barrel roll use those how-tos.</small></details></div>`;
}
function renderStreamingEffectResult(effect, app) {
  const [label, chip] = STREAMING_EFFECT_STATUS[effect.status] || STREAMING_EFFECT_STATUS.unchecked;
  const create = effect.status === 'needs-setup' && effect.canCreate === true ? `<button type="button" class="compact" data-create-streaming-effect="${safe(effect.name)}">Set it up for me</button>` : '';
  const guide = effect.status === 'ready' ? '' : `<small>${safe(STREAMING_EFFECT_GUIDES[app]?.[effect.kind] || '')}</small>`;
  return `<li data-streaming-effect="${safe(effect.name)}"><span class="status-chip ${chip}">${safe(effect.status === 'not-available' ? `Not available in ${streamingAppName(app)}` : label)}</span><strong>${safe(effect.name)}</strong><span>${safe(effect.detail || '')}</span>${guide}${create}</li>`;
}
function streamingEffectLines(editor) {
  return syncRowListEditor(editor).map((line) => { const [name = '', source = '', filter = ''] = line.split('|').map((part) => part.trim()); return { name, source, filter }; }).filter((line) => line.name);
}
function attachStreamingEffectsPanel(panel) {
  if (panel.dataset.streamingEffectsAttached === 'true') return; panel.dataset.streamingEffectsAttached = 'true';
  const editor = panel.closest('[data-row-list-editor]'); const status = panel.querySelector('[data-streaming-effects-status]'); const list = panel.querySelector('[data-streaming-effects-list]');
  const app = currentStreamingApp(); const appName = streamingAppName(app);
  panel.querySelector('[data-check-streaming-effects]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget; const effects = editor ? streamingEffectLines(editor) : [];
    if (!effects.length) { status.textContent = 'Add an effect first.'; return; }
    button.disabled = true; status.textContent = `Checking in ${appName}...`;
    try {
      const result = await api('/wizard/api/streaming-app/effects/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ effects }) });
      const checked = Array.isArray(result.effects) ? result.effects : [];
      list.innerHTML = checked.map((effect) => renderStreamingEffectResult(effect, result.app || app)).join('');
      const ready = checked.filter((effect) => effect.status === 'ready').length;
      status.textContent = `${String(ready)} of ${String(checked.length)} effects ready in ${appName}${result.connected === false ? ' (not connected right now)' : ''}.`;
    } catch (error) { status.textContent = `Could not check: ${error.message}`; }
    finally { button.disabled = false; }
  });
  list.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-create-streaming-effect]'); if (!button) return;
    const effect = (editor ? streamingEffectLines(editor) : []).find((line) => line.name === button.dataset.createStreamingEffect);
    if (!effect) { status.textContent = 'That effect is no longer in the list. Press Check Again.'; return; }
    button.disabled = true; status.textContent = `Setting up ${effect.name} in ${appName}...`;
    try {
      const result = await api('/wizard/api/streaming-app/effects/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(effect) });
      button.closest('li').outerHTML = renderStreamingEffectResult(result, result.app || app);
      status.textContent = result.status === 'ready' ? `${effect.name} is set up in ${appName}.` : `${effect.name}: ${result.detail || 'check it in the app.'}`;
    } catch (error) { status.textContent = `Could not set it up: ${error.message}`; button.disabled = false; }
  });
}

/** Clips in a SprigCast video source (ui section flag sprigcastVideo): check that it sits under each clip page, and "Set it up for me". */
function renderClipVideoPanel(moduleId) {
  if (currentStreamingApp() !== 'sprigcast') return '<p class="addon-settings-notice clip-video" data-keep-app-words>Only used when SprigCast is your streaming app. Pick it at the top of Extensions.</p>';
  return `<div class="streaming-effects clip-video" data-clip-video="${safe(moduleId)}" data-keep-app-words><div class="streaming-effects-head"><strong>Video source in SprigCast</strong><span class="button-row"><button type="button" class="ghost compact" data-clip-video-check>Check in SprigCast</button><button type="button" class="compact" data-clip-video-setup>Set it up for me</button></span></div>`
    + '<small>Set it up when you are off air. It adds one video source under each of this extension\'s pages, sized to the clip area, and changes nothing else.</small>'
    + '<p class="streaming-effects-status" data-clip-video-status>Press Check to see if the video source is in place.</p><ul class="streaming-effects-list" data-clip-video-list></ul></div>';
}
const CLIP_VIDEO_STATUS = Object.freeze({ placed: ['Ready', 'status-ready'], 'needs-setup': ['Needs setup', 'status-warning'], skipped: ['Skipped', 'status-neutral'] });
function renderClipVideoResult(result) {
  const rows = Array.isArray(result.places) ? result.places : [];
  return rows.map((place) => {
    const [label, chip] = CLIP_VIDEO_STATUS[place.status] || CLIP_VIDEO_STATUS.skipped;
    return `<li><span class="status-chip ${chip}">${safe(label)}</span><strong>${safe(place.page)}</strong><span>${safe(place.where)} · ${safe(place.shape)}</span>${place.detail ? `<small>${safe(place.detail)}</small>` : ''}</li>`;
  }).join('');
}
function attachClipVideoPanel(panel) {
  if (panel.dataset.clipVideoAttached === 'true') return; panel.dataset.clipVideoAttached = 'true';
  const moduleId = panel.dataset.clipVideo; const status = panel.querySelector('[data-clip-video-status]'); const list = panel.querySelector('[data-clip-video-list]');
  const run = async (button, setup) => {
    const buttons = panel.querySelectorAll('button'); buttons.forEach((item) => { item.disabled = true; });
    status.textContent = setup ? 'Setting it up in SprigCast...' : 'Checking in SprigCast...';
    try {
      const result = await api(`/wizard/api/streaming-app/clip-video/${setup ? 'setup' : 'check'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moduleId }) });
      list.innerHTML = renderClipVideoResult(result);
      status.textContent = result.message || '';
      if (typeof result.windowNote === 'string' && result.windowNote) status.insertAdjacentHTML('beforeend', `<br><small>${safe(result.windowNote)}</small>`);
      if (result.changed === true && result.undoable === true) status.insertAdjacentHTML('beforeend', `<br><small>${safe('Changed as one step: SprigCast\'s Undo takes it back.')}</small>`);
    } catch (error) { status.textContent = setup ? `Could not set it up: ${error.message}` : `Could not check: ${error.message}`; }
    finally { buttons.forEach((item) => { item.disabled = false; }); }
  };
  panel.querySelector('[data-clip-video-check]')?.addEventListener('click', (event) => { void run(event.currentTarget, false); });
  panel.querySelector('[data-clip-video-setup]')?.addEventListener('click', (event) => { void run(event.currentTarget, true); });
}

function renderRowListEditor(name, label, value, help, ui, schema) {
  const columns = rowListColumns(ui); const itemLabel = String(ui.itemLabel || 'item');
  // A row saved before columns were added or reordered (it has exactly as many cells as the legacy layout)
  // is placed into the current columns: legacyColumnOrder[i] is the column for old cell i.
  const legacy = Array.isArray(ui.legacyColumnOrder) && ui.legacyColumnOrder.every((position) => Number.isInteger(position) && position >= 0 && position < columns.length) ? ui.legacyColumnOrder : undefined;
  const placeLegacy = (cells) => { if (!legacy || cells.length !== legacy.length) return cells; const placed = columns.map(() => ''); legacy.forEach((position, index) => { placed[position] = cells[index]; }); return placed; };
  const rows = (Array.isArray(value) ? value : []).map((line) => placeLegacy(String(line).split('|').map((part) => part.trim())));
  const template = `${columns.map((column) => column.width).join(' ')} auto`;
  const maximum = Number.isInteger(schema.maxItems) ? schema.maxItems : 50;
  const head = columns.map((column) => `<span><strong>${safe(column.label)}</strong>${column.hint ? `<small>${safe(column.hint)}</small>` : ''}</span>`).join('');
  const commandSuggestions = columns.some((column) => column.suggestions === 'streamerbot-commands');
  const commandList = commandSuggestions ? `<datalist id="row-list-streamerbot-commands">${liveStreamerBotCommands().map((command) => `<option value="${safe(command.id)}" label="${safe(command.name || command.id)}"></option>`).join('')}</datalist>` : '';
  // Lists start empty; examples are offered as a button so nothing personal is set up for the creator.
  const examples = Array.isArray(ui.examples) ? ui.examples.filter((line) => typeof line === 'string' && line.trim() !== '').slice(0, maximum) : [];
  const examplesButton = examples.length ? '<button type="button" class="ghost" data-add-row-list-examples>Add Examples</button>' : '';
  return `<fieldset class="row-list-editor" data-row-list-editor data-row-list-max="${safe(maximum)}" data-row-list-item="${safe(itemLabel)}" data-row-list-columns="${safe(JSON.stringify(columns))}"${examples.length ? ` data-row-list-examples="${safe(JSON.stringify(examples))}"` : ''}><legend>${label}</legend>`
    + `<textarea class="hidden" aria-hidden="true" tabindex="-1" name="${safe(name)}" data-addon-string-list="true">${safe(Array.isArray(value) ? value.join('\n') : '')}</textarea>`
    + `<div class="row-list-table" style="--row-list-columns:${safe(template)}"><div class="row-list-head" aria-hidden="true">${head}<span></span></div>`
    + `<div class="row-list-rows" data-row-list-rows>${rows.map((values) => renderRowListRow(columns, values, itemLabel)).join('')}</div></div>`
    + `<p class="row-list-empty" data-row-list-empty${rows.length ? ' hidden' : ''}>No ${safe(itemLabel)}s yet.</p>`
    + `${commandList}<div class="button-row"><button type="button" class="ghost" data-add-row-list-row>Add ${safe(rowListButtonNoun(itemLabel))}</button>${examplesButton}${commandSuggestions ? '<button type="button" class="ghost" data-row-list-refresh-commands>Refresh Commands</button>' : ''}</div>`
    + `${commandSuggestions ? `<small data-row-list-commands-status>${liveStreamerBotCommands().length ? `${String(liveStreamerBotCommands().length)} Streamer.bot commands to pick from.` : 'Refresh Commands to pick one by name, or paste a command ID.'}</small>` : ''}${help}${renderStreamingEffectsPanel(ui)}</fieldset>`;
}

function syncRowListEditor(editor) {
  const textarea = editor.querySelector('textarea[data-addon-string-list]');
  // A row is empty when every box you type in is empty; a dropdown always has a value.
  const lines = [...editor.querySelectorAll('[data-row-list-row]')]
    .map((row) => [...row.querySelectorAll('[data-row-list-cell]')])
    .filter((inputs) => inputs.some((input) => input.tagName !== 'SELECT' && input.value.trim() !== ''))
    .map((inputs) => inputs.map((input) => input.value.replace(/[|\r\n]+/gu, ' ').trim())).map((cells) => cells.join(' | '));
  textarea.value = lines.join('\n');
  const columns = (() => { try { return JSON.parse(editor.dataset.rowListColumns || '[]'); } catch { return []; } })();
  editor.querySelectorAll('[data-row-list-row]').forEach((row) => row.querySelectorAll('[data-row-list-cell]').forEach((input) => {
    const column = columns[Number(input.dataset.rowListCell)]; const note = input.closest('.row-list-cell')?.querySelector('[data-row-list-note]');
    if (column && note) note.textContent = rowListSuggestionNote(column, input.value);
    const soundNote = column?.type === 'sound' ? input.closest('.row-list-sound')?.querySelector('[data-row-list-sound-note]') : undefined;
    if (soundNote) soundNote.textContent = rowListSoundNote(input.value);
  }));
  const empty = editor.querySelector('[data-row-list-empty]'); if (empty) empty.hidden = editor.querySelector('[data-row-list-row]') !== null;
  return lines;
}

function attachRowListEditor(editor) {
  if (editor.dataset.rowListAttached === 'true') return; editor.dataset.rowListAttached = 'true';
  const columns = JSON.parse(editor.dataset.rowListColumns || '[]'); const itemLabel = editor.dataset.rowListItem || 'item'; const maximum = Number(editor.dataset.rowListMax) || 50;
  editor.addEventListener('input', () => syncRowListEditor(editor)); editor.addEventListener('change', () => syncRowListEditor(editor));
  editor.querySelector('[data-add-row-list-examples]')?.addEventListener('click', () => {
    const list = editor.querySelector('[data-row-list-rows]');
    const examples = (() => { try { return JSON.parse(editor.dataset.rowListExamples || '[]'); } catch { return []; } })();
    const names = new Set([...list.querySelectorAll('[data-row-list-row]')].map((row) => [...row.querySelectorAll('[data-row-list-cell]')].find((input) => input.tagName !== 'SELECT')?.value.trim().toLowerCase()).filter(Boolean));
    let added = 0;
    for (const line of examples) {
      if (list.children.length >= maximum) break;
      const cells = String(line).split('|').map((part) => part.trim());
      const name = cells.find((cell, position) => columns[position]?.type !== 'select' && cell !== '')?.toLowerCase();
      if (name && names.has(name)) continue;
      list.insertAdjacentHTML('beforeend', renderRowListRow(columns, cells, itemLabel)); if (name) names.add(name); added += 1;
    }
    syncRowListEditor(editor);
    byId('addon-state').textContent = added ? 'Examples added. Change them to fit your stream, then save.' : 'The examples are already in the list.';
  });
  editor.querySelector('[data-add-row-list-row]').addEventListener('click', () => {
    const list = editor.querySelector('[data-row-list-rows]');
    if (list.children.length >= maximum) { byId('addon-state').textContent = `You can add at most ${String(maximum)} ${itemLabel}s.`; return; }
    list.insertAdjacentHTML('beforeend', renderRowListRow(columns, [], itemLabel)); syncRowListEditor(editor);
    list.lastElementChild?.querySelector('input')?.focus();
  });
  editor.addEventListener('click', (event) => { const button = event.target.closest('[data-remove-row-list-row]'); if (!button) return; button.closest('[data-row-list-row]').remove(); syncRowListEditor(editor); });
  editor.addEventListener('click', (event) => { const choose = event.target.closest('[data-row-list-sound-choose]'); if (choose) choose.parentElement?.querySelector('[data-row-list-sound-file]')?.click(); });
  editor.addEventListener('click', (event) => { const button = event.target.closest('[data-row-list-sound-test]'); if (!button) return; testRowListSound(button.closest('.row-list-sound')?.querySelector('[data-row-list-cell]')?.value.trim() || ''); });
  editor.addEventListener('change', (event) => { if (event.target instanceof HTMLInputElement && event.target.dataset.rowListSoundFile !== undefined) void pickRowListSound(event.target); });
  editor.querySelector('[data-row-list-refresh-commands]')?.addEventListener('click', (event) => {
    const button = event.currentTarget; const status = editor.querySelector('[data-row-list-commands-status]');
    button.disabled = true; if (status) status.textContent = 'Reading Streamer.bot commands...';
    inspectStreamerBot().then((result) => {
      if (!result.available) { if (status) status.textContent = `Streamer.bot is not reachable: ${result.error || 'check that it is running'}.`; return; }
      state.liveCommands = Array.isArray(result.commands) ? result.commands : [];
      const list = editor.querySelector('#row-list-streamerbot-commands');
      if (list) list.innerHTML = liveStreamerBotCommands().map((command) => `<option value="${safe(command.id)}" label="${safe(command.name || command.id)}"></option>`).join('');
      syncRowListEditor(editor);
      if (status) status.textContent = `${String(liveStreamerBotCommands().length)} Streamer.bot commands to pick from.`;
    }).catch((error) => { if (status) status.textContent = error instanceof Error ? error.message : String(error); }).finally(() => { button.disabled = false; });
  });
}

function orderedAddOnProperties(addOn) {
  const properties = addOn.configurationSchema?.properties || {};
  const requested = Array.isArray(addOn.settingsUi?.order) ? addOn.settingsUi.order.filter((name) => typeof name === 'string' && Object.hasOwn(properties, name)) : [];
  const hidden = new Set(Object.entries(addOn.settingsUi?.fields || {}).filter(([, ui]) => ui?.hidden === true).map(([name]) => name));
  const seen = new Set([...requested, ...hidden]);
  return [...requested.filter((name) => !hidden.has(name)).map((name) => [name, properties[name]]), ...Object.entries(properties).filter(([name]) => !seen.has(name))];
}

function addOnSectionTitle(title) {
  const normalized = String(title).replace(/^\s*\d+\s*[.)-]\s*/u, '').trim();
  return normalized.toLocaleLowerCase() === 'start here' ? 'Essentials' : normalized;
}

// Results: an extension that shows its result on an overlay can say it in chat instead, for creators who do
// not add every overlay page to their scenes. Auto uses chat whenever none of its overlay pages is open.
const OVERLAY_OUTPUT_CHOICES = Object.freeze([['auto', 'Auto'], ['overlay', 'Overlay'], ['chat', 'Chat'], ['both', 'Both']]);
function overlayOutputMap(result) {
  const map = {};
  for (const entry of Array.isArray(result?.extensions) ? result.extensions : []) if (entry && typeof entry.moduleId === 'string') map[entry.moduleId] = entry;
  return map;
}
function renderOverlayOutputChoice(addOn) {
  const entry = state.overlayOutput?.[addOn.moduleId];
  if (!entry) return '';
  const options = OVERLAY_OUTPUT_CHOICES.map(([value, label]) => `<option value="${value}"${entry.mode === value ? ' selected' : ''}>${label}</option>`).join('');
  return `<section class="overlay-output" data-overlay-output-card="${safe(addOn.moduleId)}"><div class="title-row"><div><h4>Results</h4><p>${safe(entry.sends)}</p></div><label>Show Results<select data-overlay-output="${safe(addOn.moduleId)}">${options}</select></label></div><small class="hint">Auto posts in chat when no overlay page for this extension is open. Chat goes back to the platform it came from.</small><p class="notice overlay-output-state" role="status" aria-live="polite"></p></section>`;
}
document.addEventListener('change', (event) => {
  const select = event.target.closest?.('[data-overlay-output]');
  if (!select) return;
  const moduleId = select.dataset.overlayOutput; const note = select.closest('.overlay-output')?.querySelector('.overlay-output-state');
  select.disabled = true; if (note) note.textContent = 'Saving…';
  void api('/wizard/api/overlay-output', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moduleId, mode: select.value }) })
    .then((result) => { state.overlayOutput = overlayOutputMap(result); if (note) note.textContent = 'Saved.'; })
    .catch((error) => { if (note) note.textContent = error.message; select.value = state.overlayOutput?.[moduleId]?.mode || 'auto'; })
    .finally(() => { select.disabled = false; });
});

function renderAddOnSettings(addOn) {
  const entries = orderedAddOnProperties(addOn);
  if (!entries.length) return '';
  const byName = new Map(entries);
  const rendered = new Set();
  const fieldUi = addOn.settingsUi?.fields && typeof addOn.settingsUi.fields === 'object' ? addOn.settingsUi.fields : {};
  const savedSettings = addOn.settings && typeof addOn.settings === 'object' ? addOn.settings : {};
  const sharedVoiceAlias = addOn.moduleId === 'thsv.village-hydration-station' && !String(savedSettings.voiceAlias || '').trim()
    ? String(state.addOns.find((candidate) => candidate.moduleId === 'thsv.voice-relay')?.settings?.voiceAlias || '').trim()
    : '';
  const renderNames = (names) => names.filter((name) => byName.has(name)).map((name) => {
    rendered.add(name);
    const value = name === 'voiceAlias' && sharedVoiceAlias ? sharedVoiceAlias : savedSettings[name];
    return renderAddOnField(name, byName.get(name), value, fieldUi[name]);
  }).join('');
  const requestedSections = Array.isArray(addOn.settingsUi?.sections) ? addOn.settingsUi.sections : [];
  let openedEssentialSection = false;
  const sections = requestedSections.filter((section) => section && typeof section.title === 'string' && Array.isArray(section.fields)).map((section, sectionIndex) => {
    const guardLimits = addOn.moduleId === 'thsv.chat-guard' && section.id === 'action-limits';
    const fields = guardLimits ? '' : renderNames(section.fields);
    const groupedFields = guardLimits ? `<div class="chat-guard-limits"><section><h4>Where actions apply</h4><div class="addon-settings-grid">${renderNames(['enforcementPlatforms'])}</div></section><section><h4>Which rules can act</h4><div class="addon-settings-grid">${renderNames(['enforcedRules', 'minimumRuleMatches'])}</div></section><section><h4>Warnings and timeouts</h4><div class="addon-settings-grid">${renderNames(['warningMessage', 'timeoutSeconds'])}</div></section><section><h4>Action frequency</h4><div class="addon-settings-grid">${renderNames(['maximumEnforcementsPerMinute', 'perUserEnforcementCooldownSeconds'])}</div></section></div>` : '';
    const notice = typeof section.notice === 'string' && section.notice.trim() ? `<p class="addon-settings-notice">${safe(section.notice)}</p>` : '';
    const links = Array.isArray(section.links) ? section.links.map((link) => {
      const href = safeAddOnLink(link?.url);
      return href && typeof link?.label === 'string' ? `<a href="${safe(href)}" target="_blank" rel="noreferrer noopener">${safe(link.label)}</a>` : '';
    }).filter(Boolean).join('') : '';
    if (!fields && !groupedFields && !notice && !links) return '';
    const clipVideo = section.sprigcastVideo === true ? renderClipVideoPanel(addOn.moduleId) : '';
    const body = `${notice}${links ? `<div class="addon-settings-links">${links}</div>` : ''}${groupedFields || (fields ? `<div class="addon-settings-grid">${fields}</div>` : '')}${clipVideo}`;
    const disclosureId = typeof section.id === 'string' && section.id.trim() ? section.id.trim() : `section-${sectionIndex}`;
    const openByDefault = section.open === true && !openedEssentialSection;
    if (openByDefault) openedEssentialSection = true;
    return `<details class="addon-settings-section" data-disclosure-key="${safe(`addon:${addOn.moduleId}:settings:${disclosureId}`)}"${addOnVisibilityAttributes(section)} ${openByDefault ? 'open' : ''}><summary><span>${safe(addOnSectionTitle(section.title))}${section.description ? `<small>${safe(section.description)}</small>` : ''}</span></summary><div class="addon-settings-section-body">${body}</div></details>`;
  }).join('');
  const remaining = renderNames(entries.map(([name]) => name).filter((name) => !rendered.has(name)));
  const editor = renderAddOnVisualEditor(addOn);
  if (!sections) return `${editor}<details class="addon-settings-section" data-disclosure-key="${safe(`addon:${addOn.moduleId}:settings:general`)}" open><summary><span>General settings<small>The essential settings supplied by this extension.</small></span></summary><div class="addon-settings-grid">${remaining}</div></details>`;
  return `${editor}${sections}${remaining ? `<details class="addon-settings-section" data-disclosure-key="${safe(`addon:${addOn.moduleId}:settings:other`)}"><summary><span>Other settings<small>Less commonly changed options</small></span></summary><div class="addon-settings-grid">${remaining}</div></details>` : ''}`;
}

/** What each extension permission lets it do, in plain words (the raw IDs stay in the support bundle). */
const ADDON_PERMISSION_LABELS = {
  'events.subscribe': 'reads stream events (chat, follows, subs, tips)',
  'state.private': 'saves its own data on this PC',
  'overlay.publish': 'shows things on its overlay',
  'schedule.bounded': 'runs timers',
  'chat.send': 'posts chat messages',
  'streamerbot.run-approved-action': 'runs the Streamer.bot actions you approve',
  'viewer.foundation.read': 'reads viewer points and profiles',
  'rewards.administer': 'turns its own Twitch channel point rewards on and off',
  'viewer.foundation.mutate': 'changes viewer points',
  'discord.post': 'posts to your Discord webhooks',
  'media.exclusive': 'takes turns playing media with other extensions',
  'media.cache': 'keeps downloaded clips on this PC',
  'media.snapshot': 'takes pictures through OBS and saves them in your folder',
  'audio.folder': 'reads the list of sound files in folders you name, and plays them on its page',
  'community.analytics.read': 'reads community stats',
  'broadcast.control': 'switches scenes, filters and effects in your streaming app',
  'provider.events.publish': 'sends its donations to your alerts',
};
function addOnPermissionLabel(permission) {
  return ADDON_PERMISSION_LABELS[permission] || String(permission).replaceAll(/[._-]+/gu, ' ');
}

function renderAddOnSetupGuide(addOn) {
  if (addOn.health === 'rejected') return '';
  const steps = stepsForStreamingApp(Array.isArray(addOn.installationSteps) ? addOn.installationSteps : []);
  const removals = Array.isArray(addOn.uninstallationSteps) ? addOn.uninstallationSteps : [];
  const checks = Array.isArray(addOn.healthChecks) ? addOn.healthChecks : [];
  const guideSlug = String(addOn.moduleId).replace(/^thsv\./u, '');
  const onlineGuide = `https://github.com/surakage/THSV-StreamBridge-Releases/blob/main/docs/addons/${encodeURIComponent(guideSlug)}.md`;
  const instructions = steps.length
    ? `<p>Complete these steps in order.</p><ol class="setup-checklist">${steps.map((step) => `<li>${safe(step)}</li>`).join('')}</ol>`
    : '<p class="notice"><strong>Ready to configure.</strong> This extension does not require a separate file or manual installation step.</p>';
  return `<details class="form-section addon-setup-guide addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:setup-guide`)}"><summary><span><span class="step-number">1</span><strong>Before you begin</strong><small>Open for complete install and repair instructions.</small></span></summary><div class="addon-step-body">${instructions}${checks.length ? `<h4>How to verify it</h4><ul>${checks.map((check) => `<li>${safe(check.description)}</li>`).join('')}</ul>` : ''}${removals.length ? `<details data-disclosure-key="${safe(`addon:${addOn.moduleId}:repair`)}"><summary>Repair or remove this extension</summary><ul>${removals.map((step) => `<li>${safe(step)}</li>`).join('')}</ul></details>` : ''}<div class="button-row"><a class="button-link ghost compact" href="${safe(onlineGuide)}" target="_blank" rel="noreferrer noopener">Setup Guide</a></div></div></details>`;
}

function updateAddOnFieldVisibility(form) {
  form.querySelectorAll('[data-addon-visible-field]').forEach((container) => {
    const controller = form.elements.namedItem(container.dataset.addonVisibleField);
    let current;
    if (controller instanceof RadioNodeList) current = controller.value;
    else if (controller?.type === 'checkbox') current = controller.checked;
    else current = controller?.value;
    let expected;
    if (container.dataset.addonVisibleValues !== undefined) {
      let values;
      try { values = JSON.parse(container.dataset.addonVisibleValues); } catch { values = []; }
      container.hidden = !Array.isArray(values) || !values.includes(current);
    } else {
      try { expected = JSON.parse(container.dataset.addonVisibleValue); } catch { expected = container.dataset.addonVisibleValue; }
      container.hidden = current !== expected;
    }
  });
  form.querySelectorAll('.addon-settings-section, .chat-guard-limits>section').forEach((section) => {
    const settings = [...section.querySelectorAll('.addon-setting')];
    if (settings.length > 0) section.hidden = settings.every((setting) => setting.hidden);
  });
}

function rememberAddOnSettingsDraft(form) {
  const id = form.dataset.addonSettings;
  const addOn = id === 'thsv.viewer-foundation' ? state.viewerFoundation : id === 'thsv.community-analytics' ? state.communityAnalytics : id === 'thsv.kofi-donations' ? state.kofiDonations : state.addOns.find((candidate) => candidate.moduleId === id);
  const draft = collectAddOnSettings(form, addOn);
  if (addOn && draft !== null) addOn.settings = draft;
}

const DIRECT_ADDON_TRIGGER_REQUIREMENTS = {
  'thsv.kofi-donations': {
    actionId: 'e61c4b43-6cf0-5d56-a1c9-2176ae09c312',
    actionName: 'THSV Addon - Ko-fi Donations - Intake',
    groupName: 'THSV Addon - Ko-fi Donations',
    triggers: ['Ko-fi > Donation'],
  },
  'thsv.scene-actions': {
    actionId: '18bdc91c-64eb-4787-8be9-6a921b272943',
    actionName: 'THSV Scene Actions - Intake',
    groupName: 'THSV Addon - Scene Actions',
    triggers: ['OBS Studio > Scene Changed', 'Streamlabs Desktop > Scene Changed', 'Meld Studio > Scene Changed'],
  },
};

const BROKER_ROUTED_ADDONS = new Set([
  'thsv.automated-shoutouts', 'thsv.discord-chat-archive', 'thsv.fan-crown',
  'thsv.first-five', 'thsv.quote-vault', 'thsv.raid-scout', 'thsv.random-clip-player',
  'thsv.subathon-timer', 'thsv.user-translate', 'thsv.chat-guard', 'thsv.community-analytics', 'thsv.viewer-foundation', 'thsv.viewer-spotlight',
  'thsv.creator-controls',
  'thsv.category-pilot',
  'thsv.live-beacon',
  'thsv.clip-courier',
  'thsv.viewer-lobby',
  'thsv.voice-relay',
  'thsv.follower-pulse',
  'thsv.village-hydration-station',
  'thsv.village-jukebox',
]);

// These are only the fixed actions that an add-on dispatches through the capability broker.
// Direct commands and creator controls such as Enable, Reset, Pause, !clip, and !guardtrust are
// intentionally omitted: Streamer.bot invokes those itself and they need no action grant.
const RECOMMENDED_ADDON_ACTION_NAMES = {
  'thsv.automated-shoutouts': ['THSV Addon - Automated Shoutouts - Lookup Twitch Creator', 'THSV Addon - Automated Shoutouts - Twitch Native Shoutout'],
  'thsv.category-pilot': ['THSV Addon - Category Pilot - Process Probe'],
  'thsv.chat-guard': ['THSV Addon - Chat Guard - Moderate'],
  'thsv.clip-courier': ['THSV Addon - Clip Courier - Create Clip'],
  'thsv.clip-library-cache': ['THSV Addon - Clip Library Cache - Refresh'],
  'thsv.creator-controls': ['THSV Addon - Creator Controls - Provider Controller'],
  // Discord Chat Archive and Live Beacon post through StreamBridge's shared Discord webhooks.
  'thsv.discord-chat-archive': [],
  'thsv.face-filters': ['THSV Extension - Face Filters - Activate Lens', 'THSV Extension - Face Filters - Deactivate Lens', 'THSV Extension - Face Filters - Set Voice', 'THSV Extension - Face Filters - Voice Off', 'THSV Extension - Face Filters - Report Voice'],
  'thsv.streamer-punishments': ['THSV Extension - Streamer Punishments - Set Filter', 'THSV Extension - Streamer Punishments - Switch Scene'],
  'thsv.scene-gates': ['THSV Scene Gate - Apply'],
  // Stream Launch Countdown and Scene Actions only run the creator's own chosen actions; their package actions send controls in.
  'thsv.starting-soon-countdown': [],
  'thsv.scene-actions': [],
  'thsv.stream-session-guard': ['THSV Extension - Stream Break & End Guard - Scene Controller'],
  'thsv.village-hydration-station': ['THSV Addon - Village Hydration Station - Speak'],
  'thsv.fan-crown': ['THSV Addon - Fan Crown - Controller'],
  'thsv.first-five': ['THSV Addon - First Five - Controller'],
  'thsv.follower-pulse': ['THSV Addon - Follower Pulse - Snapshot Page'],
  'thsv.free-game-check': ['THSV Addon - Free Game Check - Refresh', 'THSV Addon - Free Game Check - Settle Twitch Reward'],
  'thsv.live-beacon': [],
  'thsv.quote-vault': ['THSV Addon - Quote Vault - Native Quote Sync'],
  'thsv.raid-scout': ['THSV Addon - Raid Scout - Controller', 'THSV Addon - Raid Scout - Run Ending Ad'],
  'thsv.random-clip-player': ['THSV Addon - Random Clip Player - Get Clips', 'THSV Addon - Random Clip Player - Get Clip Download'],
  'thsv.user-translate': ['THSV Addon - Translate - Translate Text'],
  'thsv.viewer-spotlight': ['THSV Addon - Viewer Spotlight - Settle Reward'],
  'thsv.voice-relay': ['THSV Addon - Voice Relay - Speak'],
  'thsv.village-jukebox': ['THSV Addon - Village Jukebox - Resolve YouTube Track', 'THSV Addon - Village Jukebox - Settle Twitch Reward'],
};
/**
 * The fixed list above, or else the scanned Streamer.bot actions this add-on's own package
 * created ("THSV Addon - <name> - …" or "THSV Extension - <name> - …").
 */
function recommendedActionNames(addOn) {
  const fixed = RECOMMENDED_ADDON_ACTION_NAMES[addOn?.moduleId];
  if (fixed) return fixed;
  if (!addOn?.name) return [];
  const prefixes = [`THSV Addon - ${addOn.name} - `, `THSV Extension - ${addOn.name} - `];
  return state.liveActions.map((action) => action.name).filter((name) => prefixes.some((prefix) => name.startsWith(prefix)));
}

const RAID_SCOUT_CONTROLLER_ACTION_ID = '6a78d950-17b5-4a98-9de7-1a5b4275f31c';
const RAID_SCOUT_RUN_ENDING_AD_ACTION_ID = '18a8de7c-1c5f-4a1e-8d58-7944c74060d5';

function renderAddOnQuickSummary(addOn, hasSettings) {
  const steps = stepsForStreamingApp(Array.isArray(addOn.installationSteps) ? addOn.installationSteps : []);
  const recommended = recommendedActionNames(addOn);
  const triggerRequirement = DIRECT_ADDON_TRIGGER_REQUIREMENTS[addOn.moduleId];
  const commandNames = Array.isArray(addOn.commandsProvided) ? addOn.commandsProvided.map((command) => command.name).filter(Boolean) : [];
  const connection = addOn.moduleId === 'thsv.viewer-lobby'
    ? 'Creator controls + chat'
    : triggerRequirement
    ? `${triggerRequirement.triggers.length} direct trigger${triggerRequirement.triggers.length === 1 ? '' : 's'}`
    : commandNames.length
      ? `${commandNames.length} included command${commandNames.length === 1 ? '' : 's'}`
      : 'No direct trigger';
  return `<section class="addon-quick-summary" aria-label="Simple setup summary"><div><small>Settings</small><strong>${hasSettings ? 'Optional' : 'None'}</strong></div><div><small>Streamer.bot</small><strong>${safe(connection)}</strong></div><div><small>Approvals</small><strong>${recommended.length ? `${recommended.length} recommended` : 'None'}</strong></div><div><small>Setup steps</small><strong>${steps.length || 'None'}</strong></div></section>`;
}

function renderAddOnTriggerReadiness(addOn) {
  if (addOn.moduleId === 'thsv.village-hydration-station') {
    return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.village-hydration-station:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect hydration once</strong><small>Choose the broadcaster command, Stream Deck, or creator hotkeys.</small></span><span class="status-chip status-ready">No voice setup</span></summary><div class="addon-step-body"><p class="notice"><strong>Hydration does not use Voice Control.</strong> Microphone listening and spoken-command triggers are not required.</p><ol><li>Use the saved broadcaster-only <strong>!water</strong> command for chat control, or attach <strong>Log Water</strong> to a Stream Deck button or creator hotkey.</li><li>Keep Twitch and Kick hydration rewards on their existing main platform intake actions. YouTube and TikTok use the saved automatic viewer command.</li><li>Keep <strong>Speak</strong> triggerless and approve it only when optional Speaker.bot reminders are enabled.</li><li>Attach Undo, Snooze, and Reset only to creator-controlled buttons or hotkeys.</li></ol></div></details>`;
  }
  if (addOn.moduleId === 'thsv.viewer-lobby') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.viewer-lobby:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect the lobby controls</strong><small>Viewer commands use the main chat intakes; only creator controls need your own triggers.</small></span><span class="status-chip status-neutral">Control import required</span></summary><div class="addon-step-body"><div class="notice"><strong>Normal stream flow</strong><p>Open the lobby &rarr; viewers use <code>!join</code> &rarr; choose Next or Random &rarr; Complete the current viewer &rarr; Close or Clear when finished.</p></div><ol><li>Import <strong>THSV StreamBridge - Viewer Lobby</strong> in Streamer.bot.</li><li>Leave the imported actions without public chat or platform-event triggers.</li><li>Attach <strong>Open, Close, Pause, Resume, Next, Random, Complete,</strong> and <strong>Clear</strong> only to creator-controlled hotkeys, Stream Deck buttons, or optional Scene Actions.</li><li>Keep Twitch, YouTube, Kick, and TikTok chat triggers on the existing main THSV intake actions. Do not create duplicate <code>!join</code> commands in Command Sync.</li><li>Add the browser source below to OBS, Meld, or Streamlabs Desktop, then send a queue preview.</li></ol><p class="notice"><strong>What the controls mean:</strong> Pause and Close keep the saved queue but stop new joins. Complete removes the selected viewer. Next and Random finish the current selection before choosing another. Clear permanently empties the queue.</p></div></details>`;
  if (addOn.moduleId === 'thsv.creator-controls') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.creator-controls:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect your profile buttons</strong><small>Each Apply Profile action runs one saved setup.</small></span><span class="status-chip status-neutral">One approval needed</span></summary><div class="addon-step-body"><div class="notice"><strong>Easy mapping</strong><ul><li><strong>Apply Profile 1</strong> &rarr; Starting Soon</li><li><strong>Apply Profile 2</strong> &rarr; Gameplay</li><li><strong>Apply Profile 3</strong> &rarr; Just Chatting</li></ul></div><ol><li>Import <strong>THSV StreamBridge - Creator Controls</strong> in Streamer.bot.</li><li>Leave <strong>Provider Controller</strong> enabled with no trigger. Approve only that controller in the next wizard step.</li><li>Add your scene-change trigger, hotkey, or deck button to the matching <strong>Apply Profile</strong> action. Do not attach those triggers to Provider Controller.</li><li>Save the wizard, restart StreamBridge, temporarily allow Test buttons, and run one Apply Profile action.</li><li>Confirm the title/category changed, then turn Test buttons back off before going live.</li></ol><p class="notice"><strong>TikTok is intentionally not listed:</strong> TikFinity does not provide a verified equivalent for changing live title/category. Blank category fields are safely skipped.</p></div></details>`;
  if (addOn.moduleId === 'thsv.free-game-check') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.free-game-check:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect redemption-only checks</strong><small>One matching reward or points command starts one GamerPower lookup.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings before using YouTube or TikTok points.</li><li>Import <strong>THSV StreamBridge - Free Game Check</strong>. Leave Refresh and Settle Twitch Reward triggerless.</li><li>Approve <strong>Refresh</strong> and <strong>Settle Twitch Reward</strong> below. For Discord posts, add a webhook under <strong>Discord &gt; Webhooks</strong> and choose it in the settings.</li><li>Create a pending <strong>Free Games</strong> Twitch reward and a Kick reward, then paste their stable IDs. Keep one Reward Redemption trigger on each existing intake.</li><li>Choose the YouTube and TikTok command and points cost. Save and restart; no separate Streamer.bot Command object is needed.</li></ol><p class="notice"><strong>No timer:</strong> the extension checks only after a valid live redemption. Available games produce one source-chat Discord guide; no games or lookup failures refund Twitch and Viewer Foundation points. Kick remains accepted because Streamer.bot does not currently expose an equivalent refund method.</p></div></details>`;
  if (addOn.moduleId === 'thsv.village-jukebox') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.village-jukebox:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect the jukebox safely</strong><small>One private resolver validates YouTube tracks; the main intakes receive viewer commands.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings first if YouTube or TikTok viewers will spend Bridge points.</li><li>Import <strong>THSV StreamBridge - Village Jukebox</strong> in Streamer.bot.</li><li>Get a free YouTube key: open <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener noreferrer">YouTube Data API v3 in Google Cloud</a>, sign in, create a project if it asks, and press <strong>Enable</strong>. Then open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">Credentials</a>, choose <strong>Create credentials</strong> → <strong>API key</strong>, and copy it. Optional but safer: press <strong>Edit API key</strong> and limit it to YouTube Data API v3.</li><li>Open <strong>Resolve YouTube Track</strong>, paste the key into the <code>villageJukeboxYouTubeApiKey</code> Set Argument, then Save and Compile. Leave both imported actions triggerless.</li><li>Approve <strong>Resolve YouTube Track</strong> below. Approve <strong>Settle Twitch Reward</strong> only when the Twitch reward path is enabled.</li><li>Choose which jukebox commands are enabled in this wizard. Save and restart; the existing main chat intakes register them automatically without Command Sync packages.</li><li>Add the browser-source URL below at <strong>640 x 460</strong>, save, restart StreamBridge, and request a track with <code>!sr song or YouTube link</code>.</li></ol><div class="jukebox-key-test"><button type="button" class="ghost" data-jukebox-key-test>Test Key</button><p class="notice" data-jukebox-key-test-state role="status" aria-live="polite">Looks up one public video through Streamer.bot. Nothing is queued or played.</p></div><p class="notice"><strong>Keep the API key private:</strong> it stays in Streamer.bot and must never be pasted into the wizard, logs, or support messages. Spotify playback is intentionally excluded; only use music you are permitted to broadcast.</p></div></details>`;
  if (addOn.moduleId === 'thsv.first-five') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.first-five:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect each platform once</strong><small>Rewards use the main intakes; one controller changes Twitch rewards safely.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings before using YouTube or TikTok points.</li><li>Import the First Five Streamer.bot package. Leave <strong>Controller</strong> triggerless and approve only that action below.</li><li>Keep one Twitch and one Kick Reward Redemption trigger on their existing main THSV intake actions. Paste the five stable reward IDs for each platform in placement order.</li><li>Choose the no-response command name in this wizard. It registers automatically for YouTube and TikTok after save and restart.</li><li>Save, restart StreamBridge, then test each path separately. Never attach reward triggers to the controller.</li></ol><p class="notice"><strong>One claim path per platform:</strong> duplicate intake triggers can process the same claim twice. Twitch can settle pending rewards; Kick claims are accepted directly because equivalent refund methods are unavailable.</p></div></details>`;
  if (addOn.moduleId === 'thsv.fan-crown') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.fan-crown:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect the crown safely</strong><small>Twitch uses its controller; Kick rewards and point commands stay on the main intakes.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings before enabling YouTube or TikTok crown claims.</li><li>Import the Fan Crown package. Leave <strong>Controller</strong> triggerless and approve only that action below.</li><li>Create the Twitch reward inside Streamer.bot and paste its stable ID. Paste the Kick reward ID only if Kick claims are enabled.</li><li>Choose the no-response command name in this wizard. It registers automatically for YouTube and TikTok after save and restart.</li><li>Save, restart StreamBridge, test one claim, and use the imported Reset action only as a creator control.</li></ol><p class="notice"><strong>Do not duplicate reward triggers:</strong> both native rewards arrive through the existing platform intakes. Twitch supports fulfillment and rollback; Kick does not expose the same settlement controls.</p></div></details>`;
  if (addOn.moduleId === 'thsv.polls-predictions') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.polls-predictions:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use Streamer.bot's own poll events</strong><small>StreamBridge reads Twitch polls, predictions and YouTube polls straight from Streamer.bot.</small></span><span class="status-chip status-ready">No import or extra trigger</span></summary><div class="addon-step-body"><ol><li>Keep your Twitch and YouTube accounts connected in Streamer.bot.</li><li>Start a poll or prediction from Twitch or YouTube as usual. Its card appears on the overlay and updates as votes come in.</li><li>Use a Streamer.bot test poll or prediction to try the cards before going live.</li></ol></div></details>`;
  if (addOn.moduleId === 'thsv.end-credits') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.end-credits:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing platform intakes</strong><small>End Credits collects names from events the main bridge already receives.</small></span><span class="status-chip status-ready">No import or extra trigger</span></summary><div class="addon-step-body"><ol><li>Keep the main THSV Twitch, YouTube, Kick, TikTok, Streamlabs, and Ko-fi intake triggers in Streamer.bot.</li><li>The list starts fresh when your stream goes live, then fills with follows, subscriptions, gifts, support, raids and moderators who chat.</li><li>Add the browser-source URL below to your ending scene. The credits roll each time that scene is shown.</li><li>Moderators can type <code>!credits</code> to roll them, <code>!credits stop</code> to hide them, or <code>!credits reset</code> for a fresh list.</li></ol></div></details>`;
  if (addOn.moduleId === 'thsv.stream-labels') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.stream-labels:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing platform intakes</strong><small>Stream Labels listens to events the main bridge already receives.</small></span><span class="status-chip status-ready">No import or extra trigger</span></summary><div class="addon-step-body"><ol><li>Keep the main THSV Twitch, YouTube, Kick, TikTok, Streamlabs, and Ko-fi intake triggers in Streamer.bot.</li><li>Do not attach duplicate triggers to this extension. It receives normalized follows, subscriptions, gifts, cheers, donations, and other configured events internally.</li><li>Save the label layout, restart StreamBridge, then copy the browser-source URL below into OBS, Meld, or Streamlabs Desktop.</li><li>Send a simulated preview and confirm the source updates before relying on it live.</li></ol><p class="notice"><strong>One connection:</strong> the labels share StreamBridge's existing overlay connection and never open another Streamer.bot WebSocket.</p></div></details>`;
  if (addOn.moduleId === 'thsv.village-roll-call') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.village-roll-call:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Choose rewards or points</strong><small>Twitch and Kick use native rewards; YouTube and TikTok use Viewer Foundation points.</small></span><span class="status-chip status-ready">Command automatic</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings before enabling YouTube or TikTok check-ins.</li><li>Create the Twitch check-in reward inside Streamer.bot, enable Skip Reward Queue, and paste its stable ID. Paste a stable Kick reward ID if Kick is enabled.</li><li>Keep one Reward Redemption trigger on each existing main platform intake. Do not attach a trigger directly to Roll Call.</li><li>Choose the check-in command name in this wizard. It registers automatically for YouTube and TikTok after save and restart.</li><li>Save the time zone and points cost, restart StreamBridge, then test each enabled platform once.</li></ol><p class="notice"><strong>One daily check-in per stable platform account:</strong> duplicates do not score twice. Twitch/Kick rewards and YouTube/TikTok point commands share the same bounded monthly leaderboard.</p></div></details>`;
  if (addOn.moduleId === 'thsv.viewer-spotlight') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.viewer-spotlight:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect card requests</strong><small>Viewer Foundation and Community Analytics supply the card; the overlay stores no identity history.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Viewer Foundation is built in. Enable <strong>Community Analytics</strong> before using identity-backed cards.</li><li>Import Viewer Spotlight. Approve <strong>Settle Reward</strong> only for Twitch reward requests. For Discord snapshots, choose a webhook from <strong>Discord &gt; Webhooks</strong> in the settings.</li><li>Keep Twitch/Kick reward triggers on their existing main intakes. The saved YouTube/TikTok request command registers automatically after restart.</li><li>Add the browser-source URL below, accept the public-field disclosure, save, and restart StreamBridge.</li><li>Use Manual cards and Stream Score below for a safe offline check before enabling viewer requests.</li></ol><p class="notice"><strong>Fail closed:</strong> missing viewer projections, queue limits, cooldowns, stream-end cleanup, or overlay failures reject the card and refund supported pending payment paths.</p></div></details>`;
  if (addOn.moduleId === 'thsv.voice-relay') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.voice-relay:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect Voice Relay</strong><small>One bounded queue serves alert speech and optional viewer TTS.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Create and test the exact voice alias in Speaker.bot, then connect Speaker.bot inside Streamer.bot.</li><li>Import Voice Relay. Leave <strong>Speak</strong> triggerless, approve only Speak below, and attach Pause/Resume/Stop only to creator controls.</li><li>For Twitch/Kick viewer TTS, keep native reward triggers on the existing main platform intakes and paste their stable reward IDs.</li><li>For YouTube/TikTok, choose the request command in this wizard and enable Viewer Foundation points. The command registers automatically after restart.</li><li>Add the browser-source URL below if the speaking card is enabled. Save, restart, and test a harmless short phrase.</li></ol><p class="notice"><strong>Safety first:</strong> links and control characters are removed, text and queue sizes are bounded, cooldown memory is capped, and failures refund supported Viewer Foundation point requests.</p></div></details>`;
  if (addOn.moduleId === 'thsv.prize-wheel') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.prize-wheel:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Enable the wheel command</strong><small>The saved command uses the existing platform chat intakes automatically.</small></span><span class="status-chip status-ready">Command automatic</span></summary><div class="addon-step-body"><ol><li>Enter 2–10 unique choices and choose the command name.</li><li>Save and restart StreamBridge. No Command Sync package or separate Streamer.bot Command object is needed.</li><li>Keep chat-message triggers on the existing main THSV platform intake actions. Do not add duplicate triggers to the wheel.</li><li>Add the browser-source URL below and send a preview before running <code>!spinwheel</code>.</li></ol><p class="notice"><strong>Server-selected result:</strong> StreamBridge chooses and records the winner before the animation starts. A second spin is rejected until the first finishes.</p></div></details>`;
  if (addOn.moduleId === 'thsv.chat-play-pack') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.chat-play-pack:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect optional game providers</strong><small>Game commands already use the main chat intakes and one Viewer Foundation balance.</small></span><span class="status-chip status-neutral">Provider import optional</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings first.</li><li>Import <strong>THSV StreamBridge - Chat Play Pack</strong> only when using the OpenTDB or Dictionary provider actions.</li><li>Leave those provider actions triggerless. The existing platform chat intakes deliver every game command automatically.</li><li>Enable or disable each game in this wizard. No separate Streamer.bot Command objects or Command Sync package is needed.</li><li>Approve only the OpenTDB or Dictionary fetch action(s) you enabled. Creator-only Trivia and Unscramble require no approved provider action.</li><li>After the automatic intake path passes, disable legacy game Command objects to keep Streamer.bot tidy.</li><li>Keep creator fallback questions and words filled in when using Mixed mode. Add the browser-source URL only when you want result cards.</li></ol><p class="notice"><strong>One intake path:</strong> Chat Play reads normalized public chat directly, ignores the bridge's derived command copy, and opens no additional WebSocket connection. Losing never removes points; persistent caps, cooldowns, serialized rounds, and idempotent awards prevent farming and replay problems.</p></div></details>`;
  if (addOn.moduleId === 'thsv.village-polls') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.village-polls:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing chat intakes</strong><small>No separate Streamer.bot commands or poll triggers are needed.</small></span><span class="status-chip status-ready">Direct chat commands</span></summary><div class="addon-step-body"><ol><li>Keep chat-message triggers on the existing main THSV Twitch, YouTube, Kick, and TikTok intake actions.</li><li>Do not generate Chat Polls commands in Command Sync and do not attach separate poll triggers in Streamer.bot.</li><li>Restart StreamBridge after saving the enabled setting.</li><li>Open a poll with <code>!poll open Question | First choice | Second choice</code>, vote with <code>!vote 1</code>, and close it with <code>!poll close</code>.</li></ol><p class="notice"><strong>One universal total:</strong> Chat Polls reads normalized chat directly and combines Twitch, YouTube, Kick, and TikTok votes. Native Twitch and YouTube polls are not mixed in because Kick and TikTok votes cannot be inserted into those provider totals. Opening and closing are announced to all four chats; the result also appears for 12 seconds on the Chat Polls overlay.</p></div></details>`;
  if (addOn.moduleId === 'thsv.viewer-foundation') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.viewer-foundation:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing chat intakes</strong><small>Points and lurk commands register automatically from the saved names.</small></span><span class="status-chip status-ready">Commands automatic</span></summary><div class="addon-step-body"><ol><li>Keep chat, follow, subscription, membership, gift, cheer, Super Chat, raid, and reward triggers on the existing main THSV platform intake actions.</li><li>Choose the balance and lurk command names in this wizard, save, and restart StreamBridge.</li><li>Viewers can then use <code>!points</code> and <code>!lurk</code> without separate Streamer.bot Command objects or Command Sync packages.</li><li>Use local test events before going live. Disable legacy duplicate Command objects only after this intake-owned path passes.</li></ol><p class="notice"><strong>Time tracking is observation-based:</strong> platforms do not expose a dependable cross-platform silent-viewer list. Active time is settled when a viewer continues chatting; lurk time settles on their next message or when the final observed platform goes offline.</p></div></details>`;
  if (addOn.moduleId === 'thsv.village-draw') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.village-draw:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing chat intakes</strong><small>No separate Streamer.bot commands or giveaway triggers are needed.</small></span><span class="status-chip status-ready">Direct chat commands</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings first.</li><li>Keep chat-message triggers on the existing main THSV Twitch, YouTube, Kick, and TikTok intake actions.</li><li>Do not generate Giveaway Draw commands in Command Sync and do not attach duplicate triggers in Streamer.bot.</li><li>Save the prize and entry settings, restart StreamBridge, then use the authenticated controls below to open entries.</li><li>Viewers use <code>!enter</code>, <code>!tickets 3</code>, and <code>!mytickets</code> directly in chat.</li></ol><p class="notice"><strong>Management stays protected:</strong> <code>!giveaway</code> shows public status, while management arguments still require Moderator or Broadcaster. Pending point purchases must settle before entries can close or a winner can be drawn.</p></div></details>`;
  if (addOn.moduleId === 'thsv.clip-library-cache') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.clip-library-cache:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect the Clip Engine library</strong><small>One internal action supplies every Clip Engine experience.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Import <strong>THSV StreamBridge - Clip Library Cache</strong> in Streamer.bot.</li><li>Leave <strong>Refresh</strong> enabled and triggerless. Do not attach a timer or platform trigger.</li><li>Approve only Refresh in the next wizard step, enable the shared clip list, save, and restart StreamBridge.</li><li>Use the Clip Engine cards above to configure Random Clip Player, Clip Courier, or Raid Scout playback.</li></ol><p class="notice"><strong>Clip Engine foundation:</strong> this component owns the shared bounded Twitch lookup. It stays optional for creators who do not use clips, while every enabled clip experience shares the same records and avoids duplicate API requests.</p><p>It has no overlay and never plays, posts, or downloads a clip by itself.</p></div></details>`;
  if (addOn.moduleId === 'thsv.clip-courier') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.clip-courier:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Connect !clip and Discord</strong><small>The main Twitch intake owns the command; one private helper creates the clip and StreamBridge posts it.</small></span><span class="status-chip status-neutral">Package import required</span></summary><div class="addon-step-body"><ol><li>Import <strong>THSV StreamBridge - Clip Courier</strong> in Streamer.bot. Leave Create Clip triggerless.</li><li>Open <strong>Create Clip</strong>. Set <code>clipCourierDurationSeconds</code> to <strong>30</strong> or <strong>60</strong>, then Save and Compile.</li><li>Add your Discord webhook under <strong>Discord &gt; Webhooks</strong>, then choose it in the settings above. If you imported an older version, the <strong>Deliver</strong> action is no longer used and can be deleted.</li><li>Approve <strong>Create Clip</strong> below, enable Clip Courier, save, and restart StreamBridge.</li><li>Test <code>!clip</code> from Twitch through the main intake. Disable any older Streamer.bot <code>!clip</code> Command object so only the intake-owned route responds.</li><li>Optional: install Clip Library Cache and enable current-stream discovery if clips made without <code>!clip</code> should also be sent.</li></ol><p class="notice"><strong>No old-library posting:</strong> automatic discovery accepts only Twitch clip timestamps inside the stream session observed by StreamBridge. If the session boundary is unknown, it sends nothing. Never paste a webhook link into a support message.</p></div></details>`;
  if (addOn.moduleId === 'thsv.community-analytics') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.community-analytics:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Confirm the data path</strong><small>Community Analytics listens to the existing Bridge intakes.</small></span><span class="status-chip status-ready">No extension import needed</span></summary><div class="addon-step-body"><ol><li>Review the built-in <strong>Viewer Foundation</strong> settings first.</li><li>Keep Twitch, YouTube, Kick, and TikTok triggers attached to their main <strong>THSV &lt;Platform&gt; - Intake</strong> actions.</li><li>Do not create a Community Analytics action or attach duplicate chat triggers.</li><li>Save the selected platforms and restart StreamBridge. Local counters update when normalized events arrive.</li><li>Use the Reports section below to refresh the session summary or export bounded reports.</li></ol><p class="notice">This is a private local observation tool, not official platform analytics. It stores no chat text, display names, avatars, raw events, or financial amounts.</p></div></details>`;
  if (addOn.moduleId === 'thsv.chat-guard') return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="addon:thsv.chat-guard:trigger-readiness"><summary><span><span class="step-number">3</span><strong>Use the existing chat intakes</strong><small>Moderation uses one helper; trusted-viewer replies are registered automatically.</small></span><span class="status-chip status-neutral">Moderation import optional</span></summary><div class="addon-step-body"><ol><li>Import the version-matched Chat Guard package only when automatic moderation is needed. Leave both helper actions triggerless.</li><li>Approve <strong>Moderate</strong> only after observation testing. The Trust Viewer helper is retained for backward compatibility but is no longer required by the intake-owned command.</li><li>Keep platform chat triggers only on the main THSV intake actions.</li></ol><p><strong>To trust someone:</strong> as broadcaster or moderator, reply to that viewer's chat message with <code>!guardtrust</code>. StreamBridge reads the stable reply identity and adds it locally after restart.</p><p class="notice">Twitch, YouTube, and Kick support the reply workflow. For TikTok, use the clearly labeled manual fallback.</p></div></details>`;
  const requirement = DIRECT_ADDON_TRIGGER_REQUIREMENTS[addOn.moduleId];
  const automaticCommands = Array.isArray(addOn.commandsProvided) ? addOn.commandsProvided.map((command) => command.name).filter(Boolean) : [];
  if (!requirement && automaticCommands.length > 0) return `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:trigger-readiness`)}"><summary><span><span class="step-number">3</span><strong>Use the existing chat intakes</strong><small>Enabled extension commands are registered automatically after restart.</small></span><span class="status-chip status-ready">${safe(`${automaticCommands.length} auto command${automaticCommands.length === 1 ? '' : 's'}`)}</span></summary><div class="addon-step-body"><p><strong>No Streamer.bot Command object or extra trigger is required.</strong></p><p>The commands below already work through your THSV chat actions, and no two features can share a command.</p><p class="notice"><strong>Old commands:</strong> existing Streamer.bot commands can stay while you test. Turn off duplicates once these work live.</p><ul>${automaticCommands.map((command) => `<li><code>${safe(command)}</code></li>`).join('')}</ul></div></details>`;
  if (!requirement) return BROKER_ROUTED_ADDONS.has(addOn.moduleId)
    ? `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:trigger-readiness`)}"><summary><span><span class="step-number">3</span><strong>Connect Streamer.bot</strong><small>Confirm whether this extension needs its own trigger.</small></span><span class="status-chip status-ready">No direct trigger needed</span></summary><div class="addon-step-body"><p><strong>Nothing needs to be attached manually.</strong></p><p>It gets stream events through StreamBridge. Keep your platform triggers on the main THSV actions.</p></div></details>`
    : '';

  const expected = `<ul class="trigger-checklist">${requirement.triggers.map((trigger) => `<li>${safe(trigger)}</li>`).join('')}</ul>`;
  const shell = (status, tone, body, open = false) => `<details class="form-section addon-trigger-readiness addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:trigger-readiness`)}" ${open ? 'open' : ''}><summary><span><span class="step-number">3</span><strong>Connect Streamer.bot</strong><small>Check the imported intake action and its required triggers.</small></span><span class="status-chip status-${tone}">${safe(status)}</span></summary><div class="addon-step-body">${body}<div class="button-row"><button type="button" class="ghost" data-inspect-addon-actions>Refresh Status</button></div></div></details>`;
  if (!state.liveActions.length) return shell('Not checked', 'neutral', `<p><strong>Your saved Streamer.bot triggers remain active.</strong> Refresh the live action list when you want the wizard to verify this setup.</p><div class="trigger-requirement"><strong>Action</strong><span>${safe(requirement.actionName)}</span><strong>Group</strong><span>${safe(requirement.groupName)}</span></div><h4>Required triggers</h4>${expected}`, true);

  const action = state.liveActions.find((candidate) => candidate.id === requirement.actionId);
  if (!action) return shell('Setup needed', 'warning', `<p class="error"><strong>${safe(requirement.actionName)}</strong> was not found. Import the extension's Streamer.bot package, then add the triggers below to that action.</p><h4>Required triggers</h4>${expected}`, true);

  const expectedCount = requirement.triggers.length;
  const countKnown = Number.isInteger(action.triggerCount);
  const countReady = countKnown && action.triggerCount >= expectedCount;
  const actionReady = action.enabled !== false;
  const nameReady = action.name === requirement.actionName;
  const currentGroup = actionGroupName(action);
  const groupReady = currentGroup === requirement.groupName;
  const ready = actionReady && countReady && nameReady && groupReady;
  const countText = countKnown ? `${action.triggerCount} attached trigger${action.triggerCount === 1 ? '' : 's'} reported` : 'attached-trigger count unavailable';
  const status = ready ? 'Ready' : 'Setup needed';
  const detail = !actionReady
    ? 'The intake action is disabled in Streamer.bot.'
    : !nameReady
      ? `The stable action ID is present, but it is named "${action.name}" instead of "${requirement.actionName}".`
      : !groupReady
        ? `The action is in "${currentGroup}" instead of its expected "${requirement.groupName}" group.`
        : countReady
      ? `${countText}. The documented GetActions read exposes a count, not trigger names, so compare the labels below after manual edits.`
      : `${countText}; at least ${expectedCount} ${expectedCount === 1 ? 'is' : 'are'} required.`;
  return shell(status, ready ? 'ready' : 'warning', `<p class="${ready ? 'notice' : 'error'}"><strong>${safe(requirement.actionName)}</strong> is ${actionReady ? 'enabled' : 'disabled'}; ${safe(detail)}</p><div class="trigger-requirement"><strong>Expected group</strong><span>${safe(requirement.groupName)}</span></div><h4>Required triggers</h4>${expected}`, !ready);
}

function renderViewerFoundationAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.viewer-foundation' || !addOn.enabled) return '';
  const links = (addOn.settings?.accountLinks || []).map((value) => String(value).split('|')).filter((parts) => parts.length === 3);
  const linkedAccounts = links.length === 0
    ? '<p class="notice">No linked accounts yet.</p>'
    : `<ul class="entity-list">${links.map(([viewerId, platform, userId]) => `<li class="entity-row"><span class="entity-item"><strong>${safe(viewerId)}</strong><small>${safe(addOnOptionLabel(platform))} stable ID: ${safe(userId)}</small></span><button type="button" class="entity-remove" data-viewer-link-remove="${safe(`${viewerId}|${platform}|${userId}`)}" aria-label="Remove ${safe(platform)} link from ${safe(viewerId)}">Remove</button></li>`).join('')}</ul>`;
  return `${renderPointsManager()}<details class="form-section" data-disclosure-key="addon:thsv.viewer-foundation:administration"><summary><span><strong>Advanced: accounts, corrections &amp; privacy</strong><small>Find a viewer by ID, link accounts, undo a correction, or erase a record.</small></span></summary><div class="addon-step-body">
    <p class="notice"><strong>No chat text is stored.</strong> Each viewer's latest name is kept so you can find them in the points list.</p>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:find"><summary>1. Find a viewer</summary><div class="addon-step-body"><p>Search by viewer ID or account ID.</p><div class="button-row"><button type="button" class="ghost" data-viewer-admin-status>Refresh private-state summary</button><button type="button" class="ghost" data-viewer-admin-audit>Show recent administration history</button></div><form class="addon-settings-grid" data-viewer-search-id-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64" placeholder="alex"></label><div class="button-row full-row"><button type="submit">Find by Viewer ID</button></div></form><form class="addon-settings-grid" data-viewer-search-account-form><label>Platform<select name="platform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok</option><option value="facebook">Facebook</option></select></label><label>Stable platform user ID<input name="userId" required maxlength="256" autocomplete="off" placeholder="Not a display name or channel URL"></label><div class="button-row full-row"><button type="submit">Find by platform account</button></div></form><pre class="diagnostic full-row" data-viewer-admin-output>Choose a search or administration operation.</pre></div></details>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:links"><summary>2. Link verified platform accounts</summary><div class="addon-step-body">${linkedAccounts}<form class="addon-settings-grid" data-viewer-link-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64" placeholder="alex"></label><label>Platform<select name="platform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok</option><option value="facebook">Facebook</option></select></label><label>Stable platform user ID<input name="userId" required maxlength="256" autocomplete="off"></label><label>Audit reason<input name="reason" required minlength="3" maxlength="200" placeholder="Verified both accounts with the viewer"></label><label class="check full-row"><input name="approved" type="checkbox" required> I verified this stable account belongs to this viewer.</label><div class="button-row full-row"><button type="submit">Add verified link</button></div></form><small>Restart to apply link changes.</small></div></details>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:points"><summary>3. Correct or safely undo points</summary><div class="addon-step-body"><form class="addon-settings-grid" data-viewer-correction-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64"></label><label>Correction<select name="adjustment"><option value="add">Add points</option><option value="remove">Remove points</option><option value="reset">Reset to zero</option></select></label><label>Amount<input name="amount" type="number" min="1" max="1000000" step="1" value="1"></label><label>Audit reason<input name="reason" required minlength="3" maxlength="200" placeholder="Creator correction"></label><div class="button-row full-row"><button type="submit">Apply correction</button></div></form><form class="addon-settings-grid" data-viewer-undo-form><label>Correction audit ID<input name="auditId" required pattern="[a-f0-9]{32}" maxlength="32" autocomplete="off"></label><label>Undo reason<input name="reason" required minlength="3" maxlength="200" placeholder="Correction entered incorrectly"></label><label class="check full-row"><input name="approved" type="checkbox" required> Undo only if no newer point activity has changed this balance.</label><div class="button-row full-row"><button type="submit" class="ghost">Undo correction safely</button></div></form><p class="notice">Undo only works if points have not changed since.</p></div></details>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:privacy"><summary>4. Export or erase viewer data</summary><div class="addon-step-body"><form class="addon-settings-grid" data-viewer-export-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64" placeholder="alex"></label><div class="button-row full-row"><button type="submit" class="ghost">Prepare privacy export</button></div></form><form class="addon-settings-grid" data-viewer-delete-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64"></label><label class="check full-row"><input name="approved" type="checkbox" required> I understand this permanently erases the viewer record and its mutation history.</label><div class="button-row full-row"><button type="submit" class="danger">Delete viewer record</button></div></form></div></details>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:legacy-migration"><summary>5. Import preserved Viewer Progression state</summary><div class="addon-step-body"><p class="notice">Preview reads the preserved local data/state/viewer-progression.json file without changing it. Import keeps the higher point total when an ID already exists and records the file digest so the same snapshot cannot run twice.</p><div class="button-row"><button type="button" class="ghost" data-viewer-migration-preview>Preview legacy records</button><button type="button" data-viewer-migration-apply disabled>Import exact preview</button></div><pre class="diagnostic" data-viewer-migration-output>No legacy file has been previewed.</pre></div></details>
  </div></details>`;
}

// ---------- Points list: every viewer's name and total, with add / remove / set / delete, bulk points, and file import and export ----------
const pointsManager = { query: '', sort: 'points', page: 1, result: undefined, importRows: undefined, importName: '' };

function renderPointsManager() {
  return `<details class="form-section addon-step points-manager" data-disclosure-key="addon:thsv.viewer-foundation:points-list" open><summary><span><strong>Points list</strong><small>Everyone who has points. Find a name, then press Change to add, take away or set their points.</small></span></summary><div class="addon-step-body">
    <div class="points-toolbar"><label>Find a viewer<input type="search" data-points-search placeholder="Type a name" maxlength="80"></label><label>Show first<select data-points-sort><option value="points">Most points</option><option value="recent">Seen most recently</option><option value="name">Name A to Z</option></select></label><button type="button" class="ghost" data-points-refresh>Refresh</button></div>
    <p class="notice" data-points-status role="status">Loading the points list…</p>
    <div class="points-rows" data-points-rows></div>
    <div class="button-row points-pager"><button type="button" class="ghost compact" data-points-page="-1">Previous</button><span data-points-page-label></span><button type="button" class="ghost compact" data-points-page="1">Next</button></div>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:bulk"><summary>Give points to everyone</summary><div class="addon-step-body"><form class="addon-settings-grid" data-points-bulk-form><label>Points each<input name="amount" type="number" min="1" max="1000000" step="1" value="100" required></label><label>Who<select name="scope"><option value="recent">Everyone seen in the last 3 hours</option><option value="all">Everyone in the list</option></select></label><div class="button-row full-row"><button type="submit">Give points</button></div></form></div></details>
    <details class="addon-settings-section" data-disclosure-key="addon:thsv.viewer-foundation:files"><summary>Save or load a points file</summary><div class="addon-step-body">
      <p>Save the list as a file, or load points from StreamBridge, StreamElements, Streamlabs or a spreadsheet (a name column and a points column).</p>
      <div class="button-row"><button type="button" class="ghost" data-points-export="csv">Save as CSV</button><button type="button" class="ghost" data-points-export="json">Save as JSON</button></div>
      <form class="addon-settings-grid" data-points-import-form><label class="full-row">File to load<input name="file" type="file" accept=".csv,.json,.txt,text/csv,application/json" required></label><label>If a viewer already has points<select name="mode"><option value="higher">Keep the higher number</option><option value="add">Add the file's points to theirs</option><option value="replace">Use the file's number</option></select></label><div class="button-row full-row"><button type="submit" class="ghost">Check the file</button><button type="button" data-points-import-apply disabled>Load points</button><button type="button" class="ghost" data-points-import-undo>Undo last load</button></div></form>
      <p class="notice" data-points-import-status>Names that have not chatted yet wait in the list and get their points the first time they chat.</p>
    </div></details>
    <details class="addon-settings-section points-danger" data-disclosure-key="addon:thsv.viewer-foundation:delete-all"><summary>Delete everyone</summary><div class="addon-step-body">
      <p>Removes every viewer and their points from the list, including names waiting for their first chat. Viewers start again from 0 the next time they chat.</p>
      <div class="button-row" data-points-clear-start><button type="button" class="danger" data-points-clear data-feedback-skip>Delete all viewers</button></div>
      <div class="points-confirm" data-points-clear-confirm hidden><p><strong data-points-clear-question>Delete everyone?</strong> This cannot be undone here. A daily backup in Your data can bring it back.</p><div class="button-row"><button type="button" class="danger" data-points-clear-yes>Yes, delete everyone</button><button type="button" class="ghost" data-points-clear-no data-feedback-skip>Cancel</button></div></div>
    </div></details>
  </div></details>`;
}

function pointsStatus(message) { const node = document.querySelector('[data-points-status]'); if (node) node.textContent = message; }
function pointsWhen(value) {
  if (!value) return 'never';
  const minutes = Math.round((Date.now() - value) / 60_000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${String(minutes)} min ago` : minutes < 2_880 ? `${String(Math.round(minutes / 60))} h ago` : new Date(value).toLocaleDateString();
}
async function pointsAdmin(request) { return api('/wizard/api/viewer-foundation/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) }); }

async function loadPointsList() {
  try {
    if (!pointsManager.namesFilled) { pointsManager.namesFilled = true; await pointsAdmin({ operation: 'fill-names' }).catch(() => undefined); }
    const result = await pointsAdmin({ operation: 'list', query: pointsManager.query, sort: pointsManager.sort, page: pointsManager.page });
    pointsManager.result = result; pointsManager.page = result.page; renderPointsRows();
  } catch (error) { pointsStatus(error.message); }
}

function pointsPlatformLabel(platform) { return platform ? addOnOptionLabel(platform) : ''; }
function pointsViewerName(row) { return row.name || row.login || ''; }
function renderPointsRows() {
  const result = pointsManager.result; const host = document.querySelector('[data-points-rows]'); if (!host || !result) return;
  const currency = result.currencyName || 'Points';
  const rows = (result.rows || []).map((row) => {
    const name = pointsViewerName(row); const platform = pointsPlatformLabel(row.platform);
    const title = name ? safe(name) : `<span class="points-unknown">${platform ? `${safe(platform)} viewer` : 'Viewer'} (name shows after their next chat)</span>`;
    const label = name || `${platform || 'this'} viewer`;
    return `<div class="points-row" data-points-viewer="${safe(row.viewerId)}" data-points-name="${safe(label)}"><span class="points-name"><strong>${title}</strong><small>${platform ? `<span class="points-platform">${safe(platform)}</span> · ` : ''}seen ${safe(pointsWhen(row.lastSeenAt))}</small></span><span class="points-total"><strong>${safe(Number(row.points).toLocaleString())}</strong><small>${safe(currency)}</small></span><button type="button" class="ghost compact" data-points-open data-feedback-skip aria-expanded="false">Change</button>
      <div class="points-editor" data-points-editor hidden><label>Amount<input type="number" min="0" step="1" value="10" aria-label="Amount for ${safe(label)}" data-points-amount></label><button type="button" class="compact" data-points-change="add">Add</button><button type="button" class="ghost compact" data-points-change="remove">Take away</button><button type="button" class="ghost compact" data-points-change="set">Set to</button><button type="button" class="danger compact" data-points-delete>Delete viewer</button></div></div>`;
  }).join('');
  const waiting = (result.pending || []).map((row) => `<div class="points-row is-waiting" data-points-pending="${safe(row.key)}" data-points-name="${safe(row.name)}"><span class="points-name"><strong>${safe(row.name)}</strong><small>${row.platform ? `<span class="points-platform">${safe(pointsPlatformLabel(row.platform))}</span> · ` : ''}loaded from a file, waiting for their first chat</small></span><span class="points-total"><strong>${safe(Number(row.points).toLocaleString())}</strong><small>${safe(currency)}</small></span><button type="button" class="ghost compact" data-points-open data-feedback-skip aria-expanded="false">Change</button>
      <div class="points-editor" data-points-editor hidden><label>Points<input type="number" min="0" step="1" value="${safe(row.points)}" aria-label="Points for ${safe(row.name)}" data-points-amount></label><button type="button" class="compact" data-points-pending-set>Set to</button><button type="button" class="danger compact" data-points-pending-delete>Delete</button></div></div>`).join('');
  host.innerHTML = rows || waiting ? `${rows}${waiting ? `<h4 class="points-subhead">Waiting for their first chat (${safe(result.pendingTotal)})</h4>${waiting}` : ''}` : `<p class="notice">${pointsManager.query ? 'No one with that name.' : 'Nobody here yet. Viewers show up after they chat.'}</p>`;
  const open = pointsManager.openRow ? [...host.querySelectorAll('.points-row')].find((row) => (row.dataset.pointsViewer || `pending:${row.dataset.pointsPending || ''}`) === pointsManager.openRow) : undefined;
  if (open) { const editor = open.querySelector('[data-points-editor]'); if (editor) editor.hidden = false; open.querySelector('[data-points-open]')?.setAttribute('aria-expanded', 'true'); }
  const total = Number(result.total);
  pointsStatus(`${total.toLocaleString()} viewer${total === 1 ? '' : 's'}${pointsManager.query ? ` named “${pointsManager.query}”` : ''}. The list keeps up to ${Number(result.maximumViewers).toLocaleString()}.`);
  const label = document.querySelector('[data-points-page-label]'); if (label) label.textContent = `Page ${String(result.page)} of ${String(result.pages)}`;
  const pager = document.querySelector('.points-pager'); if (pager) pager.hidden = result.pages <= 1;
  document.querySelectorAll('[data-points-page]').forEach((button) => { const step = Number(button.dataset.pointsPage); button.disabled = step < 0 ? result.page <= 1 : result.page >= result.pages; });
}

function togglePointsEditor(button) {
  const row = button.closest('.points-row'); const editor = row?.querySelector('[data-points-editor]'); if (!editor) return;
  const opening = editor.hidden;
  document.querySelectorAll('[data-points-editor]').forEach((item) => { item.hidden = true; item.closest('.points-row')?.querySelector('[data-points-open]')?.setAttribute('aria-expanded', 'false'); });
  editor.hidden = !opening; button.setAttribute('aria-expanded', String(opening));
  pointsManager.openRow = opening ? (row.dataset.pointsViewer || `pending:${row.dataset.pointsPending || ''}`) : '';
  if (opening) editor.querySelector('[data-points-amount]')?.focus();
}

async function changePoints(button) {
  const row = button.closest('[data-points-viewer]'); const viewerId = row?.dataset.pointsViewer; if (!viewerId) return;
  const amount = Math.floor(Number(row.querySelector('[data-points-amount]')?.value));
  const adjustment = button.dataset.pointsChange;
  if (!Number.isSafeInteger(amount) || amount < 0 || (adjustment !== 'set' && amount < 1)) { pointsStatus('Type a whole number first.'); return; }
  button.disabled = true;
  try {
    const result = await pointsAdmin({ operation: 'correct', viewerId, adjustment, amount, reason: `Points list: ${adjustment} ${String(amount)}`, approvedByCreator: true });
    pointsStatus(`${row.dataset.pointsName || 'They'} now has ${Number(result.points).toLocaleString()} ${result.currencyName}.`);
    await loadPointsList();
  } catch (error) { pointsStatus(error.message); } finally { button.disabled = false; }
}

async function deletePointsViewer(button) {
  const row = button.closest('[data-points-viewer]'); const viewerId = row?.dataset.pointsViewer; if (!viewerId) return;
  const name = row.dataset.pointsName || 'this viewer';
  if (!await confirmDialog(`Delete ${name} from the points list? Their points are gone for good.`)) return;
  try { await pointsAdmin({ operation: 'delete', viewerId, approvedByCreator: true }); pointsStatus(`${name} was deleted.`); await loadPointsList(); } catch (error) { pointsStatus(error.message); }
}

async function changePendingPoints(button, remove) {
  const row = button.closest('[data-points-pending]'); const key = row?.dataset.pointsPending; if (!key) return;
  try {
    if (remove) { if (!await confirmDialog('Delete this imported name?')) return; await pointsAdmin({ operation: 'pending-delete', key, approvedByCreator: true }); }
    else await pointsAdmin({ operation: 'pending-set', key, amount: Math.max(0, Math.floor(Number(row.querySelector('[data-points-amount]')?.value) || 0)), approvedByCreator: true });
    await loadPointsList();
  } catch (error) { pointsStatus(error.message); }
}

async function bulkPoints(event) {
  event.preventDefault(); const form = event.currentTarget;
  const amount = Math.floor(Number(form.elements.amount.value)); const scope = form.elements.scope.value;
  if (!await confirmDialog(`Give ${String(amount)} points to ${scope === 'all' ? 'everyone in the list' : 'everyone seen in the last 3 hours'}?`)) return;
  try { const result = await pointsAdmin({ operation: 'bulk-add', amount, scope, sinceMinutes: 180, approvedByCreator: true }); pointsStatus(`Gave ${String(amount)} ${result.currencyName} to ${String(result.viewers)} viewer${result.viewers === 1 ? '' : 's'}.`); await loadPointsList(); }
  catch (error) { pointsStatus(error.message); }
}

function csvCell(value) { const text = String(value ?? ''); return /[",\n\r]/u.test(text) || /^[=+\-@]/u.test(text) ? `"${(/^[=+\-@]/u.test(text) ? `'${text}` : text).replace(/"/gu, '""')}"` : text; }
function saveFile(name, text, type) {
  const blob = new Blob([text], { type: `${type};charset=utf-8` }); const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
async function exportPoints(button) {
  const format = button.dataset.pointsExport; button.disabled = true;
  try {
    const rows = []; let page = 1; let pages = 1; let currency = 'Points';
    do { const result = await pointsAdmin({ operation: 'export-all', page }); rows.push(...result.rows); pages = result.pages; currency = result.currencyName; page += 1; } while (page <= pages && page <= 1_000);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') saveFile(`streambridge-points-${stamp}.json`, `${JSON.stringify({ format: 'thsv-streambridge-points', version: 1, exportedAt: new Date().toISOString(), currencyName: currency, viewers: rows }, null, 2)}\n`, 'application/json');
    else saveFile(`streambridge-points-${stamp}.csv`, `${['name', 'points', 'platform', 'level', 'lastSeen', 'viewerId'].join(',')}\r\n${rows.map((row) => [row.name || row.login, row.points, row.platform, row.level, row.lastSeenAt, row.viewerId].map(csvCell).join(',')).join('\r\n')}\r\n`, 'text/csv');
    pointsStatus(`Exported ${String(rows.length)} viewer${rows.length === 1 ? '' : 's'}.`);
  } catch (error) { pointsStatus(error.message); } finally { button.disabled = false; }
}

// Reads a CSV (any column order; name/username/user and points/balance/amount headers) or a JSON list.
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) { if (character === '"' && text[index + 1] === '"') { cell += '"'; index += 1; } else if (character === '"') quoted = false; else cell += character; continue; }
    if (character === '"') quoted = true; else if (character === ',' || character === ';' || character === '\t') { row.push(cell); cell = ''; }
    else if (character === '\n' || character === '\r') { if (character === '\r' && text[index + 1] === '\n') index += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += character;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((item) => item.some((value) => value.trim() !== ''));
}
function pointsNumber(value) { const number = Number(String(value ?? '').replace(/[\s,_]/gu, '')); return Number.isFinite(number) && number >= 0 ? Math.floor(number) : undefined; }
function importRowsFrom(text, fileName) {
  const trimmed = text.replace(/^﻿/u, '').trim();
  const pick = (item) => {
    if (!item || typeof item !== 'object') return undefined;
    const lower = Object.fromEntries(Object.entries(item).map(([key, value]) => [key.toLowerCase().replace(/[^a-z]/gu, ''), value]));
    const name = String(lower.name ?? lower.username ?? lower.displayname ?? lower.user ?? lower.login ?? lower.viewer ?? '').trim().replace(/^@/u, '');
    const points = pointsNumber(lower.points ?? lower.balance ?? lower.amount ?? lower.current ?? lower.total ?? lower.currency);
    const viewerId = String(lower.viewerid ?? '').trim(); const platform = String(lower.platform ?? lower.service ?? '').trim().toLowerCase();
    if (points === undefined || (!name && !viewerId)) return undefined;
    return { ...(name ? { name: name.slice(0, 80) } : {}), ...(lower.login ? { login: String(lower.login).slice(0, 80) } : {}), ...(viewerId ? { viewerId: viewerId.slice(0, 64) } : {}), ...(['twitch', 'youtube', 'kick', 'tiktok', 'facebook'].includes(platform) ? { platform } : {}), points };
  };
  if (/\.json$/iu.test(fileName) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : Array.isArray(data.viewers) ? data.viewers : Array.isArray(data.users) ? data.users : Array.isArray(data.points) ? data.points : Object.entries(data).map(([name, points]) => ({ name, points }));
    return list.map(pick).filter(Boolean);
  }
  const table = parseCsv(trimmed); if (!table.length) return [];
  const header = table[0].map((value) => value.toLowerCase().replace(/[^a-z]/gu, ''));
  const hasHeader = header.some((value) => ['name', 'username', 'user', 'displayname', 'login', 'viewer', 'points', 'balance', 'amount', 'current', 'total'].includes(value));
  if (!hasHeader) return table.map((cells) => pick({ name: cells[0], points: cells[1] })).filter(Boolean);
  return table.slice(1).map((cells) => pick(Object.fromEntries(header.map((key, index) => [key, cells[index]])))).filter(Boolean);
}
function importSummary(result) {
  const parts = [`${String(result.rows)} row${result.rows === 1 ? '' : 's'}`, `${String(result.updated)} viewer${result.updated === 1 ? '' : 's'} updated`, `${String(result.waiting)} new name${result.waiting === 1 ? '' : 's'} waiting for their first chat`];
  if (result.unchanged) parts.push(`${String(result.unchanged)} unchanged`);
  if (result.skipped) parts.push(`${String(result.skipped)} skipped${result.skippedExamples?.length ? ` (for example ${result.skippedExamples.slice(0, 3).map((item) => `${item.name || 'a row'}: ${item.reason}`).join('; ')})` : ''}`);
  return parts.join(' · ');
}
async function previewPointsImport(event) {
  event.preventDefault(); const form = event.currentTarget; const status = document.querySelector('[data-points-import-status]'); const apply = document.querySelector('[data-points-import-apply]');
  const file = form.elements.file.files?.[0]; if (!file) return;
  if (apply) apply.disabled = true; pointsManager.importRows = undefined;
  try {
    if (file.size > 2_000_000) throw new Error('That file is too big. Split it into smaller files.');
    const rows = importRowsFrom(await file.text(), file.name);
    if (!rows.length) throw new Error('No rows with a name and a points number were found in that file.');
    if (rows.length > 3_000) throw new Error(`That file has ${String(rows.length)} rows. Import up to 3,000 at a time.`);
    const result = await pointsAdmin({ operation: 'import', mode: form.elements.mode.value, dryRun: true, rows });
    pointsManager.importRows = rows; pointsManager.importName = file.name;
    if (status) status.textContent = `Preview: ${importSummary(result)}. Press Import to apply it.`;
    if (apply) apply.disabled = result.updated + result.waiting === 0;
  } catch (error) { if (status) status.textContent = error.message; }
}
async function applyPointsImport(button) {
  const form = document.querySelector('[data-points-import-form]'); const status = document.querySelector('[data-points-import-status]');
  if (!form || !pointsManager.importRows) return;
  if (!await confirmDialog('Import these points now? You can undo the last import afterwards.')) return;
  button.disabled = true;
  try {
    const result = await pointsAdmin({ operation: 'import', mode: form.elements.mode.value, dryRun: false, approvedByCreator: true, rows: pointsManager.importRows, reason: `Imported ${pointsManager.importName}`.slice(0, 200) });
    if (status) status.textContent = `Imported: ${importSummary(result)}.`; pointsManager.importRows = undefined; await loadPointsList();
  } catch (error) { if (status) status.textContent = error.message; button.disabled = false; }
}
async function undoPointsImport() {
  const status = document.querySelector('[data-points-import-status]');
  if (!await confirmDialog('Undo the last import and put everyone back the way they were?')) return;
  try { const result = await pointsAdmin({ operation: 'undo-import', approvedByCreator: true }); if (status) status.textContent = `Undone. ${String(result.restored)} record${result.restored === 1 ? '' : 's'} put back.`; await loadPointsList(); }
  catch (error) { if (status) status.textContent = error.message; }
}

function bindPointsManager() {
  const root = document.querySelector('.points-manager'); if (!root || root.dataset.bound === 'true') return; root.dataset.bound = 'true';
  let searchTimer;
  root.querySelector('[data-points-search]')?.addEventListener('input', (event) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { pointsManager.query = event.target.value.trim(); pointsManager.page = 1; void loadPointsList(); }, 250); });
  root.querySelector('[data-points-sort]')?.addEventListener('change', (event) => { pointsManager.sort = event.target.value; pointsManager.page = 1; void loadPointsList(); });
  root.querySelector('[data-points-refresh]')?.addEventListener('click', () => void loadPointsList());
  root.querySelectorAll('[data-points-page]').forEach((button) => button.addEventListener('click', () => { pointsManager.page = Math.max(1, pointsManager.page + Number(button.dataset.pointsPage)); void loadPointsList(); }));
  const clearStart = root.querySelector('[data-points-clear-start]'); const clearConfirm = root.querySelector('[data-points-clear-confirm]');
  const closeClear = () => { if (clearConfirm) clearConfirm.hidden = true; if (clearStart) clearStart.hidden = false; };
  root.querySelector('[data-points-clear]')?.addEventListener('click', () => {
    const total = Number(pointsManager.result?.totalViewers ?? pointsManager.result?.total ?? 0) + Number(pointsManager.result?.pendingTotal ?? 0);
    const question = root.querySelector('[data-points-clear-question]'); if (question) question.textContent = `Delete all ${total.toLocaleString()} viewer${total === 1 ? '' : 's'} and their points?`;
    if (clearStart) clearStart.hidden = true; if (clearConfirm) clearConfirm.hidden = false; root.querySelector('[data-points-clear-no]')?.focus();
  });
  root.querySelector('[data-points-clear-no]')?.addEventListener('click', closeClear);
  root.querySelector('[data-points-clear-yes]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget; button.disabled = true;
    try { const result = await pointsAdmin({ operation: 'delete-all', approvedByCreator: true }); const gone = Number(result.removed) + Number(result.removedWaiting || 0); closeClear(); pointsManager.page = 1; await loadPointsList(); pointsStatus(`Deleted ${gone.toLocaleString()} viewer${gone === 1 ? '' : 's'}. The list is empty.`); }
    catch (error) { pointsStatus(error.message); } finally { button.disabled = false; }
  });
  root.querySelector('[data-points-rows]')?.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null; if (!target) return;
    const open = target.closest('[data-points-open]'); if (open) { togglePointsEditor(open); return; }
    const change = target.closest('[data-points-change]'); if (change) { void changePoints(change); return; }
    const remove = target.closest('[data-points-delete]'); if (remove) { void deletePointsViewer(remove); return; }
    const pendingSet = target.closest('[data-points-pending-set]'); if (pendingSet) { void changePendingPoints(pendingSet, false); return; }
    const pendingDelete = target.closest('[data-points-pending-delete]'); if (pendingDelete) void changePendingPoints(pendingDelete, true);
  });
  root.querySelector('[data-points-bulk-form]')?.addEventListener('submit', bulkPoints);
  root.querySelectorAll('[data-points-export]').forEach((button) => button.addEventListener('click', () => void exportPoints(button)));
  root.querySelector('[data-points-import-form]')?.addEventListener('submit', previewPointsImport);
  root.querySelector('[data-points-import-apply]')?.addEventListener('click', (event) => void applyPointsImport(event.currentTarget));
  root.querySelector('[data-points-import-undo]')?.addEventListener('click', () => void undoPointsImport());
  if (pointsManager.result) renderPointsRows();
  void loadPointsList();
}

function renderCommunityAnalyticsAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.community-analytics' || !addOn.enabled) return '';
  return `<details class="form-section addon-step analytics-admin" data-disclosure-key="addon:thsv.community-analytics:administration" open><summary><span><strong>Community snapshot</strong><small>See what is happening now and review recent streams in one place.</small></span></summary><div class="addon-step-body"><div class="analytics-toolbar"><p><strong>Private local counts.</strong> No names, chat text, account IDs, financial amounts, or raw events are shown.</p><button type="button" class="ghost" data-analytics-admin-status>Refresh snapshot</button></div><div class="analytics-dashboard" data-analytics-admin-output aria-live="polite"><p class="notice">Loading your community snapshot…</p></div><details class="addon-settings-section analytics-secondary" data-disclosure-key="addon:thsv.community-analytics:downloads"><summary><span><strong>Download detailed reports</strong><small>Export aggregate stream summaries or pseudonymous viewer counters.</small></span></summary><div class="addon-settings-section-body"><div class="button-row analytics-downloads"><button type="button" class="ghost" data-analytics-report="session-json">Download stream summaries</button><button type="button" class="ghost" data-analytics-report="viewers-csv">Download viewer counters</button></div><p class="addon-settings-notice">Not official platform or money reports.</p></div></details><details class="addon-settings-section analytics-secondary" data-disclosure-key="addon:thsv.community-analytics:privacy-tools"><summary><span><strong>Privacy tools</strong><small>Preview or permanently erase one pseudonymous viewer record.</small></span></summary><div class="addon-settings-section-body"><form class="addon-settings-grid" data-analytics-export-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64" placeholder="twitch-…"></label><div class="button-row full-row"><button type="submit" class="ghost">Preview viewer record</button></div></form><form class="addon-settings-grid" data-analytics-delete-form><label>Viewer Foundation ID<input name="viewerId" required pattern="[a-z][a-z0-9-]{0,63}" maxlength="64"></label><label class="check full-row"><input name="approved" type="checkbox" required> Permanently erase this viewer's analytics record and active-session attendance.</label><div class="button-row full-row"><button type="submit" class="danger">Erase viewer record</button></div></form></div></details></div></details>`;
}

function renderQuoteVaultAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.quote-vault' || !addOn.enabled) return '';
  return `<details class="form-section addon-step quote-vault-admin" data-disclosure-key="addon:thsv.quote-vault:library" open><summary><span><strong>Quote library</strong><small>Add, review, edit, delete, restore, and synchronize quotes without chat commands.</small></span></summary><div class="addon-step-body"><p class="notice"><strong>One cross-platform library:</strong> viewer submissions wait here for review, while broadcaster and moderator submissions are accepted automatically. Changes are saved locally as soon as they succeed.</p><form class="addon-settings-grid quote-vault-add" data-quote-vault-add-form><label>Quoted person<input name="quotedName" required maxlength="100" autocomplete="off" placeholder="Display name"></label><label>Source platform<select name="sourcePlatform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok</option><option value="facebook">Facebook</option></select></label><label class="full-row">Quote text<textarea name="text" required maxlength="400" rows="3" placeholder="What was said?"></textarea></label><div class="button-row full-row"><button type="submit">Add Quote</button><button type="button" class="ghost" data-quote-vault-refresh>Refresh Library</button></div></form><div data-quote-vault-output aria-live="polite"><p class="notice">Loading the local quote library...</p></div><details class="addon-settings-section" data-disclosure-key="addon:thsv.quote-vault:files"><summary><span><strong>Export or import quotes</strong><small>Save your quotes as a file, or add quotes from a file.</small></span></summary><div class="addon-settings-section-body"><p>Export saves every approved quote as CSV (opens in Excel or Google Sheets) or JSON. Import reads a CSV or JSON file with a quote column and a name column, adds the quotes as approved, and skips any you already have.</p><div class="button-row"><button type="button" class="ghost" data-quote-vault-export="csv">Export CSV</button><button type="button" class="ghost" data-quote-vault-export="json">Export JSON</button></div><form class="addon-settings-grid" data-quote-vault-import-form><label class="full-row">File<input name="file" type="file" accept=".csv,.json,.txt,text/csv,application/json" required></label><div class="button-row full-row"><button type="submit">Import Quotes</button></div></form><p class="notice" data-quote-vault-file-status role="status">Up to 300 quotes per file.</p></div></details><details class="addon-settings-section" data-disclosure-key="addon:thsv.quote-vault:streamerbot-sync"><summary><span><strong>Streamer.bot quote synchronization</strong><small>Import existing native quotes or mirror compatible approved records.</small></span></summary><div class="addon-settings-section-body"><p>Quote Vault remains authoritative. Import reads native Streamer.bot quotes without deleting them. Mirroring supports Twitch, YouTube, and Kick; TikTok and pending submissions remain Quote Vault-only.</p><div class="button-row"><button type="button" class="ghost" data-quote-vault-sync-import>Import Existing</button></div><p class="notice" data-quote-vault-sync-status>Enable sync in settings, import the current Quote Vault Streamer.bot package, approve <strong>Native Quote Sync</strong>, and restart StreamBridge.</p></div></details></div></details>`;
}

function renderViewerSpotlightAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.viewer-spotlight' || !addOn.enabled) return '';
  return `<details class="form-section" data-disclosure-key="addon:thsv.viewer-spotlight:manual-display"><summary>Manual cards and Stream Score</summary><p class="notice">These creator-only tools use bounded Viewer Foundation and Community Analytics projections. Display names and optional HTTPS avatars exist only in the in-memory request and overlay message.</p><div class="button-row"><button type="button" class="ghost" data-spotlight-admin-status>Refresh Queue</button><button type="button" class="ghost" data-spotlight-stream-score>Show Score</button></div><pre class="diagnostic" data-spotlight-admin-output>Enter the stable platform account ID, not the display name or channel URL.</pre><form class="addon-settings-grid" data-spotlight-display-form><label>Platform<select name="platform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok / TikFinity</option><option value="facebook">Facebook</option></select></label><label>Stable platform user ID<input name="userId" required maxlength="256" autocomplete="off" placeholder="Provider account ID"></label><label>Display name<input name="displayName" required maxlength="80" autocomplete="off" placeholder="Name shown on the card"></label><label>Profile picture URL (optional)<input name="avatarUrl" type="url" maxlength="2048" pattern="https://.*" placeholder="https://..."></label><label class="check full-row"><input name="sendDiscord" type="checkbox"> Also send this card as a Discord snapshot (uses the webhook chosen in the settings above).</label><label class="check full-row"><input name="approved" type="checkbox" required> Display this viewer's selected public fields on the live Viewer Spotlight overlay.</label><div class="button-row full-row"><button type="submit">Queue Card</button></div></form></details>`;
}

function renderFollowerPulseAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.follower-pulse' || !addOn.enabled) return '';
  return `<details class="form-section addon-step" data-disclosure-key="addon:thsv.follower-pulse:private-history" open><summary><span><strong>Private follower history</strong><small>Review baseline health and confirmed Twitch follower changes locally.</small></span></summary><div class="addon-step-body"><p class="notice"><strong>Private by design:</strong> names shown here are available only through this authenticated local wizard. They are never sent to chat, Discord, overlays, or ordinary logs. Twitch has no immediate unfollow event, so removals require complete comparison scans.</p><div class="button-row"><button type="button" class="ghost" data-follower-pulse-status>Refresh History</button><button type="button" data-follower-pulse-reconcile>Check Twitch</button></div><div data-follower-pulse-output aria-live="polite"><p class="notice">Loading the private follower snapshot status…</p></div></div></details>`;
}

function renderChatGuardAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.chat-guard' || !addOn.enabled) return '';
  return [
    '<details class="form-section addon-step" data-disclosure-key="addon:thsv.chat-guard:trusted-viewers"><summary><span><span class="step-number">5</span><strong>Optional: trust a specific viewer</strong><small>Use a reply command so you never need to find their account ID.</small></span></summary><div class="addon-step-body">',
    '<ol><li>In Streamer.bot, review and enable the imported <code>!guardtrust</code> command.</li><li>Reply to the viewer\'s message with <code>!guardtrust</code> as the broadcaster or a moderator.</li><li>Return here and press <strong>Refresh Viewers</strong>.</li></ol>',
    '<p class="notice">This step is optional. Twitch, YouTube, and Kick can read the replied-to viewer\'s stable account ID automatically. TikTok currently uses the manual fallback below. Chat Guard displays only a friendly label and the final six ID characters.</p>',
    '<div class="button-row"><button type="button" class="ghost" data-chat-guard-status>Refresh Viewers</button></div>',
    '<div class="item-list" data-chat-guard-trusted-list><p class="notice">Refresh to view trusted accounts.</p></div>',
    '<details data-disclosure-key="addon:thsv.chat-guard:manual-trust"><summary>Manual stable-ID fallback</summary><p class="notice">Use this only when a provider cannot supply reply identity. Display names alone are not accepted.</p><form class="addon-settings-grid" data-chat-guard-trust-form><label>Platform<select name="platform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok / TikFinity</option><option value="facebook">Facebook</option></select></label><label>Stable platform user ID<input name="userId" required maxlength="256" autocomplete="off" placeholder="Provider account ID"></label><label>Friendly label<input name="label" required maxlength="80" autocomplete="off" placeholder="Name used only in this manager"></label><label class="check full-row"><input name="approved" type="checkbox" required> Save this stable ID as a trusted Chat Guard exception.</label><div class="button-row full-row"><button type="submit">Add Viewer</button></div></form></details>',
    '</div></details>',
    '<details class="form-section addon-step" data-disclosure-key="addon:thsv.chat-guard:observations"><summary><span><span class="step-number">6</span><strong>Moderation dashboard</strong><small>Review privacy-safe incidents, outcomes, and false positives without retaining chat text.</small></span></summary><div class="addon-step-body">',
    '<p class="notice"><strong>Privacy boundary:</strong> incident rows contain time, platform, matched rules, review state, enforcement outcome, and a short installation-local viewer fingerprint. Chat text, names, and raw account IDs are never retained.</p>',
    '<div class="grid" data-chat-guard-dashboard-summary><article class="stat"><span>Mode</span><strong>Not loaded</strong></article><article class="stat"><span>Incidents</span><strong>0</strong></article><article class="stat"><span>Needs review</span><strong>0</strong></article><article class="stat"><span>Failed actions</span><strong>0</strong></article></div>',
    '<form class="addon-settings-grid" data-chat-guard-incident-filters><label>Platform<select name="platform"><option value="">All platforms</option><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok</option><option value="facebook">Facebook</option></select></label><label>Matched rule<select name="rule"><option value="">All rules</option><option value="ban-term">Spam-bot ban phrase</option><option value="blocked-term">Blocked term</option><option value="blocked-domain">Blocked domain</option><option value="unapproved-domain">Unapproved domain</option><option value="excessive-links">Too many links</option><option value="excessive-caps">Excessive capitals</option><option value="repeated-characters">Repeated characters</option><option value="long-message">Long message</option><option value="repeated-message">Repeated message</option></select></label><label>Review<select name="review"><option value="">All reviews</option><option value="unreviewed">Needs review</option><option value="confirmed">Confirmed match</option><option value="false-positive">False positive</option></select></label><label>Action outcome<select name="enforcementStatus"><option value="">All outcomes</option><option value="none">Observed only</option><option value="dispatched">Awaiting provider result</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option><option value="unsupported">Skipped by safety gate</option></select></label><div class="button-row full-row"><button type="submit">Load Incidents</button><button type="button" class="ghost" data-chat-guard-report>Download Report</button><button type="button" class="danger" data-chat-guard-clear>Clear History</button></div></form>',
    '<div class="item-list" data-chat-guard-incident-list><p class="notice">Choose Load Incidents to open the private local dashboard.</p></div><div class="button-row"><button type="button" class="ghost" data-chat-guard-incidents-prev disabled>Previous</button><span data-chat-guard-page-state>Page not loaded</span><button type="button" class="ghost" data-chat-guard-incidents-next disabled>Next</button></div>',
    '<details data-disclosure-key="addon:thsv.chat-guard:rule-test"><summary>Test current rules safely</summary><p class="notice"><strong>No moderation happens during this test.</strong> The sample is not saved. Results contain only matching rule names and character count.</p><pre class="diagnostic" data-chat-guard-output>Paste a harmless sample to check the current rule settings.</pre><form class="addon-settings-grid" data-chat-guard-test-form><label class="full-row">Sample public-chat message<textarea name="message" required minlength="1" maxlength="2000" rows="4" placeholder="Paste a safe test sample. It will not be saved."></textarea></label><label>Prior matching messages<input name="priorMatchingMessages" type="number" min="0" max="9" step="1" value="0"></label><div class="button-row full-row"><button type="submit" class="ghost">Test Rules</button></div><small class="full-row">Only the character count and matched rule IDs are returned. The sample is not persisted or echoed back.</small></form></details>',
    '<details data-disclosure-key="addon:thsv.chat-guard:temporary-permit"><summary>Temporary link permit</summary><p class="notice">A permit bypasses blocked/unapproved-domain signals only. Other spam rules continue to observe the message.</p><form class="addon-settings-grid" data-chat-guard-permit-form><label>Platform<select name="platform"><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option><option value="tiktok">TikTok / TikFinity</option><option value="facebook">Facebook</option></select></label><label>Stable platform user ID<input name="userId" required maxlength="256" autocomplete="off" placeholder="Provider account ID"></label><label>Expires after (minutes)<input name="durationMinutes" type="number" min="1" max="1440" step="1" value="15"></label><label>Maximum uses<input name="maximumUses" type="number" min="1" max="20" step="1" value="1"></label><label class="check full-row"><input name="approved" type="checkbox" required> I approve this time- and use-bounded domain exception.</label><div class="button-row full-row"><button type="submit">Create Permit</button><button type="button" class="danger" data-chat-guard-clear-permits>Clear Permits</button></div></form></details>',
    '<details data-disclosure-key="addon:thsv.chat-guard:incident-review"><summary>Review by incident ID</summary><p class="notice">Usually, use the inline buttons in the dashboard. This fallback accepts an incident ID copied from a report.</p><form class="addon-settings-grid" data-chat-guard-review-form><label class="full-row">Incident ID<input name="incidentId" required pattern="[a-f0-9]{64}" maxlength="64" autocomplete="off"></label><label>Decision<select name="decision"><option value="confirmed">Confirmed match</option><option value="false-positive">False positive</option></select></label><label class="check full-row"><input name="approved" type="checkbox" required> Save this review label to the private incident record.</label><div class="button-row full-row"><button type="submit">Save Review</button></div></form></details>',
    '</div></details>',
  ].join('');
}

function renderVillageJukeboxAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.village-jukebox' || !addOn.enabled) return '';
  return [
    '<details class="form-section addon-step jukebox-panel" data-disclosure-key="addon:thsv.village-jukebox:controls" data-jukebox-panel open><summary><span><strong>Jukebox controls</strong><small>What is playing, the queue, blocked videos and every requested link. Changes apply straight away; no restart.</small></span></summary><div class="addon-step-body">',
    '<div class="jukebox-now" data-jukebox-now><p class="notice">Loading the jukebox…</p></div>',
    '<p class="notice"><strong>Run it from its own window:</strong> the Jukebox remote opens on its own (you can also add it to OBS as a custom browser dock) and controls everything below. <button type="button" class="compact" data-open-jukebox-remote>Jukebox Remote</button></p>',
    '<div class="button-row"><button type="button" data-jukebox-op="pause" data-jukebox-toggle>Pause</button><button type="button" class="ghost" data-jukebox-op="stop">Stop</button><button type="button" data-jukebox-op="skip">Skip</button><button type="button" class="ghost" data-jukebox-op="clear">Clear Queue</button><button type="button" class="ghost" data-jukebox-op="status">Refresh</button></div>',
    '<label class="jukebox-volume">Volume <input type="range" min="0" max="100" step="5" data-jukebox-volume aria-label="Jukebox volume"><output data-jukebox-volume-value></output></label>',
    '<div class="jukebox-history-head"><h5>Up next</h5><button type="button" class="compact" data-jukebox-op="approve-all" data-jukebox-approve-all hidden>Approve all</button></div><p class="hint" data-jukebox-review-hint hidden>New requests wait here until you approve them, so you can check the title before anything plays on stream.</p><div class="jukebox-list" data-jukebox-queue></div>',
    '<h5>Block a video</h5><form class="jukebox-block-form" data-jukebox-block-form><label>YouTube link or video ID<input name="video" maxlength="300" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off"></label><button type="submit">Block</button></form>',
    '<p class="hint">Blocked videos can never be requested again. If one is queued or playing, it is removed or skipped and the viewer gets their points back. Moderators can also type <code>!blocksong</code> while it plays.</p>',
    '<div class="jukebox-list" data-jukebox-blocked></div>',
    '<div class="jukebox-history-head"><h5>Requested songs</h5><button type="button" class="ghost compact" data-jukebox-copy-links>Copy Links</button></div><div class="jukebox-list jukebox-history" data-jukebox-history></div>',
    '<p class="jukebox-state" data-jukebox-state role="status" aria-live="polite"></p>',
    '</div></details>',
  ].join('');
}
const JUKEBOX_STATUS_LABELS = { queued: 'Queued', playing: 'Playing', played: 'Played', skipped: 'Skipped', stopped: 'Stopped', removed: 'Removed', blocked: 'Blocked', failed: 'Could not play' };
let jukeboxStatus = null;
function jukeboxDuration(seconds) { const value = Math.max(0, Number(seconds) || 0); return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`; }
function jukeboxSongLink(item) { return `<a href="${safe(item.link)}" target="_blank" rel="noopener noreferrer">${safe(item.title)}</a>`; }
function renderJukeboxStatus(status) {
  const panel = document.querySelector('[data-jukebox-panel]'); if (!panel || !status) return;
  jukeboxStatus = status;
  const now = panel.querySelector('[data-jukebox-now]');
  now.innerHTML = status.current
    ? `<p><strong>${status.paused ? 'Paused' : 'Now playing'}:</strong> ${jukeboxSongLink(status.current)} <small>by ${safe(status.current.channel)} · requested by ${safe(status.current.requesterName)} on ${safe(addOnOptionLabel(status.current.platform))} · ${jukeboxDuration(status.current.elapsedSeconds)} / ${jukeboxDuration(status.current.durationSeconds)}</small></p>`
    : `<p class="notice">${status.paused ? 'Paused. Resume to start the next song.' : status.ready ? 'Nothing playing. The next request starts by itself.' : 'Turn on Jukebox and tick the music-rights box in its settings to start playing.'}</p>`;
  const toggle = panel.querySelector('[data-jukebox-toggle]');
  toggle.dataset.jukeboxOp = status.paused ? 'resume' : 'pause'; toggle.textContent = status.paused ? 'Resume' : 'Pause';
  const volume = panel.querySelector('[data-jukebox-volume]');
  if (document.activeElement !== volume) volume.value = String(Math.round(status.volume * 100));
  panel.querySelector('[data-jukebox-volume-value]').textContent = `${volume.value}%`;
  const waiting = status.queue.filter((item) => !item.approved).length;
  panel.querySelector('[data-jukebox-approve-all]').hidden = waiting < 2; panel.querySelector('[data-jukebox-review-hint]').hidden = !status.approveRequests;
  panel.querySelector('[data-jukebox-queue]').innerHTML = status.queue.length
    ? status.queue.map((item, index) => `<div class="jukebox-row${item.approved ? '' : ' jukebox-waiting'}"><span class="jukebox-position">${index + 1}</span><span class="jukebox-song">${item.approved ? '' : '<span class="status-chip status-warning">Waiting for approval</span> '}${jukeboxSongLink(item)}<small>${safe(item.channel)} · ${safe(item.requesterName)} · ${safe(addOnOptionLabel(item.platform))} · ${jukeboxDuration(item.durationSeconds)}</small></span><span class="jukebox-actions">${item.approved ? '' : `<button type="button" class="compact" data-jukebox-op="approve" data-jukebox-request="${safe(item.requestId)}">Approve</button>`}<button type="button" class="compact" data-jukebox-op="play-now" data-jukebox-request="${safe(item.requestId)}">Play now</button>${index > 0 ? `<button type="button" class="ghost compact" data-jukebox-op="play-next" data-jukebox-request="${safe(item.requestId)}">Play next</button>` : ''}<button type="button" class="ghost compact" data-jukebox-op="remove" data-jukebox-request="${safe(item.requestId)}">Remove</button><button type="button" class="ghost compact" data-jukebox-op="block" data-jukebox-video="${safe(item.videoId)}" data-jukebox-title="${safe(item.title)}">Block</button></span></div>`).join('')
    : '<p class="notice">The queue is empty.</p>';
  panel.querySelector('[data-jukebox-blocked]').innerHTML = status.blocked.length
    ? `<details><summary>${status.blocked.length} blocked video${status.blocked.length === 1 ? '' : 's'}</summary>${status.blocked.map((item) => `<div class="jukebox-row"><span class="jukebox-song">${jukeboxSongLink({ ...item, title: item.title || item.videoId })}</span><span class="jukebox-actions"><button type="button" class="ghost compact" data-jukebox-op="unblock" data-jukebox-video="${safe(item.videoId)}">Unblock</button></span></div>`).join('')}</details>`
    : '';
  panel.querySelector('[data-jukebox-history]').innerHTML = status.history.length
    ? status.history.map((item) => `<div class="jukebox-row"><span class="jukebox-song">${jukeboxSongLink(item)}<small>${safe(item.requesterName)} · ${safe(addOnOptionLabel(item.platform))} · ${new Date(item.at).toLocaleString()}</small></span><span class="jukebox-actions">${item.durationSeconds > 0 && !['queued', 'playing'].includes(item.status) && !status.blocked.some((blocked) => blocked.videoId === item.videoId) ? `<button type="button" class="ghost compact" data-jukebox-op="replay" data-jukebox-request="${safe(item.requestId)}">Play again</button>` : ''}<span class="status-chip status-neutral">${safe(JUKEBOX_STATUS_LABELS[item.status] || item.status)}</span></span></div>`).join('')
    : '<p class="notice">No songs requested yet. Every request appears here with its YouTube link.</p>';
}
async function runJukeboxOperation(request, button) {
  const panel = document.querySelector('[data-jukebox-panel]'); const note = panel?.querySelector('[data-jukebox-state]');
  if (button) button.disabled = true;
  try {
    const result = await api('/wizard/api/village-jukebox/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
    renderJukeboxStatus(result.status);
    const messages = { stop: 'Stopped. Press Resume to carry on with the queue.', 'play-now': `Playing ${result.playing}.`, replay: `${result.queued} is up next.`, skip: result.skipped ? 'Skipped. The next song starts in a moment.' : 'Nothing was playing.', pause: 'Paused.', resume: result.reason === 'media-busy' ? 'Other media is playing right now. Try again in a moment.' : 'Resumed.', clear: `Cleared ${result.cleared} request(s); points were refunded.`, remove: `Removed ${result.removed}; points were refunded.`, 'play-next': `${result.moved} plays next.`, block: 'Blocked. It can no longer be requested.', unblock: result.unblocked ? 'Unblocked.' : 'That video was not blocked.', approve: `Approved ${result.approved}.`, 'approve-all': `Approved ${result.approved} video(s).` };
    if (note && messages[request.operation]) note.textContent = messages[request.operation];
  } catch (error) { if (note) note.textContent = error.message; }
  finally { if (button) button.disabled = false; }
}
async function openJukeboxRemote(button) {
  button.disabled = true;
  try {
    const { ticket } = await api('/wizard/api/unlock-tickets', { method: 'POST' });
    if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(ticket)) throw new Error('The Bridge returned an invalid unlock link.');
    window.open(`/wizard/jukebox#unlock=${ticket}`, 'thsv-jukebox-remote', 'popup,width=520,height=900,noopener');
  } catch (error) { const note = document.querySelector('[data-jukebox-state]'); if (note) note.textContent = error.message; }
  finally { button.disabled = false; }
}
// Runs the resolver once with a known public video and waits for its answer, so a wrong or missing key shows up before a viewer finds it.
async function runJukeboxKeyTest(button) {
  const note = button.parentElement?.querySelector('[data-jukebox-key-test-state]');
  const say = (text) => { if (note) note.textContent = text; };
  button.disabled = true; say('Asking Streamer.bot to look up a test video…');
  try {
    const started = await api('/wizard/api/village-jukebox/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'test-key' }) });
    const requestId = started.keyTest?.requestId;
    let test = started.keyTest;
    for (let attempt = 0; test?.status === 'waiting' && attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const result = await api('/wizard/api/village-jukebox/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'status' }) });
      if (result.status?.keyTest?.requestId === requestId) test = result.status.keyTest;
    }
    if (test?.status === 'passed') say(`Working. YouTube found "${test.title || 'the test video'}".`);
    else if (test?.status === 'failed') say(`${test.error}${/lookup failed/i.test(test.error || '') ? ' This usually means the key is wrong or YouTube Data API v3 is not enabled for it.' : ''}`);
    else say('No answer yet. Check that Streamer.bot is running, then try again.');
  } catch (error) { say(error.message); }
  finally { button.disabled = false; }
}
document.addEventListener('click', async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const remote = target?.closest('[data-open-jukebox-remote]'); if (remote) { void openJukeboxRemote(remote); return; }
  const copy = target?.closest('[data-jukebox-copy-links]');
  if (copy) {
    const links = [...new Set((jukeboxStatus?.history || []).map((item) => item.link))];
    const note = document.querySelector('[data-jukebox-state]');
    navigator.clipboard?.writeText(links.join('\n')).then(() => { if (note) note.textContent = `Copied ${links.length} link(s).`; }, () => { if (note) note.textContent = 'Copying is blocked in this browser.'; });
    return;
  }
  const keyTest = target?.closest('[data-jukebox-key-test]'); if (keyTest) { void runJukeboxKeyTest(keyTest); return; }
  const button = target?.closest('[data-jukebox-op]'); if (!button) return;
  const operation = button.dataset.jukeboxOp;
  if (operation === 'clear' && !await confirmDialog('Clear the whole queue? Everyone in it gets their points back.')) return;
  const request = { operation };
  if (button.dataset.jukeboxRequest) request.requestId = button.dataset.jukeboxRequest;
  if (button.dataset.jukeboxVideo) { request.video = button.dataset.jukeboxVideo; if (button.dataset.jukeboxTitle) request.title = button.dataset.jukeboxTitle; }
  if (operation === 'block' && !await confirmDialog(`Block "${button.dataset.jukeboxTitle || request.video}"? It will be removed and can never be requested again.`)) return;
  void runJukeboxOperation(request, button);
});
document.addEventListener('submit', (event) => {
  const form = event.target instanceof Element ? event.target.closest('[data-jukebox-block-form]') : null; if (!form) return;
  event.preventDefault();
  const video = form.elements.video.value.trim(); if (!video) return;
  void runJukeboxOperation({ operation: 'block', video }, form.querySelector('button')).then(() => { form.reset(); });
});
document.addEventListener('change', (event) => {
  const slider = event.target instanceof Element ? event.target.closest('[data-jukebox-volume]') : null; if (!slider) return;
  void runJukeboxOperation({ operation: 'volume', volume: Number(slider.value) / 100 });
});
document.addEventListener('input', (event) => {
  const slider = event.target instanceof Element ? event.target.closest('[data-jukebox-volume]') : null; if (!slider) return;
  const label = document.querySelector('[data-jukebox-volume-value]'); if (label) label.textContent = `${slider.value}%`;
});
// Keep the panel current while it is on screen: load it when it appears, then refresh every five seconds.
new MutationObserver(() => {
  const panel = document.querySelector('[data-jukebox-panel]:not([data-jukebox-loaded])'); if (!panel) return;
  panel.dataset.jukeboxLoaded = 'true'; void runJukeboxOperation({ operation: 'status' });
}).observe(document.body, { childList: true, subtree: true });
setInterval(() => {
  const panel = document.querySelector('[data-jukebox-panel]');
  if (panel && panel.offsetParent !== null && panel.open && state.token && document.visibilityState === 'visible') void runJukeboxOperation({ operation: 'status' });
}, 5_000);

function renderVillageDrawAdmin(addOn) {
  if (addOn.moduleId !== 'thsv.village-draw' || !addOn.enabled) return '';
  return [
    '<details class="form-section addon-step" data-disclosure-key="addon:thsv.village-draw:live-controls" open><summary><span><span class="step-number">5</span><strong>Run the giveaway</strong><small>Start it, see who joined, draw, and end it.</small></span></summary><div class="addon-step-body">',
    '<p class="notice"><strong>Easiest: the Control Panel.</strong> Its Giveaway Draw tab shows everyone who joined, the winner and their claim timer, and the right buttons for each step.</p>',
    '<div class="button-row"><button type="button" data-village-draw-open-panel>Open Panel</button><button type="button" class="ghost" data-village-draw-operation="status">Refresh</button></div>',
    '<div class="button-row"><button type="button" data-village-draw-operation="open">Start Giveaway</button><button type="button" class="ghost" data-village-draw-operation="close">Close Entries</button><button type="button" data-village-draw-operation="draw">Draw Winner</button><button type="button" class="ghost" data-village-draw-operation="redraw">Redraw</button><button type="button" class="ghost" data-village-draw-operation="end">End Giveaway</button><button type="button" class="danger" data-village-draw-operation="cancel">Refund</button></div>',
    '<p class="notice" data-village-draw-output>Press Refresh to see the giveaway.</p>',
    '<details data-disclosure-key="addon:thsv.village-draw:control-help"><summary>What each button does</summary><ol><li><strong>Start Giveaway:</strong> announces it in chat and takes entries.</li><li><strong>Close Entries:</strong> stops new entries.</li><li><strong>Draw Winner:</strong> closes entries if needed and picks a winner fairly. With a claim timer, the winner has to answer in chat.</li><li><strong>Redraw:</strong> skips the winner and picks someone else.</li><li><strong>End Giveaway:</strong> saves it to the history and clears the board for the next one.</li><li><strong>Refund:</strong> stops it and gives back any points spent.</li></ol></details>',
    '</div></details>',
  ].join('');
}

function mainFeatureFamilies() { return Array.isArray(state.addOnFeatureFamilies) ? state.addOnFeatureFamilies : []; }

function mainFeatureForModule(moduleId) {
  return mainFeatureFamilies().find((feature) => [...(feature.modules || []), ...(feature.relatedModules || [])].includes(moduleId));
}

function featureFamilyStatus(feature) {
  const installed = [...feature.modules, ...(feature.relatedModules || [])].map((id) => state.addOns.find((addOn) => addOn.moduleId === id)).filter(Boolean);
  const enabled = installed.filter((addOn) => addOn.enabled);
  const requiredInstalled = feature.modules.map((id) => state.addOns.find((addOn) => addOn.moduleId === id)).filter(Boolean);
  const requiredEnabled = requiredInstalled.filter((addOn) => addOn.enabled);
  const missing = Math.max(0, feature.modules.length - requiredInstalled.length);
  const incomplete = missing > 0 || (requiredInstalled.length > 0 && requiredEnabled.length < requiredInstalled.length);
  const attention = enabled.some((addOn) => state.addOnRestartRequiredIds.has(addOn.moduleId) || (state.addOnRuntime && addOnRuntimeModule(addOn.moduleId)?.status !== 'healthy'));
  const status = installed.length === 0 ? 'Not installed' : attention ? 'Needs Attention' : missing > 0 ? 'Incomplete' : requiredEnabled.length === 0 ? 'Disabled' : incomplete ? 'Partially enabled' : 'Ready';
  return { installed, enabled, attention, incomplete, status };
}

function safeFeatureCount(value) { return Number.isSafeInteger(value) && value >= 0 ? value : 0; }

function runtimeMainFeature(feature, runtime) {
  const keys = {
    'broadcast-director': 'broadcastDirector',
    'clip-engine': 'clipEngine',
    'community-rewards': 'communityRewards',
    'community-messaging': 'communityMessaging',
    'community-insights': 'communityInsights',
    'community-play': 'communityPlay',
    'voice-language': 'voiceLanguage',
  };
  return runtime?.[keys[feature.id]] || null;
}

function featureComponentState(addOn) {
  if (!addOn.enabled) return { label: 'Disabled', statusClass: 'status-neutral' };
  if (state.addOnRestartRequiredIds.has(addOn.moduleId)) return { label: 'Restart required', statusClass: 'status-warning' };
  const runtime = addOnRuntimeModule(addOn.moduleId);
  if (!state.addOnRuntime) return { label: 'Runtime unknown', statusClass: 'status-neutral' };
  if (!runtime) return { label: 'Not active', statusClass: 'status-warning' };
  if (runtime.status === 'healthy') return { label: 'Healthy', statusClass: 'status-ready' };
  return { label: addOnOptionLabel(typeof runtime.status === 'string' ? runtime.status : 'Needs Attention'), statusClass: 'status-warning' };
}

function featureMetrics(feature, runtimeFeature) {
  if (!runtimeFeature || typeof runtimeFeature !== 'object') return [];
  const queue = state.addOnRuntime?.browserOverlay?.presentationQueue;
  const policy = state.addOnRuntime?.browserOverlay?.presentationPolicy;
  const policyReady = policy?.contractVersion === '1.0.0';
  const queued = Array.isArray(queue?.queued) ? queue.queued.length : 0;
  if (feature.id === 'broadcast-director') return [
    ['Stage', addOnOptionLabel(typeof runtimeFeature.stage === 'string' ? runtimeFeature.stage : 'offline')],
    ['Live platforms', String(Array.isArray(runtimeFeature.livePlatforms) ? runtimeFeature.livePlatforms.length : 0)],
    ['Ad', addOnOptionLabel(typeof runtimeFeature.ad?.state === 'string' ? runtimeFeature.ad.state : 'idle')],
    ['Raid Scout', addOnOptionLabel(typeof runtimeFeature.raid?.state === 'string' ? runtimeFeature.raid.state : 'idle')],
    ['Presentation', policyReady ? 'Timers independent; raid cards queued' : 'Runtime policy unavailable'],
  ];
  if (feature.id === 'clip-engine') return [
    ['Cached clips', String(safeFeatureCount(runtimeFeature.librarySize))],
    ['Clip responses', String(safeFeatureCount(runtimeFeature.randomClipResponses))],
    ['Media owner', typeof runtimeFeature.media?.ownerModuleId === 'string' && runtimeFeature.media.ownerModuleId ? runtimeFeature.media.ownerModuleId : 'Idle'],
    ['Last result', runtimeFeature.lastError ? 'Needs review' : 'Healthy'],
    ['Presentation', policyReady ? 'Media plays independently' : 'Runtime policy unavailable'],
  ];
  if (feature.id === 'community-rewards') return [
    ['Session', runtimeFeature.sessionActive ? 'Live' : 'Offline'],
    ['Redemptions', String(safeFeatureCount(runtimeFeature.redemptions))],
    ['Component operations', String(safeFeatureCount(runtimeFeature.operations))],
    ['Queued overlays', String(queued)],
    ['Reported issues', String(safeFeatureCount(runtimeFeature.failures) + safeFeatureCount(runtimeFeature.capabilityFailures))],
    ['Presentation', policyReady ? 'Foreground queue' : 'Runtime policy unavailable'],
  ];
  if (feature.id === 'community-messaging') return [
    ['Session', runtimeFeature.sessionActive ? 'Live' : 'Offline'],
    ['Chat events', String(safeFeatureCount(runtimeFeature.messagesObserved))],
    ['Component operations', String(safeFeatureCount(runtimeFeature.operations))],
    ['Pending sends', String(safeFeatureCount(runtimeFeature.outboundPending))],
    ['Reported issues', String(safeFeatureCount(runtimeFeature.failures) + safeFeatureCount(runtimeFeature.capabilityFailures))],
    ['Presentation', policyReady ? 'Shoutouts queued; delivery background' : 'Runtime policy unavailable'],
  ];
  if (['community-insights', 'community-play', 'voice-language'].includes(feature.id)) return [
    ['Session', runtimeFeature.sessionActive ? 'Live' : 'Offline'],
    ['Component operations', String(safeFeatureCount(runtimeFeature.operations))],
    ['Pending sends', String(safeFeatureCount(runtimeFeature.outboundPending))],
    ['Reported issues', String(safeFeatureCount(runtimeFeature.failures) + safeFeatureCount(runtimeFeature.capabilityFailures))],
    ['Last component', typeof runtimeFeature.lastComponent === 'string' && runtimeFeature.lastComponent ? runtimeFeature.lastComponent : 'No activity yet'],
  ];
  return [];
}

function renderFeatureDetails(feature, result, runtimeFeature) {
  const metrics = featureMetrics(feature, runtimeFeature);
  const metricsHtml = metrics.length ? `<dl class="main-feature-metrics">${metrics.map(([label, value]) => `<div><dt>${safe(label)}</dt><dd>${safe(value)}</dd></div>`).join('')}</dl>` : '<p class="notice">Runtime metrics will appear after StreamBridge connects.</p>';
  const componentHtml = result.installed.length
    ? `<ul class="main-feature-component-list">${result.installed.filter(shownForStreamingApp).map((addOn) => { const component = featureComponentState(addOn); return `<li><button type="button" class="ghost compact" data-select-feature-addon="${safe(addOn.moduleId)}">${safe(addOn.name)}</button>${proBadge(addOn.moduleId)}${worksWithBadge(addOn.moduleId)}<span class="status-chip ${component.statusClass}">${safe(component.label)}</span></li>`; }).join('')}</ul>`
    : '<p class="notice">No components from this feature are installed. Core services continue without them.</p>';
  return `<details class="main-feature-details" name="main-feature-system-details" data-disclosure-key="${safe(`extension-group:${feature.id}:details`)}"><summary>System details</summary><div class="main-feature-details-body">${metricsHtml}${componentHtml}</div></details>`;
}

const STREAMING_APPS = Object.freeze([
  { id: 'obs', name: 'OBS Studio', detail: 'Sources, scenes and filters. Aitum helpers are OBS only.' },
  { id: 'sprigcast', name: 'SprigCast', detail: 'Driven through its own API: blooms, filters, Hide it and Barrel Roll effects.' },
  { id: 'meld', name: 'Meld Studio', detail: 'Browser layers, scenes, and effects on layers. Cannot rotate a layer.' },
  { id: 'streamlabs', name: 'Streamlabs Desktop', detail: 'Browser sources, scenes and filters. No screenshots.' },
]);
function streamingAppName(id) { return STREAMING_APPS.find((app) => app.id === id)?.name || 'your streaming app'; }
/** How well one extension fits the creator's streaming app: yes, partly or no (with a note), or undefined when it works everywhere. */
function streamingAppFit(moduleId) {
  const info = state.streamingApp; const app = info?.app; const support = info?.extensions?.[moduleId];
  if (!app || !support?.apps) return undefined;
  const level = support.apps[app] || 'yes';
  return { app, level, note: support.notes?.[app] || '' };
}
// Extensions that only do something on certain platforms: Twitch clips, raids, ads and follower lists, and the
// native Twitch and YouTube poll cards. A streamer with none of these platforms turned on sees them hidden.
const PLATFORM_NEEDS = Object.freeze({
  'thsv.raid-scout': ['twitch'], 'thsv.random-clip-player': ['twitch'], 'thsv.clip-courier': ['twitch'], 'thsv.clip-library-cache': ['twitch'],
  'thsv.follower-pulse': ['twitch'], 'thsv.ad-break-companion': ['twitch'], 'thsv.polls-predictions': ['twitch', 'youtube'],
});
const PLATFORM_NEEDS_LABEL = Object.freeze({ twitch: 'Needs Twitch', 'twitch,youtube': 'Needs Twitch or YouTube' });
/** The platforms turned on under Platforms, or undefined before the overview has loaded (or with none on yet). */
function streamingPlatformsOn() {
  const platforms = state.overview?.configuration?.platforms;
  if (!platforms || typeof platforms !== 'object') return undefined;
  const on = Object.entries(platforms).filter(([id, platform]) => platform?.enabled === true && id !== 'mock' && id !== 'timers').map(([id]) => id);
  return on.length ? on : undefined;
}
/** Undefined when the extension fits the creator's platforms (or needs none); otherwise what it needs. */
function platformMisfit(moduleId) {
  const needs = PLATFORM_NEEDS[moduleId]; const on = streamingPlatformsOn();
  if (!needs || !on || needs.some((platform) => on.includes(platform))) return undefined;
  return PLATFORM_NEEDS_LABEL[needs.join(',')] || 'Needs another platform';
}
function platformBadge(moduleId) {
  const label = platformMisfit(moduleId);
  return label ? `<span class="cap-badge app-badge-no" title="${safe('Turn the platform on under Platforms to use this extension.')}">${safe(label)}</span>` : '';
}
function worksWithBadge(moduleId) {
  const platform = platformBadge(moduleId);
  if (platform) return platform;
  const fit = streamingAppFit(moduleId);
  if (!fit || fit.level === 'yes') return '';
  const label = fit.level === 'no' ? `Not in ${streamingAppName(fit.app)}` : `Partly in ${streamingAppName(fit.app)}`;
  return `<span class="cap-badge ${fit.level === 'no' ? 'app-badge-no' : 'app-badge-partly'}" title="${safe(fit.note || label)}">${safe(label)}</span>`;
}
/** Extensions that cannot work in the creator's app are hidden unless "Show every extension" is ticked. */
function shownForStreamingApp(addOn) {
  if (state.showEveryStreamingAppExtension === true || addOn?.moduleId === state.selectedAddOnId) return true;
  return streamingAppFit(addOn?.moduleId)?.level !== 'no' && platformMisfit(addOn?.moduleId) === undefined;
}
/** The app extensions use now: the picked one, or the connected one for "Pick for me". Empty when none is known. */
function currentStreamingApp() { return state.streamingApp?.app || ''; }
const STREAMING_APP_STEP_PREFIX = /^((?:OBS|SprigCast|Meld|Streamlabs)(?:(?:,? or |, | and )(?:OBS|SprigCast|Meld|Streamlabs))*) only:\s*/u;
const STEP_PREFIX_APPS = Object.freeze({ OBS: 'obs', SprigCast: 'sprigcast', Meld: 'meld', Streamlabs: 'streamlabs' });
/** Setup steps that start with "OBS only:" or "OBS, Meld or Streamlabs only:" show only for those apps, without the prefix. */
function stepsForStreamingApp(steps) {
  const app = currentStreamingApp();
  return steps.flatMap((step) => {
    const text = String(step); const match = STREAMING_APP_STEP_PREFIX.exec(text);
    if (!match || !app) return [text];
    const apps = match[1].split(/,? or |, | and /u).map((name) => STEP_PREFIX_APPS[name]);
    return apps.includes(app) ? [text.slice(match[0].length)] : [];
  });
}
const STREAMING_APP_WORDS = Object.freeze({
  obs: { short: 'OBS', source: 'OBS source', filter: 'OBS filter', scene: 'OBS scene', browser: 'browser source', keepWarm: 'In OBS, leave Browser Source hardware acceleration enabled and turn off Shutdown source when not visible' },
  sprigcast: { short: 'SprigCast', source: 'SprigCast source', filter: 'SprigCast filter', scene: 'SprigCast bloom', browser: 'web page source', keepWarm: 'In SprigCast, turn on Keep running when hidden' },
  meld: { short: 'Meld', source: 'Meld layer', filter: 'Meld effect', scene: 'Meld scene', browser: 'browser layer', keepWarm: 'In Meld, keep the browser layer in its scene' },
  streamlabs: { short: 'Streamlabs', source: 'Streamlabs source', filter: 'Streamlabs filter', scene: 'Streamlabs scene', browser: 'browser source', keepWarm: 'In Streamlabs, turn off Shutdown source when not visible' },
});
const APP_NAME_PATTERN = '(?:OBS|Meld|Streamlabs|SprigCast)(?: Studio| Desktop)?';
const APP_LIST = new RegExp(`\\b${APP_NAME_PATTERN}(?:, ${APP_NAME_PATTERN})*,? (?:and\\/or|or|and) ${APP_NAME_PATTERN}\\b(?! connection)`, 'gu');
const APP_LIST_OPEN = new RegExp(`\\b${APP_NAME_PATTERN}(?:, ${APP_NAME_PATTERN})+(?=, or )`, 'gu');
const APP_SLASHES = /\b(?:OBS|Meld|Streamlabs|SprigCast)(?:\/(?:OBS|Meld|Streamlabs|SprigCast))+\b/gu;
const ANY_APP_NAME = /\b(?:OBS|Meld|Streamlabs|SprigCast)\b/gu;
/** True when a text compares apps ("OBS can do X; Meld learns Y"): rewording it would make it wrong, so it stays. */
function comparesApps(text, lists) {
  const rest = lists.reduce((value, pattern) => value.replace(pattern, ' '), String(text));
  const named = new Set(rest.match(ANY_APP_NAME) || []);
  return named.size > 1 || (named.size > 0 && rest !== String(text));
}
/** Rewrites "OBS, Meld, or Streamlabs" and OBS-only words into the creator's app, so every setup reads for their app. */
function streamingAppWords(text, app) {
  const words = STREAMING_APP_WORDS[app]; if (!words || comparesApps(text, [APP_LIST, APP_LIST_OPEN, APP_SLASHES])) return text;
  let next = String(text)
    .replace(/In OBS, leave Browser Source hardware acceleration enabled and turn off Shutdown source when not visible/gu, words.keepWarm)
    .replace(APP_LIST, words.short).replace(APP_LIST_OPEN, words.short).replace(APP_SLASHES, words.short);
  if (app === 'obs') return next;
  next = next
    .replace(/\bOBS (source|filter|scene)(s?)\b/gu, (_, kind, plural) => `${words[kind]}${plural}`)
    .replace(/\b([Ii]n|[Tt]o|[Ii]nto) OBS(?: Studio)?\b(?!\/| Studio Mode| connection)/gu, (_, word) => `${word} ${words.short}`);
  if (words.browser !== 'browser source') next = next.replace(/\b([Bb])rowser source(s?)\b/gu, (_, letter, plural) => `${letter === 'B' ? words.browser[0].toUpperCase() : words.browser[0]}${words.browser.slice(1)}${plural}`);
  return next;
}
/** Applies streamingAppWords to the extension pages' text (never to names, inputs, choices, or code). */
/** Browser-source words in each Wizard language, and what they become in Meld and SprigCast. */
const LOCAL_BROWSER_WORDS = Object.freeze({
  de: { pattern: /Browserquelle(n?)/gu, meld: ['Browser-Ebene', 'Browser-Ebenen'], sprigcast: ['Webseiten-Quelle', 'Webseiten-Quellen'] },
  es: { pattern: /([Ff])uente(s?) de navegador/gu, meld: ['capa de navegador', 'capas de navegador'], sprigcast: ['fuente de página web', 'fuentes de página web'] },
  fr: { pattern: /([Ss])ource(s?) navigateur/gu, meld: ['couche navigateur', 'couches navigateur'], sprigcast: ['source page web', 'sources page web'] },
  it: { pattern: /([Ss])orgent([ei]) browser/gu, sprigcast: ['sorgente pagina web', 'sorgenti pagina web'] },
  'pt-BR': { pattern: /([Ff])onte(s?) de navegador/gu, meld: ['camada de navegador', 'camadas de navegador'], sprigcast: ['fonte de página web', 'fontes de página web'] },
  ja: { pattern: /ブラウザー?ソース/gu, meld: ['ブラウザレイヤー'], sprigcast: ['Webページソース'] },
  ko: { pattern: /브라우저 소스/gu, meld: ['브라우저 레이어'], sprigcast: ['웹 페이지 소스'] },
  'zh-CN': { pattern: /浏览器来?源/gu, meld: ['浏览器图层'], sprigcast: ['网页源'] },
});
// "OBS, Meld oder Streamlabs", "OBS、Meld、Streamlabs", "OBS o Streamlabs": app names joined by a comma, slash or a short "or/and".
const LOCAL_APP_LIST = new RegExp(`\\b${APP_NAME_PATTERN}(?:-?(?:\\s*[,、・/]\\s*|\\s+(?:oder|und|und\\/oder|o|y|ou|et|e|または|と|및|또는|或|和|이나|나)\\s+|\\s*(?:或|和|、)\\s*)${APP_NAME_PATTERN}\\b)+`, 'gu');
/** The same idea as streamingAppWords for a translated page: app lists, browser sources, and OBS named on its own. */
function localStreamingAppWords(text, app, language) {
  const words = STREAMING_APP_WORDS[app]; if (!words || comparesApps(text, [LOCAL_APP_LIST, APP_SLASHES])) return text;
  let next = String(text).replace(LOCAL_APP_LIST, words.short);
  if (app === 'obs') return next;
  const forms = LOCAL_BROWSER_WORDS[language]?.[app];
  if (forms) {
    next = next.replace(LOCAL_BROWSER_WORDS[language].pattern, (whole, first, ending) => {
      // de: the group is the plural "n"; es/fr/pt: "s"; it: "i" (plural) or "e"; ja/ko/zh have no plural.
      const plural = language === 'de' ? first === 'n' : language === 'it' ? ending === 'i' : typeof ending === 'string' && ending !== '';
      const word = forms[plural && forms[1] ? 1 : 0];
      const capital = language !== 'de' && typeof first === 'string' && first.length === 1 && first !== first.toLowerCase();
      return capital ? word[0].toUpperCase() + word.slice(1) : word;
    });
  }
  // Streamer.bot's own OBS connection keeps its name.
  if (/Streamer\.bot/u.test(next)) return next;
  return next.replace(/\bOBS(?: Studio)?\b(?![- ]?(?:Studio[- ]?Mod|Aitum)|\/Aitum| Streaming Outputs)/gu, words.short);
}
const STREAMER_BOT_CONTEXT = /Streamer\.bot|\btrigger|Auslöser|activador|déclencheur|gatilho|トリガー|트리거|触发器/iu;
// Text nodes this reworded: the text before, so a page that is not redrawn can follow a new app choice.
const appWordsOriginal = new WeakMap();
/** Rewords extension and overlay pages for the creator's streaming app, after the page's language has been applied. */
function applyStreamingAppWords(root) {
  if (!root) return;
  const app = currentStreamingApp(); const known = Boolean(STREAMING_APP_WORDS[app]);
  const language = document.documentElement.lang || 'en'; const english = /^en\b/iu.test(language);
  const baseText = (node) => { const saved = appWordsOriginal.get(node); return saved && saved.written === node.nodeValue ? saved.original : node.nodeValue || ''; };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest('option, textarea, script, style, code, pre, h3, .broadcast-app-compatibility, [data-keep-app-words]')) return NodeFilter.FILTER_REJECT;
    return /OBS|browser|Browser|navega|navigat|ブラウザ|브라우저|浏览器/u.test(baseText(node)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  } });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((node) => {
    const text = baseText(node);
    // Streamer.bot reaches SprigCast through its OBS door, so its OBS triggers keep their OBS names.
    const next = !known || (app === 'sprigcast' && STREAMER_BOT_CONTEXT.test(text)) ? text : english ? streamingAppWords(text, app) : localStreamingAppWords(text, app, language);
    if (next !== node.nodeValue) node.nodeValue = next;
    if (next !== text) appWordsOriginal.set(node, { original: text, written: next }); else appWordsOriginal.delete(node);
  });
}
/** Runs after the page's translation (which happens as new text appears), so translated text is reworded too. */
function scheduleStreamingAppWords(root) { setTimeout(() => applyStreamingAppWords(root), 0); }

function renderBroadcastAppCompatibility() {
  const info = state.streamingApp;
  const choice = info?.choice || 'auto'; const app = info?.app || '';
  const connected = new Set(info?.connected || []); const configured = new Set(info?.configured || []);
  const hiddenCount = info ? state.addOns.filter((addOn) => streamingAppFit(addOn.moduleId)?.level === 'no').length : 0;
  const platformHidden = state.addOns.filter((addOn) => streamingAppFit(addOn.moduleId)?.level !== 'no' && platformMisfit(addOn.moduleId) !== undefined).length;
  const picker = info ? `<form class="filter-form streaming-app-picker" data-streaming-app-form><label>Streaming App<select name="app" data-streaming-app-select><option value="auto" ${choice === 'auto' ? 'selected' : ''}>Pick for me (the one connected)</option>${STREAMING_APPS.map((entry) => `<option value="${entry.id}" ${choice === entry.id ? 'selected' : ''}>${safe(entry.name)}</option>`).join('')}</select><small>${app ? `Extensions use ${safe(streamingAppName(app))}${connected.has(app) ? ', connected now' : configured.has(app) ? ', saved but not connected' : ', not added under Scene Connections yet'}.` : 'Add your app under Scene Connections.'}</small></label><label class="check"><input type="checkbox" data-streaming-app-show-all ${state.showEveryStreamingAppExtension ? 'checked' : ''}> Show every extension${hiddenCount ? ` (${safe(String(hiddenCount))} don't work in ${safe(streamingAppName(app))})` : ''}</label>${platformHidden ? `<small>${safe(platformHidden === 1 ? '1 extension needs a platform you have not turned on.' : `${platformHidden} extensions need a platform you have not turned on.`)}</small>` : ''}</form>` : '';
  return `<section class="broadcast-app-compatibility" aria-label="Broadcast application compatibility"><header><div><p class="addon-kicker">One Bridge, four streaming apps</p><h3>OBS, SprigCast, Meld, and Streamlabs support</h3><p>Overlays use the same links in each. Extensions that change your scenes or screen (for example Streamer Punishments) work through the app you pick here.</p></div><span class="status-chip status-ready">Provider neutral</span></header>${picker}<div class="broadcast-app-grid">${STREAMING_APPS.map((entry) => `<article class="broadcast-app-card${entry.id === app ? ' is-selected' : ''}"><span class="status-chip ${entry.id === app ? 'status-ready' : connected.has(entry.id) ? 'status-ready' : 'status-neutral'}">${entry.id === app ? 'Your app' : connected.has(entry.id) ? 'Connected' : 'Supported'}</span><h4>${safe(entry.name)}</h4><p>${safe(entry.detail)}</p></article>`).join('')}</div><p class="notice"><strong>Important:</strong> connect and relay only the broadcast app that owns each scene or stop-stream action. An unavailable unselected app never blocks chat, overlays, or another selected provider.</p></section>`;
}
/** Saves the creator's streaming app (one pick for the whole of StreamBridge) and brings every page in line with it. */
async function chooseStreamingApp(value, control) {
  const info = await api('/wizard/api/streaming-app', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: value }) });
  state.streamingApp = info;
  if (info?.app && typeof readOverlaySetupState === 'function') { const setup = readOverlaySetupState(); setup.host = info.app; saveOverlaySetupState(setup); }
  try { for (const moduleId of info?.extensionsFollowing || []) markAddOnRestartRequired(moduleId); } catch { /* The restart note is only a reminder. */ }
  if (Array.isArray(state.addOns)) renderAddOns();
  if (typeof renderOverlaySetupAssistant === 'function') renderOverlaySetupAssistant();
  if (typeof rewordOverlayPanels === 'function') rewordOverlayPanels();
  if (typeof renderStreamingAppStrip === 'function') renderStreamingAppStrip();
  const appName = streamingAppName(info?.app); const launcher = info?.launcher;
  const words = info?.choice === 'auto' ? `StreamBridge now uses the app that's connected (${appName} right now).` : launcher?.changed ? `Extensions now use ${appName}. Start All Streaming Tools now opens it instead of your other streaming app.` : launcher?.missing ? `Extensions now use ${appName}. Pick its app file under Startup Programs so Start All Streaming Tools can open it.` : `Extensions now use ${appName}.`;
  showWizardFeedback(info?.extensionsFollowing?.length ? `Raid Scout and Stream Session Guard follow your pick after StreamBridge restarts. ${words}` : words, 'success', control);
  return info;
}

function attachStreamingAppPicker() {
  document.querySelector('[data-streaming-app-select]')?.addEventListener('change', async (event) => {
    const select = event.currentTarget; select.disabled = true;
    try { await chooseStreamingApp(select.value, select); }
    catch (error) { showWizardFeedback(error.message, 'error'); select.disabled = false; }
  });
  document.querySelector('[data-streaming-app-show-all]')?.addEventListener('change', (event) => { state.showEveryStreamingAppExtension = event.currentTarget.checked; renderAddOns(); });
}

/* Search box and All / On / Off chips above the extension groups. The choice survives a re-render. */
function featureRowShown(feature, filterState) {
  const filter = state.featureFilter || 'all';
  const query = String(state.featureQuery || '').trim().toLocaleLowerCase('en-US');
  if (filter !== 'all' && filter !== filterState) return false;
  return !query || `${feature.name} ${feature.description || ''}`.toLocaleLowerCase('en-US').includes(query);
}

function renderFeatureFilterBar() {
  const filter = state.featureFilter || 'all';
  const chip = (value, label) => `<button type="button" class="filter-chip" data-feedback-skip data-feature-filter="${value}" aria-pressed="${String(filter === value)}">${label}</button>`;
  return `<div class="extension-filter-bar"><label class="extension-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" data-feature-search-input aria-label="Search extensions" placeholder="Search" autocomplete="off" value="${safe(state.featureQuery || '')}"></label><div class="filter-chips" role="group" aria-label="Show extensions">${chip('all', 'All')}${chip('on', 'On')}${chip('off', 'Off')}</div></div>`;
}

function applyFeatureFilters() {
  const filter = state.featureFilter || 'all';
  const query = String(state.featureQuery || '').trim().toLocaleLowerCase('en-US');
  document.querySelectorAll('.main-feature-card[data-feature-state]').forEach((card) => {
    card.hidden = (filter !== 'all' && card.dataset.featureState !== filter) || (query !== '' && !String(card.dataset.featureText || '').includes(query));
  });
  document.querySelectorAll('[data-feature-filter]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.featureFilter === filter)));
}

document.addEventListener('input', (event) => {
  if (!(event.target instanceof HTMLInputElement) || !event.target.matches('[data-feature-search-input]')) return;
  state.featureQuery = event.target.value;
  applyFeatureFilters();
});
document.addEventListener('click', (event) => {
  const button = event.target instanceof Element ? event.target.closest('[data-feature-filter]') : null;
  if (!button) return;
  state.featureFilter = button.dataset.featureFilter;
  applyFeatureFilters();
});

function renderMainFeatureHub() {
  const families = mainFeatureFamilies();
  if (!families.length) return '<section class="main-feature-hub"><p class="notice">Bridge feature ownership is unavailable until the service and wizard versions match.</p></section>';
  const runtime = state.addOnRuntime?.mainFeatures || {};
  return `${renderBroadcastAppCompatibility()}<section class="main-feature-hub" aria-label="Built-in StreamBridge extension groups"><div class="main-feature-heading"><div><p class="addon-kicker">Included with StreamBridge</p><h3>Built-in extension groups</h3><p>These ${safe(String(families.length))} groups organize the individual StreamBridge components shown elsewhere on this page. Enable a group once to install and activate its included components together.</p></div><span class="status-chip status-ready">${safe(String(families.length))} groups</span></div>${renderFeatureMigrationHub()}${renderFeatureFilterBar()}<div class="main-feature-grid">${families.map((feature) => {
    const result = featureFamilyStatus(feature);
    const runtimeFeature = runtimeMainFeature(feature, runtime);
    const overlayQueue = state.addOnRuntime?.browserOverlay?.presentationQueue;
    const queuedOverlays = Array.isArray(overlayQueue?.queued) ? overlayQueue.queued.length : 0;
    const detail = feature.id === 'broadcast-director' && runtimeFeature
      ? `${addOnOptionLabel(runtimeFeature.stage || 'offline')} · ${counted((runtimeFeature.livePlatforms || []).length, 'live platform')}`
      : feature.id === 'clip-engine' && runtimeFeature
        ? counted(runtimeFeature.librarySize || 0, 'cached clip record')
        : feature.id === 'community-rewards' && runtimeFeature
          ? `${counted(safeFeatureCount(runtimeFeature.redemptions), 'redemption event')} · ${counted(queuedOverlays, 'queued overlay')}`
          : feature.id === 'community-messaging' && runtimeFeature
            ? `${counted(safeFeatureCount(runtimeFeature.messagesObserved), 'chat event')} · ${counted(safeFeatureCount(runtimeFeature.failures) + safeFeatureCount(runtimeFeature.capabilityFailures), 'reported issue')}`
            : runtimeFeature
              ? `${counted(safeFeatureCount(runtimeFeature.operations), 'component operation')} · ${counted(safeFeatureCount(runtimeFeature.failures) + safeFeatureCount(runtimeFeature.capabilityFailures), 'reported issue')}`
            : `${result.enabled.length} of ${counted(result.installed.length, 'installed component')} enabled`;
    const groupEnabled = feature.modules.length > 0 && feature.modules.every((moduleId) => result.enabled.some((addOn) => addOn.moduleId === moduleId));
    const configure = result.installed.length
      ? `<button type="button" class="ghost compact" data-select-feature-addon="${safe(result.installed[0].moduleId)}" aria-label="Configure ${safe(feature.name)}">Configure</button>`
      : '';
    const filterState = groupEnabled ? 'on' : 'off';
    return `<article class="main-feature-card" data-main-feature="${safe(feature.id)}" data-feature-state="${filterState}" data-feature-text="${safe(`${feature.name} ${feature.description || ''}`.toLocaleLowerCase('en-US'))}" ${featureRowShown(feature, filterState) ? '' : 'hidden'}><div class="main-feature-card-title"><div><h4 title="${safe(feature.name)}">${safe(feature.name)}</h4><small>${safe(detail)}</small></div><div class="main-feature-card-actions"><span class="status-chip ${result.attention || result.incomplete ? 'status-warning' : result.enabled.length ? 'status-ready' : 'status-neutral'}">${safe(result.status)}</span>${configure}<button type="button" class="compact ${groupEnabled ? 'ghost' : ''}" data-toggle-feature-family="${safe(feature.id)}" data-feature-enabled="${String(groupEnabled)}" aria-label="${groupEnabled ? 'Disable' : 'Enable'} ${safe(feature.name)}">${groupEnabled ? 'Disable group' : 'Enable group'}</button></div></div><p>${safe(feature.description)}</p>${renderFeatureDetails(feature, result, runtimeFeature)}</article>`;
  }).join('')}</div></section>`;
}

function migrationSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'No saved data';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function friendlyMigrationName(candidate) {
  const supplied = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  if (supplied && supplied !== candidate.moduleId && !/^[a-z0-9]+(?:[.-][a-z0-9-]+)+$/u.test(supplied)) return supplied;
  const slug = String(candidate.moduleId || '').replace(/^thsv[.-]/u, '').split('.').at(-1) || 'Bridge feature';
  const words = slug.split(/[-_]+/u).filter(Boolean).map((word) => {
    const known = { api: 'API', brb: 'BRB', obs: 'OBS', tts: 'TTS', tiktok: 'TikTok', kofi: 'Ko-fi' };
    return known[word] || `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
  });
  return words.join(' ') || 'Bridge feature';
}

function migrationDataSummary(candidate) {
  const files = Number(candidate.stagedFiles);
  if (!Number.isFinite(files) || files <= 0) return 'No saved data found';
  return `${files} saved file${files === 1 ? '' : 's'} · ${migrationSize(candidate.stagedBytes)}`;
}

function renderFeatureMigrationHub() {
  const candidates = Array.isArray(state.featureMigrations) ? state.featureMigrations : [];
  if (!candidates.length) return '';
  const pending = candidates.filter((candidate) => candidate.status === 'pending').length;
  return `<section class="feature-migration-hub" aria-label="Migrated component data"><div class="feature-migration-heading"><div><p class="addon-kicker">Private migration inbox</p><h4>Choose what comes into the full Bridge</h4><p>Saved component data stays local and inactive here until you import it. Importing data and enabling its component are separate choices.</p></div><span class="status-chip ${pending ? 'status-warning' : 'status-ready'}">${pending ? `${pending} decision${pending === 1 ? '' : 's'} pending` : 'Reviewed'}</span></div><div class="feature-migration-list">${candidates.map((candidate) => {
    const feature = mainFeatureForModule(candidate.moduleId);
    const decided = candidate.status !== 'pending';
    const unavailable = !candidate.installed;
    return `<form class="feature-migration-row" data-feature-migration="${safe(candidate.moduleId)}"><div class="feature-migration-copy"><strong>${safe(friendlyMigrationName(candidate))}</strong><small>${safe(feature?.name || 'Bridge feature')} · Previous version ${safe(candidate.sourceVersion)} · ${safe(migrationDataSummary(candidate))}</small><span class="status-chip ${candidate.status === 'imported' ? 'status-ready' : candidate.status === 'skipped' ? 'status-neutral' : 'status-warning'}">${safe(candidate.status === 'pending' ? 'Needs your review' : candidate.status === 'imported' ? 'Imported' : 'Not imported')}</span></div><div class="feature-migration-options"><label class="check"><input type="checkbox" name="importData" ${candidate.dataImported || candidate.stagedData ? 'checked' : ''} ${candidate.dataImported || !candidate.stagedData ? 'disabled' : ''}> Import saved settings and history</label>${candidate.dataImported ? '<small>Imported data stays preserved. Disable the component below if you do not want it to run.</small>' : ''}<label class="check"><input type="checkbox" name="enabled" ${candidate.currentlyEnabled || (!decided && candidate.originalEnabled) ? 'checked' : ''}> Enable component after restart</label>${candidate.activeData && candidate.stagedData && !candidate.dataImported ? '<label class="check migration-replace"><input type="checkbox" name="replaceExistingData"> Replace current component data</label>' : ''}<button type="submit" ${unavailable ? 'disabled' : ''}>${decided ? 'Update migration choice' : 'Apply this migration'}</button>${unavailable ? '<small class="error">Install or repair the current component package first.</small>' : ''}</div></form>`;
  }).join('')}</div><p class="notice"><strong>Nothing is deleted:</strong> skipped migration data remains in the private local inbox so you can return later. Replacing current data requires its separate checkbox.</p></section>`;
}

function managedExtensionIds() {
  return new Set(mainFeatureFamilies().flatMap((feature) => feature.modules || []));
}

function addOnSelectorOptions(selected, bridgeManaged) {
  const managed = managedExtensionIds();
  if (!bridgeManaged) return state.addOns.filter((addOn) => !managed.has(addOn.moduleId)).filter(shownForStreamingApp).sort((left, right) => left.name.localeCompare(right.name)).map((addOn) => `<option value="${safe(addOn.moduleId)}" ${addOn.moduleId === selected.moduleId ? 'selected' : ''}>${safe(addOn.name)} ${safe(addOn.version)}</option>`).join('');
  return mainFeatureFamilies().map((feature) => {
    const options = feature.modules.map((id) => state.addOns.find((addOn) => addOn.moduleId === id)).filter(Boolean).filter(shownForStreamingApp);
    return options.length ? `<optgroup label="${safe(feature.name)}">${options.map((addOn) => `<option value="${safe(addOn.moduleId)}" ${addOn.moduleId === selected.moduleId ? 'selected' : ''}>${safe(addOn.name)} ${safe(addOn.version)}</option>`).join('')}</optgroup>` : '';
  }).join('');
}

// A small "Pro" label for extensions that will need a Pro licence after the beta. Nothing is locked by it.
function proBadge(moduleId) {
  const plan = state.plan;
  if (!plan || !Array.isArray(plan.proModuleIds) || !plan.proModuleIds.includes(moduleId)) return '';
  return `<span class="cap-badge pro-badge" title="${plan.enforced ? 'Needs a Pro licence' : 'Part of Pro after the beta. Free for now.'}">Pro</span>`;
}

function renderInstalledAddOnCatalog(selected) {
  const managed = managedExtensionIds();
  const addOns = state.addOns.filter((addOn) => !managed.has(addOn.moduleId)).filter(shownForStreamingApp).sort((left, right) => left.name.localeCompare(right.name));
  // Nothing can be added any more, so an empty "More extensions" box is left out instead of shown empty.
  if (!addOns.length) return '';
  const cards = addOns.length ? `<div class="installed-addon-grid">${addOns.map((addOn) => {
    const component = featureComponentState(addOn);
    return `<article class="installed-addon-card ${addOn.moduleId === selected?.moduleId ? 'is-selected' : ''}"><div><p class="addon-kicker">Extension</p><h4 title="${safe(addOn.name)}">${safe(addOn.name)}</h4><p>${safe(addOn.description)}</p></div><div class="installed-addon-card-footer">${proBadge(addOn.moduleId)}${worksWithBadge(addOn.moduleId)}<span class="status-chip ${component.statusClass}">${safe(component.label)}</span><button type="button" class="ghost compact" data-select-installed-addon="${safe(addOn.moduleId)}">Manage</button></div></article>`;
  }).join('')}</div>` : '<p class="notice">Nothing extra is installed. Every StreamBridge feature is built in: turn on the extension groups above when you want them.</p>';
  return `<section class="installed-addon-catalog" aria-label="More extensions"><div class="catalog-heading"><div><p class="addon-kicker">More extensions</p><h3>More extensions</h3><p>Stand-alone features you can turn on when you want them. None of them is required by the feature groups above.</p></div><span class="status-chip status-neutral">${safe(String(addOns.length))} installed</span></div>${cards}</section>`;
}

const ADDON_TAB_STORAGE_KEY = 'thsv-wizard-addon-tabs';

function loadAddOnTabChoices() {
  try { const value = JSON.parse(localStorage.getItem(ADDON_TAB_STORAGE_KEY) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; }
}

function rememberAddOnTab(moduleId, tab) {
  state.addOnTabs = { ...(state.addOnTabs || loadAddOnTabChoices()), [moduleId]: tab };
  try { localStorage.setItem(ADDON_TAB_STORAGE_KEY, JSON.stringify(state.addOnTabs)); } catch { /* The tab is still remembered for this visit. */ }
}

/** Splits one component into focused tabs; a tab with nothing to show is left out. Each component remembers its last tab. */
function renderAddOnTabs(addOn, tabs) {
  const available = tabs.filter(([, , body]) => typeof body === 'string' && body.trim() !== '');
  if (!available.length) return '';
  state.addOnTabs ||= loadAddOnTabChoices();
  const remembered = state.addOnTabs[addOn.moduleId];
  const active = available.some(([id]) => id === remembered) ? remembered : available[0][0];
  const key = safe(addOn.moduleId.replace(/[^a-z0-9-]+/giu, '-'));
  const tabbed = available.length > 1;
  const bar = tabbed ? `<div class="addon-tabs" role="tablist" aria-label="${safe(addOn.name)} sections">${available.map(([id, label]) => `<button type="button" role="tab" class="addon-tab" id="addon-tab-${key}-${id}" aria-controls="addon-panel-${key}-${id}" aria-selected="${String(id === active)}" tabindex="${id === active ? '0' : '-1'}" data-addon-tab="${id}">${safe(label)}</button>`).join('')}</div>` : '';
  const panels = available.map(([id, , body]) => `<div class="addon-flow addon-tab-panel" ${tabbed ? `role="tabpanel" aria-labelledby="addon-tab-${key}-${id}"` : ''} id="addon-panel-${key}-${id}" data-addon-tab-panel="${id}" ${id === active ? '' : 'hidden'}>${body}</div>`).join('');
  return `<div class="addon-tabbed" data-addon-tabs-for="${safe(addOn.moduleId)}">${bar}${panels}</div>`;
}

function selectAddOnTab(button, focus = false) {
  const root = button.closest('[data-addon-tabs-for]');
  if (!root) return;
  const tab = button.dataset.addonTab;
  root.querySelectorAll('[data-addon-tab]').forEach((item) => { const selected = item === button; item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1; });
  root.querySelectorAll('[data-addon-tab-panel]').forEach((panel) => { panel.hidden = panel.dataset.addonTabPanel !== tab; });
  rememberAddOnTab(root.dataset.addonTabsFor, tab);
  if (focus) button.focus();
}

function attachAddOnTabs(root) {
  root.querySelectorAll('[data-addon-tab]').forEach((button) => {
    button.addEventListener('click', () => selectAddOnTab(button));
    button.addEventListener('keydown', (event) => {
      const tabs = [...button.parentElement.querySelectorAll('[data-addon-tab]')];
      const index = tabs.indexOf(button);
      const next = { ArrowRight: tabs[(index + 1) % tabs.length], ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length], Home: tabs[0], End: tabs.at(-1) }[event.key];
      if (next) { event.preventDefault(); selectAddOnTab(next, true); }
    });
  });
}

function extensionNavMatches(addOn, feature, query) {
  return !query || `${addOn.name} ${addOn.moduleId} ${addOn.description || ''} ${feature.name}`.toLocaleLowerCase('en-US').includes(query);
}

function renderExtensionNavGroups(selected) {
  const query = String(state.extensionNavQuery || '').trim().toLocaleLowerCase('en-US');
  const groups = mainFeatureFamilies().map((feature) => {
    const components = feature.modules.map((id) => state.addOns.find((addOn) => addOn.moduleId === id)).filter(Boolean).filter(shownForStreamingApp).filter((addOn) => extensionNavMatches(addOn, feature, query));
    if (!components.length) return '';
    return `<div class="extension-nav-group" data-extension-nav-group="${safe(feature.id)}"><p class="extension-nav-heading">${safe(feature.name)}</p><ul>${components.map((addOn) => {
      const component = featureComponentState(addOn);
      const current = addOn.moduleId === selected.moduleId;
      return `<li><button type="button" class="extension-nav-item${current ? ' is-selected' : ''}" data-extension-nav-addon="${safe(addOn.moduleId)}" title="${safe(`${addOn.name}: ${component.label}`)}" ${current ? 'aria-current="true"' : ''}><span class="status-dot dot-${component.statusClass}" aria-hidden="true"></span><span class="extension-nav-name">${safe(addOn.name)}</span><span class="visually-hidden">, ${safe(component.label)}</span></button></li>`;
    }).join('')}</ul></div>`;
  }).join('');
  return groups || '<p class="notice">No component matches that search.</p>';
}

/** Left-hand list of every built-in component, grouped, with a status dot and a search box. */
function renderExtensionNavigator(selected) {
  return `<nav class="extension-nav" aria-label="Extension components"><label class="extension-nav-search">Find a component<input type="search" data-extension-nav-search value="${safe(state.extensionNavQuery || '')}" placeholder="Search by name" autocomplete="off"></label><div class="extension-nav-list" data-extension-nav-list>${renderExtensionNavGroups(selected)}</div></nav>`;
}

function attachExtensionNavItems(root) {
  root.querySelectorAll('[data-extension-nav-addon]').forEach((button) => button.addEventListener('click', () => {
    state.selectedAddOnId = button.dataset.extensionNavAddon;
    renderAddOns();
    document.querySelector(`[data-extension-nav-addon="${CSS.escape(state.selectedAddOnId)}"]`)?.focus();
  }));
}

function attachExtensionNavigator(nav) {
  if (!nav) return;
  attachExtensionNavItems(nav);
  nav.querySelector('[data-extension-nav-search]')?.addEventListener('input', (event) => {
    state.extensionNavQuery = event.target.value;
    const selected = state.addOns.find((addOn) => addOn.moduleId === state.selectedAddOnId);
    const list = nav.querySelector('[data-extension-nav-list]');
    if (!selected || !list) return;
    list.innerHTML = renderExtensionNavGroups(selected);
    attachExtensionNavItems(list);
  });
}

function renderAddOns() {
  const list = byId('addon-list');
  if (!state.addOns.length) {
    list.innerHTML = renderPendingAddOnChanges() + renderMainFeatureHub() + renderInstalledAddOnCatalog() + '<p class="notice">No extensions installed. The basics still work.</p>';
    document.querySelectorAll('[data-feature-migration]').forEach((form) => form.addEventListener('submit', applyFeatureMigration));
    document.querySelectorAll('[data-toggle-feature-family]').forEach((button) => button.addEventListener('click', toggleFeatureFamily));
    attachStreamingAppPicker();
    return;
  }
  const selected = state.addOns.find((addOn) => addOn.moduleId === state.selectedAddOnId) || state.addOns[0];
  state.selectedAddOnId = selected.moduleId;
  const selectedFeature = mainFeatureForModule(selected.moduleId);
  const selectedIsExtension = selectedFeature?.managementMode === 'bridge-managed-components';
  const selector = `<label class="addon-selector${selectedIsExtension ? ' addon-jump' : ''}">${selectedIsExtension ? 'Manage a built-in extension component' : 'Manage a stand-alone extension'}<select id="addon-selector">${addOnSelectorOptions(selected, selectedIsExtension)}</select></label>`;
  const selectedCard = [selected].map((addOn) => {
    const feature = mainFeatureForModule(addOn.moduleId);
    const bridgeManaged = feature?.managementMode === 'bridge-managed-components';
    const rejected = addOn.health === 'rejected';
    const fields = rejected ? '' : renderAddOnSettings(addOn);
    const permissions = addOn.permissions.length ? addOn.permissions.map(addOnPermissionLabel).join('; ') : 'Nothing beyond its own settings';
    const trustLinks = rejected ? '' : renderAddOnTrustLinks(addOn.trust);
    const updateNotice = renderAddOnUpdate(addOn);
    const liveChatWarning = addOn.permissions.includes('chat.send') ? '<p class="notice"><strong>Live chat permission:</strong> this extension can automatically post messages to creator-enabled platforms through StreamBridge. Review its settings and publisher before enabling it.</p>' : '';
    const providerWarning = addOn.permissions.includes('provider.events.publish') ? '<p class="notice"><strong>Financial-event permission:</strong> this extension can publish only its assigned provider donations into the core alert pipeline. Stable provider IDs, bounded values, and core validation are enforced; review the provider connection before enabling it.</p>' : '';
    const viewerWarning = addOn.permissions.some((permission) => permission.startsWith('viewer.foundation.') || permission.startsWith('community.analytics.')) ? '<p class="notice"><strong>Viewer data:</strong> uses the optional Viewer Foundation or Community Analytics services. Check what it shares before turning it on.</p>' : '';
    const triggerReadiness = rejected ? '' : renderAddOnTriggerReadiness(addOn);
    const settingsIntro = typeof addOn.settingsUi?.intro === 'string' && addOn.settingsUi.intro.trim() ? addOn.settingsUi.intro : 'Open only the section you want to change. Hidden options keep their saved values.';
    const settings = rejected || !fields ? '' : `<details class="form-section addon-settings-shell addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:configure`)}" open><summary><span><span class="step-number">2</span><strong>${bridgeManaged ? `Configure this ${safe(feature.name)} component` : 'Configure this extension'}</strong><small>Change only the sections you need; saved collapsed sections stay collapsed.</small></span></summary><form class="addon-settings" data-addon-settings="${safe(addOn.moduleId)}"><div class="addon-settings-heading"><p class="addon-settings-intro">${safe(settingsIntro)}</p><div class="button-row"><button type="button" class="ghost compact" data-addon-sections="expand">Expand All</button><button type="button" class="ghost compact" data-addon-sections="collapse">Collapse All</button></div></div>${fields}<div class="addon-settings-save"><button type="submit">Save All</button><small>Settings are preserved now and become active after StreamBridge restarts.</small></div></form></details>`;
    let nextWorkflowStep = 4;
    const chatGuardGrantHelp = addOn.moduleId === 'thsv.chat-guard'
      ? '<p class="notice"><strong>Observation-only users can leave this empty.</strong> For automatic moderation, approve only <strong>THSV Addon - Chat Guard - Moderate</strong>. The main chat intake now handles <code>!guardtrust</code> locally; the older Trust Viewer helper does not need approval.</p>'
      : '';
    const actionGrant = rejected || !addOn.permissions.includes('streamerbot.run-approved-action') ? '' : `<details class="form-section addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:approved-actions`)}"><summary><span><span class="step-number">${nextWorkflowStep++}</span><strong>Approve Streamer.bot actions</strong><small>${addOn.moduleId === 'thsv.chat-guard' ? 'Optional: required only for automatic moderation.' : 'Grant only the actions this extension is allowed to run.'}</small></span></summary><div class="addon-step-body">${chatGuardGrantHelp}${renderAddOnActionGrant(addOn)}</div></details>`;
    const overlayTools = rejected || !addOn.permissions.includes('overlay.publish') ? '' : `<details class="form-section addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:overlay-tools`)}"><summary><span><span class="step-number">${nextWorkflowStep++}</span><strong>Open overlay &amp; test</strong><small>Open the hosted overlay and send a safe preview before going live.</small></span></summary><div class="addon-step-body">${renderAddOnOverlayTools(addOn)}</div></details>`;
    const viewerAdministration = rejected ? '' : `${renderViewerFoundationAdmin(addOn)}${renderCommunityAnalyticsAdmin(addOn)}${renderQuoteVaultAdmin(addOn)}${renderViewerSpotlightAdmin(addOn)}${renderFollowerPulseAdmin(addOn)}${renderChatGuardAdmin(addOn)}${renderVillageDrawAdmin(addOn)}${renderVillageJukeboxAdmin(addOn)}`;
    const setupGuide = renderAddOnSetupGuide(addOn);
    if (addOn.moduleId === 'thsv.chat-guard' && addOn.enabled) nextWorkflowStep = Math.max(nextWorkflowStep, 7);
    if (addOn.moduleId === 'thsv.village-draw' && addOn.enabled) nextWorkflowStep = Math.max(nextWorkflowStep, 6);
    const acceptance = rejected ? '' : renderAddOnAcceptance(addOn, nextWorkflowStep);
    const toggle = rejected ? '' : `<button type="button" data-toggle-addon="${safe(addOn.moduleId)}" data-addon-enabled="${String(addOn.enabled)}">${addOn.enabled ? 'Disable' : 'Enable'}</button>`;
    const packageDetails = rejected ? '' : `<details class="form-section addon-package-details" data-disclosure-key="${safe(`addon:${addOn.moduleId}:package-details`)}"><summary><span><strong>Package and publisher details</strong><small>Permissions, source, updates, release notes, and security information.</small></span></summary><div class="addon-step-body"><p><strong>Publisher:</strong> ${safe(addOn.author)}</p><p><strong>Package type:</strong> ${safe(addOn.packageKind)}</p><p><strong>Permissions:</strong> ${safe(permissions)}</p>${trustLinks}${liveChatWarning}${providerWarning}${viewerWarning}${addOn.packageKind === 'executable' ? '<p class="notice">Built in and updated with StreamBridge. It can only do what is listed above and run the actions you approve.</p>' : ''}${addOn.changelog ? `<details data-disclosure-key="${safe(`addon:${addOn.moduleId}:release-notes`)}"><summary>Release notes</summary><p>${safe(addOn.changelog)}</p></details>` : ''}</div></details>`;
    const maintenance = rejected ? '' : `<details class="form-section addon-maintenance" data-disclosure-key="${safe(`addon:${addOn.moduleId}:maintenance`)}"><summary><span><strong>${bridgeManaged ? 'Advanced component maintenance' : 'Enable, disable, or uninstall'}</strong><small>${bridgeManaged ? `This component normally stays managed inside ${safe(feature.name)}.` : 'Routine maintenance and removal controls.'}</small></span></summary><div class="addon-step-body">${bridgeManaged ? `<p class="notice"><strong>Bridge-managed component:</strong> disabling or uninstalling this package degrades ${safe(feature.name)} but does not erase its private settings.</p>` : ''}<div class="button-row">${toggle}<button type="button" class="danger" data-remove-addon="${safe(addOn.moduleId)}">Uninstall</button></div><small>Enable and disable changes require a bridge restart. Uninstall preserves private settings for a later reinstall.</small></div></details>`;
    return `<article class="item addon-card ${rejected ? 'muted' : ''}" data-addon-id="${safe(addOn.moduleId)}"><div class="addon-card-header"><div><p class="addon-kicker">${bridgeManaged ? `${safe(feature.name)} component` : 'Installed extension'}</p><h3 title="${safe(`${addOn.name} ${addOn.version}`)}"><span>${safe(addOn.name)}</span> <small>${safe(addOn.version)}</small></h3><p class="addon-version">${safe(addOn.moduleId)}</p></div><div class="addon-card-status">${proBadge(addOn.moduleId)}${worksWithBadge(addOn.moduleId)}<span class="badge">${rejected ? 'Rejected' : (addOn.enabled ? 'Enabled' : 'Disabled')}</span>${renderAddOnRuntimeStatus(addOn)}</div></div><p class="addon-description">${safe(addOn.description)}</p>${renderAddOnRuntimeSummary(addOn)}${rejected ? '' : renderAddOnQuickSummary(addOn, Boolean(fields))}${updateNotice}${rejected ? `<p class="error">${safe(addOn.error)}</p>` : ''}${renderAddOnTabs(addOn, [
      ['settings', 'Settings', `${rejected ? '' : renderOverlayOutputChoice(addOn)}${setupGuide}${!rejected && !fields ? '<p class="notice">This component has no creator-editable settings. Use its other tabs to connect and test it.</p>' : ''}${settings}${rejected || typeof renderStreamInfoTools !== 'function' ? '' : renderStreamInfoTools(addOn)}`],
      ['streamerbot', 'Streamer.bot', `${triggerReadiness}${actionGrant}`],
      ['overlay', 'Overlay', overlayTools],
      ['data', 'Data', viewerAdministration],
      ['status', 'Status', `${acceptance}${packageDetails}${maintenance}`],
    ])}</article>`;
  }).join('');
  const selectedArea = `<section class="selected-package-area ${selectedIsExtension ? 'selected-extension-area' : 'selected-addon-area'}"><div class="catalog-heading"><div><p class="addon-kicker">${selectedIsExtension ? 'Built-in extension settings' : 'Extension settings'}</p><h3>${selectedIsExtension ? safe(selectedFeature.name) : 'Manage installed extension'}</h3></div>${selectedIsExtension ? selector : ''}</div>${selectedIsExtension ? `<div class="extension-workspace">${renderExtensionNavigator(selected)}<div class="extension-workspace-main">${selectedCard}</div></div>` : `${selector}${selectedCard}`}</section>`;
  const addOnArea = renderInstalledAddOnCatalog(selected) + (selectedIsExtension ? '' : selectedArea);
  list.innerHTML = renderPendingAddOnChanges() + renderMainFeatureHub() + (selectedIsExtension ? selectedArea : '') + addOnArea;
  // Saving settings and other add-on operations rebuild this subtree. Restore both open and
  // closed choices immediately so sections never flash or return to their package defaults.
  restoreDisclosureStates(list);
  attachExtensionNavigator(list.querySelector('.extension-nav'));
  attachAddOnTabs(list);
  byId('addon-selector')?.addEventListener('change', (event) => { state.selectedAddOnId = event.target.value; renderAddOns(); });
  document.querySelectorAll('[data-select-feature-addon]').forEach((button) => button.addEventListener('click', () => {
    state.selectedAddOnId = button.dataset.selectFeatureAddon;
    renderAddOns();
    const current = document.querySelector('.extension-nav-item.is-selected');
    current?.closest('.extension-workspace')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    (current || byId('addon-selector'))?.focus({ preventScroll: Boolean(current) });
  }));
  document.querySelectorAll('[data-select-installed-addon]').forEach((button) => button.addEventListener('click', () => { state.selectedAddOnId = button.dataset.selectInstalledAddon; renderAddOns(); byId('addon-selector')?.focus(); }));
  document.querySelectorAll('[data-feature-migration]').forEach((form) => form.addEventListener('submit', applyFeatureMigration));
  document.querySelectorAll('[data-toggle-feature-family]').forEach((button) => button.addEventListener('click', toggleFeatureFamily));
  attachStreamingAppPicker();
  document.querySelectorAll('[data-toggle-addon]').forEach((button) => button.addEventListener('click', toggleAddOn));
  document.querySelectorAll('[data-remove-addon]').forEach((button) => button.addEventListener('click', removeAddOn));
  document.querySelectorAll('[data-install-addon-update]').forEach((button) => button.addEventListener('click', installOfficialAddOnUpdate));
  document.querySelectorAll('[data-addon-settings]').forEach((form) => {
    form.addEventListener('submit', saveAddOnSettings);
    form.addEventListener('input', () => scheduleAddOnOverlayDraftPreview(form));
    form.addEventListener('change', () => { rememberAddOnSettingsDraft(form); updateAddOnFieldVisibility(form); scheduleAddOnOverlayDraftPreview(form); });
    form.querySelector('[data-overlay-editor-frame]')?.addEventListener('load', () => scheduleAddOnOverlayDraftPreview(form, true));
    form.querySelectorAll('[data-addon-sections]').forEach((button) => button.addEventListener('click', () => {
      const open = button.dataset.addonSections === 'expand';
      form.querySelectorAll('.addon-settings-section').forEach((section) => { section.open = open; });
    }));
    updateAddOnFieldVisibility(form);
    attachSceneCatalogPickers(form); attachObsSourcePickers(form);
    scheduleAddOnOverlayDraftPreview(form, true);
  });
  document.querySelectorAll('[data-scene-mapping-editor]').forEach(attachSceneMappingEditor);
  document.querySelectorAll('[data-row-list-editor]').forEach(attachRowListEditor);
  document.querySelectorAll('[data-streaming-effects]').forEach(attachStreamingEffectsPanel);
  document.querySelectorAll('[data-clip-video]').forEach(attachClipVideoPanel);
  scheduleStreamingAppWords(list);
  document.querySelectorAll('[data-inspect-addon-actions]').forEach((button) => button.addEventListener('click', runInspection));
  document.querySelectorAll('[data-addon-action-group]').forEach((select) => select.addEventListener('change', selectAddOnActionGroup));
  document.querySelectorAll('[data-add-addon-action]').forEach((button) => button.addEventListener('click', addAddOnActionDraft));
  document.querySelectorAll('[data-approve-recommended-addon-actions]').forEach((button) => button.addEventListener('click', approveRecommendedAddOnActions));
  document.querySelectorAll('[data-addon-action-grants]').forEach((panel) => {
    const step = panel.closest('details');
    if (step?.open) autoScanAddOnActions();
    step?.addEventListener('toggle', () => { if (step.open) autoScanAddOnActions(); });
  });
  document.querySelectorAll('[data-remove-addon-action]').forEach((button) => button.addEventListener('click', removeAddOnActionDraft));
  document.querySelectorAll('[data-save-addon-action-grants]').forEach((button) => button.addEventListener('click', saveAddOnActionGrants));
  document.querySelectorAll('[data-apply-addon-changes]').forEach((button) => button.addEventListener('click', () => restartStreamBridge(button)));
  document.querySelectorAll('[data-copy-addon-overlay]').forEach((button) => button.addEventListener('click', copyAddOnOverlayUrl));
  document.querySelectorAll('[data-card-placement]').forEach((select) => select.addEventListener('change', updateCardPlacementUrl));
  document.querySelectorAll('[data-preview-addon-overlay]').forEach((button) => button.addEventListener('click', previewAddOnOverlay));
  document.querySelectorAll('[data-hide-addon-overlay]').forEach((button) => button.addEventListener('click', hideAddOnOverlayPreview));
  document.querySelector('[data-addon-acceptance-form]')?.addEventListener('submit', saveAddOnAcceptance);
  bindPointsManager();
  document.querySelector('[data-viewer-admin-status]')?.addEventListener('click', refreshViewerFoundationStatus);
  document.querySelector('[data-viewer-admin-audit]')?.addEventListener('click', refreshViewerFoundationAudit);
  document.querySelector('[data-viewer-search-id-form]')?.addEventListener('submit', searchViewerFoundationId);
  document.querySelector('[data-viewer-search-account-form]')?.addEventListener('submit', searchViewerFoundationAccount);
  document.querySelector('[data-viewer-link-form]')?.addEventListener('submit', addViewerFoundationLink);
  document.querySelectorAll('[data-viewer-link-remove]').forEach((button) => button.addEventListener('click', removeViewerFoundationLink));
  document.querySelector('[data-viewer-export-form]')?.addEventListener('submit', exportViewerFoundationRecord);
  document.querySelector('[data-viewer-correction-form]')?.addEventListener('submit', correctViewerFoundationRecord);
  document.querySelector('[data-viewer-undo-form]')?.addEventListener('submit', undoViewerFoundationCorrection);
  document.querySelector('[data-viewer-delete-form]')?.addEventListener('submit', deleteViewerFoundationRecord);
  document.querySelector('[data-viewer-migration-preview]')?.addEventListener('click', previewViewerFoundationMigration);
  document.querySelector('[data-viewer-migration-apply]')?.addEventListener('click', applyViewerFoundationMigration);
  document.querySelector('[data-analytics-admin-status]')?.addEventListener('click', refreshCommunityAnalyticsStatus);
  document.querySelector('[data-analytics-export-form]')?.addEventListener('submit', exportCommunityAnalyticsRecord);
  document.querySelector('[data-analytics-delete-form]')?.addEventListener('submit', deleteCommunityAnalyticsRecord);
  document.querySelectorAll('[data-analytics-report]').forEach((button) => button.addEventListener('click', downloadCommunityAnalyticsReport));
  if (document.querySelector('[data-analytics-admin-output]')) void refreshCommunityAnalyticsStatus();
  document.querySelector('[data-quote-vault-add-form]')?.addEventListener('submit', addQuoteVaultQuote);
  document.querySelector('[data-quote-vault-refresh]')?.addEventListener('click', refreshQuoteVaultStatus);
  document.querySelector('[data-quote-vault-sync-import]')?.addEventListener('click', importQuoteVaultFromStreamerBot);
  document.querySelectorAll('[data-quote-vault-export]').forEach((button) => button.addEventListener('click', () => void exportQuoteVaultFile(button)));
  document.querySelector('[data-quote-vault-import-form]')?.addEventListener('submit', importQuoteVaultFile);
  if (document.querySelector('[data-quote-vault-output]')) void refreshQuoteVaultStatus();
  document.querySelector('[data-spotlight-admin-status]')?.addEventListener('click', refreshViewerSpotlightStatus);
  document.querySelector('[data-spotlight-stream-score]')?.addEventListener('click', showViewerSpotlightStreamScore);
  document.querySelector('[data-spotlight-display-form]')?.addEventListener('submit', displayViewerSpotlightCard);
  document.querySelector('[data-follower-pulse-status]')?.addEventListener('click', refreshFollowerPulseStatus);
  document.querySelector('[data-follower-pulse-reconcile]')?.addEventListener('click', reconcileFollowerPulse);
  if (document.querySelector('[data-follower-pulse-output]')) void refreshFollowerPulseStatus();
  document.querySelectorAll('[data-chat-guard-status]').forEach((button) => button.addEventListener('click', refreshChatGuardStatus));
  document.querySelector('[data-chat-guard-incident-filters]')?.addEventListener('submit', loadChatGuardIncidents);
  document.querySelector('[data-chat-guard-incidents-prev]')?.addEventListener('click', previousChatGuardIncidents);
  document.querySelector('[data-chat-guard-incidents-next]')?.addEventListener('click', nextChatGuardIncidents);
  document.querySelector('[data-chat-guard-report]')?.addEventListener('click', downloadChatGuardReport);
  document.querySelector('[data-chat-guard-trust-form]')?.addEventListener('submit', addChatGuardTrustedViewer);
  document.querySelectorAll('[data-chat-guard-trust-remove]').forEach((button) => button.addEventListener('click', removeChatGuardTrustedViewer));
  document.querySelector('[data-chat-guard-clear]')?.addEventListener('click', clearChatGuardObservations);
  document.querySelector('[data-chat-guard-test-form]')?.addEventListener('submit', testChatGuardRules);
  document.querySelector('[data-chat-guard-permit-form]')?.addEventListener('submit', createChatGuardPermit);
  document.querySelector('[data-chat-guard-clear-permits]')?.addEventListener('click', clearChatGuardPermits);
  document.querySelector('[data-chat-guard-review-form]')?.addEventListener('submit', reviewChatGuardIncident);
  document.querySelectorAll('[data-village-draw-operation]').forEach((button) => button.addEventListener('click', runVillageDrawOperation));
  document.querySelectorAll('[data-village-draw-open-panel]').forEach((button) => button.addEventListener('click', () => document.getElementById('open-control-panel')?.click()));
}

async function installOfficialAddOnUpdate(event) {
  const moduleId = event.currentTarget.dataset.installAddonUpdate;
  const version = event.currentTarget.dataset.installAddonVersion;
  if (!await confirmDialog(`Update ${moduleId} to ${version}? StreamBridge will verify the authenticated release, publisher, compatibility, checksums, and inner package before installing it. Saved settings and state are preserved. Restart StreamBridge after finishing your selected updates.`)) return;
  const button = event.currentTarget;
  const status = byId('addon-update-state');
  button.disabled = true;
  status.setAttribute('aria-busy', 'true');
  status.textContent = `Verifying and updating ${moduleId} to ${version}...`;
  try {
    const result = await api('/wizard/api/addons/updates/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ moduleId, version, approvedByCreator: true }),
    });
    markAddOnRestartRequired(result.moduleId);
    await loadAddOns();
    state.selectedAddOnId = result.moduleId;
    renderAddOns();
    activatePanel('addons');
    reportAddOnFeedback(`${result.moduleId} ${result.version} was verified and installed. Saved settings and state were preserved.${result.streamerBotImportRequired ? ` Re-import ${result.streamerBotImports.join(', ')} from ${result.streamerBotImportDirectory} in Streamer.bot so its actions match this extension.` : ''} Restart StreamBridge once after finishing all updates.`, 'success', button);
  } catch (error) {
    reportAddOnFeedback(`The update was not installed: ${error.message}`, 'error', button);
  } finally {
    status.removeAttribute('aria-busy');
    button.disabled = false;
  }
}

async function installAllCompatibleAddOnUpdates(event) {
  const updates = (state.addOnUpdates?.addOns || []).filter((entry) => entry.state === 'update-available' && entry.latestVersion);
  if (!updates.length) return;
  const summary = updates.map((entry) => `${entry.moduleId} -> ${entry.latestVersion}`).join('\n');
  if (!await confirmDialog(`Update these ${updates.length} compatible official extension(s)?\n\n${summary}\n\nEvery package will be independently authenticated and verified. Saved settings and state are preserved. StreamBridge will need one restart after the batch finishes.`)) return;
  const button = event.currentTarget;
  const status = byId('addon-update-state');
  button.disabled = true;
  status.setAttribute('aria-busy', 'true');
  const installed = [];
  const failed = [];
  try {
    for (const update of updates) {
      status.textContent = `Updating ${update.moduleId} to ${update.latestVersion} (${installed.length + failed.length + 1} of ${updates.length})...`;
      try {
        const result = await api('/wizard/api/addons/updates/install', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ moduleId: update.moduleId, version: update.latestVersion, approvedByCreator: true }),
        });
        installed.push(`${result.moduleId} ${result.version}${result.streamerBotImportRequired ? ' (Streamer.bot re-import staged)' : ''}`);
        markAddOnRestartRequired(result.moduleId);
      } catch (error) {
        failed.push(`${update.moduleId}: ${error.message}`);
      }
    }
    await loadAddOns();
    state.addOnUpdates = null;
    button.classList.add('hidden');
    const resultText = `${installed.length} extension(s) updated and verified.${installed.some((entry) => entry.includes('re-import staged')) ? ' Matching Streamer.bot imports were verified under data/addons/inbox/streamerbot; re-import those before testing.' : ''}${installed.length ? ' Restart StreamBridge once to activate them.' : ''}${failed.length ? ` ${failed.length} failed safely: ${failed.join(' | ')}` : ''}`;
    reportAddOnFeedback(resultText, failed.length ? 'error' : 'success', button);
  } finally {
    status.removeAttribute('aria-busy');
    button.disabled = false;
  }
}

function acceptanceOptions(selected) {
  const labels = { pending: 'Pending', passed: 'Passed', failed: 'Failed', 'not-required': 'Not required' };
  return Object.entries(labels).map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
}

function renderAddOnAcceptance(addOn, verificationStep = 4) {
  const entry = state.addOnAcceptance?.[addOn.moduleId] || { offlineStatus: 'pending', providerStatus: 'pending', evidence: '', updatedAt: '' };
  const updated = entry.updatedAt ? `Last updated ${new Date(entry.updatedAt).toLocaleString()}.` : 'No acceptance result has been recorded on this installation.';
  return `<details class="form-section addon-step" data-disclosure-key="${safe(`addon:${addOn.moduleId}:acceptance`)}"><summary><span><span class="step-number">${verificationStep}</span><strong>Record verification</strong><small>Keep simulated tests separate from a genuine provider result.</small></span></summary><div class="addon-step-body"><p class="notice">Tests can only pass Offline/manual. Mark Provider as Passed only after the real service confirms it.</p><form class="addon-settings-grid" data-addon-acceptance-form="${safe(addOn.moduleId)}"><label>Offline/manual status<select name="offlineStatus">${acceptanceOptions(entry.offlineStatus)}</select></label><label>Genuine provider status<select name="providerStatus">${acceptanceOptions(entry.providerStatus)}</select></label><label class="full-row">Evidence note<textarea name="evidence" rows="3" maxlength="500" placeholder="Date, app/provider build, exact test, and observed result. Never paste secrets or viewer IDs.">${safe(entry.evidence || '')}</textarea><small>${safe(updated)} URLs, tokens, passwords, and webhook secrets are rejected. Do not enter raw viewer identifiers.</small></label><label class="check full-row"><input name="approved" type="checkbox" required> I confirm this status accurately distinguishes simulation from a genuine provider result.</label><div class="button-row full-row"><button type="submit">Save Status</button><a href="https://github.com/surakage/THSV-StreamBridge-Releases/blob/main/docs/live-test-checklist.md" target="_blank" rel="noreferrer noopener">Open testing guide</a></div></form></div></details>`;
}

async function saveAddOnAcceptance(event) {
  event.preventDefault(); const form = event.currentTarget; const id = form.dataset.addonAcceptanceForm;
  if (!form.checkValidity()) return form.reportValidity();
  try {
    const result = await api(`/wizard/api/addons/${encodeURIComponent(id)}/acceptance`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ offlineStatus: form.elements.offlineStatus.value, providerStatus: form.elements.providerStatus.value, evidence: form.elements.evidence.value.trim(), approvedByCreator: true }) });
    state.addOnAcceptance[id] = result; renderAddOns(); byId('addon-state').textContent = `Acceptance status saved for ${id}.`;
  } catch (error) { byId('addon-state').textContent = error.message; }
}

function viewerAdminOutput(value) {
  const output = document.querySelector('[data-viewer-admin-output]');
  if (output) output.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function viewerFoundationAdmin(request) {
  const result = await api('/wizard/api/viewer-foundation/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  viewerAdminOutput(result); return result;
}

async function refreshViewerFoundationStatus() {
  try { await viewerFoundationAdmin({ operation: 'status' }); } catch (error) { viewerAdminOutput(error.message); }
}

async function refreshViewerFoundationAudit() {
  try { await viewerFoundationAdmin({ operation: 'audit', limit: 25 }); } catch (error) { viewerAdminOutput(error.message); }
}

async function searchViewerFoundationId(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await viewerFoundationAdmin({ operation: 'search', viewerId: form.elements.viewerId.value.trim() }); } catch (error) { viewerAdminOutput(error.message); }
}

async function searchViewerFoundationAccount(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await viewerFoundationAdmin({ operation: 'search', platform: form.elements.platform.value, userId: form.elements.userId.value.trim() }); } catch (error) { viewerAdminOutput(error.message); }
}

function viewerFoundationAddOn() {
  return state.viewerFoundation || state.addOns.find((candidate) => candidate.moduleId === 'thsv.viewer-foundation');
}

async function saveViewerFoundationLinks(nextLinks, auditRequest) {
  const addOn = viewerFoundationAddOn();
  if (!addOn) throw new Error('Viewer Foundation is not installed.');
  const previousSettings = { ...addOn.settings, accountLinks: [...(addOn.settings?.accountLinks || [])] };
  const nextSettings = { ...addOn.settings, accountLinks: nextLinks };
  await api('/wizard/api/viewer-foundation/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(nextSettings) });
  try {
    await viewerFoundationAdmin(auditRequest);
  } catch (error) {
    try {
      await api('/wizard/api/viewer-foundation/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(previousSettings) });
    } catch (rollbackError) {
      throw new Error(`The link audit failed and the previous settings could not be restored. Do not restart StreamBridge; review Viewer Foundation links now. Audit: ${error.message} Rollback: ${rollbackError.message}`);
    }
    throw new Error(`The link audit failed, so the settings change was rolled back: ${error.message}`);
  }
  await loadViewerFoundation();
  byId('viewer-foundation-state').textContent = 'Verified account links were saved and audited. Restart StreamBridge to apply the new identity mapping.';
}

async function addViewerFoundationLink(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const viewerId = form.elements.viewerId.value.trim(); const platform = form.elements.platform.value; const userId = form.elements.userId.value.trim();
  if (/^(?:twitch|youtube|kick|tiktok|facebook)-[a-f0-9]{24}$/u.test(viewerId)) { viewerAdminOutput('Generated platform-scoped IDs cannot become shared link IDs. Choose a short creator-defined ID such as alex.'); return; }
  const link = `${viewerId}|${platform}|${userId}`;
  const existing = [...(viewerFoundationAddOn()?.settings?.accountLinks || [])];
  if (existing.includes(link)) { viewerAdminOutput('That exact account link already exists.'); return; }
  if (existing.some((value) => { const parts = String(value).split('|'); return parts[1] === platform && parts[2] === userId && parts[0] !== viewerId; })) { viewerAdminOutput('That stable platform account is already assigned to another Viewer Foundation ID.'); return; }
  if (existing.length >= 100) { viewerAdminOutput('Viewer Foundation supports at most 100 explicit account links.'); return; }
  if (!await confirmDialog(`Link ${platform} stable account ${userId} to ${viewerId}? Verify ownership before continuing.`)) return;
  try { await saveViewerFoundationLinks([...existing, link], { operation: 'link-audit', linkAction: 'add', viewerId, platform, userId, reason: form.elements.reason.value.trim(), approvedByCreator: true }); }
  catch (error) { viewerAdminOutput(error.message); }
}

async function removeViewerFoundationLink(event) {
  const link = event.currentTarget.dataset.viewerLinkRemove; const parts = String(link || '').split('|');
  if (parts.length !== 3) return;
  const [viewerId, platform, userId] = parts;
  if (!await confirmDialog(`Remove the ${platform} stable account link from ${viewerId}? The viewer may receive a separate platform-scoped identity after restart.`)) return;
  const existing = [...(viewerFoundationAddOn()?.settings?.accountLinks || [])];
  try { await saveViewerFoundationLinks(existing.filter((value) => value !== link), { operation: 'link-audit', linkAction: 'remove', viewerId, platform, userId, reason: 'Creator removed a verified account link', approvedByCreator: true }); }
  catch (error) { viewerAdminOutput(error.message); }
}

async function exportViewerFoundationRecord(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await viewerFoundationAdmin({ operation: 'export', viewerId: form.elements.viewerId.value.trim() }); } catch (error) { viewerAdminOutput(error.message); }
}

async function correctViewerFoundationRecord(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const adjustment = form.elements.adjustment.value; const viewerId = form.elements.viewerId.value.trim();
  if (!await confirmDialog(`Apply the ${adjustment} point correction to ${viewerId}? This changes live private progression state.`)) return;
  const request = { operation: 'correct', viewerId, adjustment, reason: form.elements.reason.value.trim(), approvedByCreator: true };
  if (adjustment !== 'reset') request.amount = Number(form.elements.amount.value);
  try { await viewerFoundationAdmin(request); } catch (error) { viewerAdminOutput(error.message); }
}

async function undoViewerFoundationCorrection(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const auditId = form.elements.auditId.value.trim();
  if (!await confirmDialog(`Undo correction ${auditId}? This succeeds only when no newer point activity changed the balance.`)) return;
  try { await viewerFoundationAdmin({ operation: 'undo-correction', auditId, reason: form.elements.reason.value.trim(), approvedByCreator: true }); form.reset(); }
  catch (error) { viewerAdminOutput(error.message); }
}

async function deleteViewerFoundationRecord(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const viewerId = form.elements.viewerId.value.trim();
  if (!await confirmDialog(`Permanently delete Viewer Foundation record ${viewerId}? This cannot be undone.`)) return;
  try {
    const result = await viewerFoundationAdmin({ operation: 'delete', viewerId, approvedByCreator: true });
    if (result.accountLinksRequireRemoval) viewerAdminOutput(`${JSON.stringify(result, null, 2)}\n\nRemove this viewer's entries from Explicit account links, save settings, and restart StreamBridge to complete link-data removal.`);
    form.reset();
  } catch (error) { viewerAdminOutput(error.message); }
}

let viewerMigrationPreview;

function viewerMigrationOutput(value) {
  const output = document.querySelector('[data-viewer-migration-output]');
  if (output) output.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function previewViewerFoundationMigration() {
  const apply = document.querySelector('[data-viewer-migration-apply]');
  if (apply) apply.disabled = true;
  viewerMigrationPreview = undefined;
  try {
    const result = await api('/wizard/api/viewer-foundation/migration');
    if (!result.found) {
      viewerMigrationOutput(`No preserved legacy state was found at ${result.source}.`);
      return;
    }
    viewerMigrationPreview = result;
    if (apply) apply.disabled = result.records.length === 0;
    viewerMigrationOutput({ source: result.source, digest: result.digest, recordCount: result.records.length, rejectedRecords: result.rejectedRecords, totalPoints: result.totalPoints, exactRecords: result.records });
  } catch (error) { viewerMigrationOutput(error.message); }
}

async function applyViewerFoundationMigration() {
  if (!viewerMigrationPreview?.digest || !viewerMigrationPreview.records?.length) return viewerMigrationOutput('Preview the legacy state before importing it.');
  if (!await confirmDialog(`Import the exact ${viewerMigrationPreview.records.length} previewed record(s) with ${viewerMigrationPreview.totalPoints} total points? Existing viewers keep the higher point total.`)) return;
  try {
    const result = await api('/wizard/api/viewer-foundation/migration', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ migrationDigest: viewerMigrationPreview.digest, approvedByCreator: true }) });
    viewerMigrationPreview = undefined;
    const apply = document.querySelector('[data-viewer-migration-apply]'); if (apply) apply.disabled = true;
    viewerMigrationOutput(result);
  } catch (error) { viewerMigrationOutput(error.message); }
}

function analyticsAdminOutput(value) {
  const output = document.querySelector('[data-analytics-admin-output]');
  if (!output) return;
  if (value && typeof value === 'object' && value.operation === 'status') {
    const current = value.current;
    const counters = current?.counters || {};
    const counterLabels = { messages: 'Chat messages', commands: 'Commands used', follows: 'New followers', subscriptions: 'Subscriptions', memberships: 'Memberships', giftSubscriptions: 'Gift subscriptions', gifts: 'Platform gifts', cheers: 'Cheers / Bits', superChats: 'Super Chats', raids: 'Raids', rewardRedemptions: 'Reward redemptions' };
    const counterCards = Object.entries(counterLabels).map(([key, label]) => `<article class="analytics-counter"><span>${safe(label)}</span><strong>${safe(Number(counters[key] || 0).toLocaleString())}</strong></article>`).join('');
    const platformList = Array.isArray(current?.livePlatforms) ? current.livePlatforms : [];
    const platformChips = platformList.length > 0 ? platformList.map((platform) => `<span class="analytics-platform">${safe(addOnOptionLabel(platform))}</span>`).join('') : '<span class="analytics-platform analytics-platform-muted">No live platform detected</span>';
    const messageCount = Number(counters.messages || 0); const commandCount = Number(counters.commands || 0);
    const communityActions = Object.entries(counters).filter(([key]) => key !== 'messages' && key !== 'commands').reduce((total, [, count]) => total + Number(count || 0), 0);
    const recent = Array.isArray(value.recentSessions) ? value.recentSessions.slice().reverse().slice(0, 4) : [];
    const recentSessions = recent.length === 0 ? '<p class="analytics-empty">A summary appears after your next stream.</p>' : `<div class="analytics-session-list">${recent.map((session) => { const total = Object.values(session.counters || {}).reduce((sum, count) => sum + Number(count || 0), 0); return `<article class="analytics-session"><div><strong>${safe(new Date(session.startedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }))}</strong><small>${safe(new Date(session.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))} · ${safe(session.approximate ? 'Estimated' : 'Confirmed')}</small></div><dl><div><dt>Viewers</dt><dd>${safe(Number(session.uniqueViewers || 0).toLocaleString())}</dd></div><div><dt>Activity</dt><dd>${safe(total.toLocaleString())}</dd></div><div><dt>Length</dt><dd>${safe(formatAnalyticsDuration(session.startedAt, session.endedAt))}</dd></div></dl></article>`; }).join('')}</div>`;
    const scoreLine = value.engagementScoreEnabled ? `<span>Participation score: <strong>On</strong> · ${safe(value.scoreSeason || 'Current month')} · ${safe(Number(value.rankCohortSize || 0).toLocaleString())} ranked viewers</span>` : '<span>Participation score is off</span>';
    output.innerHTML = `<section class="analytics-now ${current ? 'is-live' : 'is-idle'}"><div><span class="analytics-live-state">${current ? 'Live now' : 'Between streams'}</span><h4>${current ? 'Current community activity' : 'Ready for the next stream'}</h4><p>${safe(current?.approximate ? 'Activity was detected without a live-start signal.' : current ? `Counting since ${new Date(current.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Counts begin automatically when an enabled platform goes live.')}</p></div><div class="analytics-platforms">${platformChips}</div></section><div class="analytics-key-metrics"><article><span>Viewers now</span><strong>${safe(Number(current?.uniqueViewers || 0).toLocaleString())}</strong><small>Unique local identities</small></article><article><span>Chat activity</span><strong>${safe((messageCount + commandCount).toLocaleString())}</strong><small>${safe(messageCount.toLocaleString())} messages · ${safe(commandCount.toLocaleString())} commands</small></article><article><span>Community actions</span><strong>${safe(communityActions.toLocaleString())}</strong><small>Follows, support, raids, and rewards</small></article></div><details class="analytics-panel analytics-details"><summary><span><strong>All activity counters</strong><small>Open for the full platform event breakdown.</small></span></summary><div class="analytics-counter-grid">${counterCards}</div></details><section class="analytics-panel analytics-recent"><div class="analytics-panel-heading"><div><h4>Recent streams</h4><p>The latest four completed local summaries.</p></div></div>${recentSessions}</section><footer class="analytics-footnote"><span>${safe(Number(value.trackedViewerCount || 0).toLocaleString())} tracked viewers · ${safe(Number(value.retainedSessionCount || 0).toLocaleString())} retained streams</span>${scoreLine}</footer>`;
    return;
  }
  if (typeof value === 'string') output.innerHTML = `<p class="notice">${safe(value)}</p>`;
  else output.innerHTML = `<details class="analytics-record-preview" open><summary>Privacy-safe record details</summary><pre class="diagnostic">${safe(JSON.stringify(value, null, 2))}</pre></details>`;
}

function formatAnalyticsDuration(startedAt, endedAt) {
  const duration = Math.max(0, Number(endedAt || 0) - Number(startedAt || 0));
  const minutes = Math.floor(duration / 60000); const hours = Math.floor(minutes / 60); const remainder = minutes % 60;
  return hours > 0 ? `${hours}h ${remainder}m` : `${minutes}m`;
}

async function communityAnalyticsAdmin(request) {
  const result = await api('/wizard/api/community-analytics/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  analyticsAdminOutput(result); return result;
}

async function refreshCommunityAnalyticsStatus() {
  try { await communityAnalyticsAdmin({ operation: 'status' }); } catch (error) { analyticsAdminOutput(error.message); }
}

async function exportCommunityAnalyticsRecord(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await communityAnalyticsAdmin({ operation: 'export', viewerId: form.elements.viewerId.value.trim() }); } catch (error) { analyticsAdminOutput(error.message); }
}

async function deleteCommunityAnalyticsRecord(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const viewerId = form.elements.viewerId.value.trim();
  if (!await confirmDialog(`Permanently delete Community Analytics record ${viewerId}? Completed aggregate session totals will remain because they contain no viewer identity.`)) return;
  try { await communityAnalyticsAdmin({ operation: 'delete', viewerId, approvedByCreator: true }); form.reset(); } catch (error) { analyticsAdminOutput(error.message); }
}

async function downloadCommunityAnalyticsReport(event) {
  const reportKind = event.currentTarget.dataset.analyticsReport;
  try {
    const result = await api('/wizard/api/community-analytics/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'report', reportKind }) });
    const blob = new Blob([result.content], { type: `${result.mimeType};charset=utf-8` }); const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = result.filename; link.click(); URL.revokeObjectURL(url);
    analyticsAdminOutput(`Downloaded ${result.filename}. The file contains local, pseudonymous observations only.`);
  } catch (error) { analyticsAdminOutput(error.message); }
}

const quoteVaultView = { data: null, error: '', tab: 'approved', query: '', platform: 'all', sort: 'newest', page: 1, pageSize: 12, editingId: 0, searchTimer: 0 };

function quoteVaultCompactRow(quote, kind) {
  const date = quote.approvedAt || quote.submittedAt || quote.deletedAt;
  const edit = kind === 'deleted' ? '' : `<button type="button" class="ghost compact" data-quote-vault-edit="${safe(quote.id)}">Edit</button>`;
  const action = kind === 'pending'
    ? `<button type="button" class="compact" data-quote-vault-action="approve" data-quote-id="${safe(quote.id)}">Approve</button><button type="button" class="danger compact" data-quote-vault-action="delete" data-quote-id="${safe(quote.id)}">Delete</button>`
    : kind === 'deleted'
      ? `<button type="button" class="compact" data-quote-vault-action="restore" data-quote-id="${safe(quote.id)}">Restore</button>`
      : `<button type="button" class="danger compact" data-quote-vault-action="delete" data-quote-id="${safe(quote.id)}">Delete</button>`;
  const native = quote.streamerBotQuoteId ? ` · Streamer.bot #${safe(quote.streamerBotQuoteId)}` : '';
  const game = quote.gameName ? ` · ${safe(quote.gameName)}` : '';
  return `<article class="quote-vault-row" data-quote-vault-row="${safe(quote.id)}"><div class="quote-vault-row-id">#${safe(quote.id)}</div><div class="quote-vault-row-copy"><div class="quote-vault-row-heading"><strong>${safe(quote.quotedName)}</strong><span class="quote-vault-platform">${safe(addOnOptionLabel(quote.sourcePlatform))}</span></div><p>${safe(quote.text)}</p><small>${kind === 'deleted' ? 'Removed' : kind === 'pending' ? 'Submitted' : 'Added'} ${safe(date ? new Date(date).toLocaleString() : 'recently')} · ${safe(quote.submittedBy || 'Viewer')}${game}${native}</small></div><div class="quote-vault-row-actions">${edit}${action}</div></article>`;
}

function quoteVaultEditor(quote) {
  if (!quote || quote.status === 'deleted') return '';
  return `<form class="quote-vault-editor" data-quote-vault-edit-form><input type="hidden" name="quoteId" value="${safe(quote.id)}"><div class="quote-vault-editor-heading"><strong>Editing quote #${safe(quote.id)}</strong><button type="button" class="ghost compact" data-quote-vault-edit-cancel>Cancel</button></div><div class="addon-settings-grid"><label>Quoted person<input name="quotedName" required maxlength="100" value="${safe(quote.quotedName)}"></label><label class="full-row">Quote text<textarea name="text" required maxlength="400" rows="3">${safe(quote.text)}</textarea></label></div><div class="button-row"><button type="submit">Save changes</button></div></form>`;
}

function quoteVaultFilteredRows() {
  const value = quoteVaultView.data;
  if (!value) return [];
  const source = quoteVaultView.tab === 'pending' ? value.pending : quoteVaultView.tab === 'deleted' ? value.deleted : value.approved;
  const query = quoteVaultView.query.trim().toLocaleLowerCase('en-US');
  const rows = source.filter((quote) => {
    if (quoteVaultView.platform !== 'all' && quote.sourcePlatform !== quoteVaultView.platform) return false;
    if (!query) return true;
    return [quote.id, quote.quotedName, quote.text, quote.submittedBy, quote.sourcePlatform, quote.gameName, quote.streamerBotQuoteId].some((item) => String(item || '').toLocaleLowerCase('en-US').includes(query));
  });
  rows.sort((left, right) => quoteVaultView.sort === 'oldest' ? left.id - right.id : quoteVaultView.sort === 'name' ? String(left.quotedName).localeCompare(String(right.quotedName), undefined, { sensitivity: 'base' }) : right.id - left.id);
  return rows;
}

function renderQuoteVaultLibrary() {
  const output = document.querySelector('[data-quote-vault-output]');
  if (!output) return;
  const value = quoteVaultView.data;
  if (!value || typeof value !== 'object' || !value.counts) { output.innerHTML = `<p class="notice">${safe(String(value || 'Quote Vault is unavailable.'))}</p>`; return; }
  const pending = Array.isArray(value.pending) ? value.pending : [];
  const approved = Array.isArray(value.approved) ? value.approved : [];
  const deleted = Array.isArray(value.deleted) ? value.deleted : [];
  const rows = quoteVaultFilteredRows();
  const pages = Math.max(1, Math.ceil(rows.length / quoteVaultView.pageSize));
  quoteVaultView.page = Math.min(Math.max(1, quoteVaultView.page), pages);
  const start = (quoteVaultView.page - 1) * quoteVaultView.pageSize;
  const visible = rows.slice(start, start + quoteVaultView.pageSize);
  const activeSource = quoteVaultView.tab === 'pending' ? pending : quoteVaultView.tab === 'deleted' ? deleted : approved;
  const editorQuote = [...pending, ...approved].find((quote) => quote.id === quoteVaultView.editingId);
  const empty = activeSource.length === 0 ? (quoteVaultView.tab === 'pending' ? 'No viewer quotes are waiting for approval.' : quoteVaultView.tab === 'deleted' ? 'Recoverable trash is empty.' : 'No approved quotes yet. Add one above or let viewers submit one.') : 'No quotes match the current search and platform filters.';
  const range = rows.length ? `${start + 1}–${Math.min(start + quoteVaultView.pageSize, rows.length)} of ${rows.length}` : '0 results';
  output.innerHTML = `<div class="quote-vault-counts" role="tablist" aria-label="Quote library sections"><button type="button" role="tab" aria-selected="${quoteVaultView.tab === 'pending'}" data-quote-vault-tab="pending"><span>Needs review</span><strong>${safe(value.counts.pending || 0)}</strong><small>Viewer submissions</small></button><button type="button" role="tab" aria-selected="${quoteVaultView.tab === 'approved'}" data-quote-vault-tab="approved"><span>Approved</span><strong>${safe(value.counts.approved || 0)}</strong><small>of ${safe(value.capacity?.approved || 0)}</small></button><button type="button" role="tab" aria-selected="${quoteVaultView.tab === 'deleted'}" data-quote-vault-tab="deleted"><span>Recoverable</span><strong>${safe(value.counts.recoverable || 0)}</strong><small>Recently removed</small></button></div><div class="quote-vault-toolbar"><label class="quote-vault-search">Search quotes<input type="search" data-quote-vault-search value="${safe(quoteVaultView.query)}" placeholder="Person, text, ID, or submitter"></label><label>Platform<select data-quote-vault-platform><option value="all">All platforms</option>${['twitch', 'youtube', 'kick', 'tiktok'].map((platform) => `<option value="${platform}"${quoteVaultView.platform === platform ? ' selected' : ''}>${safe(addOnOptionLabel(platform))}</option>`).join('')}</select></label><label>Sort<select data-quote-vault-sort><option value="newest"${quoteVaultView.sort === 'newest' ? ' selected' : ''}>Newest first</option><option value="oldest"${quoteVaultView.sort === 'oldest' ? ' selected' : ''}>Oldest first</option><option value="name"${quoteVaultView.sort === 'name' ? ' selected' : ''}>Quoted person</option></select></label><label>Per page<select data-quote-vault-page-size>${[12, 25, 50].map((size) => `<option value="${size}"${quoteVaultView.pageSize === size ? ' selected' : ''}>${size}</option>`).join('')}</select></label></div>${quoteVaultView.error ? `<p class="notice quote-vault-error" role="alert">${safe(quoteVaultView.error)}</p>` : ''}${quoteVaultEditor(editorQuote)}<section class="quote-vault-section" role="tabpanel"><div class="quote-vault-section-heading"><div><h4>${quoteVaultView.tab === 'pending' ? 'Needs review' : quoteVaultView.tab === 'deleted' ? 'Recoverable trash' : 'Approved library'}</h4><small>${safe(range)}</small></div>${quoteVaultView.query || quoteVaultView.platform !== 'all' ? '<button type="button" class="ghost compact" data-quote-vault-clear>Clear filters</button>' : ''}</div>${visible.length ? `<div class="quote-vault-list">${visible.map((quote) => quoteVaultCompactRow(quote, quoteVaultView.tab)).join('')}</div>` : `<p class="notice">${safe(empty)}</p>`}<nav class="quote-vault-pagination" aria-label="Quote pages"><button type="button" class="ghost compact" data-quote-vault-page="previous"${quoteVaultView.page <= 1 ? ' disabled' : ''}>Previous</button><span>Page ${safe(quoteVaultView.page)} of ${safe(pages)}</span><button type="button" class="ghost compact" data-quote-vault-page="next"${quoteVaultView.page >= pages ? ' disabled' : ''}>Next</button></nav></section>`;
  output.querySelectorAll('[data-quote-vault-edit-form]').forEach((form) => form.addEventListener('submit', editQuoteVaultQuote));
  output.querySelectorAll('[data-quote-vault-action]').forEach((button) => button.addEventListener('click', runQuoteVaultAction));
  output.querySelectorAll('[data-quote-vault-tab]').forEach((button) => button.addEventListener('click', () => { quoteVaultView.tab = button.dataset.quoteVaultTab; quoteVaultView.page = 1; quoteVaultView.editingId = 0; renderQuoteVaultLibrary(); }));
  output.querySelectorAll('[data-quote-vault-edit]').forEach((button) => button.addEventListener('click', () => { quoteVaultView.editingId = Number(button.dataset.quoteVaultEdit); renderQuoteVaultLibrary(); output.querySelector('[data-quote-vault-edit-form] input[name="quotedName"]')?.focus(); }));
  output.querySelector('[data-quote-vault-edit-cancel]')?.addEventListener('click', () => { quoteVaultView.editingId = 0; renderQuoteVaultLibrary(); });
  output.querySelector('[data-quote-vault-clear]')?.addEventListener('click', () => { quoteVaultView.query = ''; quoteVaultView.platform = 'all'; quoteVaultView.page = 1; renderQuoteVaultLibrary(); });
  output.querySelector('[data-quote-vault-search]')?.addEventListener('input', (event) => { quoteVaultView.query = event.currentTarget.value; quoteVaultView.page = 1; clearTimeout(quoteVaultView.searchTimer); quoteVaultView.searchTimer = setTimeout(() => { renderQuoteVaultLibrary(); const search = output.querySelector('[data-quote-vault-search]'); search?.focus(); if (search) search.setSelectionRange(search.value.length, search.value.length); }, 120); });
  output.querySelector('[data-quote-vault-platform]')?.addEventListener('change', (event) => { quoteVaultView.platform = event.currentTarget.value; quoteVaultView.page = 1; renderQuoteVaultLibrary(); });
  output.querySelector('[data-quote-vault-sort]')?.addEventListener('change', (event) => { quoteVaultView.sort = event.currentTarget.value; quoteVaultView.page = 1; renderQuoteVaultLibrary(); });
  output.querySelector('[data-quote-vault-page-size]')?.addEventListener('change', (event) => { quoteVaultView.pageSize = Number(event.currentTarget.value) || 12; quoteVaultView.page = 1; renderQuoteVaultLibrary(); });
  output.querySelectorAll('[data-quote-vault-page]').forEach((button) => button.addEventListener('click', () => { quoteVaultView.page += button.dataset.quoteVaultPage === 'next' ? 1 : -1; renderQuoteVaultLibrary(); output.querySelector('.quote-vault-section-heading')?.scrollIntoView({ block: 'nearest' }); }));
  const syncStatus = document.querySelector('[data-quote-vault-sync-status]');
  if (syncStatus && value.streamerBotSync) syncStatus.textContent = value.streamerBotSync.enabled ? `${value.streamerBotSync.mirrored || 0} approved quote(s) currently map to Streamer.bot native IDs.` : 'Synchronization is disabled. Enable it in Quote Vault settings before importing or mirroring.';
}

function quoteVaultOutput(value) {
  if (value && typeof value === 'object' && value.counts) { quoteVaultView.data = value; quoteVaultView.error = ''; }
  else quoteVaultView.error = String(value || 'Quote Vault is unavailable.');
  renderQuoteVaultLibrary();
}

async function quoteVaultAdmin(request) {
  const result = await api('/wizard/api/quote-vault/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  quoteVaultOutput(result);
  return result;
}

async function refreshQuoteVaultStatus() {
  try { await quoteVaultAdmin({ operation: 'status' }); } catch (error) { quoteVaultOutput(error.message); }
}

function quoteFileStatus(message) { const node = document.querySelector('[data-quote-vault-file-status]'); if (node) node.textContent = message; }
async function exportQuoteVaultFile(button) {
  const format = button.dataset.quoteVaultExport; button.disabled = true;
  try {
    const result = await quoteVaultAdmin({ operation: 'status' });
    const quotes = [...(result.approved || [])].sort((left, right) => left.id - right.id).map((quote) => ({ id: quote.id, text: quote.text, quotedName: quote.quotedName, sourcePlatform: quote.sourcePlatform, ...(quote.gameName ? { gameName: quote.gameName } : {}), submittedAt: quote.submittedAt }));
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') saveFile(`streambridge-quotes-${stamp}.json`, `${JSON.stringify({ format: 'thsv-streambridge-quotes', version: 1, exportedAt: new Date().toISOString(), quotes }, null, 2)}\n`, 'application/json');
    else saveFile(`streambridge-quotes-${stamp}.csv`, `${['id', 'quote', 'name', 'platform', 'game', 'date'].join(',')}\r\n${quotes.map((quote) => [quote.id, quote.text, quote.quotedName, quote.sourcePlatform, quote.gameName, quote.submittedAt].map(csvCell).join(',')).join('\r\n')}\r\n`, 'text/csv');
    quoteFileStatus(`Exported ${String(quotes.length)} quote${quotes.length === 1 ? '' : 's'}.`);
  } catch (error) { quoteFileStatus(error.message); } finally { button.disabled = false; }
}
// Reads a Quote Vault export, a spreadsheet (quote/text and name/author columns) or a plain list of quotes.
function quoteRowsFrom(text, fileName) {
  const trimmed = text.replace(/^\uFEFF/u, '').trim();
  const pick = (item) => {
    if (!item || typeof item !== 'object') return undefined;
    const lower = Object.fromEntries(Object.entries(item).map(([key, value]) => [key.toLowerCase().replace(/[^a-z]/gu, ''), value]));
    const quote = String(lower.quote ?? lower.text ?? lower.quotetext ?? lower.message ?? '').trim();
    const quotedName = String(lower.quotedname ?? lower.name ?? lower.author ?? lower.user ?? lower.username ?? lower.by ?? '').trim().replace(/^@/u, '');
    if (!quote) return undefined;
    const platform = String(lower.sourceplatform ?? lower.platform ?? '').trim().toLowerCase();
    const date = String(lower.submittedat ?? lower.date ?? lower.created ?? lower.createdat ?? '').trim();
    const game = String(lower.gamename ?? lower.game ?? lower.category ?? '').trim();
    return { text: quote.slice(0, 1000), quotedName: (quotedName || 'Unknown').slice(0, 200), ...(['twitch', 'youtube', 'kick', 'tiktok'].includes(platform) ? { sourcePlatform: platform } : {}), ...(date && !Number.isNaN(Date.parse(date)) ? { submittedAt: new Date(Date.parse(date)).toISOString() } : {}), ...(game ? { gameName: game.slice(0, 200) } : {}) };
  };
  if (/\.json$/iu.test(fileName) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : Array.isArray(data.quotes) ? data.quotes : Array.isArray(data.approved) ? data.approved : [];
    return list.map((item) => typeof item === 'string' ? pick({ quote: item }) : pick(item)).filter(Boolean);
  }
  const table = parseCsv(trimmed); if (!table.length) return [];
  const header = table[0].map((value) => value.toLowerCase().replace(/[^a-z]/gu, ''));
  if (!header.some((value) => ['quote', 'text', 'quotetext', 'message'].includes(value))) return table.map((cells) => pick({ quote: cells[0], name: cells[1] })).filter(Boolean);
  return table.slice(1).map((cells) => pick(Object.fromEntries(header.map((key, index) => [key, cells[index]])))).filter(Boolean);
}
async function importQuoteVaultFile(event) {
  event.preventDefault(); const form = event.currentTarget; const file = form.elements.file.files?.[0]; if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('That file is too big.');
    const quotes = quoteRowsFrom(await file.text(), file.name);
    if (!quotes.length) throw new Error('No quotes were found in that file.');
    if (quotes.length > 300) throw new Error(`That file has ${String(quotes.length)} quotes. Import up to 300 at a time.`);
    if (!await confirmDialog(`Add ${String(quotes.length)} quote${quotes.length === 1 ? '' : 's'} from ${file.name} to the library? Quotes you already have are skipped.`)) return;
    const result = await quoteVaultAdmin({ operation: 'import', quotes, approvedByCreator: true });
    const parts = [`Added ${String(result.imported)}`];
    if (result.duplicates) parts.push(`${String(result.duplicates)} already in the library`);
    if (result.skipped) parts.push(`${String(result.skipped)} skipped${result.skippedExamples?.length ? ` (${result.skippedExamples.map((item) => item.reason).filter((reason, index, list) => list.indexOf(reason) === index).join(', ')})` : ''}`);
    if (result.full) parts.push(`${String(result.full)} did not fit because the library is full`);
    quoteFileStatus(`${parts.join(' · ')}.`); form.reset();
  } catch (error) { quoteFileStatus(error.message); }
}

async function importQuoteVaultFromStreamerBot() {
  if (!await confirmDialog('Import compatible Streamer.bot native quotes into Quote Vault? Existing quotes remain in Streamer.bot and duplicates are linked instead of copied twice.')) return;
  try {
    await quoteVaultAdmin({ operation: 'sync-import', approvedByCreator: true });
    const status = document.querySelector('[data-quote-vault-sync-status]');
    if (status) status.textContent = 'Import requested. Refresh the library in a moment after Streamer.bot returns the native quote list.';
    setTimeout(() => void refreshQuoteVaultStatus(), 1200);
  } catch (error) { quoteVaultOutput(error.message); }
}

async function addQuoteVaultQuote(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try {
    quoteVaultView.tab = 'approved'; quoteVaultView.page = 1; quoteVaultView.sort = 'newest';
    await quoteVaultAdmin({ operation: 'add', quotedName: form.elements.quotedName.value.trim(), text: form.elements.text.value.trim(), sourcePlatform: form.elements.sourcePlatform.value, approvedByCreator: true });
    form.reset();
  } catch (error) { quoteVaultOutput(error.message); }
}

async function editQuoteVaultQuote(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { quoteVaultView.editingId = 0; await quoteVaultAdmin({ operation: 'edit', quoteId: Number(form.elements.quoteId.value), quotedName: form.elements.quotedName.value.trim(), text: form.elements.text.value.trim(), approvedByCreator: true }); }
  catch (error) { quoteVaultOutput(error.message); }
}

async function runQuoteVaultAction(event) {
  const operation = event.currentTarget.dataset.quoteVaultAction;
  const quoteId = Number(event.currentTarget.dataset.quoteId);
  if (operation === 'delete' && !await confirmDialog(`Move quote #${quoteId} to recoverable trash?`)) return;
  try { await quoteVaultAdmin({ operation, quoteId, approvedByCreator: true }); }
  catch (error) { quoteVaultOutput(error.message); }
}

function spotlightAdminOutput(value) {
  const output = document.querySelector('[data-spotlight-admin-output]');
  if (output) output.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function viewerSpotlightAdmin(request) {
  const result = await api('/wizard/api/viewer-spotlight/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  spotlightAdminOutput(result); return result;
}

async function refreshViewerSpotlightStatus() {
  try { await viewerSpotlightAdmin({ operation: 'status' }); } catch (error) { spotlightAdminOutput(error.message); }
}

async function showViewerSpotlightStreamScore() {
  if (!await confirmDialog('Show the current local Stream Score on the Viewer Spotlight overlay?')) return;
  try { await viewerSpotlightAdmin({ operation: 'stream-score', approvedByCreator: true }); } catch (error) { spotlightAdminOutput(error.message); }
}

async function displayViewerSpotlightCard(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  const displayName = form.elements.displayName.value.trim();
  if (!await confirmDialog(`Display a live Viewer Spotlight card for ${displayName}?`)) return;
  const avatarUrl = form.elements.avatarUrl.value.trim();
  const request = { operation: 'display', platform: form.elements.platform.value, userId: form.elements.userId.value.trim(), displayName, sendDiscord: form.elements.sendDiscord.checked, approvedByCreator: true };
  if (avatarUrl) request.avatarUrl = avatarUrl;
  try { await viewerSpotlightAdmin(request); } catch (error) { spotlightAdminOutput(error.message); }
}

function followerPulseOutput(value) {
  const output = document.querySelector('[data-follower-pulse-output]');
  if (!output) return;
  if (!value || typeof value !== 'object') { output.innerHTML = `<p class="notice">${safe(String(value || 'Follower Pulse status is unavailable.'))}</p>`; return; }
  const reconcile = document.querySelector('[data-follower-pulse-reconcile]');
  if (reconcile) reconcile.disabled = value.enabled !== true;
  const trackingNotice = value.enabled !== true ? '<p class="notice">Follower tracking is off. Turn on <strong>Enable Follower Pulse</strong> in settings, then save and restart StreamBridge before checking Twitch.</p>' : '';
  const lastScan = value.lastCompleteScanAt ? new Date(value.lastCompleteScanAt).toLocaleString() : 'No complete scan yet';
  const lastAttempt = value.lastAttemptAt ? new Date(value.lastAttemptAt).toLocaleString() : 'No attempt yet';
  const nextScan = value.nextScanAt ? new Date(value.nextScanAt).toLocaleString() : (value.scanActive ? 'Waiting for Twitch' : 'Not scheduled');
  const changes = Array.isArray(value.recentChanges) ? value.recentChanges : [];
  const history = changes.length === 0
    ? '<p class="notice">No confirmed follower changes have been retained yet. The first complete scan creates a silent baseline.</p>'
    : `<div class="item-list">${changes.map((change) => { const display = change.displayName || change.login || 'Unknown Twitch account'; const login = change.login && change.login.toLowerCase() !== String(display).toLowerCase() ? ` @${change.login}` : ''; return `<article class="item"><strong>${change.type === 'unfollow' ? 'Unfollowed' : 'Followed'} · ${safe(display)}</strong><small>${safe(login)}${login ? ' · ' : ''}${safe(new Date(change.occurredAt).toLocaleString())}</small></article>`; }).join('')}</div>`;
  const permissionBlocked = /moderator:read:followers|active Twitch OAuth token/iu.test(String(value.lastError || ''));
  const error = value.lastError ? `<p class="notice"><strong>Last scan issue:</strong> ${safe(value.lastError)}${permissionBlocked ? '<br><br><strong>Fix:</strong> Open Streamer.bot &rarr; Platforms &rarr; Twitch &rarr; Accounts, reconnect the <strong>Broadcaster Account</strong> (not the Bot Account), approve every requested permission, then return here and click <strong>Check Twitch</strong>.' : ''}</p>` : '';
  output.innerHTML = `${trackingNotice}<div class="grid"><article class="stat"><span>Baseline</span><strong>${value.baselineComplete ? 'Ready' : permissionBlocked ? 'Permission needed' : 'Not ready'}</strong><small>${value.baselineComplete ? 'Complete comparisons enabled' : permissionBlocked ? 'Reconnect the Twitch broadcaster account' : 'Waiting for one complete scan'}</small></article><article class="stat"><span>Tracked followers</span><strong>${safe(Number(value.trackedFollowerCount || 0).toLocaleString())}</strong><small>Last Twitch total: ${safe(Number(value.lastApiTotal || 0).toLocaleString())}</small></article><article class="stat"><span>Pending confirmation</span><strong>${safe(Number(value.pendingConfirmationCount || 0).toLocaleString())}</strong><small>${safe(Number(value.confirmMissingScans || 2))} complete missing scans required</small></article><article class="stat"><span>Snapshot</span><strong>${value.scanActive ? 'Checking now' : permissionBlocked ? 'Waiting for permission' : 'Idle'}</strong><small>Last attempt: ${safe(lastAttempt)}<br>Last complete: ${safe(lastScan)}<br>Next check: ${safe(nextScan)}${Number(value.consecutiveFailures || 0) > 0 && !permissionBlocked ? `<br>Retry level: ${safe(Number(value.consecutiveFailures))}` : ''}</small></article></div>${error}<h4>Recent confirmed changes</h4>${history}`;
}

async function followerPulseAdmin(request) {
  const result = await api('/wizard/api/follower-pulse/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  followerPulseOutput(result); return result;
}

async function refreshFollowerPulseStatus() {
  try { await followerPulseAdmin({ operation: 'status' }); } catch (error) { followerPulseOutput(error.message); }
}

let followerPulsePollToken = 0;
async function pollFollowerPulseUntilIdle(token, attempts = 0) {
  if (token !== followerPulsePollToken || attempts >= 24) return;
  try {
    const status = await followerPulseAdmin({ operation: 'status' });
    if (!status.scanActive) return;
  } catch (error) { followerPulseOutput(error.message); return; }
  window.setTimeout(() => void pollFollowerPulseUntilIdle(token, attempts + 1), 1500);
}

async function reconcileFollowerPulse() {
  if (!await confirmDialog('Start a private Twitch follower snapshot now? It will not post names anywhere.')) return;
  try { await followerPulseAdmin({ operation: 'reconcile', approvedByCreator: true }); followerPulsePollToken += 1; window.setTimeout(() => void pollFollowerPulseUntilIdle(followerPulsePollToken), 750); }
  catch (error) { followerPulseOutput(error.message); }
}

function chatGuardOutput(value) {
  const output = document.querySelector('[data-chat-guard-output]');
  if (output) output.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function chatGuardAdmin(request) {
  const result = await api('/wizard/api/chat-guard/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  chatGuardOutput(result); return result;
}

let chatGuardIncidentPage = { offset: 0, limit: 25, totalMatching: 0, hasMore: false, filters: {} };

function chatGuardIncidentRequest(offset = 0, limit = 25) {
  const form = document.querySelector('[data-chat-guard-incident-filters]');
  const request = { operation: 'incidents', offset, limit };
  if (!form) return request;
  for (const name of ['platform', 'rule', 'review', 'enforcementStatus']) {
    const value = form.elements[name].value;
    if (value) request[name] = value;
  }
  return request;
}

function renderChatGuardDashboardSummary(status) {
  const summary = document.querySelector('[data-chat-guard-dashboard-summary]');
  if (!summary) return;
  const failed = Number(status.enforcement?.failed || 0); const pending = Number(status.enforcement?.dispatched || 0);
  summary.innerHTML = `<article class="stat"><span>Mode</span><strong>${safe(status.mode || 'observe')}</strong></article><article class="stat"><span>Incidents</span><strong>${safe(status.incidentCount || 0)}</strong></article><article class="stat"><span>Needs review</span><strong>${safe(status.byReview?.unreviewed || 0)}</strong></article><article class="stat"><span>Failed / pending actions</span><strong>${safe(`${failed} / ${pending}`)}</strong></article>`;
}

function renderChatGuardIncidents(result) {
  const list = document.querySelector('[data-chat-guard-incident-list]'); const pageState = document.querySelector('[data-chat-guard-page-state]');
  const previous = document.querySelector('[data-chat-guard-incidents-prev]'); const next = document.querySelector('[data-chat-guard-incidents-next]');
  if (!list || !pageState || !previous || !next) return;
  const incidents = Array.isArray(result.incidents) ? result.incidents : [];
  list.innerHTML = incidents.length === 0 ? '<p class="notice">No retained incidents match these filters.</p>' : incidents.map((incident) => {
    const enforcement = incident.enforcement || { mode: 'observe', status: 'none', error: '' };
    const reviewActions = incident.review === 'unreviewed' ? `<div class="button-row"><button type="button" class="ghost compact" data-chat-guard-inline-review="confirmed" data-chat-guard-incident-id="${safe(incident.incidentId)}">Confirm match</button><button type="button" class="ghost compact" data-chat-guard-inline-review="false-positive" data-chat-guard-incident-id="${safe(incident.incidentId)}">Mark false positive</button></div>` : '';
    const error = enforcement.error ? `<small class="error">${safe(enforcement.error)}</small>` : '';
    return `<article class="item"><div class="title-row"><div><strong>${safe(addOnOptionLabel(incident.platform))} · ${safe(new Date(incident.at).toLocaleString())}</strong><small>Viewer fingerprint ${safe(incident.viewerFingerprint)} · ${incident.simulated ? 'simulated' : 'provider event'}</small></div><span class="status-chip ${incident.review === 'false-positive' ? 'status-warning' : incident.review === 'confirmed' ? 'status-ready' : 'status-neutral'}">${safe(incident.review)}</span></div><p><strong>Rules:</strong> ${safe((incident.rules || []).map(addOnOptionLabel).join(', ') || 'none')}</p><p><strong>Action:</strong> ${safe(enforcement.mode)} · ${safe(enforcement.status)}</p>${error}${reviewActions}<small>Incident ${safe(incident.incidentId)}</small></article>`;
  }).join('');
  list.querySelectorAll('[data-chat-guard-inline-review]').forEach((button) => button.addEventListener('click', reviewChatGuardIncidentInline));
  const start = result.totalMatching === 0 ? 0 : result.offset + 1; const end = Math.min(result.offset + incidents.length, result.totalMatching);
  pageState.textContent = `${start}-${end} of ${result.totalMatching}`; previous.disabled = result.offset <= 0; next.disabled = !result.hasMore;
}

async function refreshChatGuardDashboard(offset = 0) {
  const [status, incidents] = await Promise.all([
    api('/wizard/api/chat-guard/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'status' }) }),
    api('/wizard/api/chat-guard/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(chatGuardIncidentRequest(offset, chatGuardIncidentPage.limit)) }),
  ]);
  chatGuardIncidentPage = { offset: incidents.offset, limit: incidents.limit, totalMatching: incidents.totalMatching, hasMore: incidents.hasMore, filters: chatGuardIncidentRequest(0, chatGuardIncidentPage.limit) };
  renderChatGuardDashboardSummary(status); renderChatGuardIncidents(incidents); renderChatGuardTrustedAccounts(status.trustedAccounts);
}

async function loadChatGuardIncidents(event) {
  event.preventDefault();
  try { await refreshChatGuardDashboard(0); } catch (error) { chatGuardOutput(error.message); }
}

async function previousChatGuardIncidents() {
  try { await refreshChatGuardDashboard(Math.max(0, chatGuardIncidentPage.offset - chatGuardIncidentPage.limit)); } catch (error) { chatGuardOutput(error.message); }
}

async function nextChatGuardIncidents() {
  if (!chatGuardIncidentPage.hasMore) return;
  try { await refreshChatGuardDashboard(chatGuardIncidentPage.offset + chatGuardIncidentPage.limit); } catch (error) { chatGuardOutput(error.message); }
}

async function reviewChatGuardIncidentInline(event) {
  const button = event.currentTarget; const decision = button.dataset.chatGuardInlineReview; const incidentId = button.dataset.chatGuardIncidentId;
  if (!await confirmDialog(`Mark this incident as ${decision === 'confirmed' ? 'a confirmed match' : 'a false positive'}? This changes only its private review label.`)) return;
  try { await chatGuardAdmin({ operation: 'review', incidentId, decision, approvedByCreator: true }); await refreshChatGuardDashboard(chatGuardIncidentPage.offset); }
  catch (error) { chatGuardOutput(error.message); }
}

async function downloadChatGuardReport() {
  try {
    const [status, incidents] = await Promise.all([
      api('/wizard/api/chat-guard/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ operation: 'status' }) }),
      api('/wizard/api/chat-guard/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(chatGuardIncidentRequest(0, 100)) }),
    ]);
    const privacySafeStatus = { ...status }; delete privacySafeStatus.trustedAccounts;
    const report = { generatedAt: new Date().toISOString(), privacy: incidents.privacy, boundedTo: 100, summary: privacySafeStatus, filteredIncidents: incidents };
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: 'application/json;charset=utf-8' }); const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = `thsv-chat-guard-report-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url);
    chatGuardOutput('Downloaded a privacy-safe report containing at most 100 filtered incidents. It contains no chat text, display names, or raw account IDs.');
  } catch (error) { chatGuardOutput(error.message); }
}

async function refreshChatGuardStatus() {
  try { const result = await chatGuardAdmin({ operation: 'status' }); renderChatGuardTrustedAccounts(result.trustedAccounts); renderChatGuardDashboardSummary(result); } catch (error) { chatGuardOutput(error.message); }
}

function renderChatGuardTrustedAccounts(accounts) {
  const list = document.querySelector('[data-chat-guard-trusted-list]');
  if (!list) return;
  if (!Array.isArray(accounts) || accounts.length === 0) { list.innerHTML = '<p class="notice">No creator-managed trusted viewers are saved.</p>'; return; }
  list.innerHTML = accounts.map((account) => `<article class="item"><div><strong>${safe(account.label)}</strong><small>${safe(account.platform)} · stable ID ending ${safe(account.idSuffix)} · added ${safe(new Date(account.addedAt).toLocaleString())}</small></div><button type="button" class="danger compact" data-chat-guard-trust-remove="${safe(account.accountKey)}" data-chat-guard-trust-label="${safe(account.label)}">Remove</button></article>`).join('');
  list.querySelectorAll('[data-chat-guard-trust-remove]').forEach((button) => button.addEventListener('click', removeChatGuardTrustedViewer));
}

async function addChatGuardTrustedViewer(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try {
    await chatGuardAdmin({ operation: 'trust-add', platform: form.elements.platform.value, userId: form.elements.userId.value.trim(), label: form.elements.label.value.trim(), approvedByCreator: true });
    form.reset(); await refreshChatGuardStatus();
  } catch (error) { chatGuardOutput(error.message); }
}

async function removeChatGuardTrustedViewer(event) {
  const button = event.currentTarget; const label = button.dataset.chatGuardTrustLabel || 'this viewer';
  if (!await confirmDialog(`Remove ${label} from Chat Guard's trusted-viewer list?`)) return;
  try { await chatGuardAdmin({ operation: 'trust-remove', accountKey: button.dataset.chatGuardTrustRemove, approvedByCreator: true }); await refreshChatGuardStatus(); } catch (error) { chatGuardOutput(error.message); }
}

async function clearChatGuardObservations() {
  if (!await confirmDialog('Clear all retained Chat Guard incidents, repeat observations, and replay fingerprints? This cannot be undone.')) return;
  try { await chatGuardAdmin({ operation: 'clear', approvedByCreator: true }); await refreshChatGuardDashboard(0); } catch (error) { chatGuardOutput(error.message); }
}

async function testChatGuardRules(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await chatGuardAdmin({ operation: 'test', message: form.elements.message.value, priorMatchingMessages: Number(form.elements.priorMatchingMessages.value) }); } catch (error) { chatGuardOutput(error.message); }
}

async function createChatGuardPermit(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try {
    await chatGuardAdmin({ operation: 'permit', platform: form.elements.platform.value, userId: form.elements.userId.value.trim(), durationMinutes: Number(form.elements.durationMinutes.value), maximumUses: Number(form.elements.maximumUses.value), approvedByCreator: true });
    form.reset();
  } catch (error) { chatGuardOutput(error.message); }
}

async function clearChatGuardPermits() {
  if (!await confirmDialog('Clear every active Chat Guard temporary link permit?')) return;
  try { await chatGuardAdmin({ operation: 'clear-permits', approvedByCreator: true }); } catch (error) { chatGuardOutput(error.message); }
}

async function reviewChatGuardIncident(event) {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.checkValidity()) return form.reportValidity();
  try { await chatGuardAdmin({ operation: 'review', incidentId: form.elements.incidentId.value.trim(), decision: form.elements.decision.value, approvedByCreator: true }); form.reset(); await refreshChatGuardDashboard(chatGuardIncidentPage.offset); } catch (error) { chatGuardOutput(error.message); }
}

const VILLAGE_DRAW_STAGES = { draft: 'No giveaway running.', open: 'Open for entries', paused: 'Entries paused', closed: 'Entries closed', drawn: 'Picking winners', confirmed: 'Ended', ended: 'Ended', canceling: 'Canceling and refunding', canceled: 'Canceled' };
function villageDrawOutput(value) {
  const output = document.querySelector('[data-village-draw-output]');
  if (!output) return;
  if (typeof value === 'string') { output.textContent = value; return; }
  const parts = [VILLAGE_DRAW_STAGES[value.status] || String(value.status || '')];
  if (value.name && value.status !== 'draft') parts.push(`${value.name}${value.prize ? ` · ${value.prize}` : ''}`);
  if (value.status !== 'draft') parts.push(`${String(value.entrantCount ?? 0)} entrants, ${String(value.totalTickets ?? 0)} tickets`);
  const winners = Array.isArray(value.winners) ? value.winners.filter((winner) => winner.state !== 'skipped').map((winner) => winner.name) : [];
  if (winners.length) parts.push(`Winners: ${winners.join(', ')}`);
  if (value.deliveryWarning) parts.push(`Chat warning: ${value.deliveryWarning}`);
  output.textContent = parts.join(' · ');
}

async function runVillageDrawOperation(event) {
  const operation = event.currentTarget.dataset.villageDrawOperation;
  const labels = { open: 'Start the giveaway with the saved settings?', close: 'Close entries now?', draw: 'Draw a winner now?', redraw: 'Skip the current winner and draw someone else?', end: 'End the giveaway and save it to the history?', cancel: 'Cancel the giveaway and refund every points purchase?' };
  if (operation !== 'status' && !await confirmDialog(labels[operation] || 'Continue?')) return;
  const request = operation === 'status' ? { operation } : { operation, approvedByCreator: true };
  try {
    const result = await api('/wizard/api/village-draw/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
    villageDrawOutput(result);
  } catch (error) { villageDrawOutput(error.message); }
}

// Twitch's embedded clip player rejects IP-address `parent` hosts, so overlays that play raid
// targets' clips are handed to OBS on localhost (same loopback Bridge and port).
function twitchEmbedSafeOrigin() {
  const origin = new URL(bridgeOrigin);
  if (origin.protocol === 'http:' && /^(?:127(?:\.\d{1,3}){3}|\[::1\])$/u.test(origin.hostname)) origin.hostname = 'localhost';
  return origin.origin;
}

// Rebuilds an add-on's browser source URL from its card position and size pickers.
function updateCardPlacementUrl(event) {
  const id = event.currentTarget.dataset.cardPlacement;
  const input = [...document.querySelectorAll('[data-addon-overlay-url]')].find((candidate) => candidate.dataset.addonOverlayUrl === id);
  if (!input?.dataset.overlayBaseUrl) return;
  const url = new URL(input.dataset.overlayBaseUrl);
  document.querySelectorAll('[data-card-placement]').forEach((select) => { if (select.dataset.cardPlacement === id && select.value) url.searchParams.set(select.dataset.cardPlacementKey, select.value); });
  input.value = url.href;
}

// One browser source for several extensions (fewer pages for OBS or SprigCast to keep open).
const COMBINED_OVERLAY_PAGES = Object.freeze({
  'thsv.fan-crown': 'redemption-cards', 'thsv.village-roll-call': 'redemption-cards', 'thsv.chat-play-pack': 'redemption-cards', 'thsv.viewer-spotlight': 'redemption-cards', 'thsv.first-five': 'redemption-cards',
  'thsv.soundboard': 'sounds', 'thsv.random-sound': 'sounds',
});

function renderCombinedOverlayNote(addOn) {
  const page = COMBINED_OVERLAY_PAGES[addOn.moduleId];
  if (!page) return '';
  const url = `${bridgeOrigin}/overlay/combined/${page}${page === 'redemption-cards' ? '?cardSize=compact' : ''}`;
  const short = page === 'redemption-cards'
    ? 'One browser source shows all five card extensions, one card at a time. It uses less memory.'
    : 'One browser source plays both sound extensions. Use it on one canvas only.';
  const more = page === 'redemption-cards'
    ? 'For a vertical canvas, add &cardOrientation=vertical.'
    : 'In SprigCast, turn on Keep running when hidden.';
  const key = `${addOn.moduleId}:combined`;
  return `<details class="more-options overlay-combined-note" data-disclosure-key="addon:combined-page"><summary>Share One Source</summary><p>${safe(short)}</p><label>Shared Page Link<span class="inline-copy-field"><input readonly data-addon-overlay-url="${safe(key)}" value="${safe(url)}"><button type="button" data-copy-addon-overlay="${safe(key)}">Copy</button></span></label><small>${safe(more)}</small></details>`;
}

// One choice and one link, instead of a link and Copy button per size: picking a size swaps the link below it.
function renderOverlaySizePicker(moduleId, label, choices) {
  const key = `${moduleId}:picked`;
  const [, firstSize, firstUrl] = choices[0];
  const options = choices.map(([name, size, choiceUrl], index) => `<option value="${index}" data-url="${safe(choiceUrl)}" data-size="${safe(size)}">${safe(name)}</option>`).join('');
  return `<div class="overlay-size-picker"><label>${safe(label)}<select data-overlay-size-select="${safe(key)}">${options}</select></label><label>Browser Source Link<span class="inline-copy-field"><input readonly data-addon-overlay-url="${safe(key)}" value="${safe(firstUrl)}"><button type="button" data-copy-addon-overlay="${safe(key)}">Copy</button></span></label><small class="overlay-size-hint" data-overlay-size-hint="${safe(key)}" ${firstSize ? '' : 'hidden'}>Source size: ${safe(firstSize)}</small></div>`;
}

document.addEventListener('change', (event) => {
  const select = event.target instanceof Element ? event.target.closest('[data-overlay-size-select]') : null;
  if (!select) return;
  const option = select.selectedOptions[0];
  const key = select.dataset.overlaySizeSelect;
  const input = [...document.querySelectorAll('[data-addon-overlay-url]')].find((candidate) => candidate.dataset.addonOverlayUrl === key);
  const hint = [...document.querySelectorAll('[data-overlay-size-hint]')].find((candidate) => candidate.dataset.overlaySizeHint === key);
  if (input && option) input.value = option.dataset.url || '';
  if (hint && option) { hint.textContent = `Source size: ${option.dataset.size || ''}`; hint.hidden = !option.dataset.size; }
});

function renderAddOnOverlayTools(addOn) {
  return `${renderAddOnOverlayToolsFor(addOn)}${renderCombinedOverlayNote(addOn)}`;
}

function renderAddOnOverlayToolsFor(addOn) {
  const overlayPath = ADD_ON_OVERLAY_PATHS[addOn.moduleId] || `/overlay/addons/${addOn.moduleId}`;
  const url = `${addOn.moduleId === 'thsv.raid-scout' ? twitchEmbedSafeOrigin() : bridgeOrigin}${overlayPath}`;
  const previewButtons = `<div class="button-row"><button type="button" data-preview-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Show Template</button><button type="button" class="ghost" data-hide-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Hide Preview</button></div>`;
  if (addOn.moduleId === 'thsv.viewer-spotlight') {
    return `<p>One short strip: picture, name, platform and stats.</p>${renderOverlaySizePicker(addOn.moduleId, 'Layout', [['Horizontal', '760 × 250', url], ['Vertical', '410 × 350', `${url}?overlayOrientation=vertical`]])}${previewButtons}`;
  }
  if (['thsv.fan-crown', 'thsv.first-five', 'thsv.village-roll-call', 'thsv.chat-play-pack'].includes(addOn.moduleId)) {
    const sizes = [['Compact landscape', '700 × 410', 'compact'], ['Regular landscape', '980 × 574', 'regular'], ['Compact vertical', '410 × 700', 'compact&cardOrientation=vertical'], ['Regular vertical', '574 × 980', 'regular&cardOrientation=vertical']].map(([name, dimensions, query]) => [name, dimensions, `${url}?cardSize=${query}`]);
    return `<p>Pick a size, then copy its link into a browser source.</p>${renderOverlaySizePicker(addOn.moduleId, 'Size', sizes)}${previewButtons}`;
  }
  if (addOn.moduleId === 'thsv.stream-labels') {
    const labels = [
      ['Latest follower / YouTube subscriber', 'follower'],
      ['Latest paid member / subscription', 'member'],
      ['Latest gift membership', 'gift-membership'],
      ['Latest support', 'support'],
      ['Latest raid', 'raid'],
      ['Latest reward', 'reward'],
      ['Latest event', 'latest'],
      ['Combined label panel', 'all'],
    ].map(([name, key]) => [name, '', `${url}?label=${key}`]);
    return `<p>Pick a label, then copy its link into a browser source. Add one source per label you want on screen.</p>${renderOverlaySizePicker(addOn.moduleId, 'Label', labels)}${previewButtons}${addOn.enabled ? '<small>The simulated preview uses the live label renderer and saved appearance.</small>' : '<small>Enable this extension to send a preview.</small>'}`;
  }
  if (addOn.moduleId === 'thsv.polls-predictions') return `<p>Add this as a full-canvas browser source at <strong>1920 x 1080</strong> in the scenes where polls and predictions should show. The cards sit in the corner you picked and appear only while a poll or prediction runs.</p><label>Polls &amp; Predictions browser source URL<input readonly data-addon-overlay-url="${safe(addOn.moduleId)}" value="${safe(url)}"></label><div class="button-row"><button type="button" data-copy-addon-overlay="${safe(addOn.moduleId)}">Copy URL</button><button type="button" data-preview-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Show Template</button><button type="button" class="ghost" data-hide-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Hide Preview</button></div>${addOn.enabled ? '<small>The preview shows example cards with your saved look. No real poll is started.</small>' : '<small>Enable this extension to send a preview.</small>'}`;
  if (addOn.moduleId === 'thsv.end-credits') return `<p>Add this once to your ending scene as a full-canvas browser source at <strong>1920 x 1080</strong> (or 1080 x 1920 for a vertical canvas). The credits roll each time the scene is shown and stop with the closing line in the middle.</p><label>End Credits browser source URL<input readonly data-addon-overlay-url="${safe(addOn.moduleId)}" value="${safe(url)}"></label><div class="button-row"><button type="button" data-copy-addon-overlay="${safe(addOn.moduleId)}">Copy URL</button><button type="button" data-preview-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Show Template</button><button type="button" class="ghost" data-hide-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Hide Preview</button></div>${addOn.enabled ? '<small>The preview rolls example names with your saved wording and style. Real names are never shown in it.</small>' : '<small>Enable this extension to send a preview.</small>'}`;
  if (addOn.moduleId === 'thsv.viewer-lobby') return `<p>This is a persistent, read-only queue panel: the player up next, then everyone waiting. Add it once as a browser source at <strong>760 x 340</strong>, or <strong>410 x 370</strong> for a vertical layout.</p><label>Viewer Lobby browser source URL<input readonly data-addon-overlay-url="${safe(addOn.moduleId)}" value="${safe(url)}"></label><div class="button-row"><button type="button" data-copy-addon-overlay="${safe(addOn.moduleId)}">Copy URL</button><button type="button" data-preview-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Show Template</button><button type="button" class="ghost" data-hide-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Hide Preview</button></div><small>The overlay shares StreamBridge's one browser connection and the preview uses its live queue renderer.</small>`;
  const positions = [['', 'Middle'], ['top-left', 'Top left'], ['top-center', 'Top middle'], ['top-right', 'Top right'], ['center-left', 'Middle left'], ['center-right', 'Middle right'], ['bottom-left', 'Bottom left'], ['bottom-center', 'Bottom middle'], ['bottom-right', 'Bottom right']].map(([value, name]) => `<option value="${value}">${name}</option>`).join('');
  const scales = [['small', 'Small'], ['', 'Medium'], ['large', 'Large']].map(([value, name]) => `<option value="${value}"${value === '' ? ' selected' : ''}>${name}</option>`).join('');
  return `<p>Add it to Meld, OBS, or Streamlabs as a full-canvas browser source (1920 × 1080, or 1080 × 1920 vertical), then preview the template.</p><div class="form-grid"><label>Card position<select data-card-placement="${safe(addOn.moduleId)}" data-card-placement-key="cardPosition">${positions}</select><small>Pick a corner or edge that is free in your layout, so the card stays off your webcam, chat and gameplay.</small></label><label>Card size<select data-card-placement="${safe(addOn.moduleId)}" data-card-placement-key="cardScale">${scales}</select><small>Large is easier to read on stream.</small></label></div><label>Browser source URL<input readonly data-addon-overlay-url="${safe(addOn.moduleId)}" data-overlay-base-url="${safe(url)}" value="${safe(url)}"></label><div class="button-row"><button type="button" data-copy-addon-overlay="${safe(addOn.moduleId)}">Copy URL</button><button type="button" data-preview-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Show Template</button><button type="button" class="ghost" data-hide-addon-overlay="${safe(addOn.moduleId)}" ${addOn.enabled ? '' : 'disabled'}>Hide Preview</button></div>${addOn.enabled ? '<small>The preview uses the saved layout, colors, typography, and live renderer. Example names and values are simulated.</small>' : '<small>Enable this extension to send a live preview.</small>'}`;
}

function renderAddOnActionGrant(addOn) {
  const prohibited = new Set(['143fce1d-c5b0-4108-b766-ee2d0249e2d4', '18bdc91c-64eb-4787-8be9-6a921b272943']);
  const liveById = new Map(state.liveActions.map((action) => [action.id, action]));
  // Not yet inspected this session (state.liveActions resets on every wizard page load) reads
  // very differently from a genuinely missing action: the first just needs a fresh Inspect to
  // confirm, the second means the action was actually removed or renamed in Streamer.bot.
  const notYetInspected = state.liveActions.length === 0;
  if (!state.addOnActionNameCache) state.addOnActionNameCache = loadAddOnActionNameCache();
  rememberInspectedActionNames(state.liveActions);
  if (!state.addOnActionDrafts) state.addOnActionDrafts = {};
  if (!state.addOnActionDrafts[addOn.moduleId]) state.addOnActionDrafts[addOn.moduleId] = [...(addOn.approvedActionIds || [])];
  const draft = state.addOnActionDrafts[addOn.moduleId];
  const recommendedNames = recommendedActionNames(addOn);
  const recommendedActions = recommendedNames.map((name) => state.liveActions.find((action) => action.name === name)).filter(Boolean);
  const recommendedMissing = recommendedNames.filter((name) => !state.liveActions.some((action) => action.name === name));
  const recommendedPending = recommendedActions.filter((action) => !draft.includes(action.id));

  const approvedEntries = draft.map((id) => {
    const live = liveById.get(id);
    if (live) {
      const currentGroup = actionGroupName(live);
      const changes = [...(state.addOnActionDrift?.[id] || [])];
      if (live.enabled === false) changes.push('disabled in Streamer.bot');
      return { id, name: live.name, group: currentGroup, suffix: changes.length ? ` · ${changes.join(' · ')}` : '' };
    }
    const remembered = state.addOnActionNameCache?.[id];
    if (remembered) return { id, name: remembered.name, group: remembered.group, suffix: ' · saved grant remains active; status not checked this session' };
    return { id, name: notYetInspected ? 'Approved action ID' : 'Approved action no longer found in Streamer.bot', group: '', suffix: notYetInspected ? ' · saved grant remains active' : ' · missing from Streamer.bot' };
  });
  const scanning = notYetInspected && state.addOnActionScan === 'running';
  const inspectHint = scanning ? '<p class="notice full-row" data-addon-action-scan>Checking Streamer.bot for this extension\'s actions…</p>' : notYetInspected ? '<div class="notice full-row"><strong>Your saved action grants remain active.</strong> Refresh the action list to retrieve current names and status or add another action.<div class="button-row"><button type="button" class="ghost" data-inspect-addon-actions>Refresh Actions</button></div></div>' : '';
  const list = approvedEntries.length
    ? `<div class="entity-list-group addon-approved-actions"><h3>Approved actions</h3><ul>${approvedEntries.map((entry) => `<li class="entity-row"><span class="entity-item"><strong>${safe(entry.name)}</strong><small>${entry.group ? `${safe(entry.group)} · ` : ''}${safe(entry.id)}${safe(entry.suffix)}</small></span><button type="button" class="entity-remove" data-remove-addon-action="${safe(entry.id)}" data-remove-addon-action-module="${safe(addOn.moduleId)}" aria-label="Remove ${safe(entry.name)}">✕</button></li>`).join('')}</ul></div>`
    : '<p class="notice full-row">No actions approved yet.</p>';

  const available = state.liveActions
    .filter((action) => !prohibited.has(action.id.toLowerCase()) && !draft.includes(action.id))
    .sort((left, right) => left.name.localeCompare(right.name));
  const groups = [...new Set(available.map(actionGroupName))].sort((left, right) => left.localeCompare(right));
  if (!state.addOnActionGroupDrafts) state.addOnActionGroupDrafts = {};
  const rememberedGroup = state.addOnActionGroupDrafts[addOn.moduleId];
  const selectedGroup = groups.includes(rememberedGroup) ? rememberedGroup : groups[0];
  if (selectedGroup) state.addOnActionGroupDrafts[addOn.moduleId] = selectedGroup;
  const groupActions = available.filter((action) => actionGroupName(action) === selectedGroup);
  const picker = available.length
    ? `<div class="addon-action-picker"><label>Streamer.bot group<select data-addon-action-group="${safe(addOn.moduleId)}">${groups.map((group) => `<option value="${safe(group)}" ${group === selectedGroup ? 'selected' : ''}>${safe(group)}</option>`).join('')}</select></label><label>Action<select data-addon-action-picker="${safe(addOn.moduleId)}"><option value="">Choose an action from this group…</option>${groupActions.map((action) => `<option value="${safe(action.id)}">${safe(action.name)}</option>`).join('')}</select></label><button type="button" data-add-addon-action="${safe(addOn.moduleId)}">Add selected action</button></div>`
    : (notYetInspected ? '' : '<p class="notice full-row">Every inspected action is already approved.</p>');

  // The step scans Streamer.bot on its own (autoScanAddOnActions); found actions are one click to approve,
  // and anything not found falls back to the manual picker below.
  const recommendedState = (name) => {
    if (draft.some((id) => liveById.get(id)?.name === name || state.addOnActionNameCache?.[id]?.name === name)) return addOn.approvedActionIds?.some((id) => liveById.get(id)?.name === name || state.addOnActionNameCache?.[id]?.name === name) ? 'approved' : 'selected';
    if (notYetInspected) return scanning ? 'checking' : 'not checked';
    return state.liveActions.some((action) => action.name === name) ? 'found in Streamer.bot' : 'not found';
  };
  const recommended = recommendedNames.length
    ? `<div class="addon-recommended-actions"><strong>Recommended for this extension</strong><ul>${recommendedNames.map((name) => `<li>${safe(name)} <small>— ${safe(recommendedState(name))}</small></li>`).join('')}</ul>${recommendedMissing.length && !notYetInspected ? `<p class="error">Not found in Streamer.bot: ${recommendedMissing.map(safe).join(', ')}. Import this extension's Streamer.bot package, or choose the action manually below.</p>` : ''}${recommendedPending.length ? `<div class="button-row"><button type="button" data-approve-recommended-addon-actions="${safe(addOn.moduleId)}">Approve recommended (${recommendedPending.length})</button></div>` : ''}</div>`
    : '<p class="notice">This extension has no fixed broker action. Approve a creator action only when its setup guide asks for one.</p>';
  const openManual = !notYetInspected && (recommendedNames.length === 0 || recommendedMissing.length > 0);

  return `<div class="addon-action-grants" data-addon-action-grants="${safe(addOn.moduleId)}"><p>StreamBridge checks Streamer.bot for the actions this extension needs. It saves stable IDs, so renamed actions stay safely scoped.</p>${recommended}${inspectHint}${list}<details data-disclosure-key="${safe(`addon:${addOn.moduleId}:custom-action-grant`)}" ${openManual ? 'open' : ''}><summary>Choose an action manually</summary>${picker}</details><button type="button" data-save-addon-action-grants="${safe(addOn.moduleId)}">Save Grants</button></div>`;
}

const ADDON_ACTION_NAME_CACHE_KEY = 'thsv.streambridge.addon-action-names.v1';

function loadAddOnActionNameCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ADDON_ACTION_NAME_CACHE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function rememberInspectedActionNames(actions) {
  if (!actions.length) return;
  if (!state.addOnActionNameCache) state.addOnActionNameCache = loadAddOnActionNameCache();
  if (!state.addOnActionDrift) state.addOnActionDrift = {};
  const inspectedAt = new Date().toISOString();
  for (const action of actions) {
    const previous = state.addOnActionNameCache[action.id];
    const currentGroup = actionGroupName(action);
    const changes = [];
    if (previous?.name && previous.name !== action.name) changes.push(`renamed from ${previous.name}`);
    if (previous?.group && previous.group !== currentGroup) changes.push(`moved from ${previous.group}`);
    if (changes.length) state.addOnActionDrift[action.id] = changes;
    state.addOnActionNameCache[action.id] = { name: action.name, group: currentGroup, inspectedAt };
  }
  const newest = Object.entries(state.addOnActionNameCache)
    .sort((left, right) => String(right[1]?.inspectedAt || '').localeCompare(String(left[1]?.inspectedAt || '')))
    .slice(0, 500);
  state.addOnActionNameCache = Object.fromEntries(newest);
  try { localStorage.setItem(ADDON_ACTION_NAME_CACHE_KEY, JSON.stringify(state.addOnActionNameCache)); } catch { /* The live inspection still supplies names when browser storage is unavailable. */ }
}

function actionGroupName(action) {
  const group = typeof action.group === 'string' ? action.group.trim() : '';
  return group || 'Ungrouped';
}

function selectAddOnActionGroup(event) {
  const id = event.currentTarget.dataset.addonActionGroup;
  if (!state.addOnActionGroupDrafts) state.addOnActionGroupDrafts = {};
  state.addOnActionGroupDrafts[id] = event.currentTarget.value;
  renderAddOns();
}

async function toggleAddOn(event) {
  const button = event.currentTarget;
  const id = button.dataset.toggleAddon;
  const enabled = button.dataset.addonEnabled !== 'true';
  if (!await confirmDialog(`${enabled ? 'Enable' : 'Disable'} extension ${id}? The change takes effect after StreamBridge restarts.`)) return;
  try {
    await api(`/wizard/api/addons/${encodeURIComponent(id)}/enabled`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled, approvedByCreator: true }) });
    markAddOnRestartRequired(id);
    await loadAddOns();
    reportAddOnFeedback(`${id} was ${enabled ? 'enabled' : 'disabled'} in saved settings. Restart StreamBridge to apply the change.`, 'success', button);
  } catch (error) { reportAddOnFeedback(`${id} was not ${enabled ? 'enabled' : 'disabled'}: ${error.message}`, 'error', button); }
}

async function toggleFeatureFamily(event) {
  const button = event.currentTarget;
  const featureId = button.dataset.toggleFeatureFamily;
  const feature = mainFeatureFamilies().find((candidate) => candidate.id === featureId);
  if (!feature) return reportAddOnFeedback('That extension group is no longer available. Refresh the wizard and try again.', 'error', button);
  const enabled = button.dataset.featureEnabled !== 'true';
  const verb = enabled ? 'enable' : 'disable';
  const detail = enabled
    ? 'StreamBridge will install any missing included components and enable the whole group. Existing settings stay preserved.'
    : 'Every installed component owned by this group will be disabled. Saved settings and history stay preserved.';
  if (!await confirmDialog(`${enabled ? 'Enable' : 'Disable'} ${feature.name}? ${detail} One StreamBridge restart is required.`)) return;
  button.disabled = true;
  button.textContent = enabled ? 'Enabling group…' : 'Disabling group…';
  try {
    const result = await api(`/wizard/api/extensions/${encodeURIComponent(featureId)}/enabled`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled, approvedByCreator: true }) });
    for (const moduleId of result.modules || feature.modules || []) markAddOnRestartRequired(moduleId);
    await loadAddOns();
    const installed = Array.isArray(result.installed) && result.installed.length ? ` ${result.installed.length} missing component${result.installed.length === 1 ? ' was' : 's were'} added from this verified installation.` : '';
    reportAddOnFeedback(`${feature.name} was ${enabled ? 'enabled' : 'disabled'} as one group.${installed} Restart StreamBridge once to apply the group.`, 'success', button);
  } catch (error) {
    button.disabled = false;
    button.textContent = enabled ? 'Enable group' : 'Disable group';
    reportAddOnFeedback(`${feature.name} was not ${verb}d: ${error.message}`, 'error', button);
  }
}

async function applyFeatureMigration(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const moduleId = form.dataset.featureMigration;
  const button = form.querySelector('button[type="submit"]');
  const importData = form.elements.importData?.checked === true;
  const enabled = form.elements.enabled?.checked === true;
  const replaceExistingData = form.elements.replaceExistingData?.checked === true;
  const dataWarning = replaceExistingData ? ' Existing component data will be replaced by the retained migration copy.' : '';
  if (!await confirmDialog(`Apply the migration choice for ${moduleId}? Saved migration data will ${importData ? 'be imported' : 'remain in the private inbox'} and the component will ${enabled ? 'be enabled' : 'stay disabled'} after restart.${dataWarning}`)) return;
  try {
    await api(`/wizard/api/addons/${encodeURIComponent(moduleId)}/feature-migration`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ importData, enabled, replaceExistingData, approvedByCreator: true }) });
    markAddOnRestartRequired(moduleId);
    await loadAddOns();
    reportAddOnFeedback(`${moduleId} migration choice was saved. ${importData ? 'Migrated data was imported.' : 'Migrated data remains available but was not imported.'} Restart StreamBridge to apply the component state.`, 'success', button);
  } catch (error) { reportAddOnFeedback(`${moduleId} migration was not applied: ${error.message}`, 'error', button); }
}

async function removeAddOn(event) {
  const button = event.currentTarget;
  const id = button.dataset.removeAddon;
  if (!await confirmDialog(`Uninstall ${id}? Its private settings will be preserved, and the change takes effect after StreamBridge restarts.`)) return;
  try {
    await api(`/wizard/api/addons/${encodeURIComponent(id)}/remove`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approvedByCreator: true }) });
    markAddOnRestartRequired(id);
    await loadAddOns();
    reportAddOnFeedback(`${id} was uninstalled from saved settings. Restart StreamBridge to unload its running module.`, 'success', button);
  } catch (error) { reportAddOnFeedback(`${id} was not uninstalled: ${error.message}`, 'error', button); }
}

async function saveAddOnSettings(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const originalLabel = button?.textContent || 'Save All';
  const id = form.dataset.addonSettings;
  const isViewerFoundation = id === 'thsv.viewer-foundation';
  const isCommunityAnalytics = id === 'thsv.community-analytics';
  const isKofiDonations = id === 'thsv.kofi-donations';
  const addOn = isViewerFoundation ? state.viewerFoundation : isCommunityAnalytics ? state.communityAnalytics : isKofiDonations ? state.kofiDonations : state.addOns.find((candidate) => candidate.moduleId === id);
  form.querySelectorAll('[data-row-list-editor]').forEach(syncRowListEditor);
  const sceneEditor = form.querySelector('[data-scene-mapping-editor]');
  if (sceneEditor) {
    const mappings = syncSceneMappingEditor(sceneEditor);
    if (mappings.some((mapping) => !mapping.sceneName || !mapping.actionId)) { const message = 'Every scene mapping needs an exact scene name and a target action.'; byId('addon-state').textContent = message; showWizardFeedback(message, 'error', button); return; }
    if (new Set(mappings.map((mapping) => mapping.id)).size !== mappings.length) { const message = 'Every scene mapping needs a unique ID.'; byId('addon-state').textContent = message; showWizardFeedback(message, 'error', button); return; }
  }
  const settings = collectAddOnSettings(form, addOn);
  if (settings === null) { reportAddOnFeedback(`Settings were not saved for ${id}: the form is incomplete.`, 'error', button); return; }
  if (button) { button.disabled = true; button.textContent = 'Saving…'; }
  try {
    const settingsEndpoint = isViewerFoundation ? '/wizard/api/viewer-foundation/settings' : isCommunityAnalytics ? '/wizard/api/community-analytics/settings' : isKofiDonations ? '/wizard/api/kofi-donations/settings' : `/wizard/api/addons/${encodeURIComponent(id)}/settings`;
    await api(settingsEndpoint, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings) });
    let raidStopGrantSaved = false;
    if (id === 'thsv.raid-scout' && settings.endBroadcastAfterRaid === true && settings.endBroadcastAcknowledged === true && settings.endBroadcastActionId) {
      const actionIds = [...new Set([...(addOn.approvedActionIds || []), RAID_SCOUT_CONTROLLER_ACTION_ID, RAID_SCOUT_RUN_ENDING_AD_ACTION_ID, settings.endBroadcastActionId])];
      await api(`/wizard/api/addons/${encodeURIComponent(id)}/action-grants`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actionIds, approvedByCreator: true }) });
      raidStopGrantSaved = true;
    }
    markAddOnRestartRequired(id);
    if (isViewerFoundation) await loadViewerFoundation(); else if (isCommunityAnalytics) await loadCommunityAnalytics(); else if (isKofiDonations) await loadKofiDonationsIntegration(); else await loadAddOns();
    const message = raidStopGrantSaved
      ? `Settings and the selected Stop Streaming action grant were saved for ${id}. Restart StreamBridge to apply them.`
      : isViewerFoundation
        ? 'Viewer Foundation settings saved. Restart StreamBridge to apply them.'
        : isCommunityAnalytics
          ? 'Community Analytics settings saved. Restart StreamBridge to apply them.'
          : isKofiDonations
            ? 'Ko-fi provider settings saved. Restart StreamBridge to apply them.'
        : `Settings saved for ${id}. Restart StreamBridge to apply them.`;
    reportAddOnFeedback(message, 'success', button);
  } catch (error) { const message = `Settings were not saved for ${id}: ${error.message}`; reportAddOnFeedback(message, 'error', button); }
  finally { if (button?.isConnected) { button.disabled = false; button.textContent = originalLabel; button.classList.remove('is-working'); button.removeAttribute('aria-busy'); } }
}

const addOnOverlayDraftPreviewState = new WeakMap();

function collectAddOnSettings(form, addOn) {
  if (!addOn?.configurationSchema?.properties) return null;
  const settings = {};
  for (const [name, schema] of Object.entries(addOn.configurationSchema.properties)) {
    const field = form.elements.namedItem(name);
    // A setting the layout hides has no box: keep its saved value (or let the server use the default).
    if (!field) { if (addOn.settings && Object.hasOwn(addOn.settings, name)) settings[name] = addOn.settings[name]; continue; }
    if (schema.type === 'boolean') settings[name] = field.checked;
    else if (schema.type === 'array' && Array.isArray(schema.items?.enum)) settings[name] = [...form.querySelectorAll(`[name="${CSS.escape(name)}"]:checked`)].map((input) => input.value);
    else if (schema.type === 'array') settings[name] = field.value.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
    else if (schema.type === 'number' || schema.type === 'integer') settings[name] = Number(field.value);
    else settings[name] = field.value;
  }
  return settings;
}

function scheduleAddOnOverlayDraftPreview(form, immediate = false) {
  const frame = form.querySelector('[data-overlay-editor-frame]');
  if (!frame) return;
  const prior = addOnOverlayDraftPreviewState.get(form) || { timer: 0, revision: 0 };
  clearTimeout(prior.timer);
  prior.revision += 1;
  const revision = prior.revision;
  prior.timer = setTimeout(() => void updateAddOnOverlayDraftPreview(form, revision), immediate ? 0 : 140);
  addOnOverlayDraftPreviewState.set(form, prior);
}

async function updateAddOnOverlayDraftPreview(form, revision) {
  if (!form.isConnected) return;
  const moduleId = form.dataset.addonSettings;
  const addOn = state.addOns.find((candidate) => candidate.moduleId === moduleId);
  const frame = form.querySelector('[data-overlay-editor-frame]');
  const status = form.querySelector('[data-overlay-draft-state]');
  const settings = collectAddOnSettings(form, addOn);
  if (!frame || !status || settings === null) return;
  status.textContent = 'Updating preview...';
  status.className = 'status-chip status-neutral';
  try {
    const mode = moduleId === 'thsv.ad-break-companion' ? 'active' : '';
    const result = await api(`/wizard/api/addons/${encodeURIComponent(moduleId)}/overlay-preview-draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings, mode }) });
    const current = addOnOverlayDraftPreviewState.get(form);
    if (!form.isConnected || current?.revision !== revision) return;
    frame.contentWindow?.postMessage({ kind: 'thsv.overlay-editor.preview', event: result.event }, bridgeOrigin);
    status.textContent = 'Draft preview - not saved';
    status.className = 'status-chip status-ready';
    status.removeAttribute('title');
  } catch (error) {
    const current = addOnOverlayDraftPreviewState.get(form);
    if (!form.isConnected || current?.revision !== revision) return;
    status.textContent = 'Preview paused';
    status.className = 'status-chip status-warning';
    status.title = error.message;
  }
}

function addAddOnActionDraft(event) {
  const button = event.currentTarget;
  const id = button.dataset.addAddonAction;
  const select = document.querySelector(`[data-addon-action-picker="${CSS.escape(id)}"]`);
  const actionId = select?.value;
  if (!actionId) return;
  state.addOnActionDrafts[id] = [...(state.addOnActionDrafts[id] || []), actionId];
  renderAddOns();
  reportAddOnFeedback('Action selected. Save Grants to apply this draft.', 'success', button);
}

/** Reads the Streamer.bot action list once per wizard load when an approval step opens. */
function autoScanAddOnActions() {
  if (state.liveActions.length || state.addOnActionScan) return;
  state.addOnActionScan = 'running';
  setTimeout(renderAddOns, 0);
  inspectStreamerBot()
    .then((result) => { state.addOnActionScan = result.available ? 'done' : 'unavailable'; if (result.available) { state.liveCommands = Array.isArray(result.commands) ? result.commands : []; items('actions', result.actions, 'action'); } })
    .catch(() => { state.addOnActionScan = 'unavailable'; })
    .finally(() => renderAddOns());
}

async function approveRecommendedAddOnActions(event) {
  const button = event.currentTarget;
  const id = button.dataset.approveRecommendedAddonActions;
  const names = recommendedActionNames(state.addOns.find((addOn) => addOn.moduleId === id) ?? { moduleId: id });
  const actionIds = state.liveActions.filter((action) => names.includes(action.name)).map((action) => action.id);
  if (!actionIds.length) { reportAddOnFeedback(`No recommended Streamer.bot actions were found for ${id}. Import its package or choose the action manually.`, 'error', button); return; }
  state.addOnActionDrafts[id] = [...new Set([...(state.addOnActionDrafts[id] || []), ...actionIds])];
  await saveAddOnActionGrantsFor(id, button);
}

function removeAddOnActionDraft(event) {
  const button = event.currentTarget;
  const id = button.dataset.removeAddonActionModule;
  const actionId = button.dataset.removeAddonAction;
  state.addOnActionDrafts[id] = (state.addOnActionDrafts[id] || []).filter((candidate) => candidate !== actionId);
  renderAddOns();
  reportAddOnFeedback('Action removed from the draft. Save Grants to apply this change.', 'success', button);
}

async function saveAddOnActionGrants(event) {
  const button = event.currentTarget;
  await saveAddOnActionGrantsFor(button.dataset.saveAddonActionGrants, button);
}

async function saveAddOnActionGrantsFor(id, button) {
  const actionIds = state.addOnActionDrafts[id] || [];
  let live = false;
  try { live = Boolean((await api('/wizard/api/operations/health')).activeSession); } catch { /* The confirmation below is accurate either way. */ }
  // A running add-on picks up saved approvals immediately (no restart), including removals.
  const warning = `${live ? 'You are currently live. ' : ''}Allow ${id} to dispatch exactly ${actionIds.length} approved Streamer.bot action(s)? This takes effect immediately, and any action removed from the list stops working right away.`;
  if (!await confirmDialog(warning)) return;
  try {
    const saved = await api(`/wizard/api/addons/${encodeURIComponent(id)}/action-grants`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actionIds, approvedByCreator: true }) });
    const restartRequired = saved?.restartRequired !== false;
    if (restartRequired) markAddOnRestartRequired(id);
    delete state.addOnActionDrafts[id];
    await loadAddOns();
    reportAddOnFeedback(restartRequired
      ? `Action grants saved for ${id}. This extension is not running yet, so they apply when StreamBridge next starts it.`
      : `Action grants saved for ${id} and applied immediately. No restart is needed.`, 'success', button);
  } catch (error) { reportAddOnFeedback(`Action grants were not saved for ${id}: ${error.message}`, 'error', button); }
}

async function copyAddOnOverlayUrl(event) {
  const button = event.currentTarget;
  const id = button.dataset.copyAddonOverlay;
  const input = [...document.querySelectorAll('[data-addon-overlay-url]')].find((candidate) => candidate.dataset.addonOverlayUrl === id);
  if (!input) return;
  try { await navigator.clipboard.writeText(input.value); reportAddOnFeedback(`Overlay URL copied for ${id}.`, 'success', button); }
  catch { input.select(); reportAddOnFeedback('Clipboard access was unavailable. The overlay URL is selected for manual copy.', 'error', button); }
}

async function previewAddOnOverlay(event) {
  const button = event.currentTarget;
  const id = button.dataset.previewAddonOverlay;
  try {
    const clients = await waitForAddOnOverlayClient(id);
    await api(`/wizard/api/addons/${encodeURIComponent(id)}/overlay-preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const message = clients > 0
      ? `Exact-template preview sent for ${id}. Confirm it is visible in the intended OBS source before going live.`
      : `Preview was accepted for ${id}, but its browser source was not connected. Open or refresh that exact OBS browser-source URL and try again.`;
    reportAddOnFeedback(message, clients > 0 ? 'success' : 'error', button);
  } catch (error) { reportAddOnFeedback(`Preview failed for ${id}: ${error.message}`, 'error', button); }
}

async function hideAddOnOverlayPreview(event) {
  const button = event.currentTarget;
  const id = button.dataset.hideAddonOverlay;
  try {
    await api(`/wizard/api/addons/${encodeURIComponent(id)}/overlay-preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'hide' }) });
    reportAddOnFeedback(`Preview hidden for ${id}.`, 'success', button);
  } catch (error) { reportAddOnFeedback(`Preview could not be hidden for ${id}: ${error.message}`, 'error', button); }
}

byId('refresh-addons').addEventListener('click', loadAddOns);
byId('check-addon-updates').addEventListener('click', async () => {
  const button = byId('check-addon-updates');
  const status = byId('addon-update-state');
  button.disabled = true;
  status.setAttribute('aria-busy', 'true');
  status.textContent = 'Checking the official GitHub extension index...';
  try {
    const result = await api('/wizard/api/addons/updates/check', { method: 'POST' });
    state.addOnUpdates = result.available ? result : null;
    const updateAllButton = byId('update-all-compatible-addons');
    updateAllButton?.classList.toggle('hidden', !result.available || result.updateCount < 1);
    if (!result.available) status.textContent = `Extension update check unavailable: ${result.error}`;
    else {
      const message = result.revokedCount > 0
        ? `Warning: ${result.revokedCount} installed extension(s) are revoked. Disable them and review the official release before continuing.`
        : (result.updateCount > 0 ? `${result.updateCount} extension update(s) are available. Review each result below; nothing was downloaded or installed.` : 'No compatible extension updates were found. Nothing was downloaded or installed.');
      const releaseUrl = safeAddOnLink(result.releaseUrl);
      status.innerHTML = `${safe(message)}${releaseUrl ? ` <a href="${safe(releaseUrl)}" target="_blank" rel="noreferrer noopener">Open official release</a>` : ''}`;
    }
    renderAddOns();
  } catch (error) { status.textContent = error.message; }
  finally { status.removeAttribute('aria-busy'); button.disabled = false; }
});
byId('update-all-compatible-addons')?.addEventListener('click', installAllCompatibleAddOnUpdates);
document.querySelector('[data-view="addons"]').addEventListener('click', loadAddOns);
document.querySelector('[data-view="scene-roles"]')?.addEventListener('click', loadAddOns);
// The Add-ons page (optional packages and Scene roles) reads the same inventory, so opening it loads it too.
byId('refresh-viewer-foundation')?.addEventListener('click', loadViewerFoundation);
document.querySelector('[data-view="viewer-foundation"]')?.addEventListener('click', loadViewerFoundation);
byId('refresh-community-analytics')?.addEventListener('click', loadCommunityAnalytics);
document.querySelector('[data-view="community-analytics"]')?.addEventListener('click', loadCommunityAnalytics);
document.querySelector('[data-view="alerts"]')?.addEventListener('click', loadKofiDonationsIntegration);
// If navigation persistence restores the Add-ons page after a reload, authentication loads its
// inventory without requiring the creator to leave the page and return.
document.addEventListener('wizard:authenticated', () => {
  if (document.querySelector('[data-view="addons"]').classList.contains('active') || document.querySelector('[data-view="scene-roles"]')?.classList.contains('active')) void loadAddOns();
  if (document.querySelector('[data-view="viewer-foundation"]')?.classList.contains('active')) void loadViewerFoundation();
  if (document.querySelector('[data-view="community-analytics"]')?.classList.contains('active')) void loadCommunityAnalytics();
  if (document.querySelector('[data-view="alerts"]')?.classList.contains('active')) void loadKofiDonationsIntegration();
});
const ADD_ON_OVERLAY_PATHS = Object.freeze({
  'thsv.automated-shoutouts': '/overlay/shoutouts',
  'thsv.random-clip-player': '/overlay/clips',
  'thsv.subathon-timer': '/overlay/subathon',
  'thsv.starting-soon-countdown': '/overlay/countdown',
  'thsv.ad-break-companion': '/overlay/ad-break',
});

// Reward and action IDs get a Copy button, so an ID can be checked against Streamer.bot or Twitch without retyping it.
function isCopyableIdField(input) {
  if (input.type !== 'text' || input.closest('.copy-field')) return false;
  return /(?:Id|Ids)$/u.test(input.name || '') || /\bID\b/u.test(input.getAttribute('aria-label') || '');
}

function decorateCopyableIds(root) {
  for (const input of root.querySelectorAll('input[type="text"]')) {
    if (!isCopyableIdField(input)) continue;
    const wrapper = document.createElement('span');
    wrapper.className = 'copy-field';
    input.replaceWith(wrapper);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost compact copy-field-button';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', `Copy ${input.getAttribute('aria-label') || input.name || 'ID'}`);
    button.disabled = input.value.trim() === '';
    wrapper.append(input, button);
  }
}

document.addEventListener('input', (event) => {
  const field = event.target instanceof HTMLInputElement ? event.target.closest('.copy-field') : null;
  const button = field?.querySelector('.copy-field-button');
  if (button) button.disabled = event.target.value.trim() === '';
});
document.addEventListener('click', async (event) => {
  const button = event.target instanceof Element ? event.target.closest('.copy-field-button') : null;
  if (!button) return;
  event.preventDefault();
  const input = button.parentElement.querySelector('input');
  try { await navigator.clipboard.writeText(input.value.trim()); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy'; }, 1500); }
  catch { input.select(); reportAddOnFeedback('Clipboard access was unavailable. The ID is selected for manual copy.', 'error', button); }
});
new MutationObserver((records) => { for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) decorateCopyableIds(node); }).observe(document.documentElement, { childList: true, subtree: true });
// Scene Roles can be opened before Extensions has loaded; draw its scene pickers the first time the page shows.
(() => {
  const panel = document.querySelector('[data-panel="scene-roles"]');
  if (!panel) return;
  const drawIfEmpty = () => {
    const fields = panel.querySelector('[data-scene-role-fields]');
    if (panel.classList.contains('hidden') || !fields || fields.childElementCount) return;
    renderSceneRoles();
    if (typeof refreshSceneCatalogOnOpen === 'function') void refreshSceneCatalogOnOpen();
  };
  new MutationObserver(drawIfEmpty).observe(panel, { attributes: true, attributeFilter: ['class'] });
  drawIfEmpty();
})();
