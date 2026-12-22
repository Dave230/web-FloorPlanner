import { defineConfig } from '@playwright/test';

// Playwright drives the built app (vite build + vite preview) in an installed browser, so nothing is downloaded:
// Edge by default, another channel with PW_CHANNEL (for example "chrome"), or any binary with CHROME_PATH.
// PW_PORT picks another port and PW_SKIP_BUILD=1 serves the existing dist/, so several runs can share one build.
const port = Number(process.env.PW_PORT ?? 4173);
const build = process.env.PW_SKIP_BUILD ? '' : 'npm run build && ';
// PW_TAG gives a run its own result folders, so parallel runs do not clear each other's results.
const tag = process.env.PW_TAG ? '/' + process.env.PW_TAG : '';
const browser = process.env.CHROME_PATH
  ? { launchOptions: { executablePath: process.env.CHROME_PATH } }
  : { channel: process.env.PW_CHANNEL ?? 'msedge' };

const allProjects = [
  { name: 'desktop-1440x900', use: { viewport: { width: 1440, height: 900 } } },
  { name: 'desktop-1920x1080', use: { viewport: { width: 1920, height: 1080 } } },
  { name: 'laptop-1366x768', use: { viewport: { width: 1366, height: 768 } } },
  { name: 'tablet-768x1024', use: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }
];
// By default only desktop-1920x1080 and tablet-768x1024 run. PW_PROJECTS=all runs every project,
// PW_PROJECTS=desktop-1440x900,laptop-1366x768 runs the named ones.
const defaultNames = ['desktop-1920x1080', 'tablet-768x1024'];
const selectedNames = !process.env.PW_PROJECTS
  ? defaultNames
  : process.env.PW_PROJECTS === 'all'
    ? allProjects.map(project => project.name)
    : process.env.PW_PROJECTS.split(',').map(name => name.trim());

export default defineConfig({
  testDir: 'tests/e2e-pw',
  outputDir: 'test-results' + tag,
  timeout: 60_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 2,
  // The JSON report goes to timings/, outside test-results/, because Playwright clears test-results/ on every run.
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' + tag }], ['json', { outputFile: 'timings' + tag + '/playwright.json' }]],
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    locale: 'pl-PL',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...browser
  },
  projects: allProjects.filter(project => selectedNames.includes(project.name)),
  webServer: {
    command: `${build}npm run preview -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  }
});
