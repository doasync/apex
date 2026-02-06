# Apex v3.0 Architecture: Consolidated Summary

## Context Clarification

**Phrases:**

- "Single Owner" - A doctrine where only the model that defines state has mutation rights
- "Identity-Based Wiring" - Direct reference injection (same object instance) for bidirectional control flow
- "**Harvard Architecture**" - The entire statically-analyzable, hierarchical system.
- "Shell and Core" - Static public interface (Shell) vs. ephemeral private logic (Core)
- "High-Z State" - Electronics concept for "disconnected" - disabled models enter this state
- "UNREACHABLE" - Symbol emitted to flush zombie state on deactivation
- "**Blueprint**" - The passive `model()` configuration object.
- "**Engine**" - The runtime `create()` factory.

**Definition Analysis:**

- Apex v3.0 is a rigorous state management system **isomorphic to Rust ADTs and ECS (Bevy)** inspired by Rust, FPGA architecture, and WASM Component Model.
- It moves from shared mutable state to encapsulated, deterministic components.
- The architecture separates definition time from runtime and implements **Unified Structural Definition**: all composition is via the `api` block.

**Requirements:**

- Understand API changes from v1.x to v2.0
- Identify new features and migration patterns
- Note constraints and limitations
- Provide guidance for Game-Apex migration
- Understand API changes from v2.0 to v3.0 (Removal of `features` / `modes` blocks)
- Solidify the ECS/ADT terminology.
- Note constraints and limitations.
- Provide guidance for implementation.

---

## Document-by-Document Analysis

### 1. The Core Transformation (Unified Structural Definition)

**Key API Changes (v1.0 -> v2.0):**
| v1.x | v2.0 | Action |
|-------|-------|--------|
| `define.storeWritable` | Removed | Violates Single Owner |
| `define.val` | Removed | Redundant, use `define.store()` |
| `define.array` | Removed | Use `define.store<T[]>()` |
| `define.effect` (read-only) | Removed | Effects are inherently bidirectional |
| `define.derivedStore/Event` | Removed | Use `sample` in `impl` |
| `define.eventCallable` | `define.action` | Renamed |
| `define.effectCallable` | `define.effect` | Renamed |

**Key API Changes (v2.0 -> v3.0):**

| v2.0 Concept                        | v3.0 Location                       | v3.0 Value       | Rationale                                              |
| :---------------------------------- | :---------------------------------- | :--------------- | :----------------------------------------------------- |
| `api: { $name: define.store(...) }` | `api: { $name: define.store(...) }` | `define.store`   | Primitive Units remain in `api`.                       |
| `features: { logger: LoggerModel }` | `api: { logger: LoggerModel }`      | `ModelBlueprint` | **REMOVED Block:** Feature composition moved to `api`. |
| `modes: { nav: { login: Login } }`  | `api: { nav: define.union(...) }`   | `define.union`   | **REMOVED Block:** Mode definition moved to `api`.     |

**New Features:**

