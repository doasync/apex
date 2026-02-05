# Apex v2.0 Architecture Resolution: The Data-Oriented Engine

**Status:** APPROVED
**Date:** Oct 2023
**Version:** 2.0.0
**Related:** REDESIGN_DEFINE_SYSTEM_variant-3.md

---

## Executive Summary

Apex v2.0 finalizes its transition to a pure **Data-Oriented Design**. This document serves as the canonical specification for the core engine. A `Model` is a passive **Blueprint (Schema)**. The `create()` function is the **Engine (Runtime)** that instantiates this blueprint into a living `Instance`. All legacy managers are removed in favor of a universal factory and a unified, predictable accessor pattern that separates data API from lifecycle controls.

---

## 1. Core Principles

1.  **Model as Blueprint**: The `model({...})` function returns a plain, branded configuration object. It has **no** instantiation methods. Its sole purpose is to define a schema.
2.  **Universal Factory (`create`)**: `create()` is the **sole entry point** for generating live instances from blueprints. It handles single models, feature sets, and mode groups through a unified configuration object.
3.  **Active by Default**: Instances created via `create()` are enabled by default. Their `setup()` function runs immediately, and their `__.$active` store is initialized to `true`.
4.  **Optional Implementation (`setup`)**: A model blueprint is valid even without a `setup` function. The engine still handles allocation and lifecycle, creating a "passive data container."
5.  **API Clarity**: Public data/interaction ports (`api`) are exposed at the top level of an instance or feature. Lifecycle and state management controls are nested under a reserved `__` property.

---

## 2. Blueprint Specialization

Blueprints are immutable. To specialize a generic model blueprint (e.g., `ListModel<T>`), the `Model.mapGeneric()` method is preserved. It is a **design-time utility** that creates new, specialized blueprints from templates _before_ they are passed to the `create()` engine.

---

## 3. The `create` Factory: The Heart of the Engine

The `create` function is a versatile orchestrator that understands how to build components from a configuration object.

### 3.1 Signature & Configuration

```typescript
function create<C extends CreateConfig>(config: C): InstanceFromConfig<C>;

// The unified configuration object
interface CreateConfig {
  // To instantiate a single model
  model?: ModelDefinition<any, any>;

  // To instantiate a group of mutually exclusive modes
  modes?: Record<
    string,
    ModelDefinition<any, any> | { model: ModelDefinition<any, any>; deps?: any }
  >;

  // To instantiate a group of parallel features (which can themselves contain modes)
  features?: Record<
    string,
    ModelDefinition<any, any> | { model: ModelDefinition<any, any>; deps?: any } | { modes: ... }
  >;

  // Dependencies to be injected
  deps?: Record<string, any>;

  // Initial state (defaults to true)
  isActive?: boolean;
}
```

### 3.2 Dynamic Group Creation

Passing a `modes` or `features` property to `create()` instructs the engine to build a composite instance. The engine handles the internal wiring, lifecycle management, and returns a unified accessor object.

---

## 4. The `Instance`: Unified Accessor Patterns

The `create()` function returns an `Instance`. This is the live component. Its structure is designed for predictability and to prevent name collisions between API and lifecycle controls.

### 4.1 Single Model Instance

```typescript
// const counter = create({ model: CounterModel });
type Instance<M extends ModelDefinition> = Materialized<M['api']> & {
  __: {
    $active: Store<boolean>;
    enable: EventCallable<void>;
    disable: EventCallable<void>;
    toggle: EventCallable<void>;
  };
};

// Access API: counter.increment()
// Access Lifecycle: counter.__.disable()
```

### 4.2 Composite Instance with a Mode Group

When a `modes` property is used (either at the top level or within a feature), a **Mode Group** is created.

```typescript
// const auth = create({ features: { nav: { modes: { login: ..., register: ... }}}});
// 'nav' is the modeGroup in this case.

// Access a mode's API: auth.nav.login.submit()
// Access a mode's lifecycle state: auth.nav.login.__.$active
// Access the mode group's controller: auth.nav.__.setMode('register')
```

#### 4.2.1 Mode Group Controller: `instance.[modeGroup].__`

The `__` property on the mode group accessor contains the **Switchboard Controls**.

| Property   | Type                                  | Description                                                         |
| :--------- | :------------------------------------ | :------------------------------------------------------------------ |
| `$current` | `Store<string \| null>`               | The key of the currently active mode.                               |
| `changed`  | `Event<{ from: string, to: string }>` | Fires on successful transition, detailing the `from` and `to` keys. |
| `setMode`  | `EventCallable<string>`               | Command to request a mode switch.                                   |

#### 4.2.2 Mode Case Accessor: `instance.[modeGroup].[caseName].__`

Each individual mode case within the group has its own `__` property reflecting its state relative to the group.

| Property  | Type                  | Description                                                             |
| :-------- | :-------------------- | :---------------------------------------------------------------------- |
| `$active` | `Store<boolean>`      | A read-only store, derived from `[modeGroup].__.$current === caseName`. |
| `enable`  | `EventCallable<void>` | A command that is an alias for `[modeGroup].__.setMode(caseName)`.      |

---

## 5. Hierarchical Composition & The Ownership Chain

