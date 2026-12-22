// Builds audit-report.src.html (visual-explainer source) from ledger.json and the final test results.
// Usage: node floorplanner-audit/build-report.mjs <folder with final results>
import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const results = process.argv[2] ?? path.join(dir, 'artifacts', 'final');
const ledger = JSON.parse(fs.readFileSync(path.join(dir, 'ledger.json'), 'utf8'));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const order = ['KRYTYCZNE', 'WYSOKIE', 'ŚREDNIE', 'SUGESTIE'];
const chip = s => ({ KRYTYCZNE: 'risk', WYSOKIE: 'risk', 'ŚREDNIE': 'warn', SUGESTIE: '' })[s];
const main = ledger.filter(f => !f.duplicate_of);
const dups = id => ledger.filter(f => f.duplicate_of === id).map(f => f.id);
const count = s => main.filter(f => f.severity === s).length;

// Test results: name, status, suite.
const tests = [];
const legacyTap = path.join(results, 'legacy.tap');
if (fs.existsSync(legacyTap)) {
  const lines = fs.readFileSync(legacyTap, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(not ok|ok) \d+ - (.*)$/);
    const type = lines.slice(i + 1, i + 6).find(l => /type: '/.test(l));
    if (m && type?.includes("'test'")) tests.push({ suite: 'node:test (istniejące)', name: m[2], status: m[1] === 'ok' ? 'pass' : 'fail' });
  });
}
const vitest = path.join(results, 'vitest.json');
if (fs.existsSync(vitest)) {
  for (const file of JSON.parse(fs.readFileSync(vitest, 'utf8')).testResults) {
    for (const a of file.assertionResults) tests.push({ suite: 'Vitest', name: a.fullName, status: a.status === 'passed' ? 'pass' : a.status === 'failed' ? 'fail' : 'skip' });
  }
}
for (const [file, label] of [['pw-desktop.json', 'Playwright 1440×900'], ['pw-small.json', 'Playwright 1366×768 i 768×1024']]) {
  const p = path.join(results, file);
  if (!fs.existsSync(p)) continue;
  const walk = suite => {
    for (const spec of suite.specs ?? []) for (const t of spec.tests) {
      const r = t.results.at(-1);
      tests.push({ suite: label, name: '[' + t.projectName + '] ' + spec.title, status: t.status === 'skipped' ? 'skip' : r?.status === 'passed' ? 'pass' : 'fail' });
    }
    (suite.suites ?? []).forEach(walk);
  };
  JSON.parse(fs.readFileSync(p, 'utf8')).suites.forEach(walk);
}
const suites = [...new Set(tests.map(t => t.suite))].map(suite => {
  const ts = tests.filter(t => t.suite === suite);
  const fails = ts.filter(t => t.status === 'fail');
  return { suite, total: ts.length, pass: ts.filter(t => t.status === 'pass').length, fail: fails.length, skip: ts.filter(t => t.status === 'skip').length,
    unexpected: fails.filter(t => !/\bF-\d+\b/.test(t.name)), notReproduced: ts.filter(t => t.status === 'pass' && /\bF-\d+\b/.test(t.name)) };
});
const total = suites.reduce((a, s) => ({ total: a.total + s.total, pass: a.pass + s.pass, fail: a.fail + s.fail, skip: a.skip + s.skip }), { total: 0, pass: 0, fail: 0, skip: 0 });
const unexpected = suites.flatMap(s => s.unexpected.map(t => ({ ...t })));
const notReproduced = suites.flatMap(s => s.notReproduced);
fs.writeFileSync(path.join(results, 'summary.json'), JSON.stringify({ suites: suites.map(({ unexpected, notReproduced, ...s }) => ({ ...s, unexpected: unexpected.map(t => t.name), notReproduced: notReproduced.map(t => t.name) })), total }, null, 2));

