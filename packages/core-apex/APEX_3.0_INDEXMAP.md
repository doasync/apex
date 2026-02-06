# Apex v3.0 Specification: The `indexMap` Collection & Reactive Query Engine

**Document Status:** FINALIZED  
**Version:** 3.0.0  
**Author:** Apex Architecture Committee  
**Date:** February 2026  
**Subject:** Dynamic Cardinality within the Iron Graph Architecture

---

## 1. Executive Summary

In the **Harvard Architecture** of Apex 3.0, the world is primarily comprised of static, pre-allocated "wires" and "chips" (Models). However, real-world applications require the ability to handle dynamic data sets—lists of tasks, collections of users, or pools of entities—where the number of elements is unknown at boot time.

`define.indexMap` is the architectural solution to this requirement. It provides a high-performance, key-addressable container for 0-to-N instances of a specific Model Blueprint. Isomorphic to the **Rust `indexmap` crate** and **ECS Entity Pools (Bevy)**, it offers the O(1) lookup performance of a Hash Map while maintaining a stable, reactive iteration order.

This document defines the **Collection Controller**, the **Reactive Query Engine (Cursors)**, and the underlying **State Mirroring** technology that ensures "Mass-Data" performance without compromising the **Single Owner** and **High-Z Safety** doctrines.

---

## 2. Core Philosophy & Terminology

To understand `indexMap`, one must adhere to the core tenets of Apex 3.0:

- **Single Owner Doctrine:** The model that defines the `indexMap` is its sole owner. Only the owner can `spawn` or `kill` instances. External consumers interact with the collection through read-only **Views**.
- **Pointer Stability:** The **Instance Shell** for any given ID is created exactly once. Even if the collection is sorted, filtered, or moved, the memory reference (the pointer) to that instance remains identical. This prevents UI "flicker" and unnecessary re-renders.
- **High-Z (High-Impedance) State:** When an instance is removed from the collection, it doesn't just "disappear"—it is physically disconnected from the reactive graph. Its logic Core is evaporated, and its ports enter a Z-state where any interaction triggers a **Runtime Panic**.
- **Harvard Architecture Enforcement:** While the _number_ of instances is dynamic, their _interface_ is static. You cannot add new ports to an instance at runtime; you only populate the pre-defined ports of the Blueprint.

---

## 3. The Isomorphism: Mapping Rust to Apex

The `indexMap` is designed to be familiar to systems engineers, mapping directly to low-level collection semantics.

| Rust `indexmap` Concept | Apex 3.0 Implementation             | Reactive Utility   |
| :---------------------- | :---------------------------------- | :----------------- |
| **`IndexMap<K, V>`**    | `define.indexMap(Blueprint)`        | The Container      |
| **`hash_map` Storage**  | Internal JS `Map<string, Instance>` | O(1) Access        |
| **`vector` Ordering**   | `$keys: Store<string[]>`            | Iteration Order    |
| **`get(&key)`**         | `index.get(id)`                     | Pointer Retrieval  |
| **`get_index(i)`**      | `index.at(i)`                       | Position Retrieval |
| **`drop()`**            | `clearNode(coreNode)`               | RAII Memory Safety |
| **`iter()`**            | `[Symbol.iterator]`                 | Sync/Async Loops   |

---

## 4. Definition API

The `indexMap` is a **Structural Definition**. It is placed directly within the `api` block of a model.

### 4.1 Simple Collection

```typescript
const TodoList = model({
  api: {
    // Defines a collection of TodoItems
    tasks: define.indexMap(TodoItem),
  },
});
```

### 4.2 Integrated Logic

The parent model treats the collection as a first-class citizen of its implementation.

```typescript
const ProjectModel = model({
  api: {
    tasks: define.indexMap(TodoItem),
    $projectTitle: define.store('New Project'),
  },
  setup: ({ api }) => {
    // Wiring the spawn command to a parent event
    sample({
      clock: api.addTaskTriggered,
      fn: (data) => ({ id: data.id, commit: { $text: data.text } }),
      target: api.tasks.spawn,
    });
  },
});
```

---

## 5. The IndexMap Controller (Parent API)

Accessing an `indexMap` property on an instance returns the **IndexMap Controller**. This object manages the lifecycle and provides the "Source of Truth" for the collection.

### 5.1 Storage & Identity Properties

- **`$keys: Store<string[]>`**: The reactive source of truth for the collection's **order**. Any sorting or movement operation updates this store.
- **`$size: Store<number>`**: A derived store representing the total number of active instances.
- **`$items: Store<Instance[]>`**: A derived store that produces an ordered array of the actual **Shells**.
- **`$state: Store<Record<string, Snapshot>>`**: The **State Mirror**. This is a flat, primitive object where every key is an instance ID and every value is a snapshot of that instance's stores. (See Section 7 for Performance details).

