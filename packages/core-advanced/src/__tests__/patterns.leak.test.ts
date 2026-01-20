import { describe, it, expect } from 'vitest';
import { createStore, createEvent, sample, clearNode } from 'effector';
import { model } from '../model';
import { define } from '../define';
import { keyval } from '../keyval';
import { match } from '../match';
import { facet } from '../facet';
import { create } from '../instance';
import { createCursor } from '../list';
// @vitest-environment node
import { getSubscriberCount } from './leak_utils';
import { detectLeak } from './utils/leak-detector';

describe('Complex Patterns Memory Leak', () => {
  describe('1. Polymorphic List (Union/Match)', () => {
    it('should clean up items in a polymorphic list', async () => {
      const $external = createStore(0);

      const ItemModel = model({
        input: {
          type: define.store('A'),
          id: define.store(''),
        },
        fn: ({ type }) => {
          match({
            source: type,
            cases: {
              A: () => {
                sample({
                  source: $external,
                  target: createEvent(),
                });
              },
              B: () => {
                sample({
                  source: $external,
                  target: createEvent(),
                });
              },
            },
          });
          return {};
        },
      });

      const ListModel = model({
        fn: () => {
          const kv = keyval({ model: ItemModel });
          return { kv };
        },
      });

      await detectLeak(
        () => {
          const instance = create(ListModel, {});
          return instance;
        },
        async (instance: any) => {
          const kv = instance.kv;
          kv.add({ id: '1', input: { id: '1', type: 'A' } });
          kv.add({ id: '2', input: { id: '2', type: 'B' } });
          // Wait for potential effects or updates if async (not here)

          // Remove items
          kv.remove('1');
          kv.remove('2');
        },
        (i: any) => i.destroy(),
      );
    });
  });

  describe('2. Facet Integration', () => {
    it('should clean up facet applied to a model', async () => {
      const $external = createStore(0);

      const Trait = facet({
        handler: define.event<void>(),
      });

      const ModelWithTrait = model({
        facets: { trait: Trait },
        fn: (_, { trait }) => {
          sample({
            clock: $external,
            target: trait.handler,
          });
          return {};
        },
      });

      await detectLeak(
        () => create(ModelWithTrait, {}),
        () => {
          /* noop */
        },
        (i: any) => i.destroy(),
      );
    });
  });

  describe('3. View Selection (Cursor) Leak', () => {
    it('should clean up when item removed from list, even if cursor existed', async () => {
      const $external = createStore(0);

      const Item = model({
        input: { id: define.store(''), val: define.store(0) },
        fn: () => {
          // Item listens to external
          sample({ clock: $external, target: createEvent() });
          return {};
        },
      });

      const List = model({
        fn: () => {
          const kv = keyval({ model: Item });
          return { kv };
        },
      });

      await detectLeak(
        () => {
          const instance = create(List, {});
          return instance;
        },
        async (instance: any) => {
          const kv = instance.kv;
          kv.add({ id: '1', input: { id: '1', val: 10 } });

          // Create a cursor that includes this item
          // type-coverage:ignore-next-line
          const cursor = createCursor(kv).filter((item: any) =>
            item.val.map((v: number) => v > 5),
          );

          // Ensure cursor is active/subscribed
          const sub = cursor.$items.watch(() => {
            /* noop */
          });

          // Remove item
          kv.remove('1');

          // Cleanup cursor subscription
          sub();
          // Cursor itself is not destroyed explicitly here, but we check if item cleanup worked
        },
        (i: any) => i.destroy(),
      );
    });

    it('should clean up cursor internal subscriptions when destroyed', async () => {
      const Item = model({ input: { id: define.store('') }, fn: () => ({}) });
      const List = model({ fn: () => ({ kv: keyval({ model: Item }) }) });

      const instance = create(List, {});
      const list = instance.kv;

      const initialSubs = getSubscriberCount((list as any).$items);

      // Create a derived cursor using filter
      // Note: createCursor(list) creates eager stores ($size, $isEmpty) that subscribe to list.$items
      const root = createCursor(list);
      const cursor = root.filter(() => true);

      const sub = cursor.$items.watch(() => {
        /* noop */
      }); // Keep cursor alive

      // Subs on list.$items:
      // 1. root.$size
      // 2. root.$isEmpty
      // 3. cursor.$items (derived via combine)
      expect(getSubscriberCount((list as any).$items)).toBe(initialSubs + 3);

      // Cleanup
      sub();
      clearNode(cursor.$items); // Clears the filtered store

      // We also need to clear root's derived stores to strictly return to initial state
      clearNode(root.$size);
      clearNode(root.$isEmpty);

      expect(getSubscriberCount((list as any).$items)).toBe(initialSubs);
    });
  });
});
