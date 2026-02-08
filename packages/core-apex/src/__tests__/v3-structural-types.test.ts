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

describe('Direct Union/Group Creation (First-Class Citizens)', () => {
  const LeafWithDeps = model({
    deps: {
      $shared: define.store(0),
    },
    api: {
      $local: define.store(0),
      inc: define.action<void>(),
    },
    impl: ({ deps, api }) => {
      api.$local.on(api.inc, (s) => s + 1);
      api.$local.on(deps.$shared, (_, v) => v);
    },
  });

  describe('create() with UnionDefinition', () => {
    it('should create a union definition directly with shorthand', () => {
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
        gameOver: LeafWithDeps,
      });

      const instance = create({
        model: GameState,
        initial: 'playing',
      });

      const scope = fork();

      expect(scope.getState(instance.playing.__.$active)).toBe(true);
      expect(scope.getState(instance.paused.__.$active)).toBe(false);
      expect(scope.getState(instance.gameOver.__.$active)).toBe(false);
      expect(scope.getState(instance.__.$current)).toBe('playing');
    });

    it('should create a union definition directly with null initial', () => {
      const GameState = define.union(null, {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
      });

      const instance = create({
        model: GameState,
        initial: null,
      });

      const scope = fork();

      expect(scope.getState(instance.playing.__.$active)).toBe(false);
      expect(scope.getState(instance.paused.__.$active)).toBe(false);
      expect(scope.getState(instance.__.$current)).toBe(null);
    });

    it('should support sharedDeps for direct union creation', async () => {
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
      });

      const $shared = createStore(42);
      const instance = create({
        model: GameState,
        sharedDeps: { $shared },
        initial: 'playing',
      });

      const scope = fork();

      // Check that shared deps are wired correctly
      await allSettled($shared, { scope, params: 100 });
      expect(scope.getState(instance.playing.$local)).toBe(100);
    });

    it('should support variant-specific deps for direct union creation', async () => {
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
      });

      const $global = createStore(1);
      const $specific = createStore(999);

      const instance = create({
        model: GameState,
        initial: 'playing',
        sharedDeps: { $shared: $global },
        deps: {
          paused: { $shared: $specific },
        },
      });

      const scope = fork();

      // playing should use shared dep
      await allSettled($global, { scope, params: 1 });
      expect(scope.getState(instance.playing.$local)).toBe(1);

      // Switch to paused
      await allSettled(instance.__.set, { scope, params: 'paused' });

      // The impl sets up the .on() handler, but the store already has value 999.
      // .on() only fires on updates, not on the current value.
      // Trigger an update to see the propagation work.
      await allSettled($specific, { scope, params: 999 });
      expect(scope.getState(instance.paused.$local)).toBe(999);

      // Update specific store and verify it propagates
      await allSettled($specific, { scope, params: 888 });
      expect(scope.getState(instance.paused.$local)).toBe(888);
    });

    it('should allow switching variants on directly created union', async () => {
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
        gameOver: LeafWithDeps,
      });

      const instance = create({
        model: GameState,
        initial: 'playing',
      });

      const scope = fork();

      // Initial state
      expect(scope.getState(instance.__.$current)).toBe('playing');

      // Switch to paused
      await allSettled(instance.__.set, { scope, params: 'paused' });
      expect(scope.getState(instance.__.$current)).toBe('paused');
      expect(scope.getState(instance.playing.__.$active)).toBe(false);
      expect(scope.getState(instance.paused.__.$active)).toBe(true);
      expect(scope.getState(instance.gameOver.__.$active)).toBe(false);

      // Switch to gameOver
      await allSettled(instance.__.set, { scope, params: 'gameOver' });
      expect(scope.getState(instance.__.$current)).toBe('gameOver');
      expect(scope.getState(instance.paused.__.$active)).toBe(false);
      expect(scope.getState(instance.gameOver.__.$active)).toBe(true);
    });

    it('should support using union definition inside a model api', () => {
      // This is the existing behavior - unions inside models
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
      });

      const Game = model({
        api: {
          state: GameState,
        },
      });

      const instance = create(Game);
      expect(instance.state.playing).toBeDefined();
      expect(instance.state.paused).toBeDefined();
      expect(instance.state.__).toBeDefined();
    });
  });

  describe('create() with GroupDefinition', () => {
    it('should create a group definition directly with shorthand', () => {
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
        render: LeafWithDeps,
      });

      const instance = create({
        model: PlayerBundle,
        initial: ['pos', 'hp'],
      });

      const scope = fork();

      expect(scope.getState(instance.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.hp.__.$active)).toBe(true);
      expect(scope.getState(instance.render.__.$active)).toBe(false);
      expect(scope.getState(instance.__.$current).has('pos')).toBe(true);
      expect(scope.getState(instance.__.$current).has('hp')).toBe(true);
      expect(scope.getState(instance.__.$current).has('render')).toBe(false);
    });

    it('should create a group definition directly with null initial', () => {
      const PlayerBundle = define.group(null, {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
      });

      const instance = create({
        model: PlayerBundle,
        initial: null,
      });

      const scope = fork();

      expect(scope.getState(instance.pos.__.$active)).toBe(false);
      expect(scope.getState(instance.hp.__.$active)).toBe(false);
    });

    it('should create a group definition with default (all active)', () => {
      // When using define.group with explicit initial: true (all active)
      const PlayerBundle = define.group(true, { pos: LeafWithDeps, hp: LeafWithDeps });

      const instance = create({
        model: PlayerBundle,
      });

      const scope = fork();

      // Default behavior for groups when initial: true: all active
      expect(scope.getState(instance.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.hp.__.$active)).toBe(true);
    });

    it('should create a group definition with default (all disabled)', () => {
      // When using define.group with explicit initial: false (all disabled)
      const PlayerBundle = define.group(false, { pos: LeafWithDeps, hp: LeafWithDeps });

      const instance = create({
        model: PlayerBundle,
      });

      const scope = fork();

      // Default behavior for groups when initial: false: all disabled
      expect(scope.getState(instance.pos.__.$active)).toBe(false);
      expect(scope.getState(instance.hp.__.$active)).toBe(false);
    });

    it('should support sharedDeps for direct group creation', async () => {
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
      });

      const $shared = createStore(42);
      const instance = create({
        model: PlayerBundle,
        sharedDeps: { $shared },
        initial: ['pos', 'hp'],
      });

      const scope = fork();

      // Check that shared deps are wired correctly to both members
      await allSettled($shared, { scope, params: 100 });
      expect(scope.getState(instance.pos.$local)).toBe(100);
      expect(scope.getState(instance.hp.$local)).toBe(100);
    });

    it('should support member-specific deps for direct group creation', async () => {
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
      });

      const $global = createStore(1);
      const $specific = createStore(999);

      const instance = create({
        model: PlayerBundle,
        initial: ['pos', 'hp'],
        sharedDeps: { $shared: $global },
        deps: {
          hp: { $shared: $specific },
        },
      });

      const scope = fork();

      // Trigger initial propagation
      await allSettled($global, { scope, params: 1 });

      // pos should use shared dep
      expect(scope.getState(instance.pos.$local)).toBe(1);

      // hp has specific dep with value 999, but .on() only fires on updates.
      // Trigger an update to see the propagation.
      await allSettled($specific, { scope, params: 999 });
      expect(scope.getState(instance.hp.$local)).toBe(999);

      // Update specific store and verify
      await allSettled($specific, { scope, params: 888 });
      expect(scope.getState(instance.hp.$local)).toBe(888);
      // pos should not be affected
      expect(scope.getState(instance.pos.$local)).toBe(1);
    });

    it('should allow granular control on directly created group', async () => {
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
        render: LeafWithDeps,
      });

      const instance = create({
        model: PlayerBundle,
        initial: ['pos'],
      });

      const scope = fork();

      // Initial state
      expect(scope.getState(instance.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.hp.__.$active)).toBe(false);

      // Enable hp
      await allSettled(instance.__.enable, { scope, params: 'hp' });
      expect(scope.getState(instance.hp.__.$active)).toBe(true);

      // Disable pos
      await allSettled(instance.__.disable, { scope, params: 'pos' });
      expect(scope.getState(instance.pos.__.$active)).toBe(false);

      // Toggle render (inactive -> active)
      await allSettled(instance.__.toggle, { scope, params: 'render' });
      expect(scope.getState(instance.render.__.$active)).toBe(true);

      // Toggle render again (active -> inactive)
      await allSettled(instance.__.toggle, { scope, params: 'render' });
      expect(scope.getState(instance.render.__.$active)).toBe(false);
    });

    it('should support master switch on directly created group', async () => {
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
        render: LeafWithDeps,
      });

      const instance = create({
        model: PlayerBundle,
        initial: ['pos'],
      });

      const scope = fork();

      // Enable all
      await allSettled(instance.__.all, { scope, params: true });
      expect(scope.getState(instance.pos.__.$active)).toBe(true);
      expect(scope.getState(instance.hp.__.$active)).toBe(true);
      expect(scope.getState(instance.render.__.$active)).toBe(true);

      // Disable all
      await allSettled(instance.__.all, { scope, params: false });
      expect(scope.getState(instance.pos.__.$active)).toBe(false);
      expect(scope.getState(instance.hp.__.$active)).toBe(false);
      expect(scope.getState(instance.render.__.$active)).toBe(false);
    });

    it('should support using group definition inside a model api', () => {
      // This is the existing behavior - groups inside models
      const PlayerBundle = define.group(['pos'], {
        pos: LeafWithDeps,
        hp: LeafWithDeps,
      });

      const Game = model({
        api: {
          player: PlayerBundle,
        },
      });

      const instance = create(Game);
      expect(instance.player.pos).toBeDefined();
      expect(instance.player.hp).toBeDefined();
      expect(instance.player.__).toBeDefined();
    });
  });

  describe('Complex Direct Structural Types', () => {
    it('should handle nested unions in direct creation', async () => {
      const SubUnion = define.union('A', {
        A: LeafWithDeps,
        B: LeafWithDeps,
      });

      // Union containing another union is not directly supported,
      // but we can have models that contain unions
      const Container = model({
        api: {
          sub: SubUnion,
        },
      });

      const instance = create(Container);
      const scope = fork();

      expect(scope.getState(instance.sub.__.$current)).toBe('A');
      expect(scope.getState(instance.sub.A.__.$active)).toBe(true);
    });

    it('should handle complex dependency injection scenarios', async () => {
      const Logger = model({
        api: {
          log: define.action<string>(),
        },
        impl: ({ api }) => {
          api.log.watch((msg) => console.log(`[LOG] ${msg}`));
        },
      });

      const Service = model({
        deps: {
          logger: Logger,
        },
        api: {
          doWork: define.action<void>(),
        },
        impl: ({ deps, api }) => {
          api.doWork.watch(() => {
            deps.logger.log('Work done!');
          });
        },
      });

      const ServiceUnion = define.union('service1', {
        service1: Service,
        service2: Service,
      });

      const loggerInstance = create(Logger);
      const instance = create({
        model: ServiceUnion,
        sharedDeps: { logger: loggerInstance },
        initial: 'service1',
      });

      const scope = fork();

      // service1 is active, so we can access its API
      expect(scope.getState(instance.service1.__.$active)).toBe(true);
      expect(instance.service1.doWork).toBeDefined();

      // service2 is not active (in zombie state), accessing API would throw
      // We can verify it's accessible via unsafeZombieAccess or by activating it
      unsafeZombieAccess(() => {
        expect(instance.service2.doWork).toBeDefined();
      });

      // Switch to service2 and verify it's accessible
      await allSettled(instance.__.set, { scope, params: 'service2' });
      expect(scope.getState(instance.service2.__.$active)).toBe(true);
      expect(instance.service2.doWork).toBeDefined();
    });

    it('should support lifecycle controls on directly created unions', async () => {
      const GameState = define.union('playing', {
        playing: LeafWithDeps,
        paused: LeafWithDeps,
      });

      const instance = create({
        model: GameState,
        initial: 'playing',
      });

      const scope = fork();

      // Verify __ lifecycle is available on variants
      expect(instance.playing.__.$active).toBeDefined();
      expect(instance.playing.__.enable).toBeDefined();

      // Initially playing is active
      expect(scope.getState(instance.playing.__.$active)).toBe(true);

      // Switch via variant enable
      await allSettled(instance.paused.__.enable, { scope });
      expect(scope.getState(instance.__.$current)).toBe('paused');
    });

    it('should support lifecycle controls on directly created groups', async () => {
      const Bundle = define.group(['A'], {
        A: LeafWithDeps,
        B: LeafWithDeps,
      });

      const instance = create({
        model: Bundle,
        initial: ['A'],
      });

      const scope = fork();

      // Verify __ lifecycle is available on members
      expect(instance.A.__.$active).toBeDefined();
      expect(instance.A.__.enable).toBeDefined();
      expect(instance.A.__.disable).toBeDefined();
      expect(instance.A.__.toggle).toBeDefined();

      // Initially A is active
      expect(scope.getState(instance.A.__.$active)).toBe(true);
      expect(scope.getState(instance.B.__.$active)).toBe(false);
    });
  });
});
