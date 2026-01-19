# Harvard Architecture for `core-experimental`

This document outlines the technical specification for the "Harvard Architecture" implementation of the `core-experimental` package. The goal is to separate the **Model Definition (Instruction)** from the **Model Instance (Data)**, enabling a fixed-size memory layout, O(1) property access, and predictable performance.

## 1. Core Concepts

- **Model Descriptor (Instruction)**: A static, read-only data structure generated at definition time (`model()`). It describes the shape, types, and memory offsets of all fields, facets, and variants.
- **Instance Memory (Data)**: A single, flat array (`Array<Store | Event | any>`) allocated at instantiation time (`create()`). Its size is pre-calculated and fixed.
- **Accessor Layer (CPU/Interface)**: A generated class or prototype that wraps the memory array. It provides named property access (e.g., `model.status`) by translating them into array indices (e.g., `memory[0]`).

---

## 2. Model Descriptor Interface

The `ModelDescriptor` captures the static analysis result of a model configuration.

```typescript
export type Offset = number;

export interface FieldDescriptor {
  kind: 'store' | 'event' | 'ref' | 'array';
  offset: Offset;
  initial?: unknown; // Initial value or factory function
}

export interface FacetDescriptor {
  offset: Offset; // Base offset in the parent array where this facet starts
  descriptor: ModelDescriptor; // The shape of the facet
}

export interface VariantDescriptor {
  tagOffset: Offset; // Offset for the store holding the active variant tag
  // Map of variant names to their specific descriptors.
  // Note: Variant fields are allocated sequentially in the main array (Concatenation Strategy).
  cases: Record<string, ModelDescriptor>;
}

export interface ModelDescriptor {
  type: 'model';
  // Total number of slots required in the memory array for this model (including all nested facets/variants)
  totalSize: number;

  // Direct fields (inputs, extra)
  schema: Record<string, FieldDescriptor>;

  // Nested models
  facets: Record<string, FacetDescriptor>;

  // Variant configuration
  variants?: VariantDescriptor;

  // The generated Accessor Class/Prototype for this model
  // This is generated once during analysis to speed up instantiation.
  AccessorClass: new (memory: unknown[]) => unknown;
}
```

---

## 3. Memory Layout Strategy

We utilize a **Single Flat Array** strategy.