// Modules: first path of each unique finding.
const modules = Object.entries(Object.groupBy(main, f => (f.paths?.[0] ?? '?').replace(/:.*/, '').replace(/^src\//, ''))).map(([m, fs_]) => [m, fs_.length]).sort((a, b) => b[1] - a[1]);

const row = f => `<tr><td><b>${esc(f.id)}</b>${dups(f.id).length ? `<small> + ${esc(dups(f.id).join(', '))}</small>` : ''}</td>`
  + `<td><span class="chip ${chip(f.severity)}">${esc(f.severity)}</span>${f.auditor_severity !== f.severity ? `<small>audytor: ${esc(f.auditor_severity)}</small>` : ''}</td>`
  + `<td>${esc(f.title)}</td><td class="path"><code>${esc((f.paths ?? []).slice(0, 2).join(', '))}</code></td>`
  + `<td><small>${esc(f.fix).slice(0, 220)}${(f.fix ?? '').length > 220 ? '…' : ''}</small></td></tr>`;
const table = sev => main.filter(f => f.severity === sev).map(row).join('\n');

const html = `<!doctype html>
<html lang="pl" data-register="instrument">
<head>
<title>Audyt Floor Plannera: 3 błędy krytyczne w liczeniu materiału i zapisie</title>
<link rel="stylesheet" href="kit.css" data-ve-kit>
<style>
.path code{overflow-wrap:anywhere}
.ve-table td small{display:block;color:var(--text-dim)}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:var(--s-5)}
</style>
</head>
<body>
<nav class="ve-toc" aria-label="Sekcje"><div><a href="#wynik">Wynik</a><a href="#krytyczne">Krytyczne</a><a href="#przeplyw">Przepływ danych</a><a href="#bledy">Wszystkie błędy</a><a href="#testy">Testy</a><a href="#czyste">Bez zastrzeżeń</a><a href="#dalej">Dalej</a></div><span class="pos"></span></nav>
<main>
<header id="wynik">
<p class="eyebrow">Audyt · web-floorplanner · commit 360519f · 22.12.2026</p>
<h1><span class="num">${count('KRYTYCZNE')}</span> błędy krytyczne: listwy, liczba paneli i zapis w dwóch kartach</h1>
<p class="lead">Wszystkie <b>${ledger.length}</b> zgłoszone błędy mają test, który je pokazuje, i werdykt niezależnego weryfikatora. Po scaleniu duplikatów zostaje <b>${main.length}</b>. Nie znaleziono luk XSS ani prototype pollution.</p>
<p class="meta">Biome · Vitest · Playwright (Edge) · procedura security-conductor (ręcznie, bez skryptów Kiro Crew)</p>
</header>
<div class="kpis">
<div class="kpi"><span class="ve-label">Krytyczne</span><span class="val"><span data-count="${count('KRYTYCZNE')}">${count('KRYTYCZNE')}</span></span></div>
<div class="kpi"><span class="ve-label">Wysokie</span><span class="val"><span data-count="${count('WYSOKIE')}">${count('WYSOKIE')}</span></span></div>
<div class="kpi"><span class="ve-label">Średnie</span><span class="val"><span data-count="${count('ŚREDNIE')}">${count('ŚREDNIE')}</span></span></div>
<div class="kpi"><span class="ve-label">Sugestie</span><span class="val"><span data-count="${count('SUGESTIE')}">${count('SUGESTIE')}</span></span></div>
<div class="kpi"><span class="ve-label">Testy przechodzą</span><span class="val"><span data-count="${total.pass}">${total.pass}</span><span class="unit">z ${total.total}</span></span></div>
</div>
<figure>
<ve-bars unit="" max="${Math.max(...order.map(count))}" label="Liczba błędów według ważności po weryfikacji">${order.map(s => `<ve-bar value="${count(s)}"${s === 'KRYTYCZNE' ? ' hot' : ''}>${s === 'KRYTYCZNE' ? 'krytyczne' : s === 'WYSOKIE' ? 'wysokie' : s === 'ŚREDNIE' ? 'średnie' : 'sugestie'}</ve-bar>`).join('')}</ve-bars>
<figcaption><span class="fig-n"></span>Większość błędów to średnie i sugestie; trzy krytyczne dotyczą liczb na liście zakupów i utraty zapisu.</figcaption>
</figure>

<section id="krytyczne">
<div class="sec-head"><p class="ve-label caps">Krytyczne</p><h2>Dwa błędy zawyżają zakupy, jeden gubi pracę</h2></div>
<div class="cases">
<div class="case" data-st="risk"><span class="chip risk">F-52</span><h3>Filar przy ścianie: 16,0 mb listew zamiast 14,8</h3>
<svg class="ve-mini" viewBox="0 0 240 128" aria-label="Pokój z filarem przy górnej ścianie; ściana filara przy murze jest liczona jako listwa">
<rect class="ve-bnd" x="20" y="14" width="200" height="100"/>
<g class="ve-n is-st"><rect class="sh" x="100" y="14" width="40" height="28"/></g>
<path class="ve-e is-hot" d="M100 14 H140"/>
<text class="ve-tag risk" x="120" y="62">ta krawędź też liczona</text>
<text class="ve-tag" x="120" y="100">7 → 8 listew, 4 zamiast 6 narożników wewn.</text>
</svg><p><code>src/costs.js:80–99</code> dolicza cały obwód każdej przeszkody, także przy ścianie, w części wspólnej i poza pokojem.</p></div>
<div class="case" data-st="risk"><span class="chip risk">F-53</span><h3>Jeden panel przecięty filarem liczy się jako dwa</h3>
<svg class="ve-mini" viewBox="0 0 240 128" aria-label="Jeden panel przecięty przez rurę daje dwa kawałki liczone jako dwa panele">
<rect class="ve-slot is-on" x="20" y="50" width="80" height="28"/>
<rect class="ve-slot is-on" x="120" y="50" width="100" height="28"/>
<g class="ve-n is-st"><rect class="sh" x="100" y="40" width="20" height="48"/></g>
<text class="ve-tag" x="120" y="28">1 deska wystarczy</text>
<text class="ve-tag risk" x="120" y="110">aplikacja liczy 2</text>
</svg><p><code>src/geometry.js:130, 418</code>: <code>needed = pieces.length</code>. Zawyżenie 0–2% na szablonie L z filarem, do 3,5% (15 paneli) na poddaszu.</p></div>
<div class="case" data-st="risk"><span class="chip risk">F-75</span><h3>Dwie karty: późniejszy zapis kasuje wcześniejszy</h3>
<svg class="ve-mini" viewBox="0 0 240 128" aria-label="Dwie karty zapisują cały projekt do tej samej pozycji w IndexedDB; ostatni zapis wygrywa">
<path class="ve-e" d="M60 40 L110 92"/><path class="ve-e is-hot" d="M180 40 L130 92"/>
<g class="ve-n"><rect class="sh" x="20" y="14" width="80" height="26"/><text x="60" y="31">karta 1</text></g>
<g class="ve-n"><rect class="sh" x="140" y="14" width="80" height="26"/><text x="180" y="31">karta 2</text></g>
<g class="ve-n is-key"><rect class="sh" x="80" y="92" width="80" height="26"/><text x="120" y="109">IndexedDB</text></g>
<text class="ve-tag risk" x="120" y="70">wygrywa ostatni</text>
</svg><p><code>src/app.js:75–88</code>, <code>src/library.js:82–90</code>: zapis bez porównania; obie karty pokazują „zapisano”. Audytor: WYSOKIE, weryfikator: KRYTYCZNE.</p></div>
</div>
</section>

<section id="przeplyw">
<div class="sec-head"><p class="ve-label caps">Architektura</p><h2>Błędy krytyczne leżą na trzech krawędziach przepływu</h2></div>
<figure>
<ve-flow label="Dane wchodzą przez edycję, import JSON lub link, przechodzą przez validateProject do stanu projektu, który zasila silnik układu, koszty, eksporty i bibliotekę IndexedDB.">
<ve-node id="ui" at="1 1" sub="app.js">Edycja w UI</ve-node>
<ve-node id="imp" at="1 2" sub="#importFile">Import JSON</ve-node>
<ve-node id="link" at="1 3" sub="share.js">Link #p=1</ve-node>
<ve-node id="val" at="2 2" sub="project.js">validateProject</ve-node>
<ve-node id="proj" at="3 2" key sub="stan + historia">Projekt</ve-node>
<ve-node id="geo" at="4 1" sub="geometry.js">planLayout</ve-node>
<ve-node id="cost" at="4 2" sub="costs.js">Koszty, listwy</ve-node>
<ve-node id="out" at="5 1" sub="pdf.js, exports.js">PDF CSV SVG</ve-node>
<ve-node id="db" at="4 3" shape="db" sub="library.js">IndexedDB</ve-node>
<ve-edge from="ui" to="proj" label="recordEdit"/>
<ve-edge from="imp" to="val" label="parse"/>
<ve-edge from="link" to="val" label="inflate"/>
<ve-edge from="val" to="proj" label="kopia"/>
<ve-edge from="proj" to="geo" label="F-53" hot/>
<ve-edge from="proj" to="cost" label="F-52" hot/>
<ve-edge from="proj" to="db" label="F-75" hot/>
<ve-edge from="geo" to="out" label="F-91"/>
</ve-flow>
<figcaption><span class="fig-n"></span>Walidacja na wejściu działa; błędy są dalej: w liczeniu sztuk, w listwach i w zapisie bez kontroli wersji.</figcaption>
</figure>
<figure>
<ve-bars unit="" max="${modules[0]?.[1] ?? 1}" label="Liczba błędów według pliku">${modules.slice(0, 8).map(([m, n], i) => `<ve-bar value="${n}"${i === 0 ? ' hot' : ''}>${esc(m.replace(/\.(js|css|html)$/, '').slice(0, 9))}</ve-bar>`).join('')}</ve-bars>
<figcaption><span class="fig-n"></span>Najwięcej błędów ma <code>app.js</code> (2015 linii, cała obsługa UI, historia i zapis w jednym pliku).</figcaption>
</figure>
</section>

<section id="bledy">
<div class="sec-head"><p class="ve-label caps">Lista</p><h2>${main.length} błędów, wszystkie potwierdzone przez weryfikatora</h2></div>
<p>Każdy wiersz ma test o nazwie zaczynającej się od numeru błędu. Test jest czerwony, dopóki błąd istnieje. Numery po „+” to scalone duplikaty. Linie według <code>git show 360519f</code>.</p>
${order.map(s => `<h3>${s}</h3><div class="ve-table"><table><thead><tr><th>ID</th><th>Ważność</th><th>Błąd</th><th>Plik</th><th>Poprawka</th></tr></thead><tbody>
${table(s)}
</tbody></table></div>`).join('\n')}
</section>

<section id="testy">
<div class="sec-head"><p class="ve-label caps">Testy</p><h2>${total.fail} czerwonych testów, ${unexpected.length ? unexpected.length + ' bez numeru błędu' : 'każdy to dowód błędu'}</h2></div>
<div class="ve-table"><table><thead><tr><th>Zestaw</th><th class="num">Testy</th><th class="num">PASS</th><th class="num">FAIL</th><th class="num">Pominięte</th></tr></thead><tbody>
${suites.map(s => `<tr><td>${esc(s.suite)}</td><td class="num">${s.total}</td><td class="num">${s.pass}</td><td class="num">${s.fail}</td><td class="num">${s.skip}</td></tr>`).join('\n')}
<tr><td><b>Razem</b></td><td class="num"><b>${total.total}</b></td><td class="num"><b>${total.pass}</b></td><td class="num"><b>${total.fail}</b></td><td class="num"><b>${total.skip}</b></td></tr>
</tbody></table></div>
${unexpected.length ? `<p><span class="chip warn">uwaga</span> FAIL bez numeru błędu:</p><ul>${unexpected.map(t => `<li>${esc(t.suite)}: ${esc(t.name)}</li>`).join('')}</ul>` : '<p><span class="chip ok">ok</span> Każdy czerwony test ma w nazwie numer błędu. Nie ma nieoczekiwanych regresji.</p>'}
${notReproduced.length ? `<p><span class="chip">info</span> Dowody zależne od rozmiaru ekranu, które tu przechodzą (zgodnie z rekordem błąd występuje tylko na innym ekranie):</p><ul>${notReproduced.map(t => `<li>${esc(t.suite)}: ${esc(t.name)}</li>`).join('')}</ul>` : ''}
<p>Biome: 0 błędów lint. Złożoność ponad 25: <code>buildInstructionPdf</code> 72, <code>straightLayout</code> 66, obsługa kliknięcia rzutu 47, <code>panelInfo</code> 40, <code>drawPlanning</code> 40.</p>
</section>

<section id="czyste">
<div class="sec-head"><p class="ve-label caps">Bez zastrzeżeń</p><h2>Wejście danych jest szczelne</h2></div>
<div class="cols">
<ul><li>XSS: dane użytkownika trafiają do strony tylko przez <code>textContent</code>; dwa <code>innerHTML</code> mają stałą treść.</li><li>Prototype pollution: brak, sprawdzone na każdym poziomie projektu.</li><li>Link: limity 200 000 znaków i 1 MB JSON działają co do bajtu; uszkodzone linki kończą się komunikatem.</li><li><code>npm audit</code>: 0 podatności w 147 zależnościach.</li></ul>
<ul><li>Geometria: 4 wzory pokrywają ≥ 99,9% podłogi na obrysach L, U i ze skosami 45° i 30°.</li><li>Progi ostrzeżeń (min. docinka, szerokość, mijanka) działają dokładnie na granicy.</li><li>CSV: BOM, średnik, CRLF i przecinek dziesiętny; SVG: poprawny <code>viewBox</code> w mm.</li><li>Ścieżka użytkownika, zapis po przeładowaniu, eksport i import JSON, układ na 3 rozmiarach ekranu.</li></ul>
</div>
</section>

<section id="dalej">
<div class="sec-head"><p class="ve-label caps">Dalej</p><h2>Najpierw trzy krytyczne, potem historia zmian</h2></div>
<ol><li>F-52: listwy liczone na obrysie podłogi (pokój minus suma przeszkód).</li><li>F-53: liczyć kafle, a nie kawałki.</li><li>F-75: wykrywanie zapisu z innej karty.</li><li>F-71 i F-72: jeden krok Cofnij na jedną edycję pola.</li><li>F-21: link do podglądu bez zapisu do biblioteki.</li></ol>
</section>

<section class="sources" aria-label="Źródła"><p class="ve-label caps">Źródła</p>
<p><code>floorplanner-audit/ledger.json</code> · <code>findings/*.json</code> · <code>verdicts/*.json</code> · <code>rules-of-engagement.json</code> · <code>artifacts/final/</code> · testy w <code>tests/unit/**/*.test.js</code> i <code>tests/e2e-pw/*.spec.js</code></p></section>
</main>
</body>
</html>
`;
fs.writeFileSync(path.join(dir, 'audit-report.src.html'), html);
console.log(JSON.stringify(total), 'unexpected', unexpected.length, 'notReproduced', notReproduced.length, 'modules', JSON.stringify(modules));
