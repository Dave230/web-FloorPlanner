import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.js';
import { openApp } from './app.js';

// Accessibility audit P5b: axe-core scans (WCAG 2.0/2.1 A and AA) of the main page in both themes and of every dialog,
// accessible names of the icon-only buttons, and keyboard use (Tab order, focus ring, Enter/Space, Escape, focus return).

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const themeKey = 'planer-podlogi:theme';

// Runs axe on the page (or only inside `include`) and keeps every violation: rule id, impact, node count, a sample target.
async function scan(page, testInfo, name, include) {
  let builder = new AxeBuilder({ page }).withTags(tags);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  const violations = results.violations.map(violation => ({
    id: violation.id, impact: violation.impact, count: violation.nodes.length,
    sample: violation.nodes[0]?.target.join(' '),
    targets: violation.nodes.map(node => node.target.join(' ')),
    detail: violation.nodes[0]?.failureSummary?.split('\n').slice(0, 3).join(' ')
  }));
  const short = violations.map(({ id, impact, count, targets, detail }) => ({ id, impact, count, targets, detail }));
  console.log(`[${testInfo.project.name}] axe ${name} passes=${results.passes.length} ${JSON.stringify(short)}`);
  await testInfo.attach('axe-' + name, { body: JSON.stringify(violations, null, 2), contentType: 'application/json' });
  return violations;
}

const blocking = violations => violations
  .filter(violation => violation.impact === 'serious' || violation.impact === 'critical')
  .map(violation => `${violation.id} (${violation.impact}) x${violation.count}: ${violation.sample}`);

// Opens the app in a fixed theme (light unless asked), so the system setting of the machine does not decide.
async function open(page, theme = 'light') {
  await openApp(page, { storage: { [themeKey]: theme } });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  // Let the card unfold animation (cards-ready) and the first render settle before reading colours.
  await page.waitForTimeout(400);
}

const dialogs = [
  { name: 'projects', opener: '#openProjects', dialog: '#projectsDialog' },
  { name: 'variants', opener: '#openVariants', dialog: '#variantsDialog' },
  { name: 'installation', opener: '#openInstallation', dialog: '#installationDialog' },
  { name: 'planning', opener: '#openPlanning', dialog: '#planningDialog' },
  { name: 'furniture', opener: '#openFurniture', dialog: '#planningDialog' },
  { name: 'geometry', opener: '#geometry', dialog: '#geometryDialog' },
  { name: 'guide', opener: '#openGuide', dialog: '#guideDialog' }
];

async function openDialog(page, { opener, dialog }) {
  await page.click(opener);
  await expect(page.locator(dialog)).toBeVisible();
  await page.waitForTimeout(400);
}

// Finding ids of the serious violations each scan shows (desktop-1440x900 and tablet-768x1024, see
// floorplanner-audit/findings/P5b.json): F-105 color-contrast (white on --blue #3b82f6, 3.67:1, primary buttons in the dark
// theme), F-106 label-content-name-mismatch (tool buttons whose aria-label does not contain the visible text),
// F-107 scrollable-region-focusable (#guideStage). Scans without an id had no serious or critical violation.
const scanIds = {
  'main-light': ['F-106'], 'main-dark': ['F-105', 'F-106'],
  'dialog-guide-light': ['F-107'], 'dialog-guide-dark': ['F-105', 'F-107'],
  ...Object.fromEntries(['projects', 'variants', 'installation', 'planning', 'furniture', 'geometry'].map(name => [`dialog-${name}-dark`, ['F-105']]))
};
const ids = key => (scanIds[key] ?? []).map(id => `[${id}]`).join('') + (scanIds[key] ? ' ' : '');

for (const theme of ['light', 'dark']) {
  test(`${ids('main-' + theme)}axe: main page in the ${theme} theme has no serious or critical WCAG A/AA violations`, async ({ page }, testInfo) => {
    await open(page, theme);
    const violations = await scan(page, testInfo, 'main-' + theme);
    expect(blocking(violations)).toEqual([]);
  });
}

// Every dialog in both themes; the scan covers only the open dialog, so the page behind it is not counted twice.
for (const theme of ['light', 'dark']) {
  for (const entry of dialogs) {
    test(`${ids(`dialog-${entry.name}-${theme}`)}axe: the ${entry.name} dialog in the ${theme} theme has no serious or critical WCAG A/AA violations`, async ({ page }, testInfo) => {
      await open(page, theme);
      await openDialog(page, entry);
      const violations = await scan(page, testInfo, `dialog-${entry.name}-${theme}`, entry.dialog);
      expect(blocking(violations)).toEqual([]);
    });
  }
}

