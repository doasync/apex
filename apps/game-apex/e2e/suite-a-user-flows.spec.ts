import { test, expect } from '@playwright/test';

test.describe('Suite A: User Flows - Mode Transitions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('TC-A01: Should start in Draw mode with score 0', async ({ page }) => {
    const visualBox = page.getByTestId('visual-box');
    const scoreLabel = page.getByTestId('score-label');

    await expect(scoreLabel).toContainText('Score: 0');
    await expect(visualBox).toHaveAttribute('data-mode', 'draw');
    await expect(visualBox).toHaveText('draw');
  });

  test('TC-A02: Should transition to Winning mode when score > 0', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');
    const scoreLabel = page.getByTestId('score-label');

    // Move slider to positive value
    await slider.fill('50');

    await expect(scoreLabel).toContainText('Score: 50');
    await expect(visualBox).toHaveAttribute('data-mode', 'winning');
    await expect(visualBox).toHaveText('winning');
  });

  test('TC-A03: Should transition to Losing mode when score < 0', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');
    const scoreLabel = page.getByTestId('score-label');

    // Move slider to negative value
    await slider.fill('-50');

    await expect(scoreLabel).toContainText('Score: -50');
    await expect(visualBox).toHaveAttribute('data-mode', 'losing');
    await expect(visualBox).toHaveText('losing');
  });

  test('TC-A04: Should transition back to Draw mode when score is returned to 0', async ({ page }) => {
    const slider = page.getByTestId('score-slider');
    const visualBox = page.getByTestId('visual-box');

    // Go to winning
    await slider.fill('10');
    await expect(visualBox).toHaveAttribute('data-mode', 'winning');

    // Return to 0
    await slider.fill('0');
    await expect(visualBox).toHaveAttribute('data-mode', 'draw');
  });
});
