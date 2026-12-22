import { expect, test } from './fixtures.js';
import { openApp } from './app.js';
import { newProject, validateProject } from '../../src/project.js';
import { containsObstacle, rectangle, validRing } from '../../src/geometry.js';

// Performance audit P5b. A large but valid project is imported through "Projekty" > "Importuj JSON", then the layout is
// changed quickly (offset field, move tool, typing a length) and the page measures, for every input or pointer event,
// the time from the event to the animation frame right after the app's render (the app renders in requestAnimationFrame,
// see scheduleRender in src/app.js). Long tasks come from a PerformanceObserver, IndexedDB writes from a wrapper around
// IDBObjectStore.prototype.put. Budgets for this machine: median <= 100 ms and max <= 500 ms per event.

const loadedToast = 'Projekt wczytany do bieżącej biblioteki.';
const budget = { median: 100, max: 500 };

// L-shaped room whose lower wing ends in a rounded bay: 146 points on a half circle, 150 corners in total (the most
// validRing accepts), 40 square pillars of 300 mm (the limit is 50), herringbone 630 x 126 mm (the defaults of newProject()).
function heavyProject() {
  const bay = Array.from({ length: 146 }, (_, i) => {
    const angle = Math.PI * i / 145;
    return [Math.round(3500 + 3500 * Math.cos(angle)), Math.round(9000 + 3500 * Math.sin(angle))];
  });
  const room = [[0, 0], [12000, 0], [12000, 5000], [7000, 5000], ...bay];
  const obstacles = [];
  for (const y of [1000, 2400, 3800]) for (let x = 900; x <= 11000; x += 1250) obstacles.push(rectangle(x, y, 300, 300));
  for (const y of [5800, 7200]) for (let x = 900; x <= 6000; x += 1250) obstacles.push(rectangle(x, y, 300, 300));
  for (const x of [1800, 3300, 4800]) obstacles.push(rectangle(x, 9800, 300, 300));
  return JSON.parse(JSON.stringify({ ...newProject(), name: 'Duży plan', template: 'custom', room, obstacles, slopes: [] }));
}

// Runs before the app: counts IndexedDB puts, collects long tasks, and times input/pointermove events. The capture
// listener on window notes the event; the bubble listener on window runs after the app's own listener (on the field or
// on #plan), so its requestAnimationFrame callback is queued after the app's render callback and runs right after it.
function instrument(page) {
  return page.addInitScript(() => {
    const perf = { puts: [], longtasks: [], events: [], tracking: false, burstStart: 0 };
    window.__perf = perf;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const started = performance.now();
      try { return put.apply(this, args); } finally {
        perf.puts.push({ store: this.name, at: started, ms: performance.now() - started, offsetX: args[0]?.settings?.offsetX });
      }
    };
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) perf.longtasks.push({ start: entry.startTime, duration: entry.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch { perf.noLongtasks = true; }
    const relevant = event => (event.type === 'input' ? event.target.matches?.('[data-key]') : Boolean(event.target.closest?.('#plan')));
    for (const type of ['input', 'pointermove']) {
      window.addEventListener(type, event => {
        if (perf.tracking && relevant(event)) perf.current = { type, value: event.target.value ?? null, start: event.timeStamp };
      }, true);
      window.addEventListener(type, () => {
        const record = perf.current;
        if (!record) return;
        perf.current = undefined;
        record.handled = performance.now();
        perf.events.push(record);
        requestAnimationFrame(() => {
          record.frame = performance.now();
          const message = document.querySelector('#layoutMessage');
          record.message = message.hidden ? '' : message.textContent;
          record.pieces = document.querySelectorAll('#panelLayer [data-piece]').length;
          record.offsetX = document.querySelector('[data-key=offsetX]').value;
          // Style, layout and paint of this frame run after the frame callbacks, in the same task; a message posted
          // now is handled in the next task, so it marks the end of that rendering work too.
          const channel = new MessageChannel();
          channel.port1.onmessage = () => { record.painted = performance.now(); channel.port1.close(); };
          channel.port2.postMessage(0);
        });
      });
    }
  });
}

