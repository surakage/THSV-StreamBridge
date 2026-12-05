'use strict';
// StreamBridge's own pop-ups. The browser's confirm() showed "127.0.0.1:8787 says" with the browser's own buttons,
// which matched nothing else on the page, so every page asks through this themed card instead.
(function installStreamBridgeDialogs() {
  if (typeof window.confirmDialog === 'function') return;
  const DANGER = /^(remove|delete|clear|uninstall|block|reset|permanently|emergency|undo|lock|disable|stop)\b/iu;
  const VERBS = /^(add|allow|apply|approve|block|clear|create|delete|disable|display|download|dry-run|emergency-reset|enable|end|give|import|install|leave|let|link|lock|make|mark|move|open|permanently|prepare|remove|repair|replace|reset|restart|restore|save|set|show|start|uninstall|undo|update|use)\b/iu;
  const STYLE = `
.thsv-dialog{width:min(480px,calc(100vw - 32px));max-height:calc(100vh - 32px);border:1px solid var(--border,#33352a);border-radius:16px;background:var(--panel,#1c1d16);color:var(--text,#f2efe3);padding:0;box-shadow:0 18px 48px rgb(0 0 0 / .45)}
.thsv-dialog::backdrop{background:rgb(0 0 0 / .5)}
.thsv-dialog form{display:flex;flex-direction:column;gap:12px;margin:0;padding:22px 24px 20px}
dialog.thsv-dialog form h2{text-align:left;align-self:stretch;margin:0;font-size:1.12rem;line-height:1.35;font-weight:700}
.thsv-dialog p{text-align:left;margin:0;line-height:1.5;color:var(--muted,var(--text));white-space:pre-line;overflow-wrap:anywhere}
.thsv-dialog .thsv-dialog-body{max-height:min(50vh,360px);overflow:auto;display:grid;gap:8px}
.thsv-dialog input{width:100%;box-sizing:border-box;min-height:40px;padding:8px 12px;border-radius:10px;border:1px solid var(--input-border,var(--border));background:var(--input,transparent);color:inherit;font:inherit}
.thsv-dialog .thsv-dialog-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:10px;margin-top:6px}
.thsv-dialog .thsv-dialog-actions button{margin:0;min-height:40px;min-width:96px;padding:8px 20px;border-radius:99px;font:inherit;font-weight:800;cursor:pointer;border:1px solid var(--rim);color:var(--ink);background:radial-gradient(ellipse 60% 60% at 50% 50%,var(--fill),var(--fill) 60%,color-mix(in srgb,var(--fill) 96.5%,#000) 86%,color-mix(in srgb,var(--fill) 90%,#000));box-shadow:0 1px 2px rgba(0,0,0,.3);transform:none;filter:none}
.thsv-dialog .thsv-dialog-actions button:hover{filter:brightness(1.07)}
.thsv-dialog .thsv-dialog-actions button:active{filter:brightness(.94);box-shadow:none}
.thsv-dialog .thsv-dialog-actions button:focus-visible{outline:2px solid var(--accent,#4fd88f);outline-offset:2px}
.thsv-dialog [data-dialog-tone="cancel"]{--fill:#9cacc0;--ink:#101b27;--rim:#5d6f86}
.thsv-dialog [data-dialog-tone="main"]{--fill:#60dd97;--ink:#0c2b1a;--rim:#1f7d4c}
.thsv-dialog [data-dialog-tone="danger"]{--fill:#d54249;--ink:#fff;--rim:#9c2229}
:root[data-theme="light"] .thsv-dialog{box-shadow:0 18px 48px rgb(70 52 12 / .3)}
@media (prefers-reduced-motion:no-preference){.thsv-dialog[open]{animation:thsv-dialog-in .16s ease-out}@keyframes thsv-dialog-in{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}}`;

  function titleCase(word) { return word.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join('-'); }
  /** The question is the title; anything after it is the explanation. */
  function split(message) {
    const text = String(message ?? '').trim();
    const match = /^([^\n]*?[?.!])(\s+[\s\S]*)?$/u.exec(text);
    if (match && match[1].length <= 140) return { title: match[1].trim(), body: (match[2] || '').trim() };
    return { title: '', body: text };
  }
  /** The confirm button says what happens: "Remove", "Restart", "Import". OK when the message gives no verb. */
  function actionWord(title, body) {
    const first = (title || body).replace(/^["'“]/u, '').split(/\s/u)[0] || '';
    if (!VERBS.test(first)) return 'OK';
    const word = first.replace(/[^\p{L}-]/gu, '');
    if (/^permanently$/iu.test(word)) return 'Delete';
    if (/^dry-run$/iu.test(word)) return 'Dry Run';
    if (/^emergency-reset$/iu.test(word)) return 'Reset';
    if (/^(let|allow)$/iu.test(word)) return 'Allow';
    return titleCase(word);
  }
  function ensureStyle() {
    if (document.getElementById('thsv-dialog-style')) return;
    const style = document.createElement('style'); style.id = 'thsv-dialog-style'; style.textContent = STYLE;
    document.head.appendChild(style);
  }
  let queue = Promise.resolve();
  function open(kind, message, options = {}) {
    const run = () => new Promise((resolve) => {
      ensureStyle();
      const parts = split(message);
      const title = options.title || parts.title || (kind === 'alert' ? 'StreamBridge' : 'Are You Sure?');
      const body = options.title ? String(message ?? '') : parts.body;
      const ok = options.ok || (kind === 'confirm' ? actionWord(parts.title, parts.body) : 'OK');
      const tone = options.tone || (kind === 'confirm' && DANGER.test((parts.title || parts.body).replace(/^["'“]/u, '')) ? 'danger' : 'main');
      const dialog = document.createElement('dialog');
      dialog.className = 'thsv-dialog';
      dialog.setAttribute('aria-labelledby', 'thsv-dialog-title');
      const form = document.createElement('form'); form.method = 'dialog';
      const heading = document.createElement('h2'); heading.id = 'thsv-dialog-title'; heading.textContent = title; form.appendChild(heading);
      if (body) {
        const wrap = document.createElement('div'); wrap.className = 'thsv-dialog-body';
        for (const paragraph of body.split(/\n{2,}/u)) { const p = document.createElement('p'); p.textContent = paragraph; wrap.appendChild(p); }
        form.appendChild(wrap);
      }
      let input;
      if (kind === 'prompt') { input = document.createElement('input'); input.value = options.value ?? ''; input.setAttribute('aria-label', title); form.appendChild(input); }
      const actions = document.createElement('div'); actions.className = 'thsv-dialog-actions';
      let cancel;
      if (kind !== 'alert') {
        cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = options.cancel || 'Cancel'; cancel.dataset.dialogTone = 'cancel';
        cancel.addEventListener('click', () => finish(false)); actions.appendChild(cancel);
      }
      const accept = document.createElement('button'); accept.type = 'submit'; accept.textContent = ok; accept.dataset.dialogTone = tone; actions.appendChild(accept);
      form.appendChild(actions); dialog.appendChild(form);
      let done = false;
      function finish(value) {
        if (done) return; done = true;
        try { dialog.close(); } catch { /* Already closed. */ }
        dialog.remove();
        resolve(kind === 'prompt' ? (value ? input.value : null) : kind === 'alert' ? undefined : value);
      }
      form.addEventListener('submit', (event) => { event.preventDefault(); finish(true); });
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
      document.body.appendChild(dialog);
      dialog.showModal();
      // A risky choice starts on Cancel, so Enter never removes something by accident.
      (input || (tone === 'danger' && cancel ? cancel : accept)).focus();
    });
    const result = queue.then(run, run);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }
  window.confirmDialog = (message, options) => open('confirm', message, options);
  window.alertDialog = (message, options) => open('alert', message, options);
  window.promptDialog = (message, value, options) => open('prompt', message, { ...options, value });
})();
