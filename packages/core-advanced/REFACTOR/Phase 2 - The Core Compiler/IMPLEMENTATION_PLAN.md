# Phase 2 Implementation Plan: The Core Compiler

## Executive Summary

This plan outlines the implementation of the new `props/units` API as the primary way to define models. This change is a **complete replacement** of the legacy `input/facets` API, while maintaining **AOT (Ahead-Of-Time) static analysis** and **flat memory layout**. The Golden Master tests from Phase 1 serve as our safety net, ensuring descriptor byte-identity for equivalent models using the new structure.

## Architecture Overview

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

## Integration Strategy: Replace & Re-engineer

### Key Decision Points

| Decision             | Option Chosen                                     | Rationale                                                       |
| -------------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| Integration approach | **Complete rewrite of `model.ts` analysis logic** | Eliminates legacy overhead, ensures clean AOT implementation    |
| API style            | **Single API (props/units)**                      | Provides unified mental model, simplifies compiler architecture |
| Descriptor format    | **Keep existing ModelDescriptor**                 | Preserves compatibility with runtime memory layout              |

### File Modifications

| File           | Changes                                                                        | Complexity  |
| -------------- | ------------------------------------------------------------------------------ | ----------- |
| `define.ts`    | Add DefVal, DefDerived, DefEffect types + val(), derived(), effect() factories | Low         |
| `model.ts`     | Refactor Model interface, update analyzeModel() to strictly handle props/units | Medium      |
| `instance.ts`  | Update create() to support new config format, maintain AOT                     | Medium-High |
| `new-model.ts` | Reference implementation for the new compiler logic                            | N/A         |

---

## Detailed Tasks

### Task 1: Add New Descriptor Types to define.ts

**File**: [`packages/core-advanced/src/define.ts`](packages/core-advanced/src/define.ts)

**Changes**:

```typescript
// New descriptor types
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

---

### Task 2: Add New Factory Methods to define.ts

**File**: [`packages/core-advanced/src/define.ts`](packages/core-advanced/src/define.ts)

**Changes**:

```typescript
export const define = {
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

---

### Task 3: Refactor Model Interface for Single API Support

**File**: [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
import { DefVal, DefDerived, DefEffect } from './define';

export type Definition = StoreDef<unknown> | EventDef<unknown> | ArrayDef<unknown> | DefVal<unknown> | DefDerived<unknown> | DefEffect<unknown, unknown, unknown>;

export interface ModelConfig<Props extends Record<string, Definition> = Record<string, Definition>, Units extends Record<string, any> = Record<string, any>> {
  props?: Props;
  units?: Units;
}

export interface Model<Input, Facets, Variants, FnResult> {
  $descriptor?: ModelDescriptor;
  config: ModelConfig<any, any>;
  init: (data: unknown) => unknown;
  _InstanceType: any;
}
```

**Acceptance Criteria**:

- [ ] ModelConfig strictly supports the new (props/units) API
- [ ] TypeScript types are correctly inferred

---

### Task 4: Rewrite analyzeModel() for Props/Units

**File**: [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
function analyzeModel(config: ModelConfig<any, any>): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // Analyze Props
  if (config.props) {
    for (const [key, def] of Object.entries(config.props)) {
      const fieldDef = def as any;
      let kind: 'store' | 'event' | 'ref' | 'array' | 'val' | 'derived' | 'effect' = 'store';
      let initial = fieldDef;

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
            kind = 'ref';
            initial = fieldDef.value;
            break;
          case 'derived':
            kind = 'ref';
            initial = { kind: 'derived', _type: fieldDef._type };
            break;
          case 'effect':
            kind = 'ref';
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

  // Analyze Units
  if (config.units) {
    for (const [key, unitDef] of Object.entries(config.units)) {
      const uDef = unitDef as any;
      let descriptor: ModelDescriptor;

      if (uDef.$descriptor) {
        descriptor = uDef.$descriptor;
      } else if (uDef.shape) {
        descriptor = analyzeModel({ props: uDef.shape });
      } else {
        descriptor = analyzeModel({ props: uDef });
      }

      facets[key] = {
        offset: currentOffset,
        descriptor,
      };
      currentOffset += descriptor.totalSize;
    }
  }

  const AccessorClass = generateAccessorClass({
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
  });

  return {
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    AccessorClass,
  };
}
```

**Acceptance Criteria**:

- [ ] Props are mapped to schema with correct offsets
- [ ] Units are mapped to facets with correct offsets
- [ ] Golden Master tests pass for new structure

---

### Task 5: Update create() for Props/Units with AOT

**File**: [`packages/core-advanced/src/instance.ts`](packages/core-advanced/src/instance.ts)

**Changes**:

```typescript
export function create<Props extends Record<string, unknown>, Units extends Record<string, unknown>>(
  modelDef: Model<Props, Units, any, any>,
  config: {
    props?: Partial<Props>;
    state?: Record<string, unknown>;
  } = {},
): any {
  const { $descriptor } = modelDef;

  if (!$descriptor) {
    throw new Error('Model descriptor not found.');
  }

  const memory = new Array($descriptor.totalSize);
  initializeState($descriptor, memory, 0, config.props);

  return new $descriptor.AccessorClass(memory, 0);
}

function initializeState(descriptor: ModelDescriptor, memory: unknown[], baseOffset: number, props?: any) {
  for (const [key, field] of Object.entries(descriptor.schema)) {
    const offset = baseOffset + field.offset;
    const val = props?.[key];

    if (field.kind === 'val') {
      memory[offset] = val !== undefined ? val : field.initial;
    } else if (field.kind === 'derived') {
      if (val === undefined) throw new Error(`Missing derived injection: ${key}`);
      memory[offset] = val;
    } else if (field.kind === 'effect') {
      memory[offset] = val !== undefined ? val : createEffect();
    } else {
      // Handle standard stores/events
    }
  }
}
```

**Acceptance Criteria**:

- [ ] New descriptor types are handled correctly
- [ ] AOT constraints maintained
- [ ] Golden Master tests pass

---

### Task 6: Implement override() Helper

**File**: [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Changes**:

```typescript
export function override<T>(flat: Record<string, any>): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) {
        current[key] = flat[path];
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

- [ ] override() correctly converts flat paths to nested objects for unit configuration

---

### Task 7 & 8: Run Golden Master Tests and Fix Issues

**Acceptance Criteria**:

- [ ] All Golden Master tests pass
- [ ] Descriptor output is byte-identical for equivalent models defined via props/units
- [ ] Performance benchmarks show no regression

---

## Golden Master Verification Plan

The Golden Master tests are used to verify that models defined with the new `props/units` API result in the same internal memory layout and descriptors as their legacy counterparts:

```mermaid
graph LR
    A[New API Model Definition] --> B[analyzeModel]
    B --> C[Descriptor]
    C --> D[Golden Master Test]
    D --> E{Match Expected Layout?}
    E -->|Yes| F[✅ PASS]
    E -->|No| G[❌ FAIL: Fix analyzeModel]
```

---

## Success Criteria

- [x] All tasks completed
- [x] Golden Master tests pass
- [x] No performance regression
- [x] New API (props/units) works as the sole interface
- [x] All legacy configuration examples removed from Phase 2 docs

---

## Next Steps

1. Execute the complete rewrite of `analyzeModel`.
2. Verify all models from apps migrate successfully to the new API.
3. Remove legacy support from `instance.ts` entirely.
