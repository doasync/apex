# Implementation Plan: Harvard Architecture Refactoring

## Objective

Refactor `packages/core-advanced` to implement the "Harvard Architecture" specification. This involves separating the **Model Definition (Instruction)** from the **Model Instance (Data)** to achieve a data-oriented, fixed-memory layout.

## Phase 1: Static Analysis & AOT Compilation (`model()`)

The `model()` function must be transformed from a configuration gatherer into an Ahead-of-Time (AOT) compiler that performs full static analysis of the model structure, including deep recursion into facets and variants.

### 1.1. Enhance `ModelDescriptor`

Update `ModelDescriptor` in `packages/core-advanced/src/model.ts` to fully describe the memory layout of variants and nested structures.

```typescript
export interface VariantDescriptor {
  tagOffset: Offset; // Offset for the active variant tag (string | null)
  // Map of variant names to their specific descriptors
  cases: Record<string, ModelDescriptor>;
}

export interface ModelDescriptor {
  // ... existing fields
  // Total slots required (Inputs + Extras + Facets + ALL Variants)
  totalSize: number;
  variants?: VariantDescriptor;
}
```

### 1.2. Implement Recursive Analysis (`analyzeModel`)

Refactor `analyzeModel` to recursively calculate offsets and sizes.

- **Inputs/Extras**: Assign sequential offsets.
- **Facets**: Recursively call `analyzeModel` (or `analyzeFacet`). The facet's `totalSize` is added to the current offset.
- **Variants (Concatenation Strategy)**:
  1.  Reserve a slot for the `tag` (active variant name).
  2.  Iterate through all defined `cases` in the variant config.
  3.  For each case, recursively analyze its shape to get a `ModelDescriptor`.
  4.  Assign the current `totalOffset` as the `baseOffset` for this variant case.
  5.  Increment `totalOffset` by the `caseDescriptor.totalSize`.
  6.  **Crucial**: This reserves memory for _all_ variants sequentially (Concatenation), ensuring O(1) switching and state preservation.

### 1.3. Generate Optimized Accessor Classes

Instead of a generic `Accessor` class, `model()` should generate a specialized class (or prototype definition) optimized for the specific model structure.

- **Base Fields**: Define getters using fixed indices `memory[baseOffset + fieldOffset]`.
- **Facets**: Define getters that return a **new Accessor** for the facet, pointing to `memory` but with `baseOffset + facetOffset`.
- **Caching**: Facet accessors should be cached on the instance to avoid garbage collection churn (`this._facets[key]`).

## Phase 2: Fixed-Memory Instantiation (`create()`)

The `create()` function in `packages/core-advanced/src/instance.ts` must be stripped of dynamic logic. It should become a "dumb" allocator.

### 2.1. Flat Array Allocation

- Allocate a single `Array(descriptor.totalSize)`.
- This array will hold _everything_: Stores, Events, and Refs for the model, its facets, and **all** its variants.

### 2.2. Linear Initialization (Hydration)

Implement a linear pass to initialize the memory slots.

1.  **Iterate Schema**: Initialize inputs/extras.
    - If `config.input` provides a value, use it.
    - Else use `field.initial`.
    - Create `Store` or `Event` and place it in `memory[offset]`.
2.  **Iterate Facets**: Recursively initialize facets.
    - Pass the _same_ memory array.
    - Pass the pre-calculated offset.
3.  **Iterate Variants**: Initialize **ALL** variants.
    - Unlike the current implementation which might be lazy, the Harvard Architecture (V1) dictates pre-allocation.
    - Iterate through `descriptor.variants.cases`.
    - For each case, run the initialization logic for its fields at the correct offset.
    - _Note_: Logic/Subscriptions for variants (the "Control Plane") might still be lazy/reactive (using `sample` on the tag), but the _Data Plane_ (Memory) is fully allocated.

### 2.3. Return Accessor

- Return `new descriptor.AccessorClass(memory)`.

## Phase 3: Accessor Layer & Polymorphism

### 3.1. Base Accessor

The object returned by `create()` allows access _only_ to the common schema (Inputs, Extras, Facets). It does **not** expose variant-specific fields directly on the root object to prevent "Union Hell".

### 3.2. Variant Accessor (via `match`)

Accessing variant-specific data requires the `match` operator or a specific `variant` accessor.

- **`match` Operator**:
  - Reads the `tag` from `memory[tagOffset]`.
  - Selects the correct `case` descriptor.
  - Returns/Passes an **Accessor** for that specific variant to the callback.
  - This Variant Accessor uses the same memory array but offset to the variant's region.

### 3.3. Internal Variant Switching

- The `tag` slot in memory (`Store<string | null>`) drives the logic.
- When the tag changes, the _Control Plane_ (active subscriptions) might switch (RAII), but the _Data Plane_ remains static (the stores are always there).

## Phase 4: Implementation Steps

1.  **Refactor `define.ts` & `facet.ts`**: Ensure they support the recursive analysis requirements (mostly already done, but double-check `FacetDescriptor`).
2.  **Rewrite `model.ts`**:
    - Implement `analyzeVariants`.
    - Implement `generateAccessorClass` to handle variant offsets.
3.  **Rewrite `instance.ts`**:
    - Remove dynamic `combine`/`sample` logic for field creation.
    - Implement the linear `initializeState` for the flat array.
4.  **Update `keyval.ts`**:
    - Ensure it works with the new `Accessor` instances (it currently uses Proxies, which might need adjustment or can be simplified if Accessors are robust).

## Diagram: Memory Layout

```mermaid
graph LR
    subgraph Memory Array
    Input[Input: Status]
    Extra[Extra: Counter]
    FacetA[Facet: User (Name, Role)]
    Tag[Variant Tag]
    VarA[Variant: Guest (Empty)]
    VarB[Variant: Admin (Perms, Log)]
    end

    Input --- Extra --- FacetA --- Tag --- VarA --- VarB
```

## Migration Note

This refactoring breaks internal compatibility but maintains the public API surface of `model()`, `create()`, and `keyval()`. Existing tests in `apps/fast-food` should be used to verify the new implementation.
