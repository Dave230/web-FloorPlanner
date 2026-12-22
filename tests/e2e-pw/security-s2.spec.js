import { deflateRawSync } from 'node:zlib';
import { newProject, validateProject } from '../../src/project.js';
import { createShareLink } from '../../src/share.js';
import { openApp, savedProjects, typeInto } from './app.js';
import { expect, test } from './fixtures.js';

// Audit surface S2: opening share links (#p=1.<data>, optional &view=1) in the built app on 127.0.0.1.
// The links are made in Node by the product's own createShareLink, the way an author's browser makes them;
// it reads `location` only when called, so the Node stand-in below is enough.
globalThis.location ??= { origin: 'http://127.0.0.1', pathname: '/' };

const hashOf = link => link.slice(link.indexOf('#'));
const sharedProject = (name = 'Projekt Ani') => ({ ...newProject(), name, template: 'rectangle' });
const shareHash = async (project, view = false) => hashOf(await createShareLink(validateProject(project), view));
// Test fixture: a hand-made link around any payload, for inputs the creator would never make.
const linkFor = text => '#p=1.' + deflateRawSync(Buffer.from(text)).toString('base64url');
const names = async page => (await savedProjects(page)).map(record => record.name).sort();

// The recipient already works on their own project: it is renamed (an edit), autosaved and the only library entry.
async function seedOwnProject(page) {
  await openApp(page);
  await typeInto(page, '#projectName', 'Mój pokój');
  await expect(page.locator('#saveState')).toHaveText('zapisano');
  expect(await names(page)).toEqual(['Mój pokój']);
}

// Opens a link the way a click in a messenger does: a fresh page load (not a same-document hash change).
// It leaves through another document of the same origin (about:blank would make the init script of openApp fail).
async function openLink(page, hash) {
  await page.goto('/favicon.png');
  await page.goto('/' + hash);
  await page.locator('#panelLayer .board').first().waitFor();
  await page.waitForTimeout(1000); // lets an autosave started by the link finish
}

const projectName = page => page.locator('#projectName').inputValue();

