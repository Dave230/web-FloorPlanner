import { test, expect } from './fixtures.js';
import { openApp, summary, typeInto } from './app.js';

// Phase 4 (P4): the main user flows in the built app, run on desktop-1440x900.
// Every test starts with a fresh browser profile (fixtures.js): the default project is "Litera L z filarem",
// herringbone 630 x 126 mm, and the undo history is empty.

const screenPoint = (page, x, y) => page.evaluate(([px, py]) => {
  const point = new DOMPoint(px, py).matrixTransform(document.querySelector('#plan').getScreenCTM());
  return { x: point.x, y: point.y };
}, [x, y]);

const count = text => Number(String(text).replace(/[^\d]/g, ''));

// Clicks the rectangle tool of "Współrzędne" to add an obstacle, then applies the dialog.
async function addObstacle(page, x, y, w, h) {
  await page.click('#geometry');
  await expect(page.locator('#geometryDialog')).toHaveJSProperty('open', true);
  for (const [name, value] of Object.entries({ x, y, w, h })) await page.fill(`#rectangleForm [name=${name}]`, String(value));
  await page.click('#rectangleForm button[value=add]');
  await page.click('#applyGeometry');
  await expect(page.locator('#geometryDialog')).toHaveJSProperty('open', false);
  await page.waitForTimeout(250);
}

// The start point is read back from "Pomiary i oznaczenia": the form shows project.planning.start (or the first corner).
async function startPoint(page) {
  await page.click('#openPlanning');
  const start = await page.evaluate(() => {
    const form = document.querySelector('#startCoordinates');
    return [form.elements.x.value, form.elements.y.value];
  });
  await page.click('#planningDialog .close');
  return start;
}

// Everything an undo step should bring back: the start point, the template, the room line, the length field and the numbers.
async function state(page) {
  return {
    start: await startPoint(page),
    template: await page.inputValue('#template'),
    roomInfo: (await page.textContent('#roomInfo')).trim(),
    length: await page.inputValue('[data-key=length]'),
    ...(await summary(page))
  };
}

const undoButtons = async page => ({ undo: await page.isEnabled('#undo'), redo: await page.isEnabled('#redo') });

