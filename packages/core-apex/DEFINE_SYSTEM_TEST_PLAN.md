## 7. Test Plan: Apex v2.0 (The Iron Graph)

### 7.1 Static Type Tests (`core-apex.test-d.ts`)

**Objective:** Verify the "Abstraction Barrier" and Nominal Typing.
**Tooling:** `tsd` or `tsc --noEmit`.

#### 1. Dual-Interface Resolution (Ownership Partition)

- **External Consumer View:** Verify that accessing `instance.api.store` from outside the model resolves strictly to `Store<T | Unreachable>`.
- **Internal Owner View:** Verify that within the `setup({ api })` function body, the same unit resolves to `StoreWritable<T>`.
- **Identity Consistency:** Verify `define.action()` maintain signature (`EventCallable<T>`)
- **Immutability Enforcement:** Assert that attempting to call `target` or `.on` on a Store from the Consumer view fails compilation (Read-Only Interface).

#### 2. Model-as-Type & Nominal Typing

- **Contract Satisfaction:** Define `LoggerModel`. Create `ServerFeature` with `api: { logger: LoggerModel }`. Verify `api.logger` inside `setup` auto-materializes into an object containing actual `Store`/`Event` instances matching `LoggerModel`'s blueprint.
- **Strict Dependency Injection:**
  - Create `GameModel` requiring `deps: { log: LoggerModel }`.
  - Attempt to pass a plain object `{ log: ... }` matching the shape. **Assert Type Error** (Missing Nominal Brand).
  - Attempt to pass a different model `UserLogger` with identical shape but different definition identity. **Assert Type Error**.
  - Pass a materialized instance derived from `LoggerModel.use()`. **Assert Success**.

#### 3. Generic Type Engine (H-HKT)

- **Recursive Substitution:** Define `ListModel` with `define.type('Item')`. Use `.use<User>()`. Verify deeply nested stores (e.g., `api.selection.current`) correctly resolve to `Store<User | null>`.
- **Opaque Mapping:** Verify that "Leaf Types" like `Date`, `Blob`, or `RegExp` passed into generics are not recursively traversed/mangled by the `ApplyReplacement` engine.
- **Impure Generics:** Test a model where `define.type('T')` is used inside a complex intersection: `Store<{ meta: string } & T>`. Verify correct resolution upon instantiation.

#### 4. Inference & Materialization

- **Setup Inference:** Verify that arguments passed to `setup({ api, deps })` are fully typed based on the config object, without requiring manual type annotations.
- **Recursive Materialization:** Define a model with 3 levels of nesting in `api`. Verify the leaf units are correctly materialized as Effector units in the generated Shell type.

---

### 7.2 Runtime Lifecycle & Memory Tests (`lifecycle.test.ts`)

**Objective:** Verify the 4-Phase Lifecycle, Memory Layout, and DAC.
**Tooling:** Vitest/Jest + Effector Inspection API.

#### 1. Phase 1: Boot (Static Allocation)

- **Shell Permanence:** Call `create(Model)`. Store the reference to `model.api.someStore`. Cycle the model through `.enable()` -> `.disable()` -> `.enable()`. Assert the `api` reference remains **strictly equal** (Referential Integrity).
- **High-Z Default:** Verify that immediately after creation (before enabling), all API stores contain `UNREACHABLE` or their initial values (depending on definition type), and actions are gated.

#### 2. Phase 2: Linking (Instantiation)

- **Private Instance Isolation:** Inside `setup`, call `child = ChildModel.use()`. Verify `child` is a valid Shell but its Core (internal graph) is not yet created.
- **Identity Injection:** Pass a parent action to `child.use({ deps: { action: parentAction } })`. Verify `child.deps.action === parentAction` (Physical Pointer Equality).
- **No "Bridge" Nodes:** Inspect the Effector graph. Assert there are **zero** `sample` or `forward` nodes created _between_ the parent action and the child dependency. They must be the same node.

#### 3. Phase 3: Activation (Power Up & DAC)

- **DAC Violation (The "Cold" Check):**
  - Create `Parent` and `Child`.
  - Link `Child` to depend on `Parent`.
  - Attempt to `.enable()` `Child` while `Parent` is disabled.
  - **Assert Throw:** `DependencyActivationError: Dependency 'Parent' is inactive.`
- **JIT Core Construction:** Verify that `setup()` is **not** called during `.use()`, but **is** called synchronously during `.enable()`.
- **Internal Bonding:** Trigger an action on the Shell. Verify it triggers logic inside the Core _only after_ `.enable()` is called.

