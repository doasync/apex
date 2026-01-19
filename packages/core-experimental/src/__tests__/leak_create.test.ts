import { test, describe } from 'vitest';
import { create } from '../instance';
import { model } from '../model';
import { define } from '../define';
import { facet } from '../facet';
import { detectLeak } from './utils/leak-detector';

describe('Memory Leak Attack: create', () => {
  const simpleModel = model({
    input: {
      value: define.store(0),
    },
    facets: {
      meta: facet({
        active: define.store(false),
      }),
    },
  });

  test('Phase A: Naive Creation and Destruction', async () => {
    await detectLeak(
      () => create(simpleModel),
      () => {}, // No interaction
      (instance) => instance.destroy(),
    );
  });

  test('Phase B: Interaction (Subscriptions)', async () => {
    await detectLeak(
      () => create(simpleModel),
      (instance) => {
        const sub1 = instance.input.value.watch(() => {});
        const sub2 = instance.facets.meta.active.watch(() => {});

        // Interact with stores
        instance.input.value.getState();
        instance.facets.meta.active.getState();

        sub1.unsubscribe();
        sub2.unsubscribe();
      },
      (instance) => instance.destroy(),
    );
  });

  test('Phase C: Partial Retention', async () => {
    let retainedStore: any;
    try {
      await detectLeak(
        () => create(simpleModel),
        (instance) => {
          // Keep a reference to a store
          retainedStore = instance.input.value;
        },
        (instance) => {
          instance.destroy();
        },
      );
    } finally {
      retainedStore = null;
    }
  });
});
