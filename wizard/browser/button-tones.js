'use strict';
// One colour per job on the pop-out pages, as in the Wizard and SprigCast's colour sheet (user 2026-12-04): each
// button gets data-tone from what it says, and stream-info.css colours it. Tabs, chips and pickers keep their own look.
(function toneStreamBridgeButtons() {
  const SKIP = '[role=tab],[role=option],[role=radio],.tabs,.profiles,.chips,.segmented,[data-tab]';
  const WORDS = [
    ['danger', /^(delete|remove|clear|uninstall|disconnect|revoke|forget|erase|discard|block|sign out|end|stop|skip song|ban)\b/i],
    ['defaults', /^(reset|defaults|restore defaults|use defaults)\b/i],
    ['cancel', /^(cancel|back|later|not now|close)\b/i],
    ['save', /^(save|keep|create|add|start|go live|install|enable|connect|activate|import|approve|unlock|use this window|give|award|run|play|resume|send)\b/i],
    ['test', /^(test|apply|check|preview|try|verify|refresh)\b/i],
    ['settings', /^(settings|options)\b/i],
    ['search', /^(search|find)\b/i],
    ['menu', /^(more|menu)\b/i],
    ['info', /^(details|tips|help|info|show more|show less)\b/i],
  ];
  function tone(root) {
    const buttons = root instanceof HTMLButtonElement ? [root] : root.querySelectorAll ? root.querySelectorAll('button') : [];
    for (const button of buttons) {
      if (button.closest(SKIP) || button.closest('.thsv-dialog')) continue;
      const words = (button.textContent || '').trim();
      const match = button.classList.contains('danger') ? 'danger' : WORDS.find(([, pattern]) => pattern.test(words))?.[0];
      const next = match ?? (button.type === 'submit' && !button.classList.contains('ghost') ? 'save' : 'plain');
      if (button.dataset.tone !== next) button.dataset.tone = next;
    }
  }
  const start = () => {
    tone(document.body);
    new MutationObserver((records) => { for (const record of records) { if (record.type === 'characterData') { const button = record.target.parentElement?.closest('button'); if (button) tone(button); } for (const node of record.addedNodes) if (node instanceof Element) tone(node.closest('button') ?? node); } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
