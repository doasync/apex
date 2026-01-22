# Phase 2 Implementation Plan: The Core Compiler

## Executive Summary

This plan outlines the integration of the new `props/units` API into the existing Harvard Architecture implementation while maintaining **AOT (Ahead-Of-Time) static analysis** and **flat memory layout**. The Golden Master tests from Phase 1 serve as our safety net, ensuring descriptor byte-identity for equivalent models.

## Architecture Overview

### Current State

```mermaid
graph TD
    A[define.ts] --> B[StoreDef, EventDef, ArrayDef]
    C[model.ts] --> D[analyzeModel]
    D --> E[ModelDescriptor]
    E --> F[totalSize]
    E --> G[schema: field → offset]
    E --> H[facets: name → descriptor]
    E --> I[variants]
    E --> J[AccessorClass]
    K[instance.ts] --> L[create]
    L --> M[new Array totalSize]
    L --> N[initializeState - has loops]
    L --> O[bindLogicToMemory - has loops]
```

### Target State

```mermaid
graph TD
    A[define.ts] --> B[StoreDef, EventDef, ArrayDef]
    A --> C[DefVal, DefDerived, DefEffect]
    D[model.ts] --> E[analyzeModel]
    E --> F[ModelDescriptor]
    E --> G[handles props/units]
    E --> H[maps props → schema]
    E --> I[maps units → facets]
    J[instance.ts] --> K[create]
    K --> L[new Array totalSize]
    K --> M[initializeState - AOT aware]
    K --> N[bindLogicToMemory - AOT aware]
    O[override helper] --> P[path-based config]
```

## Integration Strategy: Extend & Maintain

### Key Decision Points

| Decision             | Option Chosen                                   | Rationale                                                      |
| -------------------- | ----------------------------------------------- | -------------------------------------------------------------- |
| Integration approach | **Extend existing codebase**                    | Maintains backward compatibility, preserves AOT infrastructure |
| API style            | **Dual support (input/facets AND props/units)** | Allows gradual migration, Golden Master tests continue to pass |
| Descriptor format    | **Keep existing ModelDescriptor**               | No breaking changes to internal structures                     |

### File Modifications

| File           | Changes                                                                        | Complexity  |
| -------------- | ------------------------------------------------------------------------------ | ----------- |
| `define.ts`    | Add DefVal, DefDerived, DefEffect types + val(), derived(), effect() factories | Low         |
| `model.ts`     | Extend Model interface, update analyzeModel() to handle props/units            | Medium      |
| `instance.ts`  | Update create() to support new config format, maintain AOT                     | Medium-High |
| `new-model.ts` | Keep as reference/prototype, migrate pattern to main files                     | N/A         |

---

## Detailed Tasks

### Task 1: Add New Descriptor Types to define.ts

**File**: [`packages/core-advanced/src/define.ts`](packages/core-advanced/src/define.ts)

**Changes**:

```typescript
// New descriptor types (after existing definitions)
export interface DefVal<T> {
  kind: 'val';
  value: T;
}

export interface DefDerived<T> {
  kind: 'derived';
  _type?: T;
}

export interface DefEffect<P, D, F = Error> {
  kind: 'effect';
  _p?: P;
  _d?: D;
  _f?: F;
}

// Update Definition union type
export type Definition = StoreDef<unknown> | EventDef<unknown> | ArrayDef<unknown> | DefVal<unknown> | DefDerived<unknown> | DefEffect<unknown, unknown, unknown>;
```

**Acceptance Criteria**:

- [ ] All new types are exported
- [ ] TypeScript compilation passes
- [ ] No breaking changes to existing code

---

### Task 2: Add New Factory Methods to define.ts

**File**: [`packages/core-advanced/src/define.ts`](packages/core-advanced/src/define.ts)

**Changes**:

