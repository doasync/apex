# Apex 3.1 Architecture Specification: The Universal Factory Pattern

**Status:** DRAFT  
**Date:** June 2025  
**Version:** 3.1.0  
**Target:** Fix the Factory API to support proper structural type replacement from `impl`

---

## Executive Summary

Apex 3.1 fixes a critical architectural gap in how `create()` handles structural types (unions, groups). The core insight is that **`create()` must be the universal factory** - it should return a complete, manager-enabled accessor that can seamlessly replace blueprinted instances via `return` from `impl`.

### The Problem (Apex 3.0)

```typescript
const GameModel = model({
  api: {
    state: GameState, // Blueprinted: has manager API (__.set, __.$current)
  },
  impl: ({ api }) => {
    const state = create({ model: GameState }); // Raw instance, NO manager
    return { state }; // BUG: Overwrites manager with raw instance
  },
});
```

### The Solution (Apex 3.1)

```typescript
const GameModel = model({
  api: {
    state: GameState, // Blueprinted: has manager API
  },
  impl: ({ api }) => {
    const state = create({ model: GameState }); // Complete accessor WITH manager
    return { state }; // Seamless replacement, all wiring preserved
  },
});
```

---

## 1. Core Philosophy: Blueprint vs Instance

### 1.1 Two-Phase Architecture

Apex uses a strict two-phase pattern:

| Phase         | When                 | What Exists                                                    | State              |
| ------------- | -------------------- | -------------------------------------------------------------- | ------------------ |
| **Blueprint** | Definition time      | Config objects (`model()`, `define.union()`, `define.group()`) | Static, type-level |
| **Instance**  | Runtime (`create()`) | Materialized accessors with units and controls                 | Dynamic, runtime   |

### 1.2 The `api` Block: Conditional Pre-Instantiation

When a model has structural types in its `api`:

```typescript
const GameModel = model({
  api: {
    // deferred: true - NOT pre-created, must create in impl
    state: GameState,
    // No deferred flag - pre-created and available
    logger: LoggerFeature,
  },
});
```

**Apex 3.1 Rule:** The `api` block conditionally exposes structural types based on the `deferred` flag:

| `deferred` Flag | In `api` Parameter | Status                                    |
| --------------- | ------------------ | ----------------------------------------- |
| **`true`**      | ❌ NOT available   | Must be created via `create()` + `return` |
| **falsy**       | ✅ Available       | Pre-created and enabled                   |

This prevents accidental wiring to incomplete accessors that need dependencies.

#### The `deferred` Flag

Mark a structural type as deferred when it:

- Requires dependencies (even optional ones)
- Should be created after parent setup
- Needs runtime configuration

```typescript
// Shorthand - for simple cases without deferred
const SimpleState = define.union('draw', {
  winning: WinningModel,
  losing: LosingModel,
});

// Full config - when you need deferred or other options
const GameState = define.union({
  initial: 'draw',
  variants: {
    winning: WinningModel,
    losing: LosingModel,
  },
  deferred: true,  // Mark as deferred
});

const GameModel = model({
  api: {
    state: GameState, // deferred: true, so NOT in impl's api param
  },
  impl: ({ api }) => {
    // api.state not available here - must create it
    const state = create({ model: GameState, deps: { ... } });
    return { state };
  },
});
```

**Note:** Optional dependencies (`define.store().optional()`) still count as dependencies for the purpose of deferral. If a model has ANY deps configuration, it should be marked `deferred: true`.

### 1.3 Type Safety Enforcement

TypeScript enforces the contract:

```typescript
const GameModel = model({
  api: {
    $score: define.store(0),
    // GameState requires deps (e.g., $score) - NOT in api param
    state: GameState,
    // LoggerFeature has no deps - IS in api param
    logger: LoggerFeature,
  },
  impl: ({ api }) => {
    // ✅ api.logger is available (no deps needed)
    api.logger.log('Hello');

    // ❌ ERROR: Property 'state' does not exist on api
    // api.state.winning... // TypeScript error!

    // ✅ Must create it with dependencies
    const state = create({
      model: GameState,
      deps: { $score: api.$score },
    });

    // ✅ TypeScript enforces return
    return { state }; // Required!
  },
});
```

### 1.4 The `create()` Factory: Real Instantiation

`create()` is the **only** way to materialize structural types that require dependencies:

```typescript
// Inside impl
const state = create({
  model: GameState,
  deps: { ... },  // Inject dependencies
});
```

**Apex 3.1 Rule:** `create()` ALWAYS returns a **complete accessor**:

- For Models: `{ __, ...publicUnits }`
- For Unions: `{ __, variant1, variant2, ... }` where `__` has manager controls
- For Groups: `{ __, member1, member2, ... }` where `__` has collection controls

### 1.5 The Return Contract

When structural types requiring `deps` are declared in `api`:

1. They are **NOT** available in `api` parameter (type-safe prevention)
2. You **MUST** create them via `create()`
3. You **MUST** return them to satisfy the public API contract

```typescript
const GameModel = model({
  api: {
    // Declares that this model exposes a 'state' field
    state: GameState, // Requires deps, so NOT in impl's api param
  },
  impl: ({ api }) => {
    // Create the required instance
    const state = create({ model: GameState, deps: { ... } });

    // Return it to satisfy the api contract
    return { state }; // TypeScript enforces this!
  },
});
```

If you forget to return `state`, TypeScript will error because `api.state` is declared but not provided.

---

## 2. The Return Pattern: Satisfying the API Contract

### 2.1 Basic Replacement

When you `return` a field from `impl`, it **provides** the implementation for the declared `api`:

```typescript
const GameModel = model({
  api: {
    state: GameState, // Declaration: "I expose a state field"
  },
  impl: ({ api }) => {
    // Create real instance with deps
    const state = create({
      model: GameState,
      deps: { $score: api.$score },
    });

    // Return satisfies the api declaration
    return { state };
  },
});
```

**Result after return:**

- `api.state.winning` - access to winning variant
- `api.state.__.set` - manager control (switch variants)
- `api.state.__.$current` - current variant store

### 2.2 Why NOT Pre-Create?

Structural types requiring `deps` are NOT pre-created in `api` because:

1. **Dependencies aren't available yet** - `api.$score` doesn't exist until parent is created
2. **Prevent accidental wiring** - accessing `api.state.winning` would be a zombie access
3. **Type safety** - TypeScript forces you to `create()` and `return`

```typescript
// BAD: If state was pre-created without deps
impl: ({ api }) => {
  // This would fail or create broken wiring
  sample({
    clock: api.state.winning.commit, // ❌ Variant needs $score!
    target: somewhere,
  });
};

// GOOD: Explicit creation with deps
impl: ({ api }) => {
  const state = create({
    model: GameState,
    deps: { $score: api.$score }, // ✅ Deps available
  });
  return { state };
};
```

### 2.2 Why This Matters: Dependency Injection

The replacement pattern enables **late dependency injection**:

```typescript
const GameModel = model({
  api: {
    $score: define.store(0),
    state: GameState, // Blueprint can't know $score yet
  },
  impl: ({ api }) => {
    // Now we have access to api.$score, inject it
    const state = create({
      model: GameState,
      deps: {
        // Each variant gets the score it needs
        winning: { $score: api.$score },
        losing: { $score: api.$score },
      },
    });

    return { state };
  },
});
```

### 2.3 Partial Replacement

You can replace only some fields:

```typescript
const GameModel = model({
  api: {
    state: GameState,
    logger: LoggerModel, // Will use blueprinted version
  },
  impl: ({ api }) => {
    // Only replace state, logger stays blueprinted
    const state = create({ model: GameState });
    return { state };
  },
});
```

---

## 3. Structural Type `create()` Behavior

### 3.1 Union Creation

```typescript
const GameState = define.union('winning', {
  winning: WinningModel,
  losing: LosingModel,
});

// In impl:
const state = create({
  model: GameState,
  initial: 'winning', // Optional: override default
  deps: {
    // Per-variant deps
    winning: { $score: api.$score },
    losing: { $score: api.$score },
  },
  sharedDeps: {
    // All variants get this
    logger: api.logger,
  },
});
```

**Returned Object Structure:**

```typescript
{
  // Manager API (always present)
  __: {
    $current: Store<'winning' | 'losing' | null>,
    set: EventCallable<'winning' | 'losing'>,
    enable: EventCallable<void>,  // Alias for set(initial)
    disable: EventCallable<void>, // Sets null
  },

  // Variant accessors
  winning: {
    __: { $active, enable },  // Single variant controls
    ...publicUnits  // From WinningModel
  },
  losing: {
    __: { $active, enable },
    ...publicUnits  // From LosingModel
  },
}
```

