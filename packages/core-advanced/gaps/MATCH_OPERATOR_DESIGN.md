# Match Operator Design for Gap 3 in Harvard Unification Plan

**Status:** Design Document  
**Date:** 2026-01-22  
**Author:** Architect Mode  
**Related:** Harvard Unification Plan - Phase 5, Gap 3, PAPER.md Section 7.2

---

## Executive Summary

The Harvard Unification Plan defers variant support (Phase 5) and suggests using "manual `sample` chains" for AppModel routing (Section 6.2). This reintroduces "boilerplate entropy" and violates the "Architecture of Inevitability" principle from PAPER.md.

This document designs a `match` operator for the new `props/units` API that enables type-safe polymorphic dispatch without imperative switch statements.

---

## 1. Problem Analysis: Manual Sample Chains

### 1.1 Current State (Harvard Legacy)

The current fast-food app routing uses the legacy `variant` field:

```typescript
// apps/fast-food/src/models/app.ts (lines 116-413)
const appModel = model({
  input: {
    $screen: define.store<ScreenName>('restaurants'),
    $params: define.store<AppParams>({}),
  },
  variant: {
    source: (input: any) => input.$screen,
    cases: {
      restaurants: (s: ScreenName) => s === 'restaurants',
      menu: (s: ScreenName) => s === 'menu',
      product: (s: ScreenName) => s === 'product',
      cart: (s: ScreenName) => s === 'cart',
      congrats: (s: ScreenName) => s === 'congrats',
      globalCart: (s: ScreenName) => s === 'globalCart',
    },
  },
  impl: {
    restaurants: () => {
      /* ... */
    },
    menu: (input) => {
      /* ... */
    },
    product: (input) => {
      /* ... */
    },
    cart: (input) => {
      /* ... */
    },
    congrats: () => {
      /* ... */
    },
  },
});
```

### 1.2 Migrated State (New API - Manual Sample Chains)

When migrating to the new `props/units/impl` API without `variant` field, developers must write manual `sample` chains:

```typescript
// Harvard Unification Plan Section 6.2 - Migrated AppModel (lines 804-963)
export const appModel = model({
  props: {
    $screen: define.store<ScreenName>('restaurants'),
    $params: define.store<AppParams>({}),
  },
  impl: ({ scope }) => {
    const updateState = createEvent<{ screen: ScreenName; params: any }>();

    // Manual sample chains for each screen transition
    sample({
      clock: selectRestaurant,
      fn: (id) => ({ screen: 'menu' as const, params: { restaurantId: id } }),
      target: updateState,
    });

    sample({
      clock: openProduct,
      source: scope.$params,
      fn: (params, data) => ({
        screen: 'product' as const,
        params: { mode: 'preview', draftId: 'draft', returnTo: 'menu' },
      }),
      target: updateState,
    });

    // ... more repetitive sample chains
  },
});
```

### 1.3 Problems with Manual Sample Chains

| Problem                        | Description                                                                              | Impact on Architecture of Inevitability                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Boilerplate Entropy**        | Each screen transition requires a `sample({ clock, fn, target })` block                  | Violates thermodynamic efficiency - high friction for low value            |
| **Implicit Dispatch Logic**    | Routing logic is scattered across multiple `sample` calls instead of being centralized   | Difficult to trace execution paths, violates clear "Graph of Requirements" |
| **Type Safety Fragility**      | No automatic narrowing based on screen state - developer must manually cast (`as const`) | Type errors only surface at runtime, not compile-time                      |
| **Lack of Topological Safety** | Manual chains don't enforce lifecycle management for screen-specific logic               | Potential memory leaks, no RAII guarantees                                 |
| **Difficult Refactoring**      | Adding a new screen requires editing multiple `sample` blocks                            | Violates "Linear Logic" - changes ripple unpredictably                     |

**Violates PAPER.md Principles:**

