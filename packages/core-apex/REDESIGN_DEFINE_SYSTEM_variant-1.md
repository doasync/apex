### Executive Summary

The goal of v2.0 is to enforce strict memory safety and deterministic state transitions. We are moving away from bidirectional synchronization of state towards a **Single Owner** model where only the Model itself can mutate its stores. External interaction is strictly limited to **Actions** and **Effects**. Furthermore, we will implement **Identity Sharing** (passing by reference) for bidirectional control flow.

---

### 1. The "Single Owner" State Architecture

The most critical change is the removal of `StoreWritable` from the public API. This aligns the library with Rust’s ownership principles: _Data has one owner, and only that owner can handle the mutation._

#### 1.1. Read-Only Public Interfaces

- **Concept:** When `define.store(initial)` is used, the generated TypeScript type for the public instance will be `Store<T>` (Read-Only). When `define.event<T>()` is used, the generated TypeScript type for the public instance will be `Event<T>` (Listen-Only).
- **Implementation:** The internal factory will still create a standard effector `Store`/`Event`, but the TypeScript will ensure mutation or calling never happens from the outside.
- **Setup Context Privilege:** Inside the `setup` function, the context will expose these units as `StoreWritable<T>` and `EventCallable<T>`. This grants the Model exclusive rights to mutate its own state.

#### 1.2. Mutation via Actions Only

- **Concept:** To change state from the outside, consumers must call an `action`.
- **Flow:** External Consumer → Call `action` → Model listens to `action` in `setup` → Model mutates `store`.
- **Benefit:** All state transitions are centralized within the model's `setup`, making the data flow traceable and deterministic.

---

### 2. Identity-Based Wiring (The "Socket" System)

For units marked with the `'bi'` (bidirectional) direction—specifically `action` and `effect`—we will abandon `sample`'s unit synchronization in favor of **Reference Injection**.

#### 2.1. The Identity Solution

- **Mechanism:** When a Parent Model injects an Action into a Child Model, the factory will **not** create a new Event for the Child. Instead, it will take the reference of the Parent's Event and plug it directly into the Child's memory slot.
- **Result:** The Child and Parent share the **exact same object instance**.
- **Behavior:** The Child and Parent are connected via the same unit reference, providing zero-latency control flow.

#### 2.2. Unidirectional Retention

For `store` (read-only) and `event` (listen-only), we will retain the `sample`-based wiring to ensure strict unidirectional data propagation, preserving the Single Owner principle.

---

### 3. API & Instruction Set Overhaul

We will aggressively prune and rename the `define` API to match the Revised Matrix.

#### 3.1. Removals

- **Remove `define.storeWritable`:** Violates Single Owner principle.
- **Remove `define.val`:** Redundant. Use `define.store()`.
- **Remove `define.array`:** Redundant. Use `define.store<T[]>(...)`.
- **Remove Read-Only `define.effect`:** An effect implies an action. It is inherently bidirectional/callable.
- **Remove `define.derivedStore` and `define.derivedEvent`:** Complexity is unwarranted; all computed data should be generated via `sample` and `combine` inside `setup` and targeted at a standard `define.store`.

#### 3.2. Renames and Redefinitions (The v2.0 Matrix)

| Method            | Kind       | Direction | Public Type        | Setup Type         |
| :---------------- | :--------- | :-------- | :----------------- | :----------------- |
| `define.store()`  | `'store'`  | `'in'`    | `Store<T>`         | `StoreWritable<T>` |
| `define.event()`  | `'event'`  | `'in'`    | `Event<T>`         | `EventCallable<T>` |
| `define.action()` | `'action'` | `'bi'`    | `EventCallable<T>` | `EventCallable<T>` |
| `define.effect()` | `'effect'` | `'bi'`    | `Effect<P,D,F>`    | `Effect<P,D,F>`    |

---

### 4. Implementation Phases

#### Phase 1: Type System Reconstruction

We must rewrite `types.ts` to enforce the "Public vs. Setup" view split and the "Model as Type" mechanism.

1.  **Contextual Resolution:** Update `ResolveUnit<Def, Context>` to enforce the correct Public vs. Setup types for all kinds.
2.  **Model as Type:** Implement the type mapping that allows a model definition in `api` or `deps` to be recursively materialized into the correct effector types (`Materialize<Model>`).
3.  **Strict Deps:** Ensure `deps` definitions resolve to the correct nominal and non-writable types in the `setup` arguments.

#### Phase 2: Descriptor Analysis Update

Update `descriptor.ts` (`analyzeModel`) to recognize the simplified kind strings.

1.  **Memory Layout:** Calculate offsets for the final five unit types.

#### Phase 3: Factory Runtime Logic

Update `factory.ts` to handle the new lifecycle and Identity Linking.

1.  **Allocation:** Create standard units and allocate memory slots.
2.  **Model Materialization:** Implement the runtime logic to identify nested model definitions within `api` and recursively instantiate their units into the parent's memory slot.
3.  **Injection (Identity Logic):**
    - If the target definition is `'action'` or `'effect'`, implement **Identity Sharing** (direct reference assignment).
    - If the target is `'store'` or `'event'`, implement standard `sample`-based unidirectional wiring.
4.  **Setup Execution:** Execute `setup`, providing the correctly typed and materialized `api` and `deps`.

#### Phase 4: Collision & Safety Checks

1.  **Nominal Validation:** At runtime, ensure that an injected unit for a `deps: { Model }` is actually an instance that was generated from the required Model blueprint (via symbolic branding).
2.  **Zombie Protection:** Ensure the Identity-shared units respect the existing zombie protection logic.

### 5. Migration Path

1.  **Deprecation:** Remove `storeWritable`, `val`, `array`, `derivedStore`, `derivedEvent` immediately.
2.  **Codemod Strategy:**
    - `define.eventCallable` → `define.action`
    - `define.effectCallable` → `define.effect`
    - Existing `define.derivedStore`/`Event` usage → Replace with standard `define.store()` and move the logic into the `setup` function using `sample` or `combine`.
