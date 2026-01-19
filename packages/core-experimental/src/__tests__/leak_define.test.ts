import { describe, it } from 'node:test';
import { define } from '../define';
import { model } from '../model';
import { create } from '../instance';
import { detectLeak } from './utils/leak-detector';

describe('Memory Leak Attack: define', () => {
  // Phase A: Naive Definition Check
  // These are just plain objects, so they should absolutely be GC'd.
  // If these fail, something is fundamentally broken in the JS engine or test runner.

  it('Phase A: define.store() should not leak', async () => {
    await detectLeak(
      () => define.store(0),
      () => {},
      () => {},
    );
  });

  it('Phase A: define.event() should not leak', async () => {
    await detectLeak(
      () => define.event(),
      () => {},
      () => {},
    );
  });

  it('Phase A: define.array() should not leak', async () => {
    await detectLeak(
      () => define.array(define.store(0)),
      () => {},
      () => {},
    );
  });

  // Phase B: Interaction - Usage in Model
  // This tests if the instance created from these definitions is properly cleaned up.

  it('Phase B: Model using define.store should be cleaned up', async () => {
    const myModel = model({
      input: {
        val: define.store(0),
      },
    });

    await detectLeak(
      () => create(myModel),
      (instance: any) => {
        // Accessing the store
        const s = instance.input.val;
      },
      (instance) => instance.destroy(),
    );
  });

  it('Phase B: Model using define.event should be cleaned up', async () => {
    const myModel = model({
      input: {
        evt: define.event(),
      },
    });

    await detectLeak(
      () => create(myModel),
      (instance: any) => {
        // Triggering the event
        // Note: define.event() in input seems to not produce a callable function in current model implementation.
        // We access it to ensure it's referenced.
        const e = instance.input.evt;
      },
      (instance) => instance.destroy(),
    );
  });

  it('Phase B: Model using define.array should be cleaned up', async () => {
    const myModel = model({
      input: {
        list: define.array(define.store(0)),
      },
    });

    await detectLeak(
      () => create(myModel),
      (instance: any) => {
        // Accessing the array structure
        const l = instance.input.list;
      },
      (instance) => instance.destroy(),
    );
  });

  // Phase C: Closure/Internals
  // Checking deeper nesting scenarios.

  it('Phase C: Complex nested definitions (array of arrays) should be cleaned up', async () => {
    const myModel = model({
      input: {
        matrix: define.array(define.array(define.store(0))),
      },
    });

    await detectLeak(
      () => create(myModel),
      (instance: any) => {
        const m = instance.input.matrix;
      },
      (instance) => instance.destroy(),
    );
  });
});
