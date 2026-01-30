import { test, expect } from '@playwright/test';

test.describe('Suite B: Business Logic - Scoring & Timers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('TC-B01: Total Losing Time should increment only when in Losing mode', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const timer = page.getByTestId('total-losing-time');

    // Initially 0s
    await expect(timer).toHaveText('0s');

    // Stay in Draw mode for 2 seconds
    await page.waitForTimeout(2000);
    await expect(timer).toHaveText('0s');

    // Go to Winning mode for 2 seconds
    await slider.fill('50');
    await page.waitForTimeout(2000);
    await expect(timer).toHaveText('0s');

    // Go to Losing mode
    await slider.fill('-50');

    // Wait for timer to increment (at least 1s)
    await expect(async () => {
      const text = await timer.innerText();
      const seconds = parseInt(text);
      expect(seconds).toBeGreaterThan(0);
    }).toPass({ timeout: 5000 });

    const timeAfterLosing = parseInt(await timer.innerText());

    // Go back to Draw mode
    await slider.fill('0');
    await page.waitForTimeout(2000);

    // Timer should be stopped at previous value
    const finalTime = parseInt(await timer.innerText());
    expect(finalTime).toBe(timeAfterLosing);
  });

  test('TC-B02: Intensity/Color logic should work correctly in Losing mode', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');

    // Formula: rgba(255, 0, 0, ${0.3 + i / 140}) where i = Math.min(Math.abs(score) * 5, 100)

    // Score -10 => i = 50 => alpha = 0.3 + 50/140 = 0.3 + 0.357 = 0.657
    await slider.fill('-10');

    // Use toPass to wait for state/UI update
    await expect(async () => {
      const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      console.log('TC-B02 Color at -10:', color);
      expect(color).toContain('rgba(255, 0, 0');
    }).toPass();

    // Score -100 => i = 100 => alpha = 0.3 + 100/140 = 0.3 + 0.714 = 1.014 (clamped by browser to 1)
    await slider.fill('-100');
    await expect(async () => {
      const colorFull = await visualBox.evaluate(
        (el) => window.getComputedStyle(el).backgroundColor,
      );
      console.log('TC-B02 Color at -100:', colorFull);
      // Accept both rgb() (fully opaque) and rgba(255, 0, 0, 1) formats
      const isRgb = colorFull.includes('rgb(255, 0, 0)');
      const isRgbaFullOpacity = colorFull === 'rgba(255, 0, 0, 1)';
      expect(isRgb || isRgbaFullOpacity).toBeTruthy();
    }).toPass();
  });
});
