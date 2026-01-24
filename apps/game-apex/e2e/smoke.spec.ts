import { test, expect } from '@playwright/test';

test('smoke test: app loads without console errors', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (error) => {
    consoleErrors.push(error.message);
  });

  await page.goto('/');

  // Wait for root element
  await expect(page.locator('#root')).toBeAttached();

  // Wait for app to be interactive
  await expect(page.getByTestId('game-demo-container')).toBeVisible();
  await expect(page.getByTestId('score-slider')).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
