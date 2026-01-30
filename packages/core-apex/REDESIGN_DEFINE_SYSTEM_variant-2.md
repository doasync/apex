Of course. Here is the fully rewritten API specification for **Apex v2.0 based on Variant 2**, meticulously updated to align with our final "Model as Type" paradigm.

The core concepts of "Harvard Architecture" and the "Circuit Board Metaphor" are retained and sharpened, but the API descriptions and examples now reflect the streamlined, trait-less approach.

---

# Effector Model Apex: The Harvard Architecture for Reactive State Systems

The landscape of modern frontend engineering is often characterized by a struggle between the chaotic nature of user interaction and the rigid requirements of software correctness. As applications scale, the "Graph of Solutions"—the web of state, events, and effects—becomes increasingly difficult to trace. Traditional state management often treats data as "Shared Mutable State," a pattern known in systems programming to be the root of data races, "zombie" logic, and untraceable mutations.

**Effector Model Apex (v2.0)** represents a paradigm shift. It abandons the traditional Von Neumann architecture of shared memory in favor of a strict **Harvard Architecture**. By enforcing a physical separation between the **Control Plane** (the model's definition) and the **Data Plane** (the model's instance), and applying principles from Rust’s ownership model and the WebAssembly Component Model, Apex constructs a reactive system that is deterministic, memory-safe, and highly performant.

This documentation serves as a comprehensive analysis of the architecture, merging high-level philosophy with low-level implementation details.

---

## 1. Architectural Foundations

The Effector Model is built upon three non-negotiable pillars: the Harvard Architecture, Single-Owner Ownership, and a Hardware-simulated Lifecycle.

### 1.1 The Harvard Architecture: Definition vs. Instance

In a standard JavaScript application, logic and state are often intertwined. Apex separates these rigorously.

- **The Instruction Set (The Blueprint / ROM):** The `model()` definition acts as Read-Only Memory. It is a static, immutable description of a component's public interface (`api`) and its dependencies (`deps`). This definition undergoes **Ahead-of-Time (AOT) Analysis**. Before a model is ever instantiated, the engine can analyze its public "footprint."
- **The Data Plane (The Instance / RAM):** The instance created by `.use()` is the RAM. In Apex, this is not a tree of objects. It is a **Flat Memory Layout**—a single, fixed-size structure for its public Shell. Every public port (store, action) resides at a pre-calculated, stable memory location.

### 1.2 The "Circuit Board" Metaphor and Ownership

Traditional state managers often rely on "Generic Sync." Apex relies on **Ownership** and **Wiring**.

- **Single Owner Principle:** Every atom of state has exactly one owner: the model that defined it in its `api`. Only that owner's internal **`setup`** function has the authority to mutate that state. External consumers are granted only immutable read access.
- **Identity-Based Linking:** Communication for control flow is achieved by physical connection. When a parent binds its port to a child's `deps`, the factory injects the parent's unit reference directly into the child's memory slot. They share the same "wire."
- **Arbitrated Intent:** A child does not directly modify a parent. A child triggers an `action` on the parent's port. The parent, as the owner, listens to this intent and decides how to mutate its own memory.

---

## 2. The Model Definition: The `define` API and Port Semantics

The `define` API provides the factory functions that act as the "Pins" on a microchip. A model's definition itself serves as its contract, its type, and its blueprint.

### 2.1 The Port Table: Public vs. Private Views

Apex utilizes **Dual-Type Interfaces**: the type of a unit as seen by an external consumer is strictly different from the type seen by the owner inside its `setup` function.

### 2.2 Model as a Contract

In Apex, there is no separate concept of a "trait." The `model` definition itself is the contract.

- **Implementation:** A model can implement another model's contract by nesting it in its `api`. The factory automatically materializes the required units.
  ```typescript
  // ServerFeature "implements" LoggerModel's contract under the `logger` key.
  const ServerFeature = model({
    api: {
      logger: LoggerModel,
    },
  });
  ```
- **Requirement:** A model requires a dependency by using another model's definition as a placeholder in its `deps`.
  ```typescript
  // GameModel requires a dependency that fulfills the LoggerModel contract.
  const GameModel = model({
    deps: {
      logService: LoggerModel,
    },
  });
  ```
  This provides **Nominal Typing**, ensuring that `GameModel` only accepts dependencies that were explicitly derived from `LoggerModel`'s blueprint.

### 2.3 Optional Ports

Apex supports optional dependencies via `define.optional(Model)`. If a parent does not provide a value, the factory injects **No-Op Units** (e.g., an event that never fires). This ensures internal logic never has to check `if (deps.logger)`—the wire is always live, even if it leads nowhere.

