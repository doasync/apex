import { describe, it, expect } from 'vitest';
import { createStore, createEvent, fork, allSettled, sample } from 'effector';
import { model, define, create } from '../index';

describe('Constructor Injection API (v2.0)', () => {
  const Child = model({
    deps: {
      $input: define.store(0),
      ev: define.event<number>(),
    },
    api: {
      $output: define.store(0),
    },
    setup: ({ deps, api }) => {
      sample({
        clock: deps.ev,
        target: api.$output,
      });
      sample({
        source: deps.$input,
        target: api.$output,
      });
    },
  });

  it('should support constructor injection on a standalone model', async () => {
    const $extStore = createStore(100);
    const extEvent = createEvent<number>();
    const scope = fork();

    const inst = create(Child, {
      deps: {
        $input: $extStore,
        ev: extEvent,
      },
    });

    // Test injection
    await allSettled(extEvent, { scope, params: 42 });
    expect(scope.getState(inst.$output)).toBe(42);

    await allSettled($extStore, { scope, params: 200 });
    expect(scope.getState(inst.$output)).toBe(200);
  });

  it('should support root-level feature injection (v2.0 Deep Injection)', async () => {
    const Parent = model({
      features: {
        child: Child.active(true),
      },
    });

    const $extStore = createStore(100);
    const extEvent = createEvent<number>();
    const scope = fork();

    const inst = create({
      model: Parent,
      features: {
        child: {
          deps: {
            $input: $extStore,
            ev: extEvent,
          },
        },
      },
    });

    // Test injection
    await allSettled(extEvent, { scope, params: 42 });
    expect(scope.getState(inst.child.$output)).toBe(42);

    await allSettled($extStore, { scope, params: 200 });
    expect(scope.getState(inst.child.$output)).toBe(200);
  });

  it('should support injection into a private child via create() in setup', async () => {
    const Parent = model({
      deps: {
        $extInput: define.store(0),
        extEv: define.event<number>(),
      },
      setup: ({ deps }) => {
        // Private child created and wired in setup
        const child = create(Child, {
          deps: {
            $input: deps.$extInput,
            ev: deps.extEv,
          },
          isActive: false,
        });

        return { child };
      },
    });

    const $extStore = createStore(100);
    const extEvent = createEvent<number>();

    const inst = create(Parent, {
      deps: {
        $extInput: $extStore,
        extEv: extEvent,
      },
    });

    const scope = fork();

    // Activate child
    await allSettled(inst.child.__.enable, { scope });

    // Test injection
    await allSettled(extEvent, { scope, params: 42 });
    expect(scope.getState(inst.child.$output)).toBe(42);
  });

  it('should handle optional dependencies in constructor', async () => {
    const ChildWithOptional = model({
      deps: {
        $opt: define.optional(define.store(0)),
      },
      api: {
        $out: define.store(0),
      },
      setup: ({ deps, api }) => {
        sample({ source: deps.$opt, target: api.$out });
      },
    });

    // Case 1: Provided
    const $s = createStore(10);
    const inst1 = create(ChildWithOptional, { deps: { $opt: $s } });

    // Case 2: Omitted (uses default or noop)
    const inst2 = create(ChildWithOptional, { deps: {} });

    const scope = fork();

    await allSettled($s, { scope, params: 100 });
    expect(scope.getState(inst1.$out)).toBe(100);
    expect(scope.getState(inst2.$out)).toBe(0);
  });

  it('should throw Error during creation if a required dependency is missing', () => {
    expect(() => {
      create(Child, {
        // @ts-expect-error - missing deps
        deps: { $input: createStore(0) }, // Missing 'ev'
      });
    }).toThrow("DependencyActivationError: Dependency 'ev' is missing or inactive.");
  });

  it('should throw DependencyActivationError if a dependency is inactive (DAC Violation)', async () => {
    const DepModel = model({
      api: { $val: define.store(1) },
    });

    const depInst = create(DepModel, { isActive: false });

    const Consumer = model({
      deps: { dep: DepModel },
      setup: () => {},
    });

    const inst = create(Consumer, {
      deps: { dep: depInst },
      isActive: false,
    });

    expect(() => {
      inst.__.enable();
    }).toThrow("DependencyActivationError: Dependency 'dep' is inactive.");
  });

  it('should no longer support late injection (inject() method removed)', () => {
    const inst = create(Child, {
      deps: { $input: createStore(0), ev: createEvent() },
    });

    // @ts-expect-error - undefined
    expect(inst.inject).toBeUndefined();
  });
});
