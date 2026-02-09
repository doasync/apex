This is a seminal moment for **Effector Model Apex**. We are moving from a reactive utility to a rigorous **Component-Based State Model**, drawing from low-level systems engineering (Rust), hardware description (FPGA), and modern sandboxing (WASM Component Model).

Below is the **Comprehensive Table of Contents** for the Apex v3.0 Architecture Specification. This document will serve as both a technical manifesto and an exhaustive implementation guide.

---

# Apex v3.0 Architecture Specification: The Iron Graph

**Sub-title:** _Rigorous State Ownership, Identity-Based Linking, and Hardware-Level Safety in Effector._

## Table of Contents

### 1. The Manifesto: From Scripts to Systems

- 1.1. The "Single Ownership" Doctrine (The Rust Philosophy).
- 1.2. Why Effector Needs Boundaries: The Death of Global Spaghetti.
- 1.3. Deterministic Life Cycles: The "Loud Error" Principle.
- 1.4. Performance as a Functional Requirement: The High-Z State.

### 2. Theoretical Foundations: ADTs and ECS Isomorphism

- 2.1. Isomorphism to Rust Algebraic Data Types (ADTs).
- 2.2. Isomorphism to Entity Component System (ECS, e.g., Bevy).
- 2.3. The WASM Component Model Influence: Shared-Nothing & Canonical ABIs.
- 2.4. FPGA Analogy: IO Pads (Shell) vs. Configurable Logic (Core/Bitstream).

### 3. Anatomical Breakdown: Shell and Core

- 3.1. The **Shell (The Public Interface)**: The Static, Public Contract.
- 3.2. The **Core (The Private Implementation)**: The Ephemeral, Dynamic Logic.
- 3.3. Port Typology: Observations, Signals, Interactions, and Operations.
- 3.4. Identity-Based Linking: Passing by Reference, Not by Sync.

### 4. The Unified Lifecycle: Allocation, Linking, and Power-Up

- 4.1. **Phase 1: Boot/Allocation.** Static Allocation of the Public Graph.
- 4.2. **Phase 2: Instantiation & Linking (`create()`).** Dynamic Allocation of the Core.
- 4.3. **Phase 3: Activation (`.enable()`).** Energizing the Circuit.
- 4.4. **Phase 4: Deactivation (`.disable()`).** RAII and Logic Evaporation.

### 5. Dependency Orchestration: Models as Contracts

- 5.1. Structuring `deps` and `api`: A Model as Its Own Type.
- 5.2. The Linking Chain: Passing Materialized Ports Through the Hierarchy.
- 5.3. The Dependency Activation Contract (DAC): Verifying Voltage Before Impl.
- 5.4. Orchestrator vs. Consumer: Who Owns the Power Button?

### 6. The Type Engine: Generic Magic and Inferred Structures

- 6.1. String Markers (`define.type`) and the `ApplyReplacement` Recursion.
- 6.2. Inferred Models: Type Inference within `impl`.
- 6.3. Stopping the Bubble-up: How Codata Isolates Type Pollution.
- 6.4. Handling Complex Generics: Higher-Higher Kinded Types (H-HKT) in TypeScript.

### 7. Advanced Composition: Adapters and Functors

- 7.1. Model Adapters (`.map()`): The "Plug-and-Play" Interface Conversion.
- 7.2. Transformation of Inputs vs. Outputs (Prepend vs. Combine).
- 7.3. Mapping Models on the Definition Level (Static Adapters).
- 7.4. Functor Mapping as a showcase for complex factory logic.

### 8. Logical Isolation: Modes and Sum Types

- 8.1. Closed Sums: Unions as Hardware Rotary Switches.
- 8.2. Ownership Move: Automated `disable()` during mode switching.
- 8.3. Cross-Mode Shared State: Bridging data through the Parent's closure.
- 8.4. Pattern Matching the Active Core: Guards and Disjoint API access.

### 9. Safety and Active Defense Mechanisms