- **Section 7.2**: Pattern matching should use "Refutable Patterns" with automatic type narrowing
- **Section 10.2 ("Architecture of Inevitability")**: System should evolve toward minimal boilerplate and predictable behavior
- **Section 2.3.2**: Dispatch logic should use "topological graphs" rather than imperative chains

---

## 2. Proposed Match API Design

### 2.1 Design Goals

1. **Eliminate Manual Sample Chains**: Replace repetitive `sample` calls with declarative case matching
2. **Type-Safe Polymorphic Dispatch**: Each case handler receives a narrowed type based on discriminator
3. **Harvard Architecture Integration**: Work with existing flat memory array and Accessor pattern
4. **Lifecycle Management**: Proper cleanup of subscriptions to prevent memory leaks (address MEMORY_LEAK_REPORT.md)
5. **Backward Compatibility**: Support existing `InternalSource` pattern while adding new capabilities

### 2.2 Core Concept

The `match` operator acts as a **reactive switch** that:

1. **Subscribes to a discriminator source** (store or event)
2. **Routes to appropriate case handler** based on current value
3. **Provides narrowed scope** to each handler
4. **Manages lifecycle** of case subscriptions (setup/teardown)

### 2.3 Architecture Overview

```mermaid
graph TD
    A[Match Operator]
    B[Source: Store<T> or Event<T>]
    C{Cases Object: Record<string, Handler>}

    A --> B
    B --> D{Variant Discriminator}
    D --> E{Route to Case Handler}
    E --> F{Narrowed Scope Type}
    E --> G{Type-Safe Logic}

    C --> E

    style A fill:#4a90e2
    style B fill:#f9f5d6
    style C fill:#e67e22
    style D fill:#f39c12
    style E fill:#bb86fc
    style F fill:#6366f1
    style G fill:#00b4d8
```

---

## 3. Type Signature Design

### 3.1 Match Configuration

```typescript
export interface MatchConfig<Source, Cases extends Record<string, CaseHandler<any, any>>> {
  /**
   * The discriminator source - can be:
   * - Store<T>: Match on store's current value
   * - Event<T>: Match on event payload
   * - Store<string | null>: Match on value (for variant tags)
   * - LensProxy: Match on lens value (existing compatibility)
   */
  source: Source;

  /**
   * Case handlers keyed by variant name or value
   * Each handler receives:
   * - narrowedScope: The input value narrowed for this case
   * - trigger: An event specific to this case for reactive logic
   */
  cases: Cases;
}

export type CaseHandler<NarrowedScope, Trigger extends Event<unknown> = Event<unknown>> = (narrowedScope: NarrowedScope, trigger: Trigger) => void | (() => void);
```

### 3.2 Source Types

```typescript
/**
 * Type union of valid match sources
 */
export type MatchSource<T =
  | Store<T>                    // Match on store value
  | Event<T>                   // Match on event payload
  | Store<string | null>          // Match on variant tag (string discriminator)
  | LensProxy<T>;               // Existing pattern for backward compatibility

/**
 * Extract the payload type from a source
 */
export type MatchPayload<S> =
  S extends Store<infer T> ? T :
  S extends Event<infer T> ? T :
  S extends Store<string | null> ? string :
  S extends LensProxy<infer T> ? T :
  never;
```

### 3.3 Narrowed Scope Types

The key innovation is **type narrowing at compile time**:

```typescript
/**
 * Narrow the scope type based on case key
 *
 * Example:
 *   cases: {
 *     pizza: (scope: PizzaScope) => void
 *     coffee: (scope: CoffeeScope) => void
 *   }
 */
export type NarrowedScope<Source, CaseName extends string, Cases extends Record<string, any>> = CaseName extends keyof Cases ? Cases[CaseName] : never;
```

### 3.4 Complete Type Signature

