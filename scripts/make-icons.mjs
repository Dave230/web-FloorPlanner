// Builds the app icons from the logo picture: public/logo.png (top bar), favicon.ico, favicon.png and apple-touch-icon.png.
// The picture is cut down to the square mark (the wordmark below it is left out) and put on a rounded tile.
//
//   npm run icons
//   CHROME_PATH="C:/path/to/chrome.exe" npm run icons
//
// It needs a Chrome or Edge to draw with, like scripts/make-guide-videos.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'assets', 'logo-source.jpg');
const out = path.join(root, 'public');
// The mark inside the picture (928 x 1056): left, top and side of the square to keep.
const crop = { x: 150, y: 138, size: 660 };
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);
const executablePath = candidates.find(file => fs.existsSync(file));
if (!executablePath) throw new Error('No Chrome or Edge found. Set CHROME_PATH.');
if (!fs.existsSync(source)) throw new Error('Missing ' + source);

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.setContent('<canvas></canvas>');
  const dataUrl = 'data:image/jpeg;base64,' + fs.readFileSync(source).toString('base64');
  const png = await page.evaluate(async (dataUrl, crop) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const render = (size, radius) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, size * radius);
      ctx.clip();
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
      return canvas.toDataURL('image/png').split(',')[1];
    };
    return Object.fromEntries([16, 32, 48, 96, 180, 256].map(size => [size, render(size, size >= 180 ? 0 : .2)]));
  }, dataUrl, crop);

  const write = (name, base64) => fs.writeFileSync(path.join(out, name), Buffer.from(base64, 'base64'));
  write('favicon.png', png[96]);
  write('apple-touch-icon.png', png[180]);
  write('logo.png', png[256]);

  // favicon.ico holding 16, 32 and 48 px PNG images.
  const sizes = [16, 32, 48];
  const images = sizes.map(size => Buffer.from(png[size], 'base64'));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(images[i].length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  fs.writeFileSync(path.join(out, 'favicon.ico'), Buffer.concat([header, ...images]));
  console.log('Wrote logo.png, favicon.png, favicon.ico and apple-touch-icon.png to public/');
} finally {
  await browser.close();
}
