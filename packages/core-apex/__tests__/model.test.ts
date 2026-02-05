import { describe, it, expect, vi } from 'vitest';
import {
  createStore,
  createEvent,
  createEffect,
  sample,
  is,
  fork,
  allSettled,
  Store,
  StoreWritable,
  Effect,
  EventCallable,
} from 'effector';
import {
  model,
  define,
  create,
  override,
  redefine,
  unsafeZombieAccess,
  RAW_UNIT,
  InferInstance,
} from '../index';

export function assertType<T extends U, U>(..._args: []) {}

describe('Apex Models Master Suite', () => {
  // =================================================================
  // 1. DEFINITIONS API
  // =================================================================
  describe('1. Definitions API', () => {
    it('should create correct store definitions', () => {
      expect(define.store(10)).toEqual({ kind: 'store', default: 10, direction: 'in' });
    });
    it('should create correct storeWritable definitions', () => {
      expect(define.storeWritable(10)).toEqual({
        kind: 'storeWritable',
        default: 10,
        direction: 'bi',
      });
    });
    it('should create correct event definitions', () => {
      expect(define.event<number>()).toEqual({ kind: 'event', direction: 'in' });
    });
    it('should create correct eventCallable definitions', () => {
      expect(define.eventCallable<number>()).toEqual({
        kind: 'eventCallable',
        direction: 'out',
        _payload: undefined,
      });
    });
    it('should create correct value definitions', () => {
      expect(define.val('static')).toEqual({ kind: 'val', value: 'static' });
    });
    it('should create correct derived definitions', () => {
      expect(define.derived<boolean>()).toEqual({ kind: 'derived' });
    });
    it('should create correct effect definitions', () => {
      expect(define.effect<string, number>()).toEqual({ kind: 'effect', direction: 'in' });
    });
    it('should create correct effectCallable definitions', () => {
      expect(define.effectCallable<string, number>()).toEqual({
        kind: 'effectCallable',
        direction: 'out',
        _p: undefined,
        _d: undefined,
        _f: undefined,
      });
    });
    it('should create correct array definitions', () => {
      expect(define.array([1, 2])).toEqual({ kind: 'array', default: [1, 2] });
    });
    it('should support optional() wrapper', () => {
      expect(define.optional(define.store(0))).toEqual({
        kind: 'store',
        default: 0,
        direction: 'in',
        optional: true,
      });
    });
  });

  // =================================================================
  // 2. MODEL ANALYSIS & DESCRIPTORS
  // =================================================================
  describe('2. Model Analysis & Descriptors', () => {
    it('should calculate correct offsets for flat api', () => {
      const M = model({
        api: {
          $a: define.store(1),
          $b: define.store(2),
          v: define.val(3),
        },
      });
      const desc = M.$descriptor;
      expect(desc.props.$a.offset).toBe(1);
      expect(desc.props.$b.offset).toBe(2);
      expect(desc.props.v.offset).toBe(3);
      expect(desc.totalSize).toBe(4);
    });

    it('should still support legacy "props" for analysis', () => {
      const M = model({
        props: {
          $a: define.store(1),
        },
      } as any);
      expect(M.$descriptor.props.$a).toBeDefined();
    });

    it('should calculate correct offsets for nested features', () => {
      const Child = model({ api: { $c: define.store(0) } });
      const Parent = model({
        api: { $p: define.store(0) },
        features: { f1: Child, f2: Child },
      });
      const desc = Parent.$descriptor;
      expect(desc.props.$p.offset).toBe(1);
      expect(desc.features.f1.offset).toBe(2);
      expect(desc.features.f2.offset).toBe(4);
      expect(desc.totalSize).toBe(6);
    });
  });

  // =================================================================
  // 3. ACCESSOR INTEGRITY
  // =================================================================
  describe('3. Accessor Integrity', () => {
    it('should provide getters and setters for props', () => {
      const M = model({ api: { $s: define.store(0), v: define.val(1) } });
      const desc = M.$descriptor;
      const mem: any[] = [null, null, 1];
      const inst = new desc.AccessorClass(mem, 0);

      expect(inst.$s).toBe(null);
      inst.$s = 'unit';
      expect(mem[1]).toBe('unit');
      expect(inst.v).toBe(1);

      try {
        inst.v = 2;
      } catch (e) {}
      expect(mem[2]).toBe(1);
    });

    it('should cache feature instances', () => {
      const Child = model({ api: { $c: define.store(0) } });
      const M = model({ features: { f: Child } });
      const instance = create(M);
      expect(instance.f).toBe(instance.f);
    });
  });

  // =================================================================
  // 4. OVERRIDES & REDEFINE
  // =================================================================
  describe('4. Overrides & Redefine', () => {
    it('should merge overrides deeply', () => {
      const o = override<any>({ 'f.$c': 10 });
      expect(o).toEqual({ f: { $c: 10 } });
    });

    it('should redefine default definitions', () => {
      const Base = model({ api: { $s: define.store(0) } });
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
      const M = model({ api: { $s: define.store(0) } });
      const inst = create(M, override<any>({ $s: $external }));
      expect(inst.$s[RAW_UNIT] || inst.$s).toBe($external);
    });

    it('should inject deps into impl', () => {
      const ctxFx = createEffect<void, string>(() => 'ctx');
      let capturedCtx = null;
      const M = model({
        deps: { fx: define.effect<void, string>() },
        setup: ({ deps }) => {
          capturedCtx = deps;
          return {};
        },
      });
      create({ model: M, deps: { fx: ctxFx } });
      expect(capturedCtx!.fx).toBe(ctxFx);
    });
  });

  // =================================================================
  // 6. MODES LIFECYCLE
  // =================================================================
  describe('6. Modes Lifecycle', () => {
    const ModeA = model({
      api: { $count: define.store(0), tick: define.event<void>() },
      setup: ({ api }) => {
        sample({
          clock: api.tick,
          source: api.$count,
          fn: (c) => c + 1,
          target: api.$count,
        });
      },
    });
    const Switcher = model({
      api: { $mode: define.store('A') },
      modes: {
        group: {
          source: (s: any) => s.$mode,
          cases: {
            A: ModeA,
            B: model({ api: { $dummy: define.store(0) } }),
          },
        },
      },
    });

    it('should wire initial mode logic', async () => {
      const inst = create(Switcher);
      const scope = fork();
      await allSettled(inst.group.A.tick, { scope });
      expect(scope.getState(inst.group.A.$count)).toBe(1);
    });

    it('should clear logic and reset state when switching', async () => {
      const inst = create(Switcher);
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

    it('should handle static value sources immediately', () => {
      const StaticSourceModel = model({
        api: {},
        modes: {
          group: {
            source: () => 'active', // Returning a value, not a store
            cases: {
              active: model({ api: { $val: define.store(1) } }),
              inactive: model({ api: { $val: define.store(0) } }),
            },
          },
        },
      });

      const inst = create(StaticSourceModel);
      const scope = fork();
      // Should resolve immediately during creation/logic walking
      expect(scope.getState(inst.group.active.$val)).toBe(1);
    });
  });

  // =================================================================
  // 7. COLLISION SYSTEM
  // =================================================================
  describe('7. Collision System', () => {
    it('should detect API vs Features collision', () => {
      expect(() =>
        model({
          api: { core: define.store(0) },
          features: { core: model({}) },
        }),
      ).toThrow("⛔ CONFIG ERROR: Prop name 'core' collides with a Feature name.");
    });

    it('should detect API vs Modes collision', () => {
      expect(() =>
        model({
          api: { core: define.store(0) },
          modes: { core: { source: () => null, cases: {} } },
        }),
      ).toThrow("⛔ CONFIG ERROR: Prop name 'core' collides with a Mode Group name.");
    });

    it('should detect Features vs Modes collision', () => {
      expect(() =>
        model({
          features: { core: model({}) },
          modes: { core: { source: () => null, cases: {} } },
        }),
      ).toThrow("⛔ CONFIG ERROR: Feature name 'core' collides with a Mode Group name.");
    });

    it('should allow valid non-colliding configuration', () => {
      const M = model({
        api: { p: define.store(0) },
        features: { f: model({}) },
        modes: { m: { source: () => null, cases: {} } },
      });
      expect(M).toBeDefined();
    });
  });

  // =================================================================
  // 8. DEEP FRACTAL INTEGRATION
  // =================================================================
  describe('8. Deep Fractal Integration', () => {
    it('should work across deep structures', async () => {
      const Leaf = model({
        api: { $val: define.store(0), inc: define.event<void>() },
        setup: ({ api }) => {
          sample({
            clock: api.inc,
            source: api.$val,
            fn: (v) => v + 1,
            target: api.$val,
          });
        },
      });
      const Root = model({
        features: { leaf: Leaf },
      });

      const inst = create(Root);
      const scope = fork();
      await allSettled(inst.leaf.inc, { scope });
      expect(scope.getState(inst.leaf.$val)).toBe(1);
    });
  });

  // =================================================================
  // 9. ZOMBIE PROTECTION
  // =================================================================
  describe('9. Zombie Protection', () => {
    it('should throw on imperative access to dead regions', async () => {
      const M = model({
        api: { $flying: define.store(true) },
        modes: {
          op: {
            source: (s: any) => s.$flying,
            cases: {
              true: model({ api: { $alt: define.store(100) } }),
              false: model({}),
            },
          },
        },
      });

      const inst = create(M);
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
      expect(() => scope.getState(retainedProxy)).toThrow('⛔ ZOMBIE STATE DETECTED');
    });

    it('should prevent logic execution but allow graph propagation (with internal clearing)', async () => {
      const internalSpy = vi.fn();
      const externalSpy = vi.fn();

      const M = model({
        api: { $active: define.store(true) },
        modes: {
          m: {
            source: (s: any) => s.$active,
            cases: {
              true: model({
                api: { ev: define.event<void>() },
                setup: ({ api }) => {
                  sample({
                    clock: api.ev,
                    target: createEffect(internalSpy),
                  });
                },
              }),
              false: model({}),
            },
          },
        },
      });

      const inst = create(M);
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
        api: { $status: define.store('') }, // Matches no case
        modes: {
          m: {
            source: (s: any) => s.$status,
            cases: {
              online: model({ api: { $val: define.store(1) } }),
              offline: model({ api: { $val: define.store(0) } }),
            },
          },
        },
      });

      const inst = create(M);
      const scope = fork();

      // Accessing 'online' mode which is a ghost
      expect(() => inst.m.online.$val).toThrow('⛔ ZOMBIE ACCESS');
      expect(() => inst.m.offline.$val).toThrow('⛔ ZOMBIE ACCESS');

      let ghostProxy: any;
      unsafeZombieAccess(() => {
        ghostProxy = inst.m.online.$val;
      });
      expect(() => scope.getState(ghostProxy)).toThrow('⛔ ZOMBIE STATE DETECTED');

      // Now enter it
      await allSettled(inst.$status, { scope, params: 'online' });
      expect(scope.getState(inst.m.online.$val)).toBe(1); // Works now
      expect(() => inst.m.offline.$val).toThrow('⛔ ZOMBIE ACCESS'); // Still ghost
    });
  });

  // =================================================================
  // 10. SCENARIO: APEX MONSTER
  // =================================================================
  describe('10. Scenario: Apex Monster', () => {
    // --- Definitions ---
    const InternalLogic = model({
      api: {
        $value: define.store(0),
        $value2: define.store(0),
        $value3: define.store(0),
        update: define.event<number>(),
      },
      setup: ({ api }) => {
        return {
          $isPositive: api.$value.map((v: number) => v > 0),
          hiddenInternal: 'secret',
        };
      },
    });

    const Logger = model({
      api: {
        logFx: define.effect<string, void>(),
      },
      setup: () => ({ lastLog: createStore('') }),
    });

    const CombatMode = model({
      api: { $dps: define.store(100), attack: define.event() },
      setup: () => ({ $isAggressive: createStore(true) }),
    });

    const SocialMode = model({
      api: { $charisma: define.store(10), talk: define.event<string>() },
      setup: () => ({ $isFriendly: createStore(true) }),
    });

    const ApexMonster = model({
      api: {
        // Primitives
        $name: define.store('Godzilla'),
        $tags: define.array<string>(['kaiju', 'atomic']),
        rank: define.val(1),
        rank2: define.val(1),

        // Dependencies
        apiFx: define.effect<number, { success: boolean }>(),
        externalStatus: define.derived<boolean>(),

        // Core Events
        spawn: define.event<void>(),
      },

      features: {
        brain: InternalLogic,
        logger: Logger,
      },

      modes: {
        behavior: {
          source: (props: any) => props.$name, // Logical link
          cases: {
            aggressive: CombatMode,
            passive: SocialMode,
          },
        },
      },

      setup: ({ api }) => {
        return {
          // Monster Public API
          $isDead: api.brain.$value.map((v: number) => v <= -100),
          action: createEvent(),
        };
      },
    });

    it('should verify ApexMonster hierarchy, results, and mode access with overrides', async () => {
      // Setup overrides
      const spyLog = vi.fn();
      const instance = create(
        ApexMonster,
        override<any, any>({
          // ROOT OVERRIDES
          $name: createStore('King Kong'), // Controls mode switch
          rank: 99,
          externalStatus: createStore(true),

          // DEEP FRACTAL OVERRIDES
          'brain.$value': createStore(50),
          'logger.logFx': createEffect(spyLog),

          // MULTIVERSE OVERRIDES (Injecting into potential modes)
          'behavior.aggressive.$dps': createStore(5000),
          'behavior.passive.$charisma': createStore(100),
        }),
      );

      const scope = fork();

      // 1. Root Props
      expect(scope.getState(instance.$name)).toBe('King Kong');
      expect(instance.rank).toBe(99);

      // 2. Fractal Pathing
      // $isPositive is derived from brain.$value which is overridden to 50
      expect(scope.getState(instance.brain.$isPositive)).toBe(true);

      // 3. Logger effect verification
      await allSettled(instance.logger.logFx, { scope, params: 'test' });
      expect(spyLog).toHaveBeenCalledWith('test');

      // 4. Mode Pathing
      // King Kong is not matched by specific strings 'aggressive' or 'passive'
      // We set $name to 'King Kong', so neither case matches.

      // Initially 'King Kong' matches nothing -> both modes are zombies
      expect(() => instance.behavior.aggressive.$dps).toThrow('⛔ ZOMBIE ACCESS');

      // Switch to aggressive
      await allSettled(instance.$name, { scope, params: 'aggressive' });

      // Now we should be able to access aggressive features
      // And the override 'behavior.aggressive.$dps' (5000) should be applied
      expect(scope.getState(instance.behavior.aggressive.$dps)).toBe(5000);
      expect(scope.getState(instance.behavior.aggressive.$isAggressive)).toBe(true);

      // Passive is zombie
      expect(() => instance.behavior.passive.$charisma).toThrow('⛔ ZOMBIE ACCESS');

      // Switch to passive
      await allSettled(instance.$name, { scope, params: 'passive' });

      // Now passive is active
      expect(scope.getState(instance.behavior.passive.$charisma)).toBe(100);

      // Aggressive is zombie
      expect(() => instance.behavior.aggressive.$dps).toThrow('⛔ ZOMBIE ACCESS');

      // 5. Monster Results
      expect(scope.getState(instance.$isDead)).toBe(false);
      await allSettled(instance.brain.$value, { scope, params: -200 });
      expect(scope.getState(instance.$isDead)).toBe(true);
    });

    it('should pass negative type tests (verified via tsc)', () => {
      type MonsterType = InferInstance<typeof ApexMonster>;
      create(
        ApexMonster,
        override<MonsterType>({
          // ROOT OVERRIDES
          $name: createStore('King Kong'),
          rank: 99,
          externalStatus: createStore(true),

          // DEEP FRACTAL OVERRIDES
          'brain.$value': createStore(50),
          'logger.logFx': createEffect((s: string) => console.log(s)),

          // MULTIVERSE OVERRIDES (Injecting into potential modes)
          'behavior.aggressive.$dps': createStore(5000),
          'behavior.passive.$charisma': createStore(100),

          // --- NEGATIVE TESTS (Typo Protection) ---

          // @ts-expect-error - Safety: Typo in Path
          'brain.$val_typo': createStore(0),

          // @ts-expect-error - Safety: Typo in Variant Name
          'behavior.PEACEFUL.$isFriendly': createStore(true),

          // --- NEGATIVE TESTS (Type Integrity) ---

          // @ts-expect-error - Safety: Value Type Mismatch (Store<string> vs Store<number>)
          'brain.$value2': createStore('NaN'),

          // @ts-expect-error - Safety: Primitive Type Mismatch (number vs string)
          rank2: 'First Place',
        }),
      );
    });

    it('should verify override without generic (runtime check)', () => {
      // This test ensures that calling override without generic still compiles and runs,
      // though strict property checking inside the object literal is looser.
      const instance = create(
        ApexMonster,
        override({
          $name: createStore('Mothra'),
        }),
      );
      const scope = fork();
      expect(scope.getState(instance.$name)).toBe('Mothra');
    });

    it('should verify type inference via assertType (verified via tsc)', () => {
      const instance = create(ApexMonster);

      // 1. Root Props
      assertType<typeof instance.$name, StoreWritable<string>>();
      assertType<typeof instance.rank, number>();

      // 2. Fractal Pathing
      assertType<typeof instance.brain.$isPositive, Store<boolean>>();
      assertType<typeof instance.logger.logFx, Effect<string, void, any>>();

      // 3. Mode Pathing
      assertType<typeof instance.behavior.aggressive.$dps, StoreWritable<number>>();
      assertType<typeof instance.behavior.passive.$isFriendly, Store<boolean>>();

      // 4. Monster Results
      assertType<typeof instance.$isDead, Store<boolean>>();
      assertType<typeof instance.action, EventCallable<void>>();
    });
  });

  // =================================================================
  // 11. SCENARIO: BOEING PILOT
  // =================================================================
  describe('11. Scenario: Boeing Pilot', () => {
    // --- Definitions ---
    const PersonFeature = model({
      api: {
        $name: define.store('Anonymous'),
        $wallet: define.store(0),
        employer: define.val('Unknown'),
      },
    });

    const PilotFeature = model({
      api: {
        $totalFlights: define.store(0),
        incFlights: define.event(),
      },
      setup: ({ api }) => {
        sample({
          clock: api.incFlights,
          source: api.$totalFlights,
          fn: (total: number) => total + 1,
          target: api.$totalFlights,
        });
      },
    });

    const FlightMode = model({
      api: {
        $altitude: define.store(0),
        land: define.event<void>(),
      },
      setup: ({ api }) => {
        return {
          $isAtCruise: api.$altitude.map((a: number) => a > 10000),
        };
      },
    });

    const GroundMode = model({
      api: {
        $fuelLevel: define.store(100),
        refuel: define.event<number>(),
        takeOff: define.event<void>(),
        getPaid: define.event<void>(),
      },
      setup: ({ api }) => {
        sample({
          clock: api.refuel,
          source: api.$fuelLevel,
          fn: (level: number, add: number) => Math.min(level + add, 100),
          target: api.$fuelLevel,
        });
      },
    });

    const BoeingPilot = model({
      deps: {
        printer: define.effect<string, void>(),
        $flyRate: define.store(500),
      },
      api: {
        $isFlying: define.store(false),
        reportStatus: define.event<void>(),
      },
      features: {
        person: redefine(
          PersonFeature,
          override({
            employer: define.val('Boeing'),
          }),
        ),
        pilot: PilotFeature,
      },
      modes: {
        operation: {
          source: (scope: any) => scope.$isFlying,
          match: (isFlying: boolean) => (isFlying ? 'flight' : 'ground'),
          cases: { flight: FlightMode, ground: GroundMode },
        },
      },
      setup: ({ deps, api }: any) => {
        const $pendingPayout = createStore(0);

        // Ground: Take off -> Switch to Flight
        sample({
          clock: api.operation.ground.takeOff,
          fn: () => true,
          target: [api.$isFlying, api.pilot.incFlights],
        });

        // Flight: Land -> Switch to Ground
        sample({
          clock: api.operation.flight.land,
          fn: () => false,
          target: api.$isFlying,
        });

        // Accumulate Pay
        sample({
          clock: api.pilot.incFlights,
          source: { current: $pendingPayout, rate: deps.$flyRate },
          fn: ({ current, rate }: any) => current + rate,
          target: $pendingPayout,
        });

        // Get Paid on Ground
        sample({
          clock: api.operation.ground.getPaid,
          source: { wallet: api.person.$wallet, accrued: $pendingPayout },
          fn: ({ wallet, accrued }: any) => wallet + accrued,
          target: api.person.$wallet,
        });

        sample({
          clock: api.operation.ground.getPaid,
          target: $pendingPayout.reinit,
        });

        // Status Reporting
        sample({
          clock: api.reportStatus,
          source: {
            isFlying: api.$isFlying,
            name: api.person.$name,
            payout: $pendingPayout,
            altitude: api.operation.flight.$altitude,
            fuelLevel: api.operation.ground.$fuelLevel,
          },
          fn: (state: any) => {
            const report = state.isFlying
              ? `In Flight at ${state.altitude}m`
              : `On Ground (Fuel: ${state.fuelLevel}%)`;
            return `Report for ${state.name} (${api.person.employer}): ${report}. Pending Pay: ${state.payout}$`;
          },
          target: deps.printer,
        });

        return { $pendingPayout };
      },
    });

    it('should execute full mission interaction', async () => {
      const loggerSpy = vi.fn();
      const loggerFx = createEffect(loggerSpy);

      // --- Factory Usage with Overrides ---
      const captainPilot = create({
        model: BoeingPilot,
        deps: {
          printer: loggerFx,
          $flyRate: createStore(1500),
        },
        features: {
          person: {
            $name: createStore('Captain Maverick'),
          },
        },
      });

      const scope = fork();

      // 1. Initial State (Ground)
      expect(scope.getState(captainPilot.$isFlying)).toBe(false);
      expect(captainPilot.person.employer).toBe('Boeing');

      // 2. Report Status (Ground)
      await allSettled(captainPilot.reportStatus, { scope });
      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Report for Captain Maverick (Boeing): On Ground (Fuel: 100%). Pending Pay: 0$',
      );

      // 3. Take Off
      await allSettled(captainPilot.operation.ground.takeOff, { scope });
      expect(scope.getState(captainPilot.$isFlying)).toBe(true);

      // 4. In Flight Interactions
      // Ground is now zombie
      expect(() => captainPilot.operation.ground.$fuelLevel).toThrow('⛔ ZOMBIE ACCESS');

      // Check Flight stats
      expect(scope.getState(captainPilot.pilot.$totalFlights)).toBe(1);

      // Set Altitude
      await allSettled(captainPilot.operation.flight.$altitude, {
        scope,
        params: 11000,
      });

      await allSettled(captainPilot.reportStatus, { scope });
      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Report for Captain Maverick (Boeing): In Flight at 11000m. Pending Pay: 1500$',
      );

      // 5. Land
      await allSettled(captainPilot.operation.flight.land, { scope });
      expect(scope.getState(captainPilot.$isFlying)).toBe(false);

      // 6. Back on Ground - Get Paid
      // Wallet initial 0
      expect(scope.getState(captainPilot.person.$wallet)).toBe(0);

      await allSettled(captainPilot.operation.ground.getPaid, { scope });
      expect(scope.getState(captainPilot.person.$wallet)).toBe(1500);

      // Verify accrued cleared
      await allSettled(captainPilot.reportStatus, { scope });
      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Report for Captain Maverick (Boeing): On Ground (Fuel: 100%). Pending Pay: 0$',
      );
    });
  });
});
