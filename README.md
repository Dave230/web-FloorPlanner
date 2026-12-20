# web-FloorPlanner — Planer podłogi

Przeglądarkowy edytor podłogi: plan pomieszczenia, układ prosty lub jodełka, podgląd docinek i szacunek materiału. Obliczenia odbywają się w przeglądarce w milimetrach.

## Uruchomienie lokalne

Wymagany Node.js 22.12+ albo 24.

```sh
npm ci
npm run dev
```

W terminalu pojawi się adres podglądu. Gotową wersję do wdrożenia tworzy `npm run build` w katalogu [dist](./dist/); lokalnie można ją sprawdzić przez `npm run preview`.

## Praca z projektem

- **Pomieszczenie:** wybierz szablon albo klikaj narożniki po obwodzie w trybie „Rysuj obrys”. „Przeszkoda” działa tak samo. We „Współrzędnych” można wpisać dokładne punkty lub dodać prostokąt z wymiarów i położenia. Przy rysowaniu i przeciąganiu narożnika długości zmienianych odcinków są widoczne na żywo.
- **Edycja rzutu:** w trybie z ikoną wierzchołków przeciągnij ścianę prostopadle do jej kierunku lub przeciągnij całe wnętrze przeszkody. Kliknij ścianę w tym trybie albo kliknij ją prawym przyciskiem, aby dodać narożnik. Dla zaznaczonej przeszkody odległości są mierzone od jej krawędzi do odcinków ścian. Kliknięcie odległości na liście pokazuje linię do wybranej ściany.
- **Skosy:** kliknij „Dodaj skos” i wyznacz obszar. W trybie edycji kliknij skos, aby zaznaczyć go i przeciągnąć narożniki, wpisać szerokość i głębokość w mm lub go usunąć. Wymiary liczone są równolegle do osi X i Y. Wyszarzenie nie zmienia powierzchni ani docinek.
- **Szablon Poddasze:** zewnętrzne wymiary 905 × 610 cm, podest 102 cm i ścianka gruba na 9 cm, wysunięta o 100 cm do poziomu ściany łazienki. Pozostawiono 270 cm od drugiej strony ścianki do zewnętrznej krawędzi. Uskoki bez pełnej wymiarówki są orientacyjne. Szablon ustawia jodełkę 90° z odbiciem, panele 630 × 126 mm, dylatację obwodową 12 mm i dwa pasy pod skosami po 200 cm. Nie odwzorowuje wyposażenia, otworów drzwiowych ani dodatkowej dylatacji wewnętrznej.
- **Układ i widok:** ustaw rozmiar, wzór i dylatację. Ikona czterech kierunków włącza przeciąganie całego układu paneli, a ustawienia rozwijane pozwalają wpisać przesunięcie w mm. Ikona dłoni przesuwa sam widok: po jej wybraniu przeciągnij rzut myszą lub palcem. Możesz też przeciągać z wciśniętym Shift lub środkowym przyciskiem myszy.
- **Duży obszar roboczy:** ostatni przycisk obok zoomu rozciąga rzut na całe okno przeglądarki. Ustawienia i podsumowanie są w bocznym panelu, który możesz schować lub wysunąć ikoną w pasku rzutu. Aby wrócić, kliknij przycisk ponownie albo naciśnij Escape.
- **Docinki:** w trybie kursora wskaż lub kliknij panel. Wymiary nieregularnej docinki oznaczają jej maksymalny rozmiar wzdłuż i w poprzek deski; zarys na rzucie pokazuje kształt. Mijanka jest sprawdzana między sąsiednimi rzędami układu prostego. W jodełce 90° osie desek biegną równolegle i prostopadle do osi X, a wariant 45° obraca ten układ o 45°.
- **Płytki:** przełącz materiał na „Płytki”. Ustaw długość i szerokość, wzór, kierunek oraz fugę od 1 do 4 mm co 0,5 mm. Szerokość fugi wpływa na rzeczywisty rozstaw i docinki; dylatację przy ścianach ustawisz osobno w opcjach docinek. Płytki i panele zachowują własne ustawienia w projekcie. Szacunek odpadu ceramicznego nie traktuje fugi jako zużytej płytki.
- **Optymalizacja:** kliknij „Wybierz ważne ściany”, a następnie wskaż odcinki na rzucie. „Znajdź lepszy układ” porównuje przesunięcia bez zmiany wzoru, kąta, fugi ani dylatacji. Wyniki pokazują liczbę elementów, szacowany odpad i liczbę ostrzeżeń (także o małych ukośnych docinkach). Kliknij wynik, żeby go podejrzeć, i „Zastosuj”, żeby zmienić projekt. To porównanie próbek, nie gwarancja globalnego minimum ani pełna optymalizacja wykorzystania odpadów.
- **Zakupy:** liczba paneli nie uwzględnia zapasu montażowego ani pakietów. Tryb ekonomiczny próbuje użyć prostokątnej resztki z końca poprzedniego rzędu na początku następnego; nie optymalizuje wszystkich docinek ani paneli lewych i prawych w jodełce.
- **Narzędzia rzutu:** zaznacz linijkę, linię montażową, strefę, otwory, meble lub profile dylatacyjne. Otwory i meble są opisem rzutu; profile odejmują pas od powierzchni układania i wpływają na docinki. Punkt startowy ustaw na rzucie lub ze współrzędnych. Do optymalizacji symetrii wskaż dwie przeciwległe, równoległe ściany. Cofanie i ponawianie: Ctrl+Z, Ctrl+Y lub Ctrl+Shift+Z.
- **Instrukcja montażu:** użyj ponumerowanego rzutu, listy pozostałych docinek i oznaczeń postępu. Kąty na kartach opisują krawędzie względem osi elementu; nie są bezpośrednio ustawieniami piły. Zmiana geometrii montażu tworzy inną listę i nie przenosi zaznaczeń na inne elementy. W oknie drukowania wybierz zapis do PDF.
- **Warianty układu:** zapisz i porównaj kilka wzorów dla jednego rzutu, a następnie wczytaj wybrany wariant. Powierzchnia wyrażona w m² w tabeli oznacza szacowaną ilość materiału do zakupu.
- **Biblioteka:** zmiany zapisują się automatycznie w IndexedDB na bieżącym adresie i w danej przeglądarce. Ostatni projekt wraca przy następnym otwarciu, a dotychczasowe zapisy są migrowane z poprzedniego magazynu. Nie ma kont ani synchronizacji. „Projekty” pozwalają duplikować, zapisać pod nową nazwą, importować pojedynczy JSON lub kopię całej biblioteki i poprosić przeglądarkę o trwałe przechowywanie. Przyznanie trwałego zapisu zależy od przeglądarki; nie chroni przed ręcznym usunięciem danych. Kopię biblioteki można importować bez nadpisywania bieżących projektów.

