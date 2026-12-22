import { test, expect } from './fixtures.js';
import { openApp } from './app.js';

// Phase 4 (P4): layout and view gestures on the three screen sizes of playwright.config.js
// (desktop-1440x900, laptop-1366x768, tablet-768x1024). Run this file without --project.

const viewBox = (page, selector = '#plan') => page.evaluate(sel => {
  const [x, y, w, h] = document.querySelector(sel).getAttribute('viewBox').split(/[\s,]+/).map(Number);
  return { x, y, w, h };
}, selector);

const rect = (page, selector) => page.evaluate(sel => {
  const box = document.querySelector(sel).getBoundingClientRect();
  return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
}, selector);

const intersection = (a, b) => {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? { width: Math.round(width * 10) / 10, height: Math.round(height * 10) / 10 } : null;
};

// The room as the user sees it: the floor outline and the walls drawn around it.
const roomBox = page => page.evaluate(() => {
  const boxes = ['#roomLayer .subfloor', '#wallLayer'].map(sel => document.querySelector(sel).getBoundingClientRect())
    .filter(box => box.width && box.height);
  return {
    left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
    right: Math.max(...boxes.map(box => box.right)), bottom: Math.max(...boxes.map(box => box.bottom))
  };
});

// Every visible button, field and list of the side panel, with what would make it look cut off.
const clippedControls = page => page.evaluate(() => {
  const sidebar = document.querySelector('#settingsSidebar');
  const panel = sidebar.getBoundingClientRect();
  const problems = [];
  const name = element => element.id || element.dataset.key || element.dataset.pattern || element.dataset.material
    || element.textContent.trim().slice(0, 40) || element.tagName;
  for (const element of sidebar.querySelectorAll('button, input:not([type=hidden]), select, summary')) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height || element.closest('[hidden], [inert]') || getComputedStyle(element).visibility === 'hidden') continue;
    const card = element.closest('.settings-card').getBoundingClientRect();
    const where = { control: name(element), left: Math.round(box.left), right: Math.round(box.right) };
    if (box.left < card.left - 0.5 || box.right > card.right + 0.5) problems.push({ ...where, issue: 'outside its card', card: [Math.round(card.left), Math.round(card.right)] });
    if (box.left < panel.left - 0.5 || box.right > panel.right + 0.5) problems.push({ ...where, issue: 'outside the panel', panel: [Math.round(panel.left), Math.round(panel.right)] });
    if (element.tagName !== 'SELECT' && element.type !== 'range' && element.type !== 'checkbox' && element.scrollWidth > element.clientWidth + 1) {
      problems.push({ ...where, issue: 'text cut', scrollWidth: element.scrollWidth, clientWidth: element.clientWidth });
    }
    if (element.tagName === 'SELECT' && element.selectedIndex >= 0) {
      // A list shows its chosen entry; measure that text in the list's font against the room left by padding and arrow.
      const style = getComputedStyle(element);
      const context = document.createElement('canvas').getContext('2d');
      context.font = style.font;
      const text = context.measureText(element.options[element.selectedIndex].text).width;
      const room = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (text > room + 1) problems.push({ ...where, issue: 'chosen entry cut', text: Math.round(text), room: Math.round(room) });
    }
  }
  return problems;
});

const pageOverflow = page => page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
  bodyScrollWidth: document.body.scrollWidth
}));

async function openEverything(page) {
  for (const id of ['#advanced', '#skirtingBox', '#underlayBox']) {
    await page.evaluate(sel => { document.querySelector(sel).open = true; }, id);
  }
  await page.waitForTimeout(400);
}

// Replaces the room with a rectangle from "Współrzędne" → "Ustaw prostokąt" (template "Prostokąt" first, so no obstacle is left over).
async function setRectangleRoom(page, w, h) {
  await page.selectOption('#template', 'rectangle');
  await page.waitForTimeout(200);
  await page.click('#geometry');
  for (const [name, value] of Object.entries({ x: 0, y: 0, w, h })) await page.fill(`#rectangleForm [name=${name}]`, String(value));
  await page.click('#rectangleForm button[value=replace]');
  await page.click('#applyGeometry');
  await expect(page.locator('#geometryDialog')).toHaveJSProperty('open', false);
  await page.waitForTimeout(250);
}

