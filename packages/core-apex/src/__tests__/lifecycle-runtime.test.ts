/**
 * Section 7.2: Runtime Lifecycle & Memory Tests
 *
 * Tests for the 4-Phase Lifecycle, Memory Layout, and DAC.
 * Coverage:
 * - Phase 1: Boot (Static Allocation)
 * - Phase 2: Linking (Instantiation)
 * - Phase 3: Activation (Power Up & DAC)
 * - Phase 4: Teardown (Evaporation)
 */

import { describe, test, expect, vi } from 'vitest';
import {
  fork,
  allSettled,
  is,
  sample,
  type Store,
  type EventCallable,
  createEvent,
} from 'effector';
import { model, define, create, UNREACHABLE, unsafeZombieAccess } from '../../index';

describe('Section 7.2: Runtime Lifecycle & Memory Tests', () => {
  // =================================================================
  // Phase 1: Boot (Static Allocation)
  // =================================================================

  test('Shell Permanence: API references remain stable across enable/disable cycles', () => {
    const TestModel = model({
      api: {
        $data: define.store(0),
        increment: define.action<number>(),
      },
    });

    const instance = create(TestModel);
    const originalStore = instance.$data;
    const originalAction = instance.increment;

    instance.__.disable();
    instance.__.enable();

    expect(instance.$data).toBe(originalStore);
    expect(instance.increment).toBe(originalAction);
  });

  test('High-Z Default: Stores contain initial value before enabling (active by default)', () => {
    const TestModel = model({
      api: {
        $data: define.store('initial'),
      },
    });

    const instance = create(TestModel);
    expect(instance.$data.getState()).toBe('initial');
  });

  // =================================================================
  // Phase 2: Linking (Instantiation)
  // =================================================================

  test('Private Instance Isolation: Child created in impl is valid and materialized', () => {
    const childImplCalled = vi.fn();

    const ChildModel = model({
      api: {
        $childData: define.store('child'),
      },
      impl: () => {
        childImplCalled();
      },
    });

    const ParentModel = model({
      api: {
        $parentData: define.store('parent'),
        child: ChildModel,
      },
      impl: () => {
        const child = create(ChildModel);
        return { child };
      },
    });

    const parent = create(ParentModel);

    expect(childImplCalled).toHaveBeenCalled();
    expect(parent.child).toBeDefined();
    expect(parent.child.$childData.getState()).toBe('child');
  });

  test('Identity Injection: Parent action shared with child has physical pointer equality', () => {
    const childActionValues: number[] = [];

    const ParentModel = model({
      api: {
        parentAction: define.action<number>(),
      },
    });

    const ChildModel = model({
      deps: {
        parentAction: define.action<number>(),
      },
      impl: (context) => {
        // Meticulous: verify we use context.deps
        context.deps.parentAction.watch((value) => {
          childActionValues.push(value);
        });
      },
    });

    const parent = create(ParentModel);
    const child = create(ChildModel, { deps: { parentAction: parent.parentAction } });

    // PHYSICAL POINTER EQUALITY
    // In v2, the unit from parent must be directly visible on the child instance via deps mapping
    expect(child.parentAction).toBe(parent.parentAction);

    // Verify logic linkage works through the shared physical node
    parent.parentAction(42);
    expect(childActionValues).toEqual([42]);
  });

  test('No Bridge Nodes: Zero sample/forward nodes between parent action and child dependency', () => {
    const ParentModel = model({
      api: {
        parentAction: define.action<number>(),
      },
    });

    const ChildModel = model({
      deps: {
        parentAction: define.action<number>(),
      },
    });

    const parent = create(ParentModel);
    const child = create(ChildModel, { deps: { parentAction: parent.parentAction } });

    // In v2, identity sharing means direct assignment.
    // Testing physical pointer equality verifies zero bridge nodes exist in the graph between these two names.
    expect(child.parentAction).toBe(parent.parentAction);
  });

  // =================================================================
  // Phase 3: Activation (Power Up & DAC)
  // =================================================================

  test('DAC Violation: Throws error when attempting to enable with inactive dependency', () => {
    const ParentModel = model({
      api: {
        $data: define.store(0),
      },
    });

    const ChildModel = model({
      deps: {
        parent: ParentModel,
      },
    });

    const parent = create(ParentModel, { isActive: false });

    // In v2, create() activates by default. To test DAC, we must prevent auto-activation.
    const child = create(ChildModel, {
      deps: { parent },
      isActive: false,
    });

    // Manually enabling should fail because parent is inactive.
    // The engine's verifyDependenciesActive logic checks .ctrl.isActive for model dependencies.
    expect(() => child.__.enable()).toThrow(/DependencyActivationError/);
  });

  test('JIT Core Construction: impl() called during materialization', () => {
    const implCalled = vi.fn();

    const TestModel = model({
      impl: () => {
        implCalled();
      },
    });

    create(TestModel);
    expect(implCalled).toHaveBeenCalled();
  });

  // =================================================================
  // Phase 4: Teardown (Evaporation)
  // =================================================================

  test('Atomic Cleanup: clearNode is called on model scope during disable', async () => {
    const TestModel = model({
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

    const instance = create(TestModel);
    const scope = fork();

    await allSettled(instance.update, { params: 42, scope });
    expect(scope.getState(instance.$data)).toBe(42);

    // After disable (via allSettled to ensure scope propagation), stores return UNREACHABLE
    await allSettled(instance.__.disable, { scope });

    unsafeZombieAccess(() => {
      expect(scope.getState(instance.$data)).toBe(UNREACHABLE);
    });
  });

  test('Volatile Reset: Store resets to initial value on deactivation (non-cached)', () => {
    const TestModel = model({
      api: {
        $volatile: define.store('initial'),
        update: define.action<string>(),
      },
      impl: (context) => {
        sample({
          clock: context.api.update,
          target: context.api.$volatile,
        });
      },
    });

    const instance = create(TestModel);

    instance.update('changed');
    expect(instance.$volatile.getState()).toBe('changed');

    instance.__.disable();
    // Re-enabling re-runs impl and resets memory
    instance.__.enable();
    expect(instance.$volatile.getState()).toBe('initial');
  });
});
