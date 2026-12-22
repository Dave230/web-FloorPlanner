import { expect, test } from './fixtures.js';

// Checks the Playwright setup: the built app opens in the installed browser without errors and draws the plan.
test('Start: the app opens without errors and draws the plan', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('planer-podlogi:guide-seen', '1');
    localStorage.setItem('planer-podlogi:welcome-hidden', '1');
  });
  await page.goto('/');
  await expect(page).toHaveTitle('Floor Planner');
  await expect.poll(() => page.locator('#panelLayer .board').count()).toBeGreaterThan(50);
  expect(errors).toEqual([]);
});
