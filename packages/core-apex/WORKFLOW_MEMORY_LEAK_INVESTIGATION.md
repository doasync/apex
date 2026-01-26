# Diagnostic Workflow for Memory Leak Investigation

This document outlines the systematic workflow for investigating and resolving memory leaks within the `core-apex` package, specifically focusing on the Harvard Architecture implementation.

## Section 1: Investigation Checklist

Follow these steps when a memory leak is suspected:

1.  **Review Architectural Constraints**:
    *   Study [`HARVARD_ARCHITECTURE.md`](../core-advanced/HARVARD_ARCHITECTURE.md) to understand the separation of data and instruction memory.
    *   Review [`AOT_COMPILATION.md`](../core-advanced/docs/Phase%202%20-%20The%20Core%20Compiler/AOT_COMPILATION.md) for compilation constraints.
2.  **Identify potential cache retention points**:
    *   Check `INSTANCES` maps in [`accessor.ts`](src/accessor.ts).
    *   Inspect proxy-based caches in [`lifecycle.ts`](src/lifecycle.ts).
    *   Verify subscription management for Effector units.
3.  **Analyze lifecycle management**:
    *   Trace the flow from `createNode` to `clearNode` in [`factory.ts`](src/factory.ts).
    *   Check for missing destroy logic in `LifecycleCtrl`.

## Section 2: Diagnostic Tools

The following tools are essential for monitoring and verifying memory health:

*   **`detectLeak()`**: Located in [`src/__tests__/utils/leak-detector.ts`](src/__tests__/utils/leak-detector.ts). Uses `WeakRef` to verify that objects are eligible for Garbage Collection.
*   **`getSubscriberCount()`**: Found in [`src/__tests__/utils/leak-utils.ts`](src/__tests__/utils/leak-utils.ts). Useful for monitoring the Effector graph and identifying unreleased subscriptions.
*   **Browser DevTools Memory Profiler**: Use "Heap Snapshot" and "Allocation Instrumentation on Timeline" for production-level debugging and identifying retention paths.

## Section 3: Common Memory Leak Patterns

Common patterns identified in `core-apex`:

*   **Accessor Cache Retention**: Feature or mode accessors being cached in `INSTANCES` without an explicit cleanup mechanism.
*   **Collision Bugs**: Using keys (like offsets or symbols) that aren't sufficiently unique, leading to incorrect accessor reuse and retained references.
*   **Subscription Retention**: Units created during model instantiation that are not unsubscribed when the instance is logically destroyed or purged from cache.

## Section 4: Testing Strategy

Apply a phased testing approach as seen in [`src/__tests__/leak.test.ts`](src/__tests__/leak.test.ts):

*   **Phase A: Naive Creation**: Simple create/destroy loops.
*   **Phase B: Feature Accessor Interaction**: Verifying that accessing features doesn't cause unexpected retention.
*   **Phase C: Mode Switching Stress**: Rapidly switching between modes (e.g., development vs. production) while checking memory.
*   **Phase D: Deep Nesting Scenarios**: Ensuring recursive models or deeply nested structures are correctly cleaned up.
*   **Phase E: Subscription Lifecycle**: Explicitly checking if subscriber counts return to baseline after destruction.
*   **Phase F: Direct Cache Inspection**: Manual assertions against `INSTANCES` Map size.

## Section 5: Harvard Architecture Specific Considerations

When working with Harvard Architecture in `core-apex`, keep in mind:

*   **Memory Layout**: The runtime state is a contiguous flat array.
*   **Fixed Offsets**: Offsets are pre-calculated during the AOT phase; the runtime should not be calculating new layout positions.
*   **Access Efficiency**: Access is $O(1)$ via array indexing, meaning the overhead should only reside in the `INSTANCES` cache.
*   **Data-Instruction Separation**: Ensure that the "instructions" (accessors/logic) do not hold onto "data" (instance state) longer than necessary.

## Section 6: Verification Evidence

Stability is confirmed when:

*   All leak tests pass when running with `node --expose-gc`.
*   Performance benchmarks in [`performance_harvard_architecture.test.ts`](src/__tests__/performance_harvard_architecture.test.ts) show $O(N)$ memory scaling.
*   Stress tests remain stable under high-frequency mode switching.
*   Heap snapshots show no growth in object counts for `Instance` or `Accessor` classes after cleanup.

## Section 7: Recovery Strategies

When a leak is found:

1.  **Identify the Retention Point**: Use `detectLeak` to narrow down which object is staying alive.
2.  **Implement Explicit Cleanup**: If the object is cached, use or implement a method like `purgeInstances()`.
3.  **Prevent Regression**: Add a specific phase to the leak test suite that mimics the discovered leak pattern.
4.  **Verify**: Re-run the diagnostic tests to ensure the heap returns to baseline.

## Section 8: Quick Reference

Key files for investigation:

*   [`packages/core-apex/src/accessor.ts`](src/accessor.ts) - `INSTANCES` cache and accessor resolution.
*   [`packages/core-apex/src/factory.ts`](src/factory.ts) - Node creation and mode switching logic.
*   [`packages/core-apex/src/lifecycle.ts`](src/lifecycle.ts) - `purgeInstances` and Proxy lifecycle management.
*   [`packages/core-apex/src/__tests__/utils/leak-detector.ts`](src/__tests__/utils/leak-detector.ts) - Leak detection utility.
