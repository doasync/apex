# Lifecycle Hooks Design for Gap 4: Subscription Teardown

**Author:** Architect Mode
**Date:** January 22, 2026
**Target Package:** `@effector/model` core-advanced
**Related:** Harvard Unification Plan - Phase 3, Gap 4, PAPER.md Section 6.1, MEMORY_LEAK_REPORT.md

---

## Executive Summary

The Harvard Unification Plan addresses memory allocation (Phase 3) and serialization (Phase 4) but lacks a comprehensive strategy for **Subscription Teardown**. The `PAPER.md` emphasizes **Region-Based Memory Management** and **RAII** (Resource Acquisition Is Initialization) (Section 6.1), yet the current implementation doesn't provide explicit lifecycle hooks for managing external subscriptions.

This document designs a lifecycle hooks API for the new `impl` function to enable RAII and ensure proper cleanup, preventing the memory leaks identified in [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md).

---

## 1. Problem Analysis

### 1.1 Current `impl` Function Signature

The current [`new-model.ts`](./src/new-model.ts) implementation provides this interface:

```typescript
interface ModelConfig<Props, Units, Result> {
  props?: Props;
  units?: Units;
  impl: (args: ImplArgs<Props, Units>) => ValidateResult<Result, ResolveShape<Props> & { [K in keyof Units]: unknown }>;
}
```

Where `ImplArgs` provides a `scope` object containing resolved props and units.

### 1.2 Current `init` Pattern

The existing [`model.ts`](./src/model.ts) implementation supports an `init` callback:

```typescript
interface ModelConfig {
  init?: (data: unknown) => unknown;
  // ...
}
```

However, `init` is only called during initial creation and has no counterpart for cleanup.

### 1.3 Subscription Teardown Gaps

From [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md), the following leaks are confirmed:

| Target             | Severity | Root Cause                                                                             | Why Hooks Are Needed                                          |
| ------------------ | -------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **`keyval`**       | HIGH     | Proxy Cache Retention - caches `ValueProxy` objects in strong `Map` that never clears  | `onUnmount` can clear the proxy cache when items are removed  |
| **`createCursor`** | HIGH     | Zombie Subscribers - internal Effector units subscribe to source list with no disposal | `onUnmount` can call `clearNode()` on internal cursor units   |
| **`match`**        | MEDIUM   | Long-lived Source Leak - creates subscriptions that return `void`                      | `onUnmount` can dispose of subscriptions when variants switch |
| **`select`**       | MEDIUM   | Derived Store Retention - derived stores leak without `clearNode()`                    | `onUnmount` can ensure derived stores are cleared on disposal |

### 1.4 Current Implementation Issues

From [`instance.ts`](./src/instance.ts) analysis:

1. **All variant implementations created upfront** (lines 185-190) - not lazily when entering a variant
2. **No lifecycle hooks system** - no way to register cleanup functions
3. **`destroy()` only calls `clearNode(instanceNode)`** and manually iterates over memory (lines 228-265)
4. **Variant implementations stored in `__impls`** - creates strong references preventing GC

---

## 2. Proposed Hooks API Design

### 2.1 Lifecycle Interface

The design follows React's `useEffect` pattern for familiarity and simplicity:

````typescript
/**
 * Lifecycle hooks for model instance lifecycle management
 * @template Props - Model props definition
 * @template Units - Nested units definition
 */
export interface LifecycleHooks<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>> {
  /**
   * Called when the model instance is created/mounted.
   * May return a cleanup function that will be called during unmount.
   *
   * @param scope - Resolved scope containing props and units
   * @returns Optional cleanup function or void
   *
   * @example
   * ```typescript
   * hooks: {
   *   onMount: ({ scope }) => {
   *     const unsubscribe = scope.externalStore.subscribe(console.log);
   *     return () => unsubscribe(); // Cleanup
   *   }
   * }
   * ```
   */
  onMount?: (scope: ImplScope<Props, Units>) => void | (() => void);

