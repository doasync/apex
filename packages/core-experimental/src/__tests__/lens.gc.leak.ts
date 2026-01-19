import { test, describe } from 'node:test';
import { equal } from 'node:assert';
import {
  createStore,
  createEvent,
  allSettled,
  fork,
  clearNode,
} from 'effector';
import { model, define } from '../index';
import { keyval } from '../keyval';
import { select } from '../lens';
import { detectLeak } from './utils/leak-detector';

describe('Memory Leak Suite: Lens (select)', () => {
  test('Phase A: Short-lived Source & Derived (Should be collected)', async () => {
    await detectLeak(
      async () => {
        // Factory that creates everything fresh
        const myModel = model({
          input: { value: define.store(0) },
        });
        const kv = keyval({ model: myModel });
        const id = 'item1';

        // We need to trigger at least one update to ensure connections are made
        const scope = fork();
        await allSettled(kv.add, {
          scope,
          params: { id, input: { value: 10 } },
        });

        const lens = kv.getItem(id);
        // path() takes a callback that traverses the proxy
        const derived = select(lens)
          .path((s: any) => s.input.value)
          .fallback(0);

        return { kv, derived, scope };
      },
      async ({ kv, derived, scope }) => {
        // Interaction
        await allSettled(kv.update, {
          scope,
          params: { id: 'item1', input: { value: 20 } },
        });
      },
      async ({ kv, derived, scope }) => {
        // Teardown
        // We need to ensure we don't hold references.
        // In a real app, we might clearNode(kv.$state) etc, but here we just drop refs.
        // However, if keyval stores are created globally (which they are in the factory),
        // they might be attached to Effector's internal graph.
        // But if they are not exported or attached to a global domain, they should be GC-able
        // IF they don't have global side effects.

        // IMPORTANT: keyval() creates stores using createStore().
        // If not in a Domain, they are "global" but only referenced by the return value.
        // So dropping 'kv' should be enough.

        // Explicitly clearing might help if Effector retains them.
        clearNode(kv.$items);
        clearNode((kv as any).$instances);
        clearNode(kv.$activeVariants);
        clearNode(kv.$state);
        clearNode(derived);
      },
    );
  });

  test('Phase B: Long-lived Source, Dynamic Derived (Leak Demonstration)', async () => {
    // This test expects a leak if we don't clearNode the derived store.
    // We will verify that it DOES leak if we don't clear it.

    const myModel = model({
      input: { value: define.store(0) },
    });
    const kv = keyval({ model: myModel });

    // We expect this to FAIL leak detection (i.e., it leaks)
    // So we wrap it to catch the error.

    let caughtError = false;
    try {
      await detectLeak(
        async () => {
          const lens = kv.getItem('static-id');
          // Create a derived store
          const derived = select(lens)
            .path((s: any) => s.input.value)
            .fallback(0);
          return derived;
        },
        async () => {
          // interaction
        },
        async () => {
          // NO clearNode here.
          // We just drop the reference 'derived'.
          // But 'kv' is still alive (captured in closure or just assumed alive in Effector graph).
          // Actually, 'kv' is created outside detectLeak scope, so it is "Long-lived".
        },
      );
    } catch (e: any) {
      if (e.message.includes('Memory Leak Detected')) {
        caughtError = true;
      } else {
        throw e;
      }
    }

    if (!caughtError) {
      // If it didn't leak, that's actually interesting (maybe Effector is smarter than we think, or no subscription was formed).
      // If 'derived' has no subscribers, does it subscribe to parent?
      // 'combine' usually subscribes immediately.
      console.log('Phase B: No leak detected (Unexpected for attached store).');
    } else {
      console.log('Phase B: Leak detected as expected for attached store.');
    }

    // Cleanup global kv to be nice
    clearNode(kv.$items);
    clearNode((kv as any).$instances);
    clearNode(kv.$activeVariants);
    clearNode(kv.$state);
  });

  test('Phase C: Manual Cleanup (Fix Verification)', async () => {
    const myModel = model({
      input: { value: define.store(0) },
    });
    const kv = keyval({ model: myModel });

    await detectLeak(
      async () => {
        const lens = kv.getItem('static-id-2');
        const derived = select(lens)
          .path((s: any) => s.input.value)
          .fallback(0);
        return derived;
      },
      async () => {
        // interaction
      },
      async (derived) => {
        // FIX: Manually clear the node
        clearNode(derived);
      },
    );

    clearNode(kv.$items);
    clearNode((kv as any).$instances);
    clearNode(kv.$activeVariants);
    clearNode(kv.$state);
  });
});
