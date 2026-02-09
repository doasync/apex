# Memory Leak Analysis Report: `packages/core-apex`

## 1. Executive Summary

**Mission Status:** SUCCESS / COMPLETED
**Protocol:** HARVARD ARCHITECTURE VERIFICATION
**Targets Analyzed:** `GeneratedAccessor`, `create()`, `LifecycleCtrl`, `INSTANCES` Cache

Following a comprehensive investigation into the memory safety of the `core-apex` implementation, it is confirmed that the Harvard Architecture (data-instruction separation) has effectively eliminated the critical memory leaks found in previous iterations (`core-advanced`/`experimental`).

All **26 tests** across the dedicated leak, stress, and performance suites have **PASSED**, demonstrating deterministic cleanup and O(N) memory scaling even under high-load recursive scenarios.

---

## 2. Critical Vulnerabilities Fixed

The following issues were identified during early testing of `core-apex` and have been definitively resolved:

### Issue #1: Accessor Cache Collision in `INSTANCES`

- **File**: [`packages/core-apex/src/accessor.ts`](packages/core-apex/src/accessor.ts)
- **Problem**: Recursive models sharing the same memory offset (but having different definitions) collided in the cache because it used only the `offset` as the key. This caused parent/child models to incorrectly return each other's accessors.
- **Fix**: Refactored the cache to use a nested `Map` structure: `Map<Offset, Map<AccessorClass, Instance>>`. This ensures unique identification by both memory location and accessor type.

### Issue #2: Memory Leak in Mode-Switching Cache

- **Files**: [`packages/core-apex/src/accessor.ts`](packages/core-apex/src/accessor.ts), [`packages/core-apex/src/lifecycle.ts`](packages/core-apex/src/lifecycle.ts)
- **Problem**: The `INSTANCES` cache (stored on the shared memory array) retained accessor instances for mode cases even after they were deactivated. Since these were strong references, garbage collection was prevented.
- **Fix**: Implemented the `purgeInstances(start, size)` function in [`lifecycle.ts`](packages/core-apex/src/lifecycle.ts) and integrated it into the `doSwitch` logic in [`factory.ts`](packages/core-apex/src/factory.ts). Old accessors are now explicitly purged from the cache when their region is deactivated.

---

## 3. Harvard Architecture Safety Analysis

The transition to a Harvard-inspired architecture introduces a fundamental shift in memory management:

### 3.1 Data-Instruction Separation

- **Instructions (The `AccessorClass` Prototype)**: Methods and property definitions are defined once on the prototype. This results in zero per-field memory overhead for model instances.
- **Data (The `memory` Array)**: State is stored in a contiguous, flat `unknown[]` array. This structure is extremely GC-friendly as it avoids the "thousand proxy" problem seen in the previous implementation.

### 3.2 `safeUnit` Proxy & Lifecycle Protection

To prevent "Zombie Logic" (side effects firing for deactivated models), all Effector units are wrapped in a `safeUnit` Proxy:

- **Detection**: It intercepts property access and function calls, throwing `⛔ ZOMBIE STATE DETECTED` if the associated `LifecycleCtrl` is inactive.
- **Efficiency**: It avoids strong references to the implementation logic when deactivated, facilitating the collection of the logic closure.
- **Stability**: It allows a whitelist of system properties (e.g., `kind`, `graph`, `sid`, `sid`) to bypass checks, ensuring the Effector runtime can maintain the graph without crashing during structural updates.

### 3.3 Comparative Improvement

| Feature               | `core-advanced` (Before)       | `core-apex` (After)                                |
| :-------------------- | :----------------------------- | :------------------------------------------------- |
| **Object Layout**     | Multiple small Proxies/Objects | Single flat Array per Model                        |
| **Cleanup**           | `clearNode()` only (risky)     | `clearNode()` + `purgeInstances()` (deterministic) |
| **Cache Growth**      | Unbounded Proxy Caches         | Scoped & Purgeable `INSTANCES` Cache               |
| **Zombie Protection** | Partial / Manual               | Native via `safeUnit` & `LifecycleCtrl`            |

---

## 4. Test Results Summary

### Memory Leak Suite ([`packages/core-apex/src/__tests__/leak.test.ts`](packages/core-apex/src/__tests__/leak.test.ts)) - ALL PASSED (6/6)

- **Phase A**: Simple Model GC (Verified collection of root instances).
- **Phase B**: Feature Cache Retention (Verified parent/child accessor collection).
- **Phase C**: Mode Switching Memory (Verified stale mode instances are purged and collected).
- **Phase D**: Recursive Hierarchy GC (Verified deep tree collection).
- **Phase E**: Subscription Retention (Verified logic closures are released).
- **Phase F**: `INSTANCES` Cache Check (Direct verification of cache size stability).

### Stress & Performance ([`packages/core-apex/__tests__/generics_stress.test.ts`](packages/core-apex/__tests__/generics_stress.test.ts)) - ALL PASSED (20/20)

- Verified stability under deep generic substitution (Map, Set, Promise).
- Verified memory scaling: **O(N)** with minimal overhead.
- **Access Speed**: Shallow (~97.48ns), Deep (~104.22ns) - demonstrates O(1) offset access.
- **Mode Switching Latency**: ~63μs per switch (including purging and reactivation).

---

## 5. Diagnostic Workflow

The following steps were used to verify memory stability during development:

1. **WeakRef Baselining**: Utilizing a `detectLeak` utility that tracks a `WeakRef` to a target object and triggers `global.gc()`.
2. **Phase-Based Regression**: Starting with minimal models and progressing to complex features, ensuring that `instances.size` in the `INSTANCES` map returns to baseline after destruction.
3. **Heap Analysis**: Using V8 heap snapshots to identify that the `GeneratedAccessor` objects were not being retained by logic closures or stale mode references.
4. **Subscriber Counting**: Verifying that the number of subscribers to source stores (used in mode groups) decreases correctly when `clearNode()` is called on the region.

---

## 6. Final Recommendations

The memory management system in `core-apex` is robust. Future development should:

1. Ensure all new logic units (stores/events) created within `impl` functions continue to be attached to the model's memory or defined within `walkAlloc` to benefit from automatic `safeUnit` wrapping.
2. Maintain the `purgeInstances` requirement for any custom lifecycle-managed regions introduced in the future.

---

**Status:** VALIDATED
**Date:** January 26, 2026
**Architecture:** Harvard-Apex V2
