# Audyt Floor Plannera: stan pracy

Audyt jest zakończony (22.12.2026). Poprawek jeszcze nie wdrożono: czekają na wybór użytkownika.

- **Raport:** `audit-report.html` (źródło: `audit-report.src.html`, budowane przez `build-report.mjs`).
- **Lista błędów z werdyktami:** `ledger.json`, budowana przez `merge.mjs` z `findings/*.json` i `verdicts/*.json`.
- **Zasady testowania:** `rules-of-engagement.json`. Instrukcje dla audytorów i weryfikatorów: `agent-brief.md` i `verifier-brief.md`.
- **Pełny przebieg testów:** `run-all.ps1` na czystej kopii `60d7e63` (worktree `d:\work\web-Panele-audit`). Wyniki są w `artifacts/final/` tej kopii.

## Wynik

| | |
|---|---|
| Błędy | 43 zgłoszone, 38 po scaleniu duplikatów |
| Weryfikacja | 42 potwierdzone, 0 odrzuconych; F-41 to duplikat F-75 |
| KRYTYCZNE | F-52 (listwy), F-53 (panel przecięty przeszkodą liczony 2×), F-75 (dwie karty nadpisują zapis) |
| WYSOKIE | F-21, F-31, F-44, F-45, F-71, F-72 |
| ŚREDNIE | 18 |
| SUGESTIE | 11 |

Testy: 423 razem, 340 PASS, 81 FAIL, 2 pominięte. Każdy FAIL ma w nazwie numer błędu `[F-xx]`.

| Zestaw | Testy | PASS | FAIL |
|---|---|---|---|
| node:test (istniejące) | 80 | 80 | 0 |
| Vitest | 131 | 114 | 17 |
| Playwright 1440×900 | 124 | 82 | 41 |
| Playwright 1366×768 i 768×1024 | 88 | 64 | 23 |

## Sprzątanie

Worktree `d:\work\web-Panele-audit` ma `node_modules` jako połączenie (junction) do głównego repozytorium. Przed `git worktree remove` usuń najpierw samo połączenie: `cmd /c rmdir d:\work\web-Panele-audit\node_modules`. Inaczej usuwanie może wejść w `node_modules` głównego repozytorium.
