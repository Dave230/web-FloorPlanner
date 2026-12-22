// Test helper: serves the built app (dist/) and drives it in a headless Chrome or Edge.
// Run `npm run build` first (`npm test` does it). Set CHROME_PATH to use a browser from a custom place.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createProfile, removeProfile } from './profile.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png',
  '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webm': 'video/webm'
};
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);

export const browserPath = candidates.find(file => fs.existsSync(file));
export const skipReason = browserPath ? false : 'No Chrome or Edge found (set CHROME_PATH)';
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function startApp() {
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error('dist/ is missing: run `npm run build` first');
  const server = http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  // The helper owns the profile, so closing the browser does not hang on Windows (see profile.mjs).
  const profile = createProfile();
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'], userDataDir: profile });

  // Opens the app in a fresh browser profile. By default the guide and the welcome hint are marked as seen.
  const contexts = [];
  async function open({ width = 1500, height = 900, mobile = false, theme, hash = '', storage = {}, guide = true, answer } = {}) {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    const page = await context.newPage();
    page.errors = [];
    page.dialogs = [];
    page.on('pageerror', error => page.errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') page.errors.push(message.text()); });
    page.on('dialog', dialog => { page.dialogs.push(dialog.message()); dialog.accept(answer); });
    await page.setViewport({ width, height, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    const defaults = { 'planer-podlogi:welcome-hidden': '1', 'planer-podlogi:cards-open': '[0,1,2,3,4]', ...(guide ? { 'planer-podlogi:guide-seen': '1' } : {}), ...(theme ? { 'planer-podlogi:theme': theme } : {}), ...storage };
    // Defaults are written only once per profile, so a test can change a value and reload.
    await page.evaluateOnNewDocument(values => {
      for (const [key, value] of Object.entries(values)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }, defaults);
    await page.goto(base + hash, { waitUntil: 'networkidle0' });
    await page.waitForSelector('#panelLayer .board');
    await wait(300);
    return page;
  }

  return {
    base, open,
    async close() {
      await Promise.race([Promise.allSettled(contexts.map(context => context.close())), wait(5000)]);
      await Promise.race([browser.close(), wait(5000)]);
      const child = browser.process();
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(resolve => child.once('exit', resolve));
        child.kill('SIGKILL');
        await Promise.race([exited, wait(5000)]);
      }
      server.closeAllConnections();
      server.close();
      removeProfile(profile);
    }
  };
}

// Page helpers
export const rect = (page, selector) => page.$eval(selector, element => {
  const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
  return { left, right, top, bottom, width, height };
});
export const text = (page, selector) => page.$eval(selector, element => element.textContent.trim());
// Replaces the value of a field. Puppeteer 22+ treats `clickCount: 3` as one click, so a triple click no longer
// selects the old value and the typed text was appended to it ("630" + "1800" = "6301800"); select() always works.
export async function typeInto(page, selector, value) {
  await page.focus(selector);
  await page.$eval(selector, input => input.select());
  await page.keyboard.type(String(value));
  await page.keyboard.press('Tab');
  await wait(200);
}
export function assertNoErrors(assert, page) {
  assert.deepEqual(page.errors, [], 'the page logged errors');
}