- 9.1. The **Runtime Borrow Checker**: Throws on Stale Borrows and Inactive access.
- 9.2. **UNREACHABLE** Semantics: Using symbols to flush zombie state.
- 9.3. Preventing Graph Poisoning: Mandatory Filters and Gated Nodes.

### 10. Memory and Runtime Internals

- 10.1. The Dual Memory Model: Static Shells and Ephemeral Cores.
- 10.2. Linearized Waterfall Init: Solving Stack Overflow via Task Queuing.
- 10.3. Integration with Effector `fork()`: Scoping the Shell Proxy.
- 10.4. The Identity Registry: Deduplication of References.

### 11. Practical Implementation & Patterns

- 11.1. The Heavy Visualization Model (Efficiency through Evaporation).
- 11.2. The Concurrent Billing Workflow (Safety through Mutual Exclusivity).
- 11.3. Hierarchical Permissions: Passing Ports, Not Power.

### 12. Migration Guide and Road Map

- 12.1. From Apex v2 to Apex v3: The Structural Shift.
- 12.2. Standardizing the Naming Convention.
- 12.3. The Roadmap: Implementation phases and the MVP for the Effector Committee.

---

# Chapter 1. The Manifesto: From Scripts to Systems

The state of modern frontend engineering is at a crossroads. As applications transition from simple interfaces to complex distributed systems running in the browser, the traditional paradigms of reactive state management are reaching their breaking points. Specifically, **Effector**, while powerful and conceptually elegant, offers a "flat world" where every unit is globally accessible and every connection is permanent.

Apex v3.0, codenamed **"The Iron Graph,"** is not just a library; it is a structural intervention. It transforms the reactive graph from a sprawling, unorganized web of "scripts" into a disciplined assembly of **Encapsulated Components**.

### 1.1. The "Single Ownership" Doctrine (The Rust Philosophy)

The most dangerous feature of a shared-state system is **promiscuous mutation**. In vanilla state management, a writable store can be updated from any part of the application. While convenient for prototypes, this becomes an architectural poison in large-scale systems.

Apex v3.0 enforces a strict **Single Ownership** doctrine, heavily inspired by the Rust programming language. In our model, **Data has one owner, and only that owner holds the right to mutate it.**

- **The Private Scepter:** When a model defines a store in its `api`, that store is visible to the rest of the application strictly as a read-only `Store<T>`. The ability to write—to change the state—is restricted to that model’s internal `impl` function.
- **Requesting Change:** If an external feature wishes to modify another model's state, it must invoke an **Action**. The owning model then chooses, based on its internal logic, whether and how to respond.

This creates an inherent **Abstraction Barrier**. We move away from "Shared Memory" toward "Message Passing." The state is no longer a public variable; it is a private reality protected by an interface.

### 1.2. Why Effector Needs Boundaries: The Death of Global Spaghetti

Effector operates on the principle of a "Global Graph." While this ensures high performance, it lacks **spatial and logical boundaries**. In a large project, the graph becomes "Spaghetti Logic," where a minor event might trigger massive, unintended recalculations in a core module.

Apex v3.0 introduces **Encapsulated Composition**. By treating a model as an FPGA-like chip, we create clear boundaries.

- **Logic Isolation:** The internal nodes and private model instances created inside `impl` do not exist until the model is powered up, and they are destroyed when it is disposed.
- **The End of Flat-Earth State:** Every model acts as a "Cell" with its own nucleus (the Core) and its own membrane (the Shell). Signals only pass through designated Ports (`deps` and `api`). This ensures a bug in one component cannot "leak" into another unless they are explicitly wired together.

### 1.3. Deterministic Life Cycles: The "Loud Error" Principle

In the evolution of Apex, we faced a choice: should an inactive model silently ignore signals, or should it crash? The "soft" approach leads to "Silent Failures," where an application seems to run, but data stops flowing, leaving a nightmare to debug.

Apex v3.0 adopts the **"Loud Error" Principle.**

The design of Apex v3.0 is **"Assert Early, Assert Loud."** If a developer attempts to interact with a model that has not been enabled, **the system throws an exception immediately.** We do not provide the safety of a "soft landing." Instead, we provide the safety of **total predictability**.

