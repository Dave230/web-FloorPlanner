// Records the short looping videos shown in the "Jak używać" window.
//
// It drives the real, built app (dist/) in a headless Chrome/Edge: a fake cursor and click ripples are drawn
// on top, every state is captured as a frame, and the frames are encoded to WebM with MediaRecorder
// (no ffmpeg needed). Output: public/guide/step-N.webm and a poster step-N.jpg.
//
//   npm run build && npm run guide:videos            # all steps
//   npm run guide:videos -- 3                         # only step 3
//   CHROME_PATH="C:/path/to/chrome.exe" npm run guide:videos
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'public', 'guide');
const VIEW = { width: 1280, height: 720 }; // 16:9; only the workspace is visible (top bar, intro and footer are hidden)
const OUT = { width: 960, height: 540 };
const BITRATE = 1_800_000;

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const chromePath = chromeCandidates.find(candidate => fs.existsSync(candidate));
if (!chromePath) throw new Error('Nie znaleziono Chrome/Edge. Ustaw zmienną CHROME_PATH.');
if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Brak katalogu dist. Najpierw uruchom: npm run build');

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.json': 'application/json' };
const server = http.createServer((request, response) => {
  let file = path.join(dist, decodeURIComponent(request.url.split('?')[0]));
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  response.writeHead(200, { 'content-type': mime[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

async function createScene() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ ...VIEW, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('planer-podlogi:guide-seen', '1');
    localStorage.setItem('planer-podlogi:welcome-hidden', '1');
    HTMLAnchorElement.prototype.click = function () {}; // no real downloads while recording
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '.topbar, .intro, .site-footer, #workspaceSummary, .welcome { display: none !important; }'
      + '.workspace:not(.is-large) { height: 672px !important; }'
      + 'main { padding-top: 24px !important; padding-bottom: 0 !important; }'
      + '#fx-cursor, #fx-ripple { all: unset; position: fixed; left: 0; top: 0; margin: 0; padding: 0; border: 0; background: transparent; overflow: visible; pointer-events: none; }'
      + '#fx-ripple { width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%; border: 3px solid #3b9eff; box-sizing: border-box; opacity: 0; }'
      + '#fx-cursor { filter: drop-shadow(0 1px 2px rgba(0,0,0,.45)); }';
    document.head.append(style);
    const ripple = document.createElement('div');
    ripple.id = 'fx-ripple';
    ripple.popover = 'manual';
    const cursor = document.createElement('div');
    cursor.id = 'fx-cursor';
    cursor.popover = 'manual';
    cursor.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M5 3l14 8-6 2 4 7-3 1.5-4-7-5 4z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.body.append(ripple, cursor);
    // Popovers live in the top layer, so the cursor stays above modal dialogs; re-showing keeps it topmost.
    window.__promote = () => { for (const element of [ripple, cursor]) { if (element.matches(':popover-open')) element.hidePopover(); element.showPopover(); } };
    window.__promote();
  });

  const frames = [];
  const pointer = { x: 700, y: 470 };
  const scene = { page, frames, pointer };

  const rect = selector => page.evaluate(sel => {
    const element = document.querySelector(sel);
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }, selector);
  const setCursor = (x, y) => page.evaluate((px, py) => {
    document.getElementById('fx-cursor').style.transform = 'translate(' + (px - 3) + 'px,' + (py - 2) + 'px)';
  }, x, y);
  const setRipple = (x, y, p) => page.evaluate((px, py, progress) => {
    const ripple = document.getElementById('fx-ripple');
    ripple.style.transform = 'translate(' + px + 'px,' + py + 'px) scale(' + (0.35 + progress * 1.1) + ')';
    ripple.style.opacity = progress < 0 ? '0' : String(1 - progress);
  }, x, y, p);

  scene.settle = (ms = 160) => sleep(ms);
  scene.shot = async (ms = 80) => {
    await page.evaluate(() => window.__promote());
    frames.push({ png: await page.screenshot({ type: 'png' }), ms });
  };
  scene.hold = async ms => { await scene.settle(120); await scene.shot(ms); };
  scene.rect = rect;
  scene.roomBox = () => rect('#roomLayer path');

  scene.move = async (x, y, ms = 650) => {
    const from = { ...pointer };
    const steps = Math.max(2, Math.round(ms / 80));
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps);
      pointer.x = from.x + (x - from.x) * t;
      pointer.y = from.y + (y - from.y) * t;
      await setCursor(pointer.x, pointer.y);
      await page.mouse.move(pointer.x, pointer.y);
      await scene.shot(80);
    }
  };
  scene.click = async (x, y, ms = 600) => {
    await scene.move(x, y, ms);
    await page.mouse.down();
    for (const p of [0.05, 0.45, 0.85]) {
      await setRipple(x, y, p);
      await scene.shot(70);
    }
    await page.mouse.up();
    await setRipple(x, y, -1);
    await scene.settle(220);
    await scene.shot(140);
  };
  scene.drag = async (from, to, ms = 900) => {
    await scene.move(from[0], from[1], 600);
    await page.mouse.down();
    const steps = Math.max(3, Math.round(ms / 80));
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps);
      pointer.x = from[0] + (to[0] - from[0]) * t;
      pointer.y = from[1] + (to[1] - from[1]) * t;
      await setCursor(pointer.x, pointer.y);
      await page.mouse.move(pointer.x, pointer.y);
      await scene.settle(40);
      await scene.shot(80);
    }
    await page.mouse.up();
    await scene.settle(200);
    await scene.shot(160);
  };
  // Smoothly scrolls a scrollable element to `target` (px from the top).
  scene.scrollElement = async (selector, target, ms = 700) => {
    const start = await page.evaluate(sel => document.querySelector(sel).scrollTop, selector);
    const steps = Math.max(2, Math.round(ms / 80));
    for (let i = 1; i <= steps; i++) {
      const value = start + (target - start) * ease(i / steps);
      await page.evaluate((sel, v) => { document.querySelector(sel).scrollTop = v; }, selector, value);
      await scene.shot(80);
    }
    await scene.settle(120);
  };
  // Scroll the side panel so the card that contains `selector` starts at the top.
  scene.scrollPanelTo = async (selector, ms = 700) => {
    const target = await page.evaluate(sel => {
      const panel = document.querySelector('.settings');
      const card = document.querySelector(sel).closest('.settings-card');
      return panel.scrollTop + card.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    }, selector);
    await scene.scrollElement('.settings', Math.max(0, target), ms);
  };
  scene.ensureVisible = async selector => {
    const delta = await page.evaluate(sel => {
      const element = document.querySelector(sel);
      const panel = document.querySelector('.settings');
      if (!element || !panel.contains(element)) return 0;
      const e = element.getBoundingClientRect(), p = panel.getBoundingClientRect();
      if (e.bottom > p.bottom - 10) return e.bottom - p.bottom + 24;
      if (e.top < p.top + 10) return e.top - p.top - 24;
      return 0;
    }, selector);
    if (delta) {
      const top = await page.evaluate(() => document.querySelector('.settings').scrollTop);
      await scene.scrollElement('.settings', Math.max(0, top + delta), 500);
    }
  };
  scene.clickEl = async (selector, ms = 600) => {
    await scene.ensureVisible(selector);
    const r = await rect(selector);
    if (!r) throw new Error('Brak elementu ' + selector);
    await scene.click(r.left + r.width / 2, r.top + r.height / 2, ms);
  };
  scene.typeInto = async (selector, text) => {
    await scene.clickEl(selector);
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Control');
    await page.keyboard.type(text);
    await scene.settle(260);
    await scene.shot(900);
  };
  // Native <select> popups are not captured, so show the click and then the result.
  scene.choose = async (selector, value, hold = 1000) => {
    await scene.clickEl(selector);
    await page.select(selector, value);
    await scene.settle(300);
    await scene.shot(hold);
  };
  await setCursor(pointer.x, pointer.y);
  scene.close = () => context.close();
  return scene;
}