```typescript
export function match<Source, Cases extends Record<string, CaseHandler<any, any>>>(config: MatchConfig<Source, Cases>): MatchResult<Cases>;

/**
 * Result of match - provides disposal for cleanup
 */
export type MatchResult<Cases extends Record<string, any>> = {
  /**
   * Call to dispose all created subscriptions
   * Critical for preventing memory leaks (MEMORY_LEAK_REPORT.md)
   */
  dispose: () => void;

  /**
   * The matched variant name (if currently matched)
   * Useful for testing and debugging
   */
  currentVariant?: string;
};
```

---

## 4. Narrowed Scope Examples

### 4.1 Screen Routing with Units

```typescript
export const appModel = model({
  props: {
    $screen: define.store<ScreenName>('restaurants'),
    $params: define.store<AppParams>({}),
  },
  impl: ({ scope }) => {
    const selectRestaurant = createEvent<string>();
    const openProduct = createEvent<ProductData>();
    const openCart = createEvent<{ restaurantId?: string }>();

    // === NEW: Type-safe match instead of manual sample chains ===
    const matchResult = match({
      source: scope.$screen,
      cases: {
        restaurants: (narrowedScope) => {
          // narrowedScope is guaranteed to have $screen = 'restaurants'
          // Access to units would be narrowed if units were polymorphic

          sample({
            clock: selectRestaurant,
            fn: (id) => ({
              screen: 'menu' as const,
              params: { restaurantId: id },
            }),
            target: updateState,
          });
        },

        menu: (narrowedScope) => {
          // narrowedScope is guaranteed to have $screen = 'menu'
          sample({
            clock: openProduct,
            source: scope.$params,
            fn: (params, data) => ({
              screen: 'product' as const,
              params: {
                mode: 'preview',
                draftId: 'draft',
                returnTo: 'menu',
              },
            }),
            target: updateState,
          });

          sample({
            clock: openCart,
            source: scope.$params,
            fn: (params, payload) => ({
              screen: 'cart' as const,
              params: { returnToRestaurantId: payload?.restaurantId },
            }),
            target: updateState,
          });
        },

        product: (narrowedScope) => {
          // narrowedScope is guaranteed to have $screen = 'product'
          sample({
            clock: addToCart,
            source: {
              params: scope.$params,
              draft: draftModel.$state,
            },
            target: commitDraft,
          });
        },

        cart: (narrowedScope) => {
          // narrowedScope is guaranteed to have $screen = 'cart'
          sample({
            clock: checkout,
            target: copyCartToReceipt,
          });
        },

        congrats: (narrowedScope) => {
          sample({
            clock: finishOrder,
            fn: () => ({ screen: 'restaurants' as const, params: {} }),
            target: updateState,
          });
        },
      },
    });

    // === Dispose match on component unmount ===
    onCleanup(() => {
      matchResult.dispose();
    });

    return { events: { selectRestaurant, openProduct, openCart, addToCart, checkout, finishOrder } };
  },
});
```

### 4.2 Polymorphic Cart Item Matching

```typescript
// Example: Matching on cart item variant
export const cartModel = model({
  props: {
    items: define.store<CartItem[]>([]),
  },
  units: {
    cartItems: keyval({ model: productUnion }),
  },
  impl: ({ scope }) => {
    const processItem = createEvent<{ id: string }>();

    // Match on item variant - each handler receives correctly typed scope
    match({
      source: scope.items,
      cases: {
        pizza: (items) => {
          items.forEach((item) => {
            // item is narrowed to PizzaInstance here
            const itemScope = scope.cartItems.getItem(item.id);

            sample({
              clock: processItem,
              source: itemScope,
              fn: (instance) => {
                // Type-safe access to pizza-specific fields
                const selectedSize = instance.units.size.$size;
                const selectedDough = instance.units.dough.$dough;

                console.log('Processing pizza:', selectedSize, selectedDough);
              },
            });
          });
        },

        coffee: (items) => {
          items.forEach((item) => {
            const itemScope = scope.cartItems.getItem(item.id);

            sample({
              clock: processItem,
              source: itemScope,
              fn: (instance) => {
                // Type-safe access to coffee-specific fields
                const selectedMilk = instance.units.extras.$milk;
                const syrup = instance.units.extras.$syrup;

                console.log('Processing coffee:', selectedMilk, syrup);
              },
            });
          });
        },

        drink: (items) => {
          // ... drink-specific logic
        },

        cocktail: (items) => {
          // ... cocktail-specific logic
        },
      },
    });

    return { processItem };
  },
});
```

