import { bounds } from './geometry.js';
import { center, fmt } from './mounting.js';

export function safeFileName(name) {
  return name.replace(/[^\p{L}\p{N} _-]/gu, '_') || 'projekt';
}

export function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Semicolon-separated, decimal comma and a BOM, so Polish Excel opens it correctly.
export function buildCsv(items, done) {
  const rows = [['Numer', 'Rząd', 'Długość [mm]', 'Szerokość [mm]', 'Docinek', 'Środek X [mm]', 'Środek Y [mm]', 'Zamontowany']];
  for (const piece of items) {
    const [x, y] = center(piece.world[0]);
    rows.push([
      piece.number, piece.rowNumber, fmt(piece.length), fmt(piece.width), piece.cut ? 'tak' : 'nie',
      Math.round(x), Math.round(y), done.has(piece.number) ? 'tak' : 'nie'
    ]);
  }
  return '\ufeff' + rows.map(row => row.join(';')).join('\r\n') + '\r\n';
}

// Characters XML 1.0 cannot hold (control characters, U+FFFE/U+FFFF, lone surrogates) are dropped first, so any
// text gives a file that opens (F-31).
const xmlInvalid = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const escapeXml = text => String(text).replace(xmlInvalid, '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
const round = number => Math.round(number * 100) / 100;
const pathFor = rings => rings.map(ring => 'M' + ring.map(point => point.map(round).join(',')).join('L') + 'Z').join('');

// Self-contained SVG in real millimetres: styles are inline, so it looks the same in any editor or CAD tool.
export function buildSvg(project, items, done) {
  const { left, top, right, bottom } = bounds(project.room);
  const width = right - left, height = bottom - top, margin = Math.max(width, height) * .04;
  const stroke = Math.max(1, Math.max(width, height) / 1200);
  const pieces = [], numbers = [];
  for (const piece of items) {
    const fill = done.has(piece.number) ? '#b9daca' : piece.cut ? '#f0a35e' : '#e9cda6';
    pieces.push('<path d="' + pathFor(piece.world) + '" fill="' + fill + '" fill-rule="evenodd"/>');
    const [x, y] = center(piece.world[0]);
    const size = Math.min(Math.max(width, height) / 70, Math.max(14, piece.width * .42));
    numbers.push('<text x="' + round(x) + '" y="' + round(y) + '" font-size="' + round(size) + '">' + piece.number + '</text>');
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + round(width + 2 * margin) + 'mm" height="' + round(height + 2 * margin)
      + 'mm" viewBox="' + [left - margin, top - margin, width + 2 * margin, height + 2 * margin].map(round).join(' ') + '">',
    '<title>' + escapeXml(project.name) + ' – rzut z numerami elementów</title>',
    '<path id="pomieszczenie" d="' + pathFor([project.room]) + '" fill="#eef0f4" stroke="#526074" stroke-width="' + round(stroke * 2) + '"/>',
    '<g id="elementy" stroke="#526074" stroke-width="' + round(stroke) + '">', ...pieces, '</g>',
    '<g id="numery" fill="#172436" font-family="Roboto, Arial, sans-serif" text-anchor="middle" dominant-baseline="central">', ...numbers, '</g>',
    '</svg>', ''
  ].join('\n');
}
