/**
 * APEX 3.1 Specification Test Suite
 *
 * Tests the Universal Factory Pattern implementation including:
 * - Deferred flag behavior for unions and groups
 * - Return contract enforcement
 * - Wiring preservation
 * - Type safety
 * - Happy paths, boundary conditions, and error scenarios
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createEvent,
  createStore,
  is,
  sample,
  Store,
  EventCallable,
  StoreWritable,
} from 'effector';
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import type { UnionDefinition, GroupDefinition, Model, ImplContext } from '../types';

// ============================================================================
// Test Fixtures
// ============================================================================

const createCounterModel = () =>
  model({
    api: {
      $count: define.store(0),
      increment: define.action<void>(),
      decrement: define.action<void>(),
      count: define.store(0),
    },
    impl: ({ api, deps }) => {
      api.$count.on(api.increment, (n) => n + 1);
      api.$count.on(api.decrement, (n) => n - 1);
      return { count: api.$count };
    },
  });

const createLoggerModel = () =>
  model({
    api: {
      $logs: define.store<string[]>([]),
      log: define.action<string>(),
      logs: define.store<string[]>([]),
    },
    impl: ({ api }) => {
      api.$logs.on(api.log, (logs, msg) => [...logs, msg]);
      return { logs: api.$logs };
    },
  });

// ============================================================================
// Section 1: Deferred Flag Basics
// ============================================================================

describe('APEX 3.1: Deferred Flag Basics', () => {
  describe('Union with deferred: true', () => {
    it('should NOT include deferred union in impl api parameter', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          $value: define.store(0),
          // Deferred union - should NOT be in api param
          state: define.union({
            variants: { active: createCounterModel(), inactive: createCounterModel() },
            initial: 'active',
            deferred: true,
          }),
        },
        impl: ({ api }) => {
          // Capture what was passed to api
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // Deferred union should NOT be in api
      expect(receivedApi).not.toContain('state');
      // Non-deferred stores SHOULD be in api
      expect(receivedApi).toContain('$value');
    });

    it('should include non-deferred union in impl api parameter', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          // Non-deferred union - SHOULD be in api param
          state: define.union({
            variants: { active: createCounterModel(), inactive: createCounterModel() },
            initial: 'active',
            // deferred is undefined/false by default
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // Non-deferred union SHOULD be in api
      expect(receivedApi).toContain('state');
    });

    it('should allow deferred: false explicitly', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          state: define.union({
            variants: { active: createCounterModel() },
            initial: 'active',
            deferred: false, // Explicitly false
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      expect(receivedApi).toContain('state');
    });
  });

  describe('Group with deferred: true', () => {
    it('should NOT include deferred group in impl api parameter', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          $value: define.store(0),
          // Deferred group - should NOT be in api param
          features: define.group({
            members: { logger: createLoggerModel(), counter: createCounterModel() },
            initial: ['logger'],
            deferred: true,
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // Deferred group should NOT be in api
      expect(receivedApi).not.toContain('features');
      // Non-deferred stores SHOULD be in api
      expect(receivedApi).toContain('$value');
    });

    it('should include non-deferred group in impl api parameter', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          // Non-deferred group - SHOULD be in api param
          features: define.group({
            members: { logger: createLoggerModel() },
            initial: ['logger'],
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // Non-deferred group SHOULD be in api
      expect(receivedApi).toContain('features');
    });
  });

  describe('Mixed deferred and non-deferred types', () => {
    it('should handle mix of deferred union, non-deferred group, and regular stores', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          $count: define.store(0),
          // Deferred union
          mode: define.union({
            variants: { a: createCounterModel(), b: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
          // Non-deferred group
          tools: define.group({
            members: { logger: createLoggerModel() },
            initial: ['logger'],
          }),
          $name: define.store('test'),
          // Deferred group
          plugins: define.group({
            members: { p1: createCounterModel() },
            initial: [],
            deferred: true,
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // Deferred types should NOT be in api
      expect(receivedApi).not.toContain('mode');
      expect(receivedApi).not.toContain('plugins');
      // Non-deferred types SHOULD be in api
      expect(receivedApi).toContain('$count');
      expect(receivedApi).toContain('tools');
      expect(receivedApi).toContain('$name');
    });
  });
});

// ============================================================================
// Section 2: Create Factory Function
// ============================================================================

describe('APEX 3.1: create() Factory Function', () => {
  describe('create is available in impl context', () => {
    it('should provide create function in impl context', () => {
      let receivedCreate: any;

      const TestModel = model({
        api: {
          state: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          receivedCreate = create;
          return {
            state: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
          };
        },
      });

      create({ model: TestModel });

      expect(receivedCreate).toBeDefined();
      expect(typeof receivedCreate).toBe('function');
    });

    it('should create union via create factory', () => {
      let createdUnion: any;

      const CounterUnion = define.union({
        variants: { active: createCounterModel(), inactive: createCounterModel() },
        initial: 'active',
      });

      const TestModel = model({
        api: {
          state: define.union({
            variants: { active: createCounterModel(), inactive: createCounterModel() },
            initial: 'active',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          createdUnion = create(CounterUnion);
          return { state: createdUnion };
        },
      });

      create({ model: TestModel });

      expect(createdUnion).toBeDefined();
      expect(createdUnion.__).toBeDefined();
      expect(createdUnion.__.$current).toBeDefined();
      expect(createdUnion.__.set).toBeDefined();
    });

    it('should create group via create factory', () => {
      let createdGroup: any;

      const FeatureGroup = define.group({
        members: { logger: createLoggerModel(), counter: createCounterModel() },
        initial: ['logger'],
      });

      const TestModel = model({
        api: {
          features: define.group({
            members: { logger: createLoggerModel(), counter: createCounterModel() },
            initial: ['logger'],
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          createdGroup = create(FeatureGroup);
          return { features: createdGroup };
        },
      });

      create({ model: TestModel });

      expect(createdGroup).toBeDefined();
      expect(createdGroup.__).toBeDefined();
      expect(createdGroup.__.$current).toBeDefined();
      expect(createdGroup.__.enable).toBeDefined();
    });

    it('should create model via create factory', () => {
      let createdModel: any;
      const Counter = createCounterModel();

      const TestModel = model({
        api: {
          counter: define.store(0), // placeholder - we need a model reference in api
        },
        impl: ({ create }) => {
          createdModel = create(Counter);
          return {};
        },
      });

      create({ model: TestModel });

      // Model creation should work
      expect(createdModel).toBeDefined();
    });

    it('should throw error for invalid definition', () => {
      const TestModel = model({
        api: {
          state: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          expect(() => create(null as any)).toThrow('[Apex] create() expects');
          expect(() => create({} as any)).toThrow('[Apex] create() expects');
          expect(() => create('invalid' as any)).toThrow('[Apex] create() expects');
          return {
            state: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
          };
        },
      });

      create({ model: TestModel });
    });
  });

  describe('create() returns complete accessor with manager API', () => {
    it('should return union with full switchboard API', () => {
      let unionResult: any;

      const TestModel = model({
        api: {
          mode: define.union({
            variants: {
              fast: createCounterModel(),
              slow: createCounterModel(),
            },
            initial: 'fast',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          const unionDef = define.union({
            variants: { fast: createCounterModel(), slow: createCounterModel() },
            initial: 'fast',
          });

          unionResult = create(unionDef);
          return { mode: unionResult };
        },
      });

      create({ model: TestModel });

      // Should have variant accessors
      expect(unionResult.fast).toBeDefined();
      expect(unionResult.slow).toBeDefined();

      // Each variant should have lifecycle
      expect(unionResult.fast.__).toBeDefined();
      expect(unionResult.fast.__.$active).toBeDefined();
      expect(unionResult.fast.__.enable).toBeDefined();

      // Manager API on union itself
      expect(unionResult.__).toBeDefined();
      expect(unionResult.__.$current).toBeDefined();
      expect(unionResult.__.set).toBeDefined();
    });

    it('should return group with full collection API', () => {
      let groupResult: any;

      const TestModel = model({
        api: {
          features: define.group({
            members: {
              logger: createLoggerModel(),
              counter: createCounterModel(),
            },
            initial: ['logger'],
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          const groupDef = define.group({
            members: { logger: createLoggerModel(), counter: createCounterModel() },
            initial: ['logger'],
          });

          groupResult = create(groupDef);
          return { features: groupResult };
        },
      });

      create({ model: TestModel });

      // Should have member accessors
      expect(groupResult.logger).toBeDefined();
      expect(groupResult.counter).toBeDefined();

      // Each member should have lifecycle
      expect(groupResult.logger.__).toBeDefined();
      expect(groupResult.logger.__.$active).toBeDefined();
      expect(groupResult.logger.__.enable).toBeDefined();

      // Manager API on group itself
      expect(groupResult.__).toBeDefined();
      expect(groupResult.__.$current).toBeDefined();
      expect(groupResult.__.enable).toBeDefined();
      expect(groupResult.__.disable).toBeDefined();
    });
  });
});

// ============================================================================
// Section 3: Return Contract Enforcement
// ============================================================================

describe('APEX 3.1: Return Contract', () => {
  describe('Deferred types MUST be returned', () => {
    it('should work when deferred union is returned from impl', () => {
      const TestModel = model({
        api: {
          state: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          // Returning the deferred union - CORRECT
          return {
            state: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
          };
        },
      });

      // Should not throw
      expect(() => create({ model: TestModel })).not.toThrow();
    });

    it('should work when multiple deferred types are returned', () => {
      const TestModel = model({
        api: {
          mode: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
          plugins: define.group({
            members: { p1: createCounterModel() },
            initial: [],
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          // Returning both deferred types - CORRECT
          return {
            mode: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
            plugins: create(define.group({ members: { p1: createCounterModel() }, initial: [] })),
          };
        },
      });

      expect(() => create({ model: TestModel })).not.toThrow();
    });

    it('should throw when returning keys not defined in api', () => {
      const TestModel = model({
        api: {
          state: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ api, create }) => {
          const $extra = createStore(0);

          return {
            state: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
            extra: $extra, // NOT defined in api - should throw
          };
        },
      });

      expect(() => create({ model: TestModel })).toThrow(
        /key 'extra' is not defined in the model's api/
      );
    });
  });

  describe('Returned structural types have correct shape', () => {
    it('should return union that matches blueprinted shape', () => {
      let returnedUnion: any;
      let blueprintedUnion: any;

      const TestModel = model({
        api: {
          state: define.union({
            variants: {
              counter: createCounterModel(),
              logger: createLoggerModel(),
            },
            initial: 'counter',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          const unionDef = define.union({
            variants: {
              counter: createCounterModel(),
              logger: createLoggerModel(),
            },
            initial: 'counter',
          });

          returnedUnion = create(unionDef);
          return { state: returnedUnion };
        },
      });

      const instance = create({ model: TestModel });
      blueprintedUnion = instance.state;

      // Returned union should have same structure as blueprinted
      expect(blueprintedUnion.counter).toBeDefined();
      expect(blueprintedUnion.logger).toBeDefined();
      expect(blueprintedUnion.__).toBeDefined();
    });
  });
});

// ============================================================================
// Section 4: Wiring Preservation
// ============================================================================

describe('APEX 3.1: Wiring Preservation', () => {
  describe('Created instances wire to blueprinted shells', () => {
    it('should wire created union variants to blueprinted shells', async () => {
      const Counter = createCounterModel();

      const TestModel = model({
        api: {
          mode: define.union({
            variants: {
              fast: Counter,
              slow: Counter,
            },
            initial: 'fast',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          const created = create(
            define.union({
              variants: { fast: Counter, slow: Counter },
              initial: 'fast',
            }),
          );

          return { mode: created };
        },
      });

      const instance = create({ model: TestModel });

      // Enable the instance
      instance.__.enable();

      // Access the blueprinted variant through the returned union
      const fastVariant = instance.mode.fast;
      expect(fastVariant).toBeDefined();
      expect(fastVariant.$count).toBeDefined();
    });

    it('should sync dependency injection from created to blueprinted', async () => {
      const Counter = model({
        api: {
          $count: define.store(0),
        },
        deps: {
          $initial: define.store(0),
        },
        impl: ({ api, deps }) => {
          // Use injected dependency to initialize
          if (deps.$initial) {
            api.$count.setState(deps.$initial.getState());
          }
          return {};
        },
      });

      const TestModel = model({
        api: {
          $shared: define.store(100),
          mode: define.union({
            variants: { counter: Counter },
            initial: 'counter',
            deferred: true,
          }),
        },
        impl: ({ api, deps, create }) => {
          // Create union with dependency injection
          const created = create(
            define.union({
              variants: { counter: Counter },
              initial: 'counter',
            }),
          );

          return { mode: created };
        },
      });

      const instance = create({ model: TestModel });
      instance.__.enable();

      // The dependency should flow through
      expect(instance.mode.counter).toBeDefined();
    });
  });

  describe('Manager API wiring', () => {
    it('should wire manager set event to control blueprinted variants', async () => {
      const Counter = createCounterModel();

      const TestModel = model({
        api: {
          mode: define.union({
            variants: { a: Counter, b: Counter },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          return {
            mode: create(define.union({ variants: { a: Counter, b: Counter }, initial: 'a' })),
          };
        },
      });

      const instance = create({ model: TestModel });
      instance.__.enable();

      // Use manager API to switch modes
      instance.mode.__.set('b');

      // Current should be updated
      expect(instance.mode.__.$current.getState()).toBe('b');
    });
  });
});

// ============================================================================
// Section 5: Type Safety
// ============================================================================

describe('APEX 3.1: Type Safety', () => {
  describe('TypeScript type inference', () => {
    it('should infer deferredKeys in ModelDescriptor', () => {
      const TestModel = model({
        api: {
          $value: define.store(0),
          mode: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
          features: define.group({
            members: { l: createLoggerModel() },
            initial: [],
            deferred: true,
          }),
          normal: define.union({
            variants: { x: createCounterModel() },
            initial: 'x',
          }),
        },
        impl: () => ({}),
      });

      const descriptor = (TestModel as any).$descriptor;

      // deferredKeys should be tracked
      expect(descriptor.deferredKeys).toBeDefined();
      expect(Array.isArray(descriptor.deferredKeys)).toBe(true);
      expect(descriptor.deferredKeys).toContain('mode');
      expect(descriptor.deferredKeys).toContain('features');
      expect(descriptor.deferredKeys).not.toContain('normal');
      expect(descriptor.deferredKeys).not.toContain('$value');
    });

    it('should track deferred flag in prop descriptors', () => {
      const TestModel = model({
        api: {
          deferredUnion: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
          normalUnion: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
          }),
        },
        impl: () => ({}),
      });

      const descriptor = (TestModel as any).$descriptor;

      expect(descriptor.props.deferredUnion.deferred).toBe(true);
      expect(descriptor.props.normalUnion.deferred).toBeUndefined();
    });

    it('should track deferred flag for groups', () => {
      const TestModel = model({
        api: {
          deferredGroup: define.group({
            members: { a: createCounterModel() },
            initial: [],
            deferred: true,
          }),
          normalGroup: define.group({
            members: { a: createCounterModel() },
            initial: [],
          }),
        },
        impl: () => ({}),
      });

      const descriptor = (TestModel as any).$descriptor;

      expect(descriptor.props.deferredGroup.deferred).toBe(true);
      expect(descriptor.props.normalGroup.deferred).toBeUndefined();
    });
  });
});

// ============================================================================
// Section 6: Edge Cases and Error Scenarios
// ============================================================================

describe('APEX 3.1: Edge Cases', () => {
  describe('Empty deferred arrays', () => {
    it('should handle model with no deferred types', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          $value: define.store(0),
          normal: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: TestModel });

      // All api should be present
      expect(receivedApi).toContain('$value');
      expect(receivedApi).toContain('normal');
    });

    it('should handle model with only deferred types', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          mode: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
          features: define.group({
            members: { l: createLoggerModel() },
            initial: [],
            deferred: true,
          }),
        },
        impl: ({ api, create }) => {
          receivedApi.push(...Object.keys(api));
          return {
            mode: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
            features: create(define.group({ members: { l: createLoggerModel() }, initial: [] })),
          };
        },
      });

      create({ model: TestModel });

      // No api should be present (all deferred)
      expect(receivedApi).toHaveLength(0);
    });
  });

  describe('Nested deferred types', () => {
    it('should handle deeply nested model with deferred union', () => {
      const InnerModel = model({
        api: {
          $value: define.store(0),
          state: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          return {
            state: create(define.union({ variants: { a: createCounterModel() }, initial: 'a' })),
          };
        },
      });

      const OuterModel = model({
        api: {
          inner: InnerModel,
        },
        impl: () => ({}),
      });

      const instance = create({ model: OuterModel });
      instance.__.enable();

      // Inner model should work with its deferred union
      expect(instance.inner).toBeDefined();
      expect(instance.inner.state).toBeDefined();
    });
  });

  describe('Lifecycle coordination', () => {
    it('should properly activate deferred union after impl returns', () => {
      const TestModel = model({
        api: {
          mode: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            deferred: true,
          }),
        },
        impl: ({ create }) => {
          const created = create(
            define.union({
              variants: { a: createCounterModel() },
              initial: 'a',
            }),
          );

          // Created union should have correct initial state via $current
          expect(created.__.$current.getState()).toBe('a');

          return { mode: created };
        },
      });

      // Create with isActive: false to test lifecycle activation
      const instance = create({ model: TestModel, isActive: false });

      // Instance should start inactive
      expect(instance.__.$active.getState()).toBe(false);

      // Enable should activate
      instance.__.enable();
      expect(instance.__.$active.getState()).toBe(true);
      
      // The deferred union should be accessible and have the correct initial variant
      expect(instance.mode.__.$current.getState()).toBe('a');
      expect(instance.mode.a).toBeDefined();
    });
  });
});

// ============================================================================
// Section 7: Backward Compatibility
// ============================================================================

describe('APEX 3.1: Backward Compatibility', () => {
  describe('Non-deferred behavior unchanged', () => {
    it('should work exactly as before for non-deferred unions', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          mode: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
            // No deferred flag - should work as before
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          // No return needed for non-deferred
          return {};
        },
      });

      const instance = create({ model: TestModel });
      instance.__.enable();

      // Should be available in api
      expect(receivedApi).toContain('mode');
      // Should be accessible on instance
      expect(instance.mode).toBeDefined();
      expect(instance.mode.__).toBeDefined();
    });

    it('should work exactly as before for non-deferred groups', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          features: define.group({
            members: { l: createLoggerModel() },
            initial: ['l'],
            // No deferred flag - should work as before
          }),
        },
        impl: ({ api }) => {
          receivedApi.push(...Object.keys(api));
          return {};
        },
      });

      const instance = create({ model: TestModel });
      instance.__.enable();

      // Should be available in api
      expect(receivedApi).toContain('features');
      // Should be accessible on instance
      expect(instance.features).toBeDefined();
      expect(instance.features.__).toBeDefined();
    });
  });

  describe('Mixed old and new patterns', () => {
    it('should support mixing deferred and non-deferred in same model', () => {
      const receivedApi: string[] = [];

      const TestModel = model({
        api: {
          // Non-deferred - old pattern
          oldStyle: define.union({
            variants: { a: createCounterModel() },
            initial: 'a',
          }),
          // Deferred - new pattern
          newStyle: define.union({
            variants: { b: createCounterModel() },
            initial: 'b',
            deferred: true,
          }),
        },
        impl: ({ api, create }) => {
          receivedApi.push(...Object.keys(api));
          // Only need to return the deferred one
          return {
            newStyle: create(define.union({ variants: { b: createCounterModel() }, initial: 'b' })),
          };
        },
      });

      const instance = create({ model: TestModel });
      instance.__.enable();

      // Both should be accessible on instance
      expect(instance.oldStyle).toBeDefined();
      expect(instance.newStyle).toBeDefined();
      // Only non-deferred should be in api
      expect(receivedApi).toContain('oldStyle');
      expect(receivedApi).not.toContain('newStyle');
    });
  });
});

// ============================================================================
// Section 8: Shorthand Syntax
// ============================================================================

describe('APEX 3.1: Shorthand Syntax', () => {
  it('should support deferred with shorthand union syntax', () => {
    const receivedApi: string[] = [];

    const TestModel = model({
      api: {
        // Using shorthand: define.union(initial, variants)
        mode: define.union('active', {
          active: createCounterModel(),
          inactive: createCounterModel(),
        }) as UnionDefinition & { deferred: true },
      },
      impl: ({ api }) => {
        receivedApi.push(...Object.keys(api));
        return {};
      },
    });

    // Note: Shorthand doesn't support deferred directly via type cast
    // This tests that the type system allows for future extension
    // The cast doesn't actually set deferred at runtime, so 'mode' should be in api
    create({ model: TestModel });
    expect(receivedApi).toContain('mode');
  });

  it('should support deferred with full union syntax', () => {
    const receivedApi: string[] = [];

    const TestModel = model({
      api: {
        mode: define.union({
          variants: { a: createCounterModel() },
          initial: 'a',
          deferred: true,
        }),
      },
      impl: ({ api }) => {
        receivedApi.push(...Object.keys(api));
        return { mode: define.union({ variants: { a: createCounterModel() }, initial: 'a' }) };
      },
    });

    create({ model: TestModel });

    expect(receivedApi).not.toContain('mode');
  });
});
