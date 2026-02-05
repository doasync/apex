import { describe, it, expect } from 'vitest';
import { createStore, createEvent, fork, allSettled, sample } from 'effector';
import { model, define, create, unsafeZombieAccess } from '../index';

describe('feature.inject() runtime API', () => {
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

  it('should inject dependencies into a dynamic feature', async () => {
    const Parent = model({
      features: {
        child: Child.active(false),
      },
    });

    const inst = create(Parent);
    const scope = fork();

    const $extStore = createStore(100);
    const extEvent = createEvent<number>();

    // Initially child is inactive and deps not injected
    unsafeZombieAccess(() => {
      expect(scope.getState(inst.child.$output)).toBe(0);
    });

    // Inject
    expect(inst.features.child).toBeDefined();
    inst.features.child.inject({
      $input: $extStore,
      ev: extEvent,
    });

    // Activate
    await allSettled(inst.features.child.enable, { scope });

    // Test injection
    await allSettled(extEvent, { scope, params: 42 });
    expect(scope.getState(inst.child.$output)).toBe(42);

    await allSettled($extStore, { scope, params: 200 });
    expect(scope.getState(inst.child.$output)).toBe(200);
  });

  it('should handle optional dependencies in inject()', async () => {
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

    const Parent = model({
      features: {
        child: ChildWithOptional.active(false),
      },
    });

    const inst = create(Parent);
    const scope = fork();

    // Inject without optional dep
    expect(inst.features.child).toBeDefined();
    inst.features.child.inject({});
    await allSettled(inst.features.child.enable, { scope });

    // Should work with noop unit
    expect(scope.getState(inst.child.$out)).toBe(0);
  });

  it('should throw if required dependency is missing in inject()', () => {
    const Parent = model({
      features: {
        child: Child.active(false),
      },
    });

    const inst = create(Parent);
    expect(inst.features.child).toBeDefined();
    expect(() => {
      inst.features.child.inject({ $input: createStore(0) } as any); // Missing 'ev'
    }).toThrow("[Apex] Required dependency 'ev' not provided to inject()");
  });

  it('should support re-injection (overwriting bindings)', async () => {
    const Parent = model({
      features: {
        child: Child.active(true),
      },
    });

    const inst = create(Parent);
    const scope = fork();

    const ev1 = createEvent<number>();
    const ev2 = createEvent<number>();

    expect(inst.features.child).toBeDefined();
    inst.features.child.inject({ $input: createStore(0), ev: ev1 });
    await allSettled(ev1, { scope, params: 1 });
    expect(scope.getState(inst.child.$output)).toBe(1);

    // Re-inject
    inst.features.child.inject({ $input: createStore(0), ev: ev2 });
    await allSettled(ev2, { scope, params: 2 });
    expect(scope.getState(inst.child.$output)).toBe(2);

    // ev1 should still work because bindPort uses sample which adds a new connection
    await allSettled(ev1, { scope, params: 3 });
    expect(scope.getState(inst.child.$output)).toBe(3);
  });
});
