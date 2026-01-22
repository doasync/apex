Based on my review of the file, there are two places where "Phase 2" and "Phase 3" are mentioned. Let me provide you with the complete content of both interpretations:

---

## Phase 2 & 3 from Section 2: Implementation Phases (Core Technical Specification)

### Phase 2: Refactor Compiler (`model.ts`)

The `model()` function currently expects `input`/`facets`. It must be updated to accept the `new-model` configuration style.

1. **Update `ModelConfig` Interface**:
   ```typescript
   interface ModelConfig<Props, Units, Result> {
     props?: Props;
     units?: Units;
     impl?: (scope: Scope<Props, Units>) => Result;
   }
   ```
2. **Update `analyzeModel`**:
   - Treat `props` as the source for `schema` (Stores, Events, Refs).
   - Treat `units` as the source for `facets` (Recursively analyze).
   - Calculate `totalSize` and offsets based on this traversal.
3. **Generate Accessor**:
   - Ensure the generated Accessor mimics the nested structure of `units`.
   - E.g., `instance.unitA.subUnitB.$store` should resolve to the correct offset.

### Phase 3: Refactor Factory (`instance.ts`)

The runtime creation process needs to bridge the gap between the flat memory and the tree-like API.

1. **Update `create()`**:
   - Allocate the flat memory array (`new Array(descriptor.totalSize)`).
   - **Hydration**: Initialize definitions from `props` into the memory array.
   - **Unit Recursion**: Instead of recursively _creating_ objects, recursively _access_ the memory regions using the pre-calculated offsets.
2. **Scope Construction**:
   - The `impl` function expects a `scope` object.
   - Construct this `scope` by creating a lightweight proxy/accessor wrapper around the memory region for the current model.

---

## Phase 2 & 3 from Section 7: Implementation Roadmap (Task Breakdown)

### Phase 2: Model Refactoring (Week 3-4)

- [ ] Extend `model()` to accept `props`, `units`, `impl` signature
- [ ] Update `analyzeModel()` to handle new config structure
- [ ] Modify `create()` to build from new config format
- [ ] Maintain backward compatibility with existing `input`/`facets`

### Phase 3: Keyval Integration (Week 5-6)

- [ ] Create unified `union()` type for polymorphic models
- [ ] Port `keyval()` to work with new-model definitions
- [ ] Add LensProxy pattern preservation
- [ ] Write migration tests for cart model

---

## Summary of Requirements & Tasks

### Phase 2 (Refactor Compiler) - Requirements:

1. **New Interface**: Create `ModelConfig<Props, Units, Result>` with `props`, `units`, and `impl` fields
2. **Schema Mapping**: Map `props` → `schema` and `units` → `facets` during analysis
3. **Offset Calculation**: Calculate `totalSize` and offsets through recursive traversal
4. **Accessor Generation**: Generate accessor that mimics nested `units` structure with O(1) offset resolution

### Phase 2 (Refactor Compiler) - Implementation Tasks:

- Update `ModelConfig` interface in [`model.ts`](packages/core-advanced/src/model.ts)
- Refactor `analyzeModel()` to accept new configuration structure
- Implement mapping from `props` to `schema` (Stores, Events, Refs)
- Implement recursive analysis of `units` for facet mapping
- Generate accessor that supports nested paths like `instance.unitA.subUnitB.$store`

### Phase 3 (Refactor Factory) - Requirements:

1. **Flat Memory Allocation**: Allocate `new Array(descriptor.totalSize)` for memory array
2. **Hydration**: Initialize definitions from `props` into the memory array
3. **Non-Recursive Creation**: Instead of recursively creating objects, recursively access pre-calculated memory regions
4. **Scope Construction**: Build lightweight proxy/accessor wrapper for `scope` object expected by `impl` function

### Phase 3 (Refactor Factory) - Implementation Tasks:

- Update `create()` function in [`instance.ts`](packages/core-advanced/src/instance.ts)
- Allocate flat memory array using descriptor's `totalSize`
- Implement hydration logic for `props` definitions
- Replace recursive object creation with recursive memory region access
- Construct `scope` object using proxy/accessor pattern for the memory region

### Key Implementation Details:

- **No Runtime Loops**: Use pre-calculated offsets for O(1) access instead of runtime traversal
- **Backward Compatibility**: Maintain existing `input`/`facets` support during transition
- **Proxy/Accessor Pattern**: Use lightweight wrapper to bridge flat memory with tree-like API
- **Type Safety**: Ensure generated accessor maintains type information from `Props` and `Units` generics

---

I've extracted and summarized Phase 2 and Phase 3 from the HARVARD_UNIFICATION_PLAN.md file.

## Complete Phase 2 & 3 Content (Section 2)

### Phase 2: Refactor Compiler (`model.ts`)

The `model()` function currently expects `input`/`facets`. It must be updated to accept the `new-model` configuration style.

1. **Update `ModelConfig` Interface**:
   ```typescript
   interface ModelConfig<Props, Units, Result> {
     props?: Props;
     units?: Units;
     impl?: (scope: Scope<Props, Units>) => Result;
   }
   ```
2. **Update `analyzeModel`**:
   - Treat `props` as the source for `schema` (Stores, Events, Refs).
   - Treat `units` as the source for `facets` (Recursively analyze).
   - Calculate `totalSize` and offsets based on this traversal.
3. **Generate Accessor**:
   - Ensure the generated Accessor mimics the nested structure of `units`.
   - E.g., `instance.unitA.subUnitB.$store` should resolve to the correct offset.

### Phase 3: Refactor Factory (`instance.ts`)

The runtime creation process needs to bridge the gap between the flat memory and the tree-like API.

1. **Update `create()`**:
   - Allocate the flat memory array (`new Array(descriptor.totalSize)`).
   - **Hydration**: Initialize definitions from `props` into the memory array.
   - **Unit Recursion**: Instead of recursively _creating_ objects, recursively _access_ the memory regions using the pre-calculated offsets.
2. **Scope Construction**:
   - The `impl` function expects a `scope` object.
   - Construct this `scope` by creating a lightweight proxy/accessor wrapper around the memory region for the current model.

## Complete Phase 2 & 3 Roadmap (Section 7)

### Phase 2: Model Refactoring (Week 3-4)

- [ ] Extend `model()` to accept `props`, `units`, `impl` signature
- [ ] Update `analyzeModel()` to handle new config structure
- [ ] Modify `create()` to build from new config format
- [ ] Maintain backward compatibility with existing `input`/`facets`

### Phase 3: Keyval Integration (Week 5-6)

- [ ] Create unified `union()` type for polymorphic models
- [ ] Port `keyval()` to work with new-model definitions
- [ ] Add LensProxy pattern preservation
- [ ] Write migration tests for cart model

## Summary of Requirements

| Phase       | Core Requirements                                                                                                       | Key Implementation Details                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Phase 2** | Update compiler to accept `props`/`units`/`impl` config; Map `props`→`schema`, `units`→`facets`; Generate O(1) accessor | New `ModelConfig` interface; `analyzeModel()` refactoring; Offset calculation via recursive traversal                    |
| **Phase 3** | Bridge flat memory with tree-like API; Hydrate props into memory; Non-recursive object creation                         | Flat memory allocation `new Array(descriptor.totalSize)`; Pre-calculated offsets; Lightweight proxy/accessor for `scope` |
