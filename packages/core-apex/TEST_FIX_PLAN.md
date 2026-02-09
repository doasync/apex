# Core-Apex Test Fix Plan

## Executive Summary

This document outlines a comprehensive plan to fix all failing tests in `core-apex` and `game-apex` packages. The failures are categorized by root cause, with detailed fix strategies for each category.

**Current Status:** 69 failing tests across both packages  
**Goal:** All tests passing without removal or simplification  
**Approach:** In-place fixes and refactoring based on current API specifications

---

## Architecture Reference

The following documents define the current API behavior that tests must align with:

- [`/packages/core-apex/APEX_2.0_ARCHITECTURE_SUMMARY.md`](/packages/core-apex/APEX_2.0_ARCHITECTURE_SUMMARY.md) - Core v2.0 patterns
- [`/packages/core-apex/APEX_2.0_REDESIGN.md`](/packages/core-apex/APEX_2.0_REDESIGN.md) - Iron Graph architecture
- [`/packages/core-apex/APEX_2.5_AMMENDMENT.md`](/packages/core-apex/APEX_2.5_AMMENDMENT.md) - Structural types (`define.union`, `define.group`)
- [`/packages/core-apex/APEX_3.0.md`](/packages/core-apex/APEX_3.0.md) - Rust-like models, ECS patterns
- [`/packages/core-apex/APEX_3.1_SPECIFICATION.md`](/packages/core-apex/APEX_3.1_SPECIFICATION.md) - Universal Factory Pattern
- [`/packages/core-apex/APEX_3.2_AUTO_DEFERRED.md`](/packages/core-apex/APEX_3.2_AUTO_DEFERRED.md) - Auto-deferred models

---

## Failure Categories Summary

| Category | Count | Priority | Complexity |
|:---------|:-----:|:--------:|:----------:|
| **1. API Mismatch** (`setMode` → `set`) | 8 | P0 | Easy |
| **2. Duplicate `api` Keys** | 4 | P0 | Easy |
| **3. Invalid `impl` Return Values** | 2 | P1 | Medium |
| **4. `sharedDeps` Wiring Issues** | 24 | P0 | Hard |
| **5. Lifecycle Timing Issues** | 12 | P1 | Medium |
| **6. Type Errors & Logic Bugs** | 10 | P1 | Medium |
| **7. Environment Issues** | 1 | P2 | Easy |
| **Total** | **69** | | |

---

## Category 1: API Mismatch (8 tests)

### Problem
Tests use legacy API method names that have been renamed in the current implementation.

### Specific Issues

| File | Test | Wrong API | Correct API |
|:-----|:-----|:----------|:------------|
| `__tests__/leak.test.ts` | Phase F: INSTANCES cache | `setMode` | `set` |
| `__tests__/performance.test.ts` | 6. Mode Switching Overhead | `setMode` | `set` |
| `src/__tests__/cross-mode-shared-state.test.ts` | Shared state persists | `setMode` | `set` |
| `src/__tests__/cross-mode-shared-state.test.ts` | Mode can update parent | `setMode` | `set` |
| `src/__tests__/cross-mode-shared-state.test.ts` | Mode isolation | `setMode` | `set` |
| `src/__tests__/redefine_v2.test.ts` | BaseModel modes work correctly | `setMode` | `set` |
| `src/__tests__/redefine_v2.test.ts` | redefine() preserves modes | `setMode` | `set` |
| `src/__tests__/runtime/active-defense.test.ts` | Atomic Switch | accessor path | verify path |

### Fix Pattern

```typescript
// BEFORE (Wrong):
instance.state.__.setMode('a');

// AFTER (Correct):
instance.state.__.set('a');
```

### Files to Modify
1. `packages/core-apex/__tests__/leak.test.ts`
2. `packages/core-apex/__tests__/performance.test.ts`
3. `packages/core-apex/src/__tests__/cross-mode-shared-state.test.ts`
4. `packages/core-apex/src/__tests__/redefine_v2.test.ts`
5. `packages/core-apex/src/__tests__/runtime/active-defense.test.ts`

---

## Category 2: Duplicate `api` Keys (4 tests)

### Problem
Object literals contain duplicate `api:` keys, causing the second to override the first.

### Example

```typescript
// BEFORE (Broken):
const BaseModel = model({
  api: { $base: define.store('base') },
  api: { feat: FeatureModel }, // First api is lost!
});

// AFTER (Fixed):
const BaseModel = model({
  api: {
    $base: define.store('base'),
    feat: FeatureModel,
  },
});
```

### Files to Modify
1. `packages/core-apex/src/__tests__/redefine_v2.test.ts` - `redefine() preserves features`
2. `packages/core-apex/__tests__/performance.test.ts` - Multiple occurrences
3. `packages/core-apex/__tests__/port-binding.test.ts` - Duplicate api keys