// axe reports #guideStage as a scrollable region without focusable content. Current Chromium makes such a scroller a
// Tab stop by itself (keyboard-focusable scrollers), so this checks what the keyboard can actually do in this browser.
test('the guide text that scrolls can be reached and scrolled with the keyboard', async ({ page }, testInfo) => {
  await open(page);
  await openDialog(page, dialogs.find(entry => entry.name === 'guide'));
  const stage = page.locator('#guideStage');
  const size = await stage.evaluate(element => ({ scroll: element.scrollHeight, client: element.clientHeight, tabIndex: element.tabIndex }));
  console.log(`[${testInfo.project.name}] guideStage ${JSON.stringify(size)}`);
  test.skip(size.scroll <= size.client, 'the guide text fits without scrolling in this viewport');
  const stops = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    stops.push(await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName));
    if (stops.at(-1) === 'guideStage') break;
  }
  console.log(`[${testInfo.project.name}] guide tab stops ${JSON.stringify(stops)}`);
  expect(stops).toContain('guideStage');
  await page.keyboard.press('PageDown');
  await expect.poll(() => stage.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
});

test('icon-only buttons have a non-empty accessible name', async ({ page }) => {
  await open(page);
  const named = async selector => {
    const buttons = page.locator(selector);
    const count = await buttons.count();
    expect(count, selector + ' exists').toBeGreaterThan(0);
    for (let i = 0; i < count; i++) await expect.soft(buttons.nth(i), `${selector} #${i + 1}`).toHaveAccessibleName(/\S/);
    return count;
  };
  for (const selector of ['#zoomIn', '#zoomOut', '#fit', '#toggleWorkspace', '#undo', '#redo', '#theme', '#openGuide']) await named(selector);
  expect(await named('.card-toggle')).toBe(5);
  for (const entry of dialogs.filter(item => item.name !== 'furniture')) {
    await openDialog(page, entry);
    await named(entry.dialog + ' .close[data-close]');
    if (entry.name === 'installation') for (const selector of ['#mapZoomIn', '#mapZoomOut', '#mapReset']) await named(selector);
    // The geometry dialog lists the corners of the room; each row ends with a "×" button that removes the corner.
    if (entry.name === 'geometry') expect(await named('#vertices button.close')).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Escape');
    await expect(page.locator(entry.dialog)).toBeHidden();
  }
  // The sidebar toggle only appears on the full-screen plan.
  await page.click('#toggleWorkspace');
  await named('#toggleSidebar');
});

// One focus stop: a readable name, whether it matches :focus-visible, and whether a focus indicator is drawn: an outline
// or box-shadow on the element, the outline of the .unit wrapper of a number field (.unit:focus-within), or the focus-coloured
// border of the project name field (.project-name input:focus in src/style.css).
const focusStop = page => page.evaluate(() => {
  const element = document.activeElement;
  if (!element || element === document.body) return { name: 'body', visible: false, indicator: false };
  const drawn = style => (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
  const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color: var(--focus)' }));
  const focusColour = getComputedStyle(probe).color;
  probe.remove();
  const style = getComputedStyle(element);
  const unit = element.closest('.unit');
  const label = element.closest('.card-toggle')?.textContent.trim();
  const name = element.id ? '#' + element.id
    : element.dataset.mode ? `[data-mode=${element.dataset.mode}]`
      : element.matches('.card-toggle') ? 'card:' + label
        : element.dataset.key ? `[data-key=${element.dataset.key}]`
          : element.dataset.pattern ? `[data-pattern=${element.dataset.pattern}]`
            : element.dataset.material ? `[data-material=${element.dataset.material}]`
              : element.tagName.toLowerCase() + ':' + (element.textContent.trim().slice(0, 30) || element.getAttribute('aria-label'));
  return {
    name,
    visible: element.matches(':focus-visible'),
    indicator: drawn(style) || Boolean(unit && drawn(getComputedStyle(unit))) || style.borderColor === focusColour
  };
});

async function tabStops(page, count) {
  await page.evaluate(() => document.activeElement?.blur());
  const stops = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    stops.push(await focusStop(page));
  }
  return stops;
}

