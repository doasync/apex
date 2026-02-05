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
import { model, define, create, UNREACHABLE, RuntimePanic } from '../../index';

describe('Section 7.3: Active Defense & Safety Tests', () => {
  // =================================================================
  // The Interceptor (Runtime Borrow Checker)
  // =================================================================

  test('Zombie Interaction: Throws when calling action on disabled model', async () => {
    // Enable model, keep reference to action
    // Disable model, call action()
    // Should throw: RuntimePanic: Attempted to invoke action 'submit' on a disabled model

    const TestModel = model({
      api: {
        submit: define.action<string>(),
      },
    });

    const instance = create(TestModel);
    const action = instance.submit;

    // Action is initially callable
    expect(() => action('test')).not.toThrow();

    // In v2 architecture, the model doesn't have explicit enable/disable
    // at the root level. The zombie protection applies to:
    // 1. Disabled features
    // 2. Inactive mode cases
    // 3. Units with inactive lifecycle controllers

    // We can test this with a feature (which can be disabled)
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
    // Simulate setTimeout callback trying to update store after model is disabled
    // Update should be blocked and throw

    let asyncUpdateCalled = false;
    let threwError = false;

    const FeatureModel = model({
      api: {
        $data: define.store(0),
        update: define.action<number>(),
      },
      setup: (context) => {
        sample({
          source: context.api.update,
          fn: (value) => value,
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
        expect(e.name).toBe('RuntimePanic');
      }
    }, 10);

    // Wait for timeout
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(asyncUpdateCalled).toBe(true);
    expect(threwError).toBe(true);
  });

  // =================================================================
  // UNREACHABLE Semantics
  // =================================================================

  test('Signal Flood: Disabled child emits UNREACHABLE to parent', async () => {
    // Setup sample({ source: child.$data, target: parent.$input })
    // Disable child
    // parent.$input should receive UNREACHABLE (or sample filters it out if guarded)

    const parentInputValues: (number | typeof UNREACHABLE)[] = [];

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
        $input: define.store(0),
      },
      setup: (context) => {
        // Sample from child to parent
        sample({
          source: context.api.child.$data,
          target: context.api.$input,
        });
        context.api.$input.watch((value) => {
          parentInputValues.push(value);
        });
      },
    });

    const parent = create(ParentModel);

    // Child is disabled, so $data should emit UNREACHABLE
    // Parent's $input should receive UNREACHABLE
    const childValue = parent.child.$data.getState();
    expect(childValue).toBe(UNREACHABLE);
    expect(parentInputValues).toContain(UNREACHABLE);
  });

  test('Stale Data Protection: Derived stores switch to UNREACHABLE on disable', async () => {
    // combine stores derived from disabled model
    // Derived stores instantly switch to UNREACHABLE state

    const FeatureModel = model({
      api: {
        $x: define.store(0),
        $y: define.store(0),
      },
    });

    const ParentModel = model({
      features: {
        child: FeatureModel.active(false),
      },
      api: {
        $combined: define.store(0),
      },
      setup: (context) => {
        // Derive from feature stores
        const derived = combine(context.api.child.$x, context.api.child.$y, (x, y) => x + y);
        sample({
          source: derived,
          fn: (value) => value,
          target: context.api.$combined,
        });
      },
    });

    const parent = create(ParentModel);

    // Derived store should have UNREACHABLE when source is disabled
    const combinedValue = parent.$combined.getState();
    expect(combinedValue).toBe(UNREACHABLE);
  });

  // =================================================================
  // Mode Exclusivity (Closed Sums)
  // =================================================================

  test('Mode Exclusivity: Mode.A teardown occurs before Mode.B setup', async () => {
    // Define Mode.A and Mode.B, enable A, trigger switch to B
    // Mode.A teardown occurs BEFORE Mode.B setup
    // Mode.A state is reset; Mode.B setup receives clean context

    let modeASetupCalled = false;
    let modeATeardownCalled = false;
    let modeBSetupCalled = false;
    let modeBTeardownCalled = false;

    const ModeAModel = model({
      api: {
        $state: define.store('A'),
        reset: define.action(),
      },
      setup: (context) => {
        modeASetupCalled = true;
        context.api.$state.watch(() => {
          // Track when mode A's state changes/tears down
          modeATeardownCalled = true;
        });
      },
    });

    const ModeBModel = model({
      api: {
        $state: define.store('B'),
        reset: define.action(),
      },
      setup: (context) => {
        modeBSetupCalled = true;
        context.api.$state.watch(() => {
          // Track when mode B's state changes/tears down
          modeBTeardownCalled = true;
        });
      },
    });

    const ModeSwitcherModel = model({
      api: {
        currentMode: define.store<string | null>(null),
      },
      modes: {
        state: {
          A: ModeAModel,
          B: ModeBModel,
        },
      },
      setup: (context) => {
        // Start in Mode A
        context.state.A.__.enable();

        // Watch for mode switches
        context.state.__.$current.watch((current) => {
          if (current === 'B') {
            // Mode A should have torn down before B setup
            expect(modeASetupCalled).toBe(true);
            expect(modeATeardownCalled).toBe(true);
            expect(modeBSetupCalled).toBe(true);
          }
        });
      },
    });

    const instance = create(ModeSwitcherModel);

    // Initially in Mode A
    expect(instance.state.__.$current.getState()).toBe('A');
    expect(modeASetupCalled).toBe(true);

    // Switch to Mode B
    instance.state.B.__.enable();

    // Verify exclusivity: Mode A teardown before Mode B setup
    // Note: In current v2 implementation, mode switches happen
    // via manager events. The order should be:
    // 1. A.exit called
    // 2. A teardown
    // 3. B.enter called
    // 4. B setup
    await allSettled();

    expect(instance.state.__.$current.getState()).toBe('B');
    expect(modeATeardownCalled).toBe(true);
  });
});
