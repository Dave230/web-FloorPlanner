// "Jak używać": a five-step walkthrough with a short looping video per step.
// Videos are generated from the real app by scripts/make-guide-videos.mjs into public/guide/.

const steps = [
  {
    nav: 'Pomieszczenie',
    title: 'Ustaw kształt i wielkość pomieszczenia',
    lead: 'Floor Planner to planer podłogi działający w przeglądarce. Układa panele lub płytki w Twoim pomieszczeniu, pokazuje docinki i szacuje odpad, a wynik widzisz od razu nad rzutem.',
    items: [
      ['Szablon rzutu', 'wybierz prostokąt, literę L, L z filarem albo poddasze. Możesz też kliknąć „Rysuj obrys” i wskazać narożniki własnego pomieszczenia.'],
      ['Wymiary', 'włącz „Edytuj obrys” na pasku nad rzutem i przeciągnij ścianę lub narożnik. Dokładne liczby wpiszesz w „Współrzędne”.'],
      ['Miarka', 'narzędzie na pasku nad rzutem: kliknij dwa punkty, żeby zobaczyć odległość oraz jej część poziomą i pionową. Przyciąga do narożników i niczego nie zmienia w projekcie.'],
      ['Pasek nad rzutem', 'ma narzędzia, „Cofnij” i „Ponów” oraz legendę kolorów. Podczas rysowania i edycji pokazuje podpowiedź, „Anuluj (Esc)”, „Zakończ” i przełącznik „Przyciągaj do 50 mm”: po jego wyłączeniu punkty ustawiasz co 1 mm.'],
      ['Przeszkody', '„Przeszkoda” (filar, kominek, wyspa) jest omijana przez układ. Odległości od ścian widać na liście pod rzutem.'],
      ['Skosy', '„Dodaj skos” zaznacza strefę pod skosem dachu. To tylko oznaczenie, więc nie zmienia powierzchni ani docinków.'],
      ['Ściany', 'mają 10 cm i są rysowane na zewnątrz obrysu, więc nie zmniejszają podłogi.']
    ]
  },
  {
    nav: 'Panele i układ',
    title: 'Wybierz panele i sposób ułożenia',
    lead: 'W sekcji „Panele i układ” wpisujesz rozmiar elementu, wybierasz wzór i kierunek. Rzut przelicza się przy każdej zmianie.',
    items: [
      ['Rozmiar', 'długość i szerokość panela w mm oraz dylatacja przy ścianach. Przełącznik „Płytki” zamienia dylatację na fugę (1–4 mm).'],
      ['Gotowe rozmiary', 'lista nad polami wpisuje popularne wymiary (panel 1380 × 193, jodełka 630 × 126, płytki 600 × 600 i 600 × 1200). Wartości zmienisz od razu w polach, „Zapisz jako…” dodaje własny rozmiar, a „Zapisz zmiany” i „Usuń” poprawiają lub usuwają wybrany.'],
      ['Wzór', 'Prosty (przesunięcie rzędów: ekonomiczne, cegiełka 1/2 albo schodkowe 1/3), Jodełka, Chevron (końce cięte pod 45° lub 60°) i Koszyk (bloki po 2–6 elementów, długość musi być wielokrotnością szerokości).'],
      ['Kierunek', 'obraca cały układ (0°, 90° lub 45°, a w jodełce 45°, 90° lub 135°). Jodełka ma też odbicie lustrzane.'],
      ['Rozmieszczenie', '„Przesuń układ” na pasku nad rzutem przeciąga cały wzór po rzucie. Dokładne przesunięcie X/Y i minimalne długości docinków ustawisz w „Docinki i przesunięcie układu”.'],
      ['Sprawdzanie', 'w trybie „Wybierz” kliknij element, żeby zobaczyć jego wymiary, numer rzędu i ostrzeżenia, na przykład o zbyt krótkiej docince. Kliknięcie karty „Panele z ostrzeżeniem” pod rzutem podświetla takie elementy.']
    ]
  },
  {
    nav: 'Optymalizacja',
    title: 'Znajdź lepszy układ',
    lead: 'Ten sam wzór można ułożyć z różnym przesunięciem, a od niego zależą docinki. Optymalizacja sprawdza wiele przesunięć i pokazuje najlepsze.',
    items: [
      ['Ważne ściany', 'kliknij „Wybierz ważne ściany” i wskaż ściany, przy których docinki mają być jak najmniej widoczne. Podświetlą się na niebiesko.'],
      ['Symetria', '„Wskaż ściany do symetrii”: dwie przeciwległe, równoległe ściany, przy których docinki mają być podobne.'],
      ['Znajdź lepszy układ', 'aplikacja porównuje przesunięcia i podaje kilka wyników: mniej problematycznych docinków, mniej materiału albo mniej odpadu.'],
      ['Wynik', 'kliknij wynik, żeby go podejrzeć na rzucie. „Zastosuj” zmienia projekt, a „Wróć do obecnego” zostawia go bez zmian.'],
      ['Zakres', 'optymalizacja zmienia tylko przesunięcie. Wzór, kąt i dylatacja zostają takie, jak ustawiłeś.']
    ]
  },
  {
    nav: 'Elementy i montaż',
    title: 'Pomiary, wyposażenie i warianty',
    lead: 'Sekcja „Elementy i montaż” zbiera narzędzia do dopracowania rzutu przed układaniem.',
    items: [
      ['Koszty i zapas', 'wpisz cenę za m², a suwak zapasu (zalecany: 7% dla prostego układu, 12% dla pozostałych) pokaże koszt netto i z zapasem. W sekcjach „Listwy przypodłogowe” i „Podkład” policzysz resztę zakupów, a „Kopiuj listę zakupów” wrzuca do schowka gotową listę.'],
      ['Zapis', 'projekt zapisuje się sam w tej przeglądarce. Przy nazwie widać zieloną kropkę i „zapisano” albo pomarańczową i „niezapisano”.'],
      ['Cofnij i ponów', 'strzałki na pasku nad rzutem albo Ctrl+Z i Ctrl+Y.'],
      ['Warianty układu', 'zapisz kilka układów tego samego rzutu i porównaj w tabeli materiał, odpad i ostrzeżenia.'],
      ['Pomiary i oznaczenia', 'wybierz narzędzie, ustaw wymiary i kliknij „Wskaż na rzucie”:'],
      ['  • Punkt startowy', 'od niego numerowane są elementy w instrukcji montażu (klik na rzucie albo współrzędne).'],
      ['  • Pomiar i linia montażowa', 'pomocnicze linie na rzucie, na przykład do mierzenia odległości lub trasowania.'],
      ['  • Strefa priorytetowa', 'obszar, w którym docinki są szczególnie niepożądane. Uwzględnia go optymalizacja.'],
      ['  • Drzwi i okno', 'oznaczają otwory na ścianie. To opis rzutu, nie zmienia układu.'],
      ['  • Dylatacja wewnętrzna', 'pas odejmowany od powierzchni układania (na przykład w przejściu). Wpływa na docinki.'],
      ['Wyposażenie', 'sofa, szafa, łóżko i szafka RTV jako opis rzutu. Każdy element możesz potem edytować, ukryć albo usunąć.']
    ]
  },
  {
    nav: 'Instrukcja montażu',
    title: 'Pobierz instrukcję montażu',
    lead: 'Przycisk „Instrukcja montażu” numeruje elementy rzędami od punktu startowego i przygotowuje materiały do układania.',
    items: [
      ['Rzut i karty', 'numerowany rzut z lupą oraz karty docinków z wymiarami, odciętą częścią i mapką miejsca w pomieszczeniu. Filtr „Pokaż” wybiera docinki, pozostałe elementy albo wszystko.'],
      ['Start montażu', 'kliknij panel na rzucie i wybierz „Zacznij stąd”. Numeracja i kolejność kart zaczną się od niego, a układ się nie zmieni. Panel nie musi być cały.'],
      ['Postęp', 'odhaczaj „Zamontowany” przy kolejnych elementach. Zaznaczenia zapisują się w projekcie.'],
      ['PDF', 'duży rzut na pierwszej stronie A4, powiększone fragmenty, karty docinków i stopka z numerami stron.'],
      ['CSV i SVG', 'lista elementów do Excela oraz rzut z numerami w rzeczywistych milimetrach.'],
      ['Udostępnianie', '„Udostępnij” w górnym menu daje dwa linki: do podglądu (rzut w pełnym ekranie, bez panelu bocznego, z przyciskiem „Instrukcja montażu”, a po zmianie odbiorca dostaje własną kopię) i do edycji. „Eksportuj” zapisuje plik JSON.']
    ]
  }
];