test.describe('P4 responsive', () => {
  test('the page never scrolls sideways, also with every card and section open and in full screen', async ({ page }) => {
    await openApp(page);
    let overflow = await pageOverflow(page);
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    await openEverything(page);
    for (const material of ['panels', 'tiles']) {
      await page.click(`[data-material=${material}]`);
      await page.waitForTimeout(300);
      overflow = await pageOverflow(page);
      expect(overflow.scrollWidth, material).toBeLessThanOrEqual(overflow.clientWidth);
      expect(overflow.bodyScrollWidth, material).toBeLessThanOrEqual(overflow.clientWidth);
    }
    await page.click('#toggleWorkspace');
    await page.waitForTimeout(400);
    overflow = await pageOverflow(page);
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    expect(page.errors).toEqual([]);
  });

  test('no control in the side panel is cut off or sticks out of its card, for each material and pattern', async ({ page }) => {
    await openApp(page);
    await openEverything(page);
    const found = {};
    for (const [material, pattern] of [['panels', 'herringbone'], ['panels', 'straight'], ['panels', 'chevron'], ['tiles', 'straight']]) {
      await page.click(`[data-material=${material}]`);
      await page.click(`[data-pattern=${pattern}]`);
      await page.waitForTimeout(300);
      const problems = await clippedControls(page);
      if (problems.length) found[material + '/' + pattern] = problems;
    }
    // Precondition: the check saw the controls (cards are open, so there are many of them).
    const count = await page.locator('#settingsSidebar button:visible, #settingsSidebar input:visible, #settingsSidebar select:visible').count();
    expect(count).toBeGreaterThan(30);
    expect(found).toEqual({});
  });

  for (const template of ['pillar', 'rectangle', 'l', 'attic']) {
    test(`after "Dopasuj widok" the floating toolbars leave the room outline free (template ${template})`, async ({ page }) => {
      await openApp(page);
      if (template !== 'pillar') await page.selectOption('#template', template);
      await page.waitForTimeout(300);
      await page.click('#fit');
      await page.waitForTimeout(200);
      const room = await roomBox(page);
      const plan = await rect(page, '#plan');
      // Precondition: the room is drawn inside the plan.
      expect(room.left).toBeGreaterThanOrEqual(plan.left);
      expect(room.right).toBeLessThanOrEqual(plan.right);
      expect(room.bottom).toBeLessThanOrEqual(plan.bottom);
      expect({
        zoomTools: intersection(room, await rect(page, '#zoomTools')),
        canvasTop: intersection(room, await rect(page, '.canvas-top'))
      }).toEqual({ zoomTools: null, canvasTop: null });
    });
  }

  test('[F-74] a long room (8000 × 2600 mm) after "Dopasuj widok" is not covered by the zoom buttons or the scale bar', async ({ page }) => {
    // "Dopasuj widok" should show the whole room clear of the floating controls drawn over the plan. A room of
    // 8 × 2.6 m (a corridor, a long living room) is an ordinary input that a user draws or types in "Współrzędne".
    await openApp(page);
    await setRectangleRoom(page, 8000, 2600);
    await expect(page.locator('#roomInfo')).toHaveText('4 narożników · przeszkody: 0');
    await page.click('#fit');
    await page.waitForTimeout(200);
    const room = await roomBox(page);
    const floor = await rect(page, '#roomLayer .subfloor');
    const plan = await rect(page, '#plan');
    // Precondition: the whole room fits inside the plan (fit worked), and the controls sit on the plan.
    expect(room.left).toBeGreaterThanOrEqual(plan.left);
    expect(room.right).toBeLessThanOrEqual(plan.right);
    expect(room.top).toBeGreaterThanOrEqual(plan.top);
    expect(room.bottom).toBeLessThanOrEqual(plan.bottom);
    const zoomTools = await rect(page, '#zoomTools');
    expect(zoomTools.bottom).toBeLessThanOrEqual(plan.bottom);
    // The floor outline is measured directly (its bounding box); the walls are drawn outside it, so they are covered too.
    const covered = {
      planHeight: Math.round(plan.height),
      zoomToolsOverFloor: intersection(floor, zoomTools),
      scaleOverFloor: intersection(floor, await rect(page, '#scale'))
    };
    test.info().annotations.push({ type: 'overlap in px', description: JSON.stringify(covered) });
    expect(covered).toEqual({ planHeight: Math.round(plan.height), zoomToolsOverFloor: null, scaleOverFloor: null });
  });

  test('zoom + and − change the viewBox around the same centre, "Dopasuj widok" restores it', async ({ page }) => {
    await openApp(page);
    await page.click('#fit');
    const fitted = await viewBox(page);
    const centre = box => [box.x + box.w / 2, box.y + box.h / 2];
    await page.click('#zoomIn');
    const zoomedIn = await viewBox(page);
    expect(zoomedIn.w).toBeCloseTo(fitted.w / 1.25, 3);
    expect(zoomedIn.h).toBeCloseTo(fitted.h / 1.25, 3);
    expect(centre(zoomedIn)[0]).toBeCloseTo(centre(fitted)[0], 3);
    expect(centre(zoomedIn)[1]).toBeCloseTo(centre(fitted)[1], 3);
    await page.click('#zoomOut');
    await page.click('#zoomOut');
    const zoomedOut = await viewBox(page);
    expect(zoomedOut.w).toBeCloseTo(fitted.w * 1.25, 3);
    await page.click('#fit');
    expect(await viewBox(page)).toEqual(fitted);
    expect(page.errors).toEqual([]);
  });

  test('dragging in "Przesuń widok" moves the view and keeps the layout and the history', async ({ page }) => {
    await openApp(page);
    await page.click('#fit');
    const before = await viewBox(page);
    const room = await roomBox(page);
    const offset = [await page.inputValue('[data-key=offsetX]'), await page.inputValue('[data-key=offsetY]')];
    await page.click('[data-mode=pan]');
    await expect(page.locator('#plan')).toHaveAttribute('data-mode', 'pan');
    const plan = await rect(page, '#plan');
    const from = { x: plan.left + plan.width / 2, y: plan.top + plan.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 30, { steps: 4 });
    await page.mouse.move(from.x + 120, from.y + 60, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const after = await viewBox(page);
    const unit = before.w / plan.width;
    expect(after.w).toBeCloseTo(before.w, 3);
    expect(after.x).toBeCloseTo(before.x - 120 * unit, 0);
    expect(after.y).toBeCloseTo(before.y - 60 * unit, 0);
    const moved = await roomBox(page);
    expect(moved.left - room.left).toBeCloseTo(120, 0);
    expect(moved.top - room.top).toBeCloseTo(60, 0);
    // Moving the view is not an edit.
    expect([await page.inputValue('[data-key=offsetX]'), await page.inputValue('[data-key=offsetY]')]).toEqual(offset);
    await expect(page.locator('#undo')).toBeDisabled();
    await page.click('#fit');
    expect(await viewBox(page)).toEqual(before);
    expect(page.errors).toEqual([]);
  });

  test('a one-finger touch drag in "Przesuń widok" moves the view (tablet only)', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, 'touch is emulated only in the tablet project');
    await openApp(page);
    await page.click('#fit');
    await page.click('[data-mode=pan]');
    const before = await viewBox(page);
    const plan = await rect(page, '#plan');
    const unit = before.w / plan.width;
    const x = plan.left + plan.width / 2, y = plan.top + plan.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 6; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + step * 15, y: y + step * 10 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
    const after = await viewBox(page);
    // About 90 × 60 px of movement (the first few px may go to touch slop).
    expect(after.x).toBeLessThan(before.x - 60 * unit);
    expect(after.x).toBeGreaterThan(before.x - 100 * unit);
    expect(after.y).toBeLessThan(before.y - 40 * unit);
    expect(after.y).toBeGreaterThan(before.y - 70 * unit);
    expect(page.errors).toEqual([]);
  });

  test('the magnifier of "Instrukcja montażu" zooms with + and −, pans by dragging, and a double-click shows the whole plan', async ({ page }) => {
    await openApp(page);
    await page.click('#openInstallation');
    await expect(page.locator('#installationDialog')).toHaveJSProperty('open', true);
    const map = '#installationPlan svg';
    await expect(page.locator(map)).toBeVisible();
    const whole = await viewBox(page, map);
    await page.click('#mapZoomIn');
    const zoomed = await viewBox(page, map);
    expect(zoomed.w).toBeCloseTo(whole.w / 1.6, 3);
    expect(zoomed.x + zoomed.w / 2).toBeCloseTo(whole.x + whole.w / 2, 3);
    await expect(page.locator('#installationPlan')).toHaveClass(/is-zoomed/);

    const box = await rect(page, '#installationPlan');
    const start = { x: box.left + box.width / 2, y: box.top + Math.min(box.height, 300) / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 40, start.y - 20, { steps: 4 });
    await page.mouse.move(start.x - 80, start.y - 40, { steps: 4 });
    await page.mouse.up();
    const panned = await viewBox(page, map);
    expect(panned.w).toBeCloseTo(zoomed.w, 3);
    expect(panned.x).toBeGreaterThan(zoomed.x);
    expect(panned.y).toBeGreaterThan(zoomed.y);

    await page.mouse.dblclick(start.x, start.y);
    expect(await viewBox(page, map)).toEqual(whole);
    await expect(page.locator('#installationPlan')).not.toHaveClass(/is-zoomed/);

    await page.click('#mapZoomIn');
    await page.click('#mapZoomIn');
    await page.click('#mapZoomOut');
    expect((await viewBox(page, map)).w).toBeCloseTo(whole.w / 1.6, 3);
    await page.click('#mapReset');
    expect(await viewBox(page, map)).toEqual(whole);
    // − never shows more than the whole plan.
    await page.click('#mapZoomOut');
    expect(await viewBox(page, map)).toEqual(whole);
    expect(page.errors).toEqual([]);
  });
});
