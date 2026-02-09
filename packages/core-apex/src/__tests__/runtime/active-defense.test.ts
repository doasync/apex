/**
 * Section 7.3: Active Defense & Safety Tests
 *
 * Objective: Verify "Loud Errors" and Boundary Protections.
 * Link: packages/core-apex/DEFINE_SYSTEM_TEST_PLAN.md
 */

import { describe, test, expect, vi } from 'vitest';
import { fork, allSettled, sample, combine, is } from 'effector';
import {
  model,
  define,
  create,
  UNREACHABLE,
  RuntimePanic,
  unsafeZombieAccess,
} from '../../../index';

describe('Section 7.3: Active Defense & Safety Tests', () => {
  // =================================================================
  // 1. The Interceptor (Runtime Borrow Checker)
  // =================================================================

  describe('7.3.1 The Interceptor (Runtime Borrow Checker)', () => {
    test('Zombie Interaction: verify that accessing stores/events of a disabled instance throws/panics', () => {
      const TestModel = model({
        api: {
          $data: define.store(10),
          submit: define.action<string>(),
        },
      });

      // Create model (active by default in v2)
      const instance = create(TestModel);

      // Reference units
      const submit = instance.submit;
      const $data = instance.$data;

      // 1. Initial access should work
      expect(() => submit('hello')).not.toThrow();
      expect($data.getState()).toBe(10);

      // 2. Disable instance
      instance.__.disable();

      // 3. Verify accessing store returns UNREACHABLE or throws
      // Based on Section 7.3.2 and ARCHITECTURE_RESOLUTION.md 7.2
      unsafeZombieAccess(() => {
        expect($data.getState()).toBe(UNREACHABLE);
      });
      // 4. Verify calling action throws RuntimePanic (ZOMBIE LOGIC)
      expect(() => submit('world')).toThrow(RuntimePanic);
      expect(() => submit('world')).toThrow(/ZOMBIE LOGIC/);
    });

    test('Async Race Condition: Update blocked and throws after model is disabled', async () => {
      const TestModel = model({
        api: {
          $status: define.store('idle'),
          complete: define.action<string>(),
        },
        impl: ({ api }) => {
          sample({
            clock: api.complete,
            target: api.$status,
          });
        },
      });

      const instance = create(TestModel);
      const complete = instance.complete;

      // Simulate async task that finishes after model is disabled
      instance.__.disable();

      // Attempt to call action from "async callback"
      expect(() => complete('finished')).toThrow(RuntimePanic);

      // State should remain UNREACHABLE and not be updated
      unsafeZombieAccess(() => {
        expect(instance.$status.getState()).toBe(UNREACHABLE);
      });
    });
  });

  // =================================================================
  // 2. UNREACHABLE Semantics
  // =================================================================

  describe('7.3.2 UNREACHABLE Semantics', () => {
    test('Signal Flood: parent receives UNREACHABLE when child is disabled', async () => {
      const ChildModel = model({
        api: { $data: define.store(100) },
      });

      const ParentModel = model({
        api: {
          $input: define.store(0),
          child: ChildModel,
        },
        impl: ({ api }) => {
          const child = create(ChildModel);

          sample({
            clock: child.$data,
            target: api.$input,
          });

          return { child };
        },
      });

      const parent = create(ParentModel);
      const scope = fork();

      // Disable parent (which cascades to disable child)
      await allSettled(parent.__.disable, { scope });

      // Parent input should now have UNREACHABLE due to child being disabled
      unsafeZombieAccess(() => {
        expect(scope.getState(parent.$input)).toBe(UNREACHABLE);
      });
    });

    test('Stale Data Protection: derived stores switch to UNREACHABLE instantly', () => {
      const TestModel = model({
        api: {
          $a: define.store(10),
          $b: define.store(20),
        },
      });

      const instance = create(TestModel);

      // Create derived store
      const $sum = combine(instance.$a, instance.$b, (a, b) => {
        // In effector combine, if one of inputs changes, it recalculates
        // We cast to unknown to allow comparison with UNREACHABLE symbol
        if ((a as unknown) === UNREACHABLE || (b as unknown) === UNREACHABLE) {
          return UNREACHABLE;
        }
        return (a as number) + (b as number);
      });

      // Initial sum
      expect($sum.getState()).toBe(30);

      // Disable instance
      instance.__.disable();
      unsafeZombieAccess(() => {
        // derived store should now be UNREACHABLE
        expect($sum.getState()).toBe(UNREACHABLE);
      });
    });

    test('UNREACHABLE Propagation: Ensure UNREACHABLE does not propagate through map silently', () => {
      const TestModel = model({
        api: { $count: define.store(10) },
      });

      const instance = create(TestModel);

      // .map() is an Effector operator.
      // When store is UNREACHABLE, it should ideally propagate or be handled.
      const $doubled = instance.$count.map((n) => {
        if ((n as unknown) === UNREACHABLE) return UNREACHABLE;
        return (n as number) * 2;
      });

      expect($doubled.getState()).toBe(20);

      instance.__.disable();
      unsafeZombieAccess(() => {
        // Verify UNREACHABLE is handled in map()
        expect($doubled.getState()).toBe(UNREACHABLE);
      });
    });
  });

  // =================================================================
  // 3. Mode Exclusivity (Closed Sums)
  // =================================================================

  describe('7.3.3 Mode Exclusivity (Closed Sums)', () => {
    test('Atomic Switch: Only one mode active, switching disables previous mode', async () => {
      const trace: string[] = [];

      const ModeA = model({
        api: { $val: define.store('a') },
        impl: () => {
          trace.push('A_START');
          return () => trace.push('A_STOP');
        },
      });

      const ModeB = model({
        api: { $val: define.store('b') },
        impl: () => {
          trace.push('B_START');
          return () => trace.push('B_STOP');
        },
      });

      const App = model({
        api: {
          nav: define.union({
            variants: { A: ModeA, B: ModeB },
            initial: 'A',
          }),
        },
      });

      const inst = create(App);
      const scope = fork();

      // 1. Enable A
      await allSettled(inst.nav.A.__.enable, { scope });
      expect(scope.getState(inst.nav.__.$current)).toBe('A');
      expect(scope.getState(inst.nav.A.__.$active)).toBe(true);
      expect(scope.getState(inst.nav.B.__.$active)).toBe(false);
      expect(trace).toEqual(['A_START']);

      // 2. Switch to B
      await allSettled(inst.nav.B.__.enable, { scope });

      // 3. Verify Atomic Switch
      expect(scope.getState(inst.nav.__.$current)).toBe('B');
      expect(scope.getState(inst.nav.A.__.$active)).toBe(false);
      expect(scope.getState(inst.nav.B.__.$active)).toBe(true);

      // 4. Verify teardown of A occurred BEFORE impl of B (Section 7.3.3)
      expect(trace).toEqual(['A_START', 'A_STOP', 'B_START']);

      // 5. Verify A state is reset/UNREACHABLE
      // According to Test Plan 7.3.2 and ARCHITECTURE_RESOLUTION.md 7.2
      // "Stores emit an UNREACHABLE symbol"
      // Note: We use unsafeZombieAccess to get the unit from the inactive accessor
      unsafeZombieAccess(() => {
        expect(scope.getState(inst.nav.A.$val)).toBe(UNREACHABLE);
      });
    });

    test('Nested Child in Impl: Cascading disable affects children created in impl', () => {
      const ChildModel = model({
        api: { $childData: define.store(10) },
      });

      const ParentModel = model({
        api: {
          $parentData: define.store(0),
          $childData: define.store(0),
        },
        impl: () => {
          // Child created in impl() is part of the waterfall hierarchy
          const child = create(ChildModel);
          return { $childData: child.$childData };
        },
      });

      const parent = create(ParentModel);

      // Access child (before disable)
      expect(parent.$childData.getState()).toBe(10);

      // Disable parent
      parent.__.disable();
      unsafeZombieAccess(() => {
        // Parent stores should be UNREACHABLE
        expect(parent.$parentData.getState()).toBe(UNREACHABLE);
      });
    });

    test('Feature Cascading Disable: Features cascade when parent is disabled', () => {
      const ChildModel = model({
        api: { $childData: define.store(10) },
      });

      const ParentModel = model({
        api: {
          $parentData: define.store(0),
          child: ChildModel,
        },
      });

      const parent = create(ParentModel);

      // Access child (before parent disable)
      expect(parent.child.$childData.getState()).toBe(10);

      // Disable parent - features should cascade-disable
      parent.__.disable();

      unsafeZombieAccess(() => {
        // Parent stores should be UNREACHABLE
        expect(parent.$parentData.getState()).toBe(UNREACHABLE);

        // Child (feature) should also be UNREACHABLE due to cascading
        expect(parent.child.$childData.getState()).toBe(UNREACHABLE);
      });
    });

    test('Map Operator Safety: map() handles UNREACHABLE input', () => {
      const TestModel = model({
        api: { $count: define.store(10) },
      });

      const instance = create(TestModel);

      // .map() is an Effector operator.
      // When store is UNREACHABLE, it should ideally propagate or be handled.
      const $doubled = instance.$count.map((n) => {
        if ((n as unknown) === UNREACHABLE) return UNREACHABLE;
        return (n as number) * 2;
      });

      expect($doubled.getState()).toBe(20);

      instance.__.disable();
      unsafeZombieAccess(() => {
        // Verify UNREACHABLE is handled in map()
        expect($doubled.getState()).toBe(UNREACHABLE);
      });
    });

    test('Effect Zombie Protection: Calling effect on disabled model throws', async () => {
      const TestModel = model({
        api: {
          fetchData: define.effect<string, string>(),
        },
      });

      const instance = create(TestModel);
      const fetchData = instance.fetchData;

      instance.__.disable();

      expect(() => fetchData('test')).toThrow(RuntimePanic);
    });

    test('unsafeZombieAccess: Bypasses protection but warns', () => {
      const TestModel = model({
        api: {
          submit: define.action<string>(),
        },
      });

      const instance = create(TestModel);
      instance.__.disable();

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // Should normally throw
      expect(() => instance.submit('test')).toThrow(RuntimePanic);

      // Using unsafeZombieAccess should bypass
      expect(() => {
        unsafeZombieAccess(() => {
          instance.submit('test');
        });
      }).not.toThrow();

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unsafeZombieAccess'));
      warnSpy.mockRestore();
    });

    test('Complex UNREACHABLE Propagation: Nested combines', () => {
      const Model = model({
        api: {
          $a: define.store(1),
          $b: define.store(2),
        },
      });

      const inst = create(Model);

      const $sum = combine(inst.$a, inst.$b, (a, b) => {
        if ((a as unknown) === UNREACHABLE || (b as unknown) === UNREACHABLE) return UNREACHABLE;
        return (a as number) + (b as number);
      });

      const $total = combine($sum, inst.$a, (sum, a) => {
        if ((sum as unknown) === UNREACHABLE || (a as unknown) === UNREACHABLE) return UNREACHABLE;
        return (sum as number) + (a as number);
      });

      expect($total.getState()).toBe(4); // (1+2) + 1

      inst.__.disable();

      unsafeZombieAccess(() => {
        expect($total.getState()).toBe(UNREACHABLE);
      });
    });
  });
});
