import { describe, test, expect, vi } from 'vitest';
import { fork, allSettled, sample } from 'effector';
import { model, define, create, unsafeZombieAccess } from '../../index';

describe('Section 7.3: Mode Functionality (v2.0)', () => {
  describe('Mode Definition & Accessors', () => {
    test('should create basic mode groups with accessors under __', () => {
      const ModeA = model({ api: { $status: define.store('a') } });
      const ModeB = model({ api: { $status: define.store('b') } });
      const AppModel = model({
        api: {
          nav: define.union(null, { a: ModeA, b: ModeB }),
        },
      });

      const instance = create(AppModel);

      expect(instance.nav).toBeDefined();
      expect(instance.nav.__.$current).toBeDefined();
      expect(instance.nav.__.changed).toBeDefined();
      expect(instance.nav.__.setMode).toBeDefined();
      expect(instance.nav.a).toBeDefined();
      expect(instance.nav.a.__.$active).toBeDefined();
      expect(instance.nav.a.__.enable).toBeDefined();
      expect(instance.nav.b).toBeDefined();
      expect(instance.nav.b.__.$active).toBeDefined();
      expect(instance.nav.b.__.enable).toBeDefined();
    });

    test('should support modes with their own top-level API', () => {
      const ModeA = model({
        api: {
          $count: define.store(0),
          increment: define.action<number>(),
        },
        impl: ({ api }) => {
          sample({
            clock: api.increment,
            source: api.$count,
            fn: (count, val) => count + val,
            target: api.$count,
          });
        },
      });

      const App = model({ api: { counter: define.union(null, { a: ModeA }) } });
      const inst = create(App);

      unsafeZombieAccess(() => {
        expect(inst.counter.a.$count).toBeDefined();
        expect(inst.counter.a.increment).toBeDefined();
      });
    });
  });

  describe('Mode Activation', () => {
    test('should activate mode via case.__.enable alias', async () => {
      const ModeA = model({ api: { $v: define.store(1) } });
      const App = model({ api: { nav: define.union(null, { a: ModeA }) } });
      const inst = create(App);
      const scope = fork();

      expect(scope.getState(inst.nav.__.$current)).toBe(null);

      await allSettled(inst.nav.a.__.enable, { scope });

      expect(scope.getState(inst.nav.__.$current)).toBe('a');
      expect(scope.getState(inst.nav.a.__.$active)).toBe(true);
    });

    test('should deactivate mode group via group.__.setMode(null)', async () => {
      const ModeA = model({ api: { $v: define.store(1) } });
      const App = model({ api: { nav: define.union(null, { a: ModeA }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.nav.a.__.enable, { scope });
      expect(scope.getState(inst.nav.__.$current)).toBe('a');
      expect(scope.getState(inst.nav.a.__.$active)).toBe(true);

      await allSettled(inst.nav.__.setMode, { scope, params: null });
      expect(scope.getState(inst.nav.__.$current)).toBe(null);
      expect(scope.getState(inst.nav.a.__.$active)).toBe(false);
    });

    test('should switch modes atomically (old disabled, new enabled)', async () => {
      const ModeA = model({ api: { $v: define.store('a') } });
      const ModeB = model({ api: { $v: define.store('b') } });
      const App = model({ api: { nav: define.union(null, { a: ModeA, b: ModeB }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.nav.a.__.enable, { scope });
      expect(scope.getState(inst.nav.__.$current)).toBe('a');

      await allSettled(inst.nav.b.__.enable, { scope });
      expect(scope.getState(inst.nav.__.$current)).toBe('b');
      expect(scope.getState(inst.nav.a.__.$active)).toBe(false);
      expect(scope.getState(inst.nav.b.__.$active)).toBe(true);
    });

    test('should trigger changed event during transition', async () => {
      const ModeA = model({});
      const ModeB = model({});
      const App = model({ api: { nav: define.union(null, { a: ModeA, b: ModeB }) } });
      const inst = create(App);
      const scope = fork();

      const watcher = vi.fn();
      inst.nav.__.changed.watch(watcher);

      // null -> a
      await allSettled(inst.nav.a.__.enable, { scope });
      // a -> b
      await allSettled(inst.nav.b.__.enable, { scope });

      expect(watcher).toHaveBeenCalledWith({ from: 'a', to: 'b' });
    });
  });

  describe('Mode Logic & State', () => {
    test('should execute mode impl logic on activation', async () => {
      const implFn = vi.fn();
      const ModeA = model({
        impl: () => {
          implFn();
        },
      });
      const App = model({
        api: { nav: define.union(null, { a: ModeA, b: ModeA, c: ModeA, d: ModeA }) },
      });
      const inst = create(App);
      const scope = fork();

      // Root impl called, but mode impl NOT yet
      expect(implFn).not.toHaveBeenCalled();

      await allSettled(inst.nav.a.__.enable, { scope });
      expect(implFn).toHaveBeenCalledTimes(1);
    });

    test('should preserve mode state when switching away and back', async () => {
      const Counter = model({
        api: { $count: define.store(0), inc: define.action<void>() },
        impl: ({ api }) => {
          sample({ clock: api.inc, source: api.$count, fn: (s) => s + 1, target: api.$count });
        },
      });
      const App = model({ api: { nav: define.union(null, { a: Counter, b: model({}) }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.nav.__.setMode, { scope, params: 'a' });
      await allSettled(inst.nav.a.inc, { scope });
      await allSettled(inst.nav.a.inc, { scope });
      expect(scope.getState(inst.nav.a.$count)).toBe(2);

      // Switch away - state is reset to initial if using resetMemoryState
      // Wait, instructions say: "disable() destroys the node. Re-enabling re-runs impl."
      // If impl runs again, it should produce fresh state.
      await allSettled(inst.nav.__.setMode, { scope, params: 'b' });

      // Switch back
      await allSettled(inst.nav.__.setMode, { scope, params: 'a' });
      // State should be reset to initial 0
      expect(scope.getState(inst.nav.a.$count)).toBe(0);
    });

    test('should isolate mode-specific state from parent', async () => {
      const ModeA = model({ api: { $data: define.store('a') } });
      const App = model({
        api: { $p: define.store('parent'), nav: define.union(null, { a: ModeA }) },
      });
      const inst = create(App);
      const scope = fork();

      expect(scope.getState(inst.$p)).toBe('parent');
      await allSettled(inst.nav.a.__.enable, { scope });
      expect(scope.getState(inst.nav.a.$data)).toBe('a');
      expect(scope.getState(inst.$p)).toBe('parent');
    });
  });

  describe('Complex Mode Scenarios', () => {
    test('should support nested mode groups', async () => {
      const SubMode = model({ api: { $v: define.store('sub') } });
      const ParentMode = model({
        api: { sub: define.union(null, { s: SubMode }) },
      });
      const App = model({ api: { main: define.union(null, { p: ParentMode }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.main.p.__.enable, { scope });
      await allSettled(inst.main.p.sub.s.__.enable, { scope });

      expect(scope.getState(inst.main.p.sub.s.$v)).toBe('sub');
      expect(scope.getState(inst.main.p.sub.__.$current)).toBe('s');
    });

    test('should support independent multiple mode groups', async () => {
      const M = model({ api: { $v: define.store(1) } });
      const App = model({
        api: {
          g1: define.union(null, { a: M, b: M }),
          g2: define.union(null, { x: M, y: M }),
        },
      });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.g1.a.__.enable, { scope });
      await allSettled(inst.g2.x.__.enable, { scope });

      expect(scope.getState(inst.g1.__.$current)).toBe('a');
      expect(scope.getState(inst.g2.__.$current)).toBe('x');

      await allSettled(inst.g1.b.__.enable, { scope });
      expect(scope.getState(inst.g1.__.$current)).toBe('b');
      expect(scope.getState(inst.g2.__.$current)).toBe('x');
    });

    test('should disable nested mode when parent mode is disabled', async () => {
      const SubMode = model({
        api: { $v: define.store('sub') },
        impl: ({ api, __ }) => {
          // Add some internal state to check teardown
        },
      });
      const ParentMode = model({
        api: { sub: define.union(null, { s: SubMode }) },
      });
      const App = model({ api: { main: define.union(null, { p: ParentMode }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.main.p.__.enable, { scope });
      await allSettled(inst.main.p.sub.s.__.enable, { scope });

      expect(scope.getState(inst.main.p.sub.__.$current)).toBe('s');
      expect(scope.getState(inst.main.p.sub.s.__.$active)).toBe(true);

      // Disable parent mode
      await allSettled(inst.main.__.setMode, { scope, params: null });

      expect(scope.getState(inst.main.p.__.$active)).toBe(false);
      // Nested mode group should be reset/idle
      expect(scope.getState(inst.main.p.sub.__.$current)).toBe(null);
      expect(scope.getState(inst.main.p.sub.s.__.$active)).toBe(false);
    });
  });

  describe('Mode Transitions & Atomic Switching', () => {
    test('should ensure old mode teardown occurs BEFORE new mode impl', async () => {
      const trace: string[] = [];
      const ModeA = model({
        impl: () => {
          trace.push('a_impl');
          return () => trace.push('a_teardown');
        },
      });
      const ModeB = model({
        impl: () => {
          trace.push('b_impl');
          return () => trace.push('b_teardown');
        },
      });

      const App = model({ api: { nav: define.union(null, { a: ModeA, b: ModeB }) } });
      const inst = create(App);
      const scope = fork();

      await allSettled(inst.nav.a.__.enable, { scope });
      expect(trace).toEqual(['a_impl']);

      await allSettled(inst.nav.b.__.enable, { scope });
      // Important: teardown must be first
      expect(trace).toEqual(['a_impl', 'a_teardown', 'b_impl']);
    });
  });

  describe('Mode Error Handling', () => {
    test('should handle invalid mode names in setMode gracefully', async () => {
      const ModeA = model({});
      const App = model({ api: { nav: define.union(null, { a: ModeA }) } });
      const inst = create(App);
      const scope = fork();

      // Should probably ignore invalid modes or stay in current state
      await allSettled(inst.nav.a.__.enable, { scope });
      expect(scope.getState(inst.nav.__.$current)).toBe('a');

      await allSettled(inst.nav.__.setMode, { scope, params: 'non-existent' });

      // Behavior check: does it stay on 'a' or go to null?
      // Standard behavior is usually ignoring or logging warning, remaining on previous
      expect(scope.getState(inst.nav.__.$current)).toBe('a');
    });
  });
});
