import { describe, it } from 'node:test';
import { createStore, createEvent } from 'effector';
import { keyval } from '../keyval';
import { define } from '../define';
import { model } from '../model';
import { create } from '../instance';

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
  await new Promise((resolve) => setTimeout(resolve, 0));
  gc();
  await new Promise((resolve) => setTimeout(resolve, 50));
  gc();
  await new Promise((resolve) => setTimeout(resolve, 100));
  gc();
}

describe('Memory Leak: Closure Trap', () => {
  it('Phase A: Child instance should be collected when removed from Parent (keyval)', async () => {
    let childRef: any;

    const ChildModel = model({
      input: { id: define.store('') },
      impl: ({ id }) => {
        // Closure that uses input
        const logId = () => console.log(id.getState());
        return { logId };
      },
    });

    const kv = keyval({ model: ChildModel });

    // Add child
    kv.add({ id: 'child-1', input: { id: 'child-1' } });

    // Get child instance
    let instances: any = (kv as any).$instances.getState();
    let child = instances['child-1'];

    if (!child) throw new Error('Child not found');
    childRef = new WeakRef(child);

    // Clear local references
    child = null;
    instances = null;

    // Remove child
    kv.remove('child-1');

    // GC
    await runGC();

    // Check
    if (childRef.deref()) {
      throw new Error(
        'Memory Leak: Child instance retained after removal from keyval',
      );
    }

    // Cleanup
    kv.reset();
  });

  it('Phase B: Child instance should be collected when Parent is destroyed (via reset)', async () => {
    let childRef: any;

    const ChildModel = model({
      input: { id: define.store('') },
      impl: ({ id }) => {
        const logId = () => console.log(id.getState());
        return { logId };
      },
    });

    const kv = keyval({ model: ChildModel });

    kv.add({ id: 'child-2', input: { id: 'child-2' } });

    let instances: any = (kv as any).$instances.getState();
    let child = instances['child-2'];
    childRef = new WeakRef(child);

    // Clear local references
    child = null;
    instances = null;

    // Destroy parent (reset clears all)
    kv.reset();

    await runGC();

    if (childRef.deref()) {
      throw new Error(
        'Memory Leak: Child instance retained after parent reset',
      );
    }
  });

  it('Phase C: External reference to closure should not prevent collection if cleared', async () => {
    // This tests that if we hold a reference to a method, the instance stays alive (expected).
    // But if we drop it, it dies.

    let childRef: any;
    let methodRef: any;

    const ChildModel = model({
      input: { id: define.store('') },
      impl: ({ id }) => {
        const logId = () => {
          return id.getState();
        };
        return { logId };
      },
    });

    const kv = keyval({ model: ChildModel });
    kv.add({ id: 'child-3', input: { id: 'child-3' } });

    let instances: any = (kv as any).$instances.getState();
    let child = instances['child-3'];
    childRef = new WeakRef(child);

    // Hold reference to method
    methodRef = (child as any).logId;

    // Clear local references
    child = null;
    instances = null;

    // Remove child
    kv.remove('child-3');

    await runGC();

    // The child instance wrapper might be collected even if we hold the method,
    // because method captures `id` store, not the wrapper object.
    // So we don't assert that it is alive here.

    // Drop method ref
    methodRef = null;

    await runGC();

    if (childRef.deref()) {
      throw new Error(
        'Memory Leak: Child instance retained after method reference cleared',
      );
    }

    kv.reset();
  });
});
