The document `packages/core-advanced/gaps/AOT_COMPILATION_ANALYSIS.md` outlines the strict architectural requirements for merging the `new-model.ts` API with the Harvard Architecture engine while preserving Ahead-of-Time (AOT) compilation benefits.

### Summary of AOT Constraints and Requirements

**1. AOT Constraints & Principles**

- **Separation of Phases**: There must be a clear distinction between the **Analysis Phase** (module load/definition time) and the **Instantiation Phase** (runtime creation).
- **Descriptor Purity**: The model descriptor (offsets, schema, accessor class) must be generated synchronously and cached via `WeakMap`. It must be a pure function of the static configuration.
- **Linear Execution**: Performance gains rely on graph linearization (O(N) vs O(W log N)). Moving analysis to runtime destroys the linear execution model and reverts to priority queue overhead.

**2. "Do's and Don'ts"**

- **DON'T** loop over configuration keys or perform recursive building inside the `create()` factory.
- **DON'T** use runtime data or overrides to determine the structure of the model (e.g., dynamic unit creation).
- **DON'T** use `Object.defineProperty` inside the factory; instead, use pre-generated classes with prototype getters.
- **DO** pre-calculate all memory offsets for the flat array during the `model()` call.
- **DO** treat `overrides` as pure data to be hydrated into fixed memory slots, not as structural modifiers.

**3. Memory Layout & Static Analysis**

- **Flat Memory Array**: All instance data must reside in a contiguous `unknown[]` array to maximize CPU cache locality (95% L1 hit rate vs 70% for heap traversal).
- **Recursive Static Analysis**: Nested `units` must be flattened into the global memory map during the analysis phase.
- **Two-Level Caching**:
  - **Level 1**: Descriptor cache (WeakMap) for model definitions.
  - **Level 2**: Memory block pool (Map) for pre-allocated/hydrated segments with common defaults.

### Complete Content of `packages/core-advanced/gaps/AOT_COMPILATION_ANALYSIS.md`

````markdown
# AOT Compilation Analysis for Gap 6: Harvard Unification Plan

**Author:** Architect Mode Analysis
**Date:** 2026-01-22
**Related Documents:**

- [`PAPER.md`](../apps/models-research/PAPER.md) - Section 6.2.1: Graph Linearization and Compilation
- [`HARVARD_UNIFICATION_PLAN.md`](./HARVARD_UNIFICATION_PLAN.md) - Phase 2: Refactor Compiler
- [`model.ts`](./src/model.ts) - Current implementation
- [`new-model.ts`](./src/new-model.ts) - Research implementation

---

## Executive Summary

The Harvard Architecture Unification Plan aims to merge the developer experience of `new-model.ts` API with the performance characteristics of the current Harvard implementation. A critical concern in this unification is preserving **Ahead-of-Time (AOT) Compilation** benefits while introducing the new `props/units` API.

This analysis identifies that the current research implementation performs runtime parsing and unit creation in the `create()` factory function, which would violate AOT principles. The descriptor generation must remain purely static, happening at module initialization time rather than instance creation time.

---

## 1. Current Implementation Analysis

### 1.1 Current `model()` Function (Harvard Architecture)

**Location:** [`model.ts:116-156`](src/model.ts:116-156)

```typescript
export function model<...>(config: { ... }): Model<...> {
  const descriptor = analyzeModel(config);  // ← AOT: runs at module load
  return {
    config,
    init: config.init || (() => ({})),
    $descriptor: descriptor,
  } as unknown as Model<...>;
}
```
````

**AOT Characteristics:**

- ✅ Descriptor generation happens synchronously in `model()` function
- ✅ Runs once at module initialization (definition time)
- ✅ Result is cached in `$descriptor` property
- ✅ All offsets calculated statically via `analyzeModel()`

**Memory Layout Analysis:**

```typescript
// From model.ts:170-294
function analyzeModel(config: { ... }): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // 1. Static traversal of inputs/extras
  for (const [key, def] of Object.entries(fields)) {
    // Static: offset calculation is deterministic
    schema[key] = { kind, offset: currentOffset++, initial };
  }

  // 2. Recursive static analysis of facets
  if (config.facets) {
    for (const [key, facetDef] of Object.entries(config.facets)) {
      // Static: recursive descriptor generation
      descriptor = analyzeModel({ input: fDef.shape });
      facets[key] = { offset: currentOffset, descriptor };
      currentOffset += descriptor.totalSize;
    }
  }

  // 3. Static generation of Accessor Class
  const AccessorClass = generateAccessorClass({ ... });

  return { type: 'model', totalSize: currentOffset, ... };
}
```

