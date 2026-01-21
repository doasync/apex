import { model, define } from '@effector-model/core-advanced';
import { combine, is, sample } from 'effector';
import {
  productTrait,
  sizeFacet,
  doughFacet,
  ingredientsFacet,
} from '../traits';
import { SizeOption, IngredientOption } from '../../types';

export const pizzaModel = model({
  input: {
    type: define.store('pizza'),
    basePrice: define.store(0),
    name: define.store(''),
    description: define.store(''),
    composition: define.store(''),
    image: define.store(''),
    nutritionalInfo: define.store<{ calories: number; weight: number } | null>(
      null,
    ),
    sizes: define.store<SizeOption[]>([]),
    doughs: define.store<{ id: string; label: string }[]>([]),
    extraIngredients: define.store<IngredientOption[]>([]),
    defaultIngredients: define.store<{ id: string; name: string }[]>([]),
    defaultSize: define.store<string | undefined>(undefined),
    defaultDough: define.store<string | undefined>(undefined),
    restaurantId: define.store(''),
  },
  variant: {
    source: (input: any) => input.type,
    cases: {
      pizza: (t: any) => t === 'pizza',
    },
  },
  facets: {
    product: productTrait,
    size: sizeFacet,
    dough: doughFacet,
    ingredients: ingredientsFacet,
  },
  init: (data: any) => ({
    size: { $size: data.defaultSize, $options: data.sizes || [] },
    dough: { $dough: data.defaultDough, $options: data.doughs || [] },
  }),
  fn: (input, facets) => {
    // 3. Price Calculation Logic
    const $sizeCost = combine(facets.size.$size, input.sizes, (id, options) => {
      const list = (
        Array.isArray(options) ? options : Object.values(options || {})
      ) as any[];
      return (list || []).find((s: any) => s.id === id)?.price || 0;
    });

    const $extrasCost = combine(
      facets.ingredients.$selectedExtras,
      input.extraIngredients,
      (selected, options) => {
        const list = Array.isArray(options)
          ? options
          : Object.values(options || {});
        return (list || []).reduce((sum: number, ing: any) => {
          if (selected[ing.id]) return sum + ing.price;
          return sum;
        }, 0);
      },
    );

    const $calculatedPrice = combine(
      input.basePrice,
      $sizeCost,
      $extrasCost,
      (base, size, extras) => {
        return (base || 0) + (size || 0) + (extras || 0);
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
      size: {
        $options: input.sizes,
        $size: facets.size.$size,
        setSize: facets.size.setSize,
      },
      dough: {
        $options: input.doughs,
        $dough: facets.dough.$dough,
        setDough: facets.dough.setDough,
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