### 1.4. Performance as a Functional Requirement: The High-Z State

In electronics, a pin can be in a "High Impedance" (High-Z) state—effectively disconnected from the circuit. Apex v3.0 brings this concept to the state graph through **Static Allocation but Dynamic Activation.**

- **Static Shells:** The memory for the **public** API units (the Shell) is allocated once when the application boots. This ensures every pointer is stable.
- **Lazy Core:** The actual graph of logic and private sub-models (the Core) is only constructed inside `impl` when the model is "powered up."
- **Power Optimization:** When a feature is disabled, Apex performs an automated memory sweep of its local graph (`clearNode`). The units return to a "Cold" or "Unreachable" state. This allows for applications with thousands of features to exist in memory with **near-zero CPU overhead** for dormant branches.

---

# Chapter 2. Theoretical Foundations: ADTs and ECS Isomorphism

The architecture of Apex v3.0 is rooted in formal computer science and hardware engineering. To build a system as rigorous as "The Iron Graph," we must look beyond typical web development paradigms.

### 2.1. Isomorphism to Rust Algebraic Data Types (ADTs)

In Apex v3.0 there is the distinction between **Data** and **Codata**.

**Codata** is the mathematical dual, defined by how it is **observed**—through its **Destructors**.

- **Constructors (The Constructor Side):** In Apex, this is the `impl` phase. Here, we care about the "ingredients"—the injected dependencies and initialization logic.
- **Destructors (The Observation Side):** In Apex, this is the `api`. An external feature does not deconstruct a model's internals; it performs an observation by reading a Store or triggering an Action.

**The Structural Benefit:** In ADTs, types can "bubble up" through a component tree. Codata kills this effect. Once a model is constructed, it is manipulated strictly through its interface of destructors. The parent doesn't need to know _how_ the child was built, only _what observations_ it supports, managing type complexity.

Also in Apex v3.0 there is the distinction between **Product Types** (structs) and **Sum Types** (enums/unions).

- **Product Types (Composition):** Implemented by defining nested models directly in the `api` block. A model is a Product Type of all its components.
- **Sum Types (Exclusivity):** Implemented via `define.union`. This creates a mutually exclusive set of model variants, ensuring the system can only exist in one of the defined states.

**The Structural Benefit:** This dualism eliminates the "type bubble-up" effect. Once a model is constructed, it is manipulated strictly through its interface of destructors (Codata), managing type complexity.

### 2.2. Isomorphism to Entity Component System (ECS, e.g., Bevy)

1.  **Consumer Polarity (Imports/`deps`):** The model demands specific behaviors from the environment.
2.  **Provider Polarity (Exports/`api`):** The model offers observations and interaction points.
3.  **Bidirectional Polarity:** `action` and `effect` are treated as identity-shared units—"sockets" where two components meet to facilitate a control flow.

Apex v3.0 is a **Static Archetypal ECS**.

- **Components:** Primitive models with only `define.store`s (pure data).
- **Bundles/Archetypes:** Composite models whose `api` is composed of other Model Blueprints.
- **Systems:** The `impl` function is the **System**, which queries its components (`api` and `deps`) and wires them together with reactive logic.

### 2.3. The WASM Component Model Influence: Shared-Nothing & Canonical ABIs

The **WASM Component Model** is a key influence. It moves from "shared memory" to a "Shared-Nothing" architecture where components are isolated and communicate through defined interfaces.

- **Isolation (Sandbox):** In Apex, every model's `impl` function is a sandbox. It cannot reach into another’s local logic.
- **The Linking Phase:** In Apex, the parent's `impl` acts as the **Linker**. When you call `create(Child)`, you are performing a manual linking operation—plugging the exports of one component into the imports of another.
- **Canonical ABI:** Our "ABI" consists of Effector Units, allowing for near-zero-cost calls between isolated models.

### 2.4. FPGA Analogy: IO Pads (Shell) vs. Configurable Logic (Core/Bitstream)

