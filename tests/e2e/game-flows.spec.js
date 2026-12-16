import { test, expect } from '@playwright/test';

test.describe('Reverse Snake CLI E2E Flows', () => {
  test('Desktop: Title -> Help -> Countdown fast-forward -> Shop upgrade -> Level 2 -> Game Over (zero console errors)', async ({
    page,
  }) => {
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route('**/*.supabase.co/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    );
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__GAME_DEBUG__));

    const initial = await page.evaluate(() => window.__GAME_DEBUG__.getState());
    expect(initial.status).toBe('TITLE');

    // Start game -> First-launch Help modal
    await page.click('#game-canvas');
    await expect(page.locator('#overlay-help')).toBeVisible();
    await page.click('#btn-help-close');

    // Fast-forward 3s countdown deterministically via debug hook
    await page.evaluate(() => {
      window.__GAME_DEBUG__.fastForward(3.2);
    });
    const playing = await page.evaluate(() => window.__GAME_DEBUG__.getState());
    expect(playing.status).toBe('PLAYING');
    expect(playing.countdownRemainingMs).toBe(0);

    // Jump to STAGE_CLEAR -> open Shop -> buy MAX AMMO -> Next Stage (Level 2)
    await page.evaluate(() => {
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
    });

    await expect(page.locator('#overlay-clear')).toBeVisible();
    await page.click('#btn-next-level');
    await expect(page.locator('#overlay-shop')).toBeVisible();

    await page.click('#btn-shop-buy');
    await expect(page.locator('#shop-wallet')).toContainText('01100');

    await page.click('#btn-shop-next');
    await expect(page.locator('#overlay-shop')).toBeHidden();
    await expect(page.locator('#hud-level')).toHaveText('LVL 02');

    // Jump to GAME_OVER and verify clean render
    await page.evaluate(() => {
      window.__GAME_DEBUG__.setState({
        status: 'GAME_OVER',
        lastEndReason: 'GNOM GNOM, the snake enjoyed YOU!',
      });
    });
    const over = await page.evaluate(() => window.__GAME_DEBUG__.getState());
    expect(over.status).toBe('GAME_OVER');

    expect(errors).toEqual([]);
  });

  test('Mobile viewport: adaptive mobile-mode, handedness toggle, and zero horizontal overflow', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.route('**/*.supabase.co/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    );
    await page.goto('/');
    await page.waitForFunction(() => Boolean(window.__GAME_DEBUG__));

    const isMobile = await page.evaluate(() => document.body.classList.contains('mode-mobile'));
    expect(isMobile).toBe(true);

    // Toggle handedness
    await page.click('#btn-handedness');
    await expect(page.locator('body')).toHaveClass(/handed-left/);
    await page.click('#btn-handedness');
    await expect(page.locator('body')).toHaveClass(/handed-right/);

    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    );
    expect(noOverflow).toBe(true);
    expect(errors).toEqual([]);

    await context.close();
  });
});
