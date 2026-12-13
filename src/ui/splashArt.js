import { GAME_VERSION } from '../core/constants.js';
import { TITLE_ART, GAMEOVER_ART, decodeRleGrid } from './splashData.js';

// Crisp 5x7 monochrome pixel-matrix glyphs for Nokia 3310 banners (includes K!)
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
const surfaceCache = new Map();

function getDecodedArt(key, art) {
  if (!decodedCache.has(key)) {
    decodedCache.set(key, decodeRleGrid(art));
  }
  return decodedCache.get(key);
}

function getPaletteShades(p) {
  return [p.bg, p.hi || p.bg, p.bgMid, p.mid, p.fg];
}

function getCachedArtSurface(key, art, p) {
  const cacheKey = `${key}:${p.bg}:${p.fg}`;
  if (surfaceCache.has(cacheKey)) {
    return surfaceCache.get(cacheKey);
  }

  const grid = getDecodedArt(key, art);
  const shades = getPaletteShades(p);

  if (typeof document !== 'undefined') {
    const off = document.createElement('canvas');
    off.width = art.w;
    off.height = art.h;
    const octx = off.getContext('2d');
    for (let y = 0; y < art.h; y += 1) {
      for (let x = 0; x < art.w; x += 1) {
        const val = grid[y * art.w + x];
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

function drawArtLayer(ctx, key, art, dstX, dstY, scale, p) {
  const surface = getCachedArtSurface(key, art, p);
  if (surface) {
    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface, dstX, dstY, art.w * scale, art.h * scale);
    ctx.imageSmoothingEnabled = prevSmoothing;
    return;
  }

  const grid = getDecodedArt(key, art);
  const shades = getPaletteShades(p);
  for (let y = 0; y < art.h; y += 1) {
    for (let x = 0; x < art.w; x += 1) {
      const val = grid[y * art.w + x];
      if (val !== 0) {
        ctx.fillStyle = shades[val];
        ctx.fillRect(dstX + x * scale, dstY + y * scale, scale, scale);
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

  ctx.fillStyle = color;
  for (const ch of chars) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let r = 0; r < glyph.length; r += 1) {
      const row = glyph[r];
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] === '1') {
          ctx.fillRect(cursorX + c * scale, topY + r * scale, scale, scale);
        }
      }
    }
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

function drawStaticBanner(ctx, text, width, p, by = 12, bh = 30) {
  const bw = width - 100;
  const bx = Math.round((width - bw) / 2);
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 4, by + 4, bw, bh);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, bh);
  drawPixelText(ctx, text, width / 2, by + Math.round((bh - 21) / 2), 3, p.bg);
}

function drawStaticPromptBox(ctx, text, width, by, p, bh = 22) {
  const bw = 304;
  const bx = Math.round((width - bw) / 2);
  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = p.bg;
  ctx.font = 'bold 12px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, width / 2, by + Math.round(bh * 0.68));
}

function drawBottomLeaderboard(ctx, width, by, bh, records, p) {
  const entries = Array.isArray(records?.entries) ? records.entries : [];
  const bw = 316;
  const bx = Math.round((width - bw) / 2);

  ctx.fillStyle = p.shadow;
  ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = p.bg;
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = p.fg;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

  const headerH = bh >= 66 ? 13 : 11;
  const rowStep = bh >= 66 ? 11 : 9;
  const firstRowY = by + headerH + rowStep - 1;

  // Header strip (no separate ID column; name sits right beside rank)
  ctx.fillStyle = p.fg;
  ctx.fillRect(bx, by, bw, headerH);
  ctx.fillStyle = p.bg;
  ctx.font = 'bold 9.5px "Courier New", Courier, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('TOP 5 LEADERS                 LVL    LEN', bx + 12, by + headerH - 3);

  // 5 ranked rows (ranked by highest level first, then longest snake in that level)
  ctx.fillStyle = p.fg;
  ctx.font = 'bold 10px "Courier New", Courier, monospace';
  for (let i = 0; i < 5; i += 1) {
    const rowY = firstRowY + i * rowStep;
    const e = entries[i];
    if (e) {
      const idText = String(e.id || 'BUG01').padEnd(5, ' ').slice(0, 5);
      const lvlText = formatPad(e.level || 1, 2);
      const lenText = formatPad(e.bestLength || 0, 2);
      ctx.fillText(`#${i + 1} ${idText}                      ${lvlText}     ${lenText}`, bx + 12, rowY);
    } else {
      ctx.fillText(`#${i + 1} -----                      --     --`, bx + 12, rowY);
    }
  }
}

function computeSplashVerticalMetrics(height) {
  if (height >= 460) {
    return {
      bannerY: 18,
      bannerH: 34,
      artY: 82,
      textY: height - 148,
      promptY: height - 134,
      promptH: 24,
      lbY: height - 96,
      lbH: 70,
      versionY: height - 14,
    };
  }
  return {
    bannerY: 12,
    bannerH: 30,
    artY: 44,
    textY: 279,
    promptY: 285,
    promptH: 20,
    lbY: 309,
    lbH: 59,
    versionY: height - 12,
  };
}

/**
 * Static 8-bit monochrome Title Splash Screen (front-view worried Bug chased by cobra-like Snake).
 */
export function drawTitleSplash(ctx, width, height, state, records, p) {
  drawBackgroundGrid(ctx, width, height, p);
  const m = computeSplashVerticalMetrics(height);

  const artScale = 2;
  const artX = Math.round((width - TITLE_ART.w * artScale) / 2);
  drawArtLayer(ctx, 'title', TITLE_ART, artX, m.artY, artScale, p);

  drawStaticBanner(ctx, 'REVERSE SNAKE', width, p, m.bannerY, m.bannerH);

  drawStaticPromptBox(ctx, 'PRESS START / TAP TO PLAY', width, m.promptY, p, m.promptH);
  drawBottomLeaderboard(ctx, width, m.lbY, m.lbH, records, p);

  ctx.fillStyle = p.mid;
  ctx.font = 'bold 11px "Courier New", Courier, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(GAME_VERSION, width - 16, m.versionY);
}

/**
 * Static 8-bit monochrome Game Over Splash Screen (side-profile sleeping Snake with swollen belly & *BURP!*).
 */
export function drawGameOverSplash(ctx, width, height, state, records, p) {
  drawBackgroundGrid(ctx, width, height, p);
  const m = computeSplashVerticalMetrics(height);

  const artScale = 2;
  const artX = Math.round((width - GAMEOVER_ART.w * artScale) / 2);
  drawArtLayer(ctx, 'gameover', GAMEOVER_ART, artX, m.artY, artScale, p);

  drawStaticBanner(ctx, 'GAME OVER', width, p, m.bannerY, m.bannerH);

  const deathText = state.lastEndReason || 'GAME OVER';
  ctx.fillStyle = p.fg;
  ctx.font = 'bold 13px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(deathText, width / 2, m.textY);

  drawStaticPromptBox(ctx, 'PRESS START / TAP TO RETRY', width, m.promptY, p, m.promptH);
  drawBottomLeaderboard(ctx, width, m.lbY, m.lbH, records, p);
}
