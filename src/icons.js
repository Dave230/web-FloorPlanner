const paths = {
  floor: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M10 3v6m5 0v6m-5 0v6"/>',
  plan: '<path d="M4 4h16v10h-6v6H4z"/><path d="M8 8h4M8 8v4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  export: '<path d="M12 15V3m-4 4 4-4 4 4M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  save: '<path d="M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v6h10V3M7 21v-8h10v8"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6"/>',
  edit: '<path d="m15 5 4 4m-12 8 3-.8L20 6l-3-3L7 13zM4 21h16"/>',
  draw: '<path d="m3 17 10-10 4 4L7 21H3zm12-12 2-2 4 4-2 2"/>',
  cursor: '<path d="m4 3 15 10-7 1-4 7z"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-4.6-2.1l-4-4.7a1.6 1.6 0 0 1 2.4-2.1L8 13z"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>',
  nodes: '<path d="m7 7 10 2m-1 3-5 5M6 9l3 7"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="10" r="2"/><circle cx="10" cy="19" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  fit: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M8 8.5h8v4h-3v3H8z"/>',
  collapse: '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>',
  sidebar: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M14 5v14m3-10h1m-1 4h1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  area: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 16 8-8m-4 0h4v4m-4 4H8v-4"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 12 12M8 16 20 4"/>',
  warning: '<path d="M10.3 4.7a2 2 0 0 1 3.4 0l7.2 12.5a2 2 0 0 1-1.7 3H4.8a2 2 0 0 1-1.7-3zM12 9v4m0 3h.01"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2m1-5 2 2m1-5 2 2"/>',
  cost: '<circle cx="12" cy="12" r="9"/><path d="M14.6 9.4c-.5-.9-1.5-1.4-2.7-1.4-1.5 0-2.6.8-2.6 2 0 1.1.9 1.6 2.7 2 1.7.4 2.7.9 2.7 2.1 0 1.2-1.2 2-2.7 2-1.2 0-2.3-.5-2.8-1.5M12 6.5V8m0 8v1.5"/>',
  undo: '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'
};

export function showIcons() {
  for (const element of document.querySelectorAll('[data-icon]')) {
    const path = paths[element.dataset.icon];
    element.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
  }
}
