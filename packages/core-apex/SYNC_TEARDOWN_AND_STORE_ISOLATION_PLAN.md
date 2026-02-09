# Synchronous Teardown & Store Isolation Implementation Plan

## Problem Summary

The current microtask-based (async) teardown causes a critical issue: when switching modes, stores set to `UNREACHABLE` leak into samples that are still executing in the same event loop tick. This happens because:

1. `clearNode` clears outgoing connections (`node.next`) but doesn't stop updates already queued in effector's kernel
2. Shared stores passed by reference in `deps` continue firing to their connected nodes
3. The losing model's sample receives `UNREACHABLE` from `api.$intensity` before teardown completes

## Root Cause Analysis

### Current Flow (Broken)

```
updateScore(0) called
  └─ $score changes to 0
      └─ Mode switching triggered
          └─ setMode('draw') called
              └─ engineDisable() for losing variant (async/clearNode)
                  └─ clearNode(losing.scope)  // clears next/seq arrays
                      └─ BUT $score change propagates to losing model's sample
                          └─ sample fires with api.$intensity = UNREACHABLE  // ERROR!
```

### Why Shared Deps Bypass Protection

When using identity sharing for stores:

```typescript
deps: {
  $score: define.store(0),  // Passed by reference
}
```

The external `$score` store keeps firing to its `next` array (which contains the variant's internal wiring). `clearNode` on the variant's scope doesn't affect the external store.

## Solution: Store Isolation + Synchronous Teardown

### Core Principle

**Events, Actions, Effects**: Passed by reference (identity sharing) - these are signals, not state

**Stores**: Create separate instances, synchronized via `sample` during dependency injection (handled internally by factory)

### Implementation Strategy

#### 1. Store Synchronization Pattern (Internal Factory Logic)

When a store is passed in deps, the factory creates a separate instance and sets up synchronization:

```typescript
// User code - simple, clean interface
const child = create(ChildModel, {
  deps: {
    $score: api.$score,  // Just pass the store reference
  },
});

// INTERNAL factory behavior (invisible to user):
// 1. Child gets its OWN store instance (not shared reference)
// 2. Factory sets up sample synchronization internally (Parent → Child, one-way)
// 3. When parent store updates, child store receives the value via sample
// 4. No direct reference sharing - isolation is maintained
```

**Clarification**: The synchronization happens internally in the factory, not manually in user code. The user simply passes the store reference in `deps`, and the factory handles creating the isolated child store and setting up the `sample`-based synchronization.

#### 2. Factory Implementation Details

**File**: `packages/core-apex/src/factory.ts`

In `injectDependenciesRecursive`:

```typescript
private injectDependenciesRecursive(
  parentInstance: any,
  childModel: any,
  childOffset: number,
  specificDeps?: Record<string, any>,
) {
  const childConfig = childModel._config || {};
  const childDesc = childModel.$descriptor || analyzeModel(childConfig);
  
  // Track synchronizations for this child (for cleanup on disable)
  const childSyncs: Array<Subscription> = [];
  
  if (childConfig.deps) {
    for (const depKey in childConfig.deps) {
      const depDef = childConfig.deps[depKey];
      const sourceUnit = specificDeps?.[depKey] || parentInstance[depKey];
      
      if (is.store(depDef) && is.store(sourceUnit)) {
        // Create child's OWN store instance (isolation!)
        const childStore = createStore(sourceUnit.getState());
        
        // Set up INTERNAL synchronization (parent → child, one-way)
        const sync = sample({
          clock: sourceUnit,
          target: childStore,
        });
        
        childSyncs.push(sync);
        
        // Store child's own store at child's memory offset
        this.memory[childOffset + offset] = childStore;
      } else {
        // Events, actions, effects - pass by reference (identity sharing)
        this.memory[childOffset + offset] = sourceUnit;
      }
    }
  }
  
  // Store synchronizations on instance for cleanup on disable
  parentInstance.__.syncs = childSyncs;
}
```

#### 3. Synchronous Teardown

**File**: `packages/core-apex/src/lifecycle.ts`

Remove the async/microtask teardown and make it synchronous:

```typescript
// BEFORE (Async - problematic)
engineDisable() {
  this.isActive = false;
  this.isActiveStore.setState(false);
  
  // Async cleanup - problematic
  this.destroyTimer = queueMicrotask(() => {
    clearNode(this.scope);
  });
}

// AFTER (Sync - clean)
engineDisable() {
  // 1. Mark as inactive first
  this.isActive = false;
  this.isActiveStore.setState(false);
  
  // 2. Clear all synchronizations FIRST (stop data flow)
  this.clearSynchronizations();
  
  // 3. Then clear the scope synchronously
  clearNode(this.scope);
}

private clearSynchronizations() {
  // Remove all sample-based syncs to stop parent → child data flow
  if (this.syncs) {
    for (const sync of this.syncs) {
      if (sync.unsubscribe) sync.unsubscribe();
    }
    this.syncs = [];
  }
}
```

### Breaking Changes

1. **Store identity changes**: `deps.$score === parent.$score` will be `false` (they are separate instances)
2. **Unidirectional sync**: Child stores receive updates from parent, but changes to child store don't flow back (by design)

## Testing Strategy

1. **Test sync teardown**: Verify clearNode runs synchronously
2. **Test store isolation**: Verify child and parent have separate internal store instances
3. **Test UNREACHABLE prevention**: Verify no UNREACHABLE leaks during mode switch
4. **Test game-apex**: Verify the original issue is fixed

## Files to Modify

| File | Changes |
|------|---------|
| `packages/core-apex/src/factory.ts` | Modify `injectDependenciesRecursive` to create separate store instances and set up internal synchronization |
| `packages/core-apex/src/lifecycle.ts` | Make teardown synchronous, add sync cleanup before `clearNode` |
| `packages/core-apex/src/types.ts` | Update types if needed for sync tracking |

## Verification

After implementation, verify:

1. game-apex mode switching works without UNREACHABLE leaking errors
2. Core tests pass
3. No async timing issues in teardown
4. Store isolation works - child and parent have separate instances

## Example Flow After Fix

```
updateScore(0) called
  └─ $score changes to 0
      └─ Mode switching triggered
          └─ setMode('draw') called
              └─ engineDisable() for losing variant (SYNC)
                  ├─ clearSynchronizations()  // STOP data flow first
                  │   └─ Unsubscribe from parent → child sample
                  └─ clearNode(losing.scope)  // Now safe to clear
                      └─ Child's sample doesn't execute
                          └─ No UNREACHABLE leak! ✅
```
