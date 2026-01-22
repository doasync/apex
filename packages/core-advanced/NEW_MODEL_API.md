# New Model API Specification (RC 1.0)

**Status:** Release Candidate
**Source:** `packages/core-advanced/src/new-model.ts`

---

## 1. Introduction

The New Model API represents a paradigm shift towards **Strict Definitions** and **Fractal Composition**. It enforces a clear separation between _Instruction_ (Model Definition) and _Data_ (Model Instance), ensuring predictable behavior, type safety, and runtime integrity.

### Core Philosophy

1.  **Strict & Precise Definitions**: All units and properties must be explicitly defined. No "magic" auto-creation of stores.
2.  **Fractal Architecture**: Models can be composed of other models (`units`), creating a deep, recursive tree structure.
3.  **Explicit Injection**: Dependencies (Props) and Logic (Impl) are clearly separated.
4.  **Runtime Safety**: The factory enforces strict collision detection to prevent props, units, and results from overwriting each other.
5.  **Path-Based Overrides**: A powerful mechanism to inject values or mocks deep into the model hierarchy during instantiation.

---

## 2. The Definition Engine (`define`)

The `define` object is the sole entry point for declaring model capabilities. It produces purely static descriptors that the factory uses to build the instance.

### `define.store<T>(default: T)`

Declares a state container with a default value.

- **Usage**: Inside `props` to declare internal state or expected inputs with defaults.
- **Result**: Resolves to `StoreWritable<T>`.

### `define.event<T>()`

Declares an event trigger.

- **Usage**: Inside `props` for actions or signals.
- **Result**: Resolves to `EventCallable<T>`.

### `define.effect<Params, Done, Fail = Error>()`

Declares a side effect.

- **Usage**: Inside `props` for API calls or async operations.
- **Result**: Resolves to `Effect<Params, Done, Fail>`.

### `define.val<T>(value: T)`

Declares a static configuration value.

- **Usage**: Inside `props` for constants or config flags.
- **Result**: Resolves to `T` (primitive value).

### `define.derived<T>()`

Declares a dependency that **must** be injected from the outside. It has no default value.

- **Usage**: Inside `props` for mandatory external stores (e.g., from a parent model or global context).
- **Safety**: Throws a runtime error if not provided during `create`.
- **Result**: Resolves to `Store<T>`.

---

## 3. Model Architecture

The `model()` function creates a reusable _Model Definition_. It does not create state itself; it describes _how_ state should be created.

```typescript
function model<Props, Units, Result>(config: ModelConfig): Model<Props, Units, Result>;
```

### Configuration Schema

#### 1. `props` (Input/State Interface)

A dictionary of definitions (`define.*`). These become the base "Scope" of the model instance.

```typescript
props: {
  $count: define.store(0),
  save: define.event<void>(),
  api: define.effect<string, any>(),
  config: define.val({ debug: true })
}
```

#### 2. `units` (Composition)

A dictionary of nested `Model` definitions. This allows building complex hierarchies (Trees, Graphs).

```typescript
units: {
  header: HeaderModel,
  footer: FooterModel,
  list: ListModel
}
```

#### 3. `impl` (Implementation Logic)

A function that connects the pieces. It receives the `scope` (containing resolved Props and Units) and wires them together using Effector's `sample`, `forward`, etc.

- **Args**: `{ scope: ResolvedScope }`
- **Returns**: An object of _additional_ units (Derived State, Public API). These are merged into the final instance.

```typescript
impl: ({ scope }) => {
  // 1. Wire internal logic
  sample({
    clock: scope.save,
    target: scope.api,
  });

  // 2. Return Public API (Result)
  return {
    $status: scope.api.pending.map((p) => (p ? 'saving' : 'idle')),
  };
};
```

---

## 4. The Factory (`create`)

The `create()` function turns a Model Definition into a Model Instance. It handles memory allocation, recursion, and dependency injection.

```typescript
function create(model, overrides?): ModelInstance;
```

### Dependency Injection & Overrides

The `override()` helper allows injecting values into ANY part of the model tree, using dot-notation paths.

```typescript
import { create, override } from 'core-advanced/new-model';

const app = create(
  AppModel,
  override({
    // 1. Override root props
    $theme: createStore('dark'),

    // 2. Override deeply nested props
    'dashboard.sidebar.$isOpen': createStore(true),

    // 3. Mock effects deeply
    'auth.api.loginFx': createEffect(async () => ({ user: 'Mock' })),
  }),
);
```

### Key Features

1.  **Deep Partial**: You only need to override what you want to change.
2.  **Type Safety**: Path strings are type-checked (in compatible TS environments).
3.  **Mandatory Checks**: Ensures all `define.derived()` definitions are satisfied.

---

## 5. Runtime Safety System

The engine includes rigorous runtime checks to prevent common architectural bugs.

### 1. Prop vs Unit Collision

**Error**: `[Factory] Collision: Unit 'x' overwrites a Prop.`
**Cause**: Defining a unit in `units: { x: ... }` that has the same name as a prop in `props: { x: ... }`.
**Why**: Ambiguity in `scope.x`.

### 2. Result vs Scope Collision

**Error**: `[Factory] Collision: Result key 'y' overwrites Scope.`
**Cause**: Returning a key from `impl` that already exists in `props` or `units`.
**Why**: Prevent accidental shadowing of internal state by public API.

### 3. Missing Derived Injection

**Error**: `Missing derived injection: $propName`
**Cause**: Using `define.derived()` in props but failing to provide a value in `create(..., override({ ... }))`.

---

## 6. Advanced Patterns

### Scope Isolation (Server-Side Rendering)

The created instances are standard Effector units. They work perfectly with `fork()` and `allSettled()`.

```typescript
const instance = create(Model);
const scope = fork();

await allSettled(instance.trigger, { scope });
console.log(scope.getState(instance.$store));
```

### Serialization

Because instances use standard units, state can be serialized using standard Effector tools, provided SIDs are managed correctly (e.g., via Babel plugin or explicit SID during injection).

### Fractal Trees

You can reuse the same Model definition multiple times in the same tree. Each usage creates a distinct, isolated instance.

```typescript
const Engine = model({ ... });

const Plane = model({
  units: {
    left: Engine,  // Instance A
    right: Engine  // Instance B
  }
});
```

Logic defined in `Engine.impl` runs independently for `left` and `right`. Logic in `Plane.impl` can orchestrate them:

```typescript
// Plane.impl
sample({
  clock: scope.masterThrottle,
  target: [scope.left.setRpm, scope.right.setRpm],
});
```
