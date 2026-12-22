// Collapsible sidebar cards: the icon in a card's heading folds or unfolds the rest of the card.
// On the first visit every card is folded; later visits restore what the user left open.
const storageKey = 'planer-podlogi:cards-open';

function readOpen() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function saveOpen(open) {
  try { localStorage.setItem(storageKey, JSON.stringify(open)); } catch { /* storage unavailable: the choice lasts until reload */ }
}

export function createCollapsibleCards(root = document) {
  const cards = [...root.querySelectorAll('.settings-card')];
  const open = new Set(readOpen());

  cards.forEach((card, index) => {
    const title = card.querySelector(':scope > .section-title');
    const icon = title?.querySelector(':scope > [data-icon]');
    if (!title || !icon) return;

    const body = document.createElement('div');
    body.className = 'card-body';
    body.id = `cardBody${index}`;
    const inner = document.createElement('div');
    inner.className = 'card-inner';
    while (title.nextSibling) inner.append(title.nextSibling);
    body.append(inner);
    card.append(body);

    // The heading becomes one button (coin icon + section name). The coin has two faces and flips over.
    const heading = title.querySelector(':scope > h2');
    if (!heading) return;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'card-toggle';
    toggle.setAttribute('aria-controls', body.id);
    const coin = document.createElement('span');
    coin.className = 'coin';
    coin.setAttribute('aria-hidden', 'true');
    for (const face of ['front', 'back']) {
      const side = document.createElement('span');
      side.className = 'coin-face ' + face;
      side.dataset.icon = icon.dataset.icon;
      coin.append(side);
    }
    const label = document.createElement('span');
    label.className = 'card-label';
    label.textContent = heading.textContent;
    toggle.append(coin, label);
    heading.replaceChildren(toggle);
    icon.remove();

    const apply = (expanded) => {
      card.classList.toggle('is-collapsed', !expanded);
      body.inert = !expanded;
      toggle.setAttribute('aria-expanded', String(expanded));
    };
    apply(open.has(index));

    toggle.addEventListener('click', () => {
      const expanded = card.classList.contains('is-collapsed');
      apply(expanded);
      if (expanded) open.add(index); else open.delete(index);
      saveOpen([...open]);
    });
  });

  // Animate only after the first paint, so the folded start state does not flash open.
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('cards-ready')));
}
