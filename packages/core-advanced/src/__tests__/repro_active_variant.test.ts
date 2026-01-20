import { describe, it, expect } from 'vitest';
import { createStore, createEvent, allSettled, fork } from 'effector';
import { model, implement } from '../model';
import { keyval, union } from '../keyval';
import { select } from '../lens';

describe('Active Variant Reactivity', () => {
  it('should propagate activeVariant changes to $state', async () => {
    // 1. Define Models
    const typeA = model({
      input: { type: 'a' },
      fn: () => ({ name: 'Type A' }),
    });

    const typeB = model({
      input: { type: 'b' },
      fn: () => ({ name: 'Type B' }),
    });

    const myUnion = union({
      a: typeA,
      b: typeB,
    });

    const kv = keyval({ model: myUnion });

    const scope = fork();

    // 2. Add Item (Type A)
    await allSettled(kv.add, {
      scope,
      params: {
        id: '1',
        variant: 'a',
        input: { type: 'a' },
      },
    });

    // 3. Verify Initial State
    const state1 = scope.getState(kv.$state);
    expect(state1['1']).toBeDefined();
    // activeVariant is stored in $state by traverseAndBind
    expect(state1['1'].activeVariant).toBe('a');

    const activeVariants = scope.getState(kv.$activeVariants);
    expect(activeVariants['1']).toBe('a');

    // 4. Verify Lens
    const item = kv.getItem('1');
    // activeVariant lens should resolve to 'a'
    const lensStore = select(item.activeVariant).fallback(null);
    expect(scope.getState(lensStore as any)).toBe('a');

    // 5. Note: Keyval doesn't easily support changing variant dynamically
    // because "variant" in union is usually fixed at creation or requires
    // full re-creation of instance if the model definition changes (which union implies).
    // However, if the variant logic is based on input fields, it might change?
    // BUT keyval 'union' logic selects the model definition at creation time based on variant/type.
    // Once created, the instance is of 'typeA'. It cannot become 'typeB' because they might have different shapes.

    // In Fast Food app, are variants changing?
    // "Most E2E tests (22/31) fail because they cannot find UI elements... Match component... relies on useLens(model.activeVariant, null)"

    // If the item is added, it has a variant. If it renders with correct variant, good.
    // The issue "Match is returning null or failing to update when the variant changes"
    // implies variant MIGHT change, OR it's just not being read correctly initially.

    // If I use the same test but with `useLens` logic simulation.
  });
});
