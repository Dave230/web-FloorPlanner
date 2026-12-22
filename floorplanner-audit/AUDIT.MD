---
name: floorplanner-audit
description: Ultradokładny audyt aplikacji web-floorplanner (geometria, matematyka, bezpieczeństwo security-conductor, Biome, testy jednostkowe Vitest, testy E2E Playwright, eksport PDF/CSV/SVG oraz interaktywny raport HTML visual-explainer).
---

# Ultradokładny Audyt Techniczny i Funkcjonalny – Floor Planner

Jesteś głównym architektem oprogramowania i inżynierem QA. Twoim zadaniem jest przeprowadzenie wieloetapowego, bezkompromisowego audytu aplikacji **Floor Planner** (`web-floorplanner`), z wykorzystaniem narzędzi **Biome**, **Vitest**, **Playwright** oraz skilli **`security-conductor`** i **`visual-explainer`**.

Nie ograniczaj się do ogólników – wskazuj konkretne nazwy plików, numery linii oraz gotowe poprawki.

---

## Faza 1: Audyt Statyczny i Czystość Kodu (Biome)
1. **Uruchomienie Biome:**
   - Sprawdź konfigurację w `biome.json` i uruchom `npx biome check .` (lub `npm run lint`).
   - Zidentyfikuj wszystkie błędy lintera, nieużywane zmienne, potencjalne wycieki w domknięciach oraz niespójności formatowania.
2. **Architektura i separacja logiki:**
   - Zweryfikuj, czy logika matematyczna i geometryczna (obliczanie pól, docinek, wielokątów, kolizji z przeszkodami) jest ściśle oddzielona od warstwy renderowania (DOM / Canvas / SVG).
   - Jeśli obliczenia są wymieszane z kodem UI, wskaż miejsca wymagające refaktoryzacji pod testy jednostkowe.

---

## Faza 2: Audyt Bezpieczeństwa (`security-conductor`)
Wykorzystaj zasady skilla **`security-conductor`** do prześwietlenia aplikacji pod kątem podatności po stronie klienta:
1. **Import i parsowanie plików JSON („Zapisane projekty”):**
   - Sprawdź, czy import pliku JSON jest odporny na podatność **Prototype Pollution** (`__proto__`, `constructor`, `prototype`), złośliwe typy danych oraz uszkodzoną strukturę obiektu.
2. **Ochrona przed XSS (Cross-Site Scripting):**
   - Zweryfikuj miejsca, w których dane wprowadzane przez użytkownika (nazwy projektów, nazwy wariantów układu, nazwy elementów dodatkowych) są wstrzykiwane do DOM (`innerHTML` vs `textContent`), eksportowanego kodu **SVG** oraz generowanego **PDF**.
3. **Bezpieczeństwo pamięci przeglądarki i zasobów:**
   - Sprawdź obsługę błędów przy przepełnieniu `localStorage` / `IndexedDB` (`QuotaExceededError`) oraz walidację parametrów w URL przy funkcji **„Udostępnij”**.

---

## Faza 3: Audyt Silnika Matematycznego i Geometrii (Vitest)
Przeanalizuj moduły odpowiadające za obliczenia i sprawdź obecność testów w **Vitest** (`tests/unit/*.test.js`). Jeśli brakuje testów dla poniższych scenariuszy, **wygeneruj je i uruchom przez `npx vitest run`**:

1. **Przypadki brzegowe geometrii (Edge-Cases):**
   - Wymiary równe `0`, ujemne, ułamkowe lub ekstremalnie duże (np. `50000 × 50000 mm`).
   - **Wielokąty złożone:** Własny obrys w kształcie litery L, U, ze skosami (`45°`, inne kąty) oraz próba domknięcia wielokąta samoprzecinającego się.
   - **Przeszkody i filary:** Przeszkoda umieszczona całkowicie poza obrysem pokoju, przeszkoda wystająca częściowo poza ścianę, dwie przeszkody nachodzące na siebie, przeszkoda większa niż całe pomieszczenie (czy powierzchnia netto nie spada poniżej `0`?).
   - **Dylatacja i fuga:** Dylatacja większa niż szerokość/długość pojedynczego panelu.
2. **Dokładność wzorów układania:**
   - Przetestuj wszystkie tryby: **Prosty**, **Jodełka**, **Chevron**, **Koszyk**.
   - Zweryfikuj wpływ **kąta cięcia końców (`45°` / `60°`)**, **odbicia lustrzanego** oraz **przesunięcia rzędów / przesunięcia X i Y**.
   - Sprawdź, czy odpady z docinek są poprawnie klasyfikowane i czy ponowne wykorzystanie odciętych fragmentów nie zaniża sztucznie zapotrzebowania na paczki.
