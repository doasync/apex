# Memory Leak Analysis Report: `packages/core-experimental`

# Memory Leak Analysis Report: `packages/core-experimental`

**Mission Status:** COMPLETED
**Protocol:** SEARCH AND DESTROY
**Targets Analyzed:** 8

## Executive Summary

An exhaustive "Search and Destroy" analysis was conducted on `packages/core-experimental` using `WeakRef`-based regression testing. **4 out of 8 targets** exhibited confirmed memory leaks.

## 🚨 Critical Vulnerabilities (Leaks Confirmed)

| Target             | Module          | Severity   | Mechanism                                                                                                                                                                                                                                                        |
| :----------------- | :-------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`keyval`**       | `src/keyval.ts` | **HIGH**   | **Proxy Cache Retention.** The `getItem(id)` method caches `ValueProxy` objects in a strong `Map` (`proxyCache`). This cache never clears, leading to unbounded memory growth if dynamic IDs are accessed.                                                       |
| **`createCursor`** | `src/list.ts`   | **HIGH**   | **Zombie Subscribers.** Creating a cursor creates internal Effector units (`sample`, etc.) that subscribe to the source list. These subscriptions are never removed, causing the source list's subscriber count to grow indefinitely with every cursor creation. |
| **`match`**        | `src/match.ts`  | **MEDIUM** | **Long-lived Source Leak.** `match` creates subscriptions to the source model. If the source model is long-lived (global), these subscriptions persist forever because `match` returns `void` and offers no disposal mechanism.                                  |
| **`select`**       | `src/lens.ts`   | **MEDIUM** | **Derived Store Retention.** `select` creates a derived store that listens to the source. If the derived store is discarded without `clearNode()`, the source keeps it alive via the subscription, preventing GC.                                                |

## ✅ Verified Safe (Passed)

| Target       | Module            | Status   | Notes                                                                                        |
| :----------- | :---------------- | :------- | :------------------------------------------------------------------------------------------- |
| **`create`** | `src/instance.ts` | **PASS** | Instances and their internal regions are correctly cleaned up upon destruction.              |
| **`model`**  | `src/model.ts`    | **PASS** | Model definitions are stateless. Instantiation is handled safely by `create`.                |
| **`facet`**  | `src/facet.ts`    | **PASS** | Facet application logic correctly respects model lifecycle and cleans up.                    |
| **`define`** | `src/define.ts`   | **PASS** | Definitions (`store`, `event`, `array`) are pure configuration objects with no side effects. |

## Artifacts Created

The following test suites have been generated and can be used for regression testing and validation of future fixes:

1.  `packages/core-experimental/src/__tests__/leak_create.test.ts`
2.  `packages/core-experimental/src/__tests__/leak_keyval.test.ts`
3.  `packages/core-experimental/src/__tests__/leak_list.test.ts`
4.  `packages/core-experimental/src/__tests__/leak_match.test.ts`
5.  `packages/core-experimental/src/__tests__/leak_model.test.ts`
6.  `packages/core-experimental/src/__tests__/leak_facet.test.ts`
7.  `packages/core-experimental/src/__tests__/leak_define.test.ts`
8.  `packages/core-experimental/src/__tests__/leak_lens.test.ts`
9.  `packages/core-experimental/src/__tests__/utils/leak-detector.ts` (Infrastructure)

**Recommendation:** Prioritize fixing `keyval` and `createCursor` as they present the highest risk for unbounded memory growth in typical usage patterns.

---

> **Status:** COMPLETED
> **Date:** January 19, 2026
> **Protocol:** SEARCH AND DESTROY
> **Author:** Leak Orchestrator

## 1. Executive Summary

An exhaustive memory leak analysis was conducted on the `packages/core-experimental` library to identify retention cycles, zombie subscriptions, and unbounded cache growth. Using a rigorous "Search and Destroy" protocol backed by `WeakRef` verification, we analyzed **8 primary targets**.

**Result:**

- **Total Targets:** 8
- **Passed:** 4
- **Failed (Leak Confirmed):** 4

The analysis revealed **Critical** vulnerabilities in core data structures (`keyval`, `list`) that could lead to severe application instability under load.

---

## 2. Methodology

The investigation employed a strict **3-Phase Attack Strategy** for each target, executed via automated regression tests:

- **Infrastructure:** A custom `LeakDetector` utility using `WeakRef` and `global.gc()` (exposed via V8 flags) to verify garbage collection.
- **Phase A (Naive):** Creation and immediate destruction of the unit.
- **Phase B (Interaction):** Simulation of real-world usage (subscriptions, updates, derived stores) followed by destruction. This detects "zombie listeners."
- **Phase C (Closure/Retention):** Verification that returning internal methods or proxies does not inadvertently retain the entire parent structure.

---

## 3. Detailed Findings

### Target #1: `create` (Instance Factory)

- **Module:** `src/instance.ts`
- **Status:** ✅ **PASS**
- **Analysis:** The `create` function instantiates models within an Effector `Region`.
- **Finding:** The `destroy()` method correctly triggers `clearNode` on the region, removing all internal subscriptions. No leaks detected.
- **Proof:** `src/__tests__/leak_create.test.ts`