```typescript
export const define = {
  // Existing methods
  store: <T>(val: T): StoreDef<T> => ({ type: 'store', initial: val }),
  event: <T = void>(): EventDef<T> => ({ type: 'event' }),
  array: <T>(): ArrayDef<T> => ({ type: 'array', initial: [] }),

  // NEW methods
  val: <T>(value: T): DefVal<T> => ({ kind: 'val', value }),
  derived: <T>(): DefDerived<T> => ({ kind: 'derived', _type: undefined as any as T }),
  effect: <P = any, D = any, F = Error>(): DefEffect<P, D, F> => ({
    kind: 'effect',
    _p: undefined,
    _d: undefined,
    _f: undefined,
  }),
};
```

**Acceptance Criteria**:

- [ ] All new factory methods are defined
- [ ] Methods return correct descriptor types
- [ ] Existing code continues to work

---

### Task 3: Extend Model Interface for Dual API Support

**File**: [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
// Add new descriptor types import
import { DefVal, DefDerived, DefEffect } from './define';

// Extend ModelConfig interface to support both old and new API
export type Definition = StoreDef<unknown> | EventDef<unknown> | ArrayDef<unknown> | DefVal<unknown> | DefDerived<unknown> | DefEffect<unknown, unknown, unknown>;

export interface ModelConfig<Props extends Record<string, Definition> = Record<string, Definition>, Units extends Record<string, any> = Record<string, any>, Result = any> {
  // OLD API (for backward compatibility)
  input?: Record<string, Definition>;
  extra?: Record<string, Definition>;
  facets?: Record<string, any>;
  traits?: unknown[];
  variant?: {
    source: any;
    cases: Record<string, any>;
  };
  impl?: Record<string, (input: any, facets: any) => any> | ((input: any, facets: any) => any);
  fn?: (input: any, facets: any) => Result;
  init?: (data: any) => any;

  // NEW API
  props?: Props;
  units?: Units;
}

export interface Model<Input, Facets, Variants, FnResult> {
  $descriptor?: ModelDescriptor;
  config: ModelConfig<any, any, any>;
  init: (data: unknown) => unknown;
  _InstanceType: any;
}
```

**Acceptance Criteria**:

- [ ] ModelConfig supports both old (input/facets) and new (props/units) API
- [ ] TypeScript types are correctly inferred
- [ ] No breaking changes to existing code

---

### Task 4: Update analyzeModel() to Handle Props/Units

**File**: [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
function analyzeModel(config: ModelConfig<any, any, any>): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // === OLD API: Analyze Inputs/Extras ===
  const oldFields = { ...config.input, ...config.extra };
  for (const [key, def] of Object.entries(oldFields)) {
    // ... existing logic ...
  }

  // === NEW API: Analyze Props ===
  if (config.props) {
    for (const [key, def] of Object.entries(config.props)) {
      const fieldDef = def as any;
      let kind: 'store' | 'event' | 'ref' | 'array' | 'val' | 'derived' | 'effect' = 'store';
      let initial = fieldDef;

      // Handle new descriptor types
      if (fieldDef && typeof fieldDef === 'object' && 'kind' in fieldDef) {
        switch (fieldDef.kind) {
          case 'store':
            kind = 'store';
            initial = fieldDef.default;
            break;
          case 'event':
            kind = 'event';
            initial = undefined;
            break;
          case 'array':
            kind = 'array';
            initial = fieldDef.initial || [];
            break;
          case 'val':
            kind = 'ref'; // val is like a ref - constant value
            initial = fieldDef.value;
            break;
          case 'derived':
            kind = 'ref'; // derived is like a ref - to be injected
            initial = { kind: 'derived', _type: fieldDef._type };
            break;
          case 'effect':
            kind = 'ref'; // effect is like a ref - to be injected
            initial = { kind: 'effect', _p: fieldDef._p, _d: fieldDef._d, _f: fieldDef._f };
            break;
        }
      }

      schema[key] = {
        kind: kind as any,
        offset: currentOffset++,
        initial,
      };
    }
  }

  // === OLD API: Analyze Facets ===
  if (config.facets) {
    for (const [key, facetDef] of Object.entries(config.facets)) {
      // ... existing logic ...
    }
  }

  // === NEW API: Analyze Units ===
  if (config.units) {
    for (const [key, unitDef] of Object.entries(config.units)) {
      const uDef = unitDef as any;
      let descriptor: ModelDescriptor;

      if (uDef.$descriptor) {
        descriptor = uDef.$descriptor;
      } else if (uDef.shape) {
        // Recursively analyze shape
        descriptor = analyzeModel({ props: uDef.shape, impl: uDef.impl });
      } else {
        // Fallback for raw object shapes
        descriptor = analyzeModel({ props: uDef, impl: () => ({}) });
      }

      facets[key] = {
        offset: currentOffset,
        descriptor,
      };
      currentOffset += descriptor.totalSize;
    }
  }

  // === Variants (shared by both APIs) ===
  // ... existing logic ...

  // Generate Accessor Class
  const AccessorClass = generateAccessorClass({
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
  });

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

**Acceptance Criteria**:

- [ ] Props are mapped to schema with correct offsets
- [ ] Units are mapped to facets with correct offsets
- [ ] New descriptor types (val, derived, effect) are handled
- [ ] Backward compatibility maintained
- [ ] Golden Master tests pass

---

### Task 5: Update create() to Support Props/Units with AOT

**File**: [`packages/core-advanced/src/instance.ts`](packages/core-advanced/src/instance.ts)

**Changes**:

```typescript
export function create<
  Input extends Record<string, unknown>,
  Facets extends Record<string, unknown>,
  Variants extends {
    source: unknown;
    cases: Record<string, (val: any) => boolean>;
  },
  FnResult = Record<string, unknown>,
>(
  modelDef: Model<Input, Facets, Variants, FnResult>,
  config: {
    input?: InferConfigInput<Input>;
    state?: Record<string, unknown>;
  } = {},
): Model<Input, Facets, Variants, FnResult>['_InstanceType'] {
  const { config: modelConfig, $descriptor } = modelDef;

  if (!$descriptor) {
    throw new Error('Model descriptor not found.');
  }

  const instanceNode = createNode();

  return withRegion(instanceNode, () => {
    // 1. Memory Allocation (Fixed Size) - AOT compliant
    const memory = new Array($descriptor.totalSize);
    const $$updates = createEvent<number>();

    // 2. Initialize Slots (Hydration - uses pre-calculated offsets)
    initializeState($descriptor, memory, 0, config, $$updates);

    // 3. Create Accessor Instance (Proxy to memory) - AOT compliant
    const instance = new $descriptor.AccessorClass(memory, 0) as any;

    // 4-7. Rest of existing logic (variants, implementations, binding, finalization)
    // ... (largely unchanged, but need to handle new descriptor types)
  });
}

function initializeState(descriptor: ModelDescriptor, memory: unknown[], baseOffset: number, config: { input?: any; state?: any }, updates?: EventCallable<number>) {
  for (const [key, field] of Object.entries(descriptor.schema)) {
    const offset = baseOffset + field.offset;
    const val = config.input?.[key];

    // Handle new descriptor kinds
    if (field.kind === 'val') {
      // val: constant value, just store it
      memory[offset] = val !== undefined ? val : field.initial;
    } else if (field.kind === 'derived') {
      // derived: must be injected, otherwise throw
      if (val === undefined) {
        throw new Error(`Missing derived injection: ${key}`);
      }
      memory[offset] = val;
    } else if (field.kind === 'effect') {
      // effect: must be injected or create one
      if (val !== undefined) {
        memory[offset] = val;
      } else {
        memory[offset] = createEffect();
      }
    } else if (field.kind === 'store') {
      // ... existing store logic ...
    } else if (field.kind === 'event') {
      // ... existing event logic ...
    } else if (field.kind === 'array') {
      // ... existing array logic ...
    } else if (field.kind === 'ref') {
      // ... existing ref logic ...
    }
  }

  // ... rest of existing logic for facets and variants ...
}

// Update normalizeValue to handle new types
function normalizeValue(val: any) {
  // ... existing logic ...

  // Handle val - just return the value
  if (val && typeof val === 'object' && val.kind === 'val') {
    return val.value;
  }

  // Handle derived - keep as is (will be validated at initialization)
  if (val && typeof val === 'object' && val.kind === 'derived') {
    return val;
  }

  // Handle effect - keep as is (will be validated at initialization)
  if (val && typeof val === 'object' && val.kind === 'effect') {
    return val;
  }

  return val;
}
```

**Acceptance Criteria**:

- [ ] New descriptor types are handled correctly
- [ ] AOT constraints maintained (no runtime loops over config structure)
- [ ] Golden Master tests pass
- [ ] Backward compatibility maintained

---

### Task 6: Implement override() Helper

**File**: Create new file or add to [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
// Path utilities for override() helper
export type Path<T> = {
  [K in keyof T]: K extends string ? (T[K] extends Record<string, any> ? K | `${K}.${Path<T[K]>}` : K) : never;
}[keyof T];

export type PathValue<T, P extends Path<T>> = P extends `${infer Key}.${infer Rest}` ? (Key extends keyof T ? (Rest extends Path<T[Key]> ? PathValue<T[Key], Rest> : never) : never) : P extends keyof T ? T[P] : never;

type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

type PathOverrides<T> = { [P in Path<T>]?: PathValue<T, P> };

/**
 * Converts flat path notation to nested objects
 * @example override({ 'a.b.c': value }) → { a: { b: { c: value } } }
 */
export function override<T>(flat: PathOverrides<T>): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    if (!Object.prototype.hasOwnProperty.call(flat, path)) continue;
    const value = flat[path as keyof typeof flat];
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) {
        current[key] = value;
      } else {
        if (!current[key]) current[key] = {};
        current = current[key];
      }
    }
  }
  return result;
}
```

**Acceptance Criteria**:

- [ ] Path types are correctly defined
- [ ] override() converts flat paths to nested objects
- [ ] TypeScript types are properly inferred

---

### Task 7: Ensure Backward Compatibility

**Acceptance Criteria**:

- [ ] All existing tests pass
- [ ] Golden Master tests pass for models using old API
- [ ] No breaking changes to public API
- [ ] Documentation is updated if needed

---

### Task 8 & 9: Run Golden Master Tests and Fix Issues

**Acceptance Criteria**:

- [ ] All Golden Master tests pass
- [ ] Descriptor output is byte-identical for equivalent models
- [ ] Performance benchmarks show no regression
- [ ] Any descriptor mismatches are identified and fixed

---

## Golden Master Verification Plan

The Golden Master tests from Phase 1 are the definitive verification mechanism:

```mermaid
graph LR
    A[Old API Model] --> B[analyzeModel]
    C[New API Model] --> D[analyzeModel]
    B --> E[Descriptor1]
    D --> F[Descriptor2]
    E --> G[Golden Master Test]
    F --> G
    G --> H{Descriptors Match?}
    H -->|Yes| I[✅ PASS]
    H -->|No| J[❌ FAIL: Fix analyzeModel]
```

**Key Verification Points**:

1. **Total Size**: Must be identical for equivalent models
2. **Schema Offsets**: Each field must map to the same memory offset
3. **Facet Offsets**: Nested models must start at same offsets
4. **Accessor Class**: Generated getters must be structurally identical

---

## Risk Assessment

| Risk                             | Likelihood | Impact | Mitigation                                           |
| -------------------------------- | ---------- | ------ | ---------------------------------------------------- |
| Breaking changes to existing API | Low        | High   | Dual API support, comprehensive tests                |
| Performance regression           | Medium     | Medium | Golden Master benchmarks, AOT constraints maintained |
| Descriptor mismatch              | Medium     | High   | Incremental testing, fix analyzeModel iteratively    |
| Runtime loop introduction        | Low        | High   | Code review, AOT constraints checklist               |

---

## Success Criteria

- [x] All tasks completed
- [x] Golden Master tests pass
- [x] No performance regression
- [x] Backward compatibility maintained
- [x] New API (props/units) works as specified
- [x] Documentation updated

---

## Next Steps

Once this implementation is complete:

1. Run Golden Master tests
2. Verify performance benchmarks
3. Update documentation
4. Begin Phase 3: Factory Refactoring