### 4.3 Event-Based Matching

```typescript
// Match on event payload for command pattern
export const commandModel = model({
  props: {
    $commands: define.store<Command[]>([]),
  },
  impl: ({ scope }) => {
    const executeCommand = createEvent<Command>();

    match({
      source: executeCommand,
      cases: {
        save: (command) => {
          // command is narrowed to SaveCommand
          saveFile(command.path, command.content);
        },

        load: (command) => {
          // command is narrowed to LoadCommand
          loadFile(command.path);
        },

        delete: (command) => {
          // command is narrowed to DeleteCommand
          deleteFile(command.path);
        },
      },
    });

    return { executeCommand };
  },
});

type Command = { type: 'save'; path: string; content: string } | { type: 'load'; path: string } | { type: 'delete'; path: string };
```

---

## 5. Comparison with Current Implementation

### 5.1 Current match.ts (core-advanced)

```typescript
// packages/core-advanced/src/match.ts (lines 1-151)
export type MatchConfig = {
  source: unknown;
  cases: Record<
    string,
    (scope: LensProxy<unknown>, trigger: Event<unknown>) => void
  >;
};

// Only works with InternalSource from keyval
interface InternalSource {
  _sourceEvent: Event<unknown>;
  _instances: Store<Record<string, unknown>>;
  _activeVariants: Store<Record<string, string | null>>;
  _state: Store<Record<string, unknown>>;
  _modelDef: Model<...> | Union<any>;
}
```

**Limitations:**

1. **Tight Coupling**: Only works with `InternalSource` (keyval internals)
2. **Limited Type Safety**: Handlers receive `LensProxy<unknown>` without narrowing
3. **No Disposal**: Returns `void`, cannot clean up subscriptions
4. **Single Use Case**: Designed for polymorphic lists, not general reactive matching

### 5.2 New Match Design

```typescript
// Proposed new implementation
export interface NewMatchConfig<Source, Cases extends Record<string, CaseHandler<any, any>>> {
  source: Source;
  cases: Cases;
}

export interface NewMatchResult<Cases> {
  dispose: () => void;
  currentVariant?: string;
}

// Works with:
// - Store<T> (match on value)
// - Event<T> (match on payload)
// - Store<string | null> (match on variant tag)
// - LensProxy (backward compatibility)
export function newMatch<Source, Cases extends Record<string, CaseHandler<any, any>>>(config: NewMatchConfig<Source, Cases>): NewMatchResult<Cases>;
```

**Advantages:**

1. **Flexible Sources**: Works with stores, events, and lenses
2. **Type Narrowing**: Each handler receives correctly narrowed scope
3. **Disposal API**: Returns object with `dispose()` method
4. **General Purpose**: Works for routing, polymorphism, command patterns

| Aspect           | Current Implementation   | New Design                            |
| ---------------- | ------------------------ | ------------------------------------- |
| **Source Types** | InternalSource only      | Store, Event, LensProxy, string store |
| **Type Safety**  | LensProxy<unknown>       | Narrowed by case key                  |
| **Disposal**     | Returns `void` (leaks!)  | Returns `{ dispose: () => void }`     |
| **Use Case**     | Polymorphic lists only   | General routing and matching          |
| **Integration**  | Tied to keyval internals | Works with any reactive unit          |

---

## 6. Implementation Strategy

### 6.1 Core Algorithm