  /**
   * Called when the model instance is destroyed/unmounted.
   * Use this for explicit cleanup that doesn't fit the onMount return pattern.
   *
   * @param scope - Resolved scope containing props and units
   *
   * @example
   * ```typescript
   * hooks: {
   *   onUnmount: ({ scope }) => {
   *     clearNode(scope.$derivedStore);
   *     cleanupExternalResources();
   *   }
   * }
   * ```
   */
  onUnmount?: (scope: ImplScope<Props, Units>) => void;
}
````

### 2.2 Extended Model Configuration

The `ModelConfig` interface is extended to support lifecycle hooks:

```typescript
interface ModelConfig<Props, Units, Result> {
  props?: Props;
  units?: Units;
  impl?: (args: ImplArgs<Props, Units>) => ValidateResult<Result, ...>;

  // NEW: Lifecycle hooks for RAII
  hooks?: LifecycleHooks<Props, Units>;
}
```

### 2.3 Scope Type for Hooks

Both `onMount` and `onUnmount` receive the same scope type as `impl`:

```typescript
type ImplScope<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<NonNull<Units[K]['_config']['props']>, NonNull<Units[K]['_config']['units']>, ReturnType<Units[K]['_config']['impl']>>;
};
```

---

## 3. Factory Cleanup Responsibility

### 3.1 Cleanup Tracking Architecture

The factory (`create` function) must maintain a cleanup registry:

```typescript
interface InstanceCleanupRegistry {
  mountCleanups: (() => void)[];
  unmountHandlers: ((scope: any) => void)[];
  variantCleanup: Map<string, () => void>;
}
```

### 3.2 Cleanup Invocation Order

When `destroy()` is called on an instance, the factory must:

1. **Execute `onUnmount` handlers** in reverse order of registration
2. **Execute cleanup functions** returned from `onMount` in reverse order of registration
3. **Call `clearNode(instanceNode)`** to cleanup Effector graph
4. **Clear variant-specific cleanup** for all variant implementations

```typescript
const destroy = () => {
  const scope = fnResult as unknown as ImplScope<Props, Units>;

  // 1. Execute onUnmount handlers
  const unmountHandlers = instance.__cleanup?.unmountHandlers || [];
  for (let i = unmountHandlers.length - 1; i >= 0; i--) {
    try {
      unmountHandlers[i](scope);
    } catch (error) {
      console.error('Error in onUnmount handler:', error);
    }
  }

  // 2. Execute onMount cleanup functions
  const mountCleanups = instance.__cleanup?.mountCleanups || [];
  for (let i = mountCleanups.length - 1; i >= 0; i--) {
    try {
      mountCleanups[i]();
    } catch (error) {
      console.error('Error in onMount cleanup function:', error);
    }
  }

  // 3. Clear variant-specific cleanup
  if (instance.__cleanup?.variantCleanup) {
    for (const [variantName, cleanup] of instance.__cleanup.variantCleanup) {
      try {
        cleanup();
      } catch (error) {
        console.error(`Error in variant '${variantName}' cleanup:`, error);
      }
    }
  }

  // 4. Clear Effector node (existing behavior)
  clearNode(instanceNode);
};
```

### 3.3 Variant Transition Cleanup

For models with variants, the factory must manage cleanup during transitions:

```typescript
// When variant changes from 'prev' to 'current'
sample({
  clock: variantTransition,
  fn: ({ prev, current }) => {
    if (prev) {
      // Call cleanup for leaving variant
      const prevCleanup = instance.__cleanup?.variantCleanup?.get(prev);
      if (prevCleanup) prevCleanup();
    }

    if (current) {
      // Call onMount for entering variant (if defined)
      const variantImpl = modelConfig.impl[current];
      if (variantImpl?.onMount) {
        const cleanup = variantImpl.onMount(scope);
        if (cleanup) {
          instance.__cleanup.variantCleanup.set(current, cleanup);
        }
      }
    }
  },
});
```

### 3.4 Integration with Flat Memory Array

The cleanup registry is stored in the instance's internal properties (not in the flat memory array) to avoid:

