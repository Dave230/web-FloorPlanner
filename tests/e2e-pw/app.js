// Opens the app for a Playwright test, like tests/helpers/app.mjs does for Puppeteer: the guide and the welcome hint
// are marked as seen and all side cards are open (only when the key is not set yet, so a test can change it and
// reload). Page errors and console errors are collected in page.errors, dialogs are accepted and kept in page.dialogs.
export async function openApp(page, { hash = '', storage = {}, guide = true, answer, wait = true } = {}) {
  page.errors = [];
  page.dialogs = [];
  page.on('pageerror', error => page.errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') page.errors.push(message.text()); });
  page.on('dialog', dialog => {
    page.dialogs.push(dialog.message());
    dialog.accept(answer).catch(() => {});
  });
  const defaults = {
    'planer-podlogi:welcome-hidden': '1', 'planer-podlogi:cards-open': '[0,1,2,3,4]',
    ...(guide ? { 'planer-podlogi:guide-seen': '1' } : {}), ...storage
  };
  await page.addInitScript(values => {
    for (const [key, value] of Object.entries(values)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }, defaults);
  await page.goto('/' + hash);
  if (wait) await page.locator('#panelLayer .board').first().waitFor();
  await page.waitForTimeout(300);
  return page;
}

// Replaces the value of a field and leaves it, so "input" and "change" both fire.
export async function typeInto(page, selector, value) {
  const field = page.locator(selector);
  await field.fill(String(value));
  await field.press('Tab');
  await page.waitForTimeout(200);
}

// The numbers above the plan and in the four cards.
export function summary(page) {
  return page.evaluate(() => ({
    area: document.querySelector('#area').textContent.trim(),
    needed: document.querySelector('#needed').textContent.trim(),
    waste: document.querySelector('#waste').textContent.trim(),
    warnings: document.querySelector('#warnings').textContent.trim(),
    chips: [...document.querySelectorAll('#planSummary span')].map(span => span.textContent.trim()),
    message: document.querySelector('#layoutMessage').hidden ? '' : document.querySelector('#layoutMessage').textContent.trim()
  }));
}

// The project as the app holds it: the newest entry of the local library (IndexedDB), read in the page.
export function savedProjects(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('web-floorplanner-library', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const all = request.result.transaction('projects').objectStore('projects').getAll();
      all.onsuccess = () => { resolve(all.result); request.result.close(); };
      all.onerror = () => reject(all.error);
    };
  }));
}
