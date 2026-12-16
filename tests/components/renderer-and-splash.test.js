// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GAME_STATUS } from '../../src/core/constants.js';
import { createGameState, startStage } from '../../src/core/engine.js';
import { NokiaRenderer, PALETTES, TILE_PX } from '../../src/ui/graphics/renderer.js';
import {
  TITLE_ANIM_FRAME_MS,
  GAMEOVER_ANIM_FRAME_MS,
  drawTitleSplash,
  drawGameOverSplash,
} from '../../src/ui/graphics/splashArt.js';

function createMockCanvas2dContext() {
  const calls = {
    fillText: [],
    drawImage: [],
    fillRect: 0,
    strokeRect: 0,
    arc: 0,
  };
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn(),
    fillRect: vi.fn(() => {
      calls.fillRect += 1;
    }),
    strokeRect: vi.fn(() => {
      calls.strokeRect += 1;
    }),
    arc: vi.fn(() => {
      calls.arc += 1;
    }),
    fillText: vi.fn((text, x, y) => {
      calls.fillText.push({ text: String(text), x, y });
    }),
    drawImage: vi.fn((img, x, y, w, h) => {
      calls.drawImage.push({ img, x, y, w, h });
    }),
  };
  return { ctx, calls };
}

describe('NokiaRenderer & SplashArt Component Tests', () => {
  let canvas;
  let mock;

  beforeEach(() => {
    mock = createMockCanvas2dContext();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => mock.ctx);
    canvas = document.createElement('canvas');
  });

  it('renders TITLE splash and switches between Frame 1 and Frame 2 at TITLE_ANIM_FRAME_MS', () => {
    const renderer = new NokiaRenderer(canvas, 'classic');
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.status = GAME_STATUS.TITLE;

    const records = {
      entries: [{ id: 'ACE01', level: 4, bestLength: 42, availablePoints: 1200 }],
    };

    renderer.render(state, 0, { records });
    expect(canvas.width).toBe(state.cols * TILE_PX);
    expect(canvas.height).toBe(state.rows * TILE_PX);
    expect(mock.calls.fillText.some((c) => c.text.includes('PRESS START'))).toBe(true);
    expect(mock.calls.fillText.some((c) => c.text.includes('TOP 5 LEGENDS'))).toBe(true);
    expect(mock.calls.fillText.some((c) => c.text.includes('#1 ACE01'))).toBe(true);

    // Frame 0 vs Frame 1 should draw different offscreen image surfaces
    const firstSurface = mock.calls.drawImage[0]?.img;
    mock.calls.drawImage.length = 0;
    drawTitleSplash(mock.ctx, 500, 500, state, records, PALETTES.classic, TITLE_ANIM_FRAME_MS);
    const secondSurface = mock.calls.drawImage[0]?.img;
    expect(firstSurface).toBeDefined();
    expect(secondSurface).toBeDefined();
    expect(firstSurface).not.toBe(secondSurface);
  });

  it('renders GAME_OVER splash with slower GAMEOVER_ANIM_FRAME_MS (2600ms) and death reason', () => {
    expect(GAMEOVER_ANIM_FRAME_MS).toBe(2600);
    const renderer = new NokiaRenderer(canvas, 'backlight');
    const state = createGameState();
    startStage(state, 3, { resetScore: true, countdown: false });
    state.status = GAME_STATUS.GAME_OVER;
    state.lastEndReason = 'GNOM GNOM, the snake enjoyed YOU!';

    renderer.render(state, 0, { records: { entries: [] } });
    expect(mock.calls.fillText.some((c) => c.text.includes('GNOM GNOM'))).toBe(true);
    const f1Surface = mock.calls.drawImage[0]?.img;

    mock.calls.drawImage.length = 0;
    drawGameOverSplash(
      mock.ctx,
      500,
      390,
      state,
      { entries: [] },
      PALETTES.backlight,
      GAMEOVER_ANIM_FRAME_MS
    );
    const f2Surface = mock.calls.drawImage[0]?.img;
    expect(f1Surface).toBeDefined();
    expect(f2Surface).toBeDefined();
    expect(f1Surface).not.toBe(f2Surface);
  });

  it('renders PAUSED blank screen vs snapshotOnly board, plus Level 10 closed borders, hazards & countdown', () => {
    const renderer = new NokiaRenderer(canvas, 'classic');
    const state = createGameState();
    startStage(state, 10, { resetScore: true, countdown: true });
    state.shedScales.add('5,5');
    state.droppedBaits.push({ x: 8, y: 8, createdAt: 0 });
    state.ammoPickups.push({ x: 10, y: 10 });
    state.throwEffects.push({
      path: [
        { x: 12, y: 12 },
        { x: 14, y: 12 },
      ],
      createdAt: 900,
      bounced: false,
    });

    // Playing with countdown overlay
    renderer.render(state, 1000, {});
    expect(mock.calls.fillText.some((c) => c.text === '3')).toBe(true);
    expect(mock.calls.strokeRect).toBeGreaterThan(0); // closed arena border

    // Playing with GO! banner
    state.countdownRemainingMs = 0;
    state.goBannerMs = 400;
    mock.calls.fillText.length = 0;
    renderer.render(state, 1500, {});
    expect(mock.calls.fillText.some((c) => c.text === 'GO! EVADE!')).toBe(true);

    // Paused without snapshotOnly clears screen only (1 fillRect)
    state.status = GAME_STATUS.PAUSED;
    mock.calls.fillRect = 0;
    renderer.render(state, 1600, {});
    expect(mock.calls.fillRect).toBe(1);

    // Paused with snapshotOnly draws full board snapshot (many fillRects)
    mock.calls.fillRect = 0;
    renderer.render(state, 1600, { snapshotOnly: true });
    expect(mock.calls.fillRect).toBeGreaterThan(10);

    renderer.setPalette('backlight');
    expect(renderer.palette.name).toBe('Mint Backlight');
  });
});
