# Final audit run: every suite on the audited commit, results as JSON in floorplanner-audit/artifacts/final/.
# Run from the repository root (or a worktree of it) after `npx vite build`.
$ErrorActionPreference = 'Continue'
$out = Join-Path (Get-Location) 'floorplanner-audit\artifacts\final'
New-Item -ItemType Directory -Force $out | Out-Null
"start $(Get-Date -Format o)" | Set-Content "$out\progress.txt"

# 1. Existing node:test suite (unit + puppeteer E2E), without its pretest build.
node --test --test-concurrency=1 --test-timeout=90000 --test-reporter=tap --test-reporter-destination="$out\legacy.tap" "tests/**/*.test.mjs" *> "$out\legacy.log"
"legacy done $(Get-Date -Format o)" | Add-Content "$out\progress.txt"

# 2. Vitest.
npx vitest run --reporter=json --outputFile="$out\vitest.json" *> "$out\vitest.log"
"vitest done $(Get-Date -Format o)" | Add-Content "$out\progress.txt"

# 3. Playwright: every spec on desktop, responsive and a11y also on laptop and tablet.
$env:PW_SKIP_BUILD = '1'; $env:PW_PORT = '4300'
$env:PLAYWRIGHT_JSON_OUTPUT_NAME = "$out\pw-desktop.json"
npx playwright test --project=desktop-1440x900 --reporter=json *> "$out\pw-desktop.log"
"pw desktop done $(Get-Date -Format o)" | Add-Content "$out\progress.txt"
$env:PLAYWRIGHT_JSON_OUTPUT_NAME = "$out\pw-small.json"
npx playwright test tests/e2e-pw/responsive.spec.js tests/e2e-pw/a11y.spec.js tests/e2e-pw/smoke.spec.js --project=laptop-1366x768 --project=tablet-768x1024 --reporter=json *> "$out\pw-small.log"
"pw small done $(Get-Date -Format o)" | Add-Content "$out\progress.txt"
"finished $(Get-Date -Format o)" | Add-Content "$out\progress.txt"
