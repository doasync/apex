import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createStore,
  createEvent,
  createEffect,
  sample,
  is,
  Store,
} from 'effector';
import {
  model,
  define,
  create,
  override,
  redefine,
  type Model,
} from './apex-models';

describe('Apex Models Architecture', () => {
  // =================================================================
  // 1. PRIMITIVES & ALLOCATION
  // =================================================================
  describe('1. Primitives & Allocation', () => {
    it('should allocate and hydrate basic primitives', () => {
      const M = model({
        props: {
          $num: define.store(10),
          $arr: define.array(['a']),
          val: define.val('static'),
          ev: define.event<number>(),
          fx: define.effect<void, string>(),
        },
      });

      const instance = create(M);

      // Stores
      expect(is.store(instance.$num)).toBe(true);
      expect(instance.$num.getState()).toBe(10);

      // Arrays
      expect(is.store(instance.$arr)).toBe(true);
      expect(instance.$arr.getState()).toEqual(['a']);

      // Values (Raw)
      expect(instance.val).toBe('static');

      // Events & Effects
      expect(is.event(instance.ev)).toBe(true);
      expect(is.effect(instance.fx)).toBe(true);
    });

    it('should accept root-level overrides via create(model, overrides)', () => {
      const M = model({
        props: { $count: define.store(0) },
      });

      const instance = create(M, override({ $count: 99 }));
      expect(instance.$count.getState()).toBe(99);
    });
  });

  // =================================================================
  // 2. FEATURES (FRACTAL COMPOSITION)
  // =================================================================
  describe('2. Features (Static Composition)', () => {
    const Child = model({
      props: { $c: define.store(100) },
      impl: (scope) => ({ $doubled: scope.$c.map((x) => x * 2) }),
    });

    const Parent = model({
      props: { $p: define.store(1) },
      features: {
        left: Child,
        right: Child,
      },
    });

    it('should allocate nested features in flat memory', () => {
      const instance = create(Parent);

      expect(instance.left.$c.getState()).toBe(100);
      expect(instance.right.$c.getState()).toBe(100);
      expect(instance.left.$doubled.getState()).toBe(200);
    });

    it('should support deep path overrides', () => {
      const instance = create(
        Parent,
        override({
          'left.$c': 5,
          'right.$c': 10,
        }),
      );

      expect(instance.left.$c.getState()).toBe(5);
      expect(instance.left.$doubled.getState()).toBe(10); // Logic runs
      expect(instance.right.$c.getState()).toBe(10);
      expect(instance.right.$doubled.getState()).toBe(20);
    });
  });

  // =================================================================
  // 3. MODES (DYNAMIC LIFECYCLE & RAII)
  // =================================================================
  describe('3. Modes (Dynamic Lifecycle)', () => {
    const ModeA = model({
      props: { $count: define.store(0), tick: define.event() },
      impl: (scope) => {
        sample({
          clock: scope.tick,
          source: scope.$count,
          fn: (c) => c + 1,
          target: scope.$count,
        });
      },
    });

    const ModeB = model({
      props: { $text: define.store('b') },
    });

    const Switcher = model({
      props: { $mode: define.store('A') },
      modes: {
        group: {
          source: (s) => s.$mode,
          cases: { A: ModeA, B: ModeB },
        },
      },
    });

    it('should switch memory regions', () => {
      const instance = create(Switcher);

      // Start in A
      expect(instance.group.A.$count.getState()).toBe(0);

      // Logic should work
      instance.group.A.tick();
      expect(instance.group.A.$count.getState()).toBe(1);

      // Switch to B
      // @ts-expect-error
      instance.$mode.setState('B');

      // A's logic should be dead (Zombie check)
      instance.group.A.tick();
      // Even though we triggered the event, the sample shouldn't run
      // because the region was cleared.
      expect(instance.group.A.$count.getState()).toBe(0); // It actually resets on exit!
    });

    it('should RESET memory state when re-entering a mode', () => {
      const instance = create(Switcher);

      // 1. Modify State in A
      instance.group.A.tick();
      instance.group.A.tick();
      expect(instance.group.A.$count.getState()).toBe(2);

      // 2. Leave A
      // @ts-expect-error
      instance.$mode.setState('B');

      // 3. Re-enter A
      // @ts-expect-error
      instance.$mode.setState('A');

      // 4. State should be reset to default (0)
      expect(instance.group.A.$count.getState()).toBe(0);
    });

    it('should destroy logic (RAII) when leaving a mode', () => {
      const spy = vi.fn();

      const SideEffectMode = model({
        props: { trigger: define.event() },
        impl: (scope) => {
          scope.trigger.watch(spy);
        },
      });

      const App = model({
        props: { $status: define.store('on') },
        modes: {
          lifecycle: {
            source: (s) => s.$status,
            // @ts-expect-error
            cases: { on: SideEffectMode, off: model({}) },
          },
        },
      });

      const instance = create(App);

      // Active
      instance.lifecycle.on.trigger();
      expect(spy).toHaveBeenCalledTimes(1);

      // Deactivate
      // @ts-expect-error
      instance.$status.setState('off');

      // Trigger again (should be dead)
      instance.lifecycle.on.trigger();
      expect(spy).toHaveBeenCalledTimes(1); // Count should not increase
    });
  });

  // =================================================================
  // 4. CONTEXT (DEPENDENCY INJECTION)
  // =================================================================
  describe('4. Context & DI', () => {
    const Service = model({
      context: {
        api: define.effect<string, string>(),
        $config: define.store({ env: 'dev' }),
      },
      props: {
        fetch: define.event<string>(),
        $result: define.store(''),
      },
      impl: (scope, { context }) => {
        sample({
          clock: scope.fetch,
          target: context.api,
        });
        sample({
          clock: context.api.doneData,
          target: scope.$result,
        });
      },
    });

    it('should inject context from create()', async () => {
      const mockApi = createEffect(async (id: string) => `data-${id}`);
      const mockConfig = createStore({ env: 'prod' });

      const instance = create({
        model: Service,
        context: {
          api: mockApi,
          $config: mockConfig,
        },
      });

      await instance.fetch('123');
      expect(instance.$result.getState()).toBe('data-123');
    });
  });

  // =================================================================
  // 5. REDEFINE & OVERRIDE (INHERITANCE)
  // =================================================================
  describe('5. Redefine & Override', () => {
    const Base = model({
      props: {
        $theme: define.store('light'),
        limit: define.val(10),
      },
    });

    it('should redefine default values at definition time', () => {
      const DarkBase = redefine(Base, {
        $theme: define.store('dark'),
        limit: define.val(50),
      });

      const instance = create(DarkBase);
      expect(instance.$theme.getState()).toBe('dark');
      expect(instance.limit).toBe(50);
    });

    it('should work with override() helper inside redefine()', () => {
      // This tests the specific TS fix we implemented
      const CustomBase = redefine(
        Base,
        override({
          $theme: define.store('blue'),
          limit: define.val(99),
        }),
      );

      const instance = create(CustomBase);
      expect(instance.$theme.getState()).toBe('blue');
      expect(instance.limit).toBe(99);
    });
  });

  // =================================================================
  // 6. INTEGRATION SCENARIO (BOEING PILOT)
  // =================================================================
  describe('6. Integration (Boeing Pilot)', () => {
    // Re-creating the scenario from the prompt to ensure full integration
    const loggerSpy = vi.fn();
    const loggerFx = createEffect((msg: string) => loggerSpy(msg));

    const PersonFeature = model({
      props: {
        $name: define.store('Anonymous'),
        $wallet: define.store(0),
        employer: define.val('Unknown'),
      },
    });

    const PilotFeature = model({
      props: {
        $totalFlights: define.store(0),
        incFlights: define.event(),
      },
      impl: (scope) => {
        sample({
          clock: scope.incFlights,
          source: scope.$totalFlights,
          fn: (total) => total + 1,
          target: scope.$totalFlights,
        });
      },
    });

    const FlightMode = model({
      props: {
        $altitude: define.store(0),
        land: define.event<void>(),
      },
      impl: (scope) => {
        return {
          $isAtCruise: scope.$altitude.map((a) => a > 10000),
        };
      },
    });

    const GroundMode = model({
      props: {
        $fuelLevel: define.store(100),
        refuel: define.event<number>(),
        takeOff: define.event<void>(),
        getPaid: define.event<void>(),
      },
      impl: (scope) => {
        sample({
          clock: scope.refuel,
          source: scope.$fuelLevel,
          fn: (level, add) => Math.min(level + add, 100),
          target: scope.$fuelLevel,
        });
      },
    });

    const BoeingPilot = model({
      context: {
        radioFx: define.effect<string, void>(),
        $flyRate: define.store(500),
      },
      props: {
        $isFlying: define.store(false),
        reportStatus: define.event<void>(),
      },
      features: {
        person: redefine(
          PersonFeature,
          override({ employer: define.val('Boeing') }),
        ),
        pilot: PilotFeature,
      },
      modes: {
        operation: {
          source: (scope) => scope.$isFlying,
          cases: { flight: FlightMode, ground: GroundMode },
        },
      },
      impl: (scope, { context }) => {
        const $pendingPayout = createStore(0);

        // Takeoff Logic
        sample({
          clock: scope.operation.ground.takeOff,
          fn: () => true,
          target: [scope.$isFlying, scope.pilot.incFlights],
        });

        // Land Logic
        sample({
          clock: scope.operation.flight.land,
          fn: () => false,
          target: scope.$isFlying,
        });

        // Accrue Pay
        sample({
          clock: scope.pilot.incFlights,
          source: { current: $pendingPayout, rate: context.$flyRate },
          fn: ({ current, rate }) => current + rate,
          target: $pendingPayout,
        });

        // Get Paid
        sample({
          clock: scope.operation.ground.getPaid,
          source: { wallet: scope.person.$wallet, accrued: $pendingPayout },
          fn: ({ wallet, accrued }) => wallet + accrued,
          target: scope.person.$wallet,
        });

        // Reset Payout
        sample({
          clock: scope.operation.ground.getPaid,
          target: ($pendingPayout as any).reinit,
        });

        // Report
        sample({
          clock: scope.reportStatus,
          source: {
            flying: scope.$isFlying,
            name: scope.person.$name,
            payout: $pendingPayout,
            alt: scope.operation.flight.$altitude,
            fuel: scope.operation.ground.$fuelLevel,
          },
          fn: (s) =>
            `${s.name} (${scope.person.employer}): ${
              s.flying ? 'Flying' : 'Ground'
            }. Pay: ${s.payout}`,
          target: context.radioFx,
        });
      },
    });

    it('should execute the full lifecycle correctly', async () => {
      const captain = create({
        model: BoeingPilot,
        context: {
          radioFx: loggerFx,
          $flyRate: createStore(1000), // High rate
        },
        props: {
          person: { $name: 'Maverick' },
        },
      });

      // 1. Initial State
      expect(captain.person.employer).toBe('Boeing');
      expect(captain.person.$name.getState()).toBe('Maverick');
      expect(captain.$isFlying.getState()).toBe(false);

      // 2. Takeoff
      captain.operation.ground.takeOff();
      expect(captain.$isFlying.getState()).toBe(true);
      expect(captain.pilot.$totalFlights.getState()).toBe(1);

      // 3. Report (Check Context usage)
      captain.reportStatus();
      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Maverick (Boeing): Flying. Pay: 1000',
      );

      // 4. Land
      captain.operation.flight.land();
      expect(captain.$isFlying.getState()).toBe(false);

      // 5. Get Paid
      captain.operation.ground.getPaid();
      expect(captain.person.$wallet.getState()).toBe(1000);

      // 6. Verify Payout Reset (Internal Logic)
      captain.reportStatus();
      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Maverick (Boeing): Ground. Pay: 0',
      );
    });
  });
});
