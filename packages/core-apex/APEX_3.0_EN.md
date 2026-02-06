# Apex v3.0 Architecture Specification: The System Isomorphism

**Status:** APPROVED
**Date:** Feb 2026
**Version:** 3.0.0
**Context:** Theoretical Foundation, Comparative Architecture & Roadmap

---

## Executive Summary

Apex v3.0 is not merely a reactive state management library; it is an architectural framework that is **isomorphic** to the type system and memory model of the **Rust programming language** and the **Entity Component System (ECS)** patterns found in modern game engines like **Bevy**.

The fundamental philosophy relies on the strict separation of **Schema** (Data/Structure) and **Logic** (Behavior/Implementation). By mapping Rust's Traits, Impls, and Enums—alongside Bevy's Bundles and Systems—to Apex's Blueprints, Setups, and Mode Groups, we achieve a frontend architecture that guarantees type safety, resource exclusivity, and the total elimination of "Zombie Logic."

---

## 1. The Trait System (Open Sum Types)

In Rust, the philosophy is defined as: **Data (Struct) is separate from Behavior (Impl).**
In Apex v3.0, this is mirrored as: **Schema (Blueprint `api`) is separate from Logic (`setup`).**

### 1.1 Blueprint as Definition (The Trait)

In Rust, a `trait` defines a contract of capability without implementation. In Apex, a Model used as a type defines a contract of input/output ports.

**Rust:**

```rust
// Describes signature only. No logic.
trait Logger {
    fn log(&self, msg: String);
}
```

**Apex v3.0:**

```typescript
// Describes ports only. No logic.
const LoggerTrait = model({
  api: {
    log: define.action<string>(),
  },
});
```

### 1.2 Setup as Implementation (The `impl` Block)

Rust forbids placing logic inside the struct definition; it requires a separate `impl` block. Apex enforces the same pattern: logic is forbidden in the `api` definition and resides exclusively in `setup`.

**Rust:**

```rust
struct ServerFeature;

// We "glue" behavior to the structure
impl Logger for ServerFeature {
    fn log(&self, msg: String) {
        println!("Server log: {}", msg);
    }
}
```

**Apex v3.0:**

```typescript
const ServerFeature = model({
  // Declaration: "I contain an implementation of LoggerTrait"
  api: {
    logger: LoggerTrait,
  },
  // The 'impl' block
  setup: ({ api }) => {
    // We "glue" behavior to the ports
    api.logger.log.watch((msg) => {
      console.log(`Server log: ${msg}`);
    });
  },
});
```

> **Architectural Note:** In Apex, the `log` Action is merely a trigger. The actual behavior is defined declaratively in `setup`. This allows the implementation to change without altering the public interface (Contract).

### 1.3 Dependency Injection as Trait Bounds

Rust uses Trait Bounds to enforce that a generic type meets a specific contract. Apex uses Nominal Typing in the `deps` configuration to achieve the same result.

**Rust:**

```rust
// Accepts any type T, provided it implements Logger
fn run_game<T: Logger>(dependency: T) {
    dependency.log("Start");
}
```

**Apex v3.0:**

```typescript
const GameModel = model({
  deps: {
    // Accepts any model, provided it was created from LoggerTrait
    logger: LoggerTrait,
  },
  setup: ({ deps }) => {
    // deps.logger is guaranteed to have the log method
    deps.logger.log('Start');
  },
});
```

**Nominal Safety:** If a developer attempts to pass a `FakeLogger` model that has the exact same API structure but does not carry the unique brand of `LoggerTrait`, the system will reject it. This mirrors Rust's strict nominal typing.

### 1.4 Dynamic Dispatch and Liskov Substitution

Just as Rust allows swapping implementations (`ConsoleLogger` vs `FileLogger`) at runtime, Apex allows injecting different model implementations into the same dependency slot.

```typescript
// Implementation 1: Console
const ConsoleLogger = model({
  api: { port: LoggerTrait },
  setup: ({ api }) => api.port.log.watch(console.log),
});

// Implementation 2: Network
const RemoteLogger = model({
  api: { port: LoggerTrait },
  setup: ({ api }) => sample({ clock: api.port.log, target: sendRequestFx }),
});

// Usage via Liskov Substitution
const app1 = create({ model: GameModel, deps: { logger: create(ConsoleLogger).port } });
const app2 = create({ model: GameModel, deps: { logger: create(RemoteLogger).port } });
```

### 1.5 Composition vs. Inheritance (The "Field" Approach)

While Rust says "Struct **is a** Logger", Apex says "Model **has a** Logger port."
This deviation favors **Composition** (similar to the Entity Component System pattern used in Rust GameDev, e.g., Bevy) over strict inheritance.

**Advantages:**

