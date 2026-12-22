# Planer podłogi

Przeglądarkowy planer układania paneli i płytek. Rysujesz pomieszczenie, wybierasz wzór, a aplikacja układa element po elemencie, pokazuje docinki, szacuje odpad i przygotowuje instrukcję montażu do pobrania. Wszystko liczy się w przeglądarce, w milimetrach, bez konta i bez serwera.

Repozytorium: [github.com/Dave230/web-FloorPlanner](https://github.com/Dave230/web-FloorPlanner)

## Co potrafi

- **Dowolny rzut:** szablony (prostokąt, litera L, L z filarem, poddasze) albo własny obrys rysowany po narożnikach. Przeszkody, skosy dachowe, dokładne współrzędne i wymiary na żywo.
- **Cztery wzory:** prosty, jodełka, chevron i koszyk, dla paneli i płytek (z fugą).
- **Wynik od razu:** powierzchnia, liczba elementów, odpad i liczba docinków widać nad rzutem, a ostrzeżenia o zbyt krótkich lub wąskich docinkach przy każdym elemencie.
- **Optymalizacja:** wskazujesz ważne ściany lub strefy i symetrię, a aplikacja szuka przesunięcia układu z mniejszą liczbą problematycznych docinków.
- **Instrukcja montażu:** numerowany rzut z lupą, karty docinków z wymiarami i mapką miejsca, odhaczanie postępu oraz eksport do PDF, CSV i SVG.
- **Udostępnianie:** przycisk „Udostępnij” daje dwa linki z całym projektem w adresie: do podglądu (pełny ekran, bez panelu bocznego, tryb „Przesuń widok”, przycisk do instrukcji montażu) i do edycji (odbiorca dostaje kopię). Dane nie trafiają na żaden serwer.
- **Biblioteka projektów:** automatyczny zapis w przeglądarce (IndexedDB), warianty układu do porównania, import i eksport do JSON. Plik JSON służy tylko do importu: nie edytuj go ręcznie, bo zmiany mogą uszkodzić projekt albo dać złe wyliczenia.

## Jak używać

Przy pierwszej wizycie otwiera się okno „Jak używać” z pięcioma krokami: pomieszczenie, panele i układ, optymalizacja, elementy i montaż oraz instrukcja montażu. Każdy krok ma krótką animację (WebM) pokazującą, co kliknąć. Okno otworzysz ponownie ikoną „i” w górnym menu. Strzałki na klawiaturze zmieniają krok, a Esc zamyka okno.

## Szybki start

1. Wybierz szablon rzutu albo kliknij „Rysuj obrys” i wskaż narożniki.
2. W sekcji „Panele i układ” ustaw wymiary elementu, wzór, kierunek i dylatację.
3. Odczytaj wynik nad rzutem. Kliknij element, żeby zobaczyć jego wymiary i ostrzeżenia.
4. Opcjonalnie wskaż ważne ściany i kliknij „Znajdź lepszy układ”.
5. Kliknij „Instrukcja montażu” i pobierz PDF.

## Wzory układania

| Wzór | Uwagi |
|---|---|
| Prosty | Przesunięcie rzędów: ekonomiczne („z odpadu”), cegiełka 1/2 lub schodkowe 1/3. Kierunek 0°, 90° lub 45°. |
| Jodełka | Długość musi być większa od szerokości. Kierunek 90°, 45° lub 135° (deski pod kątem, zygzak w drugą stronę niż przy 45°), opcjonalne odbicie lustrzane. |
| Chevron | Końce elementów są cięte pod kątem 45° lub 60°. Kierunek 0° lub 90°. Długość musi być większa od szerokości. |
| Koszyk | Kwadratowe bloki po 2–6 elementów, na przemian poziomo i pionowo. Długość musi być równa liczbie elementów razy szerokość (przy płytkach plus fugi między nimi). Przy złej długości aplikacja podpowiada właściwą. |

## Instrukcja montażu i eksport

- **PDF:** strona 1 to cały rzut na A4 w poziomie. Gdy numery byłyby za małe, kolejne strony pokazują powiększone fragmenty rzutu. Dalej są karty docinków z wymiarami na rysunku, zaznaczoną odciętą częścią i mapką położenia, a każda strona ma stopkę z numerem. Generator ładuje się dopiero po kliknięciu.
- **CSV:** lista elementów (numer, rząd, wymiary, docinek, środek, stan). Separator średnik, przecinek dziesiętny i BOM, więc polski Excel otwiera plik poprawnie.
- **SVG:** rzut z numerami w rzeczywistych milimetrach, z wbudowanymi stylami.
- **Lupa:** na ekranie przybliżasz rzut kółkiem myszy lub przyciskami, przeciągasz go myszą, a dwuklik pokazuje całość. Przycisk „Pokaż na rzucie” na karcie przybliża dany element.
- **Link:** projekt jest kompresowany i zapisany w części adresu po `#`. Po otwarciu linku do edycji aplikacja pyta, czy wczytać go jako nową kopię. Link do podglądu kończy się dopiskiem `&view=1` i otwiera projekt bez pytań, w pełnym ekranie. Link to migawka, a postęp montażu się nie przenosi.

Numeracja idzie rzędami od punktu startowego. Żeby zacząć montaż od konkretnego panela (nie musi być cały), kliknij go na rzucie i wybierz „Zacznij stąd”. Numeracja i kolejność kart zaczną się od niego, a układ się nie zmieni. Znacznik „Start montażu” da się ukryć albo usunąć w „Pomiary i oznaczenia”. Kąty na kartach opisują krawędzie względem osi elementu i nie są ustawieniem piły. Kolejność zatrzaskiwania sprawdź w instrukcji producenta.

## Pozostałe funkcje

- **Koszty i zapas:** cena za m², suwak zapasu (domyślnie 7% dla prostego układu i 12% dla pozostałych) oraz koszt netto i z zapasem. Do tego listwy przypodłogowe (obwód podłogi, czyli ściany i odsłonięte boki przeszkód, minus drzwi, zapas na cięcia 45°, narożniki i zaślepki), podkład (z powierzchni netto lub brutto, cena za m² albo za rolkę) i przycisk „Kopiuj listę zakupów”. Ceny są puste, dopóki ich nie wpiszesz. Dane zapisują się w projekcie.
- **Gotowe rozmiary:** lista popularnych wymiarów nad polami Długość i Szerokość (panel 1380 × 193, jodełka 630 × 126, płytki 600 × 600 i 600 × 1200). Każdy można zmienić, usunąć albo dodać własny. Lista jest w przeglądarce, nie w projekcie.
- **Miarka:** dwa kliknięcia pokazują odległość oraz jej część poziomą i pionową. Przyciąga do narożników i niczego nie zapisuje w projekcie.
- **Pasek nad rzutem:** narzędzia (Wybierz, Przesuń widok, Przesuń układ, Edytuj obrys), Cofnij i Ponów oraz legenda kolorów. Podczas rysowania i edycji pasek pokazuje podpowiedź, „Anuluj (Esc)”, „Zakończ” i przełącznik przyciągania do siatki 50 mm (po wyłączeniu punkty ustawiasz co 1 mm).
- **Motyw:** jasny i ciemny, przełącznik w górnym menu. Bez wyboru działa ustawienie systemu.
- **Zapis:** projekt zapisuje się sam w przeglądarce, a przy nazwie widać „zapisano” (zielona kropka) albo „niezapisano” (pomarańczowa).
- **Ostrzeżenia:** kliknięcie karty z ostrzeżeniami podświetla takie elementy na rzucie. Pod szacowanym odpadem jest zalecany zapas: 5–10% dla prostego układu, 10–15% dla skosów, układu pod 45°, jodełki, chevronu i koszyka.
- **Edycja rzutu:** przeciąganie narożników i ścian, dodawanie narożnika kliknięciem w ścianę, odległości przeszkody od ścian, przeciąganie całego układu i przesunięcie w mm. Cofanie i ponawianie: Ctrl+Z, Ctrl+Y.
- **Ściany:** mają 10 cm grubości i są rysowane na zewnątrz obrysu, więc nie zmieniają powierzchni podłogi. Ważne ściany są podświetlone na niebiesko na całej grubości.
- **Pomiary i oznaczenia** oraz **Wyposażenie** (dwa przyciski w sekcji „Elementy i montaż”): pomiar, linia montażowa, strefa priorytetowa, drzwi, okna i profile dylatacyjne w pierwszym oknie, a sofa, szafa, łóżko i szafka RTV w drugim. Otwory i meble to opis rzutu. Profile odejmują pas od powierzchni układania i wpływają na docinki. Punkt startowy ustawiasz na rzucie lub ze współrzędnych.
- **Duży obszar roboczy:** rzut można rozciągnąć na całe okno (Escape wraca do widoku normalnego).
- **Warianty:** zapisz kilka układów jednego rzutu, porównaj liczbę elementów, odpad i ostrzeżenia, a potem wczytaj wybrany.
- **Szablon Poddasze:** rzut dopasowany metodą najmniejszych kwadratów do pomiarów z miejsca: długości ścian (góra 903,4 cm, lewa 397,5 cm, dolna lewa 211 cm, przejście na strych 116 cm, ściana łazienki 308 cm, uskok 100 cm, podest 102 cm, przegroda 10 cm) i 12 przekątnych. Ściany wewnętrzne są pionowe i poziome, a prawa ściana odchyla się o ok. 10 cm (u góry 903,4 cm, na dole 893 cm). Przegroda przy schodach kończy się równo z rogiem łazienki, a podłoga po jej prawej stronie sięga o 17 cm niżej niż pod podestem. Filar ma 99 × 28 cm. Pomiary są na rzucie jako „Pomiar” (zmierzona wartość i długość z rzutu obok siebie), a drzwi na strych i do łazienki są oznaczone jako elementy dodatkowe. Szablon ustawia jodełkę 90° z odbiciem, panele 630 × 126 mm i dwa pasy pod skosami po 200 cm. Nie odwzorowuje wyposażenia ani otworów.

## Ograniczenia

- Aplikacja liczy elementy w sztukach. Nie przelicza ich na paczki i nie liczy kosztu, a szacunek nie zawiera zapasu montażowego.
- Optymalizacja porównuje próbki przesunięć układu. To nie jest gwarancja globalnego minimum ani pełna optymalizacja odpadu. Tryb ekonomiczny prostego układu używa prostokątnej resztki z końca poprzedniego rzędu.
- Mijanka styków jest sprawdzana tylko w układzie prostym. Chevron i koszyk nie mają takiej kontroli.
- Pomieszczenie może mieć najwyżej 20 × 20 m i 15 przeszkód. Emoji i znaki spoza alfabetu łacińskiego i cyrylicy nie drukują się w PDF (czcionka Roboto ich nie ma).
- Projekt to jedno pomieszczenie. Dane są tylko w przeglądarce, na bieżącym adresie. Nie ma kont ani synchronizacji, więc do przeniesienia na inne urządzenie służy eksport JSON albo link.

## Uruchomienie lokalne

Wymagany Node.js 22.12+ albo 24.

```sh
npm ci
npm run dev
```

Adres podglądu pojawi się w terminalu. `npm run build` tworzy gotową wersję w katalogu `dist`, a `npm run preview` pozwala ją sprawdzić lokalnie.

## Animacje w oknie „Jak używać”

Filmy `public/guide/step-N.webm` (z plakatami `step-N.jpg`) są nagrywane skryptem z prawdziwej aplikacji: headless Chrome lub Edge klika po zbudowanej stronie, a `MediaRecorder` składa klatki do WebM (bez ffmpeg). Po zmianie wyglądu aplikacji nagraj je ponownie:

```sh
npm run build
npm run guide:videos          # wszystkie kroki (około 2–3 minut na krok)
npm run guide:videos -- 3     # tylko krok 3
```

Logo i ikony w `public/` (logo, favicon, ikona dla iPhone'a) powstają z `assets/logo-source.jpg` poleceniem `npm run icons`. Oba skrypty szukają Edge lub Chrome w typowych miejscach. Własną ścieżkę podaj w zmiennej `CHROME_PATH`. Scenariusze są w `scripts/make-guide-videos.mjs`. Po nagraniu zbuduj aplikację jeszcze raz, żeby nowe pliki trafiły do `dist`.

## Struktura

| Plik | Zawartość |
|---|---|
| `src/app.js` | interfejs, stan projektu, historia, biblioteka, link do udostępnienia |
| `src/geometry.js` | obrys, dylatacje, układanie wzorów i docinki |
| `src/optimizer.js`, `src/optimizer-worker.js` | wyszukiwanie lepszego przesunięcia układu (w tle) |
| `src/project.js`, `src/planning.js`, `src/costs.js` | model i walidacja projektu, znaczniki rzutu, warianty, koszty i lista zakupów |
| `src/view.js`, `src/style.css`, `src/icons.js` | rysowanie rzutu i wygląd |
| `src/installation.js`, `src/mounting.js` | okno instrukcji montażu, numeracja, rysunki docinków |
| `src/pdf.js`, `src/exports.js`, `src/share.js` | PDF, CSV i SVG, link do udostępnienia |
| `src/library.js` | zapis projektów w IndexedDB |
| `src/guide.js`, `public/guide/`, `scripts/` | okno „Jak używać”, jego animacje i skrypt, który je nagrywa |
| `src/fonts/` | czcionka Roboto do PDF (licencja SIL OFL w `OFL.txt`) |

Zależności: `polygon-clipping` i `clipper-lib` (operacje na wielokątach), `pdf-lib` z `@pdf-lib/fontkit` (PDF), `vite` (build).

## Wdrożenie na Cloudflare

Aplikacja nie potrzebuje bazy, API ani funkcji serwerowych. Najprościej użyć **Cloudflare Pages**.

- **Direct Upload:** uruchom `npm ci` i `npm run build`, a potem prześlij katalog `dist` ([instrukcja](https://developers.cloudflare.com/pages/get-started/direct-upload/)).
- **Z repozytorium:** w Cloudflare wybierz **Workers & Pages → Create application → Pages → Import an existing Git repository**. Wskaż `web-FloorPlanner` i gałąź `main`, komendę budowania `npm run build` i katalog wynikowy `dist`. Ustaw Node.js 24, na przykład zmienną `NODE_VERSION=24` ([instrukcja](https://developers.cloudflare.com/pages/get-started/git-integration/)).

Możesz też użyć **Workers Static Assets**. Plik [wrangler.jsonc](./wrangler.jsonc) wskazuje ten sam katalog `dist`:

```sh
npm ci
npm run build
npx wrangler@4 deploy
```

Wrangler może poprosić o zalogowanie do konta Cloudflare. Przy Workers Builds ustaw `npm run build` jako komendę budowania i `npx wrangler@4 deploy` jako komendę wdrożenia. Nazwa Workera w panelu musi być taka sama jak w konfiguracji: `web-floorplanner` ([dokumentacja](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)).

## Licencja

Copyright © 2026 Dawid Pela. Wszelkie prawa zastrzeżone. Kod jest opublikowany do wglądu i oceny. Kopiowanie, modyfikowanie i używanie go w innych projektach wymaga zgody autora (zob. [LICENSE](./LICENSE)).

Czcionka Roboto w `src/fonts/` jest na licencji SIL Open Font License 1.1. Zależności npm mają własne licencje.

Autor: Dawid Pela.