test('Tab from the top reaches the main controls in document order, and every stop shows a focus indicator', async ({ page }, testInfo) => {
  await open(page);
  const stops = await tabStops(page, 45);
  console.log(`[${testInfo.project.name}] tab stops ${JSON.stringify(stops.map(stop => stop.name + (stop.indicator ? '' : ' (no ring)')))}`);
  const names = stops.map(stop => stop.name);
  const expected = ['#projectName', '#openGuide', '#theme', '#openProjects', '#share', '#export', '#save',
    '[data-mode=inspect]', '[data-mode=pan]', '[data-mode=move]', '[data-mode=measure]', '[data-mode=edit]',
    '#zoomOut', '#fit', '#zoomIn', '#toggleWorkspace', 'card:Pomieszczenie', '#template', '#geometry', '#drawRoom'];
  const positions = expected.map(name => names.indexOf(name));
  expect(expected.filter((_, i) => positions[i] < 0), 'main controls that Tab never reached').toEqual([]);
  expect(positions, 'Tab order of the main controls').toEqual([...positions].sort((a, b) => a - b));
  expect(stops.filter(stop => !stop.visible || !stop.indicator).map(stop => stop.name), 'stops without a visible focus indicator').toEqual([]);
});

test('Enter and Space activate a focused button', async ({ page }) => {
  await open(page);
  await page.locator('#theme').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('#openProjects').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#projectsDialog')).toBeVisible();
});

for (const entry of dialogs) {
  test(`Escape closes the ${entry.name} dialog and focus returns to ${entry.opener}`, async ({ page }) => {
    await open(page);
    await page.locator(entry.opener).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(entry.dialog)).toBeVisible();
    // Precondition: focus moved into the modal dialog.
    expect(await page.evaluate(selector => document.querySelector(selector).contains(document.activeElement), entry.dialog)).toBe(true);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect(page.locator(entry.dialog)).toBeHidden();
    expect(await page.evaluate(() => '#' + document.activeElement?.id)).toBe(entry.opener);
  });
}

test('Escape leaves the full-screen plan and keeps focus on its button', async ({ page }) => {
  await open(page);
  await page.locator('#toggleWorkspace').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#workspace')).toHaveClass(/is-large/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#workspace')).not.toHaveClass(/is-large/);
  await expect(page.locator('#toggleWorkspace')).toBeFocused();
});

test('the share menu opens with Enter and closes with Escape', async ({ page }) => {
  await open(page);
  await page.locator('#share').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#shareMenu')).toBeVisible();
  await expect(page.locator('#share')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#shareMenu')).toBeHidden();
  await expect(page.locator('#share')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#share')).toBeFocused();
});

// The menu items follow the button in the Tab order. Escape on an item hides the menu, and with it the focused item.
// Expected (WAI-ARIA menu button pattern): focus goes back to the button instead of being dropped on the page.
test('[F-108] Escape on a share menu item closes the menu and returns focus to "Udostępnij"', async ({ page }) => {
  await open(page);
  await page.locator('#share').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#shareMenu')).toBeVisible();
  await page.keyboard.press('Tab');
  // Precondition: the keyboard reached the first menu item.
  await expect(page.locator('#shareView')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#shareMenu')).toBeHidden();
  expect(await page.evaluate(() => (document.activeElement === document.body ? 'body' : '#' + document.activeElement?.id))).toBe('#share');
});

test('the plan tools can be chosen with the keyboard, and the offset fields move the layout without a mouse', async ({ page }) => {
  await open(page);
  const stops = await tabStops(page, 20);
  expect(stops.map(stop => stop.name)).toContain('[data-mode=move]');
  await page.locator('.tool[data-mode=move]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tool[data-mode=move]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#modeLabel')).toHaveText('Przesuwanie układu');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tool[data-mode=inspect]')).toHaveAttribute('aria-pressed', 'true');
  // Keyboard alternative of the move tool: "Docinki i przesunięcie układu" > "Przesunięcie X".
  await page.locator('#advanced summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#advanced')).toHaveAttribute('open', '');
  const field = page.locator('[data-key=offsetX]');
  const before = await page.evaluate(() => document.querySelector('#panelLayer').innerHTML.length);
  await field.focus();
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue('1');
  await expect.poll(() => page.evaluate(() => document.querySelector('#panelLayer').innerHTML.length)).not.toBe(before);
});

// The plan itself (svg#plan) is not a Tab stop, so the move, measure and edit tools only work with a pointer. The offset
// fields and the "Współrzędne" dialog cover moving the layout and editing the outline; the ruler has no keyboard path.
test('[F-109] with the move tool active, the plan is a Tab stop and arrow keys move the layout', async ({ page }) => {
  await open(page);
  await page.locator('.tool[data-mode=move]').focus();
  await page.keyboard.press('Enter');
  // Precondition: the move tool is active.
  await expect(page.locator('.tool[data-mode=move]')).toHaveAttribute('aria-pressed', 'true');
  const stops = [];
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    stops.push((await focusStop(page)).name);
  }
  expect(stops, 'Tab stops after the move tool').toContain('#plan');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-key=offsetX]')).not.toHaveValue('0');
});
