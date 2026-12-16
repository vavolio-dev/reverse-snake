import { MAX_LIVES_CAP } from '../../core/constants.js';

const FULL_HEART_PATH = [
  'M1 0h2v1H1zM6 0h2v1H6z',
  'M0 1h4v1H0zM5 1h4v1H5z',
  'M0 2h9v2H0z',
  'M1 4h7v1H1z',
  'M2 5h5v1H2z',
  'M3 6h3v1H3z',
  'M4 7h1v1H4z',
].join('');

const EMPTY_HEART_PATH = [
  'M1 0h2v1H1zM6 0h2v1H6z',
  'M0 1h1v2H0zM3 1h1v1H3zM5 1h1v1H5zM8 1h1v2H8z',
  'M4 2h1v1H4z',
  'M0 3h1v1H0zM8 3h1v1H8z',
  'M1 4h1v1H1zM7 4h1v1H7z',
  'M2 5h1v1H2zM6 5h1v1H6z',
  'M3 6h1v1H3zM5 6h1v1H5z',
  'M4 7h1v1H4z',
].join('');

/**
 * Render an 8-bit crisp-pixel SVG heart (`filled` = full life, `false` = empty slot).
 */
export function renderPixelHeartSvg(filled) {
  const d = filled ? FULL_HEART_PATH : EMPTY_HEART_PATH;
  const stateClass = filled ? 'pixel-heart full' : 'pixel-heart empty';
  return `<svg class="${stateClass}" viewBox="0 0 9 8" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
}

/**
 * Render all `maxLives` heart slots (filled first, then empty outlines up to cap).
 */
export function renderLivesSvgMarkup(lives, maxLives = MAX_LIVES_CAP) {
  const safeMax = Math.max(1, Math.floor(maxLives));
  const safeLives = Math.max(0, Math.min(safeMax, Math.floor(lives)));
  let html = '';
  for (let i = 0; i < safeMax; i += 1) {
    html += renderPixelHeartSvg(i < safeLives);
  }
  return html;
}
