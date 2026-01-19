import { test, describe } from 'node:test';
import * as assert from 'node:assert';
import { createEvent, createStore, sample, Store, Event } from 'effector';
import { model } from '../model';
import { keyval, union } from '../keyval';
import { match } from '../match';
import { define } from '../define';
import { detectLeak } from './utils/leak-detector';

// Helper to inspect Effector graph subscribers
const getSubscribers = (unit: any) => {
  if (unit.graphite) {
    // Effector 22/23 internal structure.
    // .next is the list of downstream links.
    return unit.graphite.next.length;
  }
  return 0;
};

describe('match Memory Leaks', () => {
  const VariantA = model({ input: { val: define.store(0) } });
  const VariantB = model({ input: { text: define.store('') } });
  const UnionModel = union({ a: VariantA, b: VariantB });

  test('Phase A: Naive creation and destruction (Short-lived Source)', async () => {
    await detectLeak(
      () => {
        const kv = keyval({ model: UnionModel });
        const itemEvent = createEvent<string>();
        const item = kv.getItem(itemEvent);

        // We assume item.activeVariant satisfies InternalSource
        // @ts-ignore
        const source = item.activeVariant;

        match({
          source,
          cases: {
            a: () => {},
            b: () => {},
          },
        });

        return { kv, itemEvent };
      },
      async () => {
        // No interaction
      },
      async () => {
        // No explicit cleanup
      },
    );
  });

  test('Phase B: Long-lived Source Leak (The Attack)', async () => {
    const kv = keyval({ model: UnionModel });
    const itemEvent = createEvent<string>();
    const item = kv.getItem(itemEvent);

    // @ts-ignore
    const source = item.activeVariant;
    // @ts-ignore
    const sourceEvent = source._sourceEvent;

    const initialSubs = getSubscribers(sourceEvent);
    console.log('Initial subscribers:', initialSubs);

    const ITERATIONS = 10;
    const CASES_COUNT = 2; // 'a' and 'b'

    // Simulate mounting a component multiple times
    for (let i = 0; i < ITERATIONS; i++) {
      match({
        source,
        cases: {
          a: () => {},
          b: () => {},
        },
      });
    }

    const finalSubs = getSubscribers(sourceEvent);
    console.log('Final subscribers:', finalSubs);

    // Each match call creates one sample per case.
    // So we expect increase of ITERATIONS * CASES_COUNT
    const expectedIncrease = ITERATIONS * CASES_COUNT;

    assert.ok(
      finalSubs >= initialSubs + expectedIncrease,
      `Subscribers should increase by at least ${expectedIncrease}. Got ${finalSubs} (initial: ${initialSubs})`,
    );

    // Garbage Collection Attempt
    if (global.gc) {
      global.gc();
      await new Promise((r) => setTimeout(r, 50));
      global.gc();
    }

    const afterGCSubs = getSubscribers(sourceEvent);
    console.log('After GC subscribers:', afterGCSubs);

    // Since match() returns void and provides no unsubscribe,
    // these subscriptions are permanent leaks on the source.
    if (afterGCSubs >= finalSubs) {
      // This confirms the leak
      console.log(
        'CONFIRMED: Subscribers persisted after GC. match() leaks on long-lived sources.',
      );
    } else {
      throw new Error('Unexpected: Subscribers were collected? How?');
    }
  });

  test('Phase C: Closure Retention', async () => {
    // Check if match keeps large objects alive (it shouldn't if source is collected)
    const largeObject: any = new Array(1000000).fill('leak');

    await detectLeak(
      () => {
        const kv = keyval({ model: UnionModel });
        const itemEvent = createEvent<string>();
        const item = kv.getItem(itemEvent);
        // @ts-ignore
        const source = item.activeVariant;

        match({
          source,
          cases: {
            a: (scope, trigger) => {
              // Close over largeObject
              console.log(largeObject.length);
            },
            b: () => {},
          },
        });

        return { item, kv, itemEvent };
      },
      async () => {
        // If we drop largeObject ref here, does match keep it?
        // Yes, because match handlers are attached to source (kv).
        // And kv is outside detectLeak scope? No, kv is created inside?
        // Wait, if kv is created inside, and we return it (or it's attached to item),
        // then when we drop item, kv should die.
        // If kv dies, match subs die, handler dies, largeObject dies.
        // So this should PASS (not leak) if the source itself is collectible.
      },
      async () => {
        // Cleanup
      },
    );
  });
});
