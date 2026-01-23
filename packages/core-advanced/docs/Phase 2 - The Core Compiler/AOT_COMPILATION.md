# AOT Compilation & The Core Compiler

Ahead-of-Time (AOT) compilation is the cornerstone of the Harvard Architecture's performance. By shifting analysis from runtime to definition time, we achieve O(1) field access and O(N) update propagation.

## 1. The Core Principle: Phase Separation

To maintain AOT benefits, there must be a strict separation between the **Analysis Phase** and the **Instantiation Phase**.

### Analysis Phase (Definition Time)

- **Trigger**: When `model({ props, units })` is called.
- **Goal**: Synchronously generate a `ModelDescriptor`.
- **Tasks**:
  - Recursively analyze `units` to flatten the memory map.
  - Calculate exact memory offsets for every prop and nested unit.
  - Pre-generate an `AccessorClass` with prototype-based getters for O(1) access.
  - Cache the descriptor via `WeakMap`.

### Instantiation Phase (Runtime)

- **Trigger**: When `create(modelDef, overrides)` is called.
- **Goal**: Allocate and initialize memory as fast as possible.
- **Tasks**:
  - Allocate a single flat array: `new Array(descriptor.totalSize)`.
  - Hydrate slots using pre-calculated offsets.
  - **Zero Loops**: No iteration over the configuration object; only iteration over the pre-calculated schema and facet maps.
  - Instantiate the pre-generated `AccessorClass`.

## 2. AOT Constraints for the New API

The transition to the `props/units` API must strictly adhere to these constraints:

| Constraint                  | Description                                                                                                        |
| :-------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| **No Runtime Loops**        | `create()` must not loop over configuration keys. It uses the descriptor's schema instead.                         |
| **Deterministic Layout**    | The memory layout is a pure function of the static `props/units` structure. Overrides cannot change the structure. |
| **Fixed Offsets**           | Every piece of state has a fixed index in the flat memory array, calculated during `model()` call.                 |
| **Pre-generated Accessors** | Property getters are defined once on the class prototype, not per instance.                                        |

## 3. Handling Overrides

Overrides in the `create()` function are treated as **pure data**, not as structural modifications.

- **✅ Allowed**: Providing an initial value for a `define.store()` or injecting a pre-created effect for a `define.effect()`.
- **❌ Forbidden**: Injecting a new unit that wasn't defined in the `units` configuration, or changing the type of a prop.

## 4. Performance Goals

| Metric                 | Target                                 |
| :--------------------- | :------------------------------------- |
| **Field Access**       | ~0.5ns (Direct array index lookup)     |
| **Update Propagation** | O(N) (Linear stack execution)          |
| **L1 Cache Hit Rate**  | >95% (Due to contiguous memory layout) |

---

_The "Replace" strategy ensures that we don't have to maintain separate compilation paths for legacy and new APIs, allowing for a highly optimized, single-purpose compiler._