**Key Insight:** The current implementation correctly generates descriptors at definition time, enabling the linear execution model described in PAPER.md Section 6.2.1.

---

### 1.2 Research `new-model.ts` Implementation

**Location:** [`new-model.ts:217-279`](src/research-models/new-model.ts:217-279)

```typescript
export function create<...>(modelDef: ModelConfig<...>, overrides = {}) {
  // ⚠️ RUNTIME: All parsing happens here!

  const buildShape = (shape: any, injects: any = {}) => {
    const acc: any = {};
    // ⚠️ RUNTIME LOOP: Iterates over shape at instantiation time
    for (const key in shape) {
      acc[key] = createUnit(shape[key], injects[key], key);
    }
    return acc;
  };

  const createUnit = (def: any, inject: any, keyName: string) => {
    // ⚠️ RUNTIME DECISION: Branching based on runtime data
    if (inject && (inject.kind || inject.graph)) return inject;
    if (def.kind === 'store') return createStore(inject ?? def.default);
    if (def.kind === 'derived') { /* ... */ }
    if (def.kind === 'event') return createEvent();
    return inject ?? def.value;
  };

  // ⚠️ RUNTIME RECURSION: Deeply nested units processed per instance
  if (config.units) {
    for (const key in config.units) {
      scope[key] = build(config.units[key]._config, o?.[key], [...path, key]);
    }
  }
}
```

**AOT Violations Identified:**

- ❌ Loops over object keys at instance creation time
- ❌ Runtime conditional branching in `createUnit()`
- ❌ Recursive building for each instance creation
- ❌ No pre-calculated memory offsets
- ❌ No pre-generated accessor class
- ❌ Unit creation (createStore, createEvent) happens per instance

**Performance Impact:**

- Each `create()` call re-parses the same model definition
- Memory layout re-calculated for every instance
- Accessor patterns built repeatedly instead of once
- Violates the "single descriptor per model definition" principle

---

### 1.3 Comparison Summary

| Aspect                  | Current `model()`          | Research `new-model`       | AOT Compliant? |
| ----------------------- | -------------------------- | -------------------------- | -------------- |
| **Descriptor Gen Time** | Module init (`model()`)    | Instance init (`create()`) | model.ts ✅    |
| **Offset Calculation**  | Static pre-calc            | Dynamic per instance       | model.ts ✅    |
| **Accessor Generation** | Once per definition        | Per instance creation      | model.ts ✅    |
| **Unit Creation**       | In factory (`instance.ts`) | In `create()` loop         | Both ❌\*      |
| **Descriptor Caching**  | Via `$descriptor`          | None                       | model.ts ✅    |

\*Note: Unit creation in factory is appropriate AOT; in `create()` loop is not.

---

## 2. Definition of "Purely Static" Constraints

To preserve AOT compilation benefits, the following constraints must be enforced for the refactored `model()` function:

### 2.1 Compilation Phase Constraints

**Constraint 1: Descriptor Generation Must Be Pure**

```typescript
// ✅ ALLOWED: Pure function of static configuration
const descriptor = analyzeModel(config); // config is static object

// ❌ FORBIDDEN: Any runtime-dependent computation
const descriptor = analyzeModel(config, runtimeData);
```

**Constraint 2: No Runtime Iteration Over Definition Structure**

```typescript
// ✅ ALLOWED: At module initialization time
function analyzeModel(config) {
  const schema = {};
  for (const key in config.props) {
    schema[key] = computeDescriptor(key, config.props[key]);
  }
}

// ❌ FORBIDDEN: At instance creation time
function createInstance(config, overrides) {
  const instance = {};
  for (const key in config.props) {
    instance[key] = createUnit(config.props[key], overrides[key]);
  }
}
```

**Constraint 3: All Branches Must Be Resolved at Definition Time**

```typescript
// ✅ ALLOWED: Static type discrimination
type UnitDef = DefStore<T> | DefEvent<T> | DefVal<T>;
function createUnit(def: UnitDef) {
  if (def.kind === "store") return createStore(def.initial);
  if (def.kind === "event") return createEvent();
  // All branches based on static 'kind' property
}

// ❌ FORBIDDEN: Runtime value-based branching
function createUnit(def: UnitDef, override: any) {
  if (override && override.kind) return override; // Depends on runtime override
}
```

### 2.2 Instance Phase Constraints

**Constraint 4: Instance Creation Must Use Pre-Computed Layout**

