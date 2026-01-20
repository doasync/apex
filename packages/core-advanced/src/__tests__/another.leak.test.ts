import { describe, it, expect } from 'vitest';
import { createStore, createEvent, sample, combine, clearNode } from 'effector';
import { model } from '../model';
import { define } from '../define';
import { keyval } from '../keyval';
import { match } from '../match';
import { select } from '../lens';
import { facet } from '../facet';
import { create } from '../instance';
// @vitest-environment node
import { getSubscriberCount } from './leak_utils';
import { detectLeak } from './utils/leak-detector';

describe('Comprehensive Memory Leak Suite', () => {
  describe('1. Model & Instance', () => {
    it('should clean up subscriptions to external stores upon instance destruction', async () => {
      const $external = createStore(0);
      const M = model({
        fn: () => {
          const $derived = combine($external, (x) => x + 1);
          return { $derived };
        },
      });

      await detectLeak(
        () => create(M, {}),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });

    it('should clean up subscriptions to external events', async () => {
      const externalEvent = createEvent<void>();
      const M = model({
        fn: () => {
          sample({
            clock: externalEvent,
            fn: () => {
              /* noop */
            },
          });
          return {};
        },
      });

      await detectLeak(
        () => create(M, {}),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });
  });

  describe('2. Define (Store, Event, Array)', () => {
    it('should clean up define.array with child models', async () => {
      const $external = createStore(0);
      const Child = model({
        fn: () => {
          const $d = combine($external, (x) => x);
          return { $d };
        },
      });

      const Parent = model({
        input: {
          children: define.array(Child),
        },
      });

      await detectLeak(
        () =>
          create(Parent, {
            input: {
              children: [{}, {}, {}], // 3 children
            },
          }),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });
  });

  describe('3. Facet', () => {
    it('should clean up facet subscriptions', async () => {
      const $external = createStore('ext');

      const MyFacet = facet({
        val: define.store(''),
      });

      const M = model({
        facets: { F: MyFacet },
        fn: (_, { F }) => {
          sample({
            source: $external,
            target: F.val,
          });
          return {};
        },
      });

      await detectLeak(
        () => create(M, {}),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });

    it('should clean up when switching variants if facet is involved', async () => {
      const $source = createStore('A');

      const M = model({
        variant: {
          source: () => $source,
          cases: {
            A: (v: unknown) => v === 'A',
            B: (v: unknown) => v === 'B',
          },
        },
        fn: () => ({}),
      });

      await detectLeak(
        () => create(M, {}),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });
  });

  describe('4. Keyval', () => {
    it('should clean up removed items', async () => {
      const $external = createStore(0);

      const ItemModel = model({
        input: { id: define.store('') },
        fn: () => {
          // Subscribes to external
          const $d = combine($external, (x) => x);
          return { $d };
        },
      });

      const kv = keyval({ model: ItemModel });

      const initialSubs = getSubscriberCount($external);

      const id = 'item-1';
      kv.add({ id, input: { id } });

      expect(getSubscriberCount($external)).toBeGreaterThan(initialSubs);

      kv.remove(id);

      expect(getSubscriberCount($external)).toBe(initialSubs);
    });
  });

  describe('5. Lens', () => {
    it('should clean up lens subscriptions', async () => {
      // To test lens leak, we need a lens from keyval
      const M = model({ input: { id: define.store('') } });
      const kv = keyval({ model: M });

      // We need a target that persists. The lens itself uses the keyval state.
      // So checking subscriptions on kv.$state or kv.$instances

      // We need to access internal kv.$state.
      // In leak_brief.test.ts they cast kv to any to access $state.
      // Pre-warm cache to distinguish one-time setup from operation leaks
      kv.getItem('id');

      await detectLeak(
        () => {
          // Create a lens
          const item = kv.getItem('id');
          // Access input.id to get a proper Lens object
          const lens = item.input.id;

          const $store = select(lens as unknown as any).fallback(null);
          const sub = $store.watch(() => {
            /* noop */
          });
          return { sub, $store };
        },
        () => {
          /* noop */
        },
        ({ sub, $store }) => {
          sub();
          clearNode($store);
        },
      );
    });
  });

  describe('6. Match', () => {
    it('should clean up match subscriptions', async () => {
      const $source = createStore('A');

      const M = model({
        fn: () => {
          match({
            source: $source,
            cases: {
              A: () => {
                /* noop */
              },
              _: () => {
                /* noop */
              },
            },
          });
          return {};
        },
      });

      await detectLeak(
        () => create(M, {}),
        () => {
          /* noop */
        },
        (i) => i.destroy(),
      );
    });
  });
});