We use the analogy of a **Field-Programmable Gate Array (FPGA)**.

**1. IO Pads (The Shell):** An FPGA's physical pins (IO Pads) exist whether it's powered on or off. In Apex, the **Shell** consists of the stable, public `api` units allocated at boot-time. They provide a static reference for the rest of the application to connect to.

**2. Bitstream (The `impl` function):** An FPGA is "dead" until a **Bitstream** configures its internal logic. In Apex, calling `.enable()` is like loading the Bitstream. The `impl` function runs, creating the internal Effector nodes (the Core).

**3. The Power Cycle:** When power is cut (`.disable()`), an FPGA's internal configuration vanishes. The IO Pads remain but are inert (High-Z state). In Apex, this is our `clearNode` operation on the Core. We maintain the structural Shell but "evaporate" the logic and state.

---

# Chapter 3. Anatomical Breakdown: Shell and Core

In Apex v3.0, a model is a dual-layered construct: the **Shell**—the persistent, public interface—and the **Core**—the ephemeral, private implementation.

### 3.1. The Shell (The Public Interface): The Static, Public Contract

The **Shell** is the "physical chassis" of the model, representing its external, public-facing contract.

#### The Public Contract (`api`)

A model's public configuration (`api`) serves as the blueprint for its Shell. At application boot, Apex performs a static scan of this public graph. For every unit, feature, or mode declared in **`api`**, a **Stable Port Registry** (the Shell) is allocated in memory. `deps` are internal.

#### Stability and Performance

The defining characteristic of the Shell is its **Permanence**. Once created, its references are immutable.

- **Static Reference Stability:** When another model connects to this model's `api`, it is "soldering" a connection to a stable memory location. Because the Shell never dies, these connections never break, even when the model's internal logic is powered down.
- **Solving Circular Dependencies:** By creating static "stubs" for all public interfaces first, we can safely wire models that depend on each other without causing initialization loops.

### 3.2. The Core (The Private Implementation): The Ephemeral, Dynamic Logic

If the Shell is the hardware chassis, the **Core** is the "bitstream"—the software that gives the machine its purpose.

#### Birth Inside `impl()`

The Core is born inside the `impl()` function, which is triggered only when the model is explicitly powered on. The Core is where all internal logic and **private implementation details** reside.

- **Ephemeral Instances:** A model can instantiate other models locally within its `impl` function via `create()`. These instances are **private** and **ephemeral**. They are not part of the parent's public Shell and are invisible to the outside world.
- **Local Scope and Isolation:** Every unit and local model instance created inside `impl()` belongs to a temporary, local scope. This ensures **Perfect Encapsulation**.

#### Evaporation on Deactivation

When the model is disabled, its Core is **Atomically Evaporated**. All local units and model instances created within `impl` vanish, their memory is reclaimed, and the parent's Shell returns to its "Cold" state.

### 3.3. Port Typology: Observations, Signals, Interactions, and Operations

- **Stores (`define.store`) — Observations:** The model’s read-only data exports.
- **Events (`define.event`) — Signals:** Outward-flowing, unidirectional notifications.
- **Actions (`define.action`) — Interactions:** The primary points of external control, acting as bidirectional sockets.
- **Effects (`define.effect`) — Operations:** Async side-effects, also treated as shared sockets.

### 3.4. Identity-Based Linking: Passing by Reference, Not by Sync

In the Iron Graph, units use **Identity Sharing**. When a parent model injects a dependency into a child's `deps`, it passes the physical pointer (reference) of its own unit. This provides a zero-overhead, truly bidirectional connection with no "one-tick lag."

---

# Chapter 4. The Unified Lifecycle: Allocation, Linking, and Power-Up

The lifecycle of an Apex v3.0 model is a strict, multi-stage progression. By decoupling **Interface Allocation** from **Logic Instantiation**, we achieve total predictability.

### 4.1. Phase 1: Boot/Allocation (PCB Layout)

