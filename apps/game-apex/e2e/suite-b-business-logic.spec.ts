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

    // Wait for state to stabilize
    await page.waitForTimeout(100);

    // Formula: rgba(255, 0, 0, ${0.3 + i / 140}) where i = floor(min(|score| * (100/90), 100))

    // Score -10 => i = floor(10 * 1.11) = 11 => alpha = 0.3 + 11/140 ≈ 0.379
    await slider.fill('-10');
    await page.waitForTimeout(100);

    // Use toPass to wait for state/UI update
    await expect(async () => {
      const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      expect(color).toContain('rgba(255, 0, 0');
    }).toPass();

    // Score -90 => i = floor(90 * 1.11) = 100 => alpha = 0.3 + 100/140 ≈ 1.0 (solid red)
    await slider.fill('-90');
    await page.waitForTimeout(100);

    await expect(async () => {
      const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      expect(color).toBe('rgb(255, 0, 0)');
    }).toPass();
  });
});
