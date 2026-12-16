import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  GRID_COLS,
  GRID_ROWS,
  GAME_STATUS,
  GAME_VERSION,
  INITIAL_THROW_POWER,
  DEFAULT_MAX_ACTIVE_BAITS,
  DEFAULT_STARTING_LIVES,
  BAIT_SLOWDOWN_PERCENT,
  MIN_SNAKE_TICK_MS,
  RUN_COUNTDOWN_MS,
  GAME_OVER_TIMEOUT_MS,
  SCORE_CONFIG,
  SHED_FILL_THRESHOLD,
  SHED_BAITS_PER_DROP,
  getLevelConfig,
} from '../../src/core/constants.js';
import { resolveSwipeDirection } from '../../src/core/grid.js';
import {
  renderHandIcon,
  renderHelpIcon,
  renderMusicIcon,
  renderPaletteIcon,
  renderPauseIcon,
  renderSoundIcon,
} from '../../src/ui/assets/bezelIcons.js';
import { isMobileLayout } from '../../src/ui/graphics/layout.js';

describe('v2.4 Mobile-First Grid, Swipe Controls & Responsive Modes', () => {
  it('uses taller 25x25 stage grid and resolves swipe gestures accurately', () => {
    expect(GRID_COLS).toBe(25);
    expect(GRID_ROWS).toBe(25);

    expect(resolveSwipeDirection(8, 10, 16)).toBeNull();
    expect(resolveSwipeDirection(24, 5, 16)).toBe('RIGHT');
    expect(resolveSwipeDirection(-22, 10, 16)).toBe('LEFT');
    expect(resolveSwipeDirection(4, -18, 16)).toBe('UP');
    expect(resolveSwipeDirection(-6, 30, 16)).toBe('DOWN');
  });

  it('classifies mobile vs desktop layout cleanly for adaptive HUD/controls', () => {
    expect(isMobileLayout({ hasCoarsePointer: true, maxTouchPoints: 5, viewportWidth: 390 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 5, viewportWidth: 780 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 0, viewportWidth: 640 })).toBe(true);
    expect(isMobileLayout({ hasCoarsePointer: false, maxTouchPoints: 0, viewportWidth: 1440 })).toBe(false);
  });
});


describe('v2.6 Bezel Pixel Icons & Goal Removal', () => {
  it('renders crisp monochrome SVG icons for palette, sound, music, and help', () => {
    expect(renderPaletteIcon('classic')).toContain('#C7F0D8');
    expect(renderPaletteIcon('backlight')).toContain('#9BBC0F');
    expect(renderSoundIcon(false)).toContain('shape-rendering="crispEdges"');
    expect(renderSoundIcon(true)).toContain('<svg');
    expect(renderMusicIcon(false)).toContain('<svg');
    expect(renderMusicIcon(true)).toContain('<svg');
    expect(renderHelpIcon()).toContain('<svg');
    expect(renderHandIcon('right')).toContain('<svg');
    expect(renderHandIcon('right')).not.toContain('scale(-1 1)');
    expect(renderHandIcon('left')).toContain('scale(-1 1)');
    expect(renderPauseIcon(false)).toContain('<svg');
    expect(renderPauseIcon(true)).toContain('<svg');
  });
});
