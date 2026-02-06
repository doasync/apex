# Apex v2.0 Architecture: Consolidated Summary

## Context Clarification

**Phrases:**

- "Single Owner" - A doctrine where only the model that defines state has mutation rights
- "Identity-Based Wiring" - Direct reference injection (same object instance) for bidirectional control flow
- "Harvard Architecture" - Physical separation of Definition (ROM/blueprint) and Instance (RAM/data)
- "Shell and Core" - Static public interface (Shell) vs. ephemeral private logic (Core)
- "High-Z State" - Electronics concept for "disconnected" - disabled models enter this state
- "UNREACHABLE" - Symbol emitted to flush zombie state on deactivation

**Definition Analysis:**

- Apex v2.0 is a rigorous state management system inspired by Rust ownership, FPGA architecture, and WASM Component Model
- It moves from shared mutable state to encapsulated, deterministic components
- The architecture separates definition time (blueprint) from runtime (instance)

**Requirements:**

- Understand API changes from v1.x to v2.0
- Identify new features and migration patterns
- Note constraints and limitations
- Provide guidance for Game-Apex migration

---

## Document-by-Document Analysis

### 1. REDESIGN_DEFINE_SYSTEM_variant-1.md

**Key API Changes:**
| v1.x | v2.0 | Action |
|-------|-------|--------|
| `define.storeWritable` | Removed | Violates Single Owner |
| `define.val` | Removed | Redundant, use `define.store()` |
| `define.array` | Removed | Use `define.store<T[]>()` |
| `define.effect` (read-only) | Removed | Effects are inherently bidirectional |
| `define.derivedStore/Event` | Removed | Use `sample` in `setup` |
| `define.eventCallable` | `define.action` | Renamed |
| `define.effectCallable` | `define.effect` | Renamed |

**New Features:**

- **Single Owner Architecture**: Public API is `Store<T>` (read-only), internal `setup` gets `StoreWritable<T>`
- **Identity Sharing**: For `action` and `effect` (direction: 'bi'), direct reference assignment instead of `sample` synchronization
- **Public API Split**: Dual-type interfaces based on context (public vs. setup)

**Migration Patterns:**

```typescript
// v1.x
api: {
  $value: define.storeWritable(0),
  trigger: define.eventCallable<void>(),
}

// v2.0
api: {
  $value: define.store(0),  // Public: read-only Store<T>
  trigger: define.action<void>(),
}
setup: ({ api }) => {
  // Inside setup: api.$value is StoreWritable<T>
}
```

**Constraints:**

- External consumers can only mutate state via `action` calls
- All state transitions must be centralized in `setup` function

---

### 2. REDESIGN_DEFINE_SYSTEM_variant-2.md

**Key API Changes:**

- Model as Contract: No separate "trait" concept
- `model()` returns a blueprint used as its own type
- Composition through nesting in `api` (implementation) and `deps` (requirement)

**New Features:**

- **Harvard Architecture**: Definition is ROM, Instance is RAM
- **Model as Type**: The model definition itself serves as contract and type
- **Optional Ports**: `define.optional(Model)` - injects no-op units when not provided
- **Zero-Proxy Access**: Custom accessors via `Object.defineProperty` for O(1) performance

**Migration Patterns:**

```typescript
// Implementation: ServerFeature "implements" LoggerModel
const ServerFeature = model({
  api: {
    logger: LoggerModel, // Nested model contract
  },
});

// Requirement: GameModel requires LoggerModel
const GameModel = model({
  deps: {
    logService: LoggerModel,
  },
});
```

**Constraints:**

- Nominal typing enforced - only instances from exact model blueprint accepted
- Private instances created in `setup` are not part of public Shell

---

### 3. REDESIGN_DEFINE_SYSTEM_variant-3.md (The Iron Graph)

**Key API Changes:**

- 4-Phase Unified Lifecycle: Boot → Linking → Activation → Deactivation
- `impl` renamed to `setup`
- Model Adapters: `.map()` for interface transformation
- Functor Mapping: `.mapGeneric()` for H-HKT transformations

**New Features:**

- **Closed Sum Types (Modes)**: Hardware-like rotary switch for mutually exclusive logic
- **Active Defense**: Runtime Borrow Checker throws on inactive access
- **UNREACHABLE Semantics**: Symbol flushes stale data on deactivation
- **Identity Registry**: Deduplication and owner tracking for references
- **Linearized Waterfall Init**: Task queue prevents stack overflow
- **Dual Memory Model**: Static Shells (public) + Ephemeral Cores (private)

**Migration Patterns:**

```typescript
// Mode switching with atomic cleanup
modes: {
  state: {
    creditCard: CreditCardModel,
    paypal: PayPalModel,
  }
}

// When switching, old mode's Core is evaporated before new mode's setup runs
```

**Constraints:**

