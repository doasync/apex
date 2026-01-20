// Linked to Traceability Matrix: Suite A
import { test, expect } from '@playwright/test';
import {
  openApp,
  selectRestaurant,
  openProduct,
  addToCart,
  openCart,
  checkout,
} from './support/helpers';

test.describe('Suite A: User Flows', () => {
  test.describe('4. Navigation & App Structure', () => {
    test('TC-007: Should spawn a new app instance when FAB is clicked', async ({
      page,
    }) => {
      await openApp(page);
      await page.getByTestId('shell-add-instance-button').click();
      const instances = page.getByTestId(/^shell-instance-container-/);
      await expect(instances).toHaveCount(2);
    });

    test('TC-034: Should handle browser back button correctly', async ({
      page,
    }) => {
      await openApp(page);
      // Navigate to a product
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await expect(page.getByTestId('product-screen-container')).toBeVisible();

      // Go back
      await page.goBack();

      // Expect to be back at menu
      await expect(page.getByTestId('menu-category-tab-pizza')).toBeVisible();
    });
  });

  test.describe('4.0 Restaurant Selection', () => {
    test('TC-008: Should navigate to Menu List upon clicking a restaurant', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');

      // Verify Menu headers are visible
      await expect(page.getByTestId('menu-category-tab-pizza')).toBeVisible();
    });
  });

  test.describe('4.1 Menu Screen', () => {
    test('TC-009: Should scroll to correct category when tab is clicked', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');

      // Click Drinks tab
      await page.getByTestId('menu-category-tab-drinks').click();

      // Expect Drinks header to be in view (or near top)
      const header = page.getByTestId('menu-category-header-drinks');
      await expect(header).toBeInViewport();
    });

    test('TC-011: Should update active category tab on scroll', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');

      // Scroll to Drinks section
      await page
        .getByTestId('menu-category-header-drinks')
        .scrollIntoViewIfNeeded();

      // Check if Drinks tab is active
      await expect(
        page.getByTestId('menu-category-tab-drinks'),
      ).toHaveAttribute('data-active', 'true');
    });

    test('TC-013: Should open Global Cart if multiple restaurants have items', async ({
      page,
    }) => {
      await openApp(page);

      // Add item from Dodo
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await page.getByTestId('close-product-button').click();
      await page.getByTestId('back-button').click(); // Assuming there's a back button to restaurant list

      // Add item from KFC (Assuming it exists)
      await selectRestaurant(page, 'kfc');
      await openProduct(page, 'bucket');
      await addToCart(page);

      // Open Cart
      await openCart(page);

      // Expect Global Cart Screen (showing both restaurants)
      await expect(page.getByTestId('cart-screen')).toBeVisible();
      await expect(page.getByTestId('cart-item-pepperoni')).toBeVisible();
      await expect(page.getByTestId('cart-item-bucket')).toBeVisible();
    });
  });

  test.describe('4.2 Product Detail', () => {
    test('TC-015: Should show Ingredients FAB for customizable products', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');

      // Expect Ingredients FAB
      await expect(
        page.getByTestId('product-detail-ingredients-fab'),
      ).toBeVisible();

      // Verify text content if needed, or just visibility
    });

    test('TC-016: Should allow selection of Size and Dough options', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');

      // Select Size
      await page.getByTestId('selector-size-option-large').click();

      // Select Dough
      await page.getByTestId('selector-dough-option-thin').click();

      // Verify selection state (e.g. checked class or attribute)
      await expect(
        page.getByTestId('selector-size-option-large'),
      ).toHaveAttribute('data-selected', 'true');
    });
  });

  test.describe('4.4 Cart & Checkout', () => {
    test('TC-019: Should group cart items by restaurant', async ({ page }) => {
      // This overlaps with TC-013 but focuses on grouping visual structure
      await openApp(page);
      // Add item from Dodo
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);

      // Open Cart
      await openCart(page);

      // Verify grouping
      await expect(page.getByText('Dodo Pizza')).toBeVisible(); // Maybe header
    });

    test('TC-021: Should navigate to Product Detail on Edit click', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await openCart(page);

      // Click Edit
      await page.getByTestId('cart-item-edit-pepperoni').click(); // pending ID schema uses item ID

      // Expect Product Detail
      await expect(page.getByTestId('product-screen-container')).toBeVisible();
    });

    test('TC-024: Should display success message after checkout', async ({
      page,
    }) => {
      await openApp(page);
      await selectRestaurant(page, 'dodo');
      await openProduct(page, 'pepperoni');
      await addToCart(page);
      await openCart(page);

      // Checkout
      await checkout(page);

      // Verify Success
      await expect(page.getByTestId('success-message')).toBeVisible();
      await expect(page.getByTestId('success-message')).toHaveText(
        'Заказ оформлен!',
      );
    });
  });
});
