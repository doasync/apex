import { test, expect } from '@playwright/test';

test.describe('Suite C: UI/Visual - Mode Appearance', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('TC-C01: Draw mode should have gray background', async ({ page }) => {
    const visualBox = page.getByTestId('visual-box');
    
    // Initial state is Draw
    const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
    // 'gray' usually maps to rgb(128, 128, 128)
    expect(color).toBe('rgb(128, 128, 128)');
  });

  test('TC-C02: Winning mode should have green background', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');

    await slider.fill('10');
    await expect(async () => {
      const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      // 'green' usually maps to rgb(0, 128, 0)
      expect(color).toBe('rgb(0, 128, 0)');
    }).toPass();
  });

  test('TC-C03: Losing mode should have reddish background with transition', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');

    await slider.fill('-1');
    await expect(async () => {
      const color = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      // At -1, intensity is 5, alpha is 0.3 + 5/140 = 0.3357
      expect(color).toContain('rgba(255, 0, 0');
    }).toPass();
  });

  test('TC-C04: Layout consistency across modes', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const container = page.getByTestId('game-demo-container');

    const initialBox = await container.boundingBox();

    await slider.fill('50'); // Winning
    const winningBox = await container.boundingBox();
    expect(winningBox).toEqual(initialBox);

    await slider.fill('-50'); // Losing
    const losingBox = await container.boundingBox();
    expect(losingBox).toEqual(initialBox);
  });
});
