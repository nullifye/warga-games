// The chess pieces drawn flat (SVG, 45×45), for the Atas view, the promotion picker and the
// pieces taken. Drawn for this game: a rounded base under each, white pieces ivory with a dark
// outline, black ones near-black with a light one.
const BASE = 'M10.5 34.5h24a2 2 0 0 1 2 2v2.5h-28v-2.5a2 2 0 0 1 2-2z';
const SHAPES = {
  p: `<path d="M22.5 8.5a4.6 4.6 0 0 0-3.4 7.7 6 6 0 0 0-1.6 9.3c-3.6 2.1-5.8 5.4-6.2 9h22.4c-.4-3.6-2.6-6.9-6.2-9a6 6 0 0 0-1.6-9.3 4.6 4.6 0 0 0-3.4-7.7z"/>`,
  r: `<path d="M12 9.5h4v3h4v-3h5v3h4v-3h4V16l-2.5 2.5v11l3 5H11.5l3-5v-11L12 16z"/><path class="ln" d="M14.5 18.5h16M14.5 29.5h16" fill="none"/>`,
  n: `<path d="M13 34.5c.3-5 2.3-7.7 5.6-10.6 1.6-1.4 1.8-3 .9-4.4-1.7 1.8-4.4 3-7.3 2.6-1.7-.2-2.6-1.7-1.9-3.3C12.6 14 16 10.6 19 8.6l-.6-3.1 3.7 2.2C29.4 8.8 34.5 15 34 24.5c-.2 3.7-1 7-1.8 10z"/><circle class="eye" cx="19.6" cy="13.8" r="1.3"/><path class="ln" d="M12.6 19.4l1.6-.4" fill="none"/>`,
  b: `<path d="M22.5 6.2a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM22.5 11.6c-5.4 3.3-8.2 7.6-7.4 12.2.5 2.8 2.6 4.6 4.6 5.6l-3.2 5.1h12l-3.2-5.1c2-1 4.1-2.8 4.6-5.6.8-4.6-2-8.9-7.4-12.2z"/><path class="ln" d="M20.2 16.8l4.8 4.8" fill="none"/>`, // the mitre's cut
  q: `<path d="M9 13.5l4.6 13-1.6 8h21l-1.6-8 4.6-13-6.8 8-2.4-11-3.3 10.5-3.3-10.5-2.4 11z"/><circle cx="9" cy="12" r="2.3"/><circle cx="15.8" cy="9" r="2.3"/><circle cx="22.5" cy="8" r="2.3"/><circle cx="29.2" cy="9" r="2.3"/><circle cx="36" cy="12" r="2.3"/><path class="ln" d="M13.6 26.5h17.8" fill="none"/>`,
  // The king: a crown with a round finial, not a cross.
  k: `<path d="M21 12h3v2.4c4.8 1 8.2 4 8.2 8.6 0 3.6-1.8 6.4-3.6 8.5l1.4 3h-19l1.4-3c-1.8-2.1-3.6-4.9-3.6-8.5 0-4.6 3.4-7.6 8.2-8.6z"/><path d="M14.8 17.5l1.4-7 3.6 3.4 2.7-5.4 2.7 5.4 3.6-3.4 1.4 7z"/><circle cx="22.5" cy="6.4" r="2.6"/><path class="ln" d="M14.3 27h16.4" fill="none"/>`,
};
const STYLE = {
  w: { fill: '#fffaf3', stroke: '#3a2a24', line: '#3a2a24' },
  b: { fill: '#2e2420', stroke: '#fbf1e1', line: '#fbf1e1' }, // outlined light, so it shows on any square
};

/** One piece as SVG markup: type 'p'|'n'|'b'|'r'|'q'|'k', colour 'w'|'b'. */
export function pieceSvg(type, colour, extra = '') {
  const s = STYLE[colour];
  const body = SHAPES[type]
    .replaceAll('class="ln"', `stroke="${s.line}"`)
    .replaceAll('class="eye"', `fill="${colour === 'b' ? s.line : s.stroke}" stroke="none"`);
  return `<svg viewBox="0 0 45 45" aria-hidden="true" ${extra}><g fill="${s.fill}" stroke="${s.stroke}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">`
    + `<path d="${BASE}"/>${body}</g></svg>`;
}

export const PIECE_NAMES = { p: 'Bidak', n: 'Kuda', b: 'Gajah', r: 'Tir', q: 'Menteri', k: 'Raja' };