### 3.2 Group Creation

```typescript
const Features = define.group(['logger'], {
  logger: LoggerModel,
  analytics: AnalyticsModel,
});

// In impl:
const features = create({
  model: Features,
  initial: ['logger'], // Active members
  deps: {
    logger: { prefix: 'Game' },
    analytics: { trackingId: 'UA-123' },
  },
});
```

**Returned Object Structure:**

```typescript
{
  // Collection Manager API
  __: {
    $current: Store<Set<string>>,  // Active member keys
    enable: EventCallable<string>,   // Enable specific member
    disable: EventCallable<string>,  // Disable specific member
    toggle: EventCallable<string>,   // Toggle member
    all: EventCallable<boolean>,     // Enable/disable all
  },

  // Member accessors
  logger: {
    __: { $active, enable, disable, toggle },
    ...publicUnits
  },
  analytics: {
    __: { $active, enable, disable, toggle },
    ...publicUnits
  },
}
```

### 3.3 Model Creation (Existing Behavior)

Models already work correctly:

```typescript
const logger = create({
  model: LoggerModel,
  deps: { prefix: 'Game' },
});

// Returns: { __, ...publicUnits }
```

---

## 4. The Wiring Preservation Guarantee

### 4.1 The Critical Requirement

When you replace a blueprinted instance via `return`, **all wiring must continue to work**:

```typescript
const GameModel = model({
  api: {
    state: GameState,
    $color: define.store('gray'),
  },
  impl: ({ api }) => {
    // Setup wiring BEFORE replacement
    sample({
      clock: api.state.winning.__.enable,
      fn: () => 'green',
      target: api.$color,
    });

    // Now replace with real instance
    const state = create({ model: GameState });

    // The wiring above MUST still work after return
    return { state };
  },
});
```

### 4.2 Implementation Strategy

To preserve wiring, the factory must:

1. **Create shell first**: Allocate the accessor structure
2. **Wire early**: Allow wiring to the shell before `create()`
3. **Materialize on create**: When `create()` is called, populate the shell
4. **OR replace entirely**: If `create()` returns new instance, migrate wiring

**Apex 3.1 Approach: Accessor Identity Preservation**

```typescript
// Blueprint phase creates shell with stable identity
const shell = createShell(GameState);
api.state = shell;

// Wiring attaches to shell
shell.winning.__.enable.watch(...);

// In impl, create populates the shell (not replaces it)
const state = create({
  model: GameState,
  target: shell,  // Populate this shell instead of creating new
});
```

**Alternative: Post-Creation Wiring Migration**

```typescript
// If create() returns new instance
const oldShell = api.state;
const newInstance = materialize(GameState);

// Migrate all wiring from oldShell to newInstance
migrateWiring(oldShell, newInstance);

return { state: newInstance };
```

---

## 5. Lifecycle Implications

### 5.1 Blueprinted vs Created Lifecycle

| Aspect     | Blueprinted             | Created via `create()`          |
| ---------- | ----------------------- | ------------------------------- |
| **Exists** | After parent `create()` | After `create()` call in `impl` |
| **Active** | When parent enabled     | Immediately (or per config)     |
| **Deps**   | None (dumb shell)       | Injected at creation            |
| **Impl**   | Not attached            | Attached immediately            |

### 5.2 Activation Timing

```typescript
const GameModel = model({
  api: {
    state: GameState, // Blueprint exists but is "empty"
  },
  impl: ({ api }) => {
    // At this point, api.state is a dumb shell
    // Accessing api.state.winning.$something throws or returns undefined

    const state = create({
      model: GameState,
      isActive: true, // Enable immediately
    });

    // Now api.state (after return) is fully functional
    return { state };
  },
});
```

### 5.3 The `isActive` Flag

When creating structural types:

```typescript
const state = create({
  model: GameState,
  isActive: false, // Create but don't enable yet
});

// Later...
state.__.enable(); // Activate
```

---

## 6. Factory API Specification

### 6.1 `create()` Signature for Structural Types

