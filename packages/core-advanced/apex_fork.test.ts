import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, fork, allSettled, sample } from 'effector';
import { model, define, create } from './apex-models';

describe('Apex Models Fork Compatibility', () => {
  // Define reused models outside
  const ModeA = model({
    props: { $name: define.store('A') },
  });

  const ModeB = model({
    props: { $name: define.store('B') },
  });

  it('should switch modes when state changes inside a Fork Scope', async () => {
    // 1. Define Model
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

    // 2. Create Instance (Singleton-like usage)
    const instance = create(Switcher);

    // 3. Create Scope
    const scope = fork();

    // 4. Verify initial state in scope
    expect(scope.getState(instance.$mode)).toBe('A');

    // 5. Trigger Switch inside Scope
    await allSettled(instance.switchMode, {
      scope,
      params: 'B',
    });

    // 6. Check Scope State
    expect(scope.getState(instance.$mode)).toBe('B');
  });

  it('should run logic inside the active mode within a Scope', async () => {
    const logFx = createEvent<string>();
    const logSpy = vi.fn();
    logFx.watch(logSpy);

    const ModeB_Logic = model({
      props: { trigger: define.event<void>() },
      impl: (scope) => {
        sample({
          clock: scope.trigger,
          fn: () => 'B triggered',
          target: logFx,
        });
      },
    });

    const EmptyMode = model({ props: { _v: define.val(1) } });

    const Switcher = model({
      props: {
        $mode: define.store('A'),
        toggle: define.event<void>(), // Explicit void
      },
      modes: {
        x: {
          source: (s) => s.$mode,
          cases: { A: EmptyMode, B: ModeB_Logic },
        },
      },
      impl: (scope) => {
        sample({
          clock: scope.toggle,
          fn: () => 'B',
          target: scope.$mode,
        });
      },
    });

    const instance = create(Switcher);
    const scope = fork();

    // Switch to B
    await allSettled(instance.toggle, { scope, params: undefined }); // params explicit just in case
    expect(scope.getState(instance.$mode)).toBe('B');

    // Now trigger event in B
    // @ts-ignore
    await allSettled(instance.x.B.trigger, { scope, params: undefined });

    // If subscription failed, logic not wired
    expect(logSpy).toHaveBeenCalledWith('B triggered');
  });
});