const nextFrames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

function startTracking(page) {
  return page.evaluate(() => {
    Object.assign(window.__perf, { events: [], tracking: true, burstStart: performance.now() });
  });
}

// Waits until every tracked event got its frame and the page stayed idle for a second, then until autosave finished.
async function settle(page) {
  await page.evaluate(() => new Promise(resolve => {
    const perf = window.__perf;
    const check = () => (perf.events.every(event => event.painted) ? setTimeout(resolve, 1000) : setTimeout(check, 50));
    requestAnimationFrame(() => requestAnimationFrame(check));
  }));
  await expect(page.locator('#saveState')).toHaveText('zapisano', { timeout: 120_000 });
  await page.waitForTimeout(300);
}

const round = value => Math.round(value * 10) / 10;
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function collect(page) {
  const data = await page.evaluate(() => {
    const perf = window.__perf;
    perf.tracking = false;
    const from = perf.burstStart;
    return {
      events: perf.events,
      longtasks: perf.longtasks.filter(task => task.start + task.duration >= from),
      puts: perf.puts.filter(put => put.at >= from),
      noLongtasks: Boolean(perf.noLongtasks),
      window: performance.now() - from
    };
  });
  const latencies = data.events.map(event => event.frame - event.start);
  const painted = data.events.map(event => event.painted - event.start);
  const projectPuts = data.puts.filter(put => put.store === 'projects');
  return {
    count: data.events.length,
    // Budget metric: event to the frame callback right after the app's render (the JavaScript part of the frame).
    median: round(median(latencies)),
    max: round(Math.max(...latencies)),
    latencies: latencies.map(round),
    // Event to the end of that frame's style, layout and paint (reported, not used for the budget).
    paintedMedian: round(median(painted)),
    paintedMax: round(Math.max(...painted)),
    steps: data.events.map(event => ({
      value: event.value, ms: round(event.frame - event.start), paintedMs: round(event.painted - event.start), pieces: event.pieces, message: event.message
    })),
    longtasks: { count: data.longtasks.length, total: round(data.longtasks.reduce((sum, task) => sum + task.duration, 0)),
      max: round(Math.max(0, ...data.longtasks.map(task => task.duration))), observerMissing: data.noLongtasks },
    puts: { projects: projectPuts.length, settings: data.puts.filter(put => put.store === 'settings').length,
      offsets: projectPuts.map(put => put.offsetX), syncMs: round(data.puts.reduce((sum, put) => sum + put.ms, 0)) },
    window: round(data.window),
    finalOffsetX: data.events.at(-1)?.offsetX
  };
}

async function report(testInfo, name, metrics) {
  const { steps, ...short } = metrics;
  const shownSteps = steps.length <= 4 ? steps : steps.map(step => step.paintedMs);
  console.log(`[${testInfo.project.name}] ${name} ${JSON.stringify({ ...short, steps: shownSteps })}`);
  await testInfo.attach(name, { body: JSON.stringify(metrics, null, 2), contentType: 'application/json' });
}

const shownLayout = page => page.evaluate(() => {
  const message = document.querySelector('#layoutMessage');
  return { pieces: document.querySelectorAll('#panelLayer [data-piece]').length, message: message.hidden ? '' : message.textContent };
});

async function importHeavy(page) {
  await page.click('#openProjects');
  await page.setInputFiles('#importFile', {
    name: 'duzy-plan.panele.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(heavyProject()))
  });
  await expect(page.locator('#toast')).toHaveText(loadedToast, { timeout: 60_000 });
  await expect(page.locator('#roomInfo')).toHaveText('150 narożników · przeszkody: 40');
  await expect(page.locator('#saveState')).toHaveText('zapisano', { timeout: 60_000 });
  await nextFrames(page);
  const shown = await shownLayout(page);
  // Precondition: the large plan is laid out (herringbone, more than 1000 pieces), not stopped by a message.
  expect(shown.message).toBe('');
  expect(shown.pieces).toBeGreaterThan(1000);
  return shown;
}