- Modes enforce mutual exclusivity at graph level
- Permission logic encoded in "shape of cables" (port passing)

---

### 4. V2_MIGRATION_ANALYSIS.md

**Key API Changes:**
Detailed gap analysis of current implementation vs. v2.0 requirements

**New Features:**

- AOT Analysis: `analyzeModel()` performs static analysis
- Memory-based Instance Storage: Flat array-based memory model
- Zombie Protection System: Proxy-based protection for inactive regions

**Migration Patterns:**

```typescript
// Current Game-Apex pattern
export const GameModel = model({
  api: {
    $score: define.storeWritable(0), // ⚠️ Will be removed
    updateScore: define.eventCallable<number>(), // ⚠️ Will be define.action
    $color: define.storeWritable('gray'), // ⚠️ Will be removed
  },
  impl: ({ api }) => {
    // ⚠️ Will be renamed to 'setup'
    // ...
  },
});

// v2.0 pattern
export const GameModel = model({
  api: {
    $score: define.store(0),
    updateScore: define.action<number>(),
  },
  setup: ({ api }) => {
    // api.$score is writable here
  },
});
```

**Constraints:**

- Factory needs identity sharing implementation for `action`/`effect`
- Model materialization in `api`/`deps` not currently supported

---

### 5. DEFINE_SYSTEM_TEST_PLAN.md

**Key API Changes:**
None - this is a test specification document

**New Features:**

- Comprehensive test categories covering type system, runtime lifecycle, safety, and patterns

**Test Coverage Areas:**

1. **Static Type Tests**: Dual-interface resolution, nominal typing, H-HKT generics
2. **Runtime Lifecycle Tests**: 4-phase lifecycle, memory layout, DAC violations
3. **Active Defense Tests**: Runtime borrow checker, UNREACHABLE semantics
4. **Architecture Tests**: Identity registry, task manager linearization
5. **Pattern Tests**: Orchestrator vs consumer boundaries, adapters, heavy visualization

**Migration Patterns:**
Test-driven migration approach:

- Verify store read-only outside setup, writable inside
- Verify identity sharing for actions/effects
- Verify DAC violations throw errors

**Constraints:**

- Tests enforce "Loud Error" principle
- Identity sharing verified through physical pointer equality

---

### 6. ARCHITECTURE_RESOLUTION.md (Final Canonical Spec)

**Key API Changes (Critical Updates):**

| Concept                 | v1.x                                | v2.0 (Final)               |
| ----------------------- | ----------------------------------- | -------------------------- |
| Instantiation           | `Model.use()`                       | **REMOVED**                |
| Instantiation           | `create()`                          | **Universal factory only** |
| Implementation function | `impl`                              | `setup`                    |
| Manager API in setup    | `context.modes`, `context.features` | **REMOVED**                |
| Lifecycle controls      | Top-level methods                   | Nested under `__`          |
| Activation state        | Manual `.enable()`                  | **Active by default**      |

**New Features:**

- **Universal `create()` Factory**: Sole entry point for instances, modes, and features
- **`__` Property Pattern**: Lifecycle controls grouped under reserved property
- **Active by Default**: Instances enabled immediately on creation
- **Composite Instances**: `create({ modes })` and `create({ features })` return unified accessors

**Migration Patterns:**

```typescript
// v1.x pattern
const game = GameModel.use({ deps });
game.enable();
game.modes.state.winning.enter();

// v2.0 pattern
const game = create({ model: GameModel, deps });
// No explicit enable() needed
game.__.disable(); // Lifecycle under __
game.__.toggle();

// Mode group access
game.modes.state.__.setMode('winning');
game.modes.state.winning.__.$active; // Read-only store
```

**Mode Group Controller (`instance.[modeGroup].__`):**
| Property | Type | Description |
|----------|------|-------------|
| `$current` | `Store<string \| null>` | Active mode key |
| `changed` | `Event<{from, to}>` | Fires on transition |
| `setMode` | `EventCallable<string>` | Command to switch mode |

**Mode Case Accessor (`instance.[modeGroup].[caseName].__`):**
| Property | Type | Description |
|----------|------|-------------|
| `$active` | `Store<boolean>` | Derived from `$current === caseName` |
| `enable` | `EventCallable<void>` | Alias for `setMode(caseName)` |

**Constraints:**

- No direct `instance.nav.login.__.enable()` - must use group controller
- Cascading lifecycles via Effector regions
- Ownership chain: Parent can disable children it creates, but not grandchildren

---

## Consolidated Summary for Game-Apex Migration

### Unified API Changes Matrix