1. **Type pollution** - cleanup functions are runtime artifacts, not part of the model's type contract
2. **Memory array bloat** - cleanup functions don't need O(1) accessor access
3. **Circular dependencies** - cleanup functions reference scope, which references memory

```typescript
// Cleanup registry is attached to instance, not stored in memory array
Object.defineProperties(instance, {
  __cleanup: {
    value: {
      mountCleanups: [],
      unmountHandlers: [],
      variantCleanup: new Map(),
    },
    enumerable: false,
    writable: false,
  },
  // ... other properties
});
```

---

## 4. Memory Leak Prevention Examples

### 4.1 Preventing `keyval` Proxy Cache Leaks

**Problem:** The `keyval` `getItem(id)` method caches `ValueProxy` objects in a strong `Map` that never clears.

**Solution:** Use `onUnmount` to clear the proxy cache when items are removed.

```typescript
const CacheModel = model({
  props: {
    $items: define.store<Record<string, any>>({}),
    remove: define.event<string>(),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.remove,
      fn: (id) => ({ id, cleanup: () => scope.proxyCache.delete(id) }),
      target: scheduleCleanup,
    });
  },
  hooks: {
    onUnmount: ({ scope }) => {
      // Clear entire proxy cache on unmount
      if (scope.proxyCache instanceof Map) {
        scope.proxyCache.clear();
      }
    },
  },
});
```

### 4.2 Preventing `createCursor` Zombie Subscriptions

**Problem:** Creating a cursor creates internal Effector units that subscribe to the source list without disposal.

**Solution:** Register cleanup for internal cursor units in `onMount`.

```typescript
const CursorModel = model({
  props: {
    source: define.store([]),
  },
  impl: ({ scope }) => {
    const cursor = createCursor(scope.source);

    return { cursor };
  },
  hooks: {
    onMount: ({ scope }) => {
      const cursor = scope.cursor;

      // Track internal subscriptions for cleanup
      const internalNodes = Object.values(cursor).filter((node) => node.kind === 'node');

      return () => {
        // Clear all internal Effector nodes
        internalNodes.forEach(clearNode);
      };
    },
  },
});
```

### 4.3 Preventing `match` Long-lived Source Leaks

**Problem:** `match` creates subscriptions to the source model that persist forever.

**Solution:** Return disposal function from `onMount` to unsubscribe from match.

```typescript
const MatchModel = model({
  props: {
    source: define.store(null),
  },
  impl: ({ scope }) => {
    // ... logic
  },
  hooks: {
    onMount: ({ scope }) => {
      const dispose = match({
        source: scope.source,
        cases: {
          caseA: (data) => console.log('Case A:', data),
          caseB: (data) => console.log('Case B:', data),
        },
      });

      // Note: If match returns a disposal function, use it
      if (typeof dispose === 'function') {
        return dispose;
      }

      return () => {
        // Manual cleanup if match doesn't support disposal
        // This would be part of MATCH_OPERATOR_DESIGN.md implementation
      };
    },
  },
});
```

### 4.4 Preventing `select` Derived Store Leaks

**Problem:** `select` creates derived stores that leak without `clearNode()`.

**Solution:** Ensure derived stores are cleared in `onUnmount`.

```typescript
const SelectionModel = model({
  props: {
    source: define.store({ nested: { value: 0 } }),
  },
  impl: ({ scope }) => {
    const $selected = select(scope.source)
      .path((x) => x.nested.value)
      .fallback(0);

    return { $selected };
  },
  hooks: {
    onUnmount: ({ scope }) => {
      // Explicitly clear derived store
      clearNode(scope.$selected);
    },
  },
});
```

### 4.5 Variant-Specific Cleanup

**Problem:** When switching between variants, subscriptions from the previous variant persist.

**Solution:** Use variant-specific `onUnmount` for cleanup when leaving a variant.

