import { expect, test as base, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STREAMBRIDGE_VERSION } from '../../bridge/version.js';

const TOKEN = 'playwright-control-token-with-32-characters';

async function reservePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!port) throw new Error('Could not reserve a browser-test server port.');
  return port;
}

async function waitForServer(url: string, child: ReturnType<typeof spawn>): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Isolated browser-test server exited before becoming ready (${String(child.exitCode)}).`);
    try {
      const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(750) });
      if (response.ok) return;
    } catch { /* Startup is still in progress. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Isolated browser-test server did not become ready within 20 seconds.');
}

const serverRoots = new Map<string, string>();

/**
 * The disposable data root of the isolated Bridge serving `url`. Tests use it to put built-in
 * extension packages on disk the way StreamBridge itself materialises them, instead of through a
 * creator-facing package upload (which no longer exists).
 */
export function isolatedServerRoot(url: string): string {
  const root = serverRoots.get(new URL(url).origin);
  if (root === undefined) throw new Error(`No isolated browser-test server is running at ${url}.`);
  return root;
}

export const test = base.extend<{ isolatedServerUrl: string }>({
  isolatedServerUrl: async ({ browserName }, use, testInfo) => {
    void browserName;
    const root = await mkdtemp(join(tmpdir(), `thsv-browser-${String(testInfo.workerIndex)}-`));
    const port = await reservePort();
    const url = `http://127.0.0.1:${String(port)}`;
    const cleanEnvironment = { ...process.env };
    delete cleanEnvironment.FORCE_COLOR;
    const child = spawn(process.execPath, ['tools/run-browser-test-server.mjs'], {
      cwd: process.cwd(),
      env: { ...cleanEnvironment, NO_COLOR: '1', THVS_PLAYWRIGHT_PORT: String(port), THSV_BROWSER_TEST_ROOT: root },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += String(chunk); });
    child.stderr.on('data', (chunk) => { output += String(chunk); });
    try {
      await waitForServer(url, child);
      serverRoots.set(url, root);
      await use(url);
    } finally {
      serverRoots.delete(url);
      try { await fetch(`${url}/shutdown`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(3_000) }); } catch { /* Already stopped. */ }
      if (child.exitCode === null) {
        await Promise.race([
          new Promise<void>((resolve) => child.once('exit', () => resolve())),
          new Promise<void>((resolve) => setTimeout(resolve, 1_500)),
        ]);
      }
      if (child.exitCode === null) {
        child.kill();
        await Promise.race([
          new Promise<void>((resolve) => child.once('exit', () => resolve())),
          new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
        ]);
      }
      if (testInfo.status !== testInfo.expectedStatus && output) await testInfo.attach('isolated-server.log', { body: output, contentType: 'text/plain' });
      await rm(root, { recursive: true, force: true });
    }
  },
  baseURL: async ({ isolatedServerUrl }, use) => await use(isolatedServerUrl),
  // The Wizard checks for a newer release when it is unlocked. Answer "up to date" by default so a real
  // release published on GitHub never opens the update pop-up over an unrelated test. Tests that need an
  // update register their own route, which takes precedence over this one.
  page: async ({ page }, use) => {
    await page.route('**/wizard/api/updates/check', async (route) => await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      checkedAt: new Date().toISOString(), currentVersion: STREAMBRIDGE_VERSION, available: true, updateAvailable: false, latestVersion: STREAMBRIDGE_VERSION,
    }) }));
    // The menu shows one group's pages at a time. Most tests click straight to a page by name, so they see every page;
    // menu tests remove this style (style[data-test-nav-expanded]) to check the real folding.
    // Long pages split into tabs; html[data-all-tabs] shows every tab so tests reach any field. Tab tests remove it.
    // Most tests check the review-first save flow (stage, Save with Backup, Restart), so Save Right Away starts off here.
    await page.addInitScript(() => { try { if (localStorage.getItem('thsv.wizard.saveRightAway') === null) localStorage.setItem('thsv.wizard.saveRightAway', 'off'); } catch { /* storage blocked */ } });
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.dataset.allTabs = '';
      const style = document.createElement('style');
      style.dataset.testNavExpanded = '';
      style.textContent = '.workspace>nav [data-nav-member].nav-collapsed:not(.hidden):not(.mode-hidden),.workspace>nav [data-view].nav-merged:not(.hidden):not(.mode-hidden){display:flex!important}';
      document.head.append(style);
    }));
    await use(page);
  },
});

export { expect };

/**
 * StreamBridge asks through its own pop-up (dialog.js), not the browser's confirm(). This answers each one with its
 * main button, the way the old `page.on('dialog', accept)` did. Returns the messages seen, for tests that check them.
 */
export async function acceptStreamBridgeDialogs(page: Page, options: { readonly times?: number } = {}): Promise<string[]> {
  const seen: string[] = [];
  const open = page.locator('dialog.thsv-dialog[open]');
  await page.addLocatorHandler(open, async (dialog) => {
    seen.push((await dialog.innerText()).replace(/\s+/gu, ' ').trim());
    await dialog.locator('button[type=submit]').click();
  }, options.times === undefined ? {} : { times: options.times });
  return seen;
}
