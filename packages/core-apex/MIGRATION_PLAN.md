# Apex v2.0 Test Migration Plan

**Objective:** Achieve 100% test coverage for `core-apex` by completing the migration of all legacy tests to the new v2.0 Architecture ("The Iron Graph").

**Context:**
We are transitioning from a reactive utility to a rigorous Component-Based State Model. This requires significant refactoring of tests to align with new APIs and stricter lifecycle enforcement ("Loud Error" principle).

---

## Phase 1: Verification & Core Framework Repairs
**Goal:** Stabilize the runtime so tests stop crashing with generic errors like "cannot read properties of undefined".

### 1.1 Verify Baseline
*   **Command:** `pnpm --filter core-apex test`
*   **Expected:** ~27 failures.
*   **Action:** Record initial failure state.

### 1.2 Fix `descriptor.ts` (Crash Prevention)
*   **Issue:** `analyzeModel` crashes when a model configuration lacks `deps` or has malformed input, causing `model.test.ts` to fail during descriptor analysis.
*   **Fix:** Add robust null-checks around `config.deps` access in `analyzeModel`.
    ```typescript
    // In analyzeModel
    if (safeConfig.deps) { ... } // Ensure check covers null/undefined cases
    ```

### 1.3 Fix `lifecycle.ts` (Proxy Refinement)
*   **Issue:** `unit should be targetable` errors in `port-binding.test.ts` and others.
*   **Fix:** Refine `safeUnit` proxy logic.
    *   **Stores (Input):** `targetable` must be `false` (Public API is read-only).
    *   **Actions (Bi-directional):** `targetable` must be `true` (if the underlying unit allows it).
    *   **Implementation:** Ensure the `isBi` flag passed from `factory.ts` correctly overrides the default read-only behavior for actions and effects.

---

## Phase 2: Injection & Syntax Migration (Batch 1)
**Goal:** Migrate tests to use the new v2.0 syntax and "Single Ownership" injection patterns.

### 2.1 Update `port-binding.test.ts`
*   **Changes:**
    *   Rename `define.eventCallable` -> `define.action`.
    *   Rename `define.effectCallable` -> `define.effect`.
    *   Ensure all calls comply with the new bidirectional check.

### 2.2 Refactor `feature-inject.test.ts` (Architectural Shift)
*   **Issue:** Legacy tests use runtime injection (`inst.inject({ ... })`) which is removed in v2.0.
*   **Fix:** Rewrite tests to use **Constructor Injection**.
    *   Use `create(Model, { deps: { ... } })` to inject dependencies at instantiation time.
    *   Demonstrate that dependencies are wired correctly through the `deps` contract.

---

## Phase 3: Generics System Alignment (Batch 2)
**Goal:** Fix advanced type system tests involving Generics and HKT simulation.

### 3.1 Refactor `generics_*.test.ts`
*   **Files:** `generics_advanced.test.ts`, `generics_integration.test.ts`, `generics_safety.test.ts`.
*   **Changes:**
    *   **Remove `.use()`**: Replace `Model.use<T>()` with `create<T>(Model)`.
    *   **Replace `define.array`**: Replace `define.array<T>()` with `define.store<T[]>([])`.
    *   **Verify HKT**: Ensure that generic substitutions works with the new `factory.ts` type engine (recursive `ApplyReplacement`).

### 3.2 Update `mapGeneric.test.ts`
*   **Changes:** Replace usage of `TypedListModel.use` with `create(TypedListModel)`.

---

## Phase 4: Stability & Performance (Batch 3)
**Goal:** Verify memory safety ("Zombie Protection") and cleanup logic.

### 4.1 Fix `leak.test.ts`
*   **Changes:**
    *   Verify `engineDisable()` is called.
    *   Verify `clearNode` evaporates the internal graph.
    *   Assert that accessing stores after disable returns `UNREACHABLE` symbol.

### 4.2 Fix `performance.test.ts`
*   **Changes:**
    *   Verify "Zombie Logic" protection: accessing a unit from a disabled model should throw `RuntimePanic`.
    *   Ensure `create()` performance meets benchmarks (using the new "Waterfall Init").

---

## Phase 5: Final Verification
**Goal:** 100% Green Suite.

*   **Command:** `pnpm --filter core-apex test`
*   **Success Criteria:** All tests pass, no memory leaks detected.
