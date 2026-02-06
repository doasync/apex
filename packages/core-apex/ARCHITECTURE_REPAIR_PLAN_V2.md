# Apex v2.0 Test Repair Plan (V2)

**Objective:** Systematically fix all 27 failing tests in `core-apex` by completing the migration to v2.0 APIs and fixing core runtime bugs.

---

## 1. API Migration Matrix

| Legacy v1.x                      | v2.0 Equivalent           | Notes                                                          |
| :------------------------------- | :------------------------ | :------------------------------------------------------------- |
| `define.storeWritable(val)`      | `define.store(val)`       | Public API is read-only. Writable only in `impl`.              |
| `define.eventCallable<T>()`      | `define.action<T>()`      | Explicitly bidirectional.                                      |
| `define.effectCallable<P,D,F>()` | `define.effect<P,D,F>()`  | Explicitly bidirectional.                                      |
| `define.array<T>()`              | `define.store<T[]>([])`   | `define.array` removed to reduce API surface.                  |
| `instance.inject({ deps })`      | `create(Model, { deps })` | Runtime injection removed. Use constructor injection.          |
| `Model.use<T>()`                 | `Model` (Direct usage)    | Generic specialization via `create<T>(Model)` or `mapGeneric`. |

---

## 2. Core Bug Fixes

### 2.1. Fix `analyzeModel` Crash (`deps` undefined)

**Symptoms:** `TypeError: Cannot read properties of undefined (reading 'deps')` in `leak.test.ts`, `model.test.ts`, `performance.test.ts`.
**Cause:** `descriptor.ts` likely attempts to access `deps` on a malformed config object or fails to handle missing `deps` gracefully during recursion.
**Action:** Add null checks in `packages/core-apex/src/descriptor.ts` around `config.deps` access.

### 2.2. Fix Public Read-Only Safety

**Symptoms:** `unit should be targetable` error in `performance.test.ts` and `definitions-new.test.ts` failure.
**Cause:** `safeUnit` proxy needs to intelligently hide `targetable` for Stores (Input) but allow it for Actions (Bi-directional).
**Action:** Refine `safeUnit` in `lifecycle.ts` to respect the `isBi` flag passed from `factory.ts`.

---

## 3. Test Refactoring Plan

### 3.1. Syntax Updates (Mechanical)

- **`port-binding.test.ts`**: Replace `define.eventCallable` → `define.action`.
- **`generics_safety.test.ts`**: Replace `define.array` → `define.store([])`.
- **`generics_advanced.test.ts`**: Replace `define.array` → `define.store([])`.
- **`adapter-transformations.test.ts`**: Import missing `createEvent` from `effector`.

### 3.2. Generic Usage Updates

- **`mapGeneric.test.ts`**: `TypedListModel.use` is not a function.
  - **Fix:** Remove `.use()` calls. Pass generic type arguments directly to `create<User, ...>(Model)`.

### 3.3. Injection Pattern Updates (Architectural)

- **`feature-inject.test.ts`**: Tests `inst.features.child.inject(...)`.
  - **Fix:** Rewrite to use Constructor Injection.
  - Instead of late injection, pass dependencies during `create()` of the parent if supported, or demonstrate "Wiring via Impl" pattern where the parent wires the child's deps in `impl`.

### 3.4. Lifecycle & Safety Updates

- **`lifecycle-runtime.test.ts`**: UNREACHABLE symbol mismatch.
  - **Fix:** Ensure the test imports `UNREACHABLE` from the correct source (`../src/lifecycle` or `../index`).
- **`lifecycle-safety.test.ts`**: Fix AssertionErrors regarding throws. Ensure `RuntimePanic` is correctly caught.

---

## 4. Execution Order

1.  **Core Fixes**: `descriptor.ts` (stop crashes) and `lifecycle.ts` (fix proxy).
2.  **Simple Refactors**: `define.array`/`define.action` replacements.
3.  **Generic System Fix**: Remove `.use()` usage in tests.
4.  **Complex Refactors**: Rewrite `feature-inject.test.ts`.
5.  **Verify**: Run all tests.
