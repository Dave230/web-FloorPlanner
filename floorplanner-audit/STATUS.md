# Audyt Floor Plannera: stan pracy

Procedura: `AUDIT.MD`. Plan zaakceptowany 22.12.2026, z ustaleniami:
- istniejące testy zostają obok nowych;
- testy wykazujące błąd zostają czerwone i mają w nazwie numer, np. `[F-03] …`;
- `security-conductor` stosowany ręcznie.

## Gdzie skończyliśmy

Krok 0 (przygotowanie) jest prawie gotowy. Fazy 1–6 jeszcze się nie zaczęły.

| Element | Wynik |
|---|---|
| Commit i push przed audytem | `88d6768` na `origin/main` |
| Instalacja | vitest 5.1.2, @playwright/test 1.66.1, @axe-core/playwright 4.14.1, pdfjs-dist 6.5.438, `npm audit`: 0 podatności |
| Skille | `.kiro/skills/visual-explainer`, `.kiro/skills/security-conductor` |
| Skrypty `security-conductor` | nie działają: brak Pythona (jest tylko skrót do Microsoft Store), procedura ręcznie |
| Biome lint | PASS: 0 błędów, 0 ostrzeżeń, 1 informacja (pole `recommended` w `biome.json` jest przestarzałe) |
| Biome formatowanie | nie sprawdzone (formatter jest wyłączony w `biome.json`) |
| `npm test` (istniejące testy, node:test i Puppeteer) | PASS 80/80 w 133 s, proces kończy się sam |
| `npm run test:vitest` | PASS 9/9 (`tests/unit/modules.test.js`) |
| `npm run test:e2e` (Playwright) | PASS desktop-1440x900 i laptop-1366x768, brak wyniku dla tablet-768x1024, bo przebieg przerwano. Przy wznowieniu uruchomić ponownie. |

## Co poprawiono w istniejących testach

1. **Zawieszanie się E2E.**
   - Objaw: każdy plik `tests/e2e/*.test.mjs` przechodzi, ale proces nigdy się nie kończy, więc `npm test` stoi.
   - Przyczyna (sprawdzona): Edge 159 na Windows nadaje folderom `Default\Cache` i `Default\Network` w profilu uprawnienia tylko dla konta piaskownicy (SID `S-1-15-3-1024-…`). Użytkownik nie może ich odczytać ani usunąć. Puppeteer kasuje tymczasowy profil przez `fs.rm` z ponawianiem, które nigdy się nie kończy. Dlatego `browser.close()` nie wraca, a timery co 100 ms trzymają proces.
   - Podejrzenie o połączenia keep-alive serwera okazało się błędne.
   - Flagi Edge (`NetworkServiceSandbox`, `NetworkServiceInProcess`) nic nie zmieniają.
   - Poprawka: `tests/helpers/profile.mjs`. Testy same tworzą profil, a na koniec nadają sobie dostęp (`icacls`, właściciel może zmienić uprawnienia) i go usuwają.
   - Użycie: `tests/helpers/app.mjs` (Puppeteer) i `tests/e2e-pw/fixtures.js` (Playwright, który ma ten sam problem).
2. **`typeInto` dopisywał tekst zamiast go zastępować.** Puppeteer 22+ traktuje `clickCount: 3` jako jedno kliknięcie, więc z „630” i „1800” robiło się „6301800”. Teraz jest `focus()` + `select()`. Naprawia to `presets.test.mjs: typing the values of a size selects it`.
3. **Miarka i separator tysięcy.** Polski format liczb (CLDR) grupuje cyfry dopiero od pięciu, więc „6795,8” jest poprawne. Wyrażenie w `modes.test.mjs` przyjmuje teraz zapis z separatorem i bez.

## Znalezione po drodze (do raportu)

- `scripts/make-icons.mjs` i `scripts/make-guide-videos.mjs` uruchamiają Edge z tymczasowym profilem Puppeteer. Mogą się więc zawieszać przy zamykaniu tak samo jak testy. Nie sprawdzone, nie poprawione.
- W `%TEMP%` leży około 160 profili `puppeteer_dev_chrome_profile-*` z wcześniejszych przebiegów, których nie da się usunąć zwykłym `Remove-Item`. Nie usunąłem ich, decyzja należy do Ciebie. Odblokowanie: `icacls <folder> /grant "%USERDOMAIN%\%USERNAME%:(OI)(CI)F" /T /C /Q`, potem usunięcie.
- Ustalenia z przeglądu kodu, do potwierdzenia testami w fazach 2–4:
  - link do podglądu zapisuje projekt w bibliotece odbiorcy (`src/app.js` `openSharedLink`/`loadProject`);
  - przeszkoda narysowana myszą nie jest sprawdzana przez `containsObstacle`;
  - Ctrl+Z w polu liczbowym cofa cały projekt;
  - przepełniona pamięć przy imporcie kopii daje komunikat „nieprawidłowy plik”;
  - `settings` przepuszcza nieznane klucze;
  - panel przecięty przeszkodą liczy się jako 2 sztuki.

## Jak wznowić

1. `npm run test:e2e`: potwierdzić projekt tablet-768x1024 i to, że proces kończy się sam.
2. Faza 1: formatowanie Biome (tylko do odczytu) i mapa logiki w warstwie UI.
3. Faza 2: `rules-of-engagement.json`, obszary S1–S5, testy-dowody, weryfikatorzy.
4. Fazy 3–6 według planu.

Pomocnicze skrypty diagnostyczne są w `artifacts/` (poza gitem): `diag-handles.mjs`, `diag-close.mjs`, `diag-timers.mjs`, `diag-profile.mjs`, `diag-flag.mjs`, `diag-presets.mjs`.
