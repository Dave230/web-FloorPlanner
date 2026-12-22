# Brief shared by every audit worker

Repository: `d:\work\web-Panele`. Windows 11, PowerShell. Use the `execute_pwsh` tool, and set `cwd` to the repository on every call. The app is "Floor Planner": vanilla JS and Vite, Polish UI, all logic in the browser, no server. The audit targets commit `360519f`.

## Hard rules

- Do NOT modify `src/`, `index.html`, `package.json`, `package-lock.json`, `vite`/`vitest`/`playwright` configs, `tests/helpers/*`, `tests/e2e/*.mjs`, `tests/unit/*.mjs`, `tests/e2e-pw/fixtures.js` or `tests/e2e-pw/app.js`. Create only the files assigned to you.
- Do not commit or push, and do not install packages.
- Do not run `npm run build`: `dist/` is already built from `360519f`. Do not run `npm test`.
- No network access except the local preview server. Do not read credentials or browser profiles.
- Another person may edit `src/` while you work. If `git status --short src index.html` shows changes, take line numbers from `git show HEAD:<path>`.
- Give every shell command a bounded timeout (the tool's `timeout` parameter, at most 300000 ms). Do not start background servers yourself.

## Unit tests (Vitest)

- Files go in `tests/unit/**/*.test.js`.
- Run only your own file: `npx vitest run <file>`. The `node` environment is Node 24, with `crypto.randomUUID`, `CompressionStream`, `atob` and `structuredClone` as globals.
- Importable in Node:
  - `src/geometry.js`, `project.js`, `planning.js`, `costs.js`, `mounting.js` and `optimizer.js`;
  - `src/exports.js`: `buildCsv` and `buildSvg`. `downloadFile` needs the DOM.
  - `src/share.js`.
- Not importable in Node:
  - `src/library.js` needs IndexedDB, so it works only in the browser;
  - `src/app.js` and `src/view.js` are DOM only;
  - `src/pdf.js` imports fonts with `?url`, so generate a PDF in the browser.

## Browser tests (Playwright)

- Files go in `tests/e2e-pw/<name>.spec.js`.
- ALWAYS `import { test, expect } from './fixtures.js'`. The plain `@playwright/test` fixtures hang on Windows, because Edge locks its temporary profile.
- Helpers are in `tests/e2e-pw/app.js`. Read it first:
  - `openApp(page, { hash, storage, guide, answer })`: collects `page.errors` and accepts dialogs into `page.dialogs`;
  - `typeInto(page, selector, value)`;
  - `summary(page)`;
  - `savedProjects(page)`: the IndexedDB records.
- Converting plan millimetres to screen pixels: `new DOMPoint(x, y).matrixTransform(document.querySelector('#plan').getScreenCTM())`. See `tests/e2e/modes.test.mjs`, which also shows how drawing and the tools are driven. The puppeteer tests in `tests/e2e/*.mjs` show many working selectors.
- Run on your own port. In PowerShell: `$env:PW_PORT='<port>'; $env:PW_SKIP_BUILD='1'; $env:PW_TAG='<tag>'; npx playwright test tests/e2e-pw/<file> --project=desktop-1440x900 --reporter=line`. The other projects are `laptop-1366x768` and `tablet-768x1024`.
- Downloads: `const download = await Promise.all([page.waitForEvent('download'), page.click(sel)]).then(([d]) => d)`, then `await download.path()`.
- File import: `page.setInputFiles('#importFile', { name, mimeType: 'application/json', buffer })`. `#importFile` sits inside `#projectsDialog`, which is opened by `#openProjects`.

## Test convention

- **A defect proof asserts the correct behaviour**, so it FAILS while the defect exists. Its name starts with the finding id in brackets, e.g. `[F-21] a preview link does not add the project to the library`.
- Every proof also asserts its precondition or a positive control. Then a red test cannot be mistaken for a broken one.
- Tests without an id check correct behaviour and should pass.
- Import and call the product code. Never copy product code into the test.
- Only claim what your test ran. Hallucination is the default failure here. A finding without a failing test is not a finding, so prefer reporting an area as clean.
- When the code does not define the correct result, choose the behaviour a user would reasonably expect and say why in a comment.

## Severity scale

These are the only allowed values:
- **KRYTYCZNE**: a wrong material calculation, an XSS hole or a hole in the JSON import, or loss of user data.
- **WYSOKIE**: a broken PDF/CSV/SVG export, a geometry edge case that does not work, an Undo/Redo problem, or saving without consent.
- **ŚREDNIE**: slow work on large plans, layout problems on smaller screens, or a misleading message.
- **SUGESTIE**: readability, Biome, splitting large functions, or a missing defence layer with no demonstrated attack.

Grade only what the defect adds beyond what the user can already do through the documented path.

## What to deliver

1. Your test file(s), run until stable. A failing proof must fail on the defect's assertion, not on a timeout or a selector error.
2. `floorplanner-audit/findings/<tag>.json`: a JSON array with one record per finding:
   `{ "id", "surface", "severity", "title", "paths": ["src/file.js:LINE"], "poc": "vitest::<file> > <full test name>" or "playwright::<file> > <full test name>", "claim", "evidence": "actual vs expected from your run", "fix": "concrete code change" }`
3. Your final reply:
   - the exact command(s) to run your tests;
   - a table of EVERY test with PASS or FAIL;
   - the finding ids with a one-line title each;
   - anything you could not settle, marked `needs-human`.
