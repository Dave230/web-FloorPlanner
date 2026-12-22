import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { beforeAll, describe, expect, test } from 'vitest';
import { validRing } from '../../../src/geometry.js';
import { newProject, validateProject } from '../../../src/project.js';

// Audit surface S2: share links (#p=1.<base64url(deflate-raw(JSON))>, optional &view=1), src/share.js in Node.
// createShareLink builds the link from `location`, which Node does not have.
globalThis.location = { origin: 'http://127.0.0.1', pathname: '/' };
let share;
beforeAll(async () => { share = await import('../../../src/share.js'); });

const hashOf = link => link.slice(link.indexOf('#'));
// Test fixture: a hand-made link around any payload, to feed the reader inputs the creator would never make.
const linkFor = (text, suffix = '') => '#p=1.' + deflateRawSync(Buffer.from(text)).toString('base64url') + suffix;
// Decodes a link the product made, to measure what it carries.
const jsonOf = hash => inflateRawSync(Buffer.from(hash.slice(5).split('&')[0], 'base64url'));

// A star-shaped ring of n integer points (one per angle step, so it never crosses itself).
function ring(cx, cy, radius, n, random) {
  return Array.from({ length: n }, (_, i) => {
    const angle = 2 * Math.PI * i / n, r = radius * (1 - 0.05 * random());
    return [Math.round(cx + r * Math.cos(angle)), Math.round(cy + r * Math.sin(angle))];
  });
}

// A project at the limits validateProject allows: 150-point room within 20 × 20 m, 15 obstacles and 50 slopes of 150 points, 100 marks
// (zones of 150 points), 12 variants, 80-character labels. Coordinates stay within 40 m, far inside the 100 m limit.
function largestProject() {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = k => [3000 + (k % 5) * 3500, 3000 + (Math.floor(k / 5) % 5) * 3500];
  const project = newProject();
  project.id = '00000000-0000-4000-8000-000000000023'; // a fixed id keeps the link length the same on every run
  project.name = 'Duży rzut '.padEnd(80, 'x');
  project.template = 'custom';
  project.room = ring(10000, 10000, 9900, 150, random);
  project.obstacles = Array.from({ length: 15 }, (_, k) => ring(...at(k), 1200, 150, random));
  project.slopes = Array.from({ length: 50 }, (_, k) => ring(...at(k), 1400, 150, random));
  project.planning.marks = Array.from({ length: 100 }, (_, k) => ({
    type: 'zone', label: ('Strefa ' + k).padEnd(80, 'ż'), points: ring(...at(k), 1000, 150, random), width: 10, height: 0
  }));
  project.planning.variants = Array.from({ length: 12 }, (_, k) => ({
    name: ('Wariant ' + k).padEnd(80, 'x'), material: 'panels', settings: { ...project.settings }, start: null, mountStart: null
  }));
  return project;
}

describe('S2 share links: round trip and parsing', () => {
  test('a normal project survives the link: same plan, a new id, mounting progress dropped', async () => {
    const project = validateProject(newProject());
    project.planning.progress = { key: 'k', done: [1, 2] };
    const link = await share.createShareLink(project);
    expect(link.startsWith('http://127.0.0.1/#p=1.')).toBe(true);
    const read = await share.readShareLink(hashOf(link));
    expect(read.room).toEqual(project.room);
    expect(read.settings).toEqual(project.settings);
    expect(read.id).not.toBe(project.id);
    expect(read.planning.progress).toEqual({ key: '', done: [] });
  });

  test('the view flag is recognised only as an exact "view=1" parameter after the data', () => {
    const cases = {
      '#p=1.abc&view=1': true, '#p=1.abc&view=1&x=2': true, '#p=1.abc&x=2&view=1': true,
      '#p=1.abc': false, '#p=1.abc&view=10': false, '#p=1.abc&view=0': false, '#p=1.abc&view=': false,
      '#p=1.abc&VIEW=1': false, '#p=2.abc&view=1': false, '#view=1': false
    };
    for (const [hash, view] of Object.entries(cases)) expect([hash, share.isViewLink(hash)]).toEqual([hash, view]);
    expect(share.hasShareLink('#p=2.abc')).toBe(true);
    expect(share.hasShareLink('#plan')).toBe(false);
  });

  test('extra "&" parameters do not change the project that is read', async () => {
    const hash = hashOf(await share.createShareLink(validateProject(newProject()), true));
    const plain = await share.readShareLink(hash);
    const extra = await share.readShareLink(hash + '&x=1&view=10');
    expect({ ...extra, id: '' }).toEqual({ ...plain, id: '' });
  });
});