| v1.x                        | v2.0                         | Breaking |
| --------------------------- | ---------------------------- | -------- |
| `define.storeWritable()`    | Removed                      | Yes      |
| `define.val()`              | Removed                      | Yes      |
| `define.array()`            | Removed                      | Yes      |
| `define.derived`            | Removed                      | Yes      |
| `define.effect` (read-only) | Removed                      | Yes      |
| `define.eventCallable()`    | `define.action()`            | Yes      |
| `define.effectCallable()`   | `define.effect()`            | Yes      |
| `Model.use()`               | Removed                      | Yes      |
| `impl: () => {}`            | `setup: () => {}`            | Yes      |
| `context.modes`             | Access via `create()` result | Yes      |
| `context.features`          | Access via `create()` result | Yes      |
| `.enable()` required        | Active by default            | Yes      |
| Top-level lifecycle         | Under `__` property          | Yes      |

### Core Architecture Principles

1. **Single Owner Doctrine**: Only a model's `setup` can mutate its stores. External consumers get read-only `Store<T>`.

2. **Identity-Based Linking**: `action` and `effect` use direct reference injection (same object instance) for zero-latency bidirectional control flow. `store` and `event` use `sample` for unidirectional propagation.

3. **Harvard Architecture**: Definition is static blueprint (ROM), Instance is dynamic memory (RAM) with Shell/Core separation.

4. **Loud Error Principle**: Attempting to interact with disabled models throws `Runtime Panic` immediately.

5. **UNREACHABLE Semantics**: Disabled models emit `UNREACHABLE` symbol to flush zombie state.

6. **Dual Memory Model**:
   - **Static Shells**: Public API units allocated at boot, permanent
   - **Ephemeral Cores**: Internal logic created in `setup`, destroyed on `.disable()`

7. **4-Phase Lifecycle**:
   - Phase 1: Boot/Allocation (Static Shell allocation)
   - Phase 2: Linking (`.use()` → `create()`)
   - Phase 3: Activation (`.enable()` → default)
   - Phase 4: Deactivation (`.disable()` → `clearNode()`)

8. **Universal Factory**: `create()` is the sole instantiation method for models, mode groups, and feature sets.

9. **`__` Property Convention**: Lifecycle and management controls nested under `__` to prevent API collisions.

10. **Cascading Lifecycles**: Child instances created in parent's `setup` are automatically disabled when parent is disabled.

### Migration Strategy for Game-Apex

**Phase 1: Type System (Non-breaking)**

1. Update type definitions for v2.0 semantics
2. Prepare migration codemods

**Phase 2: API Transition (Breaking)**

```typescript
// Before (v1.x)
const GameModel = model({
  api: {
    $score: define.storeWritable(0),
    updateScore: define.eventCallable<number>(),
    $color: define.storeWritable('gray'),
    $activeMode: define.storeWritable('draw'),
  },
  impl: ({ api, modes }) => {
    // Implementation
  },
});

// After (v2.0)
const GameModel = model({
  api: {
    $score: define.store(0), // Read-only public
    updateScore: define.action<number>(), // EventCallable
    $color: define.store('gray'),
    $activeMode: define.store('draw'),
  },
  setup: ({ api }) => {
    // api.$score is writable here
    // Setup logic
  },
});
```

**Phase 3: Factory Update**

```typescript
// Before
const game = GameModel.use();
game.enable();

// After
const game = create({ model: GameModel }); // Active by default
// game.__.disable() available when needed
```

**Phase 4: Mode System Update**

```typescript
// Before
const GameModel = model({
  modes: {
    state: {
      winning: winningModel,
      losing: losingModel,
    },
  },
  impl: ({ modes }) => {
    modes.state.winning.enter();
  },
});

// After
const gameModes = create({
  modes: {
    winning: winningModel,
    losing: losingModel,
  },
});
gameModes.__.setMode('winning');
gameModes.winning.__.$active; // Read-only
```

### Constraints & Limitations

1. **Public API Immutability**: Cannot write to stores from outside model
2. **No Direct Lifecycle on Modes**: Must use group controller (`modes.__.setMode()`)
3. **Ownership Boundaries**: Cannot disable grandchildren from grandparent context
4. **DAC Violations**: Cannot enable child while parent dependency is disabled
5. **Identity Sharing Only for bi-directional**: `store`/`event` still use `sample`
6. **Setup-Time Only**: `modes` and `features` managers no longer passed to setup

### Testing Requirements

1. **Type Safety**: Verify read-only public, writable in setup
2. **Identity Sharing**: Confirm same object instance for actions/effects
3. **DAC Violations**: Throws when enabling with inactive dependencies
4. **Zombie Protection**: Throws when calling disabled actions
5. **Mode Atomicity**: Old mode teardowns before new mode activates
6. **Memory Leaks**: Verify proper cleanup on `.disable()`
7. **UNREACHABLE Propagation**: Stale data flushed on deactivation

This consolidated summary provides the architectural foundation for migrating Game-Apex to Apex v2.0, emphasizing the shift from shared mutable state to encapsulated, ownership-based reactive components.