1.  **Namespace Safety:** Eliminates naming collisions.
2.  **Multi-Implementation:** A single model can implement the same trait multiple times for different contexts (e.g., `render2d` and `render3d`), solving the "Diamond Problem."

---

## 2. The Enum System (Closed Sum Types)

The combination of Open Sums (Traits) and Closed Sums (Enums) forms a complete Algebraic Data Type (ADT) system. Apex v3.0 implements Closed Sums via **Modes**.

### 2.1 Enums as Discriminated Unions

In Rust, an `enum` represents a type that can be one of several variants, where each variant holds its own unique data.

**Rust:**

```rust
enum Document {
    Passport { series: String, number: i32 }, // Variant 1: Unique Data
    IdCard { chip_id: String },               // Variant 2: Unique Data
    None,                                     // Variant 3: Empty
}
```

**Apex v3.0:**

```typescript
// Definition via define.enum
const DocumentEnum = define.enum('None', {
  // Variant 1: Full Model with its own store
  Passport: PassportModel,
  // Variant 2: Different Model
  IdCard: IdCardModel,
  // Variant 3: Empty Model
  None: EmptyModel,
});
```

### 2.2 Shared State via Dependency Injection

Enums often require access to shared parent data (Product Type) while maintaining their variant data (Sum Type). Apex handles this via Dependency Injection during instantiation.

```typescript
const UserFeature = model({
  api: {
    $id: define.store(0), // Shared State
    doc: DocumentEnum, // Variant State
  },
  setup: ({ api }) => {
    // Instantiate Enum and inject shared state into all variants
    create({
      modes: DocumentEnum,
      deps: { userId: api.$id },
    });
  },
});
```

---

## 3. Memory Model & Safety

### 3.1 Move Semantics and Drop (The Switchboard)

In Rust, changing an enum variant triggers the **Destructor (`drop`)** of the previous variant, freeing its memory. Apex mirrors this resource exclusivity.

**Rust:**

```rust
let mut doc = Document::Passport { ... };
// 1. Passport data is destroyed (Drop)
// 2. IdCard data is allocated
doc = Document::IdCard { chip_id: "123" };
```

**Apex v3.0:**

```typescript
const doc = create({ modes: DocumentEnum });
// 1. Passport logic is destroyed (clearNode). Stores reset.
// 2. IdCard logic is created (setup runs).
doc.__.set('IdCard');
```

This ensures **Logical Exclusivity**. CPU cycles and memory are never consumed by inactive variants.

### 3.2 Exhaustive Matching and Active Defense

Rust relies on compile-time exhaustive matching. Apex v3.0 enforces safety via **Active Defense (Runtime Panic)**.

**Rust:**

```rust
match doc {
    Document::Passport { ... } => ...,
    // Accessing IdCard fields here would cause a compile error
}
```

**Apex v3.0:**

```typescript
// Scenario: Active mode is 'IdCard'

// Attempt 1: Accessing dead variant.
// Result: Throws Runtime Panic ("Zombie State Access").
doc.Passport.api.series.getState();

// Attempt 2: Safe access via match helper.
match(doc, {
   Passport: (api) => console.log(api.series), // Skipped safely
   IdCard: (api) => ...,                       // Executed
});
```

---

## 4. The ECS Isomorphism (Bevy Architecture)

While OOP relies on inheritance ("Object has data and methods"), and React relies on trees ("Component is a function"), **ECS (Entity Component System)** declares: **"The World is a flat table of data, processed by functions."**

Apex v3.0 implicitly implements a **Static Archetypal ECS**. This architectural isomorphism explains its performance characteristics and scalability.

### 4.1 Concept: Bundles (Archetypes)

In Bevy (Rust ECS), components are rarely added individually; they are added as **Bundles** (named sets of components).

- **Bevy:** `PlayerBundle = Transform + Mesh + RigidBody`.
- **Apex:** A Model that aggregates other primitive models in its `api` is a **Bundle**.

```typescript
// --- Components (Pure Data / Dumb Models) ---
const Transform = model({ api: { $x: define.store(0), $y: define.store(0) } });
const Health = model({ api: { $hp: define.store(100) } });

// --- Bundle (Aggregation) ---
const PlayerBundle = model({
  api: {
    pos: Transform,
    hp: Health,
  },
});
```

### 4.2 Concept: Systems (Separated Logic)

In ECS, data components have no methods. Logic lives in **Systems**.

- **Bevy:** `fn movement_system(query: Query<(&mut Transform, &Velocity)>)`
- **Apex:** The `setup` function is the **System**. It queries the `api` (components) and wires them together.

**"Behavior as a Component":**
Instead of writing movement logic inside `Player`, Apex encourages extracting it into a `PhysicsSystem` model that accepts `Transform` as a dependency.

