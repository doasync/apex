import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, fork, allSettled, sample } from 'effector';
import { model, define, create } from './apex-models';

describe('Apex Models Concurrency/SSR Safety', () => {
  it('should maintain independent modes in different scopes', async () => {
    // 1. Define Model
    const ModeA = model({
      props: { $name: define.store('A') },
    });

    const ModeB = model({
      props: { $name: define.store('B') },
    });

    const Switcher = model({
      props: {
        $mode: define.store('A'),
        switchMode: define.event<string>(),
      },
      modes: {
        group: {
          source: (s) => s.$mode,
          cases: { A: ModeA, B: ModeB },
        },
      },
      impl: (scope) => {
        sample({
          clock: scope.switchMode,
          target: scope.$mode,
        });
      },
    });

    const instance = create(Switcher);

    const scope1 = fork();
    const scope2 = fork();

    // 2. Switch Scope 1 to B
    await allSettled(instance.switchMode, {
      scope: scope1,
      params: 'B',
    });

    // 3. Verify Scope 1 is B
    expect(scope1.getState(instance.$mode)).toBe('B');

    // 4. Verify Scope 2 is still A
    expect(scope2.getState(instance.$mode)).toBe('A');
  });

  it('should destroy logic for other scopes (BUG)', async () => {
    // Recreate scenario where Mode A has logic.
    const logSpy = vi.fn();
    const logFx = createEvent<string>();
    logFx.watch(logSpy);

    const ModeA = model({
      props: { trigger: define.event<void>() },
      impl: (scope) => {
        sample({ clock: scope.trigger, fn: () => 'A', target: logFx });
      },
    });

    const ModeB = model({ props: {} }); // empty

    const Switcher = model({
      props: {
        $mode: define.store('A'),
        switchMode: define.event<string>(),
      },
      modes: {
        group: {
          source: (s) => s.$mode,
          cases: { A: ModeA, B: ModeB },
        },
      },
      impl: (scope) => {
        sample({ clock: scope.switchMode, target: scope.$mode });
      },
    });

    const instance = create(Switcher); // Singleton

    const scope1 = fork();
    const scope2 = fork();

    // Verify Scope 2 works initially (Mode A)
    await allSettled(instance.group.A.trigger, { scope: scope2 });
    expect(logSpy).toHaveBeenCalledTimes(1);

    // Now Scope 1 switches to B
    await allSettled(instance.switchMode, { scope: scope1, params: 'B' });

    // Scope 1 is in B. Scope 2 is in A (state-wise).
    expect(scope1.getState(instance.$mode)).toBe('B');
    expect(scope2.getState(instance.$mode)).toBe('A');

    // Now Scope 2 tries to trigger A logic again.
    // IF my hypothesis is correct, Scope 1 destroyed the logic for A globally.
    // So this should fail (or do nothing).

    logSpy.mockClear();
    await allSettled(instance.group.A.trigger, { scope: scope2 });

    if (logSpy.mock.calls.length === 0) {
      console.log('BUG REPRODUCED: Scope 1 destroyed logic for Scope 2');
    }
    expect(logSpy).toHaveBeenCalledTimes(1);
  });
});
