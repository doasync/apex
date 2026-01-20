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

  // Check for root element
  await expect(page.locator('#root')).toBeVisible();

  // Wait for app to be interactive to ensure initial scripts run
  await expect(page.getByTestId('shell-add-instance-button')).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