### 5.2 Instance Accessors (O(1))

- **`get(id: string): Instance | undefined`**: The fastest way to retrieve a specific instance. Returns the Shell. If the ID is not present, returns `undefined`.
- **`at(index: number): Instance | undefined`**: Returns the instance at the specific numeric position in the current `$keys` order.
- **`has(id: string): boolean`**: Reactive check for instance existence.

### 5.3 Lifecycle Mutators (Single Owner Only)

- **`spawn({ id: string, commit?: Object })`**:
  1. Allocates a new Shell.
  2. Wires `sharedDeps`.
  3. Executes `setup()`.
  4. Triggers units with `commit` values.
  5. Appends the ID to `$keys`.
- **`kill(id: string)`**:
  1. Removes ID from `$keys`.
  2. Triggers the **Evaporation Cycle** (`clearNode`) for the item's Core.
  3. Sets the Shell to **High-Z**.
  4. Removes the instance from the internal Map.
- **`reorder(ids: string[])`**: Directly replaces the `$keys` store. Used for complex drag-and-drop or manual reordering.
- **`clear()`**: Atomic destruction of all instances. Physically equivalent to calling `kill` on all keys simultaneously.

---

## 6. The Query Engine: Cursors (Views)

To prevent the "Spaghetti Graph" where every UI component subscribes to the entire Map, Apex 3.0 introduces **Cursors**. A Cursor is a **Lazy, Chained View** of the collection. It allows you to transform, filter, and sort data reactively without duplicating the underlying instances.

### 6.1 The `.view()` Entry Point

Every `indexMap` controller has a `.view()` method that initiates a new query chain.

```typescript
const activeTasksView = api.tasks
  .view()
  .filter((item) => item.$isDone.map((done) => !done))
  .sort((a, b) => b.$priority - a.$priority);
```

### 6.2 View Chaining & Transformations

- **`filter(fn: (Instance) => boolean | Store<boolean>)`**:
  Produces a new Cursor containing only IDs that satisfy the predicate. The predicate can be a static function or return a reactive Store.
- **`sort(fn: (A, B) => number)`**:
  Produces a new Cursor with a specific order. Note: This does not affect the Parent's `$keys`.
- **`slice(start: number, end?: number)`**:
  Reactive pagination. The view automatically shrinks/grows as the underlying map changes.
- **`take(n: number)` / `skip(n: number)`**: Shorthands for slicing.

### 6.3 Mapping & Extraction

- **`map<T>(fn: (Instance) => T): Store<T[]>`**:
  The most used method for UI. It transforms the active instances into a flat data array.
  _Efficiency Note:_ The engine uses structural comparison to ensure that if only one item changes, only one element in the resulting array is recalculated.

### 6.4 Aggregation & Quantifiers

- **`$size: Store<number>`**: The number of items _currently matching_ the view.
- **`$isEmpty: Store<boolean>`**: Simple existence check.
- **`some(fn: (Instance) => boolean): Store<boolean>`**: Reactive "At least one" check.
- **`every(fn: (Instance) => boolean): Store<boolean>`**: Reactive "All" check.

### 6.5 Set Operations (Logical Composition)

- **`union(other: Cursor): Cursor`**: Combines two views into one, ensuring ID uniqueness.
- **`intersection(other: Cursor): Cursor`**: Returns only items present in both views (useful for complex multi-filter UI).

### 6.6 Cursor Mutation (The Controller Bridge)

- **`update({ props?, state? })`**:
  Iterates over all items currently visible in the Cursor and triggers a batch update.
- **`remove()`**:
  Bulk `kill` operation for all items in the current view.
- **`forEach(fn)`**:
  Triggers an imperative side-effect for every active item in the view.

---

## 7. Performance Architecture: The State Mirror

Handling 10,000+ items reactively in a browser is traditionally expensive due to the overhead of object creation and reactive graph traversal. Apex 3.0 uses the **State Mirror** strategy to ensure O(N) scaling for mass-data operations.

### 7.1 Avoiding "Core Wakeups"

In Apex, a Model has a **Shell** (Static Ports) and a **Core** (Logic).
Filtering a list of 10,000 items by a `$priority` store usually requires looking at 10,000 reactive nodes.

Instead, the `indexMap` Engine:

1.  Maintains a single, flat `$state` store (a "State Mirror").
2.  Whenever an instance's store updates, a low-priority proxy syncs that value to the `$state` mirror: `stateMap[id][storeName] = newValue`.
3.  **Cursors run their logic against the `$state` mirror**, not the individual reactive nodes.
4.  **Result:** Filtering and sorting are performed via **standard JS iteration over a flat object**, making the query engine as fast as a traditional vanilla JS array operation while remaining 100% reactive.

### 7.2 Static Identity Verification

