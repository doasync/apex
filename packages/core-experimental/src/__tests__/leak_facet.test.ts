/**
 * @vitest-environment node
 */
import { sample, createStore } from 'effector';
import { describe, it } from 'vitest';
import { facet } from '../facet';
import { model } from '../model';
import { define } from '../define';
import { create } from '../instance';
import { detectLeak } from './utils/leak-detector';

describe('Memory Leak: Facet', () => {
  it('Phase A (Naive): Facet definition cleanup', async () => {
    await detectLeak(
      () => {
        return facet({
          count: define.store(0),
        });
      },
      () => {},
      () => {},
    );
  });

  it('Phase B (Interaction): Facet applied to model', async () => {
    const counterFacet = facet({
      inc: define.event<void>(),
      count: define.store(0),
    }).use((ctx) => {
      sample({
        clock: ctx.inc,
        source: ctx.count,
        fn: (c) => c + 1,
        target: ctx.count,
      });
    });

    const appModel = model({
      facets: { counter: counterFacet },
    });

    await detectLeak(
      () => {
        const instance = create(appModel);
        return instance;
      },
      async (instance) => {
        instance.facets.counter.inc();
        await new Promise((r) => setTimeout(r, 0));
      },
      (instance) => {
        instance.destroy();
      },
    );
  });

  it('Phase C (Closure): Facet with external references', async () => {
    const globalStore = createStore(0);

    // Facet that interacts with global store
    const leakyFacet = facet({
      ping: define.event<void>(),
    }).use((ctx) => {
      // This sample connects instance event to global store
      // Should be cleaned up by instance.destroy()
      sample({
        clock: ctx.ping,
        fn: () => 1,
        target: globalStore,
      });
    });

    const appModel = model({
      facets: { leaky: leakyFacet },
    });

    await detectLeak(
      () => create(appModel),
      (instance) => {
        instance.facets.leaky.ping();
      },
      (instance) => {
        instance.destroy();
      },
    );
  });
});
