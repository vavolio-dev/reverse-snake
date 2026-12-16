import { GAME_STATUS } from '../../core/constants.js';
import { isSnakeInLureRadius } from '../../core/engine.js';
import { drawTitleSplash, drawGameOverSplash } from './splashArt.js';

export const PALETTES = {
  classic: {
    name: '3310 Olive',
    bg: '#9BBC0F',
    hi: '#BADB2F',
    bgMid: '#789C12',
    grid: 'rgba(15, 56, 15, 0.08)',
    shadow: 'rgba(15, 56, 15, 0.16)',
    mid: '#306230',
    fg: '#0F380F',
  },
  backlight: {
    name: 'Mint Backlight',
    bg: '#C7F0D8',
    hi: '#E3FAEC',
    bgMid: '#98CEB0',
    grid: 'rgba(26, 43, 26, 0.08)',
    shadow: 'rgba(26, 43, 26, 0.15)',
    mid: '#355E3B',
    fg: '#1A2B1A',
  },
};

export const TILE_PX = 20;

function interpCoord(prev, curr, t) {
  const diff = curr - prev;
  if (Math.abs(diff) <= 1) {
    return prev + diff * t;
  }
  return curr;
}

export class NokiaRenderer {
  constructor(canvas, paletteKey = 'classic') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.palette = PALETTES[paletteKey] || PALETTES.classic;
  }

  setPalette(paletteKey) {
    this.palette = PALETTES[paletteKey] || PALETTES.classic;
  }

  render(state, nowMs = 0, extra = {}) {
    const { cols, rows } = state;
    const width = cols * TILE_PX;
    const height = rows * TILE_PX;

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    const ctx = this.ctx;
    const p = this.palette;

    if (state.status === GAME_STATUS.TITLE) {
      drawTitleSplash(ctx, width, height, state, extra.records, p, nowMs);
      return;
    }

    if (state.status === GAME_STATUS.GAME_OVER && !extra.snapshotOnly) {
      drawGameOverSplash(ctx, width, height, state, extra.records, p, nowMs);
      return;
    }

    if (state.status === GAME_STATUS.PAUSED && !extra.snapshotOnly) {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, width, height);
      return;
    }

    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < cols; x += 1) {
      const px = x * TILE_PX + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
    }
    for (let y = 1; y < rows; y += 1) {
      const py = y * TILE_PX + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
    }
    ctx.stroke();

    this.drawWalls(ctx, state, p);
    if (state.levelConfig?.closedEdges) {
      this.drawClosedArenaBorder(ctx, width, height, p);
    }
    this.drawShedScales(ctx, state, p);

    const inLure = isSnakeInLureRadius(state);
    if (state.bug.ammo > 0 || inLure) {
      this.drawLureRadius(ctx, state, p, nowMs);
    }

    this.drawAmmoPickups(ctx, state, p, nowMs);
    this.drawThrowEffects(ctx, state, p);
    this.drawDroppedBaits(ctx, state, p, nowMs);
    this.drawSnake(ctx, state, p, nowMs);
    this.drawBug(ctx, state, p, nowMs);

    if (state.status === GAME_STATUS.PLAYING && state.countdownRemainingMs > 0) {
      this.drawCountdownOverlay(ctx, width, height, state, p);
    } else if (state.goBannerMs > 0 && state.status === GAME_STATUS.PLAYING) {
      this.drawGoBanner(ctx, width, p);
    }
  }

  wrapCountdownLines(ctx, text, maxWidth) {
    const words = String(text).split(' ');
    const lines = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  drawCountdownOverlay(ctx, width, height, state, p) {
    const sec = Math.max(1, Math.ceil(state.countdownRemainingMs / 1000));
    const isRetry = state.retryBannerMs > 0 || Boolean(state.retryReason);
    const reasonText = isRetry ? state.retryReason || state.lastEndReason || '' : '';
    const bw = isRetry ? 412 : 148;

    ctx.font = 'bold 12px "Courier New", Courier, monospace';
    const lines = reasonText ? this.wrapCountdownLines(ctx, reasonText, bw - 24) : [];
    const bh = lines.length > 0 ? 104 + lines.length * 15 : 86;
    const bx = Math.round((width - bw) / 2);
    const by = Math.round((height - bh) / 2);

    ctx.fillStyle = p.shadow;
    ctx.fillRect(bx + 3, by + 3, bw, bh);
    ctx.fillStyle = p.bg;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = p.fg;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

    // Header bar
    ctx.fillStyle = p.fg;
    ctx.fillRect(bx, by, bw, 22);
    ctx.fillStyle = p.bg;
    ctx.font = 'bold 12px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    const label = isRetry ? `OUCH! RETRY ♥×${state.lives}` : 'GET READY!';
    ctx.fillText(label, width / 2, by + 15);

    if (lines.length > 0) {
      ctx.fillStyle = p.fg;
      ctx.font = 'bold 12px "Courier New", Courier, monospace';
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, by + 40 + idx * 15);
      });
      ctx.font = 'bold 42px "Courier New", Courier, monospace';
      ctx.fillText(String(sec), width / 2, by + 84 + lines.length * 15);
    } else {
      ctx.fillStyle = p.fg;
      ctx.font = 'bold 42px "Courier New", Courier, monospace';
      ctx.fillText(String(sec), width / 2, by + 68);
    }
  }

  drawGoBanner(ctx, width, p) {
    const bw = 136;
    const bh = 24;
    const bx = Math.round((width - bw) / 2);
    const by = 8;

    ctx.fillStyle = p.shadow;
    ctx.fillRect(bx + 2, by + 2, bw, bh);
    ctx.fillStyle = p.fg;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = p.bg;
    ctx.font = 'bold 13px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GO! EVADE!', width / 2, by + 16);
  }

  drawClosedArenaBorder(ctx, width, height, p) {
    ctx.fillStyle = p.fg;
    // Solid 4px Nokia outer frame showing non-wrapping closed edges
    ctx.fillRect(0, 0, width, 4);
    ctx.fillRect(0, height - 4, width, 4);
    ctx.fillRect(0, 0, 4, height);
    ctx.fillRect(width - 4, 0, 4, height);

    // Subtle 1px inner border accent + corner blocks
    ctx.fillStyle = p.mid;
    ctx.fillRect(4, 4, width - 8, 1);
    ctx.fillRect(4, height - 5, width - 8, 1);
    ctx.fillRect(4, 4, 1, height - 8);
    ctx.fillRect(width - 5, 4, 1, height - 8);

    ctx.fillStyle = p.fg;
    ctx.fillRect(0, 0, 7, 7);
    ctx.fillRect(width - 7, 0, 7, 7);
    ctx.fillRect(0, height - 7, 7, 7);
    ctx.fillRect(width - 7, height - 7, 7, 7);
  }

  drawWalls(ctx, state, p) {
    for (const key of state.walls) {
      const [wx, wy] = key.split(',').map(Number);
      const x = wx * TILE_PX;
      const y = wy * TILE_PX;

      ctx.fillStyle = p.shadow;
      ctx.fillRect(x + 2, y + 2, TILE_PX - 2, TILE_PX - 2);

      ctx.fillStyle = p.fg;
      ctx.fillRect(x + 1, y + 1, TILE_PX - 2, TILE_PX - 2);

      ctx.fillStyle = p.bg;
      ctx.fillRect(x + 4, y + 4, 4, 4);
      ctx.fillRect(x + 12, y + 12, 4, 4);
      ctx.fillStyle = p.mid;
      ctx.fillRect(x + 12, y + 4, 4, 4);
      ctx.fillRect(x + 4, y + 12, 4, 4);
    }
  }

  drawShedScales(ctx, state, p) {
    if (!state.shedScales || state.shedScales.size === 0) return;
    for (const key of state.shedScales) {
      const [sx, sy] = key.split(',').map(Number);
      const x = sx * TILE_PX;
      const y = sy * TILE_PX;

      ctx.fillStyle = p.shadow;
      ctx.fillRect(x + 3, y + 3, TILE_PX - 4, TILE_PX - 4);

      // Thick hollow border distinct from solid checkered walls
      ctx.fillStyle = p.fg;
      ctx.fillRect(x + 2, y + 2, TILE_PX - 4, TILE_PX - 4);

      ctx.fillStyle = p.bg;
      ctx.fillRect(x + 5, y + 5, TILE_PX - 10, TILE_PX - 10);

      // Inner core scale dot
      ctx.fillStyle = p.mid;
      ctx.fillRect(x + 8, y + 8, 4, 4);
    }
  }

  drawLureRadius(ctx, state, p, nowMs) {
    const r = state.bug.lureRadius ?? state.levelConfig.lureRadius;
    const inLure = isSnakeInLureRadius(state);
    const pulse = inLure && Math.floor(nowMs / 160) % 2 === 0;
    const bx = state.bug.x;
    const by = state.bug.y;
    const { cols, rows } = state;

    ctx.fillStyle = inLure ? p.fg : p.mid;

    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;

        const rawX = bx + dx;
        const rawY = by + dy;
        if (state.levelConfig?.closedEdges && (rawX < 0 || rawX >= cols || rawY < 0 || rawY >= rows)) {
          continue;
        }
        const tx = ((rawX % cols) + cols) % cols;
        const ty = ((rawY % rows) + rows) % rows;
        const px = tx * TILE_PX;
        const py = ty * TILE_PX;

        const isCorner = Math.abs(dx) === r && Math.abs(dy) === r;
        const dotSize = inLure ? (pulse ? 4 : 3) : 2;

        if (dy === -r) {
          ctx.fillRect(px + 4, py + 1, dotSize, dotSize);
          ctx.fillRect(px + 12, py + 1, dotSize, dotSize);
        }
        if (dy === r) {
          ctx.fillRect(px + 4, py + TILE_PX - dotSize - 1, dotSize, dotSize);
          ctx.fillRect(px + 12, py + TILE_PX - dotSize - 1, dotSize, dotSize);
        }
        if (dx === -r) {
          ctx.fillRect(px + 1, py + 4, dotSize, dotSize);
          ctx.fillRect(px + 1, py + 12, dotSize, dotSize);
        }
        if (dx === r) {
          ctx.fillRect(px + TILE_PX - dotSize - 1, py + 4, dotSize, dotSize);
          ctx.fillRect(px + TILE_PX - dotSize - 1, py + 12, dotSize, dotSize);
        }

        if (isCorner && inLure) {
          ctx.fillRect(px + (dx < 0 ? 1 : TILE_PX - 5), py + (dy < 0 ? 1 : TILE_PX - 5), 4, 4);
        }
      }
    }
  }

  drawAmmoPickups(ctx, state, p, nowMs) {
    const blinkPhase = Math.floor(nowMs / 280) % 2;
    for (const pickup of state.ammoPickups) {
      const cx = pickup.x * TILE_PX;
      const cy = pickup.y * TILE_PX;

      ctx.fillStyle = p.fg;
      if (blinkPhase === 0) {
        ctx.fillRect(cx + 8, cy + 4, 4, 12);
        ctx.fillRect(cx + 4, cy + 8, 12, 4);
        ctx.fillStyle = p.bg;
        ctx.fillRect(cx + 9, cy + 9, 2, 2);
      } else {
        ctx.fillRect(cx + 8, cy + 5, 4, 10);
        ctx.fillRect(cx + 5, cy + 8, 10, 4);
        ctx.fillRect(cx + 6, cy + 6, 8, 8);
        ctx.fillStyle = p.bg;
        ctx.fillRect(cx + 8, cy + 8, 4, 4);
      }
    }
  }

  drawThrowEffects(ctx, state, p) {
    if (!state.throwEffects || !state.throwEffects.length) return;
    for (const eff of state.throwEffects) {
      const age = state.elapsedMs - eff.createdAt;
      if (age >= 420) continue;
      ctx.fillStyle = eff.bounced ? p.fg : p.mid;
      for (let i = 1; i < eff.path.length; i += 1) {
        const pt = eff.path[i];
        const cx = pt.x * TILE_PX + 8;
        const cy = pt.y * TILE_PX + 8;
        ctx.fillRect(cx, cy, 4, 4);
      }
    }
  }

  drawDroppedBaits(ctx, state, p, nowMs) {
    const pulse = Math.floor(nowMs / 140) % 2;
    for (const bait of state.droppedBaits) {
      const x = bait.x * TILE_PX;
      const y = bait.y * TILE_PX;
      const pad = pulse === 0 ? 3 : 2;
      const size = TILE_PX - pad * 2;

      ctx.fillStyle = p.shadow;
      ctx.fillRect(x + pad + 2, y + pad + 2, size, size);

      ctx.fillStyle = p.fg;
      ctx.fillRect(x + pad, y + pad, size, size);

      ctx.fillStyle = p.bg;
      ctx.fillRect(x + 6, y + 6, 3, 3);
      ctx.fillRect(x + 11, y + 11, 3, 3);
      if (pulse === 0) {
        ctx.fillRect(x + 11, y + 6, 3, 3);
      }
    }
  }

  drawSnake(ctx, state, p, nowMs) {
    const segs = state.snake.segments;
    if (!segs.length) return;

    const prevSegs = state.snake.prevSegments || segs;
    const isPlaying = state.status === 'PLAYING';
    const t = isPlaying
      ? Math.min(1, state.snake.moveAccumMs / Math.max(1, state.snake.currentTickMs))
      : 1;

    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const curr = segs[i];
      const prev = prevSegs[i] || curr;
      const gx = interpCoord(prev.x, curr.x, t);
      const gy = interpCoord(prev.y, curr.y, t);
      const px = Math.round(gx * TILE_PX);
      const py = Math.round(gy * TILE_PX);

      if (i === 0) {
        const isDizzy = state.snake.slowdownRemainingMs > 0;
        this.drawSnakeHead(ctx, px, py, state.snake.dir, state.snake.isFrenzy, isDizzy, p, nowMs);
      } else if (i === segs.length - 1) {
        ctx.fillStyle = p.shadow;
        ctx.fillRect(px + 6, py + 6, 10, 10);
        ctx.fillStyle = p.mid;
        ctx.fillRect(px + 5, py + 5, 10, 10);
        ctx.fillStyle = p.fg;
        ctx.fillRect(px + 7, py + 7, 6, 6);
      } else {
        ctx.fillStyle = p.shadow;
        ctx.fillRect(px + 3, py + 3, 16, 16);
        ctx.fillStyle = p.fg;
        ctx.fillRect(px + 2, py + 2, 16, 16);
        ctx.fillStyle = i % 2 === 0 ? p.bgMid : p.mid;
        ctx.fillRect(px + 6, py + 6, 4, 4);
        ctx.fillRect(px + 10, py + 10, 4, 4);
      }
    }
  }

  drawSnakeHead(ctx, px, py, dir, isFrenzy, isDizzy, p, nowMs) {
    const invertHead = isDizzy && Math.floor(nowMs / 140) % 2 === 0;
    const headBg = invertHead ? p.bg : p.fg;
    const eyeFill = invertHead ? p.fg : p.bg;

    ctx.fillStyle = p.shadow;
    ctx.fillRect(px + 2, py + 2, 18, 18);

    ctx.fillStyle = headBg;
    ctx.fillRect(px + 1, py + 1, 18, 18);
    if (invertHead) {
      ctx.strokeStyle = p.fg;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, 16, 16);
    }

    const tongueOut = isFrenzy ? Math.floor(nowMs / 100) % 2 === 0 : Math.floor(nowMs / 320) % 3 === 0;
    ctx.fillStyle = eyeFill;

    if (dir === 'RIGHT') {
      ctx.fillRect(px + 11, py + 4, 4, 4);
      ctx.fillRect(px + 11, py + 12, 4, 4);
      if (isFrenzy) {
        ctx.fillStyle = headBg;
        ctx.fillRect(px + 13, py + 5, 2, 2);
        ctx.fillRect(px + 13, py + 13, 2, 2);
      }
      if (tongueOut) {
        ctx.fillStyle = p.fg;
        ctx.fillRect(px + 19, py + 9, 4, 2);
      }
    } else if (dir === 'LEFT') {
      ctx.fillRect(px + 5, py + 4, 4, 4);
      ctx.fillRect(px + 5, py + 12, 4, 4);
      if (isFrenzy) {
        ctx.fillStyle = headBg;
        ctx.fillRect(px + 5, py + 5, 2, 2);
        ctx.fillRect(px + 5, py + 13, 2, 2);
      }
      if (tongueOut) {
        ctx.fillStyle = p.fg;
        ctx.fillRect(px - 3, py + 9, 4, 2);
      }
    } else if (dir === 'UP') {
      ctx.fillRect(px + 4, py + 5, 4, 4);
      ctx.fillRect(px + 12, py + 5, 4, 4);
      if (isFrenzy) {
        ctx.fillStyle = headBg;
        ctx.fillRect(px + 5, py + 5, 2, 2);
        ctx.fillRect(px + 13, py + 5, 2, 2);
      }
      if (tongueOut) {
        ctx.fillStyle = p.fg;
        ctx.fillRect(px + 9, py - 3, 2, 4);
      }
    } else {
      ctx.fillRect(px + 4, py + 11, 4, 4);
      ctx.fillRect(px + 12, py + 11, 4, 4);
      if (isFrenzy) {
        ctx.fillStyle = headBg;
        ctx.fillRect(px + 5, py + 13, 2, 2);
        ctx.fillRect(px + 13, py + 13, 2, 2);
      }
      if (tongueOut) {
        ctx.fillStyle = p.fg;
        ctx.fillRect(px + 9, py + 19, 2, 4);
      }
    }

    if (isDizzy && Math.floor(nowMs / 180) % 2 === 0) {
      this.drawDizzyQuestionMark(ctx, px + 5, py >= 12 ? py - 11 : py + 21, p);
    }
  }

  drawDizzyQuestionMark(ctx, qx, qy, p) {
    // 10x10 Nokia pixel badge with '?'
    ctx.fillStyle = p.bg;
    ctx.fillRect(qx - 1, qy - 1, 12, 12);
    ctx.fillStyle = p.fg;
    ctx.fillRect(qx + 2, qy, 6, 2);
    ctx.fillRect(qx + 6, qy + 2, 2, 2);
    ctx.fillRect(qx + 4, qy + 4, 2, 2);
    ctx.fillRect(qx + 4, qy + 8, 2, 2);
  }

  drawBug(ctx, state, p, nowMs) {
    const bug = state.bug;
    const isPlaying = state.status === 'PLAYING';
    const t = isPlaying
      ? Math.min(1, bug.moveAccumMs / Math.max(1, bug.tickMs))
      : 1;

    const gx = interpCoord(bug.prevX, bug.x, t);
    const gy = interpCoord(bug.prevY, bug.y, t);
    const px = Math.round(gx * TILE_PX);
    const py = Math.round(gy * TILE_PX);

    const legStep = Math.floor(nowMs / 110) % 2;

    ctx.save();
    ctx.translate(px + TILE_PX / 2, py + TILE_PX / 2);
    const angles = { UP: 0, RIGHT: Math.PI / 2, DOWN: Math.PI, LEFT: -Math.PI / 2 };
    ctx.rotate(angles[bug.dir] || 0);

    ctx.fillStyle = p.shadow;
    ctx.fillRect(-4, -4, 10, 11);

    ctx.fillStyle = p.fg;
    ctx.fillRect(-5, -4, 10, 10);
    ctx.fillRect(-3, -7, 6, 3);
    ctx.fillRect(-4, -9, 2, 2);
    ctx.fillRect(2, -9, 2, 2);

    const dy = legStep === 0 ? 0 : 1;
    ctx.fillRect(-8, -3 + dy, 3, 2);
    ctx.fillRect(-8, 1 - dy, 3, 2);
    ctx.fillRect(-8, 4 + dy, 3, 2);
    ctx.fillRect(5, -3 - dy, 3, 2);
    ctx.fillRect(5, 1 + dy, 3, 2);
    ctx.fillRect(5, 4 - dy, 3, 2);

    ctx.fillStyle = p.bg;
    ctx.fillRect(-1, -2, 2, 7);

    ctx.restore();
  }
}