---

## Category 3: Invalid `impl` Return Values (2 tests)

### Problem
Tests return keys from `impl` that are not defined in the model's `api` configuration.

### Root Cause
Apex 3.x enforces that `impl` can only return values for keys declared in `api`. This maintains the contract between blueprint and implementation.

### Fix Pattern

```typescript
// BEFORE (Wrong):
const TestModel = model({
  api: { $value: define.store(0) },
  impl: () => {
    const $extra = createStore(42); // Not in api!
    return { $extra };
  },
});

// AFTER (Correct):
const TestModel = model({
  api: {
    $value: define.store(0),
    $extra: define.store(0), // Declare in api
  },
  impl: ({ api }) => {
    return { $extra: api.$extra }; // Return the api store
  },
});
```

### Files to Modify
1. `packages/core-apex/__tests__/feature-inject.test.ts`
2. `packages/core-apex/src/__tests__/return-validation.test.ts`

---

## Category 4: `sharedDeps` Wiring Issues (24 tests)

### Problem
The largest category. Tests fail with `DependencyActivationError` indicating that dependencies are not being properly propagated to auto-deferred child models.

### Affected Files

| File | Failure Count | Issue |
|:-----|:-------------:|:------|
| `src/__tests__/apex-3.2-auto-deferred.test.ts` | 12 | Auto-deferred detection |
| `src/__tests__/apex-3.2-auto-deferred/*.test.ts` | Multiple | Various scenarios |
| `src/__tests__/v3-structural-types.test.ts` | ~4 | `sharedDeps` propagation |

### Error Patterns
```
DependencyActivationError: Dependency '$score' is missing or inactive.
DependencyActivationError: Dependency '$input' is missing or inactive.
DependencyActivationError: Dependency '$shared' is missing or inactive.
```

### Root Cause Analysis

Per APEX 3.2 spec, models with `deps` are **auto-deferred**:
1. They are NOT available in parent's `api` parameter in `impl`
2. Must be created via `create()` with `sharedDeps` or `deps`
3. Must be returned from `impl` to satisfy the api contract

### Fix Pattern

```typescript
// BEFORE (Wrong - old pattern):
const ParentModel = model({
  api: {
    $score: define.store(0),
    child: ChildWithDeps, // Auto-deferred, not in api
  },
  impl: ({ api }) => {
    api.child.$data; // ERROR: api.child is undefined!
    return {};
  },
});

// AFTER (Correct - APEX 3.2 pattern):
const ParentModel = model({
  api: {
    $score: define.store(0),
    child: ChildWithDeps, // Declared, but auto-deferred
  },
  impl: ({ api, create }) => {
    // api.child is NOT available (has deps)
    // Must create with dependencies
    const child = create(ChildWithDeps, {
      deps: { $score: api.$score },
    });
    return { child }; // Satisfy api contract
  },
});
```

### Special Cases: Union/Group with `sharedDeps`

```typescript
// For unions/groups, use sharedDeps to inject into all variants/members:
const GameModel = model({
  api: {
    $score: define.store(0),
    state: GameStateUnion, // Union with variants that have deps
  },
  impl: ({ api, create }) => {
    const state = create(GameStateUnion, {
      sharedDeps: { $score: api.$score }, // All variants get $score
    });
    return { state };
  },
});
```

### Files to Modify
1. `packages/core-apex/src/__tests__/v3-structural-types.test.ts`
2. `packages/core-apex/src/__tests__/apex-3.2-auto-deferred.test.ts`
3. `packages/core-apex/src/__tests__/apex-3.2-auto-deferred/*.test.ts`

---

## Category 5: Lifecycle Timing Issues (12 tests)

### Problem
Tests expect specific timing guarantees that may have changed:
- Synchronous teardown on `disable()`
- Atomic mode switching (old mode teardown BEFORE new mode impl)
- Clear connections on `clearNode`

### Affected Files

| File | Test | Issue |
|:-----|:-----|:------|
| `src/__tests__/sync-teardown-store-isolation.test.ts` | should run clearNode synchronously | Timing change |
| `src/__tests__/repro_region.test.ts` | should clear connections created inside withRegion | Connection persistence |
| `src/__tests__/modes.test.ts` | should ensure old mode teardown occurs BEFORE new mode impl | Sequence violation |

### Fix Approach

1. **Verify actual implementation behavior** - The tests may need adjustment if implementation has legitimately changed
2. **Check for race conditions** - Add `await` or use `allSettled` properly
3. **Review Effector scope handling** - Ensure proper `fork()` usage

```typescript
// Ensure proper async handling:
await allSettled(inst.nav.__.set, { scope, params: 'b' });
// Check state after await
expect(scope.getState(inst.nav.__.$current)).toBe('b');
```

