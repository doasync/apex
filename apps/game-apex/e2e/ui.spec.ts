import { test, expect } from '@playwright/test';

test.describe('GameDemo UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should render initial score and draw mode', async ({ page }) => {
    const visualBox = page.getByTestId('visual-box');
    await expect(page.getByText('Score: 0')).toBeVisible();
    await expect(visualBox).toHaveText('draw');
  });

  test('should update UI when score changes', async ({ page }) => {
    const slider = page.getByRole('slider');
    const visualBox = page.getByTestId('visual-box');

    // Move slider to winning (right)
    await slider.fill('10');
    await expect(page.getByText('Score: 10')).toBeVisible();
    await expect(visualBox).toHaveText('winning');

    // Move slider to losing (left)
    await slider.fill('-10');
    await expect(page.getByText('Score: -10')).toBeVisible();
    await expect(visualBox).toHaveText('losing');
  });

  test('should show timer incrementing when losing', async ({ page }) => {
    const slider = page.getByRole('slider');
    await slider.fill('-10');

    // Wait for timer to increment
    const timer = page.locator('span.text-indigo-600');
    await expect(timer).not.toHaveText('0s', { timeout: 5000 });
  });
});
