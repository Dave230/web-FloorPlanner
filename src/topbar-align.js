// On wide screens the sidebar has its own scrollbar, so its cards end a few pixels before the page edge.
// This keeps the right edge of the top bar's buttons in line with the cards instead of the scrollbar.
export function alignTopbarWithSidebar() {
  const inner = document.querySelector('.topbar-inner');
  const settings = document.querySelector('#settingsSidebar');
  if (!inner || !settings) return;
  const wide = matchMedia('(min-width: 1201px)');

  const align = () => {
    const card = settings.querySelector('.settings-card');
    const visible = wide.matches && card && card.offsetWidth > 0;
    if (!visible) {
      inner.style.paddingRight = '';
      return;
    }
    const padding = Math.round(inner.getBoundingClientRect().right - card.getBoundingClientRect().right);
    inner.style.paddingRight = padding > 0 ? `${padding}px` : '';
  };

  const observer = new ResizeObserver(align);
  observer.observe(settings);
  observer.observe(inner);
  for (const card of settings.querySelectorAll('.settings-card')) observer.observe(card);
  wide.addEventListener('change', align);
  addEventListener('resize', align);
  align();
}
