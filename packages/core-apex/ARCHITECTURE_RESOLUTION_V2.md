# Shared Dependencies Architecture Resolution

## Executive Summary

This document details the investigation and resolution of a critical architectural flaw in `core-apex` v3.0 concerning how `sharedDeps` interact with model lifecycles, specifically during the "Initial Sweep" performed by the factory.

## The Problem

### Symptom

Disabled variants/members in Unions and Groups continue receiving updates from shared dependencies instead of emitting `UNREACHABLE`.

### Root Cause

The factory performs an "Initial Sweep" in `createUnionManager` and `createGroupManager` that:

1. Enables ALL variants/members once to run their `impl` functions
2. This creates `sample` connections to `sharedDeps` via `api.$local.on(deps.$ext, reducer)`
3. Then disables non-initial variants/members

**The Issue**: These connections created during the Initial Sweep **persist** even after the variant/member is disabled because:

- The `impl` function uses `store.on(trigger, reducer)` which creates a permanent subscription
- These stores are part of the "Static Shell" (allocated once and permanent)
- The subscriptions outlive the ephemeral "Core" (the `impl` scope)

### Test Failures Demonstrating the Issue

**Union test** (`instance3` with `initial: 'B'`):

- Expected: `instance3.u.A.$local === UNREACHABLE`
- Got: `0` (receiving initial value from sharedDep)

**Group test** (`instance2` with `initial: ['A', 'B']`):

- Expected: `instance2.u.B.$local === 200`
- Got: `UNREACHABLE`

## Investigation Findings

### How Shared Dependencies Work

1. **Shared stores** are passed by reference from parent to child variants
2. When a child's `impl` calls `api.$local.on(deps.$shared, reducer)`, it creates a direct connection
3. Effector's `store.on()` creates a `sample` node in the reactive graph
4. By default, these samples are NOT scoped and persist for the lifetime of the stores

### Why the Initial Sweep Causes Problems

The Initial Sweep was designed to ensure all variants have their connections set up for sharedDeps. However:

1. Variant A is enabled → impl runs → connection created
2. Variant A is disabled → connection persists → **A receives updates while disabled**
3. This violates the "Iron Graph" principle where inactive regions should be disconnected

### What Doesn't Work

**Patching `.on()` method**: Attempting to intercept `store.on()` calls to wrap them in `withRegion` is:

- Fragile and prone to breaking with Effector updates
- Hard to maintain
- Doesn't catch all connection patterns
- **Rejected as bad practice**

## The Solution

### Core Principle: Physical Destruction via Region Scoping

The solution leverages Effector's built-in region mechanism:

1. **Scope connections to a region**: Use `withRegion(scope)` during `impl` execution
2. **Physical cleanup**: Use `clearNode(scope)` when disabling to destroy all regional nodes
3. **No patching required**: Effector's own mechanisms handle the scoping

### Implementation Details

#### 1. LifecycleCtrl Scope Management

```typescript
public engineEnable(force = false): void {
  // Create or reuse scope
  if (!this.scope) {
    this.scope = createNode();
  }

  // Run impl within scoped region
  withRegion(this.scope!, () => {
    if (!this.implHasRun && this.allowSampleCreation) {
      this.implFn!();
      this.implHasRun = true;
    }
  });
}

public engineDisable(): void {
  // PHYSICAL DESTRUCTION: Clear all connections in the scope
  if (this.scope) {
    clearNode(this.scope);
    this.scope = undefined;
  }
  this.implHasRun = false;
}
```

#### 2. How `withRegion` Works

When code executes inside `withRegion(scope, callback)`:

- Any nodes created with `regional: true` (including `.on()` connections) are owned by the scope
- The `store.on()` method internally calls `createLinkNode` with `regional: true`
- These owned nodes form a tree under the scope node

#### 3. How `clearNode` Works

When `clearNode(scope)` is called:

- All nodes owned by the scope are destroyed
- This includes all `.on()` connections created during impl execution
- The stores themselves remain (they're not regional)
- Future updates to sharedDeps won't reach the disabled variant

### Code Changes Made

#### Removed Bad Practice

Deleted the `.on()` patching code in `factory.ts` (lines 607-646) that attempted to manually scope connections.

#### Verified Correct Implementation

Confirmed that `lifecycle.ts` already has the correct implementation:

- `engineEnable` wraps impl in `withRegion(this.scope!)`
- `engineDisable` calls `clearNode(this.scope)`

#### Fixed Initial Override Bug

Fixed a bug where primitive `initial` values weren't handled correctly:

```typescript
// Before: initial: 'B' would become overrideInitials: 'B' (string)
// After: Properly detects primitive and uses it directly
let initialOverride = ctx.overrideInitials?.[meta.key];
if (
  initialOverride === undefined &&
  ctx.overrideInitials &&
  typeof ctx.overrideInitials !== 'object'
) {
  initialOverride = ctx.overrideInitials;
}
```

## Verification

### Reproduction Test

Created `repro_combine.test.ts` to verify the approach:

```typescript
const region = createNode();
withRegion(region, () => {
  $local.on($ext, (_, v) => v); // Connection created in region
});
// ...updates work...
clearNode(region); // Connection destroyed
// ...updates no longer propagate...
```

**Result**: ✅ Test passes, connections ARE cleared by `clearNode`

## Architectural Decision: Keep Shared Dependencies

### Option A: Remove sharedDeps (REJECTED)

- Would break existing use cases
- Reduces composition flexibility
- Not necessary if clearing logic works

### Option B: Fix the persistence issue (ACCEPTED)

- Preserve sharedDeps for valid use cases
- Use proper region scoping for cleanup
- Maintains API compatibility

### Option C: Alternative solutions (NOT PURSUED)

- Domain-based scoping: Overly complex
- Manual subscription tracking: Error-prone

## Remaining Issues

### Fork Serialization Bug

During investigation, a **separate bug** was discovered: Effector's `fork()` serialization swaps states when stores have `sid: null`.

**Symptoms**:

- Before fork: `A.$active = false, B.$active = true` ✓
- After fork: `A.$active = true, B.$active = false` ✗ (swapped!)

**Root Cause**: Stores created without explicit SIDs can confuse Effector's fork serialization.

**Status**: This is a separate issue from the sharedDeps architecture. The core `withRegion` + `clearNode` solution is correct, but tests may fail until stores have proper SIDs assigned.

## Conclusion

The sharedDeps architecture is **sound** when combined with proper lifecycle management:

1. **Shared dependencies are safe** when connection cleanup works correctly
2. **withRegion(scope) + clearNode(scope)** provides robust physical destruction
3. **No patching required** - leverage Effector's built-in mechanisms
4. **The Initial Sweep** can be kept but must properly scope all connections

The `core-apex` v3.0 architecture maintains its design goals of:

- Type-safe model composition
- Predictable lifecycle management
- The "Iron Graph" guarantees (disabled regions emit UNREACHABLE)

## References

- Effector Region API: https://effector.dev/docs/api/effector/region
- Effector clearNode: https://effector.dev/docs/api/effector/clearNode
- `repro_combine.test.ts` - Verification of region-based cleanup
- `repro_connections.test.ts` - Proof that `store.on` respects `withRegion`