// 20 values set like a user holding an arrow key: one change about every 33 ms (the usual key repeat rate). Each change
// is a value plus an "input" event, which is what the field fires while typing or stepping.
const offsets = Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
function offsetBurst(page) {
  return page.evaluate(async values => {
    const field = document.querySelector('[data-key=offsetX]');
    for (const value of values) {
      field.value = String(value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 33));
    }
  }, offsets);
}

// Mouse down on the plan point [x, y] (mm) with the move tool, 20 moves of 8 x 4 px, mouse up.
async function dragLayout(page, [x, y]) {
  await page.click('.tool[data-mode=move]');
  await expect(page.locator('.tool[data-mode=move]')).toHaveAttribute('aria-pressed', 'true');
  const start = await page.evaluate(([px, py]) => {
    const point = new DOMPoint(px, py).matrixTransform(document.querySelector('#plan').getScreenCTM());
    return { x: point.x, y: point.y };
  }, [x, y]);
  await page.mouse.move(start.x, start.y);
  await startTracking(page);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(start.x + i * 8, start.y + i * 4);
  await page.mouse.up();
}

test('the large test project is valid: 150 corners, 40 pillars inside the room', () => {
  const project = heavyProject();
  expect(project.room).toHaveLength(150);
  expect(validRing(project.room)).toBe(true);
  expect(project.obstacles).toHaveLength(40);
  expect(project.obstacles.every(obstacle => validRing(obstacle) && containsObstacle(project.room, obstacle))).toBe(true);
  expect(() => validateProject(structuredClone(project))).not.toThrow();
});

test('default project: 20 quick offset changes each reach a rendered frame within budget (control)', async ({ page }, testInfo) => {
  await instrument(page);
  await openApp(page);
  expect((await shownLayout(page)).pieces).toBeGreaterThan(100);
  await startTracking(page);
  await offsetBurst(page);
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'default-offset-burst', metrics);
  expect(metrics.count).toBe(20);
  expect(metrics.finalOffsetX).toBe('200');
  expect(metrics.median).toBeLessThanOrEqual(budget.median);
  expect(metrics.max).toBeLessThanOrEqual(budget.max);
});

test('[F-102] 20 quick offset changes write the project to IndexedDB once, with the settled value', async ({ page }, testInfo) => {
  await instrument(page);
  await openApp(page);
  await startTracking(page);
  await offsetBurst(page);
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'default-offset-burst-writes', metrics);
  // Positive control: the wrapper sees the writes and the settled value (200) reaches the library.
  expect(metrics.puts.projects).toBeGreaterThanOrEqual(1);
  expect(metrics.puts.offsets.at(-1)).toBe(200);
  // The changes came about 33 ms apart, so only the last value settled: one project write is enough
  // (saveToLibrary also puts the "active" id into the settings store in the same transaction; that put is not counted).
  expect(metrics.puts.projects, 'project writes for one settled offset').toBeLessThanOrEqual(1);
});

test('[F-101] large plan (150 corners, 40 pillars): 20 quick offset changes each reach a rendered frame within budget', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await instrument(page);
  await openApp(page);
  await importHeavy(page);
  await startTracking(page);
  await offsetBurst(page);
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'heavy-offset-burst', metrics);
  // Positive control: every change was rendered and the last frame shows the final offset with the full layout.
  expect(metrics.count).toBe(20);
  expect(metrics.finalOffsetX).toBe('200');
  expect(metrics.steps.at(-1).pieces).toBeGreaterThan(1000);
  expect(metrics.median, 'median ms from an offset change to its rendered frame').toBeLessThanOrEqual(budget.median);
  expect(metrics.max, 'max ms from an offset change to its rendered frame').toBeLessThanOrEqual(budget.max);
});