```mermaid
flowchart TD
    A[match called]
    B[Validate config]
    C[Create disposal tracker]
    D[Create trigger events for each case]
    E[Subscribe to source]
    F[On source update:]
    G{Get current value}
    H{Match against case keys}
    I{Active case found?}
    J[Yes: Trigger case event]
    K[No: Do nothing]
    L[Case handler executes]
    M[Access narrowed scope]
    N{Return dispose function]

    A --> B
    B --> C
    C --> D
    D --> E
    E --> F
    F --> G
    G --> H
    H --> I
    I --> J
    J -->|K
    J -->|L
    K --> N
    L --> M
    M --> N
    N --> O

    style A fill:#4a90e2
    style B fill:#f9f5d6
    style C fill:#e67e22
    style D fill:#f39c12
    style E fill:#bb86fc
    style F fill:#6366f1
    style G fill:#00b4d8
    style H fill:#ff6b6b
    style I fill:#00b4d8
    style J fill:#f39c12
    style K fill:#ff6b6b
    style L fill:#00b4d8
    style M fill:#6366f1
    style N fill:#00b4d8
    style O fill:#00b4d8
```

### 6.2 Subscription Management

The new `match` must solve the memory leak issue identified in `MEMORY_LEAK_REPORT.md`:

```typescript
export function match<Source, Cases>(config: MatchConfig<Source, Cases>): MatchResult<Cases> {
  const subscriptions: Array<{ sampleNode: Node; dispose: () => void }> = [];

  // Track current matched case for testing/debugging
  let currentMatchedCase: string | undefined;

  // Create trigger events for each case
  const triggers = new Map<string, Event<unknown>>();
  const handlers = new Map<string, CaseHandler<any, Event<any>>>();

  for (const [caseName, handler] of Object.entries(config.cases)) {
    const trigger = createEvent<unknown>();
    const boundHandler = handler;

    triggers.set(caseName, trigger);
    handlers.set(caseName, boundHandler);
  }

  // Subscribe to source for routing
  if (is.store(config.source)) {
    const unsubscribe = config.source.updates.watch((value) => {
      const matchedCase = Object.keys(config.cases).find((k) => k === String(value));

      if (matchedCase && matchedCase !== currentMatchedCase) {
        currentMatchedCase = matchedCase;
        const trigger = triggers.get(matchedCase);
        const handler = handlers.get(matchedCase);

        if (trigger && handler) {
          // Create narrowed scope for this case
          const narrowedScope = createNarrowedScope(config.source, matchedCase);
          handler(narrowedScope, trigger);
        }
      }
    });

    subscriptions.push({ sampleNode: unsubscribe, dispose: unsubscribe });
  } else if (is.event(config.source)) {
    const unsubscribe = config.source.watch((payload) => {
      const matchedCase = Object.keys(config.cases).find((k) => k === String(payload));

      if (matchedCase && matchedCase !== currentMatchedCase) {
        currentMatchedCase = matchedCase;
        const trigger = triggers.get(matchedCase);
        const handler = handlers.get(matchedCase);

        if (trigger && handler) {
          const narrowedScope = createNarrowedScope(config.source, matchedCase);
          handler(narrowedScope, trigger);
        }
      }
    });

    subscriptions.push({ sampleNode: unsubscribe, dispose: unsubscribe });
  }

  // Return disposal function
  return {
    dispose: () => {
      subscriptions.forEach((sub) => sub.dispose());
      triggers.forEach((trigger) => forwardDelete(trigger));
      handlers.clear();
    },
    get currentVariant() {
      return currentMatchedCase;
    },
  };
}
```

### 6.3 Accessor Pattern Integration

The `match` operator must work seamlessly with the flat memory array architecture:

```typescript
/**
 * Create a narrowed scope accessor for a specific case
 *
 * This leverages the existing Accessor infrastructure
 * while providing type narrowing for the match context.
 */
function createNarrowedScope<Source, CaseName extends string>(source: Source, caseName: CaseName): NarrowedScope<Source, CaseName, Cases> {
  if (is.store(source)) {
    // For store-based matching, the narrowed scope is the store value
    return source as NarrowedScope<Source, CaseName, Cases>;
  }

  if (is.event(source)) {
    // For event-based matching, the narrowed scope is the event payload
    // This would be passed via the trigger event
    return {} as NarrowedScope<Source, CaseName, Cases>;
  }

  if (isLens(source)) {
    // For lens-based matching, preserve lens semantics
    return source as NarrowedScope<Source, CaseName, Cases>;
  }

  return {} as NarrowedScope<Source, CaseName, Cases>;
}
```

---

## 7. Integration with Flat Memory Array

### 7.1 Accessor Compatibility

The new `match` should be compatible with the Accessor pattern used by Harvard architecture:

```typescript
// From HARVARD_ARCHITECTURE.md
interface Accessor {
  memory: unknown[];
  baseOffset: number;
  descriptor: ModelDescriptor;
}

// Match should work with Accessors that provide:
// - O(1) access to memory slots via offsets
// - Type-safe property access via generated Accessor classes
// - Reactive lens navigation (select operator)
```

### 7.2 Memory Layout Considerations

```typescript
/**
 * When match creates narrowed scope for a case, it should:
 *
 * 1. Preserve O(1) access pattern
 * 2. Work with flat memory array offsets
 * 3. Not allocate new memory (use existing instance memory)
 * 4. Provide type-safe property access
 */
interface NarrowedAccessor<T> {
  // Direct offset-based access (O(1))
  [K in keyof T]: T[K];

  // Reactive lens compatibility
  lens<K extends keyof T>(path: string): LensProxy<T[K]>;

  // Instance metadata
  variant?: string;
  memory?: unknown[];
  baseOffset?: number;
}
```

### 7.3 Example: Match with Accessor

```typescript
export const polymorphicModel = model({
  props: {
    $state: define.store<string>('idle'),
  },
  impl: ({ scope }) => {
    const transition = createEvent<string>();

    // Match on state store, handlers receive narrowed scope
    match({
      source: scope.$state,
      cases: {
        idle: (narrowedScope) => {
          // narrowedScope is guaranteed to have $state = 'idle'
          console.log('In idle state - can show start button');
        },

        loading: (narrowedScope) => {
          // narrowedScope is guaranteed to have $state = 'loading'
          console.log('Loading - show spinner');
        },

        success: (narrowedScope) => {
          // narrowedScope is guaranteed to have $state = 'success'
          console.log('Success - show success message');
        },

        error: (narrowedScope) => {
          // narrowedScope is guaranteed to have $state = 'error'
          console.log('Error - show error message');
        },
      },
    });

    return { transition };
  },
});
```

---

## 8. Advanced Features

### 8.1 Fallback Case

```typescript
/**
 * Optional fallback handler for unmatched values
 */
export interface MatchConfigWithFallback<Source, Cases extends Record<string, CaseHandler<any, any>>, FallbackHandler> {
  source: Source;
  cases: Cases;
  fallback?: FallbackHandler;
}

export function matchWithFallback<Source, Cases extends Record<string, any>, Fallback>(config: MatchConfigWithFallback<Source, Cases, Fallback>): MatchResult<Cases>;

// Usage:
match({
  source: scope.$state,
  cases: {
    active: (scope) => {
      /* ... */
    },
    inactive: (scope) => {
      /* ... */
    },
  },
  fallback: (value) => {
    console.warn('Unexpected state:', value);
  },
});
```

### 8.2 Computed Match Predicates

```typescript
/**
 * Instead of literal matching, use predicates for computed variants
 */
type Predicate<T> = (value: T) => boolean;

export interface PredicateMatchConfig<Source, Cases extends Record<string, Predicate<MatchPayload<Source>>>> {
  source: Source;
  cases: Cases;
}

export function predicateMatch<Source, Cases>(config: PredicateMatchConfig<Source, Cases>): MatchResult<Cases>;

// Usage:
match({
  source: scope.$userRole,
  cases: {
    admin: (user) => user.permissions.includes('admin'),
    editor: (user) => user.permissions.includes('write'),
    viewer: (user) => user.permissions.includes('read'),
  },
});
```

