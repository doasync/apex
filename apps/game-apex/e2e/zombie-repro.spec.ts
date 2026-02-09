import { test, expect } from '@playwright/test';

test('repro: zombie sample error when crossing zero', async ({ page }) => {
  const errors: string[] = [];
  
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text());
    }
  });
  
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });

  await page.goto('/');
  const slider = page.getByTestId('score-slider');
  
  // Step 1: Go to losing mode
  await slider.fill('-50');
  await page.waitForTimeout(100);
  
  // Step 2: Go back to zero (draw mode)
  // This triggers the zombie sample error
  await slider.fill('0');
  await page.waitForTimeout(100);
  
  // Check for the specific error
  const symbolErrors = errors.filter(e => 
    e.includes('Cannot convert a Symbol value to a number') ||
    e.includes('UNREACHABLE')
  );
  
  expect(symbolErrors).toEqual([]);
});
