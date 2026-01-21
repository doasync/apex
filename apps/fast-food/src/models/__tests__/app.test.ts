import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createApp } from '../app';
import { invoke } from '@withease/factories';
import { allSettled, fork } from 'effector';

// Mock crypto.randomUUID
const globalObject =
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof global !== 'undefined'
      ? global
      : window;

if (!globalObject.crypto) {
  Object.defineProperty(globalObject, 'crypto', {
    value: {
      randomUUID: () => 'test-uuid',
    },
  });
} else if (!globalObject.crypto.randomUUID) {
  Object.defineProperty(globalObject.crypto, 'randomUUID', {
    value: () => 'test-uuid',
  });
}

describe('App Model', () => {
  let scope: any;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    scope = fork();
    app = invoke(createApp);
  });

  describe('Screen Navigation', () => {
    it('should initialize with default screen "restaurants"', () => {
      expect(scope.getState(app.appInstance.input.$screen)).toBe('restaurants');
    });

    it('should navigate to menu when a restaurant is selected', async () => {
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('menu');
      expect(scope.getState(app.appInstance.input.$params)).toEqual({
        restaurantId: 'restaurant-1',
      });
    });

    it('should open global cart', async () => {
      await allSettled(app.events.openGlobalCart, {
        scope,
      });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('globalCart');
    });

    it('should navigate back from global cart', async () => {
      await allSettled(app.events.openGlobalCart, { scope });
      await allSettled(app.events.globalCartBack, { scope });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('restaurants');
    });

    it('should open cart from global cart with restaurantId', async () => {
      await allSettled(app.events.openCart, {
        scope,
        params: { restaurantId: 'r1' },
      });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('cart');
      expect(
        scope.getState(app.appInstance.input.$params).returnToRestaurantId,
      ).toBe('r1');
    });

    it('should navigate back from menu to restaurants', async () => {
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });
      await allSettled(app.events.menuBack, { scope });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('restaurants');
    });
  });

  describe('Product Management', () => {
    it('should open product and create a draft', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Test Burger',
        description: 'Delicious burger',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty, lettuce, tomato',
        nutritionalInfo: { calories: 500, weight: 200 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });

      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'restaurant-1' } as any,
      });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('product');

      // Verify draft creation using $state (Harvard architecture)
      const draftState = scope.getState(app.draftModel.$state);
      const draft = draftState['draft'];
      expect(draft).toBeDefined();
      expect((draft as any).facets.product.$name).toBe('Test Burger');
    });

    it('should toggle product mode between preview and ingredients', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Test Burger',
        description: 'Delicious burger',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty, lettuce, tomato',
        nutritionalInfo: { calories: 500, weight: 200 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'restaurant-1' } as any,
      });

      // Toggle to ingredients mode
      await allSettled(app.events.toggleProductMode, { scope });
      expect(scope.getState(app.appInstance.input.$params).mode).toBe(
        'ingredients',
      );

      // Toggle back to preview mode
      await allSettled(app.events.toggleProductMode, { scope });
      expect(scope.getState(app.appInstance.input.$params).mode).toBe(
        'preview',
      );
    });

    it('should close product and return to correct screen', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Test Burger',
        description: 'Delicious burger',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty, lettuce, tomato',
        nutritionalInfo: { calories: 500, weight: 200 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'restaurant-1' } as any,
      });
      await allSettled(app.events.closeProduct, { scope });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('menu');
      expect(scope.getState(app.appInstance.input.$params).restaurantId).toBe(
        'restaurant-1',
      );
    });
  });

  describe('Cart Management', () => {
    it('should add product to cart', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Test Burger',
        description: 'Delicious burger',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty, lettuce, tomato',
        nutritionalInfo: { calories: 500, weight: 200 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      // 1. Navigate to product
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'restaurant-1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'restaurant-1' } as any,
      });

      // 2. Add to cart
      await allSettled(app.events.addToCart, { scope });

      // 3. Verify it returns to menu
      expect(scope.getState(app.appInstance.input.$screen)).toBe('menu');

      // 4. Verify item is in cart using $state (Harvard architecture)
      const cartState = scope.getState(app.cartModel.$state);
      const cartItems = Object.values(cartState);
      expect(cartItems).toHaveLength(1);
      expect((cartItems[0] as any).facets.product.$name).toBe('Test Burger');
    });

    it('should handle multiple products in cart', async () => {
      const burgerData = {
        type: 'burger' as const,
        name: 'Burger',
        description: 'Delicious',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty, lettuce',
        nutritionalInfo: { calories: 500, weight: 200 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      const pizzaData = {
        type: 'pizza' as const,
        name: 'Pizza',
        description: 'Tasty',
        basePrice: 200,
        composition: 'Dough, cheese, tomatoes',
        image: '',
        nutritionalInfo: { calories: 800, weight: 400 },
        sizes: [{ id: 'large', label: 'Large', price: 100 }],
        doughs: [{ id: 'thin', label: 'Thin', price: 0 }],
        extraIngredients: [],
        defaultIngredients: [],
        defaultSize: 'large',
        defaultDough: 'thin',
      };

      // Add first product
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...burgerData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      // Add second product
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...pizzaData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      // Verify both items are in cart
      const cartState = scope.getState(app.cartModel.$state);
      const cartItems = Object.values(cartState);
      expect(cartItems).toHaveLength(2);
    });

    it('should calculate total price correctly', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Burger',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty',
        nutritionalInfo: { calories: 400, weight: 180 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      const totalPrice = scope.getState(app.stores.$totalPrice);
      expect(totalPrice).toBe(100);
    });

    it('should calculate cart by restaurant correctly', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Burger',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty',
        nutritionalInfo: { calories: 400, weight: 180 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      // Add item for restaurant-1
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      // Add item for restaurant-2
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r2',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r2' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      const cartByRestaurant = scope.getState(app.stores.$cartByRestaurant);
      expect(cartByRestaurant.r1?.total).toBe(100);
      expect(cartByRestaurant.r2?.total).toBe(100);
    });
  });

  describe('Editing Items', () => {
    it('should handle editing item from cart', async () => {
      // 1. Add item
      const productData = {
        type: 'burger' as const,
        name: 'B1',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun, patty',
        nutritionalInfo: { calories: 400, weight: 180 },
        defaultIngredients: [],
        extraIngredients: [],
      };
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      const cartState = scope.getState(app.cartModel.$state);
      const itemId = Object.keys(cartState)[0];

      // 2. Edit item
      await allSettled(app.events.openCart, {
        scope,
        params: { restaurantId: 'r1' },
      });
      await allSettled(app.events.editItem, { scope, params: itemId });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('product');
      const params = scope.getState(app.appInstance.input.$params);
      expect(params.returnTo).toBe('cart');
      expect(params.editId).toBe(itemId);

      // 3. Save changes (add to cart again, which updates existing because of editId)
      await allSettled(app.events.addToCart, { scope });

      expect(scope.getState(app.appInstance.input.$screen)).toBe('cart');
      // Verify we still have 1 item (updated), not 2
      const newCartState = scope.getState(app.cartModel.$state);
      expect(Object.keys(newCartState)).toHaveLength(1);
    });

    it('should not allow editing non-existent item', async () => {
      await allSettled(app.events.openCart, {
        scope,
        params: { restaurantId: 'r1' },
      });

      // Try to edit non-existent item
      await allSettled(app.events.editItem, {
        scope,
        params: 'non-existent-id',
      });

      // Screen should not change
      expect(scope.getState(app.appInstance.input.$screen)).toBe('cart');
    });
  });

  describe('Checkout Flow', () => {
    it('should handle checkout flow', async () => {
      // 1. Add item to cart
      const productData = {
        type: 'burger' as const,
        name: 'B1',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun',
        nutritionalInfo: { calories: 0, weight: 0 },
        defaultIngredients: [],
        extraIngredients: [],
      };
      await allSettled(app.events.selectRestaurant, { scope, params: 'r1' });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      // 2. Open cart
      await allSettled(app.events.openCart, {
        scope,
        params: { restaurantId: 'r1' },
      });
      expect(scope.getState(app.appInstance.input.$screen)).toBe('cart');

      // 3. Checkout
      await allSettled(app.events.checkout, { scope });

      // 4. Verify receipt has item using $state (Harvard architecture)
      const receiptState = scope.getState(app.receiptModel.$state);
      expect(Object.keys(receiptState)).toHaveLength(1);

      // 5. Verify cart is cleared for restaurant (async effect)
      // Wait for effect to finish
      await new Promise((r) => setTimeout(r, 0));

      // Check screen is congrats
      expect(scope.getState(app.appInstance.input.$screen)).toBe('congrats');

      // 6. Finish order
      await allSettled(app.events.finishOrder, { scope });
      expect(scope.getState(app.appInstance.input.$screen)).toBe('restaurants');
    });

    it('should clear only restaurant-specific items on checkout', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Burger',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun',
        nutritionalInfo: { calories: 0, weight: 0 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      // Add items for two restaurants
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r2',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r2' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      // Checkout for r1
      await allSettled(app.events.openCart, {
        scope,
        params: { restaurantId: 'r1' },
      });
      await allSettled(app.events.checkout, { scope });

      // Wait for effect
      await new Promise((r) => setTimeout(r, 0));

      // Verify only r1 items are removed
      const cartState = scope.getState(app.cartModel.$state);
      const cartItems = Object.values(cartState);

      // Find remaining item's restaurant
      const remainingItem = cartItems[0] as any;
      expect(remainingItem.facets.product.$restaurantId).toBe('r2');
    });
  });

  describe('Global Cart Stats', () => {
    it('should calculate global cart stats correctly', async () => {
      const productData = {
        type: 'burger' as const,
        name: 'Burger',
        description: 'Desc',
        basePrice: 100,
        image: '',
        composition: 'Bun',
        nutritionalInfo: { calories: 0, weight: 0 },
        defaultIngredients: [],
        extraIngredients: [],
      };

      // Add items for multiple restaurants
      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r1',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r1' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      await allSettled(app.events.selectRestaurant, {
        scope,
        params: 'r2',
      });
      await allSettled(app.events.openProduct, {
        scope,
        params: { ...productData, restaurantId: 'r2' } as any,
      });
      await allSettled(app.events.addToCart, { scope });

      const globalStats = scope.getState(app.stores.$globalCartStats);
      expect(globalStats.total).toBe(200);
      expect(globalStats.count).toBe(2);
      expect(globalStats.cartsCount).toBe(2);
    });

    it('should handle empty cart stats', () => {
      const globalStats = scope.getState(app.stores.$globalCartStats);
      expect(globalStats.total).toBe(0);
      expect(globalStats.count).toBe(0);
      expect(globalStats.cartsCount).toBe(0);
    });
  });

  describe('Harvard Architecture Compliance', () => {
    it('should use $state for state access in tests', () => {
      // Verify that models expose $state for Harvard architecture access
      expect(app.cartModel.$state).toBeDefined();
      expect(app.draftModel.$state).toBeDefined();
      expect(app.receiptModel.$state).toBeDefined();
    });

    it('should provide correct derived stores via sample', () => {
      // Verify that derived stores are properly created using sample
      expect(app.stores.$totalPrice).toBeDefined();
      expect(app.stores.$receiptTotalPrice).toBeDefined();
      expect(app.stores.$cartByRestaurant).toBeDefined();
      expect(app.stores.$globalCartStats).toBeDefined();
    });
  });
});
