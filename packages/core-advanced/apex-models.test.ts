import { describe, it, expect, vi } from 'vitest';
import {
  createStore,
  createEvent,
  createEffect,
  sample,
  is,
  fork,
  allSettled,
} from 'effector';
import {
  model,
  define,
  create,
  override,
  redefine,
  unsafeZombieAccess,
  RAW_UNIT,
} from './apex-models';

describe('Apex Models Master Suite', () => {
  // =================================================================
  // 1. DEFINITIONS API
  // =================================================================
  describe('1. Definitions API', () => {
    it('should create correct store definitions', () => {
      expect(define.store(10)).toEqual({ kind: 'store', default: 10 });
    });
    it('should create correct event definitions', () => {
      expect(define.event<number>()).toEqual({ kind: 'event' });
    });
    it('should create correct value definitions', () => {
      expect(define.val('static')).toEqual({ kind: 'val', value: 'static' });
    });
    it('should create correct derived definitions', () => {
      expect(define.derived<boolean>()).toEqual({ kind: 'derived' });
    });
    it('should create correct effect definitions', () => {
      expect(define.effect<string, number>()).toEqual({ kind: 'effect' });
    });
    it('should create correct array definitions', () => {
      expect(define.array([1, 2])).toEqual({ kind: 'array', default: [1, 2] });
    });
  });

  // =================================================================
  // 2. MODEL ANALYSIS & DESCRIPTORS
  // =================================================================
  describe('2. Model Analysis & Descriptors', () => {
    it('should calculate correct offsets for flat props', () => {
      const M = model({
        props: {
          $a: define.store(1),
          $b: define.store(2),
          v: define.val(3),
        },
      });
      const desc = M.$descriptor;
      expect(desc.props.$a.offset).toBe(0);
      expect(desc.props.$b.offset).toBe(1);
      expect(desc.props.v.offset).toBe(2);
      expect(desc.totalSize).toBe(3);
    });

    it('should calculate correct offsets for nested features', () => {
      const Child = model({ props: { $c: define.store(0) } });
      const Parent = model({
        props: { $p: define.store(0) },
        features: { f1: Child, f2: Child },
      } as any);
      const desc = (Parent as any).$descriptor;
      expect(desc.props.$p.offset).toBe(0);
      expect(desc.features.f1.offset).toBe(1);
      expect(desc.features.f2.offset).toBe(2);
      expect(desc.totalSize).toBe(3);
    });
  });

  // =================================================================
  // 3. ACCESSOR INTEGRITY
  // =================================================================
  describe('3. Accessor Integrity', () => {
    it('should provide getters and setters for props', () => {
      const M = model({ props: { $s: define.store(0), v: define.val(1) } });
      const desc = M.$descriptor;
      const mem: any[] = [null, 1];
      const inst = new desc.AccessorClass(mem, 0);

      expect(inst.$s).toBe(null);
      inst.$s = 'unit';
      expect(mem[0]).toBe('unit');
      expect(inst.v).toBe(1);

      try {
        inst.v = 2;
      } catch (e) {}
      expect(mem[1]).toBe(1);
    });

    it('should cache feature instances', () => {
      const Child = model({ props: { $c: define.store(0) } });
      const M = model({ features: { f: Child } } as any);
      const instance: any = create(M);
      expect(instance.f).toBe(instance.f);
    });
  });

  // =================================================================
  // 4. OVERRIDES & REDEFINE
  // =================================================================
  describe('4. Overrides & Redefine', () => {
    it('should merge overrides deeply', () => {
      const o = override<any, any>({ 'f.$c': 10 });
      expect(o).toEqual({ f: { $c: 10 } });
    });

    it('should redefine default definitions', () => {
      const Base = model({ props: { $s: define.store(0) } });
      const Redefined = redefine(Base, { $s: define.store(100) });
      const inst = create(Redefined);
      expect(inst.$s.getState()).toBe(100);
    });
  });

  // =================================================================
  // 5. FACTORY & HYDRATION
  // =================================================================
  describe('5. Factory & Hydration', () => {
    it('should hydrate with existing units', () => {
      const $external = createStore(500);
      const M = model({ props: { $s: define.store(0) } });
      const inst = create(M, override<any, any>({ $s: $external }));
      expect((inst.$s as any)[RAW_UNIT] || inst.$s).toBe($external);
    });

    it('should inject context into impl', () => {
      const ctxFx = createEffect<void, string>(() => 'ctx');
      let capturedCtx: any = null;
      const M = model({
        context: { fx: define.effect<void, string>() },
        impl: (_: any, { context }: any) => {
          capturedCtx = context;
          return {};
        },
      } as any);
      create({ model: M, context: { fx: ctxFx } } as any);
      expect(capturedCtx.fx).toBe(ctxFx);
    });
  });

  // =================================================================
  // 6. MODES LIFECYCLE
  // =================================================================
  describe('6. Modes Lifecycle', () => {
    const ModeA = model({
      props: { $count: define.store(0), tick: define.event<void>() },
      impl: (scope: any) => {
        sample({
          clock: scope.tick,
          source: scope.$count,
          fn: (c: any) => c + 1,
          target: scope.$count,
        } as any);
      },
    });
    const Switcher = model({
      props: { $mode: define.store('A') },
      modes: {
        group: {
          source: (s: any) => s.$mode,
          cases: {
            A: ModeA,
            B: model({ props: { $dummy: define.store(0) } } as any),
          },
        },
      },
    } as any);

    it('should wire initial mode logic', async () => {
      const inst: any = create(Switcher);
      const scope = fork();
      await allSettled(inst.group.A.tick, { scope });
      expect(scope.getState(inst.group.A.$count)).toBe(1);
    });

    it('should clear logic and reset state when switching', async () => {
      const inst: any = create(Switcher);
      const scope = fork();
      const setMode = createEvent<string>();
      sample({ clock: setMode, target: inst.$mode });

      await allSettled(inst.group.A.tick, { scope });
      expect(scope.getState(inst.group.A.$count)).toBe(1);

      await allSettled(setMode, { scope, params: 'B' });
      unsafeZombieAccess(() => {
        expect(scope.getState(inst.group.A.$count)).toBe(0); // Reset
      });

      unsafeZombieAccess(async () => {
        await allSettled(inst.group.A.tick, { scope });
      });

      unsafeZombieAccess(() => {
        expect(scope.getState(inst.group.A.$count)).toBe(0); // Logic dead
      });
    });
  });

  // =================================================================
  // 7. COLLISION SYSTEM
  // =================================================================
  describe('7. Collision System', () => {
    it('should detect name collisions', () => {
      const M1 = model({
        props: { core: define.store(0) },
        features: { core: model({}) },
      } as any);
      expect(M1._config).toHaveProperty(
        "⛔ CONFIG ERROR: Prop name 'core' collides with a Feature name.",
      );
    });
  });

  // =================================================================
  // 8. DEEP FRACTAL INTEGRATION
  // =================================================================
  describe('8. Deep Fractal Integration', () => {
    it('should work across deep structures', async () => {
      const Leaf = model({
        props: { $val: define.store(0), inc: define.event<void>() },
        impl: (scope: any) => {
          sample({
            clock: scope.inc,
            source: scope.$val,
            fn: (v: any) => v + 1,
            target: scope.$val,
          } as any);
        },
      });
      const Root = model({
        features: { leaf: Leaf },
      } as any);

      const inst: any = create(Root);
      const scope = fork();
      await allSettled(inst.leaf.inc, { scope });
      expect(scope.getState(inst.leaf.$val)).toBe(1);
    });
  });

  // =================================================================
  // 9. INTEGRATION: BOEING PILOT
  // =================================================================
  describe('9. Boeing Pilot Integration', () => {
    it('should run full mission lifecycle with parent-child wiring', async () => {
      const radioFx = createEffect<string, void>();
      const loggerSpy = vi.fn();

      const Boeing = model({
        context: { radio: define.effect<string, void>() },
        props: { $flying: define.store(false) },
        modes: {
          op: {
            source: (s: any) => s.$flying,
            cases: {
              true: model({ props: { $alt: define.store(0) } } as any),
              false: model({ props: { _v: define.val(0) } } as any),
            },
          },
        },
        impl: (scope: any, { context }: any) => {
          sample({
            clock: scope.op.true.$alt,
            fn: (v: number) => `Alt: ${v}`,
            target: context.radio,
          } as any);
          return {};
        },
      } as any);

      const inst: any = create({
        model: Boeing,
        context: { radio: radioFx },
      } as any);
      const scope = fork({ handlers: [[radioFx, loggerSpy]] });
      const setFlying = createEvent<boolean>();
      sample({ clock: setFlying, target: inst.$flying });

      const setAlt = createEvent<number>();
      unsafeZombieAccess(() => {
        sample({ clock: setAlt, target: inst.op.true.$alt });
      });

      await allSettled(setFlying, { scope, params: true });
      await allSettled(setAlt, { scope, params: 10000 });
      expect(loggerSpy).toHaveBeenCalledWith('Alt: 10000');

      await allSettled(setFlying, { scope, params: false });
      unsafeZombieAccess(() => {
        expect(scope.getState(inst.op.true.$alt)).toBe(0);
      });
    });
  });

  // =================================================================
  // 10. ZOMBIE PROTECTION
  // =================================================================
  describe('10. Zombie Protection', () => {
    it('should throw on imperative access to dead regions', async () => {
      const M = model({
        props: { $flying: define.store(true) },
        modes: {
          op: {
            source: (s: any) => s.$flying,
            cases: {
              true: model({ props: { $alt: define.store(100) } } as any),
              false: model({} as any),
            },
          },
        },
      } as any);

      const inst: any = create(M);
      const scope = fork();

      // 1. Access active
      expect(scope.getState(inst.op.true.$alt)).toBe(100);

      // 2. Deactivate
      await allSettled(inst.$flying, { scope, params: false });

      // 3. Imperative access should throw
      // Accessor check catches it first
      expect(() => inst.op.true.$alt).toThrow('⛔ ZOMBIE ACCESS');

      // If we retained a reference while it was active (or via unsafe access)
      let retainedProxy: any;
      unsafeZombieAccess(() => {
        retainedProxy = inst.op.true.$alt;
      });
      expect(() => scope.getState(retainedProxy)).toThrow(
        '⛔ ZOMBIE STATE DETECTED',
      );
    });

    it('should prevent logic execution but allow graph propagation (with internal clearing)', async () => {
      const internalSpy = vi.fn();
      const externalSpy = vi.fn();

      const M = model({
        props: { $active: define.store(true) },
        modes: {
          m: {
            source: (s: any) => s.$active,
            cases: {
              true: model({
                props: { ev: define.event<void>() },
                impl: (scope: any) => {
                  sample({
                    clock: scope.ev,
                    target: createEffect(internalSpy),
                  } as any);
                },
              } as any),
              false: model({} as any),
            },
          },
        },
      } as any);

      const inst: any = create(M);
      const scope = fork();
      const globalTrigger = createEvent();

      // Static wiring to zombie-to-be
      let zombieEvent: any;
      unsafeZombieAccess(() => {
        zombieEvent = inst.m.true.ev;
        sample({ clock: globalTrigger, target: zombieEvent });
      });

      // Watcher outside (static)
      zombieEvent.watch(externalSpy);

      // 1. Trigger while active
      await allSettled(globalTrigger, { scope });
      expect(internalSpy).toHaveBeenCalledTimes(1);
      expect(externalSpy).toHaveBeenCalledTimes(1);

      // 2. Deactivate
      await allSettled(inst.$active, { scope, params: false });

      // 3. Trigger while zombie
      // Propagation happens (no throw), but internal logic is dead.
      await allSettled(globalTrigger, { scope });

      // Internal spy NOT called again
      expect(internalSpy).toHaveBeenCalledTimes(1);
      // External spy IS called (because it is attached to the raw unit which still exists)
      expect(externalSpy).toHaveBeenCalledTimes(2);
    });

    it('should handle "ghost" modes that have never been entered', async () => {
      const M = model({
        props: { $status: define.store('') }, // Matches no case
        modes: {
          m: {
            source: (s: any) => s.$status,
            cases: {
              online: model({ props: { $val: define.store(1) } } as any),
              offline: model({ props: { $val: define.store(0) } } as any),
            },
          },
        },
      } as any);

      const inst: any = create(M);
      const scope = fork();

      // Accessing 'online' mode which is a ghost
      expect(() => inst.m.online.$val).toThrow('⛔ ZOMBIE ACCESS');
      expect(() => inst.m.offline.$val).toThrow('⛔ ZOMBIE ACCESS');

      let ghostProxy: any;
      unsafeZombieAccess(() => {
        ghostProxy = inst.m.online.$val;
      });
      expect(() => scope.getState(ghostProxy)).toThrow(
        '⛔ ZOMBIE STATE DETECTED',
      );

      // Now enter it
      await allSettled(inst.$status, { scope, params: 'online' });
      expect(scope.getState(inst.m.online.$val)).toBe(1); // Works now
      expect(() => inst.m.offline.$val).toThrow('⛔ ZOMBIE ACCESS'); // Still ghost
    });
  });
});