---

## 3. Memory Architecture & Performance

The Apex engine is optimized for O(1) access and cache locality.

### 3.1 Dual Memory Model: Static Shells & Ephemeral Cores

Apex utilizes a dual memory model:

1.  **Static Flat Layout (The Public Graph):** The **Shells** (public `api` units) of all publicly declared models are allocated during the application's Boot Phase into a flat, predictable memory structure. This is the application's permanent "PCB."
2.  **Scoped Dynamic Allocation (The Private Implementation):** The **Cores** (internal logic from `setup`) and any private model instances are allocated dynamically when `.enable()` is called. They live within a temporary Effector scope that is dropped on deactivation. This is the ephemeral "bitstream."

### 3.2 Generated Accessors (The "Zero-Proxy" Approach)

To expose this memory as a structured API, Apex does not use standard `Proxy` objects. Instead, AOT analysis generates a custom **Shell** class using `Object.defineProperty` on the prototype for O(1) getter performance.

---

## 4. Lifecycle Logic: "Active Defense"

A critical flaw in many reactive systems is "Zombie Access"—a component reacting to events after being unmounted.

### 4.1 The Active Region Protocol

The model instance's memory is governed by a `LifecycleCtrl`.

- **`setup()`**: Executed only when the model is energized (via `.enable()`). It builds the internal logic graph (the Core).
- **Deactivation (`.disable()`)**: `clearNode()` is called on the region's root. The logic graph is physically severed and evaporated.

### 4.2 The Loud Error Principle

Apex enforces strict interaction rules. If code attempts to interact with a port on a deactivated model instance, the system does not fail silently; it throws a **Runtime Panic** (`⛔ ZOMBIE ACCESS DETECTED`). This forces developers to consciously manage the power state of their modules.

### 4.3 The "Poison the Well" Strategy (`UNREACHABLE`)

When a model is disabled, the system performs a **Teardown Flush**. Every output Store in its Shell is synchronously updated to the `UNREACHABLE` symbol. This "zaps" stale data, ensuring parent components do not process "ghost" states.

---

## 5. Composition: The `setup` Implementation

The `setup` function is the "Linker" entry point. It runs once per activation and is the sole owner of the model's state. It is a private, encapsulated scope.

### 5.1 The Implementation Context

```typescript
setup: ({ api, deps, mounted }) => {
  // api.myStore is now a StoreWritable<T>
  // deps.logService is a fully typed, materialized instance
  // mounted is an event that fires once the Core is bonded to the Shell
};
```

Inside `setup`, a developer can instantiate other models as **private implementation details**. These private instances are not part of the parent's public Shell and are automatically cleaned up when the parent is disabled.

```typescript
const Orchestrator = model({
  setup: () => {
    // 1. Create a private instance. It is invisible to the outside world.
    const server = ServerFeature.use();

    // 2. Link another private instance, using the first as a dependency.
    const game = GameModel.use({
      deps: {
        logService: server.api.logger,
      },
    });

    // 3. Manage the lifecycle of these private components.
    server.enable();
    game.enable();
  },
});
```

---

## 6. Advanced Transactionality: `action()`

(This chapter can be removed or repurposed, as `define.action` now serves the primary role of "Interaction." If a specific transactional helper is needed, it would be a separate utility, not a core definition type.)

---

## 7. Type System and Analysis

### 7.1 HKT (Higher-Kinded Type) & Substitution

Apex allows generic models via `define.type('T')`. A `TypeMapper` performs recursive type substitution during the `.use()` phase, effectively "locking" the generic into a concrete domain (e.g., `User`) and stopping type "bubble-up."

### 7.2 Collision Detection

The factory uses compile-time checks to ensure keys within the `api` (including nested models) do not collide. If a collision is detected, the type system "locks," preventing the application from building.

---

## 8. Evolution and Extension

- **`redefine()`**: Performs a structural override of a model definition, creating a new blueprint from an existing one.
- **`.map()`**: Allows creating a "Projected Shell" (Adapter), transforming the inputs and outputs of an _instance_ (e.g., `number` to `string`) without modifying the original model's Core logic.

---

## 9. Summary

Effector Model Apex is a rigid architectural compiler for frontend state.

- **Safety** comes from the Harvard Architecture and Loud Error protection.
- **Predictability** comes from the Single Owner principle and Identity-Based Linking.
- **Performance** comes from the dual memory model and lazy Core construction.

It provides a "Pit of Success," where the most performant and maintainable way to write code is also the only way that runs safely.
