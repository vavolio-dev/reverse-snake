import { GAME_VERSION } from '../../core/constants.js';
import {
  TITLE_ART,
  TITLE_ART_FRAME2,
  GAMEOVER_ART,
  GAMEOVER_ART_FRAME2,
  decodeRleGrid,
} from '../assets/splashData.js';

export const TITLE_ANIM_FRAME_MS = 650;
export const GAMEOVER_ANIM_FRAME_MS = 2600;

// Crisp 5x7 monochrome pixel-matrix glyphs for Nokia 3310 banners
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const decodedCache = new Map();
const boundsCache = new Map();
const surfaceCache = new Map();

function getDecodedArt(key, art) {
  if (!decodedCache.has(key)) {
    decodedCache.set(key, decodeRleGrid(art));
  }
  return decodedCache.get(key);
}

function getTrimmedBounds(key, art) {
  if (boundsCache.has(key)) {
    return boundsCache.get(key);
  }
  const grid = getDecodedArt(key, art);
  let minX = art.w;
  let maxX = -1;
  let minY = art.h;
  let maxY = -1;
  for (let y = 0; y < art.h; y += 1) {
    for (let x = 0; x < art.w; x += 1) {
      if (grid[y * art.w + x] !== 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const bounds =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
      : { x: 0, y: 0, w: art.w, h: art.h };
  boundsCache.set(key, bounds);
  return bounds;
}

function getSharedBounds(cacheKey, entries) {
  if (boundsCache.has(cacheKey)) {
    return boundsCache.get(cacheKey);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (const { key, art } of entries) {
    const b = getTrimmedBounds(key, art);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w - 1 > maxX) maxX = b.x + b.w - 1;
    if (b.y + b.h - 1 > maxY) maxY = b.y + b.h - 1;
  }
  const fallback = entries[0]?.art || { w: 220, h: 114 };
  const bounds =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
      : { x: 0, y: 0, w: fallback.w, h: fallback.h };
  boundsCache.set(cacheKey, bounds);
  return bounds;
}

function getPaletteShades(p) {
  return [p.bg, p.hi || p.bg, p.bgMid, p.mid, p.fg];
}

function getCachedArtSurface(key, art, p, bounds = null) {
  const b = bounds || getTrimmedBounds(key, art);
  const cacheKey = `${key}:${b.x},${b.y},${b.w},${b.h}:${p.bg}:${p.fg}`;
  if (surfaceCache.has(cacheKey)) {
    return surfaceCache.get(cacheKey);
  }

  const grid = getDecodedArt(key, art);
  const shades = getPaletteShades(p);

  if (typeof document !== 'undefined') {
    const off = document.createElement('canvas');
    off.width = b.w;
    off.height = b.h;
    const octx = off.getContext('2d');
    for (let y = 0; y < b.h; y += 1) {
      for (let x = 0; x < b.w; x += 1) {
        const val = grid[(b.y + y) * art.w + (b.x + x)];
        if (val !== 0) {
          octx.fillStyle = shades[val];
          octx.fillRect(x, y, 1, 1);
        }
      }
    }
    surfaceCache.set(cacheKey, off);
    return off;
  }

  return null;
}

function drawEnlargedArtLayer(ctx, key, art, centerX, topY, targetBoxW, targetBoxH, p, sharedBounds = null) {
  const b = sharedBounds || getTrimmedBounds(key, art);
  const scale = Math.min(targetBoxW / b.w, targetBoxH / b.h);
  const dstW = Math.round(b.w * scale);
  const dstH = Math.round(b.h * scale);
  const dstX = Math.round(centerX - dstW / 2);
  const dstY = Math.round(topY + (targetBoxH - dstH) / 2);

  const surface = getCachedArtSurface(key, art, p, b);
  if (surface) {
    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface, dstX, dstY, dstW, dstH);
    ctx.imageSmoothingEnabled = prevSmoothing;
    return;
  }

  const grid = getDecodedArt(key, art);
  const shades = getPaletteShades(p);
  const pxScale = Math.max(1, Math.floor(scale));
  for (let y = 0; y < b.h; y += 1) {
    for (let x = 0; x < b.w; x += 1) {
      const val = grid[(b.y + y) * art.w + (b.x + x)];
      if (val !== 0) {
        ctx.fillStyle = shades[val];
        ctx.fillRect(dstX + x * pxScale, dstY + y * pxScale, pxScale, pxScale);
      }
    }
  }
}

function drawPixelGlyph(ctx, ch, x, y, scale, color) {
  const glyph = FONT_5X7[ch] || FONT_5X7[' '];
  ctx.fillStyle = color;
  for (let r = 0; r < glyph.length; r += 1) {
    const row = glyph[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] === '1') {
        ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
      }
    }
  }
}