// ---- Scenarios (one per step of the guide) -------------------------------------------------------------

const at = (box, x, y) => [box.left + x / 5600 * box.width, box.top + y / 3850 * box.height]; // L-shaped room coordinates

const scenarios = {
  // 1. Room: template, then reshape by dragging walls.
  async 1(s) {
    await s.hold(1200);
    await s.choose('#template', 'rectangle', 1200);
    await s.clickEl('.tool[data-mode="edit"]');
    await s.hold(500);
    let box = await s.roomBox();
    await s.drag([box.right - 1, box.top + box.height * .5], [box.right + 80, box.top + box.height * .5], 1100);
    box = await s.roomBox();
    await s.drag([box.left + box.width * .5, box.bottom - 1], [box.left + box.width * .5, box.bottom + 36], 900);
    await s.hold(1000);
    await s.choose('#template', 'pillar', 1400);
  },

  // 2. Panels and layout: size, pattern, direction and moving the whole pattern.
  async 2(s) {
    await s.scrollPanelTo('#materialHeading');
    await s.hold(800);
    await s.typeInto('[data-key="length"]', '750');
    await s.typeInto('[data-key="width"]', '150');
    for (const pattern of ['straight', 'chevron', 'basket', 'herringbone']) {
      await s.clickEl('[data-pattern="' + pattern + '"]');
      await s.hold(1100);
    }
    await s.choose('#angle', '45', 1200);
    await s.choose('#angle', '90', 900);
    await s.clickEl('.tool[data-mode="move"]');
    const box = await s.roomBox();
    const cx = box.left + box.width * .5, cy = box.top + box.height * .45;
    await s.drag([cx, cy], [cx + 55, cy + 34], 1000);
    await s.hold(1200);
  },

  // 3. Optimisation: important walls, symmetry, search, preview and apply.
  async 3(s) {
    await s.scrollPanelTo('#optimizerHeading');
    await s.hold(900);
    await s.clickEl('#choosePriorities');
    const box = await s.roomBox();
    await s.click(...at(box, 2800, 1));
    await s.click(...at(box, 1, 1925));
    await s.hold(900);
    await s.clickEl('#chooseSymmetry');
    await s.click(...at(box, 1, 1925));
    await s.click(...at(box, 5599, 1300));
    await s.hold(900);
    await s.clickEl('#optimize');
    for (let i = 0; i < 40; i++) {
      if (!(await s.page.$eval('#optimizerResults', element => element.hidden))) break;
      await s.settle(100);
      await s.shot(120);
    }
    await s.hold(1500);
    await s.clickEl('#optimizerResults button.optimization-row');
    await s.hold(1800);
    await s.clickEl('#applyPreview');
    await s.hold(1500);
  },

  // 4. Project and mounting: floor-plan tools (door, sofa) and layout variants.
  async 4(s) {
    await s.clickEl('#openPlanning');
    await s.hold(1000);
    await s.choose('#planKind', 'door', 1100);
    await s.clickEl('#planToolForm button.primary');
    await s.settle(300);
    let box = await s.roomBox();
    await s.click(...at(box, 1100, 1));
    await s.click(...at(box, 2300, 1));
    await s.hold(1400);
    await s.clickEl('#openPlanning');
    await s.choose('#planKind', 'sofa', 1100);
    await s.clickEl('#planToolForm button.primary');
    await s.settle(300);
    box = await s.roomBox();
    // Keep clear of the hint bar that overlays the bottom of the plan while placing an element.
    await s.click(...at(box, 500, 1700));
    await s.click(...at(box, 2500, 1700));
    await s.hold(1400);
    await s.clickEl('#openVariants');
    await s.hold(900);
    await s.typeInto('#variantName', 'Jodelka 630 x 126');
    await s.clickEl('#variantForm button.primary');
    await s.hold(1800);
    await s.page.keyboard.press('Escape');
    await s.hold(900);
  },

  // 5. Mounting instruction: zoom, tick off a piece, download the PDF.
  async 5(s) {
    await s.clickEl('#openInstallation');
    await s.settle(600);
    await s.hold(1500);
    await s.clickEl('#mapZoomIn');
    await s.clickEl('#mapZoomIn');
    const plan = await s.rect('#installationPlan');
    const cx = plan.left + plan.width * .5, cy = plan.top + plan.height * .5;
    await s.drag([cx, cy], [cx - 90, cy - 40], 800);
    await s.clickEl('#mapReset');
    await s.hold(500);
    await s.scrollElement('#installationDialog', 400, 900);
    await s.clickEl('.cut-card .mount-check input');
    await s.hold(800);
    await s.scrollElement('#installationDialog', 0, 800);
    await s.clickEl('#downloadInstallation');
    for (let i = 0; i < 5; i++) { await s.settle(120); await s.shot(110); }
    await s.hold(1800);
  }
};