```typescript
const GameModel = model({
  props: {
    $status: define.store<'idle' | 'playing' | 'paused'>('idle'),
  },
  impl: ({ scope }) => {
    // Common logic
  },
  hooks: {
    onMount: ({ scope }) => {
      // Common setup
      console.log('Game mounted');
    },
    onUnmount: ({ scope }) => {
      // Common cleanup
      console.log('Game unmounted');
    },
  },
  variant: {
    source: ({ scope }) => scope.$status,
    cases: {
      idle: (s) => s === 'idle',
      playing: (s) => s === 'playing',
      paused: (s) => s === 'paused',
    },
  },
  impl: {
    idle: ({ scope }) => {
      // Idle-specific logic
    },
    playing: ({ scope }) => {
      const gameLoop = setInterval(() => {
        // Game loop logic
      }, 16);

      return { gameLoop };
    },
    paused: ({ scope }) => {
      // Paused-specific logic
    },
  },
  // Hooks can be variant-specific too
  hooks: {
    idle: {
      onMount: ({ scope }) => {
        console.log('Idle variant entered');
      },
      onUnmount: ({ scope }) => {
        console.log('Idle variant left');
      },
    },
    playing: {
      onMount: ({ scope }) => {
        console.log('Playing variant entered');
      },
      onUnmount: ({ scope }) => {
        // Cleanup game loop when leaving playing state
        if (scope.gameLoop) {
          clearInterval(scope.gameLoop);
        }
      },
    },
    paused: {
      onMount: ({ scope }) => {
        console.log('Paused variant entered');
      },
      onUnmount: ({ scope }) => {
        console.log('Paused variant left');
      },
    },
  },
});
```

---

## 5. Integration Strategy

### 5.1 Modified `create()` Function

The factory function must be updated to:

```typescript
export function create<M extends Model<any, any, any>>(
  modelDef: M,
  config: { input?: any; state?: any } = {},
  sidPrefix?: string,
): ModelInstance<...> {
  const { config: modelConfig, $descriptor } = modelDef;

  const instanceNode = createNode();

  return withRegion(instanceNode, () => {
    // ... existing memory allocation and initialization

    // NEW: Initialize cleanup registry
    const cleanupRegistry: InstanceCleanupRegistry = {
      mountCleanups: [],
      unmountHandlers: [],
      variantCleanup: new Map(),
    };

    // NEW: Execute onMount hooks
    if (modelConfig.hooks?.onMount) {
      const cleanup = modelConfig.hooks.onMount(scope);
      if (typeof cleanup === 'function') {
        cleanupRegistry.mountCleanups.push(cleanup);
      }
    }

    // Execute variant onMount hooks
    if (modelConfig.impl && typeof modelConfig.impl !== 'function') {
      for (const [variantName, implFn] of Object.entries(modelConfig.impl)) {
        if ((implFn as any).onMount && activeVariant === variantName) {
          const cleanup = (implFn as any).onMount(scope);
          if (typeof cleanup === 'function') {
            cleanupRegistry.variantCleanup.set(variantName, cleanup);
          }
        }
      }
    }

    // Enhanced destroy function
    const destroy = () => {
      // 1. Execute global onUnmount
      if (modelConfig.hooks?.onUnmount) {
        modelConfig.hooks.onUnmount(scope);
      }

      // 2. Execute cleanup functions
      // ... (reverse order as shown in section 3.2)

      // 3. Clear variant-specific cleanup
      // ...

      // 4. Clear Effector node
      clearNode(instanceNode);
    };

    // Attach cleanup registry to instance
    Object.defineProperties(instance, {
      __cleanup: { value: cleanupRegistry, enumerable: false },
      destroy: { value: destroy, enumerable: false },
      // ... other properties
    });

    return instance;
  });
}
```

### 5.2 Type System Integration

The type system must ensure that:

```typescript
// Valid: Both hooks are optional
const Model1 = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  // hooks can be omitted entirely
});

// Valid: Only onMount
const Model2 = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onMount: ({ scope }) => {
      console.log('Mounted');
    },
  },
});

// Valid: Only onUnmount
const Model3 = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onUnmount: ({ scope }) => {
      console.log('Unmounted');
    },
  },
});

// Valid: Both hooks
const Model4 = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onMount: ({ scope }) => {
      console.log('Mounted');
      return () => console.log('Cleanup');
    },
    onUnmount: ({ scope }) => {
      console.log('Unmounted');
    },
  },
});

// Valid: onMount returns void
const Model5 = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onMount: ({ scope }) => {
      // No cleanup needed, return void
      console.log('Setup complete');
    },
  },
});
```

---

## 6. Comparison with Current `init` Pattern

| Aspect              | Current `init`              | New `hooks`                                                  | Advantage               |
| ------------------- | --------------------------- | ------------------------------------------------------------ | ----------------------- |
| **Timing**          | Called once during creation | `onMount` called once, `onUnmount` called during destruction | Full lifecycle coverage |
| **Return Value**    | Returns initialization data | `onMount` can return cleanup function                        | RAII support            |
| **Cleanup**         | No cleanup counterpart      | Explicit `onUnmount` and cleanup return                      | Prevents leaks          |
| **Variant Support** | No variant-specific hooks   | Variant-specific hooks possible                              | Topological safety      |
| **Type Safety**     | Weak (accepts `unknown`)    | Strongly typed with scope                                    | Better DX               |

---

## 7. RAII Compliance

This design achieves RAII (Resource Acquisition Is Initialization) as described in [`PAPER.md`](../../apps/models-research/PAPER.md) Section 6.1.2:

### 7.1 Resource Acquisition

Resources are acquired in `onMount`:

```typescript
onMount: ({ scope }) => {
  // Acquire: Create subscription
  const unsubscribe = scope.external$.subscribe(handler);

  // Acquire: Register cleanup
  return () => unsubscribe(); // RAII: Cleanup tied to acquisition
},
```

### 7.2 Resource Release

Resources are automatically released when the instance is destroyed:

```typescript
// Factory automatically calls cleanup returned from onMount
// Developer doesn't need to manually call cleanup
```

### 7.3 Deterministic Destruction

Following [`PAPER.md`](../../apps/models-research/PAPER.md) Section 6.1.1:

- **Micro-Scope:** Each instance is a distinct memory region
- **Deallocation:** When `destroy()` is called, the entire cleanup registry is processed
- **No Zombies:** All subscriptions are removed, no "zombie listeners" remain

---

## 8. Edge Cases and Considerations

### 8.1 Exception Handling

If an `onMount` or `onUnmount` handler throws an exception:

1. The error is logged to console
2. Cleanup continues for remaining handlers
3. `clearNode` is still called to prevent partial cleanup

```typescript
try {
  handler(scope);
} catch (error) {
  console.error('Error in lifecycle handler:', error);
  // Continue with cleanup
}
```

### 8.2 Async Cleanup

If cleanup needs to be async:

```typescript
hooks: {
  onMount: ({ scope }) => {
    const closeConnection = () => {
      return new Promise((resolve) => {
        scope.connection.close(() => resolve());
      });
    };

    // Note: Async cleanup is not awaited by destroy()
    // For async cleanup, use onUnmount with async handling
    return closeConnection; // Returns Promise
  },
  onUnmount: ({ scope }) => {
    // Or handle async here
    if (scope.connection) {
      const closePromise = new Promise((resolve) => {
        scope.connection.close(resolve);
      });
      // Note: Factory destroy won't await this
      // Consider using an async destroy pattern if needed
    }
  },
},
```

**Recommendation:** For async cleanup, developers should:

1. Use `onUnmount` for explicit async cleanup handling
2. Ensure resources are safe to use during async shutdown
3. Consider using an `asyncDestroy` method if needed (future enhancement)

### 8.3 Nested Models

When a model contains nested models via `units`, cleanup cascades:

```typescript
const ParentModel = model({
  props: { $val: define.store(0) },
  units: {
    child: ChildModel,
  },
  impl: ({ scope }) => ({}),
  hooks: {
    onUnmount: ({ scope }) => {
      // Parent cleanup runs
      // Child cleanup runs automatically when child.destroy() is called
      // OR: Explicitly call child.destroy()
      scope.child.destroy();
    },
  },
});
```

