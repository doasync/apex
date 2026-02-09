/**
 * Section 7.7: Adapter Transformations
 *
 * Tests for .map() method with input/output transformations and lifecycle linkage.
 * Coverage:
 * - Input mapping (actions/effects) using .prepend()
 * - Output mapping (stores/events) using .map()
 * - Adapter lifecycle linkage
 * - UNREACHABLE propagation when original model is disabled
 */

import { describe, test, expect, vi } from 'vitest';
import { fork, allSettled, createStore, createEffect, sample, createEvent } from 'effector';
import { model, define, create, UNREACHABLE, unsafeZombieAccess } from '../../index';

describe('Section 7.7: Adapter Transformations', () => {
  // =================================================================
  // Input Mapping with .prepend()
  // =================================================================

  test('Action adapter with prepend transformation', async () => {
    const CounterModel = model({
      api: {
        $count: define.store(0),
        increment: define.action<number>(),
      },
      impl: ({ api }) => {
        sample({
          clock: api.increment,
          source: api.$count,
          fn: (count, payload) => count + payload,
          target: api.$count,
        });
      },
    });

    const counter = create({ model: CounterModel });
    const scope = fork();

    const doubledCounter = counter.map({
      increment: (value: number) => value * 2,
    });

    await allSettled(counter.increment, { scope, params: 1 });
    expect(scope.getState(counter.$count)).toBe(1);

    await allSettled(doubledCounter.increment, { scope, params: 1 });
    expect(scope.getState(counter.$count)).toBe(3);
  });

  test('Effect adapter with prepend transformation', async () => {
    const effectHandler = vi.fn();

    const UserModel = model({
      api: {
        fetchUser: define.effect<number, { userId: number; timestamp: number }>(),
      },
      impl: ({ api }) => {
        // Wire the effect handler - receives transformed params
        api.fetchUser.use(async (params) => {
          const { userId, timestamp } = params as { userId: number; timestamp: number };
          effectHandler({ userId, timestamp });
          return { userId, timestamp };
        });
      },
    });

    const user = create({ model: UserModel });
    const scope = fork();

    const taggedUser = user.map({
      fetchUser: (id) => ({ userId: (id as number) * 10, timestamp: 123456 }), // Transform input
    });

    await allSettled(taggedUser.fetchUser, { scope, params: 123 });
    // The transformed params should be passed to the handler
    // id=123 -> transformed to { userId: 1230, timestamp: 123456 }
    expect(effectHandler).toHaveBeenCalledWith({ userId: 1230, timestamp: 123456 });
  });

  // =================================================================
  // Output Mapping with .map()
  // =================================================================

  test('Store adapter with map transformation', async () => {
    const CounterModel = model({
      api: {
        $count: define.store(0),
        increment: define.action<number>(),
      },
      impl: ({ api }) => {
        sample({
          clock: api.increment,
          source: api.$count,
          fn: (count, payload) => count + payload,
          target: api.$count,
        });
      },
    });

    const counter = create({ model: CounterModel });
    const scope = fork();

    const squaredCounter = counter.map({
      $count: (value: number) => value * value,
    });

    expect(scope.getState(squaredCounter.$count)).toBe(0);

    await allSettled(counter.increment, { scope, params: 2 });
    expect(scope.getState(counter.$count)).toBe(2);
    expect(scope.getState(squaredCounter.$count)).toBe(4);

    await allSettled(counter.increment, { scope, params: 3 });
    expect(scope.getState(counter.$count)).toBe(5);
    expect(scope.getState(squaredCounter.$count)).toBe(25);
  });

  test('Event adapter with map transformation', async () => {
    const EventModel = model({
      api: {
        trigger: define.event<number>(),
        fire: define.event<number>(),
      },
      impl: ({ api }) => {
        const fire = createEvent<number>();
        sample({ clock: fire, target: api.trigger });
        return { fire };
      },
    });

    const eventModel = create({ model: EventModel });
    const scope = fork();

    const transformedModel = eventModel.map({
      trigger: (value: number) => value * 10,
    });

    // Use a store to collect payloads reactively within the scope
    const $payloads = createStore<number[]>([]);
    sample({
      clock: transformedModel.trigger,
      source: $payloads,
      fn: (list, val) => [...list, val],
      target: $payloads,
    });

    await allSettled(eventModel.fire, { scope, params: 5 });
    expect(scope.getState($payloads)).toEqual([50]);
  });

  // =================================================================
  // Adapter Lifecycle Linkage
  // =================================================================

  test('Adapter properties become UNREACHABLE when original model is disabled', async () => {
    const CounterModel = model({
      api: { $count: define.store(5) },
    });

    const counter = create({ model: CounterModel });
    const scope = fork();

    const adapter = counter.map({
      $count: (value: number) => value * 2,
    });

    expect(scope.getState(adapter.$count)).toBe(10);

    await allSettled(counter.__.disable, { scope });

    unsafeZombieAccess(() => {
      expect(scope.getState(adapter.$count)).toBe(UNREACHABLE);
    });

    await allSettled(counter.__.enable, { scope });
    expect(scope.getState(adapter.$count)).toBe(10);
  });

  test('Adapter throws ZOMBIE error when calling action on disabled model', async () => {
    const CounterModel = model({
      api: { increment: define.action<void>() },
    });

    const counter = create({ model: CounterModel });
    const scope = fork();

    const adapter = counter.map({
      increment: () => {},
    });

    await allSettled(counter.__.disable, { scope });

    expect(() => adapter.increment()).toThrow(/ZOMBIE ACCESS/);
  });

  // =================================================================
  // Combined Transformations
  // =================================================================

  test('Multiple transformations in single adapter', async () => {
    const ComplexModel = model({
      api: {
        $value: define.store(0),
        add: define.action<number>(),
      },
      impl: ({ api }) => {
        sample({ clock: api.add, source: api.$value, fn: (v, p) => v + p, target: api.$value });
      },
    });

    const complex = create({ model: ComplexModel });
    const scope = fork();

    const transformed = complex.map({
      $value: (val: number) => val * 2,
      add: (val: number) => val * 2,
    });

    await allSettled(complex.add, { scope, params: 5 });
    expect(scope.getState(transformed.$value)).toBe(10);

    await allSettled(transformed.add, { scope, params: 2 });
    expect(scope.getState(complex.$value)).toBe(9);
    expect(scope.getState(transformed.$value)).toBe(18);
  });
});