#### 4. Phase 4: Teardown (Evaporation)

- **Atomic Cleanup:** Call `.disable()`. Verify `clearNode` is called on the model's scope.
- **Recursive Drop:** Disable a Parent. Verify that all private child instances created within its `setup` are also disabled and cleared.
- **Volatile Reset:** Verify `define.store` resets to `initial` value.
- **Persistent Cache:** Verify `define.cache` retains `last` value.

---

### 7.3 Active Defense & Safety Tests (`safety.test.ts`)

**Objective:** Verify "Loud Errors" and Boundary Protections.

#### 1. The Interceptor (Runtime Borrow Checker)

- **Zombie Interaction:**
  - Enable a model.
  - Keep a reference to an action `const act = model.api.submit`.
  - Disable the model.
  - Call `act()`.
  - **Assert Throw:** `RuntimePanic: Attempted to invoke action 'submit' on a disabled model.`
- **Async Race Condition:** Simulate a `setTimeout` callback trying to update a store after the model has been disabled. Assert the update is blocked and throws.

#### 2. UNREACHABLE Semantics

- **Signal Flood:**
  - Setup `sample({ source: child.$data, target: parent.$input })`.
  - Disable `child`.
  - Verify `parent.$input` receives `UNREACHABLE` (or the sample filters it out if guarded).
- **Stale Data Protection:** Assert that `combine` stores derived from a disabled model instantly switch to `UNREACHABLE` state, preventing stale data propagation.

#### 3. Mode Exclusivity (Closed Sums)

- **Atomic Switch:** Define `Mode.A` and `Mode.B`. Enable A. Trigger switch to B.
  - Verify `Mode.A` teardown occurs _before_ `Mode.B` setup.
  - Verify `Mode.A` state is reset.
  - Verify `Mode.B` setup receives clean context.

---

### 7.4 Internals & Architecture Tests (`runtime.test.ts`)

**Objective:** Verify Low-Level Engine Mechanics.

#### 1. Identity Registry

- **Deduplication:**
  - Create `SharedDep`.
  - Create two models `A` and `B` that both `.use()` `SharedDep` as a dependency.
  - Verify `A.deps.dep` and `B.deps.dep` point to the same physical Node ID in the Registry.
- **Owner Tracking:** Verify the Registry correctly maps every unit ID back to its creating Shell, ensuring accurate error messages.

#### 2. Task Manager (Linearization)

- **Stack Depth Stress:** Create a recursive model factory that nests 500 levels deep. Call `.enable()` on the root.
  - **Assert:** No `RangeError: Maximum call stack size exceeded`.
  - **Telemetry:** Verify the initialization log shows a linearized execution order.

#### 3. SSR & Scope Isolation (`fork`)

- **Shell Purity:** Create a global static Shell.
- **Scope A:** `fork()` and enable model. Set state to 'A'.
- **Scope B:** `fork()` and enable model. Set state to 'B'.
- **Assert:** `scopeA.getState(store)` === 'A' AND `scopeB.getState(store)` === 'B'.
- **Cross-Contamination:** Verify that disabling the model in Scope A does not affect the `isActive` status or state in Scope B.

---

### 7.5 Integration & Patterns (`patterns.test.ts`)

**Objective:** Verify recommended architectural patterns.

#### 1. Orchestrator vs Consumer

- **Permission boundary:**
  - Create `AdminModel` (Orchestrator) and `UserView` (Consumer).
  - `AdminModel` instantiates `DB`.
  - `AdminModel` passes `DB.api.readOnlyEvent` to `UserView`.
  - **Assert:** `UserView` can subscribe to the event.
  - **Assert:** `UserView` (via TS or Runtime check) cannot access `.enable()`/`.disable()` on the dependency.

#### 2. Adapters (`.map`)

- **Projection:** Call `adapter = model.map({ store: s => s.toString() })`.
- **Liveness:** Update original model. Verify adapter store updates.
- **Teardown:** Disable original model. Verify adapter store becomes `UNREACHABLE`.

#### 3. Heavy Visualization Pattern

- **Lazy Construction:** Define `HeavyChart`. Verify its internal 10,000 nodes are NOT created on `create()`.
- **On-Demand:** Call `.enable()`. Measure memory spike (nodes created).
- **Cleanup:** Call `.disable()`. Measure memory drop (nodes GC'd). Verify Shell remains.
