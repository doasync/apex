import { model, define, create } from '../index';
import { describe, it } from 'vitest';

describe('Performance Benchmark: Access Speed', () => {
  it('should benchmark O(1) access vs Object traversal', () => {
    // 1. Setup Models
    // We use 'any' casting or simpler structure if types are strict about Model vs Facet
    const LeafModel = model({
      input: { value: define.store(0) },
    });
    const MiddleModel = model({
      facets: { leaf: LeafModel },
    });
    const RootModel = model({
      facets: { middle: MiddleModel },
    });

    const instance = create(RootModel) as any;

    // 2. Setup Plain Object Equivalent
    const plainObject = {
      middle: {
        leaf: {
          value: 0,
        },
      },
    };

    const ITERATIONS = 10_000_000;

    // Warmup
    let dummy = 0;
    for (let i = 0; i < 1000; i++) {
      // Access path: instance.facets.middle.facets.leaf.input.value
      // But wait, how does the instance expose facets?
      // In instance.ts:
      // Object.defineProperty(instance, 'facets', { value: facetsMap ... })
      // And facetsMap has getters.
      // Also the AccessorClass defines getters for keys in facets.
      // So instance.middle should work if 'middle' is a facet key.

      // Let's verify the access path.
      // RootModel has facet 'middle'.
      // So instance.middle should be the accessor for MiddleModel.
      // MiddleModel has facet 'leaf'.
      // So instance.middle.leaf should be the accessor for LeafModel.
      // LeafModel has input 'value'.
      // So instance.middle.leaf.value should be the store.

      dummy += instance.middle.leaf.value.getState();
      dummy += plainObject.middle.leaf.value;
    }

    // Benchmark Plain Object
    const startPlain = performance.now();
    for (let i = 0; i < ITERATIONS; i++) {
      dummy += plainObject.middle.leaf.value;
    }
    const endPlain = performance.now();
    const timePlain = endPlain - startPlain;

    // Benchmark Model Access (Deep)
    const startModel = performance.now();
    for (let i = 0; i < ITERATIONS; i++) {
      dummy += instance.middle.leaf.value.getState();
    }
    const endModel = performance.now();
    const timeModel = endModel - startModel;

    // Benchmark Model Access (Shallow)
    // Create a shallow model for comparison
    const ShallowModel = model({
      input: { value: define.store(0) },
    });
    const shallowInstance = create(ShallowModel) as any;

    const startShallow = performance.now();
    for (let i = 0; i < ITERATIONS; i++) {
      dummy += shallowInstance.input.value.getState();
    }
    const endShallow = performance.now();
    const timeShallow = endShallow - startShallow;

    console.log(`
    Benchmark Results (${ITERATIONS.toLocaleString()} iterations):
    --------------------------------------------------
    Plain Object Deep Access: ${timePlain.toFixed(2)}ms
    Model Deep Access:        ${timeModel.toFixed(2)}ms
    Model Shallow Access:     ${timeShallow.toFixed(2)}ms
    --------------------------------------------------
    Ratio (Model/Plain):      ${(timeModel / timePlain).toFixed(2)}x
    Ratio (Deep/Shallow):     ${(timeModel / timeShallow).toFixed(2)}x
    `);
  });
});
