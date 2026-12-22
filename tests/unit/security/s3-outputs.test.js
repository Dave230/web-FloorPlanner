// S3 audit: output sinks for user-controlled strings (SVG, CSV, file names). Product code is imported, never copied.
import { describe, expect, test } from 'vitest';
import { buildCsv, buildSvg, safeFileName } from '../../../src/exports.js';
import { bounds, rectangle } from '../../../src/geometry.js';
import { orderPieces, worldPoint } from '../../../src/mounting.js';
import { currentVariant, variantLayout } from '../../../src/planning.js';
import { newProject, validateProject } from '../../../src/project.js';

// XML 1.0 (Fifth Edition), production [2] Char: the only characters a well-formed document may contain.
const notXmlChar = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
// The bytes the app writes: downloadFile() wraps the string in a Blob, and a Blob stores a string as UTF-8
// (lone surrogates become U+FFFD). TextEncoder does the same conversion.
const asSavedFile = text => new TextDecoder().decode(new TextEncoder().encode(text));

// The installation dialog turns a layout into numbered pieces in world coordinates before it calls buildCsv/buildSvg
// (src/installation.js:248-251). This calls the same product functions for the same result.
function piecesOf(project) {
  const variant = currentVariant(project);
  const layout = variantLayout(project, variant);
  const start = variant.mountStart ?? variant.start ?? project.room[0];
  return orderPieces(layout, start).map(piece => {
    const world = piece.polygon.map(ring => ring.map(point => worldPoint(point, layout)));
    return { ...piece, world, worldBox: bounds(world[0]) };
  });
}

describe('S3 SVG export (buildSvg)', () => {
  test('markup characters in the project name are written as entities in the SVG title', () => {
    const project = validateProject({ ...newProject(), name: '<img src=x onerror=alert(1)>&"\'' });
    const svg = buildSvg(project, [], new Set());
    expect(svg).toContain('<title>&lt;img src=x onerror=alert(1)&gt;&amp;&quot;&apos; – rzut z numerami elementów</title>');
    expect(svg).not.toContain('<img');
  });

  // A name copied from another program can carry control characters; an imported file or a share link can carry any.
  // XML 1.0 forbids U+0000-U+0008, U+000B, U+000C, U+000E-U+001F, U+FFFE and U+FFFF, so a viewer refuses the whole file.
  test('[F-31] the SVG file contains only characters XML 1.0 allows when the project name has a control character', () => {
    const names = ['Salon\u0001Kuchnia', 'Salon\u000bKuchnia', 'Salon\u000cKuchnia', 'Salon\u001fKuchnia', 'Salon\uffffKuchnia'];
    const broken = [];
    for (const name of names) {
      // validateProject now turns such characters into spaces (cleanName); the SVG writer must still cope with a raw
      // name, so the name is put on the validated project afterwards.
      expect(validateProject({ ...newProject(), name }).name).toBe('Salon Kuchnia');
      const project = { ...validateProject(newProject()), name };
      const file = asSavedFile(buildSvg(project, piecesOf(project), new Set()));
      expect(file.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      const bad = file.match(notXmlChar);
      if (bad) broken.push(JSON.stringify(name) + ' -> U+' + bad[0].codePointAt(0).toString(16).padStart(4, '0').toUpperCase());
    }
    expect(broken).toEqual([]);
  });

  test('positive control: an ordinary Polish name gives an SVG file of XML characters only', () => {
    const project = validateProject({ ...newProject(), name: 'Łazienka – płytki 60×60 „nowe”' });
    expect(asSavedFile(buildSvg(project, piecesOf(project), new Set()))).not.toMatch(notXmlChar);
  });

  // escapeXml drops a lone surrogate (before F-31 the Blob turned it into U+FFFD); either way the file is valid XML.
  test('a lone surrogate in the name gives an SVG file of XML characters only', () => {
    const project = validateProject({ ...newProject(), name: 'Salon \ud83d' });
    const file = asSavedFile(buildSvg(project, [], new Set()));
    expect(file).not.toMatch(notXmlChar);
    expect(file).toContain('<title>Salon ');
  });
});

describe('S3 CSV export (buildCsv)', () => {
  // No user string is a CSV column today. The check is that no cell can be read as a formula by a spreadsheet:
  // a cell must not start with "=", "+", "@", a tab or a carriage return, and "-" only as the sign of a plain number.
  test('every CSV cell is the header, a plain number or tak/nie, also for a room at negative coordinates', () => {
    const project = validateProject({ ...newProject(), name: '=HYPERLINK("http://example.invalid")', room: rectangle(-6000, -4000, 5600, 3850), obstacles: [] });
    const items = piecesOf(project);
    expect(items.length).toBeGreaterThan(10);
    const csv = buildCsv(items, new Set([items[0].number]));
    expect(csv.startsWith('\ufeffNumer;Rząd;')).toBe(true);
    const cells = csv.slice(1).trim().split('\r\n').slice(1).flatMap(row => row.split(';'));
    // Positive control: negative coordinates do reach the file.
    expect(cells.some(cell => cell.startsWith('-'))).toBe(true);
    const formulaLike = cells.filter(cell => /^[=+@\t\r]/.test(cell) || (cell.startsWith('-') && !/^-\d+(,\d+)?$/.test(cell)));
    expect(formulaLike).toEqual([]);
    expect(cells.filter(cell => !/^-?\d+(,\d+)?$/.test(cell) && cell !== 'tak' && cell !== 'nie')).toEqual([]);
    expect(csv).not.toContain('HYPERLINK');
  });
});

describe('S3 file names (safeFileName)', () => {
  test('path separators, characters Windows forbids and bidi controls are replaced', () => {
    const name = safeFileName('..\\..//a:b*c?d"e<f>g|h\u202eexe.fdp\u0001');
    expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/);
    expect(name).toBe('_______a_b_c_d_e_f_g_h_exe_fdp_');
  });

  test('a name of only dots or only symbols still gives a non-empty name without dots', () => {
    expect(safeFileName('...')).toBe('___');
    expect(safeFileName('')).toBe('projekt');
    expect(safeFileName('🛋️')).toBe('__');
  });

  test('the longest allowed name keeps the file name under the 255-character limit of Windows and macOS', () => {
    const name = safeFileName('Ż'.repeat(80)) + ' - instrukcja montażu.pdf';
    expect(name.length).toBeLessThanOrEqual(255);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
  });
});
