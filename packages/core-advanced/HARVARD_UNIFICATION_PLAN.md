# Harvard Architecture Unification Plan: API & Engine

## Executive Summary

The goal of this plan is to unify the **developer experience** of the experimental `new-model.ts` API with the **performance and stability** of the `core-advanced` "Harvard Architecture" implementation.

- **Frontend**: `new-model.ts` API (`props`, `units`, `impl` based composition).
- **Backend**: Harvard Architecture (AOT compilation, Flat Memory Array, O(1) Accessors).

This unification solves the "Recursive vs. Flat" inconsistency by treating the `new-model` structure as a compilation target for the Harvard engine.

## 1. Architectural Alignment

| Feature        | New Model API (Target DX) | Harvard Engine (Current Impl) | Unified Approach                                          |
| :------------- | :------------------------ | :---------------------------- | :-------------------------------------------------------- |
| **Structure**  | `props`, `units`, `impl`  | `input`, `extra`, `facets`    | Map `props` -> `schema`, `units` -> `facets`.             |
| **Memory**     | Recursive Scope Objects   | Flat `unknown[]` Array        | Use Flat Array, but expose nested Accessor API (Refs?).   |
| **Definition** | `define.store/event/val`  | `StoreDef`, `EventDef`        | Merge definitions into `define.ts`.                       |
| **Variants**   | N/A (Implicit)            | Explicit `VariantDescriptor`  | Replace explicit variants with just using another models. |
| **Injection**  | `overrides` object        | Partial Support               | Implement Path-to-Offset mapping for injections.          |

## 2. Implementation Phases

### Phase 1: Unify Definitions

We need a single source of truth for "what a model is made of".

1.  **Update `packages/core-advanced/src/define.ts`**:
    - Add `val<T>(value: T)`: Constant configuration values.
    - Add `derived<T>()`: For stores that _must_ be injected (no default).
    - Add `effect<P, D, F>()`: For side-effect interfaces.
    - Ensure existing `store` and `event` definitions are compatible with the new API style.

### Phase 2: Refactor Compiler (`model.ts`)

The `model()` function currently expects `input`/`facets`. It must be updated to accept the `new-model` configuration style.

1.  **Update `ModelConfig` Interface**:
    ```typescript
    interface ModelConfig<Props, Units, Result> {
      props?: Props;
      units?: Units;
      impl?: (scope: Scope<Props, Units>) => Result;
    }
    ```
2.  **Update `analyzeModel`**:
    - Treat `props` as the source for `schema` (Stores, Events, Refs).
    - Treat `units` as the source for `facets` (Recursively analyze).
    - Calculate `totalSize` and offsets based on this traversal.
3.  **Generate Accessor**:
    - Ensure the generated Accessor mimics the nested structure of `units`.
    - E.g., `instance.unitA.subUnitB.$store` should resolve to the correct offset.

### Phase 3: Refactor Factory (`instance.ts`)

The runtime creation process needs to bridge the gap between the flat memory and the tree-like API.

1.  **Update `create()`**:
    - Allocate the flat memory array (`new Array(descriptor.totalSize)`).
    - **Hydration**: Initialize definitions from `props` into the memory array.
    - **Unit Recursion**: Instead of recursively _creating_ objects, recursively _access_ the memory regions using the pre-calculated offsets.
2.  **Scope Construction**:
    - The `impl` function expects a `scope` object.
    - Construct this `scope` by creating a lightweight proxy/accessor wrapper around the memory region for the current model.

### Phase 4: Dependency Injection (Overrides)

The `new-model` API relies heavily on `overrides` for testing and composition.

1.  **Implement `override` utility from new-model.ts**:
    - Function to parse dot-notation paths (`"engine.left.$rpm"`).
    - Map these paths to the internal structure of the `Model`.
2.  **Runtime Injection**:
    - In `create()`, when initializing memory, check for overrides.
    - If an override exists for a path, use the provided value (Store/Event) instead of creating a new one.

### Phase 5: Variant Support

Bring the powerful Variant/Polymorphism engine from Harvard into the new API.

1.  **Try to find a way to replace `variant`**:
    - Allow defining a specific unit or prop as a "Switchable" point.
    - Use the `tag` approach (store string value determines active variant).
2.  **Concatenation Strategy**:
    - Ensure all variant possibilities are pre-allocated in memory (as per Harvard spec) to allow zero-allocation switching.

## 3. Migration Strategy

1.  **Create "Next" Module**: Work in `packages/core-advanced/src/next/` (or similar) to avoid breaking existing `model.ts` consumers immediately.
2.  **Port Tests**: Move the robust test suite from `new-model.ts` and its tests starting from "new_model\*" (the "Pilot" example) to the new implementation.
3.  **Verify Performance**: Run the `comprehensive_benchmark.test.ts` against the new implementation to ensure no regression.
4.  **Replace**: Once verified, swap the contents of `model.ts`/`instance.ts` with the new implementation.