function drawPixelText(ctx, text, centerX, topY, scale, color) {
  const chars = text.toUpperCase().split('');
  const charW = 5 * scale;
  const gap = scale;
  const totalW = chars.length * charW + Math.max(0, chars.length - 1) * gap;
  let cursorX = Math.round(centerX - totalW / 2);

  for (const ch of chars) {
    drawPixelGlyph(ctx, ch, cursorX, topY, scale, color);
    cursorX += charW + gap;
  }
}

function drawBackgroundGrid(ctx, width, height, p) {
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = p.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 20; x < width; x += 20) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  for (let y = 20; y < height; y += 20) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();

  ctx.strokeStyle = p.fg;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, width - 20, height - 20);
}

function formatPad(num, digits) {
  return String(Math.max(0, Math.floor(num))).padStart(digits, '0');
}

function drawStaticBanner(ctx, text, width, p, by = 14, bh = 32) {
  const bw = width - 92;
  const bx = Math.round((width - bw) / 2);
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 4, by + 4, bw, bh);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, bh);
  drawPixelText(ctx, text, width / 2, by + Math.round((bh - 21) / 2), 3, p.bg);
}

/**
 * Custom 8-bit pixel word-art banner for "REVERSE SNAKE" with stepped arch,
 * dual-tone pixel drop-shadows, ribbon frame, and snake fang flourishes.
 */
function drawFancyWordArtTitle(ctx, width, p, by = 14) {
  const bw = width - 56;
  const bh = 46;
  const bx = Math.round((width - bw) / 2);

  // Outer stepped shadow + solid LCD ribbon frame
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 5, by + 5, bw, bh);
  ctx.fillStyle = p.mid;
  ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, bh);

  // Inner bright LCD border trim & notched arcade corners
  ctx.fillStyle = p.bg;
  ctx.fillRect(bx + 3, by + 3, bw - 6, 2);
  ctx.fillRect(bx + 3, by + bh - 5, bw - 6, 2);
  ctx.fillRect(bx + 3, by + 3, 2, bh - 6);
  ctx.fillRect(bx + bw - 5, by + 3, 2, bh - 6);

  // Decorative pixel fangs / snake scales on left & right ends
  const midY = by + Math.floor(bh / 2);
  ctx.fillStyle = p.hi || p.bg;
  ctx.fillRect(bx + 10, midY - 7, 5, 3);
  ctx.fillRect(bx + 12, midY - 4, 3, 3);
  ctx.fillRect(bx + 10, midY + 4, 5, 3);
  ctx.fillRect(bx + 12, midY + 1, 3, 3);

  ctx.fillRect(bx + bw - 15, midY - 7, 5, 3);
  ctx.fillRect(bx + bw - 15, midY - 4, 3, 3);
  ctx.fillRect(bx + bw - 15, midY + 4, 5, 3);
  ctx.fillRect(bx + bw - 15, midY + 1, 3, 3);

  // Arched stepped 5x7 glyphs at scale 4 for chunky 8-bit word-art punch
  const text = 'REVERSE SNAKE';
  const scale = 4;
  const charW = 5 * scale;
  const gap = 4;
  const totalW = text.length * charW + (text.length - 1) * gap;
  let cursorX = Math.round(width / 2 - totalW / 2);
  const centerIdx = (text.length - 1) / 2;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const norm = Math.abs(i - centerIdx) / centerIdx;
    const archY = Math.round(norm * norm * 5);
    const charY = by + 8 + archY;

    if (ch !== ' ') {
      // Deep drop-shadow + highlight face
      drawPixelGlyph(ctx, ch, cursorX + 2, charY + 2, scale, p.mid);
      drawPixelGlyph(ctx, ch, cursorX, charY, scale, p.hi || p.bg);
    }
    cursorX += charW + gap;
  }
}