The Iron Graph is a hierarchical system. Understanding how instances relate as parents and children is fundamental to the architecture.

### 5.1 The Principle of Cascading Lifecycles ("Power Waterfall")

When an instance is created within the `setup` function of another instance, its lifecycle becomes **implicitly bound** to its parent.

- **Mechanism**: The parent's `setup` runs within an Effector `region` (scope). Any `create()` call inside this function automatically places the child's lifecycle units and core logic within that same region.
- **Effect**: If the parent is disabled (via `parent.__.disable()`), its region is cleared via `clearNode()`. This triggers a **cascading cleanup**, automatically and synchronously disabling all children and grandchildren created within that scope.
- **Result**: "Zombie" children (active logic whose parent is disabled) are impossible by construction.

### 5.2 Dependency Injection Across Layers (Pass-Through Wiring)

Dependencies flow explicitly from parent to child. There is no implicit "context" or ambient state. To pass a dependency from a grandparent to a grandchild, it must be passed through the parent.

```typescript
// Grandparent.setup:
const logger = create({ model: LoggerModel });
const parent = create({
  model: ParentModel,
  deps: { logger: logger.api }, // Pass logger API to Parent
});

// Parent.model.ts:
const ParentModel = model({
  deps: { logger: LoggerModel }, // Must declare the dependency
  setup: ({ deps }) => {
    // Parent acts as a conduit
    const grandchild = create({
      model: GrandchildModel,
      deps: { logger: deps.logger }, // Pass it further down
    });
  },
});
```

This ensures that all data flow is traceable and type-safe at every level of the hierarchy.

### 5.3 The Chain of Command (Orchestration Rights)

Ownership dictates control. An instance can only manage the lifecycle of instances it **directly creates** within its `setup` function.

- **`Grandparent`** can call `parent.__.disable()`.
- **`Parent`** can call `grandchild.__.disable()`.
- **`Grandparent` CANNOT** call `grandchild.__.disable()`. The `grandchild` instance is a private implementation detail of the `Parent` and is not exposed to the `Grandparent`.

This enforces a strict chain of command, preventing components from reaching across architectural layers to manipulate the state of components they do not own.

---

## 6. Ownership and Contextual Lifecycle

The capabilities exposed by the `__` property are context-dependent, enforcing the **Single Ownership** doctrine.

### 6.1 Public (External) Context

When a consumer holds an instance, it is the **Orchestrator**. It has full control over that instance's primary power state.

- **Permissions**: Can call `instance.__.enable()`, `instance.__.disable()`, `instance.__.toggle()`.
- **Restrictions**: **CANNOT** directly manipulate the lifecycle of internal parts. For example, to enable a specific mode, one must use the group controller: `instance.nav.__.setMode('login')`, not `instance.nav.login.__.enable()`.

### 6.2 Private (`setup`) Context

Inside a model's `setup` function, the model is the **Owner** of its own state and the **Orchestrator of any children it creates**. The `context` argument provides privileged access.

```typescript
setup: (context) => {
  // 1. Privileged access to OWN lifecycle
  // context.__.$active is StoreWritable<boolean>

  // 2. Orchestration of CHILD lifecycle
  const child = create({ model: ChildModel });
  sample({ clock: context.someEvent, target: child.__.disable }); // Permitted

  // 3. Orchestration of OWN modes
  const nav = create({ features: { nav: { modes: { ... } } } });
  sample({ clock: context.otherEvent, target: nav.nav.__.setMode('b') }); // Permitted
};
```

---

## 7. Atomic Transitions & High-Z State

### 7.1 Atomic Mode Switching

The "double-triggering `enter`" bug is resolved by enforcing a strict Command -> State flow, guarded by a filter.

```typescript
// Inside the 'create' engine for modes:
sample({
  clock: commandToSetMode, // The Command
  source: $currentMode, // The current State
  filter: (current, next) => current !== next, // The Guard
  target: $currentMode, // The State is updated only if changed
});

// All other reactive logic (like a mode's $active store) derives from the clean $currentMode.
```

### 7.2 High-Z (Zombie) Protection

When an instance's `disable()` command is executed:

1.  Its `setup`-defined `coreNode` is destroyed via `clearNode()`. All internal logic evaporates.
2.  Its public API ports enter the **High-Z State**. Stores emit an `UNREACHABLE` symbol, and actions/effects are gated.
3.  Any attempt to call an action on a disabled instance's API results in an immediate **Runtime Panic**. This is the "Loud Error" principle in action, preventing silent failures.

---

## 8. Deprecations & Finalized Patterns

| Concept           | Resolution                                                                  |
| :---------------- | :-------------------------------------------------------------------------- |
| **Model**         | Pure blueprint object (`mapGeneric` is a design-time utility).              |
| **Instantiation** | Universal `create(config)` function only. `Model.use()` is **REMOVED**.     |
| **Setup Context** | `modes` and `features` managers are **REMOVED** from the `setup` signature. |
| **Accessors**     | Top-level API access, with lifecycle/group controls nested under `__`.      |
| **Ownership**     | `$active` is only writable from within the owner's `setup` context.         |
| **Safety**        | High-Z states throw runtime errors. Strict typing prevents illegal wiring.  |
