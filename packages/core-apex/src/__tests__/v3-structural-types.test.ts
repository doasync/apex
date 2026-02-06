import { describe, it, expect } from 'vitest';
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import { allSettled, fork, createStore } from 'effector';
import { UNREACHABLE, unsafeZombieAccess } from '../lifecycle';

describe('Apex 3.0 Structural Type System', () => {
  const Leaf = model({
    api: {
      $val: define.store(0),
      inc: define.action<void>(),
    },
    impl: ({ api }) => {
      api.$val.on(api.inc, (s) => s + 1);
    },
  });

  describe('define.union', () => {
    const UnionModel = model({
      api: {
        state: define.union('A', {
          A: Leaf,
          B: Leaf,
        }),
      },
    });

    it('should support shorthand with default string', () => {
      const instance = create(UnionModel);
      const scope = fork();

      expect(scope.getState(instance.state.A.__.$active)).toBe(true);
      expect(scope.getState(instance.state.B.__.$active)).toBe(false);
      expect(scope.getState(instance.state.__.$current)).toBe('A');
    });

    it('should support switching variants via set', async () => {
      const instance = create(UnionModel);
      const scope = fork();

      await allSettled(instance.state.__.set, { scope, params: 'B' });
      expect(scope.getState(instance.state.A.__.$active)).toBe(false);
      expect(scope.getState(instance.state.B.__.$active)).toBe(true);
      expect(scope.getState(instance.state.__.$current)).toBe('B');
    });

    it('should support switching variants via variant set', async () => {
      const instance = create(UnionModel);
      const scope = fork();

      await allSettled(instance.state.__.set, { scope, params: 'B' });
      expect(scope.getState(instance.state.A.__.$active)).toBe(false);
      expect(scope.getState(instance.state.B.__.$active)).toBe(true);
    });

    it('should support shorthand with null (none active)', async () => {
      const NullUnion = model({
        api: {
          state: define.union(null, { A: Leaf }),
        },
      });
      const instance = create(NullUnion);
      const scope = fork();

      expect(scope.getState(instance.state.A.__.$active)).toBe(false);
      expect(scope.getState(instance.state.__.$current)).toBe(null);
    });
  });

  describe('define.group', () => {
    const GroupModel = model({
      api: {
        player: define.group(['pos'], {
          pos: Leaf,
          hp: Leaf,
        }),
      },
    });

    it('should support shorthand with initial keys', () => {
      const instance = create(GroupModel);
      const scope = fork();

      expect(scope.getState(instance.player.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.player.hp.__.$active)).toBe(false);
      expect(scope.getState(instance.player.__.$current).has('pos')).toBe(true);
    });

    it('should support granular enable/disable', async () => {
      const instance = create(GroupModel);
      const scope = fork();

      await allSettled(instance.player.__.enable, { scope, params: 'hp' });
      expect(scope.getState(instance.player.hp.__.$active)).toBe(true);

      await allSettled(instance.player.__.disable, { scope, params: 'pos' });
      expect(scope.getState(instance.player.pos.__.$active)).toBe(false);
    });

    it('should support master switch (all)', async () => {
      const instance = create(GroupModel);
      const scope = fork();

      await allSettled(instance.player.__.all, { scope, params: true });
      expect(scope.getState(instance.player.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.player.hp.__.$active)).toBe(true);

      await allSettled(instance.player.__.all, { scope, params: false });
      expect(scope.getState(instance.player.pos.__.$active)).toBe(false);
      expect(scope.getState(instance.player.hp.__.$active)).toBe(false);
    });
  });

  describe('Factory Dependency Injection', () => {
    const Consumer = model({
      deps: {
        $ext: define.store(0),
      },
      api: {
        $local: define.store(0),
      },
      impl: ({ deps, api }) => {
        api.$local.on(deps.$ext, (_, v) => v);
      },
    });

    it('should resolve sharedDeps for all children (union)', async () => {
      const SharedModel = model({
        api: {
          // A: Consumer is active, B: Consumer is disabled then
          u: define.union('A', { A: Consumer, B: Consumer }),
        },
      });

      const $ext = createStore(100);
      const instance1 = create({
        model: SharedModel,
        sharedDeps: { $ext },
      });
      const instance2 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default key
        initial: 'A',
      });
      const instance3 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default key
        initial: 'B',
      });

      // Collect current states for fork
      const instances = [instance1, instance2, instance3];
      const values = instances.flatMap((inst) => [
        [inst.u.A.__.$active, inst.u.A.__.$active.getState()],
        [inst.u.B.__.$active, inst.u.B.__.$active.getState()],
      ]);
      const scope = fork({ values });

      // Trigger a change to propagate initial value
      await allSettled($ext, { scope, params: 200 });

      unsafeZombieAccess(() => {
        // A: Consumer is active
        expect(scope.getState(instance1.u.A.$local)).toBe(200);
        // B: Consumer is disabled
        expect(scope.getState(instance1.u.B.$local)).toBe(UNREACHABLE);
        // A: Consumer is active (overriden)
        expect(scope.getState(instance2.u.A.$local)).toBe(200);
        // B: Consumer is disabled (overriden)
        expect(scope.getState(instance2.u.B.$local)).toBe(UNREACHABLE);
        // A: Consumer is disabled by { initial: 'B' }
        expect(scope.getState(instance3.u.A.$local)).toBe(UNREACHABLE);
        // B: Consumer is enabled by { initial: 'B' }
        expect(scope.getState(instance3.u.B.$local)).toBe(200);
      });

      // Without unsafeZombieAccess ZOMBIE access throws
      expect(() => scope.getState(instance1.u.B.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance2.u.B.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance3.u.A.$local)).toThrow('ZOMBIE ACCESS');
    });

    it('should resolve sharedDeps for all children (group)', async () => {
      const SharedModel = model({
        api: {
          u: define.group(['A'], { A: Consumer, B: Consumer }),
        },
      });

      const $ext = createStore(100);
      const instance1 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should use default keys
      });
      const instance2 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default keys
        initial: ['A', 'B'],
      });
      const instance3 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default keys
        initial: ['B'],
      });
      const instance4 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default key
        initial: [],
      });
      const instance5 = create({
        model: SharedModel,
        sharedDeps: { $ext },
        // Should override default key
        initial: null,
      });
      // Collect current states for fork
      const instances = [instance1, instance2, instance3, instance4, instance5];
      const values = instances.flatMap((inst) => [
        [inst.u.A.__.$active, inst.u.A.__.$active.getState()],
        [inst.u.B.__.$active, inst.u.B.__.$active.getState()],
      ]);

      // Debug logging
      console.log('Group test isActive states:');
      instances.forEach((inst, i) => {
        console.log(`  instance${i + 1}.u.A:`, inst.u.A.__.$active.getState());
        console.log(`  instance${i + 1}.u.B:`, inst.u.B.__.$active.getState());
      });

      const scope = fork({ values });

      // Trigger a change to propagate initial value
      await allSettled($ext, { scope, params: 200 });

      unsafeZombieAccess(() => {
        // A: Consumer is active by define.group(['A'],
        expect(scope.getState(instance1.u.A.$local)).toBe(200);
        // B: Consumer is disabled by define.group(['A'],
        expect(scope.getState(instance1.u.B.$local)).toBe(UNREACHABLE);
        // A: Consumer is active by initial: ['A', 'B'],
        expect(scope.getState(instance2.u.A.$local)).toBe(200);
        // B: Consumer is active by initial: ['A', 'B'],
        expect(scope.getState(instance2.u.B.$local)).toBe(200);
        // A: Consumer is disabled by initial: ['B'],
        expect(scope.getState(instance3.u.A.$local)).toBe(UNREACHABLE);
        // B: Consumer is active by initial: ['B'],
        expect(scope.getState(instance3.u.B.$local)).toBe(200);
        // A: Consumer is disabled by []
        expect(scope.getState(instance4.u.A.$local)).toBe(UNREACHABLE);
        // B: Consumer is disabled by []
        expect(scope.getState(instance4.u.B.$local)).toBe(UNREACHABLE);
        // A: Consumer is disabled by null
        expect(scope.getState(instance5.u.A.$local)).toBe(UNREACHABLE);
        // B: Consumer is disabled by null
        expect(scope.getState(instance5.u.B.$local)).toBe(UNREACHABLE);
      });

      expect(() => scope.getState(instance1.u.B.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance3.u.A.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance4.u.B.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance4.u.A.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance5.u.B.$local)).toThrow('ZOMBIE ACCESS');
      expect(() => scope.getState(instance5.u.B.$local)).toThrow('ZOMBIE ACCESS');
    });

    it('should prioritize specific deps over sharedDeps', async () => {
      const OverrideModel = model({
        api: {
          g: define.group(['A', 'B'], { A: Consumer, B: Consumer }),
        },
      });

      const $ext = createStore(100);
      const $spec = createStore(200);

      const instance = create({
        model: OverrideModel,
        deps: {
          A: { $ext: $spec },
        },
        sharedDeps: { $ext },
      });

      const scope = fork();

      // Trigger changes to propagate values
      await allSettled($ext, { scope, params: 300 });
      await allSettled($spec, { scope, params: 400 });
      expect(scope.getState(instance.g.A.$local)).toBe(400);
      expect(scope.getState(instance.g.B.$local)).toBe(300);
    });
  });

  describe('Unified Structural Definition', () => {
    it('should support mixed composition', () => {
      const Complex = model({
        api: {
          $root: define.store(0),
          nested: Leaf,
          u: define.union('A', { A: Leaf }),
          g: define.group(['B'], { B: Leaf }),
        },
      });

      const instance = create(Complex);
      expect(instance.$root).toBeDefined();
      expect(instance.nested.inc).toBeDefined();
      expect(instance.u.A.inc).toBeDefined();
      expect(instance.g.B.inc).toBeDefined();
    });
  });
});
