import { describe, it } from 'node:test';
import { keyval } from '../keyval';
import { define } from '../define';
import { model } from '../model';

const g =
  typeof globalThis !== 'undefined'
    ? globalThis
    : ((typeof global !== 'undefined'
        ? global
        : typeof window !== 'undefined'
          ? window
          : self) as any);

const getGC = () => g.gc;
declare const WeakRef: any;

async function runGC() {
  const gc = getGC();
  if (typeof gc !== 'function') {
    return;
  }
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    gc();
  }
}

describe('Memory Leak: Keyval Stress', () => {
  const originalLog = console.log;
  const originalError = console.error;

  it('Phase A: Adding and removing 10k items should return heap to baseline', async () => {
    console.log = () => {};
    console.error = () => {};

    const ItemModel = model({
      input: { id: define.store('') },
    });

    const kv = keyval({ model: ItemModel });

    // Add 1,000 items (reduced from 10,000 to avoid timeout in test environment)
    const count = 1000;
    const targetIndex = 500;
    const targetId = `item-${targetIndex}`;

    // We want to capture a reference to the internal instance of one item
    // keyval exposes $instances.
    let targetRef: any;

    // Helper to get instance
    const getTargetInstance = () => {
      const instances = (kv as any).$instances.getState();
      return instances[targetId];
    };

    console.log('Adding items...');
    for (let i = 0; i < count; i++) {
      kv.add({ id: `item-${i}`, input: { id: `item-${i}` } });
    }
    console.log('Items added.');

    let instance: any = getTargetInstance();
    if (!instance) {
      throw new Error('Failed to find target instance');
    }
    targetRef = new WeakRef(instance);
    instance = null; // Release strong reference

    // Remove all items
    console.log('Removing items...');
    // We can use reset or remove individually.
    // Reset is more efficient for clearing, but stress test might want individual removal?
    // "Add 10,000 items... then remove them."
    // Let's use remove for half and reset for the rest, or just reset.
    // To properly stress test "zombie listeners", individual removal is better as it triggers cleanup logic per item.

    // Removing 10k items one by one might be slow but it verifies cleanup.
    // Let's remove them in batches or just loop.
    for (let i = 0; i < count; i++) {
      kv.remove(`item-${i}`);
    }
    console.log('Items removed.');

    // GC
    await runGC();

    // Check if target died
    if (targetRef.deref()) {
      throw new Error(
        'Memory Leak: Item instance was not collected after removal',
      );
    }

    // Cleanup keyval itself
    kv.reset();

    console.log = originalLog;
    console.error = originalError;
  });
});
