// Playwright fixtures for the app. Every test gets a fresh browser profile that the test owns: Playwright's own
// temporary profile cannot be deleted on Windows (Edge locks its cache folders), so closing the browser would hang
// (see tests/helpers/profile.mjs). The browser, viewport and other options still come from playwright.config.js.
import { test as base, expect } from '@playwright/test';
import { createProfile, removeProfile } from '../helpers/profile.mjs';

export const test = base.extend({
  context: async ({ playwright, browserName, channel, headless, launchOptions, contextOptions, viewport, locale,
    isMobile, hasTouch, deviceScaleFactor, baseURL }, use) => {
    const profile = createProfile('floorplanner-pw-');
    const context = await playwright[browserName].launchPersistentContext(profile, {
      ...launchOptions, ...contextOptions, channel, headless, viewport, locale, isMobile, hasTouch, deviceScaleFactor, baseURL
    });
    try {
      await use(context);
    } finally {
      await context.close();
      removeProfile(profile);
    }
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? await context.newPage());
  }
});

export { expect };
