// Linked to Traceability Matrix: Suite C
import { test, expect } from '@playwright/test';
import {
  openApp,
  selectRestaurant,
  openProduct,
  addToCart,
  openCart,
  checkout,
  getPrice,
} from './support/helpers';

test.describe('Suite C: UI/Visual', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test.describe('Section 2.3: Product Data Handling', () => {
    test('Should display error chip when product data is incomplete', async ({
      page,
    }) => {
      // TC-006
      // NOTE: This test requires a product with missing 'defaultSize' in the data.
      // As we cannot easily inject broken data in this E2E env, we mark this as fixme/manual.
      test.fixme();

      // Hypothetical implementation:
      // await selectRestaurant(page, 'dodo');
      // await page.getByTestId('menu-product-card-broken-product').isVisible();
      // await expect(page.getByTestId('product-error-chip')).toBeVisible();
    });
  });

  test.describe('Section 4.1: Menu Navigation & Layout', () => {
    test('Should adhere sticky header to top on scroll', async ({ page }) => {
      // TC-010
      await selectRestaurant(page, 'dodo');

      // Get the category tab header
      const categoryHeader = page.getByTestId('menu-category-tab-pizza'); // Assuming 'pizza' is a category
      await expect(categoryHeader).toBeVisible();

      // Scroll down
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(500); // Allow scroll to settle

      // Check if it is still visible (sticky)
      await expect(categoryHeader).toBeVisible();

      // Optional: Check computed style
      const position = await categoryHeader.evaluate(
        (el) => window.getComputedStyle(el).position,
      );
      expect(['sticky', 'fixed']).toContain(position);
    });

    test('Should show global cart button only when cart has items', async ({
      page,
    }) => {
      // TC-012
      await selectRestaurant(page, 'dodo');

      // Initially hidden
      await expect(page.getByTestId('global-cart-button')).toBeHidden();

      // Add item
      await openProduct(page, 'pepperoni'); // Assuming 'pepperoni' exists
      await addToCart(page);
      await page.getByTestId('close-product-button').click();

      // Now visible
      await expect(page.getByTestId('global-cart-button')).toBeVisible();
    });
  });

  test.describe('Section 4.2: Product Detail UI', () => {
    test('Should display sticky footer with price in Product Detail', async ({
      page,
    }) => {
      // TC-014
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');

      const footer = page.getByTestId('add-to-cart-button');
      await expect(footer).toBeVisible();

      // Check if it contains price (text check)
      const text = await footer.innerText();
      expect(text).toMatch(/\d+/); // Should contain a number
    });
  });

  test.describe('Section 4.3: Ingredients UI', () => {
    test('Should visually strike through removed default ingredients', async ({
      page,
    }) => {
      // TC-018
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');

      // Open ingredients if behind a toggle, or assume they are visible if configured
      const ingredientsFab = page.getByTestId('product-detail-ingredients-fab');
      if (await ingredientsFab.isVisible()) {
        await ingredientsFab.click();
      }

      // Find a default ingredient (e.g., Onion or any chip)
      const defaultIngredient = page
        .getByTestId('default-ingredient-onion')
        .first();

      // If not found, we might need to skip or try another
      if ((await defaultIngredient.count()) === 0) {
        test.skip(true, 'Default ingredient "onion" not found for test');
        return;
      }

      // Click to remove
      await defaultIngredient.click();

      // Check visual state (strikethrough)
      await expect(defaultIngredient).toHaveCSS(
        'text-decoration-line',
        'line-through',
      );
    });
  });

  test.describe('Section 4.4: Cart UI', () => {
    test('Should display empty state when cart is empty', async ({ page }) => {
      // TC-020
      await selectRestaurant(page, 'dodo');

      // Add and remove to reach empty state in cart screen (if possible)
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await page.getByTestId('close-product-button').click();

      await openCart(page);

      // Remove the item
      const deleteBtn = page.getByTestId('cart-item-delete-pepperoni');
      if (await deleteBtn.isVisible()) {
        await deleteBtn.click();
      } else {
        // Try soft delete flow
        const decrement = page.getByTestId('cart-item-decrement-pepperoni');
        await decrement.click(); // 1 -> 0 (Soft delete)
        await expect(
          page.getByTestId('cart-item-delete-pepperoni'),
        ).toBeVisible();
        await page.getByTestId('cart-item-delete-pepperoni').click();
      }

      await expect(page.getByTestId('cart-empty-state')).toBeVisible();
      await expect(page.getByTestId('cart-empty-state')).toHaveText(
        /Ваша корзина пуста/i,
      );
    });

    test('Should disable quantity controls after checkout', async ({
      page,
    }) => {
      // TC-022
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await page.getByTestId('close-product-button').click();
      await openCart(page);

      await checkout(page);

      const increment = page.getByTestId('cart-item-increment-pepperoni');
      if (await increment.isVisible()) {
        await expect(increment).toBeDisabled();
      }
    });
  });

  test.describe('Section 4.5: Checkout & Receipt', () => {
    test('Should display correct total price on receipt', async ({ page }) => {
      // TC-025
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);

      await page.getByTestId('close-product-button').click();

      await openCart(page);
      const cartTotal = await getPrice(page, 'checkout-button');

      await checkout(page);

      const receiptTotal = await getPrice(page, 'receipt-total-price');
      expect(receiptTotal).toBe(cartTotal);

      // Check if bold (font-weight)
      const totalEl = page.getByTestId('receipt-total-price');
      const fontWeight = await totalEl.evaluate(
        (el) => window.getComputedStyle(el).fontWeight,
      );
      expect(['bold', '700', '800', '900']).toContain(fontWeight);
    });
  });

  test.describe('Section 5.2: Soft Delete Visuals', () => {
    test('Should apply 50% opacity and grayscale to soft-deleted items', async ({
      page,
    }) => {
      // TC-028
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await page.getByTestId('close-product-button').click();
      await openCart(page);

      // Decrement to 0
      await page.getByTestId('cart-item-decrement-pepperoni').click();

      // Check item container style
      const item = page.getByTestId('cart-item-pepperoni');
      await expect(item).toHaveCSS('opacity', '0.5');
      await expect(item).toHaveCSS('filter', /grayscale/);
    });
  });
});