## Wdrożenie na Cloudflare

**Cloudflare Pages** jest najprostsze w tym przypadku: aplikacja nie potrzebuje bazy, API ani funkcji serwerowych.

- **Direct Upload:** uruchom `npm ci` i `npm run build`, a potem prześlij katalog `dist` w [Cloudflare Pages – Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/).
- **Z repozytorium:** w Cloudflare otwórz **Workers & Pages → Create application → Continue to Pages → Import an existing Git repository**. Wybierz `web-FloorPlanner` i gałąź `main`, zostaw katalog główny pusty, ustaw komendę budowania `npm run build` i katalog wynikowy `dist`. Wybierz Node.js 24 (np. przez zmienną budowania `NODE_VERSION=24`). [Instrukcja integracji GitHub z Pages](https://developers.cloudflare.com/pages/get-started/git-integration/).

Jeśli wolisz **Cloudflare Workers Static Assets**, w [wrangler.jsonc](./wrangler.jsonc) katalog zasobów wskazuje ten sam build:

```sh
npm ci
npm run build
npx wrangler@4 deploy
```

Wrangler może poprosić o zalogowanie do konta Cloudflare. Jeśli podłączasz repozytorium przez Workers Builds, ustaw `npm run build` jako komendę budowania i `npx wrangler@4 deploy` jako komendę wdrożenia. Nazwa Workera w panelu musi być taka sama jak w konfiguracji: `web-floorplanner`. [Dokumentacja Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).