---

## Category 6: Type Errors & Logic Bugs (10 tests)

### Problem
Runtime errors in factory logic or unexpected marker values in generics.

### Error Patterns
```
TypeError: parentStore.getState is not a function
Received: Symbol(T_MARKER) (expected concrete value)
sample: target should be defined
```

### Affected Files
1. `packages/core-apex/src/factory.ts` - Line 303: `parentStore.getState is not a function`
2. `packages/core-apex/__tests__/generics_safety.test.ts` - T_MARKER symbol leakage
3. `packages/core-apex/__tests__/port-binding.test.ts` - Target undefined in sample

### Fix Approach

1. **Factory.ts line 303**: Verify `parentStore` is actually a store before calling `getState`
2. **Generics T_MARKER**: Ensure generic markers are replaced before use in runtime
3. **Port-binding**: Check that target units are properly defined before use in sample

---

## Category 7: Environment Issues (1 test)

### Problem
UI tests require browser mode but are running in Node.js environment.

### Affected File
- `apps/game-apex/src/__tests__/ui.test.tsx`

### Error
```
Error: vitest/browser can be imported only inside the Browser Mode
```

### Fix Options

1. **Run in browser mode**: Update vitest config or run command
2. **Skip in non-browser**: Add environment check
3. **Refactor to non-UI test**: Test logic without React rendering

---

## Implementation Priority

### Phase 1: Quick Wins (P0 - Easy Fixes)
1. Fix all `setMode` → `set` replacements (8 tests)
2. Fix duplicate `api` keys (4 tests)
3. Fix environment issue for ui.test.tsx (1 test)

### Phase 2: Core Wiring (P0 - Critical)
4. Fix `sharedDeps` wiring issues (24 tests)
   - These are the majority of failures
   - Requires understanding APEX 3.2 auto-deferred pattern

### Phase 3: Contract Enforcement (P1)
5. Fix invalid `impl` return values (2 tests)
6. Fix lifecycle timing issues (12 tests)

### Phase 4: Edge Cases (P1-P2)
7. Fix type errors and logic bugs (10 tests)
8. Address remaining edge cases

---

## Testing Strategy

### After Each Fix Category
```bash
# Run only the affected tests first
npx vitest run packages/core-apex/src/__tests__/redefine_v2.test.ts

# Then run full core-apex suite
npx vitest run packages/core-apex

# Finally run game-apex
npx vitest run apps/game-apex
```

### Validation Checklist
- [ ] All modified tests pass
- [ ] No new test failures introduced
- [ ] TypeScript compilation succeeds
- [ ] No console warnings in tests

---

## Key API Patterns Reference

### Union Controllers (APEX 2.5+)
```typescript
// Union controller API
instance.state.__.set('variantKey');        // Switch to variant
instance.state.__.$current;                  // Store of current variant
instance.state.variant.__.enable();          // Enable specific variant
instance.state.variant.__.$active;           // Store of variant active state
```

### Group Controllers (APEX 2.5+)
```typescript
// Group controller API
instance.features.__.enable('memberKey');    // Enable member
instance.features.__.disable('memberKey');   // Disable member
instance.features.__.toggle('memberKey');    // Toggle member
instance.features.__.all(true/false);        // Enable/disable all
instance.features.__.$current;               // Store<Set<string>> of active
```

### Auto-Deferred Models (APEX 3.2)
```typescript
// Models with deps are auto-deferred
const ChildModel = model({
  deps: { $value: define.store(0) },
  api: { $data: define.store('') },
});

const ParentModel = model({
  api: {
    child: ChildModel, // Auto-deferred (has deps)
  },
  impl: ({ api, create }) => {
    // api.child is NOT available here
    const child = create(ChildModel, {
      deps: { $value: api.$someValue },
    });
    return { child };
  },
});
```

### sharedDeps Pattern
```typescript
const instance = create({
  model: ParentModel,
  sharedDeps: {
    $global: globalStore, // Injected into all children needing it
  },
});
```

---

## Notes for Implementers

1. **Do not remove tests** - Every test serves a purpose in verifying API contracts
2. **Do not simplify tests** - Keep the original test intent and coverage
3. **In-place fixes only** - Modify the test where it stands, don't move to other files
4. **Ignore apex-3.2-auto-deferred folder** - These are brand new tests that don't need updating
5. **Follow type safety** - Ensure TypeScript types are correct after fixes
6. **Run tests frequently** - Validate after each file modification

---

## Success Criteria

All tests must pass:
- [ ] 69 currently failing tests → 0 failing
- [ ] All previously passing tests still pass
- [ ] No test file removals
- [ ] No test simplifications
- [ ] TypeScript compilation clean
- [ ] No runtime warnings

---

*Plan created for Architect mode review and delegation to Code mode for implementation.*