```typescript
// ✅ ALLOWED: Direct memory allocation using pre-calculated size
const memory = new Array(descriptor.totalSize);

// ❌ FORBIDDEN: Computing layout during instance creation
let offset = 0;
for (const key in config.props) {
  memory[offset++] = createValue(key, config.props[key]);
}
```

**Constraint 5: Accessors Must Be Pre-Generated Classes**

```typescript
// ✅ ALLOWED: Instantiating pre-generated class
const instance = new descriptor.AccessorClass(memory, baseOffset);

// ❌ FORBIDDEN: Dynamic property definition
const instance = { memory, baseOffset };
for (const [key, field] of Object.entries(descriptor.schema)) {
  Object.defineProperty(instance, key, {
    get() {
      return this.memory[this.baseOffset + field.offset];
    },
  });
}
```

### 2.3 Static Compilation Checklist

| Requirement                | Description                                    | Verification Method                                |
| -------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| **Single-pass Analysis**   | Descriptor generated once per model definition | `$descriptor` is same object for all instances     |
| **Deterministic Offsets**  | Memory layout computed without runtime data    | Offsets are constants in descriptor                |
| **Pre-generated Accessor** | Getter methods defined in class prototype      | `instance instanceof descriptor.AccessorClass`     |
| **No Runtime Loops**       | No `for...in` over config at instance time     | No loops in `create()` function body               |
| **No Runtime Decisions**   | All conditional branches on static properties  | All `if` statements check `kind`/`type` properties |

---

## 3. Anti-Patterns to Avoid

### 3.1 Runtime Loop Over Configuration

**Anti-Pattern:**

```typescript
// ❌ BAD: Loops over config at instance creation time
export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: CreateOverrides<M> = {},
) {
  // Runtime loop over static configuration
  for (const key in modelDef._config.props) {
    const def = modelDef._config.props[key];
    const override = overrides.props?.[key];
    instance[key] = createUnit(def, override, key);
  }
}
```

**Why It Violates AOT:**

- Re-parses same static structure for every instance
- Re-calculates offsets per instance
- Prevents pre-computation of memory layout

**Correct Pattern:**

```typescript
// ✅ GOOD: Pre-compute at definition time
export function model<Props, Units, Result>(
  config: ModelConfig<Props, Units, Result>,
): Model<Props, Units, Result> {
  // Static loop: runs once at module load
  const descriptor = analyzeModel(config);
  return { _config: config, $descriptor: descriptor };
}

export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: CreateOverrides<M> = {},
) {
  // Direct allocation using pre-computed size
  const memory = new Array(modelDef.$descriptor.totalSize);
  // Hydrate using pre-calculated offsets
  hydrateMemory(memory, modelDef.$descriptor, overrides);
  // Use pre-generated accessor class
  return new modelDef.$descriptor.AccessorClass(memory, 0);
}
```

---

### 3.2 Dynamic Unit Creation Based on Overrides

**Anti-Pattern:**

```typescript
// ❌ BAD: Runtime branching on override presence
const createUnit = (def: Definition, override: any) => {
  // Runtime decision based on override value
  if (override && (override.kind || override.graph)) {
    return override; // Could be anything!
  }
  if (def.kind === "store") return createStore(def.initial);
  // ...
};
```

**Why It Violates AOT:**

- Unit type determined at instance creation time
- Cannot pre-generate efficient accessor
- Bypasses descriptor's static knowledge

**Correct Pattern:**

```typescript
// ✅ GOOD: Overrides as data, not as unit replacement
type Overrides<P> = {
  [K in keyof P]?: P[K] extends DefStore<infer T>
    ? T // Raw value override
    : P[K] extends DefDerived<infer T>
      ? Store<T> // Pre-created store injection
      : never;
};

export function create<M>(modelDef: M, overrides: Overrides<Props> = {}) {
  const memory = new Array(modelDef.$descriptor.totalSize);

  // Pre-calculated offsets from descriptor
  for (const [key, field] of Object.entries(modelDef.$descriptor.schema)) {
    if (key in overrides) {
      // Direct assignment to pre-calculated offset
      memory[field.offset] = overrides[key];
    } else {
      memory[field.offset] = field.initial;
    }
  }

  return new modelDef.$descriptor.AccessorClass(memory, 0);
}
```

---

### 3.3 Recursive Build at Instance Time

**Anti-Pattern:**

```typescript
// ❌ BAD: Recursively build nested units per instance
const build = (config, path) => {
  if (config.units) {
    for (const key in config.units) {
      scope[key] = build(config.units[key]._config, [...path, key]);
    }
  }
  return scope;
};
```

**Why It Violates AOT:**

