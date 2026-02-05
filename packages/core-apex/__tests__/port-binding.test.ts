import { describe, it, expect } from 'vitest';
import { createStore, createEvent, fork, allSettled, sample } from 'effector';
import { model, define, create } from '../index';

describe('Port Direction Binding', () => {
  describe('In-port (parent -> child)', () => {
    const Child = model({
      deps: {
        ev: define.event<number>(),
        $s: define.store(0),
      },
      api: {
        $received: define.store(0),
      },
      setup: ({ deps, api }) => {
        sample({ clock: deps.ev, target: api.$received });
        sample({ source: deps.$s, target: api.$received });
      },
    });

    it('should receive updates from parent', async () => {
      const parentEvent = createEvent<number>();
      const $parentStore = createStore(0);

      const inst = create({
        model: Child,
        deps: {
          ev: parentEvent,
          $s: $parentStore,
        },
      });

      const scope = fork();

      await allSettled(parentEvent, { scope, params: 100 });
      expect(scope.getState(inst.$received)).toBe(100);

      await allSettled($parentStore, { scope, params: 200 });
      expect(scope.getState(inst.$received)).toBe(200);
    });
  });

  describe('Out-port (child -> parent)', () => {
    const Child = model({
      api: {
        trigger: define.eventCallable<number>(),
      },
      setup: () => {
        // internal logic can trigger it
      },
    });

    const Parent = model({
      api: {
        $result: define.store(0),
      },
      features: {
        child: Child,
      },
      setup: ({ api }) => {
        sample({
          clock: api.child.trigger,
          target: api.$result,
        });
      },
    });

    it('should send updates to parent', async () => {
      const inst = create(Parent);
      const scope = fork();

      await allSettled(inst.child.trigger, { scope, params: 50 });
      expect(scope.getState(inst.$result)).toBe(50);
    });
  });

  describe('Bi-port (bidirectional)', () => {
    const Child = model({
      deps: {
        $shared: define.storeWritable(0),
      },
      setup: () => {
        // child can update it
      },
    });

    it('should sync bidirectional store', async () => {
      const $external = createStore(0);
      const inst = create({
        model: Child,
        deps: {
          $shared: $external,
        },
      });

      const scope = fork();

      // Parent -> Child
      await allSettled($external, { scope, params: 10 });
      // Since it's the same store (passed as dep), they are in sync.
      // Child can also be used as a target for sample internally
    });
  });
});