describe('S2 share links: malformed and hostile input is refused', () => {
  const valid = JSON.stringify(validateProject(newProject()));
  const cases = [
    ['empty data', '#p=1.', undefined],
    ['characters outside base64url', '#p=1.abc$def', 'Nieprawidłowe znaki w linku.'],
    ['base64 of an impossible length', '#p=1.A', undefined],
    ['truncated deflate stream', linkFor(valid).slice(0, 60), undefined],
    ['deflate of text that is not JSON', linkFor('to nie jest JSON'), undefined],
    ['JSON null', linkFor('null'), 'Plik nie zawiera prawidłowego projektu Planera podłogi.'],
    ['JSON of an invalid project', linkFor('{"version":1,"name":"x"}'), 'Plik nie zawiera prawidłowego projektu Planera podłogi.'],
    ['an unknown link version', '#p=2.' + linkFor(valid).slice(5), 'Nieznana wersja linku.'],
    ['more than 200000 encoded characters', '#p=1.' + 'A'.repeat(200_001), 'Link jest zbyt długi.']
  ];
  for (const [name, hash, message] of cases) {
    test('refuses ' + name, async () => {
      const result = share.readShareLink(hash);
      await expect(result).rejects.toThrow();
      if (message) await expect(result).rejects.toThrow(message);
    });
  }

  test('decompression is cut at 1,000,000 bytes of JSON: exactly the limit opens, one byte more is refused', async () => {
    // Trailing spaces keep the JSON valid, so only the size decides. Deflate packs them into a link of about 1 kB.
    // The limit counts UTF-8 bytes ("Pokój" has a two-byte letter), not JavaScript characters.
    const bytes = Buffer.byteLength(valid);
    const atLimit = linkFor(valid + ' '.repeat(1_000_000 - bytes));
    const overLimit = linkFor(valid + ' '.repeat(1_000_001 - bytes));
    expect(atLimit.length).toBeLessThan(5_000);
    expect((await share.readShareLink(atLimit)).room).toEqual(JSON.parse(valid).room);
    await expect(share.readShareLink(overLimit)).rejects.toThrow('Dane w linku są zbyt duże.');
  });

  test('a "__proto__" key in the link does not pollute Object.prototype', async () => {
    const source = JSON.parse(valid);
    const text = JSON.stringify(source).slice(0, -1)
      + ',"__proto__":{"polluted":1},"settings":' + JSON.stringify({ ...source.settings }).slice(0, -1) + ',"__proto__":{"polluted":2}}}';
    const read = await share.readShareLink(linkFor(text));
    expect(read.room).toEqual(source.room);
    expect({}.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(read.settings)).toBe(Object.prototype);
  });
});

describe('S2 share links: size limits of the creator and the reader agree', () => {
  test('[F-23] a valid project at the format limits gets a link the app can open, or no link at all', async () => {
    const project = largestProject();
    // Precondition: the project is valid, every ring passes, and nothing is dropped by validation.
    const valid = validateProject(project);
    expect([valid.room, ...valid.obstacles, ...valid.slopes, ...valid.planning.marks.map(mark => mark.points)].every(validRing)).toBe(true);
    expect([valid.obstacles.length, valid.slopes.length, valid.planning.marks.length, valid.planning.variants.length]).toEqual([15, 50, 100, 12]);
    // Positive control: the same project with half the zones round-trips, so the encoder and the reader work.
    const smaller = { ...valid, planning: { ...valid.planning, marks: valid.planning.marks.slice(0, 50) } };
    expect((await share.readShareLink(hashOf(await share.createShareLink(smaller)))).planning.marks).toHaveLength(50);

    // The user expects either a working link or the error that tells them to export (shareProject's catch).
    let link;
    try { link = await share.createShareLink(valid); } catch { return; }
    const hash = hashOf(link);
    const json = jsonOf(hash).length;
    const outcome = await share.readShareLink(hash).then(() => 'opens', error => 'refused: ' + error.message);
    expect({ encoded: hash.length - 5, json, outcome }).toEqual({ encoded: hash.length - 5, json, outcome: 'opens' });
  });
});