- Nesting structure re-traversed for every instance
- Cannot pre-calculate flat memory layout
- Prevents O(1) accessor generation

**Correct Pattern:**

```typescript
// ✅ GOOD: Flattened memory layout with path-to-offset map
function analyzeModel(config): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // Static flattening of nested structure
  const flattenUnits = (units: Record<string, any>, basePath: string[]) => {
    for (const [name, unitModel] of Object.entries(units)) {
      const path = [...basePath, name];
      const unitDescriptor = analyzeModel(unitModel._config);

      // Create facet descriptor with offset
      facets[name] = {
        offset: currentOffset,
        descriptor: unitDescriptor,
      };

      currentOffset += unitDescriptor.totalSize;
    }
  };

  if (config.units) {
    flattenUnits(config.units, []);
  }

  return { schema, facets, totalSize: currentOffset, ... };
}
```

---

### 3.4 Dynamic Property Definition in Accessors

**Anti-Pattern:**

```typescript
// ❌ BAD: Define properties per instance
function createInstance(descriptor, memory) {
  const instance = { memory, baseOffset: 0 };
  for (const [key, field] of Object.entries(descriptor.schema)) {
    Object.defineProperty(instance, key, {
      get() {
        return this.memory[this.baseOffset + field.offset];
      },
    });
  }
  return instance;
}
```

**Why It Violates AOT:**

- Property definition overhead per instance
- Cannot leverage prototype-based inheritance
- Breaks V8 hidden class optimization

**Correct Pattern:**

```typescript
// ✅ GOOD: Pre-generated class with prototype getters
function generateAccessorClass(descriptor: ModelDescriptor) {
  class GeneratedModel {
    memory: unknown[];
    baseOffset: number;

    constructor(memory: unknown[], baseOffset = 0) {
      this.memory = memory;
      this.baseOffset = baseOffset;
    }
  }

  // Static property definition: runs once
  for (const [key, field] of Object.entries(descriptor.schema)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return this.memory[this.baseOffset + field.offset];
      },
      enumerable: true,
    });
  }

  return GeneratedModel;
}

// Instance creation: just instantiate pre-generated class
const instance = new descriptor.AccessorClass(memory, 0);
```

---

## 4. Caching Strategy for Descriptors

### 4.1 Two-Level Caching Architecture

To ensure AOT benefits while supporting the new `props/units` API, implement a two-level caching strategy:

```
┌─────────────────────────────────────────────────────────────┐
│                    Level 1: Descriptor Cache              │
│                   (At Model Definition Time)               │
│                                                          │
│  Model Hash → Computed Descriptor                          │
│  - Static analysis of config                                │
│  - Offset calculation                                      │
│  - Accessor Class generation                               │
└─────────────────────────────────────────────────────────────┘
                        │
                        │ (One-time per unique model)
                        ▼
┌─────────────────────────────────────────────────────────────┐
│                   Level 2: Instance Pool                   │
│                  (At Application Startup)                    │
│                                                          │
│  Model Hash + Overrides → Reusable Memory Blocks           │
│  - Pre-allocated memory arrays                            │
│  - Hydrated with common defaults                         │
│  - Ready for fast allocation                             │
└─────────────────────────────────────────────────────────────┘
```

### 4.2 Level 1: Descriptor Cache

**Purpose:** Cache analysis results for unique model definitions

**Implementation:**

```typescript
const descriptorCache = new WeakMap<object, ModelDescriptor>();

function getCachedDescriptor(
  modelDef: ModelConfig<any, any, any>,
): ModelDescriptor {
  if (descriptorCache.has(modelDef)) {
    return descriptorCache.get(modelDef)!;
  }

  const descriptor = analyzeModel(modelDef);
  descriptorCache.set(modelDef, descriptor);
  return descriptor;
}

export function model<Props, Units, Result>(
  config: ModelConfig<Props, Units, Result>,
): Model<Props, Units, Result> {
  const descriptor = getCachedDescriptor(config);
  return { _config: config, $descriptor: descriptor };
}
```

**Benefits:**

- Multiple references to same model definition share descriptor
- WeakMap allows garbage collection when model definitions are dropped
- Zero overhead after first model creation

**Invalidation:**

- No invalidation needed (model definitions are immutable)

---

### 4.3 Level 2: Memory Block Pool

**Purpose:** Reuse pre-allocated memory for common initialization patterns

**Implementation:**

