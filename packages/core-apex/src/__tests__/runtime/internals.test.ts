/**
 * Section 7.4: Internals & Architecture Tests
 *
 * Objective: Verify Low-Level Engine Mechanics.
 * Link: packages/core-apex/DEFINE_SYSTEM_TEST_PLAN.md
 */

import { describe, test, expect, vi } from 'vitest';
import { fork, allSettled, is, sample, combine } from 'effector';
import { model, define, create, UNREACHABLE, RAW_UNIT, unsafeZombieAccess } from '../../../index';

describe('Section 7.4: Internals & Architecture Tests - Exhaustive Suite', () => {
  // =================================================================
  // 1. Identity Registry & Unit Deduplication
  // =================================================================

  describe('7.4.1 Identity Registry', () => {
    test('1. Physical Pointer Equality: RAW_UNIT consistency', () => {
      const M_Base = model({
        api: { $store: define.store(42), act: define.action<void>() },
      });
      const baseInst = create(M_Base);
      const rawStore = baseInst.$store[RAW_UNIT];

      const M_Wrapper = model({ deps: { base: M_Base } });
      const wrapInst = create(M_Wrapper, { deps: { base: baseInst } });

      expect(wrapInst.base.$store[RAW_UNIT]).toBe(rawStore);
    });

    test('2. Registry Deduplication: Triangular dependency sharing', () => {
      const M_Leaf = model({ api: { $v: define.store('leaf') } });
      const leaf = create(M_Leaf);
      const M_Branch = model({ deps: { leaf: M_Leaf } });
      const a = create(M_Branch, { deps: { leaf } });
      const b = create(M_Branch, { deps: { leaf } });
      const M_Root = model({ deps: { a: M_Branch, b: M_Branch } });
      const root = create(M_Root, { deps: { a, b } });

      expect(root.a.leaf).toBe(leaf);
      expect(root.b.leaf).toBe(leaf);
      expect(root.a.leaf.$v).toBe(root.b.leaf.$v);
    });

    test('3. Owner Tracking: Identity and Name propagation', () => {
      const M_Deep = model({ api: { $v: define.store(0) } });
      const M_Mid = model({ api: { deep: M_Deep } });
      const inst = create(M_Mid);
      const deepCtrl = inst.deep.$v.ctrl;

      expect(deepCtrl.name).toMatch(/root#\d+\.deep#\d+/);
    });
  });

  // =================================================================
  // 2. Task Manager (Linearization)
  // =================================================================

  describe('7.4.2 Task Manager (Linearization)', () => {
    test('4. Stress: Recursive creation avoids stack overflow', () => {
      const creationTrace: number[] = [];
      const DEPTH = 50;
      const M_Rec = (n: number) =>
        model({
          impl: () => {
            creationTrace.push(n);
            if (n < DEPTH) create(M_Rec(n + 1));
          },
        });
      expect(() => create(M_Rec(0))).not.toThrow();
      expect(creationTrace.length).toBe(DEPTH + 1);
    });

    test('5. Linearization: Immediate Manual Enable is also queued', () => {
      const trace: string[] = [];
      const M_P = model({
        impl: () => {
          trace.push('B_IMPL');
        },
      });
      const M_M = model({
        impl: () => {
          trace.push('A_START');
          const b = create(M_P, { isActive: false });
          b.__.enable();
          trace.push('A_END');
        },
      });
      create(M_M);
      // Logic: Manual call enqueues B, so B runs after A_END.
      expect(trace).toEqual(['A_START', 'A_END', 'B_IMPL']);
    });

    test('6. Waterfall Priority: Sibling creation order', () => {
      const log: string[] = [];
      const Child = (id: string) =>
        model({
          impl: () => {
            log.push(id);
          },
        });
      const Parent = model({
        impl: () => {
          log.push('PARENT');
          create(Child('C1'));
          create(Child('C2'));
        },
      });
      create(Parent);
      expect(log).toEqual(['PARENT', 'C1', 'C2']);
    });
  });

  // =================================================================
  // 3. SSR & Scope Isolation (fork)
  // =================================================================

  describe('7.4.3 SSR & Scope Isolation', () => {
    test('7. Scope Isolation: Multi-Instance Purity', async () => {
      const M_C = model({
        api: { $c: define.store(0), inc: define.action<void>() },
        impl: ({ api }) => {
          sample({ clock: api.inc, source: api.$c, fn: (v) => v + 1, target: api.$c });
        },
      });
      const i1 = create(M_C);
      const i2 = create(M_C);
      const scope = fork();
      await allSettled(i1.inc, { scope });
      await allSettled(i2.inc, { scope });
      await allSettled(i2.inc, { scope });

      expect(scope.getState(i1.$c)).toBe(1);
      expect(scope.getState(i2.$c)).toBe(2);
    });

    test('8. Mode Isolation: Scoped current mode', async () => {
      const M_A = model({ api: { $v: define.store('A') } });
      const M_B = model({ api: { $v: define.store('B') } });
      const M_App = model({
        api: {
          nav: define.union({
            variants: { a: M_A, b: M_B },
            initial: 'a',
          }),
        },
      });
      const inst = create(M_App);
      const scope1 = fork();
      const scope2 = fork();

      await allSettled(inst.nav.b.__.enable, { scope: scope1 });
      expect(scope1.getState(inst.nav.__.$current)).toBe('b');
      // scope2 should have the initial value since no mode was explicitly enabled
      expect(scope2.getState(inst.nav.__.$current)).toBe('a');
    });

    test('9. Async Isolation: Race conditions between scopes', async () => {
      const M_D = model({
        api: { $res: define.store('none'), run: define.effect<string, string>() },
        impl: ({ api }) => {
          sample({ clock: api.run.doneData, target: api.$res });
        },
      });
      const inst = create(M_D);
      inst.run.use((val: string) => new Promise((r) => setTimeout(() => r(val), 5)));
      const scope1 = fork();
      const scope2 = fork();
      const p1 = allSettled(inst.run, { params: 'V1', scope: scope1 });
      const p2 = allSettled(inst.run, { params: 'V2', scope: scope2 });
      await Promise.all([p1, p2]);

      expect(scope1.getState(inst.$res)).toBe('V1');
      expect(scope2.getState(inst.$res)).toBe('V2');
    });

    test('10. Global High-Z: Proxy gate remains regardless of scope', async () => {
      const M_Gate = model({ api: { $val: define.store('ok') } });
      const inst = create(M_Gate);
      const scope = fork();
      expect(scope.getState(inst.$val)).toBe('ok');
      inst.__.disable();
      unsafeZombieAccess(() => {
        expect(inst.$val.getState()).toBe(UNREACHABLE);
      });
    });
  });
});
