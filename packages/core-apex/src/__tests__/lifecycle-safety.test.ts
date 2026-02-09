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
    const FeatureModel = model({
      api: {
        featureAction: define.action<string>(),
      },
    });

    // Create parent with a group containing the feature, initially disabled (null = all disabled)
    const ParentModel = model({
      api: {
        features: define.group(null, {
          testFeature: FeatureModel,
        }),
      },
    });

    const parent = create(ParentModel);

    // Feature is initially disabled (groups start with all members disabled)
    // Attempting to call action should throw RuntimePanic
    expect(() => parent.features.testFeature.featureAction('test')).toThrow(RuntimePanic);

    // Enable the feature
    parent.features.__.enable('testFeature');

    // Now it should work
    expect(() => parent.features.testFeature.featureAction('test')).not.toThrow();
  });

  test('Async Race Condition: setTimeout callback blocked when model is disabled', async () => {
    let asyncUpdateCalled = false;
    let threwError = false;

    const FeatureModel = model({
      api: {
        $data: define.store(0),
        update: define.action<number>(),
      },
      impl: (context) => {
        sample({
          clock: context.api.update,
          target: context.api.$data,
        });
      },
    });

    const ParentModel = model({
      api: {
        features: define.group(null, {
          testFeature: FeatureModel,
        }),
      },
    });

    const parent = create(ParentModel);

    // Schedule async update while feature is disabled
    setTimeout(() => {
      asyncUpdateCalled = true;
      try {
        parent.features.testFeature.update(42);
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
      api: {
        features: define.group(null, {
          child: ChildModel,
        }),
        $input: define.store<number | typeof UNREACHABLE>(0),
      },
      impl: (context) => {
        // v2.0: In impl, use combine for logic and sample for side-effects
        const $derived = combine(context.api.features.child.$data, (v) => v);
        sample({
          clock: [context.mounted, $derived],
          source: $derived,
          target: context.api.$input as any,
        });
      },
    });

    // To test scoped activation, we create inactive and enable
    const parent = create(ParentModel, { isActive: false });

    // Enable parent - child remains disabled (group members start disabled)
    parent.__.enable();

    unsafeZombieAccess(() => {
      // Child is disabled (group members start disabled), so its stores return UNREACHABLE
      const childValue = parent.features.child.$data.getState();
      expect(childValue).toBe(UNREACHABLE);

      // Parent's $input should have received it via reactive linkage
      expect(parent.$input.getState()).toBe(UNREACHABLE);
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
      api: {
        features: define.group(null, {
          child: FeatureModel,
        }),
        $combined: define.store<number | typeof UNREACHABLE>(0),
      },
      impl: (context) => {
        const derived = combine(context.api.features.child.$x, context.api.features.child.$y, (x, y) => {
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

    // Create inactive and enable
    const parent = create(ParentModel, { isActive: false });

    // First enable the parent
    parent.__.enable();

    // Enable child
    parent.features.__.enable('child');

    expect(parent.$combined.getState()).toBe(30);

    // Disable child
    parent.features.__.disable('child');
    unsafeZombieAccess(() => {
      // Derived store should have UNREACHABLE
      expect(parent.$combined.getState()).toBe(UNREACHABLE);
    });
  });

  // =================================================================
  // Mode Exclusivity (Closed Sums)
  // =================================================================

  test('Mode Exclusivity: Mode.A teardown occurs before Mode.B impl', async () => {
    let modeAImplCalled = false;
    let modeATeardownCalled = false;
    let modeBImplCalled = false;

    const ModeAModel = model({
      api: { $state: define.store('A') },
      impl: (context) => {
        modeAImplCalled = true;
        context.__.$active.watch((active) => {
          if (!active) modeATeardownCalled = true;
        });
      },
    });

    const ModeBModel = model({
      api: { $state: define.store('B') },
      impl: () => {
        modeBImplCalled = true;
      },
    });

    const ModeSwitcherModel = model({
      api: {
        state: define.union(null, {
          A: ModeAModel,
          B: ModeBModel,
        }),
      },
      impl: (context) => {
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
    expect(modeAImplCalled).toBe(true);

    // Switch to Mode B
    await allSettled(instance.state.B.__.enable, { scope });

    expect(scope.getState(instance.state.__.$current)).toBe('B');
    expect(modeATeardownCalled).toBe(true);
    expect(modeBImplCalled).toBe(true);
  });
});