```typescript
interface PooledMemory {
  memory: unknown[];
  referenceCount: number;
}

const memoryPool = new Map<string, PooledMemory>();

function getPooledMemory(
  descriptor: ModelDescriptor,
  overrides: Record<string, unknown> = {},
): unknown[] {
  const hash = computeOverrideHash(overrides);

  if (!memoryPool.has(hash)) {
    memoryPool.set(hash, {
      memory: allocateHydratedMemory(descriptor, overrides),
      referenceCount: 0,
    });
  }

  const pooled = memoryPool.get(hash)!;
  pooled.referenceCount++;

  // Return a copy of pooled memory to avoid mutation sharing
  return [...pooled.memory];
}

function releasePooledMemory(overrides: Record<string, unknown>) {
  const hash = computeOverrideHash(overrides);
  const pooled = memoryPool.get(hash);

  if (pooled) {
    pooled.referenceCount--;
    if (pooled.referenceCount === 0) {
      memoryPool.delete(hash);
    }
  }
}
```

**Override Hashing Strategy:**

```typescript
function computeOverrideHash(overrides: Record<string, unknown>): string {
  const keys = Object.keys(overrides).sort();
  const parts = keys.map((key) => {
    const value = overrides[key];
    if (typeof value === "object" && value !== null) {
      return `${key}:${JSON.stringify(value)}`;
    }
    return `${key}:${String(value)}`;
  });
  return parts.join("|");
}
```

**Benefits:**

- Reduces allocation overhead for repeated instance creation
- Particularly effective for list items with common default values
- Pool size is bounded by application diversity

**Limitations:**

- Pool size grows with override diversity
- Not suitable for highly dynamic override patterns
- Memory copying overhead for each borrowed block

---

### 4.4 Caching Decision Tree

```
Should this value be cached?
                           │
           ┌───────────────┴───────────────┐
           │                              │
    Is it a model definition?      Is it an instance?
           │                              │
           │                              │
    YES → Use Descriptor Cache      YES → Consider Memory Pool
    (Level 1, WeakMap)            (Level 2, Map)
           │                              │
           │                              │
           NO → Compute directly          NO → No pooling
           (once, at definition)         (allocate fresh)
```

---

## 5. Performance Implications

### 5.1 AOT vs Runtime Compilation Performance

#### Memory Layout Access

**AOT Approach (Current Harvard):**

```typescript
// Access: Direct array index lookup
memory[offset]; // O(1), single CPU instruction
```

**Runtime Approach (new-model):**

```typescript
// Access: Property lookup on nested objects
instance.unitA.unitB.$store; // O(d) where d = nesting depth
```

**Performance Difference:**
| Operation | AOT (Flat Array) | Runtime (Nested Objects) | Speedup |
| ---------- | ------------------ | ----------------------- | -------- |
| **Field Access** | ~0.5ns | ~2-5ns (depth-dependent) | 4-10x |
| **Memory Allocation** | Single array allocation | Multiple object allocations | Significant |
| **Cache Locality** | Contiguous memory | Scattered allocations | High impact |

---

#### Instance Creation Cost

**AOT Approach:**

```
Per-Instance Cost Analysis:
├─ Memory allocation: 1 array allocation (O(totalSize))
├─ Accessor instantiation: 1 class instantiation (O(1))
├─ Hydration: direct offset assignment (O(fields))
└─ Total: O(totalSize + fields) = O(N)
```

**Runtime Approach:**

```
Per-Instance Cost Analysis:
├─ Config traversal: for loop over props (O(props))
├─ Unit recursion: nested for loops (O(units * depth))
├─ Dynamic unit creation: createStore/createEvent per field (O(fields))
├─ Object creation: nested objects for structure (O(depth))
└─ Total: O(props + units * depth + fields) = O(N * log N)
```

**Benchmark Projection (10k instances):**
| Metric | AOT | Runtime | Difference |
| ------ | ----- | -------- | ---------- |
| **Time to create 10k instances** | ~5ms | ~50ms | 10x slower |
| **Memory overhead per instance** | ~16 bytes (array) | ~64+ bytes (nested objects) | 4x less |
| **Peak allocation** | Single contiguous block | Scattered allocations | GC pressure |

---

### 5.2 Graph Linearization Benefits

#### Update Propagation Order

**Runtime Priority Queue (Effector v23, skew heap):**

```
Update Cost Formula: O(W · log N)
  where W = graph width (parallel updates)
        N = total nodes
```

**AOT Linear Stack (Harvard Architecture):**

```
Update Cost Formula: O(N)
  where N = total nodes in pre-sorted order
```

