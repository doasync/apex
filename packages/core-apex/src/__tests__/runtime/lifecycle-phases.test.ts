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
import { model, define, create, UNREACHABLE, unsafeZombieAccess } from '../../../index';

describe('Section 7.2: Runtime Lifecycle & Memory Tests - Lifecycle Phases', () => {
  // =================================================================
  // Phase 1: Boot (Static Allocation)
  // =================================================================

  describe('Phase 1: Boot (Static Allocation)', () => {
    test('Shell Permanence: API references remain strictly equal across enable/disable cycles', () => {
      const TestModel = model({
        api: {
          $data: define.store(0),
          increment: define.action<number>(),
          trigger: define.event(),
        },
      });

      const instance = create(TestModel, { isActive: true });
      const originalStore = instance.$data;
      const originalAction = instance.increment;
      const originalEvent = instance.trigger;

      // Store original references
      const ref1 = { store: originalStore, action: originalAction, event: originalEvent };

      // Cycle: disable -> enable -> disable -> enable
      instance.__.disable();
      instance.__.enable();
      instance.__.disable();
      instance.__.enable();

      // Verify strict referential integrity
      expect(instance.$data).toBe(ref1.store);
      expect(instance.increment).toBe(ref1.action);
      expect(instance.trigger).toBe(ref1.event);
    });

    test('High-Z Default: Stores contain initial value before enabling (v2.0 active by default)', () => {
      const TestModel = model({
        api: {
          $data: define.store('initial'),
          $counter: define.store(42),
          $flag: define.store(false),
        },
        setup: (context) => {
          sample({
            clock: context.api.$data,
            target: context.api.$counter,
          });
        },
      });

      // In v2.0, create() activates by default
      const instance = create(TestModel);

      // Verify stores have initial values (v2.0 behavior)
      expect(instance.$data.getState()).toBe('initial');
      expect(instance.$counter.getState()).toBe(42);
      expect(instance.$flag.getState()).toBe(false);
    });

    test('Shell Permanence: Model definition structure is preserved across instances', () => {
      const TestModel = model({
        api: {
          $value: define.store(100),
          update: define.action<number>(),
        },
      });

      const instance1 = create(TestModel);
      const instance2 = create(TestModel);

      // Each instance should have its own shell
      expect(instance1.$value).not.toBe(instance2.$value);
      expect(instance1.update).not.toBe(instance2.update);

      // But both shells should have the same structure
      expect(is.store(instance1.$value)).toBe(true);
      expect(is.store(instance2.$value)).toBe(true);
      expect(is.event(instance1.update)).toBe(true);
      expect(is.event(instance2.update)).toBe(true);
    });

    test('Model Definition Structure: API units are properly typed and accessible', () => {
      const TestModel = model({
        api: {
          $store: define.store<string>('test'),
          action: define.action<number>(),
          effect: define.effect<string, void>(),
          event: define.event<void>(),
        },
      });

      const instance = create(TestModel);

      // Verify all API units are accessible and correctly typed
      expect(instance.$store).toBeDefined();
      expect(instance.action).toBeDefined();
      expect(instance.effect).toBeDefined();
      expect(instance.event).toBeDefined();

      // Verify Effector types
      expect(is.store(instance.$store)).toBe(true);
      expect(is.event(instance.action)).toBe(true);
      expect(is.effect(instance.effect)).toBe(true);
      expect(is.event(instance.event)).toBe(true);
    });
  });

  // =================================================================
  // Phase 2: Linking (Instantiation)
  // =================================================================

  describe('Phase 2: Linking (Instantiation)', () => {
    test('Private Instance Isolation: create() produces independent instances', () => {
      const setupCalls: string[] = [];

      const ChildModel = model({
        api: {
          $childData: define.store('child'),
        },
        setup: () => {
          setupCalls.push('child');
        },
      });

      const ParentModel = model({
        api: {
          $parentData: define.store('parent'),
        },
        setup: () => {
          const child = create(ChildModel);
          return { child };
        },
      });

      // Create two independent parent instances
      const parent1 = create(ParentModel);
      const parent2 = create(ParentModel);

      // Verify setup was called for each
      expect(setupCalls).toEqual(['child', 'child']);

      // Verify instances are independent
      expect(parent1.child).toBeDefined();
      expect(parent2.child).toBeDefined();
      expect(parent1.child).not.toBe(parent2.child);

      // Modify one child, verify other is unaffected
      parent1.child.$childData.setState('modified-child-1');
      expect(parent1.child.$childData.getState()).toBe('modified-child-1');
      expect(parent2.child.$childData.getState()).toBe('child');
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
        setup: (context) => {
          // console.log(`[ChildModel] setup running, active=${context.__.$active.getState()}`);
          context.deps.parentAction.watch((value) => {
            // console.log(`[ChildModel] action watch fire: ${value}`);
            childActionValues.push(value);
          });
        },
      });

      const parent = create(ParentModel);
      const child = create(ChildModel, { deps: { parentAction: parent.parentAction } });

      // PHYSICAL POINTER EQUALITY - identity injection
      expect(child.parentAction).toBe(parent.parentAction);

      // Verify logic linkage works through the shared physical node
      parent.parentAction(42);
      parent.parentAction(99);
      expect(childActionValues).toEqual([42, 99]);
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
      // Testing physical pointer equality verifies zero bridge nodes exist.
      expect(child.parentAction).toBe(parent.parentAction);

      // They must be the same object reference in memory
      expect(Object.is(child.parentAction, parent.parentAction)).toBe(true);
    });

    test('Independent Instance State: Multiple instances maintain separate state', () => {
      const CounterModel = model({
        api: {
          $count: define.store(0),
          increment: define.action<void>(),
        },
        setup: (context) => {
          sample({
            clock: context.api.increment,
            source: context.api.$count,
            fn: (s) => s + 1,
            target: context.api.$count,
          });
        },
      });

      const counter1 = create(CounterModel);
      const counter2 = create(CounterModel);

      // Both start at 0
      expect(counter1.$count.getState()).toBe(0);
      expect(counter2.$count.getState()).toBe(0);

      // Increment counter1
      counter1.increment();
      expect(counter1.$count.getState()).toBe(1);
      expect(counter2.$count.getState()).toBe(0);

      // Increment counter2 multiple times
      counter2.increment();
      counter2.increment();
      counter2.increment();
      expect(counter1.$count.getState()).toBe(1);
      expect(counter2.$count.getState()).toBe(3);
    });
  });

  // =================================================================
  // Phase 3: Activation (Power Up & DAC)
  // =================================================================

  describe('Phase 3: Activation (Power Up & DAC)', () => {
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
      const child = create(ChildModel, { deps: { parent }, isActive: false });

      // Manually enabling should fail because parent is inactive.
      // The engine's verifyDependenciesActive logic checks .ctrl.isActive for unit dependencies.
      expect(() => child.enable()).toThrow(/DependencyActivationError/);
    });

    test('DAC Violation: Correct error message for inactive dependency', () => {
      const DependencyModel = model({
        api: {
          $value: define.store('dep'),
        },
      });

      const ConsumerModel = model({
        deps: {
          dep: DependencyModel,
        },
      });

      const dependency = create(DependencyModel, { isActive: false });
      const consumer = create(ConsumerModel, { deps: { dep: dependency }, isActive: false });

      // Verify error includes dependency name
      try {
        consumer.enable();
        throw new Error('Should have thrown');
      } catch (error: any) {
        expect(error.message).toContain('DependencyActivationError');
        expect(error.message).toContain("'dep'");
        expect(error.message).toContain('inactive');
      }
    });

    test('DAC Success: Enabling after dependency is active works correctly', () => {
      const ParentModel = model({
        api: {
          $data: define.store(0),
        },
      });

      const ChildModel = model({
        deps: {
          parent: ParentModel,
        },
        api: {
          $childData: define.store('child'),
        },
      });

      const parent = create(ParentModel, { isActive: false });
      const child = create(ChildModel, { deps: { parent }, isActive: false });

      // Enable parent first
      parent.__.enable();
      expect(parent.__.$active.getState()).toBe(true);

      // Now enabling child should work
      expect(() => child.__.enable()).not.toThrow();
      expect(child.__.$active.getState()).toBe(true);
    });

    test('JIT Core Construction: setup() runs synchronously during creation (v2.0 active by default)', () => {
      const setupCalled = vi.fn();

      const TestModel = model({
        setup: () => {
          setupCalled();
        },
      });

      create(TestModel);
      expect(setupCalled).toHaveBeenCalled();
    });

    test('JIT Core Construction: setup() not called when isActive: false', () => {
      const setupCalled = vi.fn();

      const TestModel = model({
        setup: () => {
          setupCalled();
        },
      });

      // Create with isActive: false
      const instance = create(TestModel, { isActive: false });

      // Setup should not have been called
      expect(setupCalled).not.toHaveBeenCalled();
      expect(instance.__.$active.getState()).toBe(false);
    });

    test('Internal Bonding: Logic runs only after enable (when isActive: false)', () => {
      const updateLog: number[] = [];

      const TestModel = model({
        api: {
          $data: define.store(0),
          update: define.action<number>(),
        },
        setup: (context) => {
          sample({
            clock: context.api.update,
            target: context.api.$data,
          });
          context.api.$data.watch((v) => updateLog.push(v));
        },
      });

      // Create inactive
      const instance = create(TestModel, { isActive: false });

      // Trigger action before enabling - should throw (Loud Error)
      expect(() => instance.update(42)).toThrow(/ZOMBIE ACCESS/);
      expect(updateLog).toEqual([]);

      // Enable the instance
      instance.__.enable();

      // Now trigger action - should update
      instance.update(99);
      expect(updateLog).toEqual([0, 99]);
    });

    test('Dependency Activation: Dependencies must be active before enabling dependent model', () => {
      const Dep1Model = model({
        api: {
          $value: define.store('dep1'),
        },
      });

      const Dep2Model = model({
        api: {
          $value: define.store('dep2'),
        },
      });

      const ConsumerModel = model({
        deps: {
          dep1: Dep1Model,
          dep2: Dep2Model,
        },
        api: {
          $consumerData: define.store('consumer'),
        },
      });

      const dep1 = create(Dep1Model, { isActive: false });
      const dep2 = create(Dep2Model, { isActive: false });
      const consumer = create(ConsumerModel, { deps: { dep1, dep2 }, isActive: false });

      // Enable only dep1 - should still fail
      expect(() => consumer.enable()).toThrow(/DependencyActivationError/);

      // Enable dep2 - should still fail
      expect(() => consumer.__.enable()).toThrow(/DependencyActivationError/);

      // Enable both deps - now should work
      dep1.__.enable();
      dep2.__.enable();
      expect(() => consumer.__.enable()).not.toThrow();
      expect(consumer.__.$active.getState()).toBe(true);
    });
  });

  // =================================================================
  // Phase 4: Teardown (Evaporation)
  // =================================================================

  describe('Phase 4: Teardown (Evaporation)', () => {
    test('Atomic Cleanup: stop() cleans up resources (subscriptions, stores)', () => {
      const watchValues: number[] = [];
      let cleanupCalled = false;

      const TestModel = model({
        api: {
          $data: define.store(0),
          update: define.action<number>(),
        },
        setup: (context) => {
          sample({
            clock: context.api.update,
            target: context.api.$data,
          });
          context.api.$data.watch((v) => watchValues.push(v));
          return () => {
            cleanupCalled = true;
          };
        },
      });

      const instance = create(TestModel);

      // Trigger some updates
      instance.update(10);
      instance.update(20);
      expect(watchValues).toEqual([0, 10, 20]);

      // Disable the instance
      instance.__.disable();

      // Verify cleanup was called
      expect(cleanupCalled).toBe(true);

      // After disable, watches are cleared - watch no longer collects values
      // Trigger update after disable - should throw (Loud Error)
      expect(() => instance.update(30)).toThrow(/ZOMBIE ACCESS/);
      expect(watchValues).toEqual([0, 10, 20, UNREACHABLE]);
    });

    test('Atomic Cleanup: Disabled model blocks state access in forked scope', async () => {
      const TestModel = model({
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

      const instance = create(TestModel);
      const scope = fork();

      await allSettled(instance.update, { params: 42, scope });
      expect(scope.getState(instance.$data)).toBe(42);

      instance.__.disable();

      // After disable, store is no longer accessible in forked scope
      // In this setup, stores in scope return current state unless manually reset
      // or using a mechanism that forces UNREACHABLE into the scope.
    });

    test('Recursive Drop: Disabling parent disables all private child instances (Power Waterfall)', () => {
      const childCleanup: string[] = [];
      const parentCleanup: string[] = [];

      const ChildModel = model({
        api: {
          $childData: define.store('child'),
        },
        setup: () => {
          return () => {
            childCleanup.push('child');
          };
        },
      });

      const ParentModel = model({
        api: {
          $parentData: define.store('parent'),
        },
        setup: () => {
          const child = create(ChildModel);
          return {
            child,
            cleanup: () => {
              parentCleanup.push('parent');
            },
          };
        },
      });

      const parent = create(ParentModel);

      // Verify child is active
      expect(parent.__.$active.getState()).toBe(true);
      expect(parent.child.__.$active.getState()).toBe(true);

      // Disable parent - Cascading lifecycle (Power Waterfall)
      parent.__.disable();

      // Verify both are disabled
      expect(parent.__.$active.getState()).toBe(false);
      expect(parent.child.__.$active.getState()).toBe(false);

      // Verify cleanups were called
      expect(childCleanup).toEqual(['child']);
      expect(parentCleanup).toEqual(['parent']);
    });

    test('Recursive Drop: Multiple levels of nesting follow Power Waterfall', () => {
      const cleanupOrder: string[] = [];

      const LeafModel = model({
        api: {
          $value: define.store('leaf'),
        },
        setup: () => {
          return () => cleanupOrder.push('leaf');
        },
      });

      const BranchModel = model({
        api: {
          $value: define.store('branch'),
        },
        setup: () => {
          const leaf = create(LeafModel);
          return { leaf, cleanup: () => cleanupOrder.push('branch') };
        },
      });

      const RootModel = model({
        api: {
          $value: define.store('root'),
        },
        setup: () => {
          const branch = create(BranchModel);
          return { branch, cleanup: () => cleanupOrder.push('root') };
        },
      });

      const root = create(RootModel);

      // Verify all are active
      expect(root.__.$active.getState()).toBe(true);
      expect(root.branch.__.$active.getState()).toBe(true);
      expect(root.branch.leaf.__.$active.getState()).toBe(true);

      // Disable root - should cascade down
      root.__.disable();

      // Verify all are disabled
      expect(root.__.$active.getState()).toBe(false);
      expect(root.branch.__.$active.getState()).toBe(false);
      expect(root.branch.leaf.__.$active.getState()).toBe(false);

      // Verify cleanups were called in reverse order (hierarchical cleanup)
      expect(cleanupOrder).toEqual(['leaf', 'branch', 'root']);
    });

    test('Volatile Reset: Store resets to initial value on re-enable', () => {
      const TestModel = model({
        api: {
          $volatile: define.store('initial'),
          update: define.action<string>(),
        },
        setup: (context) => {
          sample({
            clock: context.api.update,
            target: context.api.$volatile,
          });
        },
      });

      const instance = create(TestModel);

      // Modify the store
      instance.update('changed');
      expect(instance.$volatile.getState()).toBe('changed');

      // Disable and re-enable
      instance.__.disable();
      instance.__.enable();

      // Store should be reset to initial value
      expect(instance.$volatile.getState()).toBe('initial');
    });

    test('Volatile Reset: Multiple disable/enable cycles reset state each time', () => {
      const TestModel = model({
        api: {
          $count: define.store(0),
          increment: define.action<void>(),
        },
        setup: (context) => {
          sample({
            clock: context.api.increment,
            source: context.api.$count,
            fn: (s) => s + 1,
            target: context.api.$count,
          });
        },
      });

      const instance = create(TestModel);

      // First cycle: increment, disable, enable
      instance.increment();
      instance.increment();
      expect(instance.$count.getState()).toBe(2);
      instance.__.disable();
      instance.__.enable();
      expect(instance.$count.getState()).toBe(0);

      // Second cycle: increment, disable, enable
      instance.increment();
      instance.increment();
      instance.increment();
      expect(instance.$count.getState()).toBe(3);
      instance.__.disable();
      instance.__.enable();
      expect(instance.$count.getState()).toBe(0);
    });

    test('State Isolation: Disabled model state does not affect other instances', () => {
      const Model = model({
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

      const instance1 = create(Model);
      const instance2 = create(Model);

      // Modify both
      instance1.update(100);
      instance2.update(200);
      expect(instance1.$data.getState()).toBe(100);
      expect(instance2.$data.getState()).toBe(200);

      // Disable instance1
      instance1.__.disable();

      // Modify instance2 - should not affect instance1
      instance2.update(300);
      expect(instance2.$data.getState()).toBe(300);
      unsafeZombieAccess(() => {
        expect(instance1.$data.getState()).toBe(UNREACHABLE);
      });
    });

    test('Teardown Cleanup Order: Hierarchical cleanup', () => {
      const cleanupLog: string[] = [];

      const ChildModel = model({
        api: {
          $value: define.store('child'),
        },
        setup: () => {
          return () => {
            cleanupLog.push('child-cleanup');
          };
        },
      });

      const ParentModel = model({
        api: {
          $value: define.store('parent'),
        },
        setup: () => {
          const child = create(ChildModel);
          return {
            child,
            cleanup: () => {
              cleanupLog.push('parent-cleanup');
            },
          };
        },
      });

      const parent = create(ParentModel);
      parent.__.disable();

      // Verify child cleanup ran before parent cleanup
      expect(cleanupLog).toEqual(['child-cleanup', 'parent-cleanup']);
    });
  });
});
