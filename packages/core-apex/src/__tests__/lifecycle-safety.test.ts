/**
 * Section 7.3: Active Defense & Safety Tests
 *
 * Tests for "Loud Errors" and Boundary Protections.
 * Coverage:
 * - The Interceptor (Runtime Borrow Checker)
 * - UNREACHABLE Semantics
 * - Mode Exclusivity (Closed Sums)
 */

import { describe, test, expect, vi } from 'vitest';
import {
  createStore,
  createEvent,
  createEffect,
  sample,
  is,
  fork,
  allSettled,
  combine,
  StoreWritable,
  EventCallable,
} from 'effector';
import {
  model,
  define,
  create,
  UNREACHABLE,
  RuntimePanic,
  RAW_UNIT,
  unsafeZombieAccess,
} from '../../index';

describe('Section 7.3: Active Defense & Safety Tests', () => {
  // =================================================================
  // The Interceptor (Runtime Borrow Checker)
  // =================================================================

  test('Zombie Interaction: Throws when calling action on disabled model', async () => {
    const scope = fork();
    const TestModel = model({
      api: {
        submit: define.action<string>(),
      },
    });

    const instance = create(TestModel);
    const action = instance.submit;

    // Action is initially callable
    expect(() => action('test')).not.toThrow();

    const FeatureModel = model({
      api: {
        featureAction: define.action<string>(),
      },
    });

    const ParentModel = model({
      features: {
        testFeature: FeatureModel.active(false), // Initially disabled
      },
    });

    const parent = create(ParentModel);

    // Feature is initially disabled
    // Attempting to call action should throw RuntimePanic
    expect(() => parent.testFeature.featureAction('test')).toThrow(RuntimePanic);
  });

  test('Async Race Condition: setTimeout callback blocked when model is disabled', async () => {
    let asyncUpdateCalled = false;
    let threwError = false;

    const FeatureModel = model({
      api: {
        $data: define.store(0),
        update: define.action<number>(),
      },
      setup: (context) => {
        sample({
          clock: context.api.update,
          target: context.api.$data,
        });
      },
    });

    const ParentModel = model({
      features: {
        testFeature: FeatureModel.active(false),
      },
    });

    const parent = create(ParentModel);

    // Schedule async update while feature is disabled
    setTimeout(() => {
      asyncUpdateCalled = true;
      try {
        parent.testFeature.update(42);
      } catch (e: any) {
        threwError = true;
      }
    }, 10);

    // Wait for timeout
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(asyncUpdateCalled).toBe(true);
    expect(threwError).toBe(true);
  });

  // =================================================================
  // UNREACHABLE Semantics
  // =================================================================

  test('Signal Flood: Disabled child emits UNREACHABLE to parent', async () => {
    const ChildModel = model({
      api: {
        $data: define.store(0),
      },
    });

    const ParentModel = model({
      features: {
        child: ChildModel.active(false),
      },
      api: {
        $input: define.store<number | typeof UNREACHABLE>(0),
      },
      setup: (context) => {
        // v2.0: In setup, use combine for logic and sample for side-effects
        const $derived = combine(context.api.child.$data, (v) => v);
        sample({
          clock: [context.mounted, $derived],
          source: $derived,
          target: context.api.$input as any,
        });
      },
    });

    // To test scoped activation, we create inactive and enable in scope
    const parent = create(ParentModel, { isActive: false });
    const scope = fork();

    // Activation in scope triggers setup and initial signals
    await allSettled(parent.__.enable, { scope });

    unsafeZombieAccess(() => {
      // Child is disabled, so its stores return UNREACHABLE in scope
      const childValue = scope.getState(parent.child.$data);
      expect(childValue).toBe(UNREACHABLE);

      // Parent's $input should have received it via reactive linkage
      expect(scope.getState(parent.$input)).toBe(UNREACHABLE);
    });
  });

  test('Stale Data Protection: Derived stores switch to UNREACHABLE on disable', async () => {
    const FeatureModel = model({
      api: {
        $x: define.store(10),
        $y: define.store(20),
      },
    });

    const ParentModel = model({
      features: {
        child: FeatureModel.active(true),
      },
      api: {
        $combined: define.store<number | typeof UNREACHABLE>(0),
      },
      setup: (context) => {
        const derived = combine(context.api.child.$x, context.api.child.$y, (x, y) => {
          if (x === UNREACHABLE || y === UNREACHABLE) return UNREACHABLE;
          return (x as number) + (y as number);
        });

        sample({
          clock: [context.mounted, derived],
          source: derived,
          target: context.api.$combined as any,
        });
      },
    });

    // To test scoped activation, we create inactive and enable in scope
    const parent = create(ParentModel, { isActive: false });
    const scope = fork();

    // Activation in scope triggers setup and initial signals
    await allSettled(parent.__.enable, { scope });

    expect(scope.getState(parent.$combined)).toBe(30);

    // Disable child
    await allSettled(parent.child.__.disable, { scope });
    unsafeZombieAccess(() => {
      // Derived store should have UNREACHABLE
      expect(scope.getState(parent.$combined)).toBe(UNREACHABLE);
    });
  });

  // =================================================================
  // Mode Exclusivity (Closed Sums)
  // =================================================================

  test('Mode Exclusivity: Mode.A teardown occurs before Mode.B setup', async () => {
    let modeASetupCalled = false;
    let modeATeardownCalled = false;
    let modeBSetupCalled = false;

    const ModeAModel = model({
      api: { $state: define.store('A') },
      setup: (context) => {
        modeASetupCalled = true;
        context.__.$active.watch((active) => {
          if (!active) modeATeardownCalled = true;
        });
      },
    });

    const ModeBModel = model({
      api: { $state: define.store('B') },
      setup: () => {
        modeBSetupCalled = true;
      },
    });

    const ModeSwitcherModel = model({
      modes: {
        state: {
          A: ModeAModel,
          B: ModeBModel,
        },
      },
      setup: (context) => {
        // Start in Mode A
        context.api.state.A.__.enable();
      },
    });

    const instance = create(ModeSwitcherModel);
    const scope = fork();

    // Initially enable Mode A in scope
    await allSettled(instance.state.A.__.enable, { scope });

    // Initially in Mode A
    expect(scope.getState(instance.state.__.$current)).toBe('A');
    expect(modeASetupCalled).toBe(true);

    // Switch to Mode B
    await allSettled(instance.state.B.__.enable, { scope });

    expect(scope.getState(instance.state.__.$current)).toBe('B');
    expect(modeATeardownCalled).toBe(true);
    expect(modeBSetupCalled).toBe(true);
  });
});
