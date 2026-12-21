// One floating tooltip for every element with a data-tip attribute. It is a popover, so it sits in the top layer: no scrolling
// panel, card or dialog can clip it, and it is placed inside the window whatever the element's position.

export function createTooltips() {
  const tip = document.getElementById('tooltip');
  let current;

  // The toolbar buttons describe themselves in a hidden span (for screen readers); the same text becomes their tooltip.
  for (const span of document.querySelectorAll('.tool-tip')) span.parentElement.dataset.tip = span.textContent;

  function hide() {
    current = undefined;
    if (tip.matches(':popover-open')) tip.hidePopover();
  }

  function place(target) {
    const margin = 8;
    const rect = target.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.min(Math.max(margin, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - margin);
    const below = rect.bottom + margin;
    const top = below + height > window.innerHeight - margin ? Math.max(margin, rect.top - height - margin) : below;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function show(target) {
    if (!target.dataset.tip) return hide();
    current = target;
    tip.textContent = target.dataset.tip;
    if (!tip.matches(':popover-open')) tip.showPopover();
    place(target);
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    const target = event.target.closest?.('[data-tip]');
    if (target && target !== current) show(target);
    else if (!target && current) hide();
  });
  document.addEventListener('focusin', event => {
    const target = event.target.closest?.('[data-tip]');
    if (target?.matches(':focus-visible')) show(target);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
}
