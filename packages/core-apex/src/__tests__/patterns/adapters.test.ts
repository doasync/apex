/**
 * Section 7.5: Adapter Functionality Tests
 */

import { describe, test, expect, vi } from 'vitest';
import { is } from 'effector';
import { model, define, create, UNREACHABLE, unsafeZombieAccess } from '../../../index';

describe('Section 7.5: Adapter Functionality (7.5.2)', () => {
  test('should create adapter with .map() store transformation (Liveness)', () => {
    const CounterModel = model({
      api: {
        $count: define.store(0),
        increment: define.action<void>(),
      },
      setup: ({ api }) => {
        api.$count.on(api.increment, (s) => s + 1);
      },
    });

    const counter = create(CounterModel);

    // Create adapter that doubles the store value
    const doubledCounter = counter.map({
      $count: (value: number) => value * 2,
    });

    expect(is.store(doubledCounter.$count)).toBe(true);
    expect(doubledCounter.$count.getState()).toBe(0);

    // Verify Liveness: Update original, adapter updates
    counter.increment();
    expect(counter.$count.getState()).toBe(1);
    expect(doubledCounter.$count.getState()).toBe(2);
  });

  test('should transform action input before execution (Prepend)', () => {
    const CounterModel = model({
      api: {
        $count: define.store(0),
        increment: define.action<number>(),
      },
      setup: ({ api }) => {
        api.$count.on(api.increment, (s, p) => s + p);
      },
    });

    const counter = create(CounterModel);
    const doubledCounter = counter.map({
      increment: (value: number) => value * 2,
    });

    doubledCounter.increment(5); // should add 10 to original
    expect(counter.$count.getState()).toBe(10);
  });

  test('should become UNREACHABLE when original model is disabled (Teardown)', () => {
    const CounterModel = model({
      api: { $count: define.store(5) },
    });

    const counter = create(CounterModel);
    const adapter = counter.map({ $count: (v: number) => v * 2 });

    expect(adapter.$count.getState()).toBe(10);

    // Verify Teardown: Disable original model. Verify adapter store becomes UNREACHABLE.
    counter.__.disable();

    unsafeZombieAccess(() => {
      expect(adapter.$count.getState()).toBe(UNREACHABLE);
    });
  });

  test('should throw ZOMBIE error when calling action through adapter on disabled model', () => {
    const CounterModel = model({
      api: { increment: define.action<void>() },
    });

    const counter = create(CounterModel);
    const adapter = counter.map({ increment: () => {} });

    counter.__.disable();
    expect(() => adapter.increment()).toThrow(/ZOMBIE/);
  });
});
