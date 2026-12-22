# Brief for a verifier

You verify the findings named in your task. You did not file them, and you are not here to defend them. Your job is to REJECT a finding that does not hold. This follows the security-conductor verifier procedure.

The shared rules in `floorplanner-audit/agent-brief.md` apply to you too: what you may and may not change, how to run Vitest and Playwright, and the severity scale. Read it first.

## Rules

- For each finding, read ONLY its record in `floorplanner-audit/findings/*.json` and the proof test the `poc` field names. Do not read any other report.
- Do not edit the proof test or any file in `src/`. If you need your own check, write it in `floorplanner-audit/artifacts/verify-<tag>/`. For example, a small Node script that imports from `src/`, or an extra spec you run with `npx playwright test <path> --config=playwright.config.js`. Playwright only finds specs under `tests/e2e-pw`, so a scratch spec goes in `tests/e2e-pw/verify-<tag>.spec.js`. Delete it when you are done.
- Re-run every proof yourself, at least twice. For Playwright use your own `PW_PORT` and `PW_TAG`, and `PW_SKIP_BUILD=1`. To run one test use `-g "<id>"`.
- Check four things for each finding:
  1. The failing assertion is the one that names the defect. A setup error, a timeout or a selector failure means the proof is stale.
  2. The inputs come from product code, not from a copy inside the test.
  3. The claimed lines in `src/` really cause it. Read them. Line numbers refer to `git show HEAD:<path>`.
  4. The expected value the test asserts is right. Recompute it by hand or with an independent calculation where possible.
- Then give exactly ONE verdict:
  - `confirmed`: the proof reproduces and shows what the record claims;
  - `rejected`: it does not reproduce, or it shows something else, or the expected value is wrong;
  - `needs-human`: it cannot be settled within the rules.
- Also give your own severity from the scale, with the reason. Grade only what the defect adds beyond the documented behaviour. For example, README.md "Ograniczenia" documents some limits.
- Say whether findings in your group share one root cause, so that one fix removes all of them.

## Output

Write `floorplanner-audit/verdicts/<tag>.json`. It is an array with one entry per finding:

`{ "id", "verdict", "reason": "1-3 sentences", "reproduced": "the failing assertion and actual vs expected from your run", "severity", "severity_reason", "root_cause_group": "short label" }`

Your final reply is one line per finding, in the form `VERDICT: <id> <verdict> <severity>`, followed by any notes.