test.describe('S2 share links in the app', () => {
  test('[F-21] a preview link does not add the project to the recipient\'s library until they edit', async ({ page }) => {
    await seedOwnProject(page);
    const hash = await shareHash(sharedProject(), true);
    // The recipient opens the same preview link twice and only looks.
    await openLink(page, hash);
    await openLink(page, hash);
    // Precondition: the link opened as a preview, without any question.
    await expect(page.locator('#previewBar')).toBeVisible();
    expect(await projectName(page)).toBe('Projekt Ani');
    await expect(page.locator('#saveState')).toHaveText('podgląd');
    expect(page.dialogs).toEqual([]);
    // The share menu promises "Odbiorca ogląda rzut", the code comment "nothing is saved until the recipient edits",
    // and "Edytuj kopię" says "Projekt zapisany jako Twoja kopia". So looking must not write to the library.
    expect(await names(page)).toEqual(['Mój pokój']);
  });

  test('[F-22] after only looking at a preview, the next visit opens the recipient\'s own project', async ({ page }) => {
    await seedOwnProject(page);
    // Positive control: a plain new visit reopens the recipient's own project.
    await openLink(page, '');
    expect(await projectName(page)).toBe('Mój pokój');
    await openLink(page, await shareHash(sharedProject(), true));
    await expect(page.locator('#previewBar')).toBeVisible();
    expect(await projectName(page)).toBe('Projekt Ani');
    // The recipient closes the preview without editing and later opens the app as usual.
    await openLink(page, '');
    expect(await projectName(page)).toBe('Mój pokój');
  });

  test('a preview link asks nothing and leaves the recipient\'s own saved project untouched', async ({ page }) => {
    await seedOwnProject(page);
    const [own] = await savedProjects(page);
    await openLink(page, await shareHash(sharedProject(), true));
    await expect(page.locator('#previewBar')).toBeVisible();
    expect(page.dialogs).toEqual([]);
    const after = (await savedProjects(page)).find(record => record.id === own.id);
    expect(after).toEqual(own);
  });

  test('an edit link asks first, then adds a copy and keeps the recipient\'s own project', async ({ page }) => {
    await seedOwnProject(page);
    await openLink(page, await shareHash(sharedProject()));
    expect(page.dialogs).toHaveLength(1);
    expect(page.dialogs[0]).toContain('Projekt Ani');
    expect(await projectName(page)).toBe('Projekt Ani');
    expect(await names(page)).toEqual(['Mój pokój', 'Projekt Ani']);
  });

  test('[F-24] the question for an edit link shows the shared project\'s name on one line', async ({ page }) => {
    // 79 characters, accepted by validateProject (names up to 80). The line breaks let the sender write their own
    // lines into the browser's question; the name field itself is one line and cannot hold them.
    const name = 'Salon”.\n\nTwoje projekty zostaną zachowane. Kliknij OK, aby kontynuować.\n\n„Salon';
    // Since the F-31/F-34 fix validateProject turns the line breaks into spaces; the link still carries them.
    expect(validateProject(sharedProject(name)).name).not.toMatch(/[\r\n]/);
    await seedOwnProject(page);
    await openLink(page, await shareHash(sharedProject(name)));
    // Precondition: the question was asked and carries the name.
    expect(page.dialogs).toHaveLength(1);
    expect(page.dialogs[0]).toContain('Twoje projekty zostaną zachowane');
    expect(page.dialogs[0]).not.toMatch(/[\r\n]/);
  });

  test('[F-25] a share link opened in a tab where the app already runs is not ignored', async ({ page }) => {
    await seedOwnProject(page);
    const hash = await shareHash(sharedProject());
    await page.evaluate(() => { window.__sameDocument = true; });
    // Pasting the link into the address bar of the open app changes only the fragment: no page load.
    await page.goto('/' + hash);
    await page.waitForTimeout(1500);
    // Precondition: the same document now holds the link in its address.
    expect(await page.evaluate(() => ({ same: window.__sameDocument === true, link: location.hash.startsWith('#p=1.') })))
      .toEqual({ same: true, link: true });
    // A user expects the same as after a fresh load: the question whether to load the copy.
    expect({ dialogs: page.dialogs.length, name: await projectName(page) }).toEqual({ dialogs: 1, name: 'Projekt Ani' });
  });
});

test.describe('S2 broken share links fail safely', () => {
  const valid = JSON.stringify(validateProject(sharedProject()));
  const cases = [
    ['characters outside base64url', '#p=1.abc$def'],
    ['a truncated deflate stream', linkFor(valid).slice(0, 60)],
    ['deflate of text that is not JSON', linkFor('to nie jest JSON')],
    ['JSON of an invalid project', linkFor('{"version":1,"name":"x"}')],
    ['an unknown link version', '#p=2.' + linkFor(valid).slice(5)],
    ['more than 200000 encoded characters', '#p=1.' + 'A'.repeat(200_001)],
    ['JSON that inflates past 1,000,000 bytes', linkFor(valid + ' '.repeat(1_000_001 - Buffer.byteLength(valid)))],
    ['a broken preview link', '#p=1.abc$def&view=1']
  ];
  for (const [label, hash] of cases) {
    test(label + ': a message, the own project opens, the library is unchanged', async ({ page }) => {
      await seedOwnProject(page);
      await openLink(page, hash);
      await expect(page.locator('#toast')).toHaveText(/Nie można wczytać projektu z linku/);
      expect(await projectName(page)).toBe('Mój pokój');
      expect(await names(page)).toEqual(['Mój pokój']);
      await expect(page.locator('#previewBar')).toBeHidden();
      // The fragment is removed before parsing, so a reload does not repeat the error.
      expect(await page.evaluate(() => location.hash)).toBe('');
      expect(page.errors).toEqual([]);
    });
  }
});