test('default project: dragging the layout with the move tool keeps every pointer move within budget (control)', async ({ page }, testInfo) => {
  await instrument(page);
  await openApp(page);
  const before = await page.inputValue('[data-key=offsetX]');
  await dragLayout(page, [1000, 1000]);
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'default-drag', metrics);
  expect(metrics.count).toBeGreaterThan(0);
  expect(await page.inputValue('[data-key=offsetX]')).not.toBe(before);
  expect(metrics.puts.projects).toBe(1);
  expect(metrics.median).toBeLessThanOrEqual(budget.median);
  expect(metrics.max).toBeLessThanOrEqual(budget.max);
});

test('[F-103] large plan: dragging the layout with the move tool keeps every pointer move within budget', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await instrument(page);
  await openApp(page);
  await importHeavy(page);
  const before = await page.inputValue('[data-key=offsetX]');
  await dragLayout(page, [6500, 3200]);
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'heavy-drag', metrics);
  // Positive control: the drag moved the layout and was saved once, when the mouse was released.
  expect(metrics.count).toBeGreaterThan(0);
  expect(await page.inputValue('[data-key=offsetX]')).not.toBe(before);
  expect(metrics.puts.projects).toBe(1);
  expect(metrics.median, 'median ms from a pointer move to its rendered frame').toBeLessThanOrEqual(budget.median);
  expect(metrics.max, 'max ms from a pointer move to its rendered frame').toBeLessThanOrEqual(budget.max);
});

// Typing "1800" over 630 renders 1, 18 and 180 on the way. In herringbone 1 and 18 are shorter than the width and stop at
// a message; 180 is a valid board, a little over a quarter of 630, so the plan gets about three times more pieces.
test('[F-104] large plan: typing 1800 over the length 630 blocks no keystroke for more than 500 ms', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await instrument(page);
  await openApp(page);
  await importHeavy(page);
  const field = page.locator('[data-key=length]');
  await field.focus();
  await page.keyboard.press('Control+A');
  await startTracking(page);
  await page.keyboard.type('1800', { delay: 150 });
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'heavy-type-length-1800', metrics);
  // Positive control: four keystrokes, four values; the short ones stop at the herringbone message, 1800 is laid out.
  const shortBoard = 'W jodełce długość musi być większa od szerokości.';
  expect(metrics.steps.map(step => step.value)).toEqual(['1', '18', '180', '1800']);
  expect(metrics.steps[0].message).toBe(shortBoard);
  expect(metrics.steps[1].message).toBe(shortBoard);
  expect(metrics.steps[3].message).toBe('');
  expect(metrics.steps[3].pieces).toBeGreaterThan(0);
  expect(metrics.max, 'max ms from a keystroke to its rendered frame').toBeLessThanOrEqual(budget.max);
});

// The 1- and 2-digit steps of typing a width ("200" over 126): 2 and 20 mm boards would need more candidates than
// planLayout allows (maxCandidates in src/geometry.js), so the guard answers with a message before any clipping.
// The first step still removes the ~1500 pieces of the previous layout from the SVG, so it is held to the max budget.
test('large plan: the 2 and 20 mm steps of typing a width stop at the "Zbyt dużo elementów" guard within budget', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await instrument(page);
  await openApp(page);
  await importHeavy(page);
  const field = page.locator('[data-key=width]');
  await field.focus();
  await page.keyboard.press('Control+A');
  await startTracking(page);
  await page.keyboard.type('200', { delay: 150 });
  await settle(page);
  const metrics = await collect(page);
  await report(testInfo, 'heavy-type-width-200', metrics);
  expect(metrics.steps.map(step => step.value)).toEqual(['2', '20', '200']);
  const tooMany = 'Zbyt dużo elementów do wyświetlenia. Zwiększ ich rozmiar lub zmniejsz rzut.';
  expect(metrics.steps[0]).toMatchObject({ message: tooMany, pieces: 0 });
  expect(metrics.steps[1]).toMatchObject({ message: tooMany, pieces: 0 });
  expect(metrics.steps[0].ms).toBeLessThanOrEqual(budget.max);
  expect(metrics.steps[1].ms).toBeLessThanOrEqual(budget.max);
});
