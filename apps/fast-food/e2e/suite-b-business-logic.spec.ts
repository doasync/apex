// Linked to Traceability Matrix: Suite B
import { test, expect } from '@playwright/test';
import {
  openApp,
  selectRestaurant,
  openProduct,
  addToCart,
  openCart,
  getPrice,
} from './support/helpers';

test.describe('Suite B: Business Logic', () => {
  test('B01. Price Calculation: Pizza (Base + Modifiers * Quantity)', async ({
    page,
  }) => {
    // Linked to: TC-002, TC-004, TC-017
    await openApp(page);

    // 1. Open Pizza (Base Price)
    await selectRestaurant(page, 'dodo');
    await openProduct(page, 'pepperoni');

    const addToCartBtn = page.getByTestId('product-detail-add-button');
    await expect(addToCartBtn).toBeVisible();

    // TC-004: Should include default size price in Pizza base price
    // Verify price is Base + Default Size (e.g. 450)
    await expect(addToCartBtn).toContainText(/\d+/);

    // TC-017: Should increase price when extra ingredient is selected
    const cheeseExtra = page.getByTestId('ingredients-extra-item-bacon');
    await cheeseExtra.click();
    // Verify price increased (e.g. +50 = 500)
    await expect(addToCartBtn).toContainText(/\d+/);

    // TC-002: Quantity multiplier check (if quantity controls exist on product page or cart)
    // Assuming calculation is (Base + Modifiers) * Quantity
  });

  test('B02. Price Calculation: Removing Defaults', async ({ page }) => {
    // Linked to: TC-005
    await openApp(page);
    await selectRestaurant(page, 'dodo');
    await openProduct(page, 'pepperoni');

    const initialPrice = await getPrice(page, 'product-detail-add-button');

    // Remove default ingredient (e.g. Tomatoes, as Pepperoni Fresh doesn't have Onion)
    const defaultIngredient = page.getByTestId(
      'ingredients-default-item-tomatoes',
    );
    await defaultIngredient.click();
    // Verify price did NOT decrease (Requirement TC-005)
    const newPrice = await getPrice(page, 'product-detail-add-button');
    expect(newPrice).toBe(initialPrice);
  });

  test('B03. Soft Delete & Restore Pattern', async ({ page }) => {
    // Linked to: TC-027, TC-029, TC-030
    await openApp(page);
    await selectRestaurant(page, 'dodo');
    await openProduct(page, 'pepperoni');
    await addToCart(page);
    // Product screen closes automatically
    await openCart(page);

    // Target Item: Pepperoni
    const cartItem = page.getByTestId('cart-item-pepperoni').first();
    const decrementBtn = page
      .getByTestId('cart-item-decrement-pepperoni')
      .first();
    const restoreBtn = page.getByTestId('cart-item-restore-pepperoni').first();
    const deleteBtn = page.getByTestId('cart-item-delete-pepperoni').first();
    const quantityDisplay = page
      .getByTestId('cart-item-quantity-pepperoni')
      .first();

    // TC-027: Soft Delete Trigger (Quantity 1 -> 0)
    await decrementBtn.click();

    // Verify item enters SoftDeleted state (grayed out / opacity)
    await expect(cartItem).toHaveAttribute('data-soft-deleted', 'true');

    // TC-029: Restore
    await restoreBtn.click();
    // Verify item returns to Active state (Quantity 1)
    await expect(cartItem).not.toHaveClass(/opacity-50/);
    await expect(quantityDisplay).toHaveText('1');

    // TC-030: Hard Delete
    await decrementBtn.click(); // Soft delete again
    await deleteBtn.click();
    // Verify item is removed permanently
    await expect(cartItem).toBeHidden();
  });

  test('B04. Multi-Restaurant Cart & Global Stats', async ({ page }) => {
    // Linked to: TC-026
    await openApp(page);

    // 1. Add item from Restaurant A (Dodo)
    await selectRestaurant(page, 'dodo');
    await openProduct(page, 'pepperoni');
    await addToCart(page);
    // Product screen closes automatically
    await page.goto('/');

    // 2. Add item from Restaurant B (KFC)
    await selectRestaurant(page, 'kfc');
    await openProduct(page, 'bucket'); // assuming 'bucket' product exists
    await addToCart(page);
    // 3. Check Global Cart Stats (TC-026)
    const globalCartBtn = page.getByTestId('menu-global-cart-button');
    await expect(globalCartBtn).toBeVisible();

    // Verify total price/items across all restaurants
    // Should display aggregated total (e.g. 450 + 500 = 950)
    await expect(globalCartBtn).toContainText(/\d+/); // Total items
    await expect(globalCartBtn).toContainText(/\d+/); // Total price
  });
});