const guideBase = import.meta.env.BASE_URL + 'guide/';

export function createGuide(onClose = () => {}) {
  const dialog = document.getElementById('guideDialog');
  const nav = document.getElementById('guideNav');
  const stage = document.getElementById('guideStage');
  const previous = document.getElementById('guidePrev');
  const next = document.getElementById('guideNext');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let index = 0;

  const tabs = steps.map((step, i) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'guide-tab';
    tab.innerHTML = '<b></b><span></span>';
    tab.firstChild.textContent = String(i + 1);
    tab.lastChild.textContent = step.nav;
    tab.addEventListener('click', () => show(i));
    nav.append(tab);
    return tab;
  });

  function video(number) {
    const element = document.createElement('video');
    element.className = 'guide-video';
    element.muted = true;
    element.loop = true;
    element.playsInline = true;
    element.preload = 'metadata';
    element.setAttribute('aria-label', 'Animacja pokazująca ten krok');
    element.poster = guideBase + 'step-' + number + '.jpg';
    if (reduceMotion) element.controls = true;
    const source = document.createElement('source');
    source.src = guideBase + 'step-' + number + '.webm';
    source.type = 'video/webm';
    element.append(source);
    return element;
  }

  function show(i) {
    index = Math.max(0, Math.min(steps.length - 1, i));
    const step = steps[index];
    const text = document.createElement('div');
    text.className = 'guide-text';
    const heading = document.createElement('h3');
    heading.textContent = (index + 1) + '. ' + step.title;
    const lead = document.createElement('p');
    lead.className = 'guide-lead';
    lead.textContent = step.lead;
    const list = document.createElement('ul');
    for (const [term, description] of step.items) {
      const item = document.createElement('li');
      const nested = term.startsWith('  ');
      if (nested) item.className = 'nested';
      const strong = document.createElement('strong');
      strong.textContent = term.trim();
      item.append(strong, ' — ' + description);
      list.append(item);
    }
    text.append(heading, lead, list);
    const clip = video(index + 1);
    stage.replaceChildren(clip, text);
    if (!reduceMotion) clip.play().catch(() => {});
    tabs.forEach((tab, i) => {
      if (i === index) tab.setAttribute('aria-current', 'step');
      else tab.removeAttribute('aria-current');
    });
    previous.disabled = index === 0;
    next.textContent = index === steps.length - 1 ? 'Zaczynam' : 'Dalej';
    stage.scrollTop = 0;
    dialog.scrollTop = 0;
  }

  previous.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => {
    if (index === steps.length - 1) dialog.close();
    else show(index + 1);
  });
  document.getElementById('guideSkip').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') { show(index + 1); event.preventDefault(); }
    if (event.key === 'ArrowLeft') { show(index - 1); event.preventDefault(); }
  });
  dialog.addEventListener('close', () => {
    stage.replaceChildren();
    onClose();
  });

  return {
    open(start = 0) {
      show(start);
      if (!dialog.open) dialog.showModal();
    }
  };
}