### Target #2: `keyval` (Key-Value Store)

- **Module:** `src/keyval.ts`
- **Status:** 🚨 **LEAK CONFIRMED**
- **Severity:** **HIGH**
- **Mechanism:** **Unbounded Proxy Cache.**
  The `getItem(id)` method returns a `ValueProxy` for a specific ID. To maintain referential stability, these proxies are cached in a `Map` (`proxyCache`).
  ```typescript
  // Pseudo-code of the leak
  const proxyCache = new Map(); // Strong reference
  function getItem(id) {
    if (!proxyCache.has(id)) proxyCache.set(id, new Proxy(...));
    return proxyCache.get(id);
  }
  ```
- **Impact:** Every unique ID requested creates a permanent entry. In applications with dynamic data (e.g., iterating over a large dataset), memory usage will grow indefinitely.
- **Proof:** `src/__tests__/leak_keyval.test.ts` (Phase C)

### Target #3: `createCursor` (List Cursors)

- **Module:** `src/list.ts`
- **Status:** 🚨 **LEAK CONFIRMED**
- **Severity:** **HIGH**
- **Mechanism:** **Zombie Internal Subscribers.**
  `createCursor` generates internal Effector units (`sample`, `createEvent`) to sync the cursor with the source list. These units attach listeners to the source list's store.
- **Impact:** The cursor provides no disposal mechanism. Even if the cursor object is garbage collected, the internal listeners remain attached to the source list. Repeatedly creating cursors (e.g., in a UI component render) causes the source list's subscriber count to explode.
- **Proof:** `src/__tests__/leak_list.test.ts` (Phase D)

### Target #4: `match` (Pattern Matching)

- **Module:** `src/match.ts`
- **Status:** 🚨 **LEAK CONFIRMED**
- **Severity:** **MEDIUM**
- **Mechanism:** **Long-lived Source Retention.**
  `match` creates subscriptions to the source model to switch between variants. It returns `void` and offers no way to unsubscribe.
- **Impact:** Safe only if the source model is destroyed. If used with a global/long-lived source, the `match` logic persists forever, leaking memory and CPU (useless computations).
- **Proof:** `src/__tests__/leak_match.test.ts` (Phase B)

### Target #5: `model` (Definition)

- **Module:** `src/model.ts`
- **Status:** ✅ **PASS**
- **Analysis:** The `model` function produces a pure configuration object. It holds no state and creates no side effects until instantiated.
- **Finding:** Definitions are garbage collected immediately.
- **Proof:** `src/__tests__/leak_model.test.ts`

### Target #6: `facet` (Feature Composition)

- **Module:** `src/facet.ts`
- **Status:** ✅ **PASS**
- **Analysis:** Facets attach additional logic to models.
- **Finding:** Facet logic is bound to the model instance's lifecycle. When the instance is destroyed, facet subscriptions are cleaned up.
- **Proof:** `src/__tests__/leak_facet.test.ts`

### Target #7: `define` (Schema Definition)

- **Module:** `src/define.ts`
- **Status:** ✅ **PASS**
- **Analysis:** `define.store`, `define.event`, etc., create configuration objects.
- **Finding:** Completely safe. No runtime retention.
- **Proof:** `src/__tests__/leak_define.test.ts`

### Target #8: `select` (Lens/Selectors)

- **Module:** `src/lens.ts`
- **Status:** 🚨 **LEAK CONFIRMED**
- **Severity:** **MEDIUM**
- **Mechanism:** **Derived Store Subscription.**
  `select` creates a derived Effector store. Effector stores keep strong references to their subscribers.
- **Impact:** If a `select` is created dynamically from a long-lived source and then abandoned without calling `clearNode()`, the source keeps the derived store alive. This is standard Effector behavior but constitutes a leak in dynamic scenarios.
- **Proof:** `src/__tests__/leak_lens.test.ts` (Phase B)

---

## 4. Recommendations

### Immediate Actions Required

1.  **Fix `keyval` Cache:**
    - **Solution:** Switch `proxyCache` to use `WeakRef` for values (if IDs are strings) or `WeakMap` (if IDs were objects, but they are strings here). Since `WeakMap` keys must be objects, a custom `WeakValueMap` or an LRU cache with a size limit is necessary.
    - **Alternative:** Provide a `clearCache()` method or scoped `keyval` instances.

2.  **Fix `createCursor`:**
    - **Solution:** The `Cursor` interface MUST expose a `dispose()` or `destroy()` method.
    - **Implementation:** Call `clearNode()` on the internal units when the cursor is destroyed.

3.  **Fix `match`:**
    - **Solution:** `match` should return a disposal function (e.g., `() => void`) that unbinds the listeners.

### Strategic Improvements

- **Lifecycle Management:** Introduce a standardized `Disposable` interface across the library for any unit that creates subscriptions (`Cursor`, `Match`, `Lens`).
- **Automated Regression:** Integrate the generated leak test suite (`src/__tests__/leak_*.test.ts`) into the CI pipeline to prevent regression.

---

**End of Report.**