function drawStaticPromptBox(ctx, text, width, by, p, bh = 22) {
  const bw = 326;
  const bx = Math.round((width - bw) / 2);
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = p.bg;
  ctx.font = 'bold 12.5px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, width / 2, by + Math.round(bh * 0.68));
}

/**
 * Enlarged Top-5 Leaderboard framed inside a 2-tone monochrome pixel-art parchment scroll
 * with cylindrical rolled top/bottom bars, curled corners, and larger typography.
 */
function drawParchmentLeaderboard(ctx, width, by, bh, records, p) {
  const entries = Array.isArray(records?.entries) ? records.entries : [];
  const bw = 446;
  const bx = Math.round((width - bw) / 2);
  const rollH = 16;
  const bodyX = bx + 12;
  const bodyW = bw - 24;
  const bodyY = by + rollH - 2;
  const bodyH = bh - rollH * 2 + 4;

  // Scroll drop shadow
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bodyX + 4, by + 4, bodyW, bh);

  // Parchment sheet body with notched aged corners
  ctx.fillStyle = p.hi || p.bg;
  ctx.fillRect(bodyX, bodyY, bodyW, bodyH);
  ctx.strokeStyle = p.fg;
  ctx.lineWidth = 2;
  ctx.strokeRect(bodyX + 1, bodyY, bodyW - 2, bodyH);

  // Aged pixel notches on left/right parchment margins
  ctx.fillStyle = p.bg;
  ctx.fillRect(bodyX, bodyY + 14, 3, 4);
  ctx.fillRect(bodyX + bodyW - 3, bodyY + bodyH - 22, 3, 4);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bodyX + 2, bodyY + 14, 2, 4);
  ctx.fillRect(bodyX + bodyW - 4, bodyY + bodyH - 22, 2, 4);

  // Top & Bottom cylindrical parchment scroll rolls
  for (const rollY of [by, by + bh - rollH]) {
    ctx.fillStyle = p.fg;
    ctx.fillRect(bx, rollY, bw, rollH);
    ctx.fillStyle = p.bgMid;
    ctx.fillRect(bx + 4, rollY + 2, bw - 8, rollH - 4);
    ctx.fillStyle = p.hi || p.bg;
    ctx.fillRect(bx + 6, rollY + 3, bw - 12, 3);

    // Rolled spiral end-caps
    ctx.fillStyle = p.fg;
    ctx.fillRect(bx + 2, rollY + 2, 8, rollH - 4);
    ctx.fillRect(bx + bw - 10, rollY + 2, 8, rollH - 4);
    ctx.fillStyle = p.bg;
    ctx.fillRect(bx + 4, rollY + 4, 4, rollH - 8);
    ctx.fillRect(bx + bw - 8, rollY + 4, 4, rollH - 8);
  }

  // Etched header banner inside the top scroll roll (+10% larger typography), aligned with columns
  const col1X = bodyX + 16;
  const col2X = bodyX + 190;
  const col3X = bodyX + 286;
  const col4X = bodyX + bodyW - 16;

  ctx.fillStyle = p.fg;
  ctx.fillRect(bodyX + 6, by + 1, bodyW - 12, rollH - 2);
  ctx.fillStyle = p.bg;
  ctx.font = 'bold 12px "Courier New", Courier, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('TOP 5 LEGENDS', col1X, by + rollH - 3);
  ctx.textAlign = 'center';
  ctx.fillText('LVL', col2X, by + rollH - 3);
  ctx.fillText('LEN', col3X, by + rollH - 3);
  ctx.textAlign = 'right';
  ctx.fillText('PTS', col4X, by + rollH - 3);

  // 5 ranked rows (+10% larger font: 13.8px) spread evenly across full table width
  const rowAreaTop = bodyY + 5;
  const rowStep = Math.floor((bodyH - 8) / 5);
  ctx.fillStyle = p.fg;
  ctx.font = 'bold 13.8px "Courier New", Courier, monospace';

  for (let i = 0; i < 5; i += 1) {
    const rowY = rowAreaTop + i * rowStep + rowStep - 2;
    const e = entries[i];
    const rankText = `#${i + 1}`;
    const idText = e ? String(e.id || 'BUG01').padEnd(5, ' ').slice(0, 5) : '-----';
    const lvlText = e ? formatPad(e.level || 1, 2) : '--';
    const lenText = e ? formatPad(e.bestLength || 0, 3) : '---';
    const ptsText = e ? formatPad(e.availablePoints ?? e.walletPoints ?? 0, 5) : '-----';

    ctx.textAlign = 'left';
    ctx.fillText(`${rankText} ${idText}`, col1X, rowY);
    ctx.textAlign = 'center';
    ctx.fillText(lvlText, col2X, rowY);
    ctx.fillText(lenText, col3X, rowY);
    ctx.textAlign = 'right';
    ctx.fillText(ptsText, col4X, rowY);
  }
}

