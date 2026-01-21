import { model, define } from '@effector-model/core-advanced';
import { combine, sample } from 'effector';
import { productTrait, ingredientsFacet } from '../traits';
import { IngredientOption } from '../../types';

export const burgerModel = model({
  input: {
    type: define.store('burger'),
    basePrice: define.store(0),
    name: define.store(''),
    description: define.store(''),
    composition: define.store(''),
    image: define.store(''),
    nutritionalInfo: define.store<{ calories: number; weight: number } | null>(
      null,
    ),
    extraIngredients: define.store<IngredientOption[]>([]),
    defaultIngredients: define.store<{ id: string; name: string }[]>([]),
    restaurantId: define.store(''),
  },
  variant: {
    source: (input: any) => input.type,
    cases: {
      burger: (t: any) => t === 'burger',
    },
  },
  facets: {
    product: productTrait,
    ingredients: ingredientsFacet,
  },
  fn: (input, facets) => {
    const $extrasCost = combine(
      facets.ingredients.$selectedExtras,
      input.extraIngredients,
      (selected, extras) => {
        const list = Array.isArray(extras)
          ? extras
          : Object.values(extras || {});
        return (list || []).reduce((sum: number, ing: any) => {
          if (selected[ing.id]) return sum + ing.price;
          return sum;
        }, 0);
      },
    );

    const $calculatedPrice = combine(
      input.basePrice,
      $extrasCost,
      (base, extras) => {
        return (base || 0) + (extras || 0);
      },
    );

    return {
      product: {
        $name: input.name,
        $description: input.description,
        $composition: input.composition,
        $image: input.image,
        $nutritionalInfo: input.nutritionalInfo,
        $price: $calculatedPrice,
        $restaurantId: input.restaurantId,
        $quantity: facets.product.$quantity,
        $isDeleted: facets.product.$isDeleted,
        // Events
        increment: facets.product.increment,
        decrement: facets.product.decrement,
        restore: facets.product.restore,
        hardDelete: facets.product.hardDelete,
      },
      ingredients: {
        $selectedExtras: facets.ingredients.$selectedExtras,
        $removedDefaults: facets.ingredients.$removedDefaults,
        toggleExtra: facets.ingredients.toggleExtra,
        toggleDefault: facets.ingredients.toggleDefault,
      },
    };
  },
});