When the root of an Apex application is initialized, the system enters the **Boot Phase**. Apex performs a "static crawl" of the entire **public configuration tree** (all public nested models and unions declared in **`api`**). During this phase, the **Shell** for every publicly declared component is allocated. At the end of Phase 1, you have a complete "Skeleton" of the application's public interfaces. The system is **Cold**.

### 4.2. Phase 2: Instantiation & Linking (`create()`) (The Soldering Phase)

This phase occurs dynamically within the `impl()` function of a parent model. It is the moment of **Intentional Wiring** by creating instances of other models. When a parent calls `create({ model, deps })`, it is not just linking—it is **instantiating the Core** of the child.

- **Requirement Fulfillment:** `create()` demands that the parent provide exactly the dependencies the child's config requires.
- **Identity Injection:** This is where **Identity Sharing** happens. The parent plugs its own ports into the child's input slots.

The result is a materialized instance. If created inside `impl`, it is **private** and its lifecycle is tied to its parent's Core.

### 4.3. Phase 3: Activation (`.enable()`) (Powering Up)

Activation is the transition from **Static Reference** to **Dynamic Execution**, triggered by calling `.enable()` on an instance.

1.  **DAC Violation Check:** Apex verifies that all dependencies are themselves active.
2.  **JIT `impl` Execution:** The model’s `impl()` function is executed.
3.  **Core Birth:** Inside `impl()`, the internal logic graph and any private sub-models are created on the fly.
4.  **Internal Bonding:** The newly created Core logic is bonded to the stable Shell ports.
    The machine is now **Hot**.

### 4.4. Phase 4: Deactivation (`.disable()`) (The High-Z State)

When a model instance is no longer needed, it is **Disabled**.

- **`clearNode`:** Apex calls `clearNode` on the entire scope created during the `impl()` phase. The logic chains and any private model instances created within simply vanish.
- **RAII:** This cascade ensures that disabling a parent automatically and recursively disables and cleans up all its private children, preventing **Zombie State**.

---

# Chapter 5. Dependency Orchestration: Models as Contracts

In Apex v3.0, we abandon traditional "imports" for **Contract-Based Orchestration**. A model's definition itself serves as its own type, its own interface, and its own behavioral contract.

### 5.1. Structuring `deps` and `api`: A Model as Its Own Type

A model's configuration is its identity. The `model` definition itself acts as the contract.

- **Implementation:** A model "implements" another model's contract by including it as a nested field in its **`api`**. The factory automatically "materializes" the required units.
  ```typescript
  // ServerFeature "implements" LoggerModel's contract under the `logger` key.
  const ServerFeature = model({
    api: {
      logger: LoggerModel, // Unified Structural Definition
      status: define.store('idle'),
    },
    impl: ({ api }) => {
      /* ...logger is now live... */
    },
  });
  ```
- **Requirement:** A model requires a dependency by using another model's definition as a placeholder in its `deps`.
  ```typescript
  // GameModel requires any dependency that fulfills the LoggerModel contract.
  const GameModel = model({
    deps: {
      logService: LoggerModel,
    },
  });
  ```
  This paradigm provides **Nominal Typing**: `GameModel` will only accept dependencies created from `LoggerModel`'s blueprint, preventing accidental structural matches.

### 5.2. The Linking Chain: Passing Materialized Ports Through the Hierarchy

The `create()` method is the **Linking Hub**. The result of `create()` is a materialized instance whose ports can be passed down into the `deps` of other children. This occurs within the private Core of an orchestrator model (`impl` function):

```typescript
const Orchestrator = model({
  impl: () => {
    // 1. Create a private instance of the server.
    const server = create(ServerFeature);

    // 2. Link the game, passing the server's materialized logger port
    //    to fulfill the game's dependency contract.
    const game = create({
      model: GameModel,
      deps: {
        logService: server.logger,
      },
    });
  },
});
```

The orchestrator does not need to declare `ServerFeature` or `GameModel` in its public config. They are **private implementation details**.

### 5.3. The Dependency Activation Contract (DAC)

