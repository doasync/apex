import { createEvent, sample, createEffect } from 'effector';
import { createFactory } from '@withease/factories';
import { keyval, union } from '@effector-model/core-advanced';
import { ProductData } from '../types';
import { pizzaModel } from './products/pizza';
import { drinkModel } from './products/drink';
import { coffeeModel } from './products/coffee';
import { cocktailModel } from './products/cocktail';
import { sauceModel } from './products/sauce';
import { burgerModel } from './products/burger';
import { twisterModel } from './products/twister';
import { bucketModel } from './products/bucket';
import { snackModel } from './products/snack';

export const productUnion = union({
  pizza: pizzaModel,
  drink: drinkModel,
  coffee: coffeeModel,
  cocktail: cocktailModel,
  sauce: sauceModel,
  burger: burgerModel,
  twister: twisterModel,
  bucket: bucketModel,
  snack: snackModel,
});

import { Store } from 'effector';

export type ProductInstance =
  (typeof productUnion.models)[keyof typeof productUnion.models]['_InstanceType'];

export type PizzaInstance = (typeof productUnion.models.pizza)['_InstanceType'];
export type DrinkInstance = (typeof productUnion.models.drink)['_InstanceType'];
export type CoffeeInstance =
  (typeof productUnion.models.coffee)['_InstanceType'];
export type CocktailInstance =
  (typeof productUnion.models.cocktail)['_InstanceType'];
export type SauceInstance = (typeof productUnion.models.sauce)['_InstanceType'];
export type BurgerInstance =
  (typeof productUnion.models.burger)['_InstanceType'];
export type TwisterInstance =
  (typeof productUnion.models.twister)['_InstanceType'];
export type BucketInstance =
  (typeof productUnion.models.bucket)['_InstanceType'];
export type SnackInstance = (typeof productUnion.models.snack)['_InstanceType'];

export interface ProductState {
  product?: {
    $price?: number;
    $quantity?: number;
    $isDeleted?: boolean;
    $name?: string;
    $restaurantId?: string;
  };
}

import { EventCallable } from 'effector';

interface CommonProductFacet {
  $price: Store<number>;
  $quantity: Store<number>;
  $isDeleted: Store<boolean>;
  $restaurantId: Store<string>;
  $name: Store<string>;
  increment: EventCallable<void>;
  decrement: EventCallable<void>;
}

export interface CartItem {
  id: string;
  variant: string;
  input: ProductData;
  state: Record<string, unknown>;
  isDeleted?: boolean;
}

const createCartModelImpl = () => {
  const cartModel = keyval({
    model: productUnion,
  });

  const receiptModel = keyval({
    model: productUnion,
  });

  const cartApi = cartModel.getItem(createEvent<{ id: string }>());

  const $totalPrice = sample({
    source: cartModel.$state,
    fn: (state): number => {
      return Object.values(state).reduce((sum: number, item: any) => {
        const price = item?.facets?.product?.$price || 0;
        const quantity = item?.facets?.product?.$quantity || 0;
        const isDeleted = item?.facets?.product?.$isDeleted || false;

        if (isDeleted) return sum;
        return sum + price * quantity;
      }, 0);
    },
  });

  const $receiptTotalPrice = sample({
    source: receiptModel.$state,
    fn: (state): number => {
      return Object.values(state).reduce((sum: number, item: any) => {
        const price = item?.facets?.product?.$price || 0;
        const quantity = item?.facets?.product?.$quantity || 0;
        const isDeleted = item?.facets?.product?.$isDeleted || false;

        if (isDeleted) return sum;
        return sum + price * quantity;
      }, 0);
    },
  });

  const copyCartToReceipt = createEvent<{
    restaurantId?: string;
  } | void>();

  const copyToReceiptFx = createEffect((items: CartItem[]) => {
    items.forEach((item) => receiptModel.add(item));
  });

  sample({
    clock: copyCartToReceipt,
    target: receiptModel.reset,
  });

  sample({
    clock: copyCartToReceipt,
    source: {
      state: cartModel.$state,
      variants: cartModel.$activeVariants,
    },
    fn: (
      {
        state,
        variants,
      }: {
        state: Record<string, unknown>;
        variants: Record<string, string | null>;
      },
      payload,
    ) => {
      const restaurantId =
        typeof payload === 'object' ? payload?.restaurantId : undefined;

      return Object.entries(state)
        .filter(([, itemState]) => {
          if (!restaurantId) return true;
          const rId = itemState?.facets?.product?.$restaurantId;
          return rId === restaurantId;
        })
        .map(([id, itemState]) => {
          const variant = variants[id] || itemState?.activeVariant;
          const isDeleted = itemState?.facets?.product?.$isDeleted || false;

          return {
            id,
            variant,
            input: itemState,
            state: itemState?.facets,
          };
        })
        .filter((item) => !item.state?.product?.$isDeleted)
        .map(({ id, variant, input, state }) => ({
          id,
          variant,
          input,
          state,
        }));
    },
    target: copyToReceiptFx,
  });

  const $cartByRestaurant = sample({
    source: cartModel.$state,
    fn: (
      state,
    ): Record<string, { items: any[]; total: number; count: number }> => {
      const grouped: Record<
        string,
        { items: any[]; total: number; count: number }
      > = {};

      for (const [id, itemState] of Object.entries(state)) {
        if (!itemState) continue;

        const productState = (itemState as any)?.facets?.product;
        if (!productState) continue;

        // Access primitives directly from $state structure (no .getState() needed)
        const isDeleted = productState?.$isDeleted || false;
        if (isDeleted) continue;

        const restaurantId = productState?.$restaurantId;
        if (!restaurantId) continue;

        if (!grouped[restaurantId]) {
          grouped[restaurantId] = { items: [], total: 0, count: 0 };
        }

        const price = productState?.$price || 0;
        const quantity = productState?.$quantity || 0;
        const name = productState?.$name;

        grouped[restaurantId].items.push({ id, name, price, quantity });
        grouped[restaurantId].total += price * quantity;
        grouped[restaurantId].count += quantity;
      }

      return grouped;
    },
  });

  const $globalCartStats = sample({
    source: $cartByRestaurant,
    fn: (grouped) => {
      const total = Object.values(grouped).reduce(
        (acc: number, g: any) => acc + g.total,
        0,
      );
      const count = Object.values(grouped).reduce(
        (acc: number, g: any) => acc + g.count,
        0,
      );
      const cartsCount = Object.keys(grouped).length;
      return { total, count, cartsCount };
    },
  });

  return {
    cartModel,
    receiptModel,
    cartApi,
    $totalPrice,
    $receiptTotalPrice,
    copyCartToReceipt,
    $cartByRestaurant,
    $globalCartStats,
  };
};

export const createCartModel = createFactory(createCartModelImpl);

export type CartInstance = ReturnType<typeof createCartModelImpl>;