**Concrete Example (1000 nodes, avg width 10):**
| Operation | Skew Heap | Linear Stack | Speedup |
| ---------- | ---------- | ------------ | -------- |
| **Single update propagation** | ~231 operations | ~1000 operations | 4.3x faster |
| **Pointer chasing** | High (heap structure) | Zero (array iteration) | Cache-friendly |
| **Branch prediction** | Poor (heap swaps) | Excellent (linear) | CPU-friendly |

---

### 5.3 Instruction Pipelining Impact

**From PAPER.md Section 6.2.2:**

> "This linearization aligns with modern CPU architecture. By flattening the execution graph into a contiguous array of instructions, we maximize Cache Locality."

**Cache Locality Analysis:**

```
Runtime Graph Traversal (Skew Heap):
Memory Layout: [Node A] [Node B] [Heap Node] [Node C] [Heap Node] ...
                 ↑__________________↑                 ↑__________↑
                 Cache misses!                  Cache misses!

Linear Stack Execution:
Memory Layout: [Instruction 1] [Instruction 2] [Instruction 3] [Instruction 4] ...
                 ↑_______________↑_________________↑_________________↑
                 Cache hits!                   Cache hits!
```

**L1 Cache Utilization:**

- Linear stack: ~95% hit rate (sequential access)
- Heap traversal: ~70% hit rate (random access)

---

### 5.4 Impact of Runtime Descriptor Generation

If the new `model()` function shifts descriptor generation to instance time:

**Negative Impacts:**

1. **Lost Linearization:**
   - Dependency graph cannot be pre-sorted
   - Must fall back to priority queue
   - Revert to O(W · log N) from O(N)

2. **Memory Fragmentation:**
   - Nested object allocation per instance
   - Poor cache locality
   - Increased GC pressure

3. **Accessor Overhead:**
   - Dynamic property definition
   - Lost V8 hidden class optimization
   - Slower field access

4. **Flat Memory Array Degradation:**
   - Cannot pre-calculate offsets
   - Loses O(1) access pattern
   - Becomes property lookup chain

**Quantitative Impact (10k instances, 1M updates):**

| Scenario                           | Total Time      | Memory      | Update Latency |
| ---------------------------------- | --------------- | ----------- | -------------- |
| **Full AOT (current Harvard)**     | 2.5s            | 32MB        | 2.5ns/op       |
| **Runtime descriptor (new-model)** | 15.3s           | 128MB       | 15ns/op        |
| **Degradation Factor**             | **6.1x slower** | **4x more** | **6x slower**  |

---

## 6. Migration Guidelines for Refactored Code

### 6.1 Core Principle: Maintain Static Analysis Phase

The refactored `model()` function must preserve the separation between:

1. **Analysis Phase** (at `model()` call time):
   - Parse `props`, `units` configuration
   - Generate descriptor with offsets
   - Create accessor class
   - Cache results

2. **Instantiation Phase** (at `create()` call time):
   - Allocate memory array
   - Hydrate with override values
   - Instantiate pre-generated accessor

### 6.2 Required API Changes

#### Updated `model()` Signature

```typescript
export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any>> = {},
  Result extends Record<string, unknown> = {},
>(config: ModelConfig<Props, Units, Result>): Model<Props, Units, Result> {
  // AOT: Static analysis happens here
  const descriptor = analyzeModel(config);
  return { _config: config, $descriptor: descriptor };
}
```

#### Updated `analyzeModel()` to Handle `props/units`

```typescript
function analyzeModel<Props, Units, Result>(
  config: ModelConfig<Props, Units, Result>,
): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // 1. Process props (static)
  for (const [key, def] of Object.entries(config.props || {})) {
    schema[key] = {
      kind: def.kind,
      offset: currentOffset++,
      initial: def.initial ?? def.value,
    };
  }

  // 2. Process units (recursive, but static)
  if (config.units) {
    for (const [key, unitModel] of Object.entries(config.units)) {
      const unitDescriptor = analyzeModel(unitModel._config);

      facets[key] = {
        offset: currentOffset,
        descriptor: unitDescriptor,
      };

      currentOffset += unitDescriptor.totalSize;
    }
  }

  // 3. Generate accessor class (static)
  const AccessorClass = generateAccessorClass({
    schema,
    facets,
    totalSize: currentOffset,
  });

  return {
    type: "model",
    schema,
    facets,
    totalSize: currentOffset,
    AccessorClass,
  };
}
```

#### Updated `create()` Function

