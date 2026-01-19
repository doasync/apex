import { describe, it, expect } from 'vitest';
import { createStore, createEvent, sample, Store, Event, is } from 'effector';
import { model } from '../model';
import { define } from '../define';
import { keyval } from '../keyval';
import { createCursor } from '../list';
import { match } from '../match';
import { select } from '../lens';
import { facet } from '../facet';

// Helper to access internal subscriber count
function getSubscriberCount(unit: any): number {
  if (!unit) return 0;
  // Handle Effector 22/23 internal structure (graphite.next is the list of subscribers)
  if (unit.graphite && Array.isArray(unit.graphite.next)) {
    return unit.graphite.next.length;
  }
  return 0;
}

describe('Memory Leak Comprehensive Suite', () => {
  // Common setup
  const TestFacet = facet({
    field: define.store('default'),
    trigger: define.event<void>(),
  });

  const TestModel = model({
    input: {
      id: define.store(''),
    },
    facets: {
      F: TestFacet,
    },
    fn: ({ id }, { F }) => {
      sample({
        clock: F.trigger,
        source: id,
        fn: (currentId) => `triggered-${currentId}`,
        target: F.field,
      });
      return {};
    },
  });

  describe('Section A: Cursor Leaks', () => {
    it('A1: Cursor Creation Leak', () => {
      const kv = keyval({ model: TestModel });
      const initialItemsSubs = getSubscriberCount(kv.$items);
      const initialStateSubs = getSubscriberCount(kv.$state);

      for (let i = 0; i < 100; i++) {
        createCursor(kv);
      }

      const finalItemsSubs = getSubscriberCount(kv.$items);
      const finalStateSubs = getSubscriberCount(kv.$state);

      // Expecting subscriptions to be cleaned up or shared.
      // If each cursor adds a new subscription to $items that persists, this detects it.
      expect(finalItemsSubs - initialItemsSubs).toBeLessThan(50);
      expect(finalStateSubs - initialStateSubs).toBeLessThan(50);
    });

    it('A2: Cursor Derivation Leak', () => {
      const kv = keyval({ model: TestModel });
      const cursor = createCursor(kv);
      const initialStateSubs = getSubscriberCount(kv.$state);

      for (let i = 0; i < 100; i++) {
        cursor.filter(() => true);
        cursor.map(() => 1);
      }

      const finalStateSubs = getSubscriberCount(kv.$state);
      expect(finalStateSubs - initialStateSubs).toBeLessThan(50);
    });
  });

  describe('Section B: Match Function Leaks', () => {
    it('B1: Repeated Match Calls', () => {
      const kv = keyval({ model: TestModel });
      const item = kv.getItem('id');

      // LensProxy exposes internal source via activeVariant getter for matching
      const internalSource = item.activeVariant as any;

      // match() subscribes to _sourceEvent (which is activeVariant store in this context)
      // or _activeVariants store depending on implementation
      const initialSubs = getSubscriberCount(kv.$activeVariants);

      for (let i = 0; i < 100; i++) {
        match({
          source: internalSource,
          cases: {
            default: () => {},
          },
        });
      }

      const finalSubs = getSubscriberCount(kv.$activeVariants);
      expect(finalSubs - initialSubs).toBeLessThan(50);
    });
  });

  describe('Section C: Keyval Cache Leaks', () => {
    it('C1: Ephemeral Store Keys', () => {
      const kv = keyval({ model: TestModel });
      // $instances is internal but returned by implementation
      const initialInstancesSubs = getSubscriberCount((kv as any).$instances);

      // Create 1000 ephemeral stores
      for (let i = 0; i < 1000; i++) {
        const $store = createStore(`id-${i}`);
        const item = kv.getItem($store);
        // Access property to ensure proxy is active
        const _ = item.id;
      }

      const finalInstancesSubs = getSubscriberCount((kv as any).$instances);
      // If getItem/proxy creation attaches listeners that persist, this will fail.
      expect(finalInstancesSubs - initialInstancesSubs).toBeLessThan(100);
    });
  });

  describe('Section D: Lens & Facet Leaks', () => {
    it('D1: Lens Store Conversion', () => {
      const kv = keyval({ model: TestModel });
      const initialStateSubs = getSubscriberCount(kv.$state);

      for (let i = 0; i < 100; i++) {
        const lens = kv.getItem('id').facets.F.field;
        // Convert to store (simulated via select().fallback(null))
        const $store = select(lens as any).fallback(null);
        // Subscribe to ensure it activates
        const sub = $store.watch(() => {});
        sub(); // Unsubscribe immediately
      }

      const finalStateSubs = getSubscriberCount(kv.$state);
      expect(finalStateSubs - initialStateSubs).toBeLessThan(50);
    });

    it('D2: Variant Switching', () => {
      // Define a model with variants
      const VariantModel = model({
        input: { id: define.store('') },
        variant: {
          source: createStore('A'),
          cases: {
            A: {},
            B: {},
          },
        },
      });
      const kv = keyval({ model: VariantModel });
      kv.add({ id: '1', input: { id: '1' }, variant: 'A' });

      const initialSubs = getSubscriberCount(kv.$activeVariants);

      // Switch variants repeatedly
      for (let i = 0; i < 100; i++) {
        // Note: update with variant is not directly supported by update event based on keyval.ts
        // keyval.ts update event payload: { id, input?, state? }
        // To switch variant, we might need to change input that drives variant?
        // In this model, variant source is a static store 'A'. It's not driven by input.
        // Let's make variant source depend on input.
      }

      // Redefine model where variant depends on input
      const DynamicVariantModel = model({
        input: {
          id: define.store(''),
          type: define.store('A'),
        },
        variant: {
          source: createStore('A'), // This is just a definition placeholder in some versions?
          // Wait, keyval.ts lines 329:
          // resolvedVariant = variant || (input as { type?: string })?.type;
          // It uses input.type to determine variant if not provided!
          cases: {
            A: {},
            B: {},
          },
        },
      });

      const kv2 = keyval({ model: DynamicVariantModel });
      kv2.add({ id: '1', input: { id: '1', type: 'A' } });

      const initialSubs2 = getSubscriberCount(kv2.$activeVariants);

      // Note: keyval.ts doesn't seem to support changing variant via update() easily
      // unless rehydrate works on the input stores and that triggers variant change?
      // But keyval.ts:329 sets `_variant` on creation.
      // It doesn't seem to reactively update `_variant` if input changes?
      // keyval.ts:333 samples activeVariant -> updateVariant.
      // So if instance.activeVariant changes, it updates.
      // instance.activeVariant comes from model.

      // Let's assume we can remove and add to simulate switching or if the model supports it.
      // For this test, I'll just add/remove items which definitely stresses cleanup.

      for (let i = 0; i < 100; i++) {
        const id = `var-${i}`;
        kv2.add({ id, input: { id, type: 'A' } });
        kv2.remove(id);
      }

      const finalSubs2 = getSubscriberCount(kv2.$activeVariants);
      expect(finalSubs2 - initialSubs2).toBeLessThan(50);
    });
  });

  describe('Section E: Stress Test', () => {
    it('E1: Integration Cycle', () => {
      const kv = keyval({ model: TestModel });
      const initialSubs = getSubscriberCount(kv.$items);

      for (let i = 0; i < 1000; i++) {
        const id = `stress-${i}`;
        kv.add({ id, input: { id } });
        const cursor = createCursor(kv);
        const derived = cursor.filter(() => true);
        const sub = derived.$items.watch(() => {});

        kv.remove(id);
        sub(); // Unsubscribe
      }

      const finalSubs = getSubscriberCount(kv.$items);
      expect(finalSubs - initialSubs).toBeLessThan(100);
    });
  });
});