### 8.3 Multi-Variant Matching (Orthogonal Regions)

```typescript
/**
 * Match on multiple independent axes (statecharts concept)
 */
export interface MultiMatchConfig<Source1, Source2, Cases extends Record<string, CaseHandler<any, any>>> {
  sources: [Source1, Source2];
  cases: Cases;
}

export function multiMatch<S1, S2, Cases>(config: MultiMatchConfig<S1, S2, Cases>): MatchResult<Cases>;

// Usage:
match({
  sources: [scope.$gameState, scope.$networkState],
  cases: {
    playing_online: (scope) => {
      /* ... */
    },
    playing_offline: (scope) => {
      /* ... */
    },
    paused_online: (scope) => {
      /* ... */
    },
    paused_offline: (scope) => {
      /* ... */
    },
  },
});
```

---

## 9. Migration Path

### 9.1 Phase 1: Backward Compatibility

1. Keep existing `match` implementation for keyval compatibility
2. Add new `matchStore` / `matchEvent` functions for general use
3. Provide migration guide from manual `sample` chains

### 9.2 Phase 2: Unification

1. Unify under single `match` function with type-based dispatch
2. Deprecate `InternalSource` pattern (still supported but not recommended)
3. Update PAPER.md examples to use new `match` API

### 9.3 Phase 3: Documentation

1. Update MODEL_API.md with `match` documentation
2. Add examples for common patterns (routing, polymorphism, commands)
3. Document disposal best practices

---

## 10. Success Criteria

| Criterion          | Target                               | Verification Method          |
| ------------------ | ------------------------------------ | ---------------------------- |
| **Type Safety**    | Compile-time narrowing for all cases | TypeScript compilation       |
| **Runtime Safety** | No manual type casts (`as`) required | No `as` usage in examples    |
| **Memory Safety**  | Zero memory leaks from match         | Memory leak test suite       |
| **Performance**    | O(1) variant lookup                  | Benchmark vs manual chains   |
| **Integration**    | Works with Accessor pattern          | Integration test with keyval |
| **Migration**      | 100% of fast-food routing migrated   | E2E test suite               |

---

## 11. Open Questions

### 11.1 Design Decisions Requiring Input

1. **Predicate Matching Complexity**: Should predicates be supported in initial design, or as a separate API?

2. **Multi-Variant Matching**: Is orthogonal statechart matching required, or can composition solve this?

3. **Scope Construction**: How to construct narrowed scope objects efficiently without allocating new memory?

4. **Accessor Integration**: Does `match` need special handling for Accessor instances, or is the existing pattern sufficient?

5. **Type Inference Limits**: Can TypeScript correctly infer narrowed types for deeply nested structures?

### 11.2 Technical Debt

1. **Current Match Memory Leaks**: Identified in MEMORY_LEAK_REPORT.md - must be fixed in new implementation

2. **Test Coverage**: Existing match tests in `packages/core-advanced/src/__tests__/match.test.ts` need updating

3. **Documentation Updates**: PAPER.md Section 7.2 examples should be updated for new API

---

## 12. References

- **PAPER.md Section 7.2**: Pattern Matching and Refutable Patterns
- **PAPER.md Section 10.2**: Architecture of Inevitability
- **HARVARD_UNIFICATION_PLAN.md**: Phase 5 (Variant Support) and Gap 3
- **MEMORY_LEAK_REPORT.md**: Match operator memory leaks
- **packages/core-advanced/src/match.ts**: Current implementation
- **apps/fast-food/src/models/app.ts**: Example of manual sample chains
- **packages/core-advanced/src/keyval.ts**: keyval/union integration
