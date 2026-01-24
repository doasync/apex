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
  type Model,
} from './apex-models';

describe('Apex Models Architecture (Fork/Scope)', () => {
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
      const scope = fork();

      // Stores
      expect(is.store(instance.$num)).toBe(true);
      expect(scope.getState(instance.$num)).toBe(10);

      // Arrays
      expect(is.store(instance.$arr)).toBe(true);
      expect(scope.getState(instance.$arr)).toEqual(['a']);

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
      const scope = fork();

      expect(scope.getState(instance.$count)).toBe(99);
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
      const scope = fork();

      expect(scope.getState(instance.left.$c)).toBe(100);
      expect(scope.getState(instance.right.$c)).toBe(100);
      expect(scope.getState(instance.left.$doubled)).toBe(200);
    });

    it('should support deep path overrides', () => {
      const instance = create(
        Parent,
        override({
          'left.$c': 5,
          'right.$c': 10,
        }),
      );
      const scope = fork();

      expect(scope.getState(instance.left.$c)).toBe(5);
      expect(scope.getState(instance.left.$doubled)).toBe(10); // Logic runs
      expect(scope.getState(instance.right.$c)).toBe(10);
      expect(scope.getState(instance.right.$doubled)).toBe(20);
    });
  });

  // =================================================================
  // 3. MODES (DYNAMIC LIFECYCLE & RAII)
  // =================================================================
  describe('3. Modes (Dynamic Lifecycle)', () => {
    const ModeA = model({
      props: { $count: define.store(0), tick: define.event<void>() },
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

    it('should switch memory regions correctly in scope', async () => {
      const instance = create(Switcher);
      const scope = fork();

      // Helper to drive mode in scope
      const setMode = createEvent<string>();
      sample({ clock: setMode, target: instance.$mode });

      // Start in A
      expect(scope.getState(instance.group.A.$count)).toBe(0);

      // Logic should work
      await allSettled(instance.group.A.tick, { scope });
      expect(scope.getState(instance.group.A.$count)).toBe(1);

      // Switch to B
      await allSettled(setMode, { scope, params: 'B' });

      // Zombie Check / State Reset Check:
      // State should be reset on exit
      expect(scope.getState(instance.group.A.$count)).toBe(0);

      // Trigger logic manually.
      // With Dynamic architecture, logic IS destroyed.
      await allSettled(instance.group.A.tick, { scope });
      expect(scope.getState(instance.group.A.$count)).toBe(0);
    });

    it('should RESET memory state and RESTORE logic when re-entering a mode', async () => {
      const instance = create(Switcher);
      const scope = fork();

      const setMode = createEvent<string>();
      sample({ clock: setMode, target: instance.$mode });

      // 1. Modify State in A
      await allSettled(instance.group.A.tick, { scope });
      await allSettled(instance.group.A.tick, { scope });
      expect(scope.getState(instance.group.A.$count)).toBe(2);

      // 2. Leave A
      await allSettled(setMode, { scope, params: 'B' });

      // 3. Re-enter A
      await allSettled(setMode, { scope, params: 'A' });

      // 4. State should be reset to default (0)
      expect(scope.getState(instance.group.A.$count)).toBe(0);

      // 5. Logic should work again (restored)
      await allSettled(instance.group.A.tick, { scope });
      expect(scope.getState(instance.group.A.$count)).toBe(1);
    });

    it('should destroy logic (RAII) when leaving a mode', async () => {
      const spy = vi.fn();

      const SideEffectMode = model({
        props: {
          trigger: define.event<void>(),
          $data: define.store('data'),
        },
        impl: (scope) => {
          scope.trigger.watch(spy);
        },
      });

      const App = model({
        props: { $status: define.store('on') },
        modes: {
          lifecycle: {
            source: (s) => s.$status,
            cases: {
              on: SideEffectMode,
              // @ts-expect-error - TS inference quirk with empty model
              off: model({}),
            },
          },
        },
      });

      const instance = create(App);
      const scope = fork();

      const setStatus = createEvent<string>();
      sample({ clock: setStatus, target: instance.$status });

      // Active
      await allSettled(instance.lifecycle.on.trigger, { scope });
      expect(spy).toHaveBeenCalledTimes(1);

      // Deactivate
      await allSettled(setStatus, { scope, params: 'off' });

      // Trigger again (should be dead)
      await allSettled(instance.lifecycle.on.trigger, { scope });
      expect(spy).toHaveBeenCalledTimes(1); // No new call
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

    it('should inject context from create() and mock via fork handlers', async () => {
      const mockApi = createEffect(async (id: string) => `real-data-${id}`);
      const mockConfig = createStore({ env: 'prod' });

      const instance = create({
        model: Service,
        context: {
          api: mockApi,
          $config: mockConfig,
        },
      });

      const scope = fork({
        handlers: [
          // Mocking the effect specifically for this test run
          [mockApi, (id: string) => `mocked-data-${id}`],
        ],
      });

      await allSettled(instance.fetch, { scope, params: '123' });

      expect(scope.getState(instance.$result)).toBe('mocked-data-123');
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
      const scope = fork();

      expect(scope.getState(instance.$theme)).toBe('dark');
      expect(instance.limit).toBe(50);
    });

    it('should work with override() helper inside redefine()', () => {
      const CustomBase = redefine(
        Base,
        override({
          $theme: define.store('blue'),
          limit: define.val(99),
        }),
      );

      const instance = create(CustomBase);
      const scope = fork();

      expect(scope.getState(instance.$theme)).toBe('blue');
      expect(instance.limit).toBe(99);
    });
  });

  // =================================================================
  // 6. INTEGRATION SCENARIO (BOEING PILOT)
  // =================================================================
  describe('6. Integration (Boeing Pilot)', () => {
    const loggerSpy = vi.fn();

    // Global definition to use in context
    const radioFx = createEffect<string, void>();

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
        incFlights: define.event<void>(),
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
    });

    const GroundMode = model({
      props: {
        $fuelLevel: define.store(100),
        takeOff: define.event<void>(),
        getPaid: define.event<void>(),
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

    it('should execute the full lifecycle correctly in a scope', async () => {
      const captain = create({
        model: BoeingPilot,
        context: {
          radioFx: radioFx,
          $flyRate: createStore(1000), // High rate
        },
        props: {
          person: { $name: 'Maverick' },
        },
      });

      const scope = fork({
        handlers: [[radioFx, loggerSpy]],
      });

      // 1. Initial State
      expect(captain.person.employer).toBe('Boeing');
      expect(scope.getState(captain.person.$name)).toBe('Maverick');
      expect(scope.getState(captain.$isFlying)).toBe(false);

      // 2. Takeoff
      await allSettled(captain.operation.ground.takeOff, { scope });

      expect(scope.getState(captain.$isFlying)).toBe(true);
      expect(scope.getState(captain.pilot.$totalFlights)).toBe(1);

      // 3. Report (Check Context usage)
      await allSettled(captain.reportStatus, { scope });

      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Maverick (Boeing): Flying. Pay: 1000',
      );

      // 4. Land
      await allSettled(captain.operation.flight.land, { scope });

      expect(scope.getState(captain.$isFlying)).toBe(false);

      // 5. Get Paid
      await allSettled(captain.operation.ground.getPaid, { scope });

      expect(scope.getState(captain.person.$wallet)).toBe(1000);

      // 6. Verify Payout Reset (Internal Logic)
      await allSettled(captain.reportStatus, { scope });

      expect(loggerSpy).toHaveBeenLastCalledWith(
        'Maverick (Boeing): Ground. Pay: 0',
      );
    });
  });
});