When `.enable()` is called, Apex verifies the `isActive` status of all dependencies. If even one is inactive, Apex **throws a DAC Violation error**, refusing to execute `impl()`. This ensures runtime consistency and guarantees that if logic is running, its environment is energized.

### 5.4. Orchestrator vs. Consumer: Who Owns the Power Button?

When a model calls `create(Child)`, it becomes the **Orchestrator**. It receives the instance which includes the "Power Buttons": `.enable()`, and `.disable()`. Only the Orchestrator has the right to manage the lifecycle of its private children. When it passes a dependency to another child, it should only pass the **API Ports**, not the entire instance, enforcing a uni-directional lifecycle management hierarchy.

---

# Chapter 6. The Type Engine: Generic Magic and Inferred Structures

Apex v3.0 provides industrial-grade polymorphism with near-zero friction.

### 6.1. String Markers (`define.type`) and the `ApplyReplacement` Recursion

Instead of relying on standard function-level generics, Apex uses `define.type('T')` to create a **Type Marker**—a nominal symbolic identity that lives within a unit definition, creating "variable holes." A sophisticated recursive utility, `ApplyReplacement`, acts as a "type-level transpiler," walking the model's structure and swapping these markers for concrete types during specialization (`create()` or `.map()`).

### 6.2. Inferred Models: Type Inference within `impl`

Apex solves the "Dual-Maintenance" problem (updating logic and interfaces separately) via **Hierarchical Inference**. The type engine infers the materialized types of all dependencies and API units, providing them as fully-typed arguments to the `impl` function. The code is the source of truth for the type. If you change a dependency, the types inside `impl` update automatically.

### 6.3. Stopping the Bubble-up: How Codata Isolates Type Pollution

Because Apex API units are **Destructors**, once they are materialized in a Shell, their constructant history is erased. When a child model is linked via `create<Order>()`, the resulting Shell presents a concrete observation point: `Store<Order>`. The parent doesn't need to know _how_ that `Order` was genericized. This allows a parent to "close the loop" on polymorphism, preventing generic parameters from polluting the entire application tree.

### 6.4. Handling Complex Generics: Higher-Higher Kinded Types (H-HKT)

For extreme scenarios, Apex supports **Higher-Higher Kinded Types (H-HKT)**. Through `.map()` and `.mapGeneric()`, the Type Engine allows for functional transformations of markers (e.g., `T -> List<T>`). The `ApplyReplacement` recursion is optimized to handle these complex transformations without hitting TypeScript's depth limits, ensuring IDE responsiveness.

---

# Chapter 7. Advanced Composition: Adapters and Functors

In hardware engineering, you use an **Adapter** to connect components with mismatched connectors. Apex v3.0 provides **Model Adapters** to transform model interfaces without touching their underlying logic.

### 7.1. Model Adapters (`.map()`): The "Plug-and-Play" Interface Conversion

A **Model Adapter** is a virtual projection of a model’s Shell. Calling `.map()` on an instance creates a **Projected Shell** with a modified interface, while remaining internally linked to the original. This is ideal for aligning data formats between a parent and a library-like child component.

### 7.2. Transformation of Inputs vs. Outputs (Prepend vs. Combine)

The adapter mechanism differs based on unit **Polarity**.

- **Output Mapping (Stores/Events):** Uses `sample` or `.map()`. The adapter transforms the signal as it flows out of the original model.
- **Input Mapping (Actions/Effects):** Uses `sample` or `.prepend()`. The adapter pre-processes incoming data before it reaches the original model's port.

### 7.3. Mapping Models on the Definition Level (Static Adapters)

Apex also supports **Definition Mapping** via `.mapGeneric()`, allowing for the creation of new "Templates" from existing ones. This updates the model's blueprint with permanent transformation rules, facilitating a pattern of "component sub-classing" without the pitfalls of inheritance.

### 7.4. Functor Mapping as a showcase for complex factory logic

The most advanced capability is **Functor Mapping**, transforming the _container_ of a generic (e.g., `T -> Box<T>`). This is vital for building "Generic Middleware"—universal traits like "Traceable" or "Persistable" that can be mapped onto any model definition.