```typescript
const PhysicsSystem = model({
  deps: {
    target: Transform, // Query: "I need something with coordinates"
  },
  setup: ({ deps }) => {
    // Logic lives here. Transform knows nothing about physics.
    setInterval(() => deps.target.$x.map((x) => x + 1), 1000);
  },
});
```

This enables extreme flexibility: `physics.__.disable()` freezes the entity, but the data (`$x`) remains.

### 4.3 Concept: Resources (Global Singletons)

In Bevy, unique global data (Time, Assets) are called **Resources**.

- **Apex:** Shared dependencies passed via `deps` from the root down to leaves act as ECS Resources.

### 4.4 Concept: Change Detection & Plugins

- **Change Detection:** ECS optimizes by running systems only when data changes. Apex's **Active Defense** (High-Z State) implements this by physically removing inactive components from the reactive graph.
- **Plugins:** Bevy apps are collections of plugins. Apex apps are compositions of Features in the `api` object.

### 4.5 Conclusion: Static Archetypal ECS

Apex v3.0 is a **Static Archetypal ECS**.

- **Static:** The schema is known at compile time (unlike dynamic game engines).
- **Archetypal:** Each Model Definition represents a unique combination of components.
- **Composition over Inheritance:** `class Player extends User` is replaced by `Player = { user: User }`.

---

## 5. The Grand Unification (Mapping)

The table below defines the formal isomorphism between the systems.

| Concept           | Rust Implementation      | Apex v3.0 Implementation  | ECS (Bevy) Analog          |
| :---------------- | :----------------------- | :------------------------ | :------------------------- |
| **Interface**     | `trait` definition       | `Model Blueprint`         | Component Type             |
| **Impl**          | `impl Trait for Struct`  | `setup()` function        | System                     |
| **Constraints**   | `fn foo<T: Trait>(x: T)` | `deps: { x: TraitModel }` | Query Filter               |
| **Variant Types** | `enum` (Closed Sum)      | `define.enum`             | State States               |
| **Aggregation**   | `struct` fields          | `api` properties          | Bundle / Archetype         |
| **Exclusivity**   | Single variant owns data | Single Core is active     | System Sets (Run Criteria) |
| **Destructors**   | `drop()`                 | `clearNode()`             | Despawn                    |
| **Safety**        | Compiler Checks          | Runtime Panics            | Archetype Invariants       |

---

## 6. Future Roadmap & Extensions

Apex v3.0 is functionally Turing-complete for state management. However, to scale to enterprise levels and complex UI patterns, the architecture will be extended in four key directions ("The Standard Library").

### 6.1 Dynamic Collections (Vec\<T>)

Currently, Apex excels at static hierarchies. Handling lists of thousands of complex items requires a dynamic factory.

- **Problem:** Manual composition of lists (`item1`, `item2`) is impossible for dynamic data.
- **Solution:** `define.list` (Dynamic Entities).
  ```typescript
  const TodoList = model({
    api: {
      items: define.list(TodoItem, { key: 'id' }),
      add: define.action<string>(),
    },
    setup: ({ api }) => {
      sample({ clock: api.add, target: api.items.spawn }); // Spawning entities
    },
  });
  ```

### 6.2 Capabilities (Context / Environment)

To avoid "Prop Drilling" in `deps` through deep hierarchies (e.g., passing `Logger` down 10 levels).

- **Solution:** **Ambient Capabilities**. Similar to React Context or Rust's thread-local storage, but type-safe.
  ```typescript
  const LogCap = define.capability(LoggerModel);
  // Provider at root, Consumer at leaf:
  const logger = useCapability(LogCap);
  ```

### 6.3 Middleware (Factory Traits)

Inspired by the **Tower** ecosystem in Rust, this allows wrapping models with cross-cutting concerns (Telemetry, Logging, Timeouts) without modifying the model itself.

- **Solution:** Factory Middleware hooks.
  ```typescript
  create(AppModel, { middleware: [telemetryLayer] });
  ```

### 6.4 Introspection (The Iron Graph Visualizer)

Since Apex creates a static "circuit board" (The Iron Graph), we can export this structure.

- **Solution:** Generate visual schematics (like FPGA CAD or Unreal Blueprints) from the running instance. Developers will see the wiring between ports, not just the current state values.

---

## 7. Conclusion

Apex v3.0 represents a paradigm shift from "Scripting Logic" to **"Engineering Systems."**

By rigorously adopting the memory models of Rust and the architectural patterns of ECS, it provides a frontend environment where:

1.  **Dangling Pointers** are impossible (via Nominal Deps).
2.  **Zombie Logic** is impossible (via Active Defense & High-Z).
3.  **Spaghetti Code** is impossible (via Strict Port/Logic Separation).

It is **"Rust for UI Logic."**