test.describe('P4 flows', () => {
  test('initial state: right after loading, the cards, the chips and the costs card show numbers, with no layout message', async ({ page }) => {
    // Read the page as soon as the HTML is parsed, without the helper's pause: the app renders the default
    // template synchronously when its module runs, so no "—" placeholder should be left at that point.
    page.errors = [];
    page.on('pageerror', error => page.errors.push(String(error)));
    await page.addInitScript(() => {
      localStorage.setItem('planer-podlogi:guide-seen', '1');
      localStorage.setItem('planer-podlogi:welcome-hidden', '1');
      localStorage.setItem('planer-podlogi:cards-open', '[0,1,2,3,4]');
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const first = await summary(page);
    expect(await page.inputValue('#template')).toBe('pillar');
    expect(first.area).toMatch(/^\d+,\d{2} m²$/);
    expect(first.needed).toMatch(/^\d+ szt\.$/);
    expect(first.waste).toMatch(/^\d+(,\d)?%$/);
    expect(first.warnings).toMatch(/^\d+$/);
    expect(first.chips).toHaveLength(4);
    expect(first.chips.join(' ')).toMatch(/^\d+,\d m² \d+ paneli odpad \d+(,\d)?% \d+ docinków$/);
    expect(first.message).toBe('');
    expect(await page.textContent('#roomInfo')).toBe('6 narożników · przeszkody: 1');
    expect(await page.textContent('#costArea')).toBe(first.area);
    // The chips repeat the cards.
    expect(count(first.chips[1])).toBe(count(first.needed));
    expect(first.chips[2]).toBe('odpad ' + first.waste);
    // Nothing changes once the library has been read (a fresh profile has no saved project).
    await page.waitForTimeout(500);
    expect(await summary(page)).toEqual(first);
    await expect(page.locator('#undo')).toBeDisabled();
    expect(page.errors).toEqual([]);
  });

  test('happy path: "Litera L z filarem" → slope → Jodełka → moved pattern → saved variant; the variants table matches the cards', async ({ page }) => {
    await openApp(page);
    // The default project already uses this template, so pick another one first: the choice must really run.
    await page.selectOption('#template', 'rectangle');
    await expect(page.locator('#roomInfo')).toHaveText('4 narożników · przeszkody: 0');
    await page.selectOption('#template', 'pillar');
    await expect(page.locator('#roomInfo')).toHaveText('6 narożników · przeszkody: 1');

    // A slope along the top wall, drawn with four clicks (points snap to 50 mm) and "Zakończ".
    await page.click('#drawSlope');
    await expect(page.locator('#plan')).toHaveAttribute('data-mode', 'draw');
    for (const [x, y] of [[0, 0], [5600, 0], [5600, 800], [0, 800]]) {
      const point = await screenPoint(page, x, y);
      await page.mouse.click(point.x, point.y);
    }
    await page.click('#finishShape');
    await expect(page.locator('#slopeLayer [data-slope]')).toHaveCount(1);
    await expect(page.locator('#slopeEditor')).toBeVisible();
    expect([await page.inputValue('#slopeWidth'), await page.inputValue('#slopeDepth')]).toEqual(['5600', '800']);
    // The legend row is replaced by the mode bar while editing, so check the entry itself.
    await expect(page.locator('#slopeLegend')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#reserve')).toHaveText('Dokup zapas: 10–15%');

    // Jodełka (the default is already herringbone, so go through "Prosty").
    await page.click('[data-pattern=straight]');
    await expect(page.locator('[data-pattern=straight]')).toHaveAttribute('aria-pressed', 'true');
    await page.click('[data-pattern=herringbone]');
    await expect(page.locator('[data-pattern=herringbone]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#mirrorField')).toBeVisible();

    // Move the pattern: first with the two fields, then by dragging with "Przesuń układ".
    await page.click('#advanced summary');
    await typeInto(page, '[data-key=offsetX]', 120);
    await typeInto(page, '[data-key=offsetY]', -70);
    const typed = await summary(page);
    await page.click('[data-mode=move]');
    const from = await screenPoint(page, 2000, 1500);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 10, { steps: 5 });
    await page.mouse.move(from.x + 37, from.y + 23, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const offsetX = Number(await page.inputValue('[data-key=offsetX]'));
    const offsetY = Number(await page.inputValue('[data-key=offsetY]'));
    expect(offsetX).toBeGreaterThan(120);
    expect(offsetY).toBeGreaterThan(-70);
    // One drag is one undo step.
    await page.click('#undo');
    await expect(page.locator('[data-key=offsetX]')).toHaveValue('120');
    await expect(page.locator('[data-key=offsetY]')).toHaveValue('-70');
    expect(await summary(page)).toEqual(typed);
    await page.click('#redo');
    await expect(page.locator('[data-key=offsetX]')).toHaveValue(String(offsetX));
    await page.waitForTimeout(200);
    const cards = await summary(page);
    expect(cards.message).toBe('');

    // Save the variant and compare the table with the cards.
    await page.click('#openVariants');
    await page.fill('#variantName', 'Jodełka z przesunięciem');
    await page.click('#variantForm button');
    await expect(page.locator('#variantRows tr')).toHaveCount(2);
    const rows = await page.$$eval('#variantRows tr', items => items.map(row => [...row.cells].slice(0, 4).map(cell => cell.textContent)));
    expect(rows[0][0]).toBe('Bieżący układ · Panele · Jodełka 90°');
    expect(rows[1][0]).toBe('Jodełka z przesunięciem · Panele · Jodełka 90°');
    for (const row of rows) {
      const [pieces, area] = row[1].split(' / ');
      expect(count(pieces)).toBe(count(cards.needed));
      expect(pieces).toMatch(/ szt\.$/);
      // Bought material: pieces × 630 × 126 mm.
      expect(area).toBe(new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(count(cards.needed) * 630 * 126 / 1e6) + ' m²');
      expect(row[2]).toBe(cards.waste);
      expect(row[3]).toBe(cards.warnings);
    }
    expect(count(cards.chips[1])).toBe(count(cards.needed));
    expect(cards.chips[2]).toBe('odpad ' + cards.waste);

    // Loading the variant after another change brings the same numbers back.
    await page.click('#variantsDialog .close');
    await page.click('[data-pattern=straight]');
    await page.waitForTimeout(200);
    expect((await summary(page)).needed).not.toBe(cards.needed);
    await page.click('#openVariants');
    await page.locator('#variantRows tr').nth(1).getByRole('button', { name: 'Wczytaj' }).click();
    await page.waitForTimeout(300);
    expect(await summary(page)).toEqual(cards);
    await expect(page.locator('[data-key=offsetX]')).toHaveValue(String(offsetX));
    await expect(page.locator('[data-key=offsetY]')).toHaveValue(String(offsetY));
    expect(page.errors).toEqual([]);
    expect(page.dialogs).toEqual([]);
  });

  test('undo and redo walk through start point, obstacle and length, restoring each exact state', async ({ page }) => {
    await openApp(page);
    const states = [await state(page)];
    expect(await undoButtons(page)).toEqual({ undo: false, redo: false });

    // 1. Start point from coordinates.
    await page.click('#openPlanning');
    await page.fill('#startCoordinates [name=x]', '300');
    await page.fill('#startCoordinates [name=y]', '200');
    await page.click('#startCoordinates button:not([type])');
    await page.waitForTimeout(250);
    states.push(await state(page));
    // 2. An obstacle from "Współrzędne".
    await addObstacle(page, 3000, 500, 400, 400);
    states.push(await state(page));
    // 3. A new panel length, entered at once.
    await typeInto(page, '[data-key=length]', 800);
    states.push(await state(page));

    // Preconditions: each step changed what it should.
    expect(states.map(item => item.start)).toEqual([['0', '0'], ['300', '200'], ['300', '200'], ['300', '200']]);
    expect(states.map(item => item.roomInfo)).toEqual(['6 narożników · przeszkody: 1', '6 narożników · przeszkody: 1',
      '6 narożników · przeszkody: 2', '6 narożników · przeszkody: 2']);
    expect(states.map(item => item.template)).toEqual(['pillar', 'pillar', 'custom', 'custom']);
    expect(states.map(item => item.length)).toEqual(['630', '630', '630', '800']);
    for (let i = 1; i < states.length; i++) expect(states[i]).not.toEqual(states[i - 1]);

    // Undo with the button, three times, back to the start; then the button is off.
    for (let i = states.length - 2; i >= 0; i--) {
      await page.click('#undo');
      await page.waitForTimeout(250);
      expect(await state(page), 'after undo to state ' + i).toEqual(states[i]);
    }
    expect(await undoButtons(page)).toEqual({ undo: false, redo: true });

    // Redo with Ctrl+Y (focus on the page, not in a field), three times.
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 1; i < states.length; i++) {
      await page.keyboard.press('Control+Y');
      await page.waitForTimeout(250);
      expect(await state(page), 'after redo to state ' + i).toEqual(states[i]);
    }
    expect(await undoButtons(page)).toEqual({ undo: true, redo: false });

    // Ctrl+Z and Ctrl+Shift+Z on the page do the same as the buttons.
    await page.keyboard.press('Control+Z');
    await page.waitForTimeout(250);
    expect(await state(page)).toEqual(states[2]);
    await page.keyboard.press('Control+Shift+Z');
    await page.waitForTimeout(250);
    expect(await state(page)).toEqual(states[3]);
    // A new edit after an undo drops the redo branch.
    await page.click('#undo');
    await typeInto(page, '[data-key=width]', 140);
    expect(await undoButtons(page)).toEqual({ undo: true, redo: false });
    expect(page.errors).toEqual([]);
  });

  test('[F-71] typing 1800 over 630 in "Długość" is undone by one Ctrl+Z', async ({ page }) => {
    // A user types a value and presses Ctrl+Z to get the old value back. Any editor treats one typed value as one
    // step; the app records every keystroke (1, 18, 180, 1800) as its own history entry.
    await openApp(page);
    const field = page.locator('[data-key=length]');
    await expect(field).toHaveValue('630');
    const before = await summary(page);
    await field.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('1800', { delay: 60 });
    await field.blur();
    await page.waitForTimeout(250);
    // Precondition: the value was typed and used, and focus is on the page, not in a field.
    await expect(field).toHaveValue('1800');
    expect(await summary(page)).not.toEqual(before);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    // Count the steps: press Ctrl+Z until the undo button turns off.
    const values = [];
    for (let i = 0; i < 8 && await page.isEnabled('#undo'); i++) {
      await page.keyboard.press('Control+Z');
      await page.waitForTimeout(200);
      values.push(await field.inputValue());
    }
    test.info().annotations.push({ type: 'values after each Ctrl+Z', description: values.join(' → ') });
    expect(values.at(-1), 'the history does reach the old value').toBe('630');
    expect(values, 'one Ctrl+Z restores 630, and it is the only step').toEqual(['630']);
  });

  test('[F-72] typing a long project name keeps an earlier plan change in the undo history', async ({ page }) => {
    // The history keeps 60 entries (app.js recordEdit). Because every keystroke of the name is an entry, typing a
    // name of 60 letters pushes the obstacle added just before out of the history, so it can no longer be undone.
    // A user expects typing the name to be one step: two undos remove the name and then the obstacle.
    await openApp(page);
    await addObstacle(page, 3000, 500, 400, 400);
    await expect(page.locator('#roomInfo')).toHaveText('6 narożników · przeszkody: 2');
    const name = 'Mieszkanie przy ul. Długiej 15/4: salon z aneksem kuchennym, wariant drugi';
    // Precondition: the name fits the field (maxlength 80) and has more than 60 letters other than spaces.
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.replace(/\s/g, '').length).toBeGreaterThan(60);
    await page.click('#projectName');
    await page.keyboard.press('Control+A');
    await page.keyboard.type(name, { delay: 10 });
    await page.locator('#projectName').blur();
    await expect(page.locator('#projectName')).toHaveValue(name);

    let undos = 0;
    while (undos < 80 && await page.isEnabled('#undo')) {
      await page.click('#undo');
      undos++;
    }
    await page.waitForTimeout(250);
    const after = { undos, name: await page.inputValue('#projectName'), roomInfo: (await page.textContent('#roomInfo')).trim() };
    test.info().annotations.push({ type: 'after undoing everything', description: JSON.stringify(after) });
    // Positive control: undo ran, the typed name is gone.
    expect(undos).toBeGreaterThan(0);
    expect(after.name).not.toBe(name);
    expect(after, 'the obstacle and the old name can still be undone').toEqual({ undos: 2, name: 'Pokój', roomInfo: '6 narożników · przeszkody: 1' });
  });

  test('[F-73] Ctrl+Z with the caret in a number field does not undo an earlier, unrelated change of the plan', async ({ page }) => {
    // In a text or number field Ctrl+Z belongs to the field (the browser undoes the typing there). The app catches
    // the shortcut on the whole document, so with the caret in "Długość" it silently removes an obstacle added before.
    await openApp(page);
    await addObstacle(page, 3000, 500, 400, 400);
    const roomInfo = page.locator('#roomInfo');
    await expect(roomInfo).toHaveText('6 narożników · przeszkody: 2');
    // Positive control: on the page, Ctrl+Z removes the obstacle and Ctrl+Y puts it back.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Control+Z');
    await expect(roomInfo).toHaveText('6 narożników · przeszkody: 1');
    await page.keyboard.press('Control+Y');
    await expect(roomInfo).toHaveText('6 narożników · przeszkody: 2');

    // Now the user clicks into "Długość" (nothing typed yet) and presses Ctrl+Z.
    const field = page.locator('[data-key=length]');
    await field.click();
    expect(await page.evaluate(() => document.activeElement.dataset.key)).toBe('length');
    await page.keyboard.press('Control+Z');
    await page.waitForTimeout(250);
    await expect(field).toHaveValue('630');
    await expect(roomInfo, 'the obstacle outside the field stays').toHaveText('6 narożników · przeszkody: 2');
  });
});