function computeSplashVerticalMetrics(height) {
  if (height >= 460) {
    return {
      bannerY: 16,
      artY: 68,
      artH: 234,
      textY: height - 178,
      promptY: height - 166,
      promptH: 24,
      lbY: height - 134,
      lbH: 112,
      versionY: height - 9,
    };
  }
  return {
    bannerY: 10,
    artY: 58,
    artH: 186,
    textY: 250,
    promptY: 256,
    promptH: 20,
    lbY: 280,
    lbH: 88,
    versionY: height - 9,
  };
}

/**
 * Minimal 2-frame 8-bit monochrome Title Splash Screen (enlarged Bug & Snake + fancy word-art + parchment Top-5).
 */
export function drawTitleSplash(ctx, width, height, state, records, p, nowMs = 0) {
  drawBackgroundGrid(ctx, width, height, p);
  const m = computeSplashVerticalMetrics(height);

  const frameIdx = Math.floor(Math.max(0, nowMs) / TITLE_ANIM_FRAME_MS) % 2;
  const titleBounds = getSharedBounds('title_shared', [
    { key: 'title', art: TITLE_ART },
    { key: 'title_f2', art: TITLE_ART_FRAME2 },
  ]);
  const artKey = frameIdx === 0 ? 'title' : 'title_f2';
  const artData = frameIdx === 0 ? TITLE_ART : TITLE_ART_FRAME2;

  drawEnlargedArtLayer(ctx, artKey, artData, width / 2, m.artY, width - 38, m.artH, p, titleBounds);
  drawFancyWordArtTitle(ctx, width, p, m.bannerY);

  drawStaticPromptBox(ctx, 'PRESS START / TAP TO PLAY', width, m.promptY, p, m.promptH);
  drawParchmentLeaderboard(ctx, width, m.lbY, m.lbH, records, p);

  ctx.fillStyle = p.mid;
  ctx.font = 'bold 11px "Courier New", Courier, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(GAME_VERSION, width - 16, m.versionY);
}

/**
 * Slow 2-frame 8-bit monochrome Game Over Splash Screen (quiet sleeping Snake <-> *BURP!* with puffed cheek).
 */
export function drawGameOverSplash(ctx, width, height, state, records, p, nowMs = 0) {
  drawBackgroundGrid(ctx, width, height, p);
  const m = computeSplashVerticalMetrics(height);

  const frameIdx = Math.floor(Math.max(0, nowMs) / GAMEOVER_ANIM_FRAME_MS) % 2;
  const gameoverBounds = getSharedBounds('gameover_shared', [
    { key: 'gameover', art: GAMEOVER_ART },
    { key: 'gameover_f2', art: GAMEOVER_ART_FRAME2 },
  ]);
  const artKey = frameIdx === 0 ? 'gameover' : 'gameover_f2';
  const artData = frameIdx === 0 ? GAMEOVER_ART : GAMEOVER_ART_FRAME2;

  drawEnlargedArtLayer(ctx, artKey, artData, width / 2, m.artY - 6, width - 38, m.artH - 12, p, gameoverBounds);
  drawStaticBanner(ctx, 'GAME OVER', width, p, m.bannerY, 34);

  const deathText = state.lastEndReason || 'GAME OVER';
  ctx.fillStyle = p.fg;
  ctx.font = 'bold 13px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(deathText, width / 2, m.textY);

  drawStaticPromptBox(ctx, 'PRESS START / TAP TO RETRY', width, m.promptY, p, m.promptH);
  drawParchmentLeaderboard(ctx, width, m.lbY, m.lbH, records, p);
}
