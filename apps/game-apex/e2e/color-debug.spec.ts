import { test, expect } from '@playwright/test';

test('Color debug: capture logs', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (text.includes('LosingModel')) {
      logs.push(text);
    }
  });

  await page.goto('/');

  const slider = page.getByTestId('score-slider');
  const visualBox = page.getByTestId('visual-box');

  // Set to -10
  await slider.fill('-10');
  await page.waitForTimeout(300);
  const color1 = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);

  // Clear logs
  logs.length = 0;

  // Set to -90
  await slider.fill('-90');
  await page.waitForTimeout(300);
  const color2 = await visualBox.evaluate((el) => window.getComputedStyle(el).backgroundColor);

  // Just verify we got different colors
  expect(color1).toContain('rgba(255, 0, 0');
  expect(color2).toContain('rgb(255, 0, 0');
});
