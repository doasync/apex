import { describe, it, expect } from 'vitest';
import { pizzaModel } from '../products/pizza';
import { create } from '@effector-model/core-experimental';
import { fork } from 'effector';

describe('Pizza Model', () => {
  it('should calculate price correctly from initial data (regression)', () => {
    const data = {
      type: 'pizza',
      name: 'Test Pizza',
      basePrice: 500,
      sizes: [
        { id: 'small', label: 'Small', price: 0 },
        { id: 'large', label: 'Large', price: 200 },
      ],
      defaultSize: 'large',
      doughs: [{ id: 'thin', label: 'Thin' }],
      defaultDough: 'thin',
    };

    const scope = fork();
    const state = pizzaModel.init(data);
    const instance = create(pizzaModel, {
      input: data as any,
      state: state as any,
    }) as any;

    // Check active variant
    expect(scope.getState(instance.activeVariant)).toBe('pizza');

    // Check price
    // Expected: basePrice (500) + sizePrice (200) = 700
    expect(scope.getState(instance.product.$price)).toBe(700);
  });
});
