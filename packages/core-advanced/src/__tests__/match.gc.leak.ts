import { test, describe } from 'node:test';
import * as assert from 'node:assert';
import { createEvent } from 'effector';
import { model } from '../model';
import { keyval, union } from '../keyval';
import { match } from '../match';
import { define } from '../define';
import { detectLeak } from './utils/leak-detector';

// Helper to inspect Effector graph subscribers
const getSubscribers = (unit: any) => {
  if (unit && (unit as any).graphite) {
    // Effector 22/23 internal structure.
    // .next is the list of downstream links.
    return (unit as any).graphite.next.length;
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
        const source = (item as any).activeVariant;
        match({
          source,
          cases: {
            a: () => {
              /* noop */
            },
            b: () => {
              /* noop */
            },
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

    // @ts-ignore accessing internal
    const source = item.activeVariant;
    // @ts-ignore accessing internal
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
          a: () => {
            /* noop */
          },
          b: () => {
            /* noop */
          },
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
    const g = global as any;
    if (g.gc) {
      g.gc();
      await new Promise((r) => setTimeout(r, 50));
      g.gc();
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
    const largeObject: unknown[] = new Array(1000000).fill('leak');

    await detectLeak(
      () => {
        const kv = keyval({ model: UnionModel });
        const itemEvent = createEvent<string>();
        const item = kv.getItem(itemEvent);
        // @ts-ignore accessing internal
        const source = item.activeVariant;

        match({
          source,
          cases: {
            a: () => {
              // Close over largeObject
              console.log((largeObject as string[]).length);
            },
            b: () => {
              /* noop */
            },
          },
        });

        return { item, kv, itemEvent };
      },
      async () => {
        // If we drop largeObject ref here, does match keep it?
      },
      async () => {
        // Cleanup
      },
    );
  });
});