---

# Chapter 8. Logical Isolation: Modes and Sum Types

Apex v3.0 implements **Closed Sum Types** (Variants) at the graph level, enforcing mutual exclusivity not just in data, but in the physical existence of reactive logic.

### 8.1. Closed Sums: Modes as Hardware Unions

**Modes** are a fixed, finite set of "Positions" a model can occupy, defined statically in the configuration. A Mode Group is like a **multi-position rotary switch**: when turned, the entire internal wiring of the machine is reconfigured.

### 8.2. Ownership Move: Automated `disable()` during Mode Switching

Apex applies Rust's **Ownership Transfer** to mode activation. When switching from `Mode A` to `Mode B`, Apex automatically triggers `.disable()` for `Mode A`. Its Core logic is evaporated before the `impl()` phase for `Mode B` is initiated. It is physically impossible for the logic of two different modes to overlap.

### 8.3. Cross-Mode Shared State: Bridging Data via Parent Closures

Shared state is handled through the **Parent's Nucleus**. A shared store is created in the parent's `impl()` and a setter is injected into the `deps` of every variant in the mode group. When switching modes, the specific logic vanishes, but the "wire" back to the parent's event remains, achieving seamless data persistence without global state.

### 8.4. Pattern Matching the Active Core: Guards and Disjoint API Access

The Shell for a Mode Group is a discriminated union. If you attempt to interact with an inactive mode's API, the **Proxy Guard** intercepts the call and triggers a **Runtime Throw**, as the port is in a High-Z State. This forces the UI and orchestration layers to be perfectly aligned with the logical state of the machine.

---

# Chapter 9. Safety and Active Defense Mechanisms

Apex v3.0 introduces **Active Defense**, a suite of "electric fences" designed to protect the integrity of the graph by enforcing strict architectural invariants.

### 9.1. The Runtime Borrow Checker: Throws on Stale Borrows and Inactive Access

Every port in a model's Shell is gated by a **Guard Interceptor**. When an Action or Effect is triggered, the Interceptor checks the model's `isActive` status. If the model is disabled, it triggers a **Runtime Panic**. This kills "Zombie Calls"—delayed responses from async operations that try to update a deactivated model.

### 9.2. UNREACHABLE Semantics: Using Symbols to Flush Zombie State

When a model is deactivated, it emits a unique `UNREACHABLE` symbol to all its output ports. This "zaps" any stale data held by observers. The Type Engine updates store types to `Store<T | Unreachable>`, forcing developers to handle cases where a value might be unavailable, turning hidden bugs into unhandled type cases.

### 9.3. Preventing Graph Poisoning: Mandatory Filters and Gated Nodes

Apex wraps internal nodes that target API ports with an automatic **Filter Guard**. Signals only propagate from the Core to the Shell if `isActive` is true. While dormant, the reactive "current" stops at the fence, ensuring background events do not waste CPU cycles on inactive features.

---

# Chapter 10. Memory and Runtime Internals

### 10.1. The Dual Memory Model: Static Shells and Ephemeral Cores

To achieve both high performance and strict isolation, Apex v3.0 utilizes a **Dual Memory Model**.

1.  **Static Flat Layout (The Public Graph):** The **Shells** of all publicly declared models are allocated during the Boot Phase into a flat, predictable memory structure. This is the application's permanent "PCB."
2.  **Scoped Dynamic Allocation (The Private Implementation):** The **Cores** and any private model instances created inside a `impl` function are allocated dynamically when `.enable()` is called. They live within a temporary Effector scope that is dropped on deactivation. This is the ephemeral "bitstream."

### 10.2. Linearized Waterfall Init: Solving Stack Overflow

Apex v3.0 linearizes the initialization process. Instead of deep recursion, a **Task Manager** uses an initialization stack. This transformation of recursion into a controlled loop ensures Apex can handle model trees of any depth without stack overflow and provides flat, readable telemetry.