### 8.4 Multiple Cleanup Registrations

A single `onMount` can register multiple cleanup mechanisms:

```typescript
hooks: {
  onMount: ({ scope }) => {
    const cleanup1 = scope.store1.subscribe(h1);
    const cleanup2 = scope.store2.subscribe(h2);
    const cleanup3 = setInterval(callback, 1000);

    // Return composite cleanup
    return () => {
      cleanup1();
      cleanup2();
      clearInterval(cleanup3);
    };
  },
},
```

---

## 9. Migration Path

### 9.1 Backward Compatibility

The `hooks` property is **optional**, so existing models continue to work without modification:

```typescript
// Existing model - no changes needed
const OldModel = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({
    $doubled: scope.$val.map((x) => x * 2),
  }),
});

// Works identically with or without hooks support
```

### 9.2 Incremental Adoption

Models can adopt hooks incrementally:

```typescript
// Step 1: Add onMount for setup
const Step1Model = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onMount: ({ scope }) => {
      console.log('Setup logging');
    },
  },
});

// Step 2: Add onUnmount for cleanup
const Step2Model = model({
  props: { $val: define.store(0) },
  impl: ({ scope }) => ({}),
  hooks: {
    onMount: ({ scope }) => {
      const subscription = scope.external$.subscribe(log);
      return () => subscription();
    },
    onUnmount: ({ scope }) => {
      console.log('Cleanup complete');
    },
  },
});
```

### 9.3 Deprecation of `init`

The `init` callback is removed in favor of `onMount`:

```typescript
/**
 * Replacement pattern: Use hooks.onMount instead of init
 */
hooks: {
  onMount: ({ scope }) => {
    // Initialization logic here
  };
}
```

---

## 10. Implementation Checklist

When implementing this design, ensure:

- [ ] Update `ModelConfig` interface in [`new-model.ts`](./src/new-model.ts) to include `hooks?: LifecycleHooks`
- [ ] Implement `LifecycleHooks` interface with `onMount` and `onUnmount`
- [ ] Add `InstanceCleanupRegistry` type for tracking cleanup functions
- [ ] Modify `create()` function to execute `onMount` after scope construction
- [ ] Modify `create()` function to execute `onUnmount` before `clearNode`
- [ ] Implement variant-specific cleanup during transitions
- [ ] Add type safety for hook return values (void or cleanup function)
- [ ] Add exception handling for lifecycle handlers
- [ ] Write unit tests for cleanup execution order
- [ ] Write integration tests with [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md) scenarios
- [ ] Update documentation with lifecycle hooks examples
- [ ] Consider async cleanup pattern for future enhancement

---

## 11. Testing Strategy

### 11.1 Unit Tests

```typescript
describe('Lifecycle Hooks', () => {
  it('should call onMount when instance is created', () => {
    const mountSpy = vi.fn();
    const Model = model({
      props: { $val: define.store(0) },
      impl: ({ scope }) => ({}),
      hooks: {
        onMount: mountSpy,
      },
    });

    create(Model);
    expect(mountSpy).toHaveBeenCalledTimes(1);
  });

  it('should call cleanup returned from onMount on destroy', () => {
    const cleanupSpy = vi.fn();
    const Model = model({
      props: { $val: define.store(0) },
      impl: ({ scope }) => ({}),
      hooks: {
        onMount: ({ scope }) => cleanupSpy,
      },
    });

    const instance = create(Model);
    instance.destroy();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it('should call onUnmount before clearNode', () => {
    const unmountSpy = vi.fn();
    const Model = model({
      props: { $val: define.store(0) },
      impl: ({ scope }) => ({}),
      hooks: {
        onUnmount: unmountSpy,
      },
    });

    const instance = create(Model);
    instance.destroy();
    expect(unmountSpy).toHaveBeenCalledTimes(1);
  });

  it('should execute cleanup in reverse order', () => {
    const order: string[] = [];
    const Model = model({
      props: { $val: define.store(0) },
      impl: ({ scope }) => ({
        nested: model({
          props: { $inner: define.store(0) },
          impl: () => ({}),
          hooks: {
            onMount: () => () => order.push('child'),
          },
        }),
      }),
      hooks: {
        onMount: () => () => order.push('parent'),
      },
    });

    const instance = create(Model);
    instance.destroy();
    expect(order).toEqual(['child', 'parent']); // Reverse order
  });
});
```

