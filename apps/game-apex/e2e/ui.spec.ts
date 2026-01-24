import { test, expect } from '@playwright/test';

test.describe('GameDemo UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should render initial score and draw mode', async ({ page }) => {
    await expect(page.getByText('Score: 0')).toBeVisible();
    await expect(page.getByText('draw')).toBeVisible();
  });

  test('should update UI when score changes', async ({ page }) => {
    const slider = page.getByRole('slider');

    // Move slider to winning (right)
    await slider.fill('10');
    await expect(page.getByText('Score: 10')).toBeVisible();
    await expect(page.getByText('winning')).toBeVisible();

    // Move slider to losing (left)
    await slider.fill('-10');
    await expect(page.getByText('Score: -10')).toBeVisible();
    await expect(page.getByText('losing')).toBeVisible();
  });

  test('should show timer incrementing when losing', async ({ page }) => {
    const slider = page.getByRole('slider');
    await slider.fill('-10');

    // Wait for timer to increment
    const timer = page.locator('span.text-indigo-600');
    await expect(timer).not.toHaveText('0s', { timeout: 5000 });
  });
});
