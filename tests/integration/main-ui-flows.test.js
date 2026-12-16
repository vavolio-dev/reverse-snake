// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function createStub2dCtx() {
  return {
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
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
  };
}

describe('Main UI Controller Integration Flows (jsdom)', () => {
  beforeAll(async () => {
    const htmlPath = path.resolve(process.cwd(), 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    document.body.className = 'theme-classic';
    document.body.innerHTML = bodyMatch ? bodyMatch[1] : '';

    HTMLCanvasElement.prototype.getContext = vi.fn(() => createStub2dCtx());
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,AA==');

    global.requestAnimationFrame = vi.fn(() => 1);
    global.cancelAnimationFrame = vi.fn();
    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ entries: [] }),
    }));

    await import('../../src/main.js');
    // Allow dynamic import('./debug.js') in DEV mode to settle
    await new Promise((r) => setTimeout(r, 30));
  });

  it('initializes in TITLE state and toggles palette, handedness, and help overlay', () => {
    expect(window.__GAME_DEBUG__).toBeDefined();
    expect(window.__GAME_DEBUG__.getState().status).toBe('TITLE');

    const paletteBtn = document.getElementById('btn-palette');
    paletteBtn.click();
    expect(document.body.classList.contains('theme-backlight')).toBe(true);
    paletteBtn.click();
    expect(document.body.classList.contains('theme-classic')).toBe(true);

    const handBtn = document.getElementById('btn-handedness');
    handBtn.click();
    expect(document.body.classList.contains('handed-left')).toBe(true);
    handBtn.click();
    expect(document.body.classList.contains('handed-right')).toBe(true);

    const helpOverlay = document.getElementById('overlay-help');
    expect(helpOverlay.classList.contains('hidden')).toBe(true);
    document.getElementById('btn-help').click();
    expect(helpOverlay.classList.contains('hidden')).toBe(false);
    document.getElementById('btn-help-close').click();
    expect(helpOverlay.classList.contains('hidden')).toBe(true);
  });

  it('transitions STAGE_CLEAR -> SHOP -> purchase upgrade -> Level 2 PLAYING and syncs HUD', () => {
    window.__GAME_DEBUG__.setState({
      status: 'STAGE_CLEAR',
      level: 1,
      walletPoints: 2000,
      bankedScore: 2000,
      totalScore: 2000,
      lastClearSummary: {
        lureScore: 100,
        lengthScore: 200,
        levelBonus: 250,
        totalClearPoints: 550,
        finalLength: 20,
      },
    });

    const clearOverlay = document.getElementById('overlay-clear');
    expect(clearOverlay.classList.contains('hidden')).toBe(false);

    // Proceed to Shop
    document.getElementById('btn-next-level').click();
    const shopOverlay = document.getElementById('overlay-shop');
    expect(shopOverlay.classList.contains('hidden')).toBe(false);
    expect(window.__GAME_DEBUG__.getState().status).toBe('SHOP');

    // Buy first item (MAX AMMO = 900 PTS)
    document.getElementById('btn-shop-buy').click();
    expect(window.__GAME_DEBUG__.getState().walletPoints).toBe(1100);
    expect(document.getElementById('shop-wallet').textContent).toContain('01100');
    expect(document.getElementById('hud-score').textContent).toBe('01100');

    // Next stage -> Level 2 PLAYING
    document.getElementById('btn-shop-next').click();
    expect(shopOverlay.classList.contains('hidden')).toBe(true);
    expect(window.__GAME_DEBUG__.getState().status).toBe('PLAYING');
    expect(window.__GAME_DEBUG__.getState().level).toBe(2);
    expect(document.getElementById('hud-level').textContent).toBe('LVL 02');
  });

  it('toggles opaque PAUSE overlay via P key and resumes via Resume button', () => {
    window.__GAME_DEBUG__.setState({ status: 'PLAYING', countdownRemainingMs: 0 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP' }));
    expect(window.__GAME_DEBUG__.getState().status).toBe('PAUSED');
    expect(document.getElementById('overlay-pause').classList.contains('hidden')).toBe(false);

    document.getElementById('btn-resume').click();
    expect(window.__GAME_DEBUG__.getState().status).toBe('PLAYING');
    expect(document.getElementById('overlay-pause').classList.contains('hidden')).toBe(true);
  });

  it('toggles sound and music mute buttons and restarts from PAUSED overlay', () => {
    const soundBtn = document.getElementById('btn-sound');
    const musicBtn = document.getElementById('btn-music');

    const initialSoundHtml = soundBtn.innerHTML;
    soundBtn.click();
    expect(soundBtn.innerHTML).not.toBe(initialSoundHtml);
    soundBtn.click();
    expect(soundBtn.innerHTML).toBe(initialSoundHtml);

    const initialMusicHtml = musicBtn.innerHTML;
    musicBtn.click();
    expect(musicBtn.innerHTML).not.toBe(initialMusicHtml);
    musicBtn.click();
    expect(musicBtn.innerHTML).toBe(initialMusicHtml);

    window.__GAME_DEBUG__.setState({ status: 'PAUSED', level: 4 });
    document.getElementById('btn-restart-pause').click();
    expect(window.__GAME_DEBUG__.getState().status).toBe('PLAYING');
    expect(window.__GAME_DEBUG__.getState().level).toBe(1);
  });

  it('steers via keyboard and throws bait via #btn-drop-main when snake is inside lure radius', () => {
    window.__GAME_DEBUG__.setState({
      status: 'PLAYING',
      countdownRemainingMs: 0,
      bug: {
        x: 10,
        y: 10,
        dir: 'RIGHT',
        inputQueue: [],
        ammo: 2,
        lureRadius: 4,
        throwPower: 2,
      },
      snake: {
        segments: [
          { x: 12, y: 10 },
          { x: 13, y: 10 },
          { x: 14, y: 10 },
        ],
        dir: 'LEFT',
        pendingGrowth: 0,
      },
      droppedBaits: [],
    });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp' }));
    const afterTurn = window.__GAME_DEBUG__.getState().bug;
    expect(afterTurn.inputQueue[0]).toBe('UP');

    const dropBtn = document.getElementById('btn-drop-main');
    expect(dropBtn.disabled).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    expect(window.__GAME_DEBUG__.getState().bug.ammo).toBe(1);
    expect(window.__GAME_DEBUG__.getState().droppedBaits.length).toBe(1);
  });
});