### 11.2 Leak Regression Tests

Adapt tests from [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md):

```typescript
describe('Memory Leak Prevention', () => {
  it('should not leak subscriptions in onMount', async () => {
    const Model = model({
      props: { $val: define.store(0) },
      impl: ({ scope }) => ({}),
      hooks: {
        onMount: ({ scope }) => {
          scope.$val.subscribe(() => {});
        },
      },
    });

    await detectLeak(
      () => create(Model),
      (instance) => instance.destroy(),
    );
  });

  it('should cleanup variant subscriptions on switch', async () => {
    const Model = model({
      props: { $status: define.store<'a' | 'b'>('a') },
      impl: () => ({}),
      variant: {
        source: ({ scope }) => scope.$status,
        cases: { a: (s) => s === 'a', b: (s) => s === 'b' },
      },
      impl: {
        a: ({ scope }) => {
          scope.$status.subscribe(() => {});
        },
        b: ({ scope }) => {
          scope.$status.subscribe(() => {});
        },
      },
      hooks: {
        a: {
          onUnmount: () => {},
        },
        b: {
          onUnmount: () => {},
        },
      },
    });

    const instance = create(Model);
    instance.$status.setState('b'); // Switch variant
    await detectLeak(() => instance); // Verify cleanup of 'a'
  });
});
```

---

## 12. Future Enhancements

### 12.1 Async Cleanup Support

Consider adding an `asyncDestroy` method that returns a Promise:

```typescript
interface ModelInstance {
  destroy(): void;
  asyncDestroy(): Promise<void>;
}
```

### 12.2 Lifecycle Events

Expose lifecycle events for external monitoring:

```typescript
interface ModelInstance {
  /**
   * Event emitted when instance is mounted
   */
  $mounted: Event<void>;

  /**
   * Event emitted when instance is unmounted
   */
  $unmounted: Event<void>;
}
```

### 12.3 Debug Mode

Add debug mode for lifecycle tracing:

```typescript
interface ModelConfig {
  debug?: boolean;
  // When true, logs all lifecycle hook executions
}
```

---

## 13. Conclusion

This lifecycle hooks design provides:

1. **RAII Compliance:** Resources acquired in `onMount` are automatically released on destruction
2. **Memory Leak Prevention:** Explicit cleanup for subscriptions, intervals, timers, and external resources
3. **Type Safety:** Strongly typed hooks with full scope access
4. **Backward Compatibility:** Optional hooks, existing models work unchanged
5. **Variant Support:** Hooks work for both global and variant-specific cleanup
6. **Developer Experience:** React-like pattern with familiar `useEffect` semantics

By implementing this design, the Harvard Unification Plan achieves full RAII compliance as described in [`PAPER.md`](../../apps/models-research/PAPER.md) Section 6.1, addressing Gap 4 for subscription teardown and preventing the memory leaks identified in [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md).

---

**References:**

- [`PAPER.md`](../../apps/models-research/PAPER.md) - Section 6.1: Region-Based Memory Management and RAII
- [`MEMORY_LEAK_REPORT.md`](./MEMORY_LEAK_REPORT.md) - Confirmed memory leaks requiring subscription teardown
- [`HARVARD_UNIFICATION_PLAN.md`](./HARVARD_UNIFICATION_PLAN.md) - Phase 3 and 4 gaps
- [`new-model.ts`](./src/new-model.ts) - Current `impl` function signature
- [`instance.ts`](./src/instance.ts) - Current factory and destroy implementation
