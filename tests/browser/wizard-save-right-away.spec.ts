import { expect, test } from './fixtures.js';

test('Save Right Away saves a change with a backup and counts down to applying it', async ({ page }) => {
  // The fixture starts every test in the review-first flow; this test turns Save Right Away back on.
  await page.addInitScript(() => { try { localStorage.setItem('thsv.wizard.saveRightAway', 'on'); } catch { /* storage blocked */ } });
  let restarts = 0;
  await page.route('**/wizard/api/restart', async (route) => { restarts += 1; await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ message: 'Test restart.' }) }); });
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
  await expect(page.locator('#save-right-away')).toBeChecked();

  await page.locator('[data-view="timed-actions"]').click();
  await page.locator('#new-timed-action-entry').click();
  const commit = page.waitForResponse((response) => /\/wizard\/api\/transactions\/[^/]+\/commit$/u.test(response.url()) && response.request().method() === 'POST');
  await page.locator('#timed-action-form button[type="submit"]').click();
  expect((await commit).ok()).toBe(true);

  const bar = page.locator('#global-change-bar');
  await expect(bar).toContainText(/Applying in \d+ s/u);
  await expect(page.locator('#timed-action-state')).toHaveText('Saved. StreamBridge applies it with a quick restart.');
  await expect(page.locator('#commit')).toBeDisabled();

  // Later keeps the change saved and leaves the usual Restart choice on screen.
  await bar.getByRole('button', { name: 'Later' }).click();
  await expect(bar).toContainText('Activate the new settings');
  expect(restarts).toBe(0);
});

test('turning Save Right Away off keeps changes for review first', async ({ page }) => {
  await page.goto('/wizard/');
  await page.getByLabel('Control token').fill('playwright-control-token-with-32-characters');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('#mode')).toContainText('Authenticated');
  await expect(page.locator('#save-right-away')).not.toBeChecked();
  await page.locator('[data-view="timed-actions"]').click();
  await page.locator('#new-timed-action-entry').click();
  await page.locator('#timed-action-form button[type="submit"]').click();
  await expect(page.locator('#global-change-bar')).toHaveAttribute('data-state', 'pending');
  await expect(page.locator('#commit')).toBeEnabled();
});