- **Single Owner Architecture**: Public API is `Store<T>` (read-only), internal `impl` gets `StoreWritable<T>`
- **Identity Sharing**: Direct reference assignment instead of `sample` synchronization in `deps`
- **Public API Split**: Dual-type interfaces based on context (public vs. impl)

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
impl: ({ api }) => {
  // Inside impl: api.$value is StoreWritable<T>
}
```

**Constraints:**

- External consumers can only mutate state via `action` calls
- All state transitions must be centralized in `impl` function
- All name collisions are now enforced **within the single `api` block**.

---

**Key API Changes:**

- Model as Contract: No separate "trait" concept
- `model()` returns a blueprint used as its own type

**New Features:**

- **Harvard Architecture**: Definition is ROM, Instance is RAM
- **Model as Type**: The model definition itself serves as contract and type
- **Optional Ports**: `define.store().optional()` - injects units with defaults when not provided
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
- Private instances created in `impl` are not part of public Shell

---

**Key API Changes:**

- 4-Phase Unified Lifecycle: Boot → Linking → Activation → Deactivation
- Model Adapters: `.map()` for interface transformation
- Functor Mapping: `.mapGeneric()` for H-HKT transformations

**New Features:**

- **Closed Sum Types (Enums)**: Hardware-like rotary switch for mutually exclusive logic
- **Active Defense**: Runtime Borrow Checker throws on inactive access
- **UNREACHABLE Semantics**: Symbol flushes stale data on deactivation
- **Identity Registry**: Deduplication and owner tracking for references
- **Linearized Waterfall Init**: Task queue prevents stack overflow
- **Dual Memory Model**: Static Shells (public) + Ephemeral Cores (private)

**Constraints:**

- Enums enforce mutual exclusivity at graph level
- Permission logic encoded in "shape of cables" (port passing)

---

**New Features:**

- AOT Analysis: `analyzeModel()` performs static analysis
- Memory-based Instance Storage: Flat array-based memory model
- Zombie Protection System: Protection for inactive regions

---

**Test Coverage Areas:**

1. **Static Type Tests**: Dual-interface resolution, nominal typing, H-HKT generics
2. **Runtime Lifecycle Tests**: 4-phase lifecycle, memory layout, DAC violations
3. **Active Defense Tests**: Runtime borrow checker, UNREACHABLE semantics
4. **Architecture Tests**: Identity registry, task manager linearization
5. **Pattern Tests**: Orchestrator vs consumer boundaries, adapters, heavy visualization

**Migration Patterns:**
Test-driven migration approach:

- Verify store read-only outside impl, writable inside
- Verify identity sharing for actions/effects
- Verify DAC violations throw errors

**Constraints:**

- Tests enforce "Loud Error" principle
- Identity sharing verified through physical pointer equality

---

**Key API Changes (Critical Updates):**

| Concept             | v1.x                                | v2.0 (Final)               |
| ------------------- | ----------------------------------- | -------------------------- |
| Instantiation       | `Model.use()`                       | **REMOVED**                |
| Instantiation       | `create()`                          | **Universal factory only** |
| Manager API in impl | `context.modes`, `context.features` | **REMOVED**                |
| Lifecycle controls  | Top-level methods                   | Nested under `__`          |
| Activation state    | Manual `.enable()`                  | **Active by default**      |

**New Features:**

- **Universal `create()` Factory**: Sole entry point for instances (and enums)
- **`__` Property Pattern**: Lifecycle controls grouped under reserved property
- **Active by Default**: Instances enabled immediately on creation
- **Composite Instances**: `create()` returns unified accessors (model or enum)

**Migration Patterns:**

```typescript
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
| `impl: () => {}`            | `impl: () => {}`             | Yes      |
| `context.modes`             | Access via `create()` result | Yes      |
| `context.features`          | Access via `create()` result | Yes      |
| `.enable()` required        | Active by default            | Yes      |
| Top-level lifecycle         | Under `__` property          | Yes      |

### Core Architecture Principles

1. **Single Owner Doctrine**: Only a model's `impl` can mutate its stores. External consumers get read-only `Store<T>`.

2. **Identity-Based Linking**: `action` and `effect` use direct reference injection (same object instance) for zero-latency bidirectional control flow. `store` and `event` use `sample` for unidirectional propagation.

3. **Harvard Architecture**: Definition is static blueprint (ROM), Instance is dynamic memory (RAM) with Shell/Core separation.

4. **Loud Error Principle**: Attempting to interact with disabled models throws `Runtime Panic` immediately.

5. **UNREACHABLE Semantics**: Disabled models emit `UNREACHABLE` symbol to flush zombie state.

6. **Dual Memory Model**:
   - **Static Shells**: Public API units allocated at boot, permanent
   - **Ephemeral Cores**: Internal logic created in `impl`, destroyed on `.disable()`

7. **4-Phase Lifecycle**:
   - Phase 1: Boot/Allocation (Static Shell allocation)
   - Phase 2: Linking (`.use()` → `create()`)
   - Phase 3: Activation (`.enable()` → default)
   - Phase 4: Deactivation (`.disable()` → `clearNode()`)

8. **Universal Factory**: `create()` is the sole instantiation method for models, mode groups, and feature sets.

