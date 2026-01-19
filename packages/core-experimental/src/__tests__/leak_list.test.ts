import { test, describe } from 'node:test';
import { createStore } from 'effector';
import { model } from '../model';
import { keyval } from '../keyval';
import { createCursor } from '../list';
import { detectLeak } from './utils/leak-detector';
import { define } from '../define';
import * as assert from 'node:assert';

declare const WeakRef: any;

describe('createCursor Memory Leaks', () => {
  const simpleModel = model({
    input: {
      name: define.store(''),
    },
  });

  test('Phase A: Naive creation and destruction', async () => {
    await detectLeak(
      () => {
        const kv = keyval({ model: simpleModel });
        const cursor = createCursor(kv);
        return { kv, cursor };
      },
      async ({ cursor }) => {
        // No interaction
      },
      async ({ kv, cursor }) => {
        // Cleanup
      },
    );
  });

  test('Phase A (Refined): Cursor wrapper collected, but units might leak', async () => {
    const kv = keyval({ model: simpleModel });

    await detectLeak(
      () => {
        // Create cursor. It attaches to `kv`.
        return createCursor(kv);
      },
      async (cursor) => {
        // Just exist
      },
      async () => {
        // No explicit cleanup available on cursor
      },
    );
  });

  test('Phase B: Interaction', async () => {
    const kv = keyval({ model: simpleModel });

    await detectLeak(
      () => {
        const cursor = createCursor(kv);
        // Add some data to ensure subscriptions are active
        kv.add({ id: '1', input: { name: 'test' } });
        return cursor;
      },
      async (cursor) => {
        // Interaction
        kv.update({ id: '1', input: { name: 'updated' } });
        // Check if cursor sees it
        const size = cursor.$size.getState();
      },
      async () => {
        // Cleanup
      },
    );
  });

  test('Phase C: Derived cursors', async () => {
    const kv = keyval({ model: simpleModel });
    const mainCursor = createCursor(kv);

    await detectLeak(
      () => {
        // Create a derived cursor
        return mainCursor.slice(0, 10);
      },
      async (derived) => {
        // Interaction
        kv.add({ id: '2', input: { name: 'test2' } });
        const size = derived.$size.getState();
      },
      async () => {
        // Cleanup
      },
    );
  });

  test('Phase D: Internal Subscriber Leak (The Real Attack)', async () => {
    const kv = keyval({ model: simpleModel });

    // Helper to get subscriber count
    const getSubscribers = (store: any) => {
      // Effector internal structure: store.graphite.next.links or similar
      // This is brittle and depends on Effector version
      // Assuming Effector 23
      return store.graphite.next.length || 0; // next is array of links (subscriptions)
      // Actually 'next' might be an object or array depending on node type.
      // For a store, 'next' is usually an array of nodes (subscribers).
    };

    const initialSubs = getSubscribers(kv.$items);
    console.log('Initial subscribers:', initialSubs);

    // Create a cursor
    let cursor: any = createCursor(kv);
    const afterCreate = getSubscribers(kv.$items);
    console.log('After create:', afterCreate);

    assert.strictEqual(
      afterCreate > initialSubs,
      true,
      'Cursor creation should add subscribers',
    );

    // Drop cursor
    const weakCursor = new WeakRef(cursor);
    cursor = null;

    // GC
    if (global.gc) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      global.gc();
      await new Promise((resolve) => setTimeout(resolve, 50));
      global.gc();
    }

    // Check if wrapper is gone
    const isCollected = weakCursor.deref() === undefined;
    console.log('Cursor wrapper collected:', isCollected);
    // We expect it might be collected (as seen in Phase A Refined)

    // Check subscribers
    const finalSubs = getSubscribers(kv.$items);
    console.log('Final subscribers:', finalSubs);

    // assert.strictEqual(finalSubs, initialSubs, 'Subscribers should return to initial count after GC');
    // We expect this to FAIL if there is a leak.
    if (finalSubs > initialSubs) {
      throw new Error(
        `LEAK CONFIRMED: Subscribers increased from ${initialSubs} to ${finalSubs} and did not decrease after GC.`,
      );
    }
  });
});
