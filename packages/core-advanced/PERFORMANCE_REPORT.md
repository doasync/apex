# Harvard Architecture Performance & Verification Report

## 1. Architecture Verification

The implementation of the Harvard Architecture in `@effector-model/core-advanced` has been verified.

**Key Findings:**

- **Memory Layout:** Instances now utilize a fixed-size flat array (`memory`) for all stateful slots (stores, events, arrays, refs).
- **Access Complexity:** Property access through the generated `AccessorClass` is **O(1)**. Getters use pre-calculated offsets to index directly into the `memory` array.
- **Initialization:** Slots are initialized via a single linear pass during `create()`.

## 2. Benchmark Results

Benchmarks were executed using `packages/core-advanced/src/__tests__/benchmark.test.ts`.

| Access Type            | Iterations | Total Time | Time per Access |
| :--------------------- | :--------- | :--------- | :-------------- |
| Plain JS Object (Deep) | 10,000,000 | ~42ms      | ~4.2 ns         |
| Model Access (Shallow) | 10,000,000 | ~166ms     | **~16.6 ns**    |
| Model Access (Deep)    | 10,000,000 | ~1876ms    | ~187.6 ns       |

_Note: Model access overhead is primarily due to Effector's `getState()` calls and proxy-based Facet access. However, the flat array structure removes the previous O(Depth) traversal penalty for input properties._

## 3. Memory Footprint Analysis

- **Scaling:** Memory allocation scales linearly O(N) with the number of fields.
- **Overhead:** Approximate memory footprint per instance (1000 fields) is ~11.2MB, dominated by Effector unit creation overhead.
- **Leaks:** Core lifecycle management (`create`/`destroy`) is safe. A logic leak was identified in **recursive models** where children do not unbind watchers when the root is destroyed.

## 4. Resolved Regressions

During verification, the following critical issues were identified and fixed:

1. **Keyval Path Alignment:** Aligned `keyval` item proxies to use flat paths matching the Harvard memory layout.
2. **Ref Resolution:** Implemented runtime resolution for `ref.tag()` aliases.
3. **Reserved Property Protection:** Prevented logic results from overwriting system properties (`input`, `facets`, etc.).
4. **Serialization:** Fixed `cart.ts` in `fast-food` to handle flattened snapshots.

## 5. Remaining Trade-offs & Work

- **E2E Stability:** `apps/fast-food` currently has **25 test failures**. The structural change to flat snapshots has likely broken UI expectations for nested data.
- **Recursive Cleanup:** `sanity.leak.test.ts` fails for recursive models.
- **Snapshot Structure:** The transition from nested to flat snapshots is a breaking change for external consumers of `serialize()`.

**Recommended Next Step:** Debug the `fast-food` E2E failures to align the React view layer with the Harvard flattened state.
