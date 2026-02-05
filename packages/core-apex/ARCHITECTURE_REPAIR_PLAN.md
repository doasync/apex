# Apex v2.0 Runtime Repair Plan

**Objective:** Fix critical runtime inconsistencies in `core-apex` (Scope Sync, Zombie Protection, Mode Atomicity) identified during the v2.0 migration.

**Related Standard:** `packages/core-apex/ARCHITECTURE_RESOLUTION.md`

---

## 1. Root Cause Analysis

### 1.1. State Inconsistency (Scope Propagation)
**Symptoms:** `scope.getState(store)` returns `UNREACHABLE` or `null` immediately after `lifecycle.enable()`.
**Diagnosis:**
The `LifecycleCtrl.engineEnable` method currently performs **imperative state mutations** which bypass the Effector Scope mechanism:
1.  It sets `this.isActive = true` (class property).
2.  It calls `resetMemoryState()`, which iterates over stores and calls `store.setState(initial)`.
    -   **Critical Flaw:** `store.setState()` modifies the *global default state* of the store definition. Effector Scopes (especially when forked) isolate state. The Scope does not see these imperative updates if it has already captured the store's state, or implies the `isActiveStore` (which relies on `setActivated` event) is lagging behind the synchronous test expectation.
3.  The `guardStore` logic relies on `combine($store, $active)`. If `$active` update is delayed or handled out-of-order in the scope vs global, the store remains `UNREACHABLE`.

### 1.2. Zombie Protection Bypass
**Symptoms:** Expected `RuntimePanic` is missing when accessing disabled units.
**Diagnosis:**
The `safeUnit` Proxy and `LifecycleCtrl` rely on a **shared mutable boolean** (`ctrl.isActive`) to determine "liveness."
-   If `create()` is used to instantiate a Singleton App Model, this `isActive` state is shared across all Requests/Scopes.
-   If Request A enables the model, `isActive` becomes `true` globally.
-   Request B (should be disabled) accesses an Action. The Proxy checks `isActive` (true from Request A) and **allows the call**, bypassing the zombie check.
-   This violates the "Shared-Nothing" architecture required for `fork` support.

### 1.3. Mode Manager Race Conditions
**Symptoms:** Double setups or non-atomic updates during mode switching.
**Diagnosis:**
The current `createModeManager` uses a loosely coupled `sample` chain that is circular and race-prone:
-   User triggers `enable` (alias for `setMode`).
-   `setMode` triggers `disable` (old) and `enable` (new) in parallel or unpredictable order relative to the `$current` store update.
-   This leads to "Transient Invalid States" where both modes might be briefly active, or neither, causing setup/teardown thrashing.

---

## 2. Proposed Repair Strategy

### 2.1. Fix: Reactive Lifecycle Synchronization
**Goal:** Ensure `enable()` works reliably within Effector Scopes.

**Changes:**
1.  **Remove Imperative `resetMemoryState`**: Delete the loop that calls `store.setState()`.
2.  **Reactive Reset**: Utilize `store.reinit` or `store.reset(ctrl.internalReset)`.
    -   In `factory.ts`, ensure every primitive unit is wired to reset *reactively* via `sample`.
    -   Use `sample({ clock: lifecycle.enable, target: lifecycle.internalReset })` to ensure the reset happens as part of the Effector event chain, which Scopes handle correctly.
3.  **Scope-Aware Activation**:
    -   The "Truth" of activation must be `isActiveStore` (the Store), not `isActive` (the boolean).
    -   Refactor `guardStore` to rely *purely* on the store value in the current scope.
    -   For synchronous `LifecycleCtrl` internal logic, we might need to keep `isActive` boolean for *Edge Check*, but it must be managed per-instance.
    -   **Constraint Enforcement**: Explicitly document that `create()` MUST be called per-request (Factory Pattern) if isolation is required. If Singleton usage is supported, `LifecycleCtrl` must not hold state. *Resolution: We will enforce Factory Pattern for SSR, but strictly fix the Event Chain order.*

### 2.2. Fix: Stateless Shell & Scope-Aware Defense
**Goal:** Enforce Zombie Panic consistently without relying on shared state.

**Changes:**
1.  **Allow Access, Guard Execution**:
    -   Modify `safeUnit` proxy to **ALLOW** `get` access to properties (like `map`, `watch`) even if inactive. This ensures the "Shell" is always traversable (Resolution 3.1).
    -   Only **BLOCK** (Panic) on *execution* of Actions/Effects.
2.  **Graph-Based Guard**:
    -   Instead of throwing in the Proxy (JS layer), insert a **Gate/Filter** in the Effector graph for every Action/Effect.
    -   `sample({ clock: apiAction, filter: $active, ... })`.
    -   If filtered (inactive), it effectively "does nothing" (Safe).
    -   **To Throw Panic**: Since Effector filters are silent, we can add an `else` branch:
        ```typescript
        sample({
          clock: apiAction,
          filter: not($active),
          fn: () => { throw new RuntimePanic(...) } // This runs in the graph, respecting Scope!
        })
        ```
    -   This moves "Zombie Protection" from the *Proxy* (Global/Fragile) to the *Graph* (Scope-Safe/Robust).

### 2.3. Fix: Atomic Mode State Machine
**Goal:** strict `Command -> Filter -> State` flow.

**Changes:**
Refactor `createModeManager` to use the "Resolution Pattern":
1.  **Source of Truth**: `$current` mode store.
2.  **Transition Logic**:
    ```typescript
    // 1. Filter Redundant Calls
    const validSwitch = sample({
      clock: setMode,
      source: $current,
      filter: (current, next) => current !== next
    });

    // 2. ATOMIC SEQUENCE (using batching or order guarantees)
    // 2a. Disable Old (Critical: must happen before Enable)
    sample({
      clock: validSwitch,
      fn: () => ({ ... }),
      target: internalDisableOld // Triggers teardown
    });

    // 2b. Update State
    sample({
      clock: validSwitch,
      target: $current
    });

    // 2c. Enable New (Reactive from State)
    sample({
      clock: $current, // Listens to State Change
      filter: Boolean,
      target: internalEnableNew
    });
    ```

---

## 3. Verification Strategy

1.  **Test: Scope Isolation**
    -   Create two Scopes with one Model Instance (if testing Singleton behavior) OR create two Instances.
    -   Enable Model in Scope A. Ensure `scopeB.getState($active)` is false.
    -   *Correction*: If we follow the "Universal Factory" Resolution, `create()` produces a fresh instance. The test should verify that `lifecycle.enable()` works *inside* `allSettled` and immediately reflects in `scope.getState()`.

2.  **Test: Zombie Panic**
    -   Disable model.
    -   Call `allSettled(model.api.submit)`.
    -   Expect: **Error** (RuntimePanic) thrown from within the graph logic (not the proxy getter).

3.  **Test: Mode Atomicity**
    -   Set up listeners on `enter` / `exit` events.
    -   Switch mode.
    -   Verify sequence: `Exit A` -> `State Change` -> `Enter B`.
    -   Ensure no "double active" glitch.

---

## 4. Implementation Tasks

- [ ] **Core Refactor**: Remove `resetMemoryState` from `lifecycle.ts` and `factory.ts`.
- [ ] **Graph Safety**: Implement `sample({ filter: not($active), fn: throwPanic })` for all API Actions/Effects in `factory.ts` (Active Defense).
- [ ] **Proxy Relaxation**: Simplify `safeUnit` in `lifecycle.ts` to only guard `get` of sensitive internals, but allow Shell traversals.
- [ ] **Mode Logic**: Rewrite `createModeManager` in `factory.ts` to use Atomic flow.