// ---- Encoding -------------------------------------------------------------------------------------------

async function encode(frames) {
  const page = await browser.newPage();
  await page.goto('about:blank');
  const used = await page.evaluate(async (w, h, bps) => {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bps });
    const chunks = [];
    recorder.ondataavailable = event => event.data.size && chunks.push(event.data);
    window.__rec = { canvas, ctx, track, recorder, chunks };
    recorder.start(500);
    return type;
  }, OUT.width, OUT.height, BITRATE);
  for (const frame of frames) {
    await page.evaluate(async b64 => {
      const { canvas, ctx, track } = window.__rec;
      const image = new Image();
      image.src = 'data:image/png;base64,' + b64;
      await image.decode();
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      track.requestFrame();
    }, frame.png.toString('base64'));
    await sleep(frame.ms);
  }
  const last = frames.at(-1).png.toString('base64');
  await page.evaluate(() => window.__rec.track.requestFrame());
  await sleep(250);
  const video = await page.evaluate(async () => {
    const { recorder, chunks } = window.__rec;
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  });
  await page.close();
  return { video: Buffer.from(video, 'base64'), codec: used, last };
}

async function poster(frame) {
  const page = await browser.newPage();
  await page.goto('about:blank');
  const data = await page.evaluate(async (b64, w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const image = new Image();
    image.src = 'data:image/png;base64,' + b64;
    await image.decode();
    canvas.getContext('2d').drawImage(image, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', .82).split(',')[1];
  }, frame.png.toString('base64'), OUT.width, OUT.height);
  await page.close();
  return Buffer.from(data, 'base64');
}

fs.mkdirSync(outDir, { recursive: true });
const requested = process.argv.slice(2).map(Number).filter(Boolean);
const numbers = Object.keys(scenarios).map(Number).filter(n => !requested.length || requested.includes(n));
try {
  for (const number of numbers) {
    const started = Date.now();
    const scene = await createScene();
    console.log('krok ' + number + ': nagrywam scenariusz...');
    await scenarios[number](scene);
    console.log('krok ' + number + ': ' + scene.frames.length + ' klatek, koduję wideo...');
    const total = scene.frames.reduce((sum, frame) => sum + frame.ms, 0);
    let elapsed = 0;
    const mid = scene.frames.find(frame => (elapsed += frame.ms) >= total * .45) ?? scene.frames[0];
    const [{ video, codec }, image] = await Promise.all([encode(scene.frames), poster(mid)]);
    fs.writeFileSync(path.join(outDir, 'step-' + number + '.webm'), video);
    fs.writeFileSync(path.join(outDir, 'step-' + number + '.jpg'), image);
    await scene.close();
    console.log('krok ' + number + ': ' + scene.frames.length + ' klatek, ' + (total / 1000).toFixed(1) + ' s, '
      + (video.length / 1024).toFixed(0) + ' KB (' + codec + '), poster ' + (image.length / 1024).toFixed(0) + ' KB, '
      + ((Date.now() - started) / 1000).toFixed(0) + ' s pracy');
  }
} finally {
  await Promise.race([browser.close().catch(() => {}), sleep(5000)]);
  server.close();
  process.exit(process.exitCode ?? 0);
}