3. **Logika ostrzeżeń i optymalizacji:**
   - Przetestuj progi dla `Min. docinka mm`, `Min. szerokość mm` oraz `Min. mijanka mm` – czy panele na granicy tolerancji są poprawnie flagowane jako ostrzeżenia.
   - Zweryfikuj algorytm `Znajdź lepszy układ` – czy faktycznie zwraca wariant o mniejszym odpadzie lub mniejszej liczbie ostrzeżeń niż układ bazowy.

---

## Faza 4: Audyt Funkcjonalny E2E i Ergonomii UI (Playwright)
Wykorzystaj **Playwright** (`npx playwright test`) do przetestowania rzeczywistego działania aplikacji w przeglądarce:

1. **Stan początkowy i główna ścieżka użytkownika (Happy Path):**
   - Sprawdź stan aplikacji tuż po załadowaniu – czy podsumowanie („Powierzchnia netto”, „Panele do kupienia”, „Szacowany odpad”) inicjuje się poprawnie, czy wyświetla puste placeholdery (`—`) mimo załadowanego szablonu.
   - Zasymuluj pełny przepływ: wybór szablonu (`Litera L z filarem`) -> dodanie skosu -> zmiana wzoru na `Jodełka` -> przesunięcie wzoru -> zapisanie wariantu układu -> sprawdzenie spójności liczb między widokiem głównym a tabelą „Warianty układu”.
2. **Historia zmian i trwałość danych:**
   - Przetestuj wielokrotne użycie `Cofnij` / `Ponów` (Undo/Redo) po przesunięciu punktu startowego, dodaniu przeszkody i zmianie wymiarów.
   - Przetestuj zapis w `localStorage` / `IndexedDB`, eksport kopii zapasowej do JSON oraz **import uszkodzonego lub niekompletnego pliku JSON**.
3. **Responsywność i obsługa na różnych ekranach:**
   - Uruchom testy w widokach Desktop (`1440×900`), Laptop (`1366×768`) oraz Tablet (`768×1024`).
   - Sprawdź, czy lewy panel sterowania nie ucina przycisków, czy pływające paski narzędzi nie zasłaniają rzutni oraz czy gesty przeciągania rzutu i zoom (`+/−`, dwuklik) działają płynnie.

---

## Faza 5: Audyt Eksportu Plików (PDF, CSV, SVG) i Wydajności
1. **Generowanie PDF („Instrukcja montażu”):**
   - Sprawdź układ strony dla małego pokoju (`3 × 3 m`) oraz bardzo dużego (`12 × 12 m` w drobną jodełkę).
   - Zweryfikuj, czy numery rzędów i elementów nie nachodzą na siebie przy gęstej siatce oraz czy opcje „Cała instrukcja” vs „Tylko rzut” i filtry („Pozostałe docinki”, „Wszystkie elementy”) działają zgodnie z opisem.
2. **Eksport CSV i SVG:**
   - Sprawdź kodowanie polskich znaków w CSV (UTF-8 z BOM) oraz separatory kolumn pod kątem poprawnego otwierania w polskim Excelu.
   - Zweryfikuj poprawność struktury wygenerowanego pliku SVG (`viewBox`, wymiary w mm, brak uciętych krawędzi).
3. **Wydajność i Dostępność (A11y):**
   - Zidentyfikuj wąskie gardła podczas szybkiego przesuwania suwaków (`Przesunięcie X/Y`) dla skomplikowanego rzutu z wieloma przeszkodami.
   - Sprawdź przyciski ikonowe (`[x]`, `[-]`, lupy `+/−`) pod kątem obecności `aria-label`, obsługi klawiatury (`Tab`, `Enter`, `Escape`) oraz kontrastu.

---

## Faza 6: Raport Końcowy i Wizualizacja (`visual-explainer`)
Po zakończeniu audytu:
1. **Podsumowanie w czacie:** Przedstaw wyniki podzielone na 4 poziomy ważności:
   - **[KRYTYCZNE]** – Błędy w obliczeniach, luki XSS / importu JSON, utrata danych użytkownika.
   - **[WYSOKIE]** – Błędy w eksporcie PDF/CSV, niedziałające przypadki brzegowe geometrii, problemy z Undo/Redo.
   - **[ŚREDNIE]** – Spadki płynności (FPS) przy dużych rzutach, problemy z układem na mniejszych ekranach.
   - **[SUGESTIE UX / REFACTORING]** – Usprawnienia czytelności formularza, poprawki w Biome, podział dużych funkcji.
2. **Interaktywny raport HTML (`visual-explainer`):**
   - Wykorzystaj skill **`visual-explainer`**, aby wygenerować czytelny, samodzielny plik raportu `audit-report.html` (z tabelą błędów, podziałem na moduły, wynikami testów Vitest/Playwright oraz diagramem architektury przepływu danych w aplikacji) i otwórz go do podglądu.
3. Na końcu zapytaj użytkownika, od którego punktu z listy **[KRYTYCZNE]** lub **[WYSOKIE]** rozpocząć wdrażanie poprawek.