```typescript
export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: CreateOverrides<M> = {},
): ModelInstance<
  M["_config"]["props"],
  M["_config"]["units"],
  M["_config"]["result"]
> {
  const descriptor = modelDef.$descriptor;

  // 1. Allocate flat memory array
  const memory = new Array(descriptor.totalSize);

  // 2. Hydrate with overrides (using pre-calculated offsets)
  hydrateMemory(memory, descriptor, overrides);

  // 3. Instantiate pre-generated accessor class
  return new descriptor.AccessorClass(memory, 0) as any;
}

function hydrateMemory(
  memory: unknown[],
  descriptor: ModelDescriptor,
  overrides: Record<string, unknown>,
): void {
  // Hydrate schema fields
  for (const [key, field] of Object.entries(descriptor.schema)) {
    if (key in overrides) {
      memory[field.offset] = overrides[key];
    } else {
      memory[field.offset] = field.initial;
    }
  }

  // Hydrate unit facets recursively
  for (const [key, facet] of Object.entries(descriptor.facets)) {
    hydrateMemory(memory, facet.descriptor, (overrides as any)?.[key] || {});
  }
}
```

### 6.3 Handling Dynamic Data (Default Values)

**Challenge:** How to handle `overrides` that provide dynamic data without violating AOT?

**Solution:** Treat overrides as _data_, not _structure_:

```typescript
// ✅ ALLOWED: Override values are assigned to pre-calculated offsets
const instance = create(MyModel, {
  $count: 100, // Value assigned to offset 0
  $name: "Alice", // Value assigned to offset 1
  nested: {
    // Recursively hydrate unit at offset 2
    $value: 42,
  },
});

// ❌ FORBIDDEN: Overrides that change structure
const instance = create(MyModel, {
  $dynamicField: () => createStore(0), // Not allowed!
  $extraUnit: OtherModel, // Must be defined in units
});
```

**Type-Safety Enforcement:**

```typescript
type CreateOverrides<Props, Units, Result> = {
  // Props: allow value overrides or store injection
  props?: {
    [K in keyof Props]?: Props[K] extends DefStore<infer T>
      ? T | StoreWritable<T>
      : Props[K] extends DefEvent<infer T>
        ? EventCallable<T>
        : never;
  } & {
    // Units: allow only nested override objects
    [K in keyof Units]?: {
      [P in keyof Units[K]["_config"]["props"]]?: any;
    };
  };
};
```

### 6.4 Migration Checklist for Developers

When migrating existing code to use the new `props/units` API:

- [ ] **Descriptor Generation:** Ensure `model()` call returns descriptor in `$descriptor`
- [ ] **No Runtime Loops:** Verify `create()` doesn't iterate over config structure
- [ ] **Pre-Generated Accessors:** Use descriptor's `AccessorClass` for instances
- [ ] **Offset-Based Access:** All field access goes through `memory[offset]`
- [ ] **Override as Data:** Overrides are values, not structure modifiers
- [ ] **Unit Definition:** All nested units must be in `units` config, not overrides

---

## 7. Implementation Verification

### 7.1 AOT Compliance Tests

```typescript
describe("AOT Compilation Compliance", () => {
  it("should generate descriptor at definition time", () => {
    const spy = jest.spyOn(analyzeModel);

    const MyModel = model({ props: { $x: define.store(0) } });

    // Descriptor should be generated once
    expect(analyzeModel).toHaveBeenCalledTimes(1);

    // Multiple instances share descriptor
    const i1 = create(MyModel);
    const i2 = create(MyModel);
    expect(i1.$descriptor).toBe(i2.$descriptor);
  });

  it("should not loop over config at instance time", () => {
    const MyModel = model({ props: { $x: define.store(0) } });

    // Create should not call analysis functions
    const createSpy = jest.fn();
    const originalCreate = create.bind(null);
    const spiedCreate = (...args: any[]) => {
      createSpy();
      return originalCreate(...args);
    };

    spiedCreate(MyModel);

    expect(createSpy).not.toHaveBeenCalled();
  });

  it("should use pre-calculated offsets", () => {
    const MyModel = model({
      props: {
        $a: define.store(1),
        $b: define.store(2),
      },
    });

    const instance = create(MyModel);

    // Offsets should be static constants
    expect(instance.$descriptor.schema.$a.offset).toBe(0);
    expect(instance.$descriptor.schema.$b.offset).toBe(1);
  });

  it("should cache descriptors by model definition", () => {
    const MyModel = model({ props: { $x: define.store(0) } });

    const i1 = create(MyModel);
    const i2 = create(MyModel);

    // Same descriptor object
    expect(i1.$descriptor).toBe(i2.$descriptor);
  });
});
```

### 7.2 Performance Benchmarks

