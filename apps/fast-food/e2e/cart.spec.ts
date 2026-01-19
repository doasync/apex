import { test, expect } from '@playwright/test';

test('critical path: add item to cart and checkout', async ({ page }) => {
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

  // 1. Select Restaurant (Click on Dodo Pizza)
  await page.getByText('Dodo Pizza').click();

  // Wait for menu to load
  await expect(page.getByText('Меню')).toBeVisible();

  // 2. Select a product (Click on first product card)
  // We wait for at least one product card to be visible
  const firstProduct = page.locator('.group').first();
  await expect(firstProduct).toBeVisible();
  await firstProduct.click();

  // 3. Add to cart
  // ProductScreen has a MainButton at the bottom with price.
  // We use a specific locator for the button containing "₽"
  const addToCartButton = page.locator('button').filter({ hasText: /₽/ });
  await expect(addToCartButton).toBeVisible();
  await addToCartButton.click();

  // 4. Go to Cart
  // We should be back at the menu.
  await expect(page.getByText('Меню')).toBeVisible();

  // Wait for the floating cart button to appear. It appears only when total > 0.
  // It might take a moment for the state to update.
  const cartButton = page.locator('button').filter({ hasText: /₽/ });
  await expect(cartButton).toBeVisible({ timeout: 10000 });
  await cartButton.click();

  // 5. Checkout
  // CartScreen has "Корзина" title.
  await expect(page.getByText('Корзина', { exact: true })).toBeVisible();

  // Button "Оформить за ..."
  const checkoutButton = page
    .locator('button')
    .filter({ hasText: /Оформить за/ });
  await expect(checkoutButton).toBeVisible();
  await checkoutButton.click();

  // 6. Verify success
  // CheckoutScreen has "Заказ оформлен!"
  await expect(page.getByText('Заказ оформлен!')).toBeVisible();

  // 7. Back to menu
  const backToMenuButton = page.getByRole('button', { name: 'В меню' });
  await backToMenuButton.click();
  await expect(page.getByText('Рестораны')).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