### 10.3. Integration with Effector `fork()`: Scoping the Shell Proxy

Apex v3.0 is **Scope-Aware** by construction. Shell Interceptors are stateless proxies that route signals to the correct Effector `scope`. This separation of the stable Shell from ephemeral Scope-values prevents memory leaks between requests in SSR environments.

### 10.4. The Identity Registry: Deduplication of References

A low-level **Identity Registry** acts as the "Switchboard" of the Iron Graph. It maintains a map of every Effector Node ID, tracks ownership, and powers the DAC Violation checks. It ensures that when multiple models link to the same dependency, they receive the same physical identity, not a copy.

---

# Chapter 11. Practical Implementation & Patterns

### 11.1. The Heavy Visualization Model (Efficiency through Evaporation)

A complex dashboard can define a `HeavyVisualizationModel` in its public `features`. The rest of the app connects to its stable Shell. The thousands of nodes needed for the visualization are only created inside its `impl` when the user navigates to that tab (`.enable()`). When the user leaves, `.disable()` is called, and the 10,000 nodes are physically removed from Effector’s kernel, ensuring 60fps performance elsewhere.

### 11.2. The Concurrent Billing Workflow (Safety through Mutual Exclusivity)

A `CheckoutModel` uses **Modes** to define `CreditCard` and `PayPal` variants. When the user selects `PayPal`, Apex automatically calls `.disable()` on the `CreditCard` logic, deleting its reactive connections. If a lingering async callback from a "Card Validation" attempt arrives after the switch, it hits the inactive `CreditCard` Shell and is **immediately thrown out** by the Interceptor. Race conditions are impossible by construction.

### 11.3. Hierarchical Permissions: Passing Ports, Not Power

An `AdminModel` can enforce the "Principle of Least Privilege." Inside its `impl`, it creates private instances of a `DatabaseModel` and a `UserDashboard`. When linking them, it does not pass the entire `database` instance to the dashboard. It passes only the necessary port:

```typescript
// Inside AdminModel's impl:
const db = create(DatabaseModel);
const dashboard = create({
  model: UserDashboard
  deps: {
    // Pass only the read-only event, not the entire database control interface.
    userUpdates: db.events.userUpdated,
  },
});
```

The `UserDashboard` can listen to updates but physically lacks the reference to call `db.actions.deleteUser()`. Permission logic is baked into the "shape of the cables."

---

# Chapter 12. Migration Guide and Road Map

### 12.1. From Apex v1 to Apex vIron: The Codemod Path

The move to v3.0 involves a paradigm shift to "Model as Type."

- **No More `define.trait`:** The concept of a separate trait is removed. Existing traits are going to be converted into simple `model` definitions that only contain an `api` field.
- **Composition over Declaration:** Models that were declared in a parent's `features` but were only used internally should be moved from the public config into the `impl` function, where they are created as private instances via `create()`.
- **Explicit Dependencies:** The `deps` field becomes the primary way to declare dependencies, using other model definitions as contracts.

### 12.2. Standardizing the Naming Convention

- **`impl()` (Formerly `impl`):** Describes the action of preparing the circuit for signals.
- **`create()` (Formerly `inject` / `spawn`):** Describes the architectural linking of ports.
- **`.enable()` (Formerly `enter/activate`):** Reinforces the "Power Grid" metaphor of energizing a circuit.

### 12.3. The Roadmap: Implementation Phases and MVP

1.  **Phase 1: The Silicon Foundation (Internal API):** Implement the Identity Registry, Dual Memory Model, and internal gating mechanisms.
2.  **Phase 2: The Interceptor (Runtime Safety):** Implement Proxy Shells, the Runtime Borrow Checker, and the DAC Validator.
3.  **Phase 3: The Type Engine (Compiler Support):** Finalize the `ApplyReplacement` engine and schema validation for the "Model as Type" paradigm.
4.  **Phase 4: Developer Experience (The Interface):** Integrate with DevTools for visual representation of the Shell/Core hierarchy and enhance error traceability.

**End of Specification.**