```typescript
// Union
function create<T extends UnionDefinition>(options: {
  model: T;
  initial?: string; // Override default variant
  isActive?: boolean; // Enable immediately (default: true)
  deps?: {
    [variantKey: string]: {
      [depKey: string]: Unit | Instance;
    };
  };
  sharedDeps?: {
    [depKey: string]: Unit | Instance;
  };
}): UnionAccessor<T>;

// Group
function create<T extends GroupDefinition>(options: {
  model: T;
  initial?: string[]; // Override default members
  isActive?: boolean;
  deps?: {
    [memberKey: string]: {
      [depKey: string]: Unit | Instance;
    };
  };
  sharedDeps?: {
    [depKey: string]: Unit | Instance;
  };
}): GroupAccessor<T>;

// Model (existing)
function create<T extends AnyModel>(options: {
  model: T;
  deps?: CreateDeps<T>;
  isActive?: boolean;
}): ModelAccessor<T>;
```

### 6.2 Return Type Guarantees

All `create()` calls return accessors with:

1. **`__` property**: Lifecycle controls
2. **Public units**: Stores, events, actions from the model
3. **Nested accessors**: For unions/groups, child variant/member accessors

---

## 7. Migration from Apex 3.0

### 7.1 Breaking Changes

| Apex 3.0                                         | Apex 3.1                  | Impact                                                 |
| ------------------------------------------------ | ------------------------- | ------------------------------------------------------ |
| `create({ model: Union })` returned raw instance | Returns complete accessor | **Breaking**: Code expecting raw instance needs update |
| Blueprinted unions had partial manager           | Same                      | **Compatible**                                         |
| `return { union }` lost manager                  | Preserves manager         | **Fix**: Now works as expected                         |

### 7.2 Migration Guide

**Before (Broken):**

```typescript
impl: ({ api }) => {
  const state = create({ model: GameState });
  // state has variants but no __.set
  return { state };
};
```

**After (Fixed):**

```typescript
impl: ({ api }) => {
  const state = create({ model: GameState });
  // state has BOTH variants AND __.set
  return { state };
};
```

### 7.3 Direct Structural Creation

Creating unions/groups directly (not in model):

```typescript
// This now works correctly
const state = create({
  model: GameState,
  deps: { ... }
});

// Access manager
state.__.set('winning');

// Access variants
state.winning.$score;
```

---

## 8. Implementation Notes

### 8.1 Key Technical Challenges

1. **Accessor Identity**: The returned accessor must be the same object reference if wiring was established before `create()`

2. **Lazy Materialization**: Blueprinted shells must materialize automatically when accessed if `create()` was called

3. **Wiring Migration**: If replacement happens, all subscriptions must be transparently migrated

### 8.2 Recommended Implementation

```typescript
// Factory internal
create(options) {
  const { model, target } = options;

  // If target shell provided, populate it
  if (target) {
    return populateShell(target, model, options);
  }

  // Otherwise create fresh
  return createFresh(model, options);
}

// In impl wiring
impl: ({ api }) => {
  // api.state is a shell

  // Populate the existing shell
  create({
    model: GameState,
    target: api.state,  // Populate this shell
  });

  // No need to return, shell is already in api
  // But returning is idempotent
  return { state: api.state };
}
```

---

## 9. Summary

**Apex 3.1 Core Principle:**

> `create()` is the universal factory for structural types requiring dependencies. It returns complete, manager-enabled accessors that satisfy the `api` contract via the `return` pattern.

**Key Guarantees:**

1. ✅ Structural types requiring `deps` are **NOT** in `api` param (type safety)
2. ✅ Structural types without `deps` ARE in `api` param (convenience)
3. ✅ `create({ model: Union })` returns `{ __, variants... }`
4. ✅ `create({ model: Group })` returns `{ __, members... }`
5. ✅ `return { field }` from `impl` satisfies the API contract
6. ✅ TypeScript enforces that all declared `api` fields are returned
7. ✅ Dependency injection happens at `create()` time, not blueprint time

**The Pattern:**

```typescript
const GameModel = model({
  api: {
    // Declaration: "I will expose these fields"
    state: GameState, // Requires deps - impl must create & return, undefined in api param
    logger: Logger, // No deps - auto-created
    $score: define.store(0),
  },
  impl: ({ api }) => {
    // api.state    ❌ Not available (needs deps)
    // api.logger   ✅ Available (no deps needed)
    // api.$score   ✅ Available

    // Create what requires deps
    const state = create({
      model: GameState,
      deps: { $score: api.$score },
    });

    // Return satisfies api declaration
    return { state };
  },
});
```

**Result:** A type-safe, consistent factory pattern that prevents accidental zombie access and enables true algebraic data types in Apex.