9. **`__` Property Convention**: Lifecycle and management controls nested under `__` to prevent API collisions.

10. **Cascading Lifecycles**: Child instances created in parent's `impl` are automatically disabled when parent is disabled.

### Constraints & Limitations

1. **Public API Immutability**: Cannot write to stores from outside model
2. **No Direct Lifecycle on Enum**: Must use group controller (`enum.__.setMode()`)
3. **Ownership Boundaries**: Cannot disable grandchildren from grandparent context
4. **DAC Violations**: Cannot enable child while parent dependency is disabled
5. **Impl-Time Only**: `modes` and `features` managers no longer passed to impl

### Testing Requirements

1. **Type Safety**: Verify read-only public, writable in impl
2. **Identity Sharing**: Confirm same object instance for actions/effects
3. **DAC Violations**: Throws when enabling with inactive dependencies
4. **Zombie Protection**: Throws when calling disabled actions
5. **Mode Atomicity**: Old mode teardowns before new mode activates
6. **Memory Leaks**: Verify proper cleanup on `.disable()`
7. **UNREACHABLE Propagation**: Stale data flushed on deactivation

### Architecture Principles & Isomorphism

**Key Architectural Principle:** **Algebraic Data Types (ADTs)**

| Concept            | Rust ADT                 | Apex v3.0 Isomorphism           |
| :----------------- | :----------------------- | :------------------------------ |
| **Interface**      | `trait`                  | `Model Blueprint`               |
| **Implementation** | `impl Trait for Struct`  | `impl` function                 |
| **Data Types**     | `struct` (Product Type)  | `Model` with `define.store`     |
| **Variant Types**  | `enum` (Closed Sum Type) | `define.union`                  |
| **Safety**         | Compiler Checks          | Runtime Panics (Active Defense) |

**Key ECS Principles Adopted:**

- **Systems:** The `impl` function is the **System** that processes data.
- **Components/Bundles:** Primitive and nested Models in `api` are **Components** and **Bundles**.
- **Resources:** Dependencies passed via `deps` act as global **Resources**.

---

### 3. V2.0 to V3.0 Final Canonical Spec

**Key API Changes (Critical Updates):**

| Concept                 | v2.0                                            | v3.0 (Final)                                           | Rationale                                   |
| :---------------------- | :---------------------------------------------- | :----------------------------------------------------- | :------------------------------------------ |
| **Instantiation**       | `create(Model)`                                 | `create(Model)` / Config (can be returned from `impl`) | `Model` is now a pure schema.               |
| **Implementation fn**   | `impl`                                          | `impl`                                                 | Standardize naming (PRD uses `impl`).       |
| **Mode/Feature Access** | Access via `context.modes` / `context.features` | Access via **`context.api`**                           | Enforces the Unified Structural Definition. |
| **Lifecycle Controls**  | Under `__` property                             | Under `__` property                                    | **RETAINED** for clarity (Data vs Control). |

---

## Consolidated Summary for Implementation

### Core Architecture Principles

1. **Single Owner Doctrine**: Only a model's `impl` can mutate its stores (`api` stores are writable only in `impl`).

2. **Identity-Based Linking**: Use direct reference injection for zero-latency control flow.

3. **Loud Error Principle (Active Defense)**: Any interaction with a disabled component throws a `RuntimePanic` (`__.$active` is checked on every access).

4. **UNREACHABLE Semantics**: Disabled logic emits `UNREACHABLE` symbol to flush stale data through the reactive graph.

5. **Universal Factory**: `create()` is the sole instantiation method.

6. **Cascading Lifecycles (Power Waterfall)**: Child instances created in parent's `impl` are automatically disabled when parent is disabled via Effector `withRegion` and `clearNode`.

### Testing Requirements

1. **Type Safety**: Verify read-only public, writable in `impl`.
2. **Identity Sharing**: Confirm same object instance for actions/effects in `deps` wiring.
3. **DAC Violations**: Throws when enabling with inactive dependencies.
4. **Zombie Protection**: Throws when calling disabled actions.
5. **Mode Atomicity**: Old mode teardowns before new mode activates (`clearNode` of old region before `impl` of new region).

---