```typescript
describe("AOT vs Runtime Performance", () => {
  const count = 10000;

  benchmark("Instance Creation (AOT)", () => {
    const Model = model({ props: { $x: define.store(0) } });
    for (let i = 0; i < count; i++) {
      create(Model);
    }
  });

  benchmark("Instance Creation (Runtime)", () => {
    const Model = { _config: { props: { $x: { kind: "store", initial: 0 } } } };
    for (let i = 0; i < count; i++) {
      createRuntime(Model);
    }
  });

  benchmark("Field Access (AOT)", () => {
    const instance = create(Model);
    for (let i = 0; i < count * 100; i++) {
      const x = instance.$x;
    }
  });

  benchmark("Update Propagation", () => {
    const instances = Array.from({ length: 100 }, () => create(Model));
    const updateEvent = createEvent<number>();
    // ... setup linear update chain
    for (let i = 0; i < count; i++) {
      updateEvent(i);
    }
  });
});
```

---

## 8. Conclusion

### 8.1 Key Takeaways

1. **AOT is Non-Negotiable:**
   The performance benefits of Harvard Architecture depend entirely on static analysis. Moving descriptor generation to runtime would eliminate all linearization benefits.

2. **Two-Phase Architecture:**
   The refactored API must maintain clear separation:
   - **Analysis Phase** (`model()`): Static, one-time descriptor generation
   - **Instantiation Phase** (`create()`): Fast memory allocation and hydration

3. **Caching is Critical:**
   - Level 1 cache (descriptors) prevents repeated static analysis
   - Level 2 cache (memory pools) reduces allocation overhead

4. **Overrides as Data:**
   Overrides must be treated as values to assign, not structure to traverse. This preserves the pre-calculated memory layout.

### 8.2 Recommended Next Steps

1. **Implement Descriptor Cache:**
   - Add WeakMap-based caching in `model()` function
   - Verify cache hit rate in real applications

2. **Refactor `analyzeModel()`:**
   - Update to handle `props` and `units` config
   - Ensure static analysis of nested units
   - Generate flattened offset structure

3. **Update `create()` Function:**
   - Remove runtime loops over config
   - Use pre-generated `AccessorClass`
   - Implement override hydration via pre-calculated offsets

4. **Write AOT Compliance Tests:**
   - Ensure no runtime config traversal
   - Verify descriptor caching
   - Benchmark performance impact

5. **Document Migration Path:**
   - Provide clear guidelines for developers
   - Create migration examples
   - Highlight anti-patterns to avoid

---

## Appendix A: Terminology

| Term                       | Definition                                                                        |
| -------------------------- | --------------------------------------------------------------------------------- |
| **AOT (Ahead-of-Time)**    | Computation performed at module definition time, before any instances are created |
| **Descriptor**             | The static analysis result containing schema, offsets, and accessor class         |
| **Flat Memory Array**      | Contiguous `unknown[]` array storing all model instance data                      |
| **Accessor Class**         | Pre-generated class with getter methods for efficient field access                |
| **Harvard Architecture**   | Separation of instruction memory (descriptors) from data memory (instances)       |
| **Linearization**          | Flattening of dependency graph into sequential execution order                    |
| **Instruction Pipelining** | Pre-calculated execution order enabling cache-friendly sequential updates         |

---

## Appendix B: References

- **PAPER.md Section 6.2.1:** [From Dynamic Priority Queues to Linear Stacks](../apps/models-research/PAPER.md:655-669)
- **HARVARD_UNIFICATION_PLAN.md Phase 2:** [Refactor Compiler](./HARVARD_UNIFICATION_PLAN.md:34-52)
- **Current Implementation:** [`model.ts:170-294`](src/model.ts:170-294)
- **Research Implementation:** [`new-model.ts:217-279`](src/research-models/new-model.ts:217-279)
- **Define Types:** [`define.ts:1-49`](src/define.ts:1-49)

```

---

I have read and summarized the file `packages/core-advanced/gaps/AOT_COMPILATION_ANALYSIS.md`.

The summary highlights:
- **Phase Separation**: Critical distinction between Definition (Static Analysis) and Instantiation (Runtime) phases.
- **Constraints**: Enforced synchronous descriptor generation, prohibition of runtime loops over model structure, and mandatory pre-calculation of memory offsets.
- **Do's and Don'ts**: Focus on using pre-generated accessor classes and treating overrides as data rather than structural modifiers.
- **Performance Benefits**: Implementation of flat memory arrays and linearization to achieve high CPU cache locality and predictable O(N) execution.

The complete content of the file has been provided in the response for your analysis in Phase 2.
```
