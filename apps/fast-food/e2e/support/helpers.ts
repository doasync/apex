import { Page, expect } from '@playwright/test';

export async function openApp(page: Page) {
  await page.goto('/');
}

export async function selectRestaurant(page: Page, restaurantId: string) {
  // BLOCKED: Check MISSING_TESTIDS.md if this fails.
  // Expected ID: restaurant-list-item-${restaurantId}
  await page.getByTestId(`restaurant-list-item-${restaurantId}`).click();
}

export async function openProduct(page: Page, productId: string) {
  // BLOCKED: Check MISSING_TESTIDS.md if this fails.
  // Expected ID: menu-product-card-${productId}
  await page.getByTestId(`menu-product-card-${productId}`).click();
}

export async function addToCart(page: Page) {
  // BLOCKED: Check MISSING_TESTIDS.md if this fails.
  // Expected ID: product-detail-add-button
  await page.getByTestId('product-detail-add-button').click();
}

export async function openCart(page: Page) {
  // BLOCKED: Check MISSING_TESTIDS.md if this fails.
  // Expected ID: menu-global-cart-button
  await page.getByTestId('menu-global-cart-button').click();
}

export async function checkout(page: Page) {
  // BLOCKED: Check MISSING_TESTIDS.md if this fails.
  // Expected ID: cart-checkout-button
  await page.getByTestId('cart-checkout-button').click();
}

export async function getPrice(page: Page, testId: string): Promise<number> {
  const text = await page.getByTestId(testId).innerText();
  return parsePrice(text);
}

export function parsePrice(priceText: string): number {
  return parseInt(priceText.replace(/[^0-9]/g, ''), 10);
}