- **Structure**: `[ ...Inputs, ...Extras, ...Facet1, ...Facet2, ...VariantA, ...VariantB ]`
- **Composition**: Nested facets are flattened into the parent array. A facet's "memory" is just a slice (window) of the parent's memory.
- **Variants**:
  - We employ a **Concatenation Strategy** for V1.
  - Fields for _all_ variants are allocated distinct slots in the array.
  - This ensures state preservation (persistence) when switching variants (e.g., A -> B -> A, A's state is preserved).
  - _Optimization Note_: A "Union" strategy (overlapping memory for mutually exclusive variants) can be implemented later for memory-constrained scenarios, provided state reset logic is handled.

**Diagram**:

```mermaid
graph LR
    subgraph Instance Memory Array

    subgraph Header
    0[Input: Status]
    1[Extra: Counter]
    end

    subgraph Facet: User
    2[User.Name]
    3[User.Role]
    end

    subgraph Variants
    4[Variant: Guest (Empty)]
    5[Variant: Admin.Permissions]
    6[Variant: Admin.AuditLog]
    end

    end

    0 --- 1 --- 2 --- 3 --- 4 --- 5 --- 6
```

---

## 4. Accessor Layer Design

To achieve O(1) access without the overhead of `Proxy` traps on every property read, we use **Generated Prototypes**.

1.  **Analysis Phase**: When `model()` runs, we generate a class `ModelInstance`.
2.  **Property Definition**: We use `Object.defineProperty` on the prototype to define getters/setters for each field.
    - `get status() { return this.memory[0]; }`
    - `get user() { return this._userFacet || (this._userFacet = new UserFacet(this.memory, 2)); }`
3.  **Instantiation Phase**: `create()` simply does `new ModelInstance(memory)`.

---

## 5. Implementation Logic

### Static Analysis: `model()`

The `model` function parses the configuration and produces the `ModelDescriptor`.

```typescript
function model<Config>(config: Config): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // 1. Analyze Inputs/Extras
  const fields = { ...config.input, ...config.extra };
  for (const [key, def] of Object.entries(fields)) {
    schema[key] = {
      kind: def.type,
      offset: currentOffset++,
      initial: def.initial,
    };
  }

  // 2. Analyze Facets
  if (config.facets) {
    for (const [key, facetDef] of Object.entries(config.facets)) {
      // Recursively analyze the facet (assuming facetDef has a shape or reference to another model)
      const facetDescriptor = analyzeFacet(facetDef);

      facets[key] = {
        offset: currentOffset,
        descriptor: facetDescriptor,
      };

      // Advance offset by the size of the facet
      currentOffset += facetDescriptor.totalSize;
    }
  }

  // 3. Analyze Variants
  let variantsDescriptor;
  if (config.variant) {
    const tagOffset = currentOffset++; // Slot for active variant tag
    const cases = {};

    for (const [caseName, caseShape] of Object.entries(config.variant.cases)) {
      // Analyze specific shape for this variant
      const caseDesc = analyzeModel(caseShape);

      // Update offsets for the case descriptor to be relative to our current position
      // (Or handle relative offsets in the accessor)
      // Here we assume linear allocation:
      cases[caseName] = adjustOffsets(caseDesc, currentOffset);
      currentOffset += caseDesc.totalSize;
    }

    variantsDescriptor = { tagOffset, cases };
  }

  // 4. Generate Accessor Class
  const AccessorClass = generateAccessorClass({ schema, facets, variants: variantsDescriptor });

  return {
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
    AccessorClass,
  };
}
```

### Instantiation: `create()`

The `create` function allocates memory and returns the accessor.

```typescript
function create(descriptor: ModelDescriptor, params: { input?: any }) {
  // 1. Allocate Memory (Fixed Size)
  const memory = new Array(descriptor.totalSize);

  // 2. Initialize Slots (Hydration)
  // Fill inputs
  for (const [key, field] of Object.entries(descriptor.schema)) {
    if (params.input && key in params.input) {
      // If input is provided, create a store with that value
      memory[field.offset] = createStore(params.input[key]);
    } else if (field.initial !== undefined) {
      // Use default
      memory[field.offset] = createStore(field.initial);
    } else {
      // Empty/Void store
      memory[field.offset] = createStore(null);
    }
  }

  // Initialize Facets (Recursive hydration if needed, or lazy)
  // Facets usually don't need explicit initialization in memory
  // unless they have their own independent inputs.

  // Initialize Variants
  // If variants have default states, initialize them here.

  // 3. Return Accessor
  return new descriptor.AccessorClass(memory);
}
```

### Accessor Generation (Concept)

```typescript
function generateAccessorClass(desc: ModelDescriptor) {
  class GeneratedModel {
    memory: any[];
    _facets: Record<string, any> = {};

    constructor(memory: any[]) {
      this.memory = memory;
    }
  }

  // Define Getters for Fields
  for (const [key, field] of Object.entries(desc.schema)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return this.memory[field.offset];
      },
      enumerable: true,
    });
  }

  // Define Getters for Facets
  for (const [key, facet] of Object.entries(desc.facets)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        if (!this._facets[key]) {
          // Pass the SAME memory array, but the facet logic knows its offset
          // Alternatively, pass a sliced view or a wrapper that adds the offset
          this._facets[key] = new facet.descriptor.AccessorClass(this.memory, facet.offset);
        }
        return this._facets[key];
      },
      enumerable: true,
    });
  }

  return GeneratedModel;
}
```
