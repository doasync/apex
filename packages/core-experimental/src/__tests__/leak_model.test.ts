import { describe, it } from 'node:test';
import { model } from '../model';
import { create } from '../instance';
import { define } from '../define';
import { detectLeak } from './utils/leak-detector';
import { createStore, createEvent } from 'effector';

describe('Memory Leak Attack: model', () => {
  // Phase A: Naive Definition Check
  it('Phase A: Model definition should not retain references', async () => {
    await detectLeak(
      () => {
        const definition = model({
          input: {
            field: define.store(0),
          },
        });
        return definition;
      },
      () => {
        // No interaction needed for definition
      },
      () => {
        // No teardown needed for definition
      },
    );
  });

  // Phase B: Interaction - Instance Creation & Destruction
  it('Phase B: Model instance should be garbage collected after destroy', async () => {
    const myModel = model({
      input: {
        count: define.store(0),
      },
      fn: ({ count }) => {
        const inc = createEvent();
        count.on(inc, (s) => s + 1);
        return { inc };
      },
    });

    await detectLeak(
      () => {
        return create(myModel);
      },
      (instance) => {
        instance.inc();
      },
      (instance) => {
        instance.destroy();
      },
    );
  });

  // Phase C: Closure Check - Returned functions
  it('Phase C: Returned functions/methods should not retain instance after destroy', async () => {
    const myModel = model({
      input: {
        count: define.store(0),
      },
      fn: ({ count }) => {
        const inc = createEvent();
        count.on(inc, (s) => s + 1);
        return { inc };
      },
    });

    let methodRef: any;

    await detectLeak(
      () => {
        const instance = create(myModel);
        methodRef = instance.inc; // Hold a reference to a method
        return instance;
      },
      (instance) => {
        instance.inc();
      },
      (instance) => {
        instance.destroy();
        methodRef = null; // Clear external reference
      },
    );
  });

  // Additional Check: External store subscription cleanup
  it('Phase B (Extra): External store subscriptions should be cleaned up', async () => {
    const $external = createStore(0);

    const myModel = model({
      input: {
        ext: define.store(0),
      },
      fn: ({ ext }) => {
        // Subscribe to external store
        ext.watch(() => {});
        return {};
      },
    });

    await detectLeak(
      () => {
        return create(myModel, { input: { ext: $external } });
      },
      () => {
        // trigger update
      },
      (instance) => {
        instance.destroy();
      },
    );
  });
});
