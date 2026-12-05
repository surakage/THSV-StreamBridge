// Small interface helpers shared by every Wizard page.
// Number boxes get - and + buttons. They are pointer helpers only: keyboard and screen-reader users keep
// the number box itself (arrow keys work there), so the buttons are hidden from assistive technology and
// are spans rather than buttons, which keeps each <label> pointing at its number box.
(() => {
  'use strict';
  const nudge = (input, direction) => {
    if (input.disabled || input.readOnly) return;
    const before = input.value;
    try { if (direction > 0) input.stepUp(); else input.stepDown(); } catch { return; }
    if (input.value === before) return;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const control = (input, direction) => {
    const element = document.createElement('span');
    element.className = `stepper-button stepper-${direction > 0 ? 'up' : 'down'}`;
    element.setAttribute('aria-hidden', 'true');
    element.addEventListener('mousedown', (event) => event.preventDefault());
    element.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); nudge(input, direction); });
    return element;
  };
  // Sidebar icons, drawn inline because the Wizard's content policy only loads images from itself.
  const NAV_ICONS = {
    'overview': '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
    'setup-checklist': '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
    'platforms': '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M17 2l-5 5-5-5"/>',
    'blockers': '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    'streamerbot': '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>',
    'command-sync': '<path d="M4 17l6-5-6-5M12 19h8"/>',
    'timed-actions': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
    'chat-overlay': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    'live-captions': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>',
    'alerts': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    'viewer-foundation': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    'community-analytics': '<path d="M3 3v18h18M18 17V9M13 17V5M8 17v-3"/>',
    'extensions': '<path d="M12 2l9 5-9 5-9-5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
    'addons': '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/>',
    'addon-marketplace': '<path d="M3 9l1-5h16l1 5M3 9h18v11H3zM9 20v-6h6v6"/>',
    'ownership': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    'release-readiness': '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1zM12 15l-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/>',
    'diagnostics': '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    'facebook': '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
    'scene-connections': '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    'streamerbot-import': '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    'discord': '<path d="M8 8h8M8 12h5"/><path d="M4 4h16v12H9l-5 4z"/>',
    'overlay-widgets': '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 13v8M13 17h8"/>',
    'stream-widgets': '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="13" y="8" width="5" height="4" rx="1"/>',
    'live-confidence': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    'live-acceptance': '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    'troubleshooting':'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.8-2.8z"/>',
    'lock': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    'default': '<circle cx="12" cy="12" r="3"/>',
  };
  // The six menu groups get their own icons; the pages inside a group are plain text under it.
  const GROUP_ICONS = {
    'home': '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    'connections': '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    'chat': '<path d="M21 12a8 8 0 0 1-12 7l-5 1 1-4a8 8 0 1 1 16-4z"/>',
    'on-stream': '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>',
    'extensions': '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
    'health': '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  };
  const svgIcon = (paths, className) => {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', className);
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    icon.innerHTML = paths;
    return icon;
  };
  // Header: Guided setup and Report a bug live in one More menu, so the header keeps the few buttons used every day.
  const buildHeaderMenu = () => {
    const actions = document.querySelector('.wizard-header .header-actions');
    if (!actions || actions.querySelector('.header-more')) return;
    const items = ['workspace-mode-toggle', 'report-bug'].map((id) => document.getElementById(id)).filter(Boolean);
    if (items.length === 0) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'header-more';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'ghost header-more-toggle';
    toggle.dataset.feedbackSkip = '';
    toggle.setAttribute('aria-label', 'More');
    toggle.title = 'More';
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(svgIcon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', 'header-more-icon'));
    const menu = document.createElement('div');
    menu.className = 'header-more-menu';
    menu.id = 'header-more-menu';
    menu.hidden = true;
    toggle.setAttribute('aria-controls', menu.id);
    const setOpen = (open) => { menu.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); };
    toggle.addEventListener('click', () => setOpen(menu.hidden));
    menu.addEventListener('click', (event) => { if (event.target.closest('button')) setOpen(false); });
    document.addEventListener('click', (event) => { if (!menu.hidden && !wrapper.contains(event.target)) setOpen(false); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !menu.hidden) { setOpen(false); toggle.focus(); } });
    for (const item of items) menu.append(item);
    wrapper.append(toggle, menu);
    actions.append(wrapper);
  };
  const decorateNav = (root) => {
    for (const heading of root.querySelectorAll('.workspace > nav .nav-group')) {
      if (heading.querySelector(':scope > .nav-icon')) continue;
      heading.prepend(svgIcon(GROUP_ICONS[heading.dataset.navGroup] ?? NAV_ICONS.default, 'nav-icon'));
    }
    for (const button of root.querySelectorAll('.workspace > nav .nav')) {
      // Page code sometimes rewrites a button's text, which drops the icon, so check for it each time.
      if (button.querySelector(':scope > .nav-icon')) continue;
      const key = button.classList.contains('lock') ? 'lock' : button.dataset.view;
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'nav-icon');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke', 'currentColor');
      icon.setAttribute('stroke-width', '2');
      icon.setAttribute('stroke-linecap', 'round');
      icon.setAttribute('stroke-linejoin', 'round');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      icon.innerHTML = NAV_ICONS[key] ?? NAV_ICONS.default;
      button.prepend(icon);
    }
  };
  // Short choice lists (2 to 4 short options) become a row of pill buttons. The select stays in the form,
  // hidden, so saving and the page's own change handlers work unchanged.
  const segment = (select) => {
    const options = [...select.options];
    if (select.multiple || options.length < 2 || options.length > 4 || options.some((option) => option.text.trim().length > 18 || option.disabled)) return;
    // Pickers filled from the creator's own data (webhooks, actions, scenes, sounds…) grow over time and start with a
    // blank "Choose…" entry. They stay a dropdown, so a long list scrolls instead of wrapping into rows of pills.
    if (select.dataset.picker === 'true' || select.hasAttribute('data-discord-webhook-picker') || options.some((option) => option.value === '') || /webhook|action|scene|source|reward|sound|voice|device|account|channel/iu.test(`${select.name} ${select.id}`)) return;
    select.dataset.segmented = 'true';
    const label = select.closest('label');
    const group = document.createElement('div');
    group.className = 'segmented';
    // The pills are a mouse and touch shortcut. The select stays the one labelled, keyboard and screen-reader control,
    // so the pills sit after the label (not inside it) and are hidden from assistive technology.
    group.setAttribute('aria-hidden', 'true');
    const sync = () => { for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.value === select.value)); };
    for (const option of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'segmented-option';
      button.tabIndex = -1;
      button.dataset.value = option.value;
      button.textContent = option.text.trim();
      button.addEventListener('click', () => {
        if (select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      group.append(button);
    }
    select.addEventListener('change', sync);
    select.classList.add('segmented-source');
    (label || select).after(group);
    sync();
  };
  // Long pages get an "On this page" bar and a "Part N" label on each top-level card, so the parts read as
  // separate steps instead of one long scroll. Pages with fewer than three titled parts are left alone.
  const sectionTitle = (section) => section.querySelector(':scope > .title-row h3, :scope > h3, :scope > summary strong, :scope > .title-row h4');
  const outlinePage = (panel) => {
    if (panel.dataset.outline === 'off' || PAGE_TABS[panel.dataset.panel] || panel.querySelector(':scope > .page-sections')) return;
    const parts = [...panel.querySelectorAll(':scope > section.transaction, :scope > details.transaction')].filter((section) => sectionTitle(section)?.textContent.trim());
    if (parts.length < 3) return;
    const bar = document.createElement('nav');
    bar.className = 'page-sections';
    bar.setAttribute('aria-label', 'On this page');
    const label = document.createElement('span');
    label.className = 'page-sections-label';
    label.textContent = 'On this page';
    bar.append(label);
    parts.forEach((section, index) => {
      const title = sectionTitle(section);
      section.dataset.partNumber = String(index + 1);
      if (!title.previousElementSibling?.classList.contains('part-label')) {
        const part = document.createElement('span');
        part.className = 'part-label';
        part.textContent = `Part ${index + 1}`;
        title.before(part);
      }
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'ghost compact page-section-link';
      link.textContent = `${index + 1}. ${title.textContent.trim()}`;
      link.addEventListener('click', () => {
        if (section.tagName === 'DETAILS') section.open = true;
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        (title.closest('summary') ?? title).focus?.({ preventScroll: true });
      });
      bar.append(link);
    });
    const heading = panel.querySelector(':scope > .title-row, :scope > .page-header, :scope > h2');
    if (heading) heading.after(bar); else panel.prepend(bar);
  };
  // Page tabs. Long pages split into a few tabs so only one part shows at a time. Each tab lists the
  // page's own blocks by selector; blocks no tab names (headers, notices, save rows) stay on every tab.
  // Nothing is removed: a hidden tab's blocks get data-tab-hidden, and focusing or scrolling to anything
  // inside one switches to its tab first. html[data-all-tabs] shows every tab at once.
  const PAGE_TABS = {
    'overview': [
      ['today', 'Today', ':scope > .streaming-app-strip, :scope > .update-strip, :scope > .connection-center, :scope > .go-live-check, :scope > #overview-cards'],
      ['account', 'Your StreamBridge', ':scope > .start-group:not(.start-group-wide)'],
      ['backups', 'Backups', ':scope > .start-group-wide'],
    ],
    'scene-connections': [
      ['connections', 'Connections', ':scope > .direct-connections-card'],
      ['lights', 'Scene Lights', ':scope > #key-lights'],
    ],
    'streamerbot-import': [
      ['import', 'Import', ':scope > .universal-import-card'],
      ['imported', 'Imported', ':scope > details.form-section'],
    ],
    'command-sync': [
      ['viewers', 'Viewer Commands', ':scope > .command-directory-card:nth-of-type(1)'],
      ['mods', 'Moderator Commands', ':scope > .command-directory-card:nth-of-type(2)'],
    ],
    'discord': [
      ['webhooks', 'Webhooks', ':scope > #discord-webhooks'],
      ['screenshots', 'Screenshots', ':scope > #discord-screenshots'],
    ],
    'chat-overlay': [
      ['look', 'Chat Look', ':scope > #chat-overlay-form'],
      ['source', 'Browser Source', ':scope > div.transaction'],
    ],
    'overlay-widgets': [
      ['setup', 'Set Up', ':scope > #overlay-setup-assistant'],
      ['theme', 'Theme', ':scope > #overlay-theme'],
    ],
    'live-captions': [
      ['captions', 'Captions', ':scope > #live-captions-form'],
      ['source', 'Browser Source', ':scope > div.transaction'],
    ],
    'alerts': [
      ['alerts', 'Alerts', ':scope > .alert-platform-guide, :scope > .alert-editor'],
      ['settings', 'Settings', ':scope > #alert-global-form, :scope > details.form-section'],
    ],
    'addons': [
      ['extensions', 'Extensions', '#addon-list > .main-feature-hub'],
      ['app', 'Streaming App', '#addon-list > .broadcast-app-compatibility'],
    ],
    'viewer-foundation': [
      ['settings', 'Settings', '.viewer-foundation-integration > .addon-settings-shell'],
      ['points', 'Points list', '.viewer-foundation-integration > .points-manager'],
      ['advanced', 'Advanced', '.viewer-foundation-integration > details.form-section:not(.addon-step)'],
    ],
    'community-analytics': [
      ['snapshot', 'Snapshot', '.community-analytics-integration > .analytics-admin'],
      ['settings', 'Settings', '.community-analytics-integration > .addon-settings-shell'],
      ['recaps', 'Monthly Recaps', ':scope > section.transaction'],
    ],
    'live-confidence': [
      ['installed', 'Installed', '.operations-grid > section:nth-of-type(1)'],
      ['health', 'Live Health', '.operations-grid > section:nth-of-type(2)'],
      ['rehearsal', 'Rehearsal', '.operations-grid > section:nth-of-type(3)'],
      ['timeline', 'Timeline', '.operations-grid > section:nth-of-type(4)'],
      ['report', 'Report', '.operations-grid > section:nth-of-type(5)'],
    ],
    'troubleshooting': [
      ['triggers', 'Triggers', ':scope > section.transaction:nth-of-type(1)'],
      ['build', 'Build', ':scope > section.transaction:nth-of-type(2)'],
      ['advanced', 'Advanced', ':scope > details.diagnostics-advanced'],
      ['developer', 'Developer', ':scope > section.transaction:nth-of-type(3)'],
    ],
  };
  const TAB_STORE = 'thsv.streambridge.wizard.page-tab.v1';
  const savedTabs = (() => { try { return JSON.parse(sessionStorage.getItem(TAB_STORE) ?? '{}') ?? {}; } catch { return {}; } })();
  const saveTab = (view, key) => { savedTabs[view] = key; try { sessionStorage.setItem(TAB_STORE, JSON.stringify(savedTabs)); } catch { /* Private window. */ } };
  const absent = (element) => element.hidden || element.classList.contains('hidden') || element.classList.contains('mode-hidden');
  const tabParts = (panel) => (PAGE_TABS[panel.dataset.panel] ?? [])
    .map(([key, label, selector]) => ({ key, label, elements: [...panel.querySelectorAll(selector)].filter((element) => !absent(element)) }))
    .filter((tab) => tab.elements.length);
  const showTab = (panel, key, { opened = false } = {}) => {
    const tabs = tabParts(panel);
    for (const tab of tabs) {
      const on = tab.key === key;
      for (const element of tab.elements) {
        element.dataset.tabPane = tab.key;
        element.toggleAttribute('data-tab-hidden', !on);
        if (on && opened && element.tagName === 'DETAILS') element.open = true;
      }
    }
    for (const button of panel.querySelectorAll(':scope > .page-tabs [role="tab"]')) {
      const on = button.dataset.tab === key;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
    }
  };
  const buildTabs = (panel) => {
    if (!PAGE_TABS[panel.dataset.panel]) return;
    const tabs = tabParts(panel);
    let bar = panel.querySelector(':scope > .page-tabs');
    if (tabs.length < 2) {
      bar?.remove();
      for (const element of panel.querySelectorAll('[data-tab-hidden]')) element.removeAttribute('data-tab-hidden');
      return;
    }
    const signature = tabs.map((tab) => tab.key).join(' ');
    if (!bar || bar.dataset.tabs !== signature) {
      bar?.remove();
      bar = document.createElement('div');
      bar.className = 'page-tabs';
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', 'Page parts');
      bar.dataset.tabs = signature;
      for (const tab of tabs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'page-tab';
        button.dataset.feedbackSkip = '';
        button.setAttribute('role', 'tab');
        button.dataset.tab = tab.key;
        button.textContent = tab.label;
        button.addEventListener('click', () => { saveTab(panel.dataset.panel, tab.key); showTab(panel, tab.key, { opened: true }); });
        bar.append(button);
      }
      bar.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const buttons = [...bar.querySelectorAll('[role="tab"]')];
        const index = buttons.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next].focus();
        buttons[next].click();
      });
      const heading = panel.querySelector(':scope > .page-header, :scope > .title-row');
      if (heading) heading.after(bar); else panel.prepend(bar);
    }
    const picked = panel.querySelector(':scope > .page-tabs [aria-selected="true"]')?.dataset.tab ?? savedTabs[panel.dataset.panel];
    showTab(panel, tabs.some((tab) => tab.key === picked) ? picked : tabs[0].key);
  };
  // Anything that jumps to a field (a Fix button, a search result, a test) lands on that field's tab first.
  const revealTab = (element) => {
    const pane = element instanceof Element ? element.closest('[data-tab-hidden]') : null;
    const panel = pane?.closest('.view[data-panel]');
    if (!pane || !panel) return;
    showTab(panel, pane.dataset.tabPane);
  };
  for (const [prototype, name] of [[Element.prototype, 'scrollIntoView'], [HTMLElement.prototype, 'focus']]) {
    const original = prototype[name];
    prototype[name] = function (...args) { revealTab(this); return original.apply(this, args); };
  }
  let tabsQueued = false;
  const queueTabs = () => {
    if (tabsQueued) return;
    tabsQueued = true;
    requestAnimationFrame(() => { tabsQueued = false; for (const panel of document.querySelectorAll('.view[data-panel]')) buildTabs(panel); });
  };
  // More options. Settings most people never change fold away below the everyday ones. The fields stay in
  // their form, so saving works as before, and an invalid folded field opens its fold on submit.
  const FOLDS = [
    { form: '#direct-connection-form', key: 'scene-connections', fields: ['[name="rotationReminderDays"]', '[name="latencyWarningMs"]', '[name="enabled"]'], before: ':scope > .button-row' },
    { form: '#live-captions-form .detail-grid', key: 'live-captions-tuning', fields: ['[name="minimumConfidence"]', '[name="alternativeConfidenceTolerance"]', '[name="useAlternatives"]', '[name="accentCorrections"]', '[name="maximumCharacters"]', '[name="durationSeconds"]', '[name="repeatSuppressionSeconds"]'], before: ':scope > p.notice' },
    { form: '#discord-screenshots-form', key: 'discord-screenshots', fields: ['#discord-screenshots-username', '#discord-screenshots-avatar', '#discord-screenshots-window', '#discord-screenshots-as-viewer'], before: ':scope > .screenshot-capture' },
  ];
  // Chat Overlay: style, size and colours stay on screen; names, events and ignored names fold under More Options.
  const foldChatOverlay = () => {
    const form = document.querySelector('#chat-overlay-form');
    if (!form || form.querySelector(':scope > .more-options')) return;
    const sections = [...form.querySelectorAll(':scope > details.form-section')];
    const rare = sections.slice(2);
    if (!rare.length) return;
    const details = document.createElement('details');
    details.className = 'more-options';
    details.dataset.disclosureKey = 'fold:chat-overlay';
    const summary = document.createElement('summary');
    summary.textContent = 'More Options';
    details.append(summary);
    rare[0].before(details);
    details.append(...rare);
    details.addEventListener('invalid', (event) => { details.open = true; event.target.closest?.('details.form-section')?.setAttribute('open', ''); }, true);
  };
  // Scene Connections: discovery, reliability, maintenance, dry runs, backups and activity sit together under one Advanced fold.
  const foldConnectionTools = () => {
    const keys = ['find', 'reliability', 'profiles', 'dry-run', 'backup', 'activity'].map((key) => `[data-disclosure-key="panel:streamerbot:${key}"]`).join(',');
    const parts = [...document.querySelectorAll(keys)];
    if (!parts.length || parts[0].closest('.connection-tools')) return;
    const details = document.createElement('details');
    details.className = 'more-options connection-tools';
    details.dataset.disclosureKey = 'fold:connection-tools';
    const summary = document.createElement('summary');
    summary.textContent = 'Advanced';
    details.append(summary);
    parts[0].before(details);
    details.append(...parts);
  };
  const foldRareSettings = () => {
    for (const fold of FOLDS) {
      const form = document.querySelector(fold.form);
      if (!form || form.querySelector(':scope > .more-options')) continue;
      const rows = fold.fields.map((selector) => form.querySelector(selector)?.closest('label')).filter(Boolean);
      if (!rows.length) continue;
      const details = document.createElement('details');
      details.className = 'more-options full-row facebook-full';
      details.dataset.disclosureKey = `fold:${fold.key}`;
      const summary = document.createElement('summary');
      summary.textContent = 'More Options';
      const grid = document.createElement('div');
      grid.className = `${form.className} more-options-grid`;
      details.append(summary, grid);
      (form.querySelector(fold.before) ?? rows.at(-1).nextSibling)?.before(details);
      if (!details.isConnected) form.append(details);
      grid.append(...rows);
      details.addEventListener('invalid', () => { details.open = true; }, true);
    }
  };
  // Button colors, as in SprigCast: Save is green, Delete and Remove are red, Test and Check are blue, the
  // page's main action keeps the accent and every other button is a plain raised one. Menus, tabs, chips and
  // pickers draw their own buttons and are left alone.
  const TONE_SKIP = '.workspace > nav, .page-tabs, .page-switch, .language-menu, .header-more-menu, .alert-tree, .extension-filter-bar, .segmented, .stepper, .header-actions, .wizard-feedback';
  const TONE_SKIP_CLASS = /\b(nav|page-tab|page-switch-tab|entity-item|segmented-option|addon-tab|stepper-button|clamp-toggle|chip|link-button|tab)\b/;
  // One colour per job, as on SprigCast's colour sheet (user 2026-12-04): a streamer knows what a button does by its
  // colour before reading it. Green Save/Create/Add/Start, Red Remove/Delete, Sky Blue Apply/Test, Amber Defaults/
  // Reset, Slate Cancel, Orange Settings, Indigo Search, Violet More/Menu, Blue Details/Help; everything else plain.
  const TONE_WORDS = [
    ['danger', /^(delete|remove|clear|uninstall|disconnect|revoke|forget|erase|discard|unpublish|prune|sign out|block|end session)\b/i],
    ['defaults', /^(reset|defaults|restore defaults|use defaults)\b/i],
    ['cancel', /^(cancel|back|later|not now|skip|close)\b/i],
    ['save', /^(save|keep|create|add|start|go live|install|enable|connect|activate|import|approve|update now|unlock|pair)\b/i],
    ['test', /^(test|apply|check|preview|try|verify|send a test|repair|back up and repair|apply repair)\b/i],
    ['settings', /^(settings|options|configure|set up)\b/i],
    ['search', /^(search|find|detect|scan)\b/i],
    ['menu', /^(more|menu)\b/i],
    ['info', /^(details|tips|help|learn|guide|info|show more|show less)\b/i],
  ];
  const toneButtons = (root) => {
    const buttons = root instanceof HTMLButtonElement ? [root] : root.querySelectorAll ? root.querySelectorAll('button:not([data-tone])') : [];
    for (const button of buttons) {
      if (button.dataset.tone || TONE_SKIP_CLASS.test(button.className) || button.closest(TONE_SKIP) || button.getAttribute('role') === 'tab' || button.getAttribute('role') === 'option') continue;
      const words = button.textContent.trim();
      const match = button.classList.contains('danger') ? 'danger' : TONE_WORDS.find(([, pattern]) => pattern.test(words))?.[0];
      button.dataset.tone = match ?? (button.type === 'submit' && !button.classList.contains('ghost') ? 'save' : 'plain');
    }
  };
  // Header icons: one drawn line set (the menu's own style) instead of text symbols, and each icon-only button is
  // SprigCast's raised round disc with a light icon in both themes.
  const cleanIcons = () => {
    const restart = document.querySelector('#restart-bridge > span[aria-hidden="true"]');
    if (restart && !restart.querySelector('svg')) { restart.textContent = ''; restart.append(svgIcon('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>', 'button-icon')); }
    const theme = document.getElementById('theme-toggle');
    if (theme && !theme.querySelector('svg')) {
      theme.prepend(
        svgIcon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 'button-icon theme-sun'),
        svgIcon('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>', 'button-icon theme-moon'),
      );
    }
  };
  // Few-click setup. Each overlay and widget card gets "Add to OBS" (or SprigCast / Streamlabs Desktop): one click
  // puts that one browser source, at its size, into the "StreamBridge Overlays" scene through the saved connection.
  // Existing scenes and sources are never changed. Copy URL stays for anyone adding it by hand.
  const addOneToApp = async (button) => {
    const id = button.dataset.overlayAddApp;
    const words = (text) => (typeof overlayToolWords === 'function' ? overlayToolWords(text) : text);
    const source = (typeof overlaySourceCatalog === 'function' ? overlaySourceCatalog() : []).find((entry) => entry.id === id);
    if (!source || typeof api !== 'function') return;
    if (typeof streamerIsLive === 'function' && streamerIsLive()) { showWizardFeedback?.('Add it after your stream, not while you are live.', 'warning', button); return; }
    button.disabled = true;
    try {
      const result = await api('/wizard/api/broadcast-connections/obs/add-overlays', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: overlayToolApp(), sceneName: 'StreamBridge Overlays', sources: [{ name: source.name, url: new URL(source.path, bridgeOrigin).href, width: source.width, height: source.height }] }) });
      const setup = readOverlaySetupState(); setup.verified[source.id] = true; saveOverlaySetupState(setup); renderOverlaySetupAssistant();
      showWizardFeedback(words((result.added || []).length ? `Added ${source.name} to the StreamBridge Overlays scene in OBS.` : `${source.name} is already in OBS. Nothing changed.`), 'success', button);
    } catch (error) {
      showWizardFeedback(`${error.message} ${words('Check Scene Connections, or use Copy URL.')}`, 'warning', button);
    } finally { button.disabled = false; }
  };
  // The single-source cards (Alerts, Chat Overlay, Closed Captions) get the same button beside Copy Source URL.
  const SOURCE_COPY_BUTTONS = [['[data-copy-overlay-url="alert-source-url"]', 'core-alerts'], ['[data-copy-overlay-url="chat-source-url"]', 'core-chat'], ['#copy-live-captions-url', 'core-live-captions']];
  const addAppButton = (id) => {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'compact';
    add.dataset.overlayAddApp = id;
    add.dataset.tone = 'main';
    add.textContent = typeof overlayToolWords === 'function' ? overlayToolWords('Add to OBS') : 'Add to OBS';
    add.addEventListener('click', () => void addOneToApp(add));
    return add;
  };
  const addAppButtons = (root) => {
    if (typeof overlaySourceCatalog !== 'function' || !root.querySelectorAll) return;
    for (const [selector, id] of SOURCE_COPY_BUTTONS) {
      const copy = root.querySelector(selector);
      if (!copy || copy.parentElement.querySelector(`[data-overlay-add-app="${id}"]`)) continue;
      // Keep the pair in a spaced button row; a bare copy button sits in a plain block where they would touch.
      let row = copy.parentElement;
      if (!row.matches('.button-row')) { row = document.createElement('div'); row.className = 'button-row source-actions'; copy.before(row); row.append(copy); }
      copy.before(addAppButton(id));
    }
    for (const actions of root.querySelectorAll('.overlay-card-actions')) {
      const test = actions.querySelector('[data-overlay-test]');
      if (!test || actions.querySelector('[data-overlay-add-app]')) continue;
      actions.prepend(addAppButton(test.dataset.overlayTest));
    }
  };
  // Timed actions start from a ready-made timer: one click fills the form, then edit the words and Save.
  const TIMER_STARTS = [['social-rotation', 'Socials'], ['community-links', 'Community'], ['rules-help', 'Rules'], ['support', 'Support'], ['schedule', 'Schedule'], ['hydration', 'Hydrate'], ['stretch', 'Stretch'], ['custom', 'Blank']];
  const timerQuickStarts = () => {
    const empty = document.getElementById('timed-action-editor-empty');
    if (!empty || empty.querySelector('.quick-starts')) return;
    const box = document.createElement('div');
    box.className = 'quick-starts';
    const label = document.createElement('p');
    label.className = 'quick-starts-label';
    label.textContent = 'Start from';
    box.append(label);
    for (const [template, name] of TIMER_STARTS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ghost compact quick-start';
      button.dataset.timerStart = template;
      button.dataset.tone = template === 'custom' ? 'plain' : 'main';
      button.textContent = name;
      button.addEventListener('click', () => {
        document.getElementById('new-timed-action-entry')?.click();
        const form = document.getElementById('timed-action-form');
        if (!form?.elements.template) return;
        form.elements.template.value = template;
        document.getElementById('apply-timer-template')?.click();
        form.elements.name?.focus();
      });
      box.append(button);
    }
    empty.append(box);
  };
  // Buttons side by side outside a flex or grid row would touch; give them the same gap a button row has.
  const spaceLooseButtons = (root) => {
    if (!root.querySelectorAll) return;
    for (const button of root.querySelectorAll(':is(button, a.button-link) + :is(button, a.button-link)')) {
      const parent = button.parentElement;
      if (parent && !/flex|grid/u.test(getComputedStyle(parent).display)) button.classList.add('loose-gap');
    }
  };
  // Long help text reads as a wall. Paragraphs over about 24 words show two lines and a Show More link;
  // status lines (they change while you work) and text holding controls stay as they are.
  const LONG_TEXT_WORDS = 24;
  // Help under a field and a section's one-line summary show a single line once they pass about 14 words.
  const QUIET_TEXT_WORDS = 14;
  // The same help line under several fields (for example "Add, rename or test webhooks under Discord > Webhooks")
  // shows once per section; later copies hide.
  const helpText = (element) => (element.querySelector(':scope > .clamp-inner') ?? element).textContent.trim().replace(/\s+/gu, ' ');
  const hideRepeatedHelp = (root) => {
    if (!root.querySelectorAll) return;
    const containers = new Set();
    for (const text of [...(root.matches?.('.view :is(p, small, .hint)') ? [root] : []), ...root.querySelectorAll('.view :is(p, small, .hint)')]) {
      const container = text.closest('details, .addon-tab-panel, section, .view');
      if (container) containers.add(container);
    }
    for (const container of containers) {
      const seen = new Set();
      for (const text of container.querySelectorAll(':is(p, small, .hint):not([role="status"]):not([aria-live])')) {
        if (text.closest('details, .addon-tab-panel, section, .view') !== container) continue;
        if (text.closest('[role="status"], [aria-live], .overlay-card-preview, summary') || text.querySelector('input, select, textarea, a, p')) continue;
        const words = helpText(text);
        if (words.split(' ').length < 6) continue;
        const repeat = seen.has(words);
        text.classList.toggle('repeat-help', repeat);
        seen.add(words);
      }
    }
  };
  const clampLongText = (root) => {
    if (!root.querySelectorAll) return;
    const LONG_TEXT = '.view :is(p, small, .hint):not(.clamp-text):not(.auto-clamp):not([role="status"]):not([aria-live])';
    for (const text of [...(root.matches?.(LONG_TEXT) ? [root] : []), ...root.querySelectorAll(LONG_TEXT)]) {
      if (text.closest('[role="status"], [aria-live], .clamp-text, .auto-clamp, .overlay-card-preview, pre, dialog, .login') || text.querySelector('input, select, textarea, button:not(.auto-clamp-toggle), a.button-link, p')) continue;
      const quiet = Boolean(text.closest('label, summary'));
      if ((text.textContent || '').trim().split(/\s+/u).length <= (quiet ? QUIET_TEXT_WORDS : LONG_TEXT_WORDS)) continue;
      // The clamp sits on an inner span, so a callout's own padding or display rules never show a cut third line.
      const inner = document.createElement('span');
      inner.className = 'clamp-inner';
      inner.append(...text.childNodes);
      text.append(inner);
      text.classList.add('auto-clamp');
      // Help inside a field's label or a section title can't hold a button (it would share the field's name or fold the
      // section): a field's help opens while the field is in use; the full text is also its tooltip.
      if (quiet) { text.classList.add('clamp-quiet'); text.title = (text.textContent || '').trim().replace(/\s+/gu, ' '); continue; }
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'clamp-toggle auto-clamp-toggle';
      toggle.dataset.clampToggle = '';
      toggle.textContent = 'Show More';
      // Inside the paragraph, so it lines up with the text and adds no gap of its own. Show More opens the span before it.
      text.append(toggle);
    }
  };
  // Tips: help under fields and under section titles hides until the Tips switch in the header is on, so pages show
  // the settings themselves. Warnings, errors and status lines always show.
  const TIPS_KEY = 'thsv.wizard.showTips';
  const FIELD_HELP = '.view :is(label > small, label > .hint, summary small):not(.error):not([role="status"]):not([aria-live]):not(.addon-choice-off):not(.field-help)';
  const markFieldHelp = (root) => {
    if (!root.querySelectorAll) return;
    for (const help of [...(root.matches?.(FIELD_HELP) ? [root] : []), ...root.querySelectorAll(FIELD_HELP)]) {
      if (help.closest('[role="status"], [aria-live]') || help.querySelector('input, select, textarea, button')) continue;
      help.classList.add('field-help');
    }
  };
  const readTips = () => { try { return localStorage.getItem(TIPS_KEY) === 'on'; } catch { return false; } };
  const applyTips = (on) => {
    document.documentElement.dataset.tips = on ? 'on' : 'off';
    const button = document.getElementById('tips-toggle');
    if (button) { button.setAttribute('aria-pressed', String(on)); button.title = on ? 'Hide the help under each setting' : 'Show help under each setting'; }
  };
  const addTipsToggle = () => {
    if (document.getElementById('tips-toggle')) return;
    const theme = document.getElementById('theme-toggle');
    if (!theme) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'tips-toggle';
    button.className = 'ghost tips-toggle';
    button.textContent = 'Tips';
    button.addEventListener('click', () => {
      const on = document.documentElement.dataset.tips !== 'on';
      try { localStorage.setItem(TIPS_KEY, on ? 'on' : 'off'); } catch { /* Tips still switch for this visit. */ }
      applyTips(on);
    });
    theme.before(button);
    applyTips(readTips());
  };
  const enhance = (root) => {
    addAppButtons(root);
    markFieldHelp(root);
    clampLongText(root);
    hideRepeatedHelp(root);
    toneButtons(root);
    spaceLooseButtons(root);
    for (const select of root.querySelectorAll('.addon-setting select:not([data-segmented]):not([data-scene-catalog-select])')) segment(select);
    for (const input of root.querySelectorAll('input[type="number"]:not([data-stepper])')) {
      input.dataset.stepper = 'true';
      const wrapper = document.createElement('span');
      wrapper.className = 'stepper';
      input.replaceWith(wrapper);
      wrapper.append(control(input, -1), input, control(input, 1));
    }
  };
  // Pages that belong together share one menu item and a switch at the top (Platforms | Facebook, Connection | Import,
  // Checks | Live | Repair). Each part keeps its own page underneath, so links and saved places still work.
  const PAGE_GROUPS = [
    [['platforms', 'Platforms'], ['facebook', 'Facebook']],
    [['streamerbot', 'Connection'], ['streamerbot-import', 'Import']],
    [['diagnostics', 'Checks'], ['live-confidence', 'Live'], ['troubleshooting', 'Repair']],
  ];
  const navFor = (view) => document.querySelector(`.workspace>nav [data-view="${view}"]`);
  const syncPageGroups = () => {
    for (const group of PAGE_GROUPS) {
      const [leader] = group[0];
      const leaderNav = navFor(leader);
      if (!leaderNav) continue;
      const current = group.find(([view]) => !document.querySelector(`.view[data-panel="${view}"]`)?.classList.contains('hidden'))?.[0];
      for (const [view] of group.slice(1)) navFor(view)?.classList.add('nav-merged');
      if (current && current !== leader) { leaderNav.classList.add('active'); leaderNav.setAttribute('aria-current', 'page'); }
      for (const [view] of group) {
        const panel = document.querySelector(`.view[data-panel="${view}"]`);
        if (!panel) continue;
        let bar = panel.querySelector(':scope > .page-switch');
        if (!bar) {
          bar = document.createElement('div');
          bar.className = 'page-switch';
          bar.setAttribute('role', 'tablist');
          bar.setAttribute('aria-label', 'Page');
          for (const [target, label] of group) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'page-switch-tab';
            button.dataset.feedbackSkip = '';
            button.dataset.switchView = target;
            button.setAttribute('role', 'tab');
            button.textContent = label;
            const selected = target === view;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            button.addEventListener('click', () => { if (target !== view) window.activatePanel?.(target); });
            bar.append(button);
          }
          panel.prepend(bar);
        }
        // Only show a part the menu would show (developer pages and mode-hidden pages stay out).
        for (const button of bar.querySelectorAll('[data-switch-view]')) {
          const nav = navFor(button.dataset.switchView);
          button.hidden = button.dataset.switchView !== view && (!nav || nav.classList.contains('mode-hidden') || (nav.classList.contains('hidden') && !nav.classList.contains('nav-merged')));
        }
        // One part on its own needs no switch.
        bar.hidden = [...bar.querySelectorAll('[data-switch-view]')].filter((button) => !button.hidden).length < 2;
      }
    }
  };
  const start = () => {
    addTipsToggle();
    enhance(document);
    buildHeaderMenu();
    foldRareSettings();
    foldChatOverlay();
    foldConnectionTools();
    cleanIcons();
    timerQuickStarts();
    decorateNav(document);
    syncPageGroups();
    for (const panel of document.querySelectorAll('.view[data-panel]')) { buildTabs(panel); outlinePage(panel); }
    for (const panel of document.querySelectorAll('.view[data-panel]')) new MutationObserver(syncPageGroups).observe(panel, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver((records) => {
      decorateNav(document);
      queueTabs();
      for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) enhance(node.matches('input') ? node.parentElement ?? node : node);
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