Every Cursor operation operates exclusively on **IDs (Strings)**.

- The `Instance` objects themselves are stored in a private, permanent `Map`.
- A "View" is simply a **`Store<string[]>`**.
- This architecture ensures that if you reorder a list, you are only changing an array of strings. The "heavy" Model Instances are never touched, ensuring total reference stability for the UI.

---

## 8. Lifecycle & Active Defense

Dynamic collections are the primary source of memory leaks and "zombie state" in Javascript applications. Apex 3.0 eliminates these via **RAII (Resource Acquisition Is Initialization)**.

### 8.1 The Kill Signal & Evaporation

When `kill(id)` is triggered:

1.  **Logical Removal:** The ID is immediately removed from `$keys`. The item is now invisible to all new Cursors and standard iterations.
2.  **Physical Destruction:** The engine calls `clearNode(coreNode)`. All `sample`, `combine`, and `watch` calls created inside that instance's `setup` are physically deleted from memory.
3.  **High-Z Transition:** The Shell object's internal `isActive` flag is set to `false`.

### 8.2 The Interceptor (Runtime Borrow Checker)

If a developer holds a stale reference to a Shell (e.g., in a `setTimeout` or a closed-over variable) and tries to call a method:

```typescript
const staleItem = tasks.get('deleted_id');
// ... 5 minutes later ...
staleItem.api.doWork(); // THROWS RuntimePanic: Zombie Access
```

The Proxy guarding the Shell intercepts the call, checks the owner's status, and "panics loud." This prevents the system from entering an inconsistent state where logic runs for non-existent entities.

### 8.3 The UNREACHABLE Symbol

Any store in a disabled instance immediately emits the `UNREACHABLE` symbol.

- Parent `combine` nodes that depend on a dynamic item's state will receive this symbol.
- Because `UNREACHABLE` propagates through the graph, it acts as a "Signal Flood," instantly flushing stale data out of all parent calculations.

### 8.4 RAII: The Drop Waterfall

The `IndexMap Manager` is physically linked to the Parent's lifecycle.

- When a `Parent` instance is disabled, it sends a shutdown signal to the `indexMap`.
- The `indexMap` iterates through all internal instances and calls their `Drop` logic.
- The `indexMap` internal Map and `$keys` store are then cleared.
- **Result:** Zero manual cleanup. If the parent dies, the dynamic children are guaranteed to die synchronously.

---

## 9. Dependency Injection Flow

Items in an `indexMap` follow the **Flattened Injection Strategy** of Apex 3.0.

1.  **Shared Dependencies:** When calling `create(Parent)`, you can provide `sharedDeps`. Any `TodoItem` spawned in the index will automatically "pull" from these shared dependencies if its Blueprint requires them.
2.  **Contextual Linking:** Spawning happens within the Parent's `setup` scope. This ensures that the dynamic children are part of the same Effector `region` and share the same execution `scope` (critical for SSR/fork).

```typescript
// Child Requirement
const Task = model({
  deps: { logger: LoggerModel },
});

// Parent Allocation
const app = create({
  model: ProjectModel,
  sharedDeps: { logger: globalLogger.api }, // Solder once, use for N children
});

// Runtime Spawn
app.tasks.spawn({ id: '1' }); // Automatically receives 'logger'
```

---

## 10. Summary of Controller API (Quick Ref)

| Group         | Property    | Type                | Description           |
| :------------ | :---------- | :------------------ | :-------------------- |
| **Identity**  | `$keys`     | `Store<string[]>`   | Ordered IDs           |
|               | `$items`    | `Store<Instance[]>` | Ordered Shells        |
|               | `$size`     | `Store<number>`     | Count                 |
|               | `$state`    | `Store<Snapshot>`   | All data snapshots    |
| **Access**    | `get(id)`   | `Fn`                | O(1) Instance Pointer |
|               | `at(index)` | `Fn`                | Position Lookup       |
|               | `view()`    | `Fn`                | Start Query Chain     |
| **Lifecycle** | `spawn`     | `Event`             | Create Instance       |
|               | `kill`      | `Event`             | Destroy Instance      |
|               | `reorder`   | `Event`             | Update Order          |
|               | `clear`     | `Event`             | Wipe Collection       |

---

## 11. Conclusion: The Power of IndexMap

`define.indexMap` is the bridge between the static structure of the Iron Graph and the dynamic reality of UI development. By combining:

1.  **Stable Pointers** (Reference Integrity)
2.  **The State Mirror** (O(N) Scaling)
3.  **The Query Engine** (Functional Views)
4.  **RAII Waterfall** (Memory Safety)

Apex 3.0 provides the most robust and performant collection management system ever implemented in a reactive state manager. It empowers developers to build complex, data-heavy applications with the safety of a compiled systems language.
