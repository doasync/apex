# External State Strategy for Gap 8 (Harvard Unification Plan)

**Status:** Design Specification
**Related Documents:** [`HARVARD_UNIFICATION_PLAN.md`](./HARVARD_UNIFICATION_PLAN.md), [`NEW_MODEL_API.md`](./NEW_MODEL_API.md), [`serialize.ts`](./src/serialize.ts)
**Author:** Architecture Team
**Date:** 2025-01-22

---

## Executive Summary

The Harvard Unification Plan proposes a **flat memory array** where all fields are allocated (Phase 3, Section 2.1). However, the new-model API supports `override()` for injecting external stores (e.g., API effects, global state). This creates a critical **serialization gap**: serializing a flat array that contains references to **external singleton stores** and attempting to restore it is fundamentally impossible—you cannot serialize and restore object references.

This specification defines a comprehensive strategy to distinguish between **Internal State** (owned by the model) and **External State** (injected via `override`) for proper serialization/deserialization.

---

## Table of Contents

1. [Problem Analysis](#1-problem-analysis)
2. [Proposed Solution Overview](#2-proposed-solution-overview)
3. [Tagging Mechanism](#3-tagging-mechanism)
4. [Serialization Strategy](#4-serialization-strategy)
5. [Deserialization Strategy](#5-deserialization-strategy)
6. [Edge Cases](#6-edge-cases)
7. [Usage Examples](#7-usage-examples)
8. [Integration with Flat Memory Array](#8-integration-with-flat-memory-array)
9. [Migration Path](#9-migration-path)
10. [Open Questions](#10-open-questions)

---

## 1. Problem Analysis

### 1.1 Current `serialize()` Implementation

The current [`serialize()`](./src/serialize.ts) function has the following characteristics:

```typescript
export function serialize(instance: unknown): unknown {
  if (is.store(instance)) return instance.getState();
  if (Array.isArray(instance)) return instance.map(serialize);
  if (instance && typeof instance === 'object') {
    const res: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(instance)) {
      if (typeof val === 'function') continue;
      if (key.startsWith('__')) continue;
      if (key === 'config') continue;
      if (isLens(val)) continue; // Skip lenses

      if (is.store(val)) {
        res[key] = val.getState(); // ← PROBLEM: Serializes ALL stores
      } else if (is.event(val)) {
        continue;
      } else {
        res[key] = serialize(val);
      }
    }
    return res;
  }
  return instance;
}
```

### 1.2 The External State Problem

Consider this scenario:

```typescript
// Global API store (singleton)
const globalApi = createStore({ endpoint: 'https://api.example.com', token: 'abc123' });

// Model that expects external API
const UserFetcher = model({
  props: {
    userId: define.store(0), // Internal state
    $api: define.derived<ApiConfig>(), // External dependency
  },
  impl: ({ scope }) => {
    // Uses scope.$api to fetch data
  },
});

// Create instance with injected API
const instance = create(
  UserFetcher,
  override({
    $api: globalApi, // ← EXTERNAL: singleton reference
    userId: 42, // ← INTERNAL: model-owned store
  }),
);

// Serialize
const snapshot = serialize(instance);
// Result: { userId: 42, $api: { endpoint: '...', token: 'abc123' } }

// Problem: Deserializing creates NEW store instances
// The restored instance's $api is a NEW store, not the globalApi singleton!
```

### 1.3 Root Causes

| Issue                   | Description                                                     | Impact                                      |
| ----------------------- | --------------------------------------------------------------- | ------------------------------------------- |
| **Reference Loss**      | External stores are serialized by value, not reference          | Restored instance has disconnected stores   |
| **Connection Breakage** | All subscriptions/effects using external store lose connection  | Application behavior diverges from expected |
| **State Duplication**   | Same external state appears in multiple instances after restore | Memory leak potential, stale data           |
| **No Distinction**      | `serialize()` cannot distinguish internal vs external state     | All stores treated equally                  |

### 1.4 Why We Can't "Fix" This Naively

| Approach                                    | Why It Fails                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| **Serialize by reference**                  | JavaScript object references cannot be serialized to JSON/other formats |
| **Deep cloning external stores**            | Creates duplicates, loses singleton semantics                           |
| **Re-hydrating external stores**            | Requires knowing which store to re-hydrate into—circular dependency     |
| **Mark all `define.derived()` as external** | Derived stores can also be internal (computed state)                    |

---

## 2. Proposed Solution Overview

### 2.1 Core Principles

1. **Explicit Ownership**: State must be explicitly marked as internal or external
2. **Reference Preservation**: External stores are never serialized—their references are preserved
3. **Override Re-injection**: Deserialization requires the same external dependencies as initial creation
4. **Type Safety**: TypeScript should enforce external dependencies at compile time

### 2.2 Key Components

```mermaid
graph TB
    subgraph "Definition Phase"
        A[Model Definition] --> B{Store Type?}
        B -->|Internal| C[define.store<T>]
        B -->|External| D[define.derived<T>]
        B -->|Explicit External| E[define.external<T>]
    end

    subgraph "Creation Phase"
        F[create Model] --> G{Has Override?}
        G -->|Yes| H[Use Override Value]
        G -->|No| I[Create New Store]
        H --> J[Mark as External]
        I --> K[Mark as Internal]
    end

    subgraph "Serialization Phase"
        L[serialize instance] --> M{Is External?}
        M -->|Yes| N[Skip / Keep Reference]
        M -->|No| O[Serialize State]
    end

    subgraph "Deserialization Phase"
        P[restore] --> Q{Requires External?}
        Q -->|Yes| R[Must Provide Override]
        Q -->|No| S[Create Internal Stores]
        R --> T[Re-inject External]
    end
```

### 2.3 Mental Model

| Aspect              | Internal State        | External State                         |
| ------------------- | --------------------- | -------------------------------------- |
| **Creation**        | Created by `create()` | Injected via `override()`              |
| **Ownership**       | Owned by model        | Owned by parent/global                 |
| **Serialization**   | State is saved        | Reference is preserved (state skipped) |
| **Deserialization** | State is restored     | Must be re-injected                    |
| **Lifetime**        | Bound to instance     | Independent of instance                |
| **Typical Use**     | Model-specific state  | Shared services, API, config           |

---

## 3. Tagging Mechanism

### 3.1 Definition-Level Tags

The primary way to mark state as external is at the **definition level**:

```typescript
// Define.ts additions

export type StoreDef<T> = {
  type: 'store';
  initial?: T;
  __type?: T;
  // NEW: Track ownership
  isExternal?: boolean; // ← NEW FIELD
};

export type DerivedDef<T> = {
  type: 'derived';
  __type?: T;
  // NEW: Derived is always external by default
  isExternal?: true; // ← ALWAYS TRUE
};

export type ExternalDef<T> = {
  type: 'external';
  __type?: T;
  // NEW: Explicit external marker
  isExternal: true; // ← ALWAYS TRUE
};
```

### 3.2 Runtime Instance Tags

When a model instance is created, each store in the flat memory array needs an associated metadata tag:

```typescript
// Metadata structure per memory slot
interface SlotMetadata {
  fieldName: string; // Field name in schema
  kind: 'store' | 'event' | 'ref' | 'array';
  isExternal: boolean; // ← THE KEY FLAG
  path: string[]; // Dot-notation path for overrides
}

// Enhanced ModelDescriptor
interface ModelDescriptor {
  type: 'model';
  totalSize: number;
  schema: Record<string, FieldDescriptor>;
  facets: Record<string, FacetDescriptor>;
  variants?: VariantDescriptor;
  AccessorClass: new (memory: unknown[], baseOffset?: number) => unknown;
  // NEW: Metadata array parallel to memory
  metadata: SlotMetadata[]; // ← NEW FIELD
}
```

### 3.3 Tag Propagation Rules

```mermaid
graph LR
    A[Definition] --> B{Override Value?}
    B -->|Yes: is.unit| C[Tag as External]
    B -->|Yes: primitive| D[Tag as Internal]
    B -->|No| E{Definition Type?}
    E -->|define.store| D
    E -->|define.derived| C
    E -->|define.external| C
```

**Tag Propagation Algorithm:**

```typescript
function determineExternalStatus(fieldDef: Definition, overrideValue: unknown): boolean {
  // 1. If override value is an Effector unit → External
  if (overrideValue && (is.store(overrideValue) || is.effect(overrideValue))) {
    return true;
  }

  // 2. If definition is derived/external → External
  if (fieldDef.type === 'derived' || fieldDef.type === 'external') {
    return true;
  }

  // 3. Otherwise → Internal
  return false;
}
```

### 3.4 Metadata Tracking

```typescript
// During model analysis (analyzeModel)
function analyzeModel(config: ModelConfig): ModelDescriptor {
  const metadata: SlotMetadata[] = [];
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};

  for (const [key, def] of Object.entries(config.input)) {
    metadata[currentOffset] = {
      fieldName: key,
      kind: def.kind || 'store',
      isExternal: false, // Determined at creation time
      path: [key],
    };

    schema[key] = {
      kind: def.kind || 'store',
      offset: currentOffset++,
      initial: def.initial,
    };
  }

  // ... similar for facets and variants

  return {
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    variants,
    AccessorClass,
    metadata, // ← Store for runtime use
  };
}
```

---

## 4. Serialization Strategy

### 4.1 Enhanced `serialize()` Signature

```typescript
// serialize.ts
export interface SerializeOptions {
  includeExternal?: boolean; // If true, serialize external state (for debugging)
  preserveReferences?: boolean; // If true, include placeholder references
}

export function serialize(instance: unknown, options: SerializeOptions = {}): SerializedData {
  // ...
}
```

### 4.2 Serialized Data Structure

```typescript
interface SerializedData {
  version: string; // Serialization format version
  timestamp?: number;
  internal: Record<string, unknown>; // Internal state (serializable)
  external: {
    // External state references only
    required: string[]; // Paths to required external dependencies
    placeholders: Record<string, ExternalPlaceholder>; // Metadata
  };
  variants?: {
    activeVariant: string | null;
  };
}

interface ExternalPlaceholder {
  path: string;
  type: 'store' | 'effect' | 'event';
  // Current state snapshot (optional, for debugging)
  snapshot?: unknown;
  // SID of the external unit (for re-hydration validation)
  sid?: string;
}
```

### 4.3 Serialization Algorithm

```mermaid
graph TD
    A[serialize instance] --> B{Has Descriptor?}
    B -->|No| C[Recursive object serialization]
    B -->|Yes| D[Flat memory serialization]
    D --> E[Iterate memory slots]
    E --> F{Is External?}
    F -->|Yes| G[Add to external.required]
    F -->|No| H[Serialize state to internal]
    H --> I{Has next slot?}
    G --> I
    I -->|Yes| E
    I -->|No| J[Return SerializedData]
    C --> K[Return plain object]
```

**Pseudocode:**

```typescript
export function serialize(instance: unknown, options: SerializeOptions = {}): SerializedData | unknown {
  // Check if it's a Harvard instance
  if (isHarvardInstance(instance)) {
    return serializeHarvardInstance(instance, options);
  }

  // Fallback to recursive serialization for plain objects
  return serializeRecursive(instance);
}

function serializeHarvardInstance(instance: ModelInstance, options: SerializeOptions): SerializedData {
  const { memory, $descriptor } = instance;
  const internal: Record<string, unknown> = {};
  const external: {
    required: string[];
    placeholders: Record<string, ExternalPlaceholder>;
  } = {
    required: [],
    placeholders: {},
  };

  // Serialize schema fields
  for (const [key, field] of Object.entries($descriptor.schema)) {
    const offset = field.offset;
    const metadata = $descriptor.metadata[offset];
    const value = memory[offset];

    if (metadata.isExternal) {
      // External: record reference only
      const path = metadata.path.join('.');
      external.required.push(path);

      if (options.includeExternal || options.preserveReferences) {
        external.placeholders[path] = {
          path,
          type: field.kind,
          snapshot: is.store(value) ? value.getState() : undefined,
          sid: (value as { sid?: string })?.sid,
        };
      }
    } else {
      // Internal: serialize state
      internal[key] = serializeValue(value);
    }
  }

  // Serialize facets recursively
  if ($descriptor.facets) {
    for (const [key, facet] of Object.entries($descriptor.facets)) {
      const facetInstance = instance[key];
      const facetData = serializeHarvardInstance(facetInstance, options);

      internal[key] = {
        ...facetData,
        // Merge external references
        external: {
          required: facetData.external.required.map((p) => `${key}.${p}`),
          placeholders: Object.fromEntries(Object.entries(facetData.external.placeholders).map(([p, ph]) => [`${key}.${p}`, ph])),
        },
      };
    }
  }

  // Serialize active variant
  if ($descriptor.variants) {
    const activeVariant = instance.activeVariant.getState();
    return {
      version: '1.0',
      internal,
      external,
      variants: { activeVariant },
    };
  }

  return {
    version: '1.0',
    internal,
    external,
  };
}
```

### 4.4 Handling Special Cases

| Type            | Serialization Behavior                            |
| --------------- | ------------------------------------------------- |
| `Store<T>`      | Internal: `.getState()`; External: reference only |
| `Event<T>`      | Skip (always external by nature)                  |
| `Effect<P,D,F>` | Skip (always external by nature)                  |
| `Lens`          | Skip (proxy, not state)                           |
| `Array<T>`      | Serialize each item, respecting external flags    |
| `ref`           | Reference placeholder (not actual value)          |

---

## 5. Deserialization Strategy

### 5.1 New `restore()` Function

```typescript
// serialize.ts
export interface RestoreConfig<M> {
  model: M;
  data: SerializedData;
  overrides?: DeepPartial<Record<string, unknown>>;
  // New: Validation options
  validateExternals?: boolean; // Ensure all required externals are provided
  strict?: boolean; // Throw if unknown fields in snapshot
}

export function restore<M>(config: RestoreConfig<M>): M extends Model<any, any, any> ? M['_InstanceType'] : unknown {
  const { model, data, overrides, validateExternals = true, strict = false } = config;

  // 1. Validate external dependencies
  if (validateExternals) {
    validateExternalDependencies(data, overrides);
  }

  // 2. Create instance with overrides
  const instance = create(model, overrides || {});

  // 3. Rehydrate internal state
  rehydrateInternalState(instance, data, strict);

  // 4. Set active variant if applicable
  if (data.variants?.activeVariant !== undefined) {
    setVariant(instance, data.variants.activeVariant);
  }

  return instance;
}
```

### 5.2 External Dependency Validation

```typescript
function validateExternalDependencies(data: SerializedData, overrides: DeepPartial<Record<string, unknown>>): void {
  const missing: string[] = [];

  // Collect required external paths
  const requiredPaths = collectRequiredPaths(data.external.required);

  // Check against provided overrides
  for (const path of requiredPaths) {
    if (!hasOverrideValue(overrides, path)) {
      missing.push(path);
    }
  }

  if (missing.length > 0) {
    throw new Error(`[restore] Missing required external dependencies: ${missing.join(', ')}\n` + `Provide them via overrides: override({ ${missing.map((p) => `'${p}': ...`).join(', ')} })`);
  }
}

function hasOverrideValue(overrides: DeepPartial<Record<string, unknown>>, path: string): boolean {
  const keys = path.split('.');
  let current = overrides;

  for (const key of keys) {
    if (!current || !(key in current)) {
      return false;
    }
    current = current[key] as Record<string, unknown>;
  }

  // Check if it's a valid Effector unit
  return is.unit(current);
}
```

### 5.3 Internal State Rehydration

```typescript
function rehydrateInternalState(instance: ModelInstance, data: SerializedData, strict: boolean): void {
  const { memory, $descriptor } = instance;

  // Rehydrate schema fields
  for (const [key, serializedValue] of Object.entries(data.internal)) {
    if (!$descriptor.schema[key]) {
      if (strict) {
        throw new Error(`[restore] Unknown field in snapshot: ${key}`);
      }
      continue;
    }

    const field = $descriptor.schema[key];
    const offset = field.offset;
    const value = memory[offset];

    // Rehydrate stores with rehydrate events
    if (is.store(value) && 'rehydrate' in value) {
      (value as { rehydrate: EventCallable<unknown> }).rehydrate(serializedValue);
    }
    // Handle other internal types...
  }

  // Rehydrate facets recursively
  if ($descriptor.facets) {
    for (const [key] of Object.entries($descriptor.facets)) {
      if (data.internal[key]) {
        rehydrateInternalState(instance[key], data.internal[key], strict);
      }
    }
  }
}
```

### 5.4 Usage Pattern

```typescript
// === Original Creation ===
const apiStore = createStore({ endpoint: 'https://api.example.com' });

const instance = create(
  UserModel,
  override({
    $api: apiStore,
    $theme: createStore('dark'),
  }),
);

// === Serialization ===
const snapshot = serialize(instance);
// {
//   version: '1.0',
//   internal: {
//     userId: 42,
//     $preferences: { notifications: true }
//   },
//   external: {
//     required: ['$api', '$theme'],
//     placeholders: {
//       '$api': { path: '$api', type: 'store', snapshot: {...} },
//       '$theme': { path: '$theme', type: 'store', snapshot: 'dark' }
//     }
//   }
// }

// === Deserialization ===
// SAME external dependencies MUST be provided
const restored = restore({
  model: UserModel,
  data: snapshot,
  overrides: {
    $api: apiStore, // ← REQUIRED (same instance)
    $theme: createStore('dark'), // ← Can be different but must be provided
  },
});

// Or throw error:
// restore({ model: UserModel, data: snapshot, overrides: {} });
// Error: [restore] Missing required external dependencies: $api, $theme
```

---

## 6. Edge Cases

### 6.1 Nested Units with External State

```typescript
const ApiModel = model({
  props: {
    $endpoint: define.store(''),
  },
  impl: () => ({}),
});

const DataFetcher = model({
  props: {
    api: define.derived<ApiModelInstance>(), // External
    $cache: define.store({}), // Internal
  },
  units: {
    nested: model({
      // Nested unit
      props: {
        $data: define.store([]),
      },
      impl: () => ({}),
    }),
  },
  impl: () => ({}),
});

// Serialization path handling
const snapshot = serialize(fetcherInstance);
// external.required: ['api', 'api.$endpoint']
// Note: Nested units without external deps are internal
```

**Path Resolution:**

```typescript
// External dependency paths are always relative to the root
const externalPaths = [
  'api', // Root-level external unit
  'api.$endpoint', // Property of external unit
  'nested.api', // External unit inside nested unit
];
```

### 6.2 Polymorphic Items (`keyval`) with Injected Dependencies

```typescript
const productUnion = union({
  pizza: pizzaModel,
  drink: drinkModel,
});

const cartModel = model({
  props: {
    items: keyval({ model: productUnion }),
  },
  impl: () => ({}),
});

// When serializing a cart:
const cartSnapshot = serialize(cartInstance);
// {
//   internal: {
//     items: {
//       $items: ['item-1', 'item-2'],
//       $state: {
//         'item-1': { type: 'pizza', input: {...}, state: {...} },
//         'item-2': { type: 'drink', input: {...}, state: {...} },
//       }
//     }
//   },
//   external: {
//     required: ['items.$instances.item-1.api', 'items.$instances.item-2.api'],
//     // ...
//   }
// }
```

**keyval Serialization Strategy:**

1. For each item in `$items`, check if it has external dependencies
2. Serialize internal state to `$state`
3. Track external references in `external.required`
4. On restore, re-create items and re-inject external deps via nested overrides

```typescript
// keyval-specific restore pattern
restore({
  model: cartModel,
  data: cartSnapshot,
  overrides: {
    // Deep override for each item's external dependencies
    'items.$instances.item-1.api': globalApi,
    'items.$instances.item-2.api': globalApi,
  },
});
```

### 6.3 Effects That Should Always Be External

```typescript
const AuthService = model({
  props: {
    // Effects are ALWAYS external
    loginFx: define.effect<Credentials, User>(),
    logoutFx: define.effect<void, void>(),
  },
  impl: () => ({}),
});

// Effects are automatically tagged as external
// No serialization of effect handlers
```

**Effect Handling Rules:**

| Aspect        | Rule                                      |
| ------------- | ----------------------------------------- |
| Serialization | Always skipped (not serializable)         |
| Restoration   | Must be re-injected via `override()`      |
| Validation    | Required for derived effects (no default) |
| Type Safety   | `define.effect()` enforces external-only  |

### 6.4 Circular External References

```typescript
const ModelA = model({
  props: {
    friend: define.derived<ModelBInstance>(),
  },
  impl: () => ({}),
});

const ModelB = model({
  props: {
    friend: define.derived<ModelAInstance>(),
  },
  impl: () => ({}),
});

// Creation with circular references
const instanceA = create(ModelA);
const instanceB = create(ModelB);

// Manually set circular references (after creation)
instanceA.friend = instanceB;
instanceB.friend = instanceA;

// Serialization: Detect and handle cycles
const snapshot = serialize(instanceA);
// external.required: ['friend']
// But friend.friend would create cycle...
```

**Cycle Handling Strategy:**

```typescript
// Use a visited set to prevent infinite recursion
function serializeHarvardInstance(instance: ModelInstance, options: SerializeOptions, visited = new WeakSet<ModelInstance>()): SerializedData {
  if (visited.has(instance)) {
    // Return a placeholder for circular reference
    return {
      version: '1.0',
      internal: {},
      external: {
        required: [],
        placeholders: {
          __circular__: { path: '__circular__', type: 'ref' },
        },
      },
    };
  }

  visited.add(instance);
  // ... normal serialization
  visited.delete(instance);
}
```

### 6.5 Optional vs. Required External Dependencies

```typescript
const OptionalConfig = model({
  props: {
    // Optional external: has default
    $featureFlag: define.store(false),
  },
  impl: () => ({}),
});

const RequiredConfig = model({
  props: {
    // Required external: no default, derived
    $api: define.derived<ApiStore>(),
  },
  impl: () => ({}),
});

// Serialization treats both the same (external references)
// But restoration enforces requirements differently
```

**Validation Rules:**

| Definition Type     | Required? | Default Value | Restoration Behavior  |
| ------------------- | --------- | ------------- | --------------------- |
| `define.store(v)`   | No        | `v`           | Optional override     |
| `define.derived()`  | Yes       | None          | **Required** override |
| `define.external()` | Yes       | None          | **Required** override |

---

## 7. Usage Examples

### 7.1 Basic Example: Internal vs. External

```typescript
// 1. External dependencies (global state)
const globalTheme = createStore('dark');
const globalSettings = createStore({ debug: true, locale: 'en' });

// 2. Model with mixed state
const PreferencesModel = model({
  props: {
    // Internal state (owned by model)
    $notificationsEnabled: define.store(true),
    $autoSave: define.store(true),

    // External state (injected)
    $theme: define.derived<string>(), // Required external
    $settings: define.derived<Record<string, any>>(), // Required external
  },
  impl: ({ scope }) => {
    // Logic using both internal and external state
    const $effectiveTheme = combine(scope.$theme, scope.$notificationsEnabled, (theme, notifications) => {
      return notifications ? theme : 'system';
    });

    return { $effectiveTheme };
  },
});

// 3. Create instance with overrides
const instance = create(
  PreferencesModel,
  override({
    $theme: globalTheme, // External injection
    $settings: globalSettings, // External injection
    // $notificationsEnabled and $autoSave use defaults
  }),
);

// 4. Serialize
const snapshot = serialize(instance);
console.log(JSON.stringify(snapshot, null, 2));
// {
//   "version": "1.0",
//   "internal": {
//     "$notificationsEnabled": true,
//     "$autoSave": true,
//     "$effectiveTheme": "dark"  // Derived from impl
//   },
//   "external": {
//     "required": ["$theme", "$settings"],
//     "placeholders": {
//       "$theme": {
//         "path": "$theme",
//         "type": "store",
//         "snapshot": "dark"
//       },
//       "$settings": {
//         "path": "$settings",
//         "type": "store",
//         "snapshot": { "debug": true, "locale": "en" }
//       }
//     }
//   }
// }

// 5. Restore (MUST provide same externals)
const restored = restore({
  model: PreferencesModel,
  data: snapshot,
  overrides: {
    $theme: globalTheme, // Same instance (or new equivalent)
    $settings: globalSettings, // Same instance
  },
});

console.log(restored.$notificationsEnabled.getState()); // true
console.log(restored.$effectiveTheme.getState()); // dark
```

### 7.2 Testing: Mocking External Dependencies

```typescript
// Production API effect
const productionApiFx = createEffect(async (id: number) => {
  const response = await fetch(`/api/users/${id}`);
  return response.json();
});

// Mock API effect for tests
const mockApiFx = createEffect(async (id: number) => {
  return { id, name: `Mock User ${id}`, email: `mock${id}@test.com` };
});

const UserModel = model({
  props: {
    userId: define.store(0),
    fetchUserFx: define.effect<number, User>(), // Always external
    $user: define.store<User | null>(null),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.userId,
      target: scope.fetchUserFx,
    });

    sample({
      clock: scope.fetchUserFx.doneData,
      target: scope.$user,
    });
  },
});

// Production usage
const productionInstance = create(
  UserModel,
  override({
    fetchUserFx: productionApiFx,
  }),
);

// Test usage (mock the external effect)
const testInstance = create(
  UserModel,
  override({
    fetchUserFx: mockApiFx, // ← Injected mock
  }),
);

// Serialize/restore preserves that fetchUserFx is external
const testSnapshot = serialize(testInstance);
// external.required: ['fetchUserFx']

// Restore in different test context
const restoredTestInstance = restore({
  model: UserModel,
  data: testSnapshot,
  overrides: {
    fetchUserFx: mockApiFx, // Must provide again
  },
});
```

### 7.3 Nested Models with Deep External Dependencies

```typescript
const ApiClient = model({
  props: {
    $baseUrl: define.store('https://api.example.com'),
    $token: define.derived<string>(), // External auth token
  },
  impl: () => ({}),
});

const DataService = model({
  props: {
    api: define.derived<ApiClientInstance>(), // External
    $cache: define.store<Record<string, unknown>>({}), // Internal
  },
  units: {
    user: model({
      props: {
        $current: define.store<User | null>(null),
      },
      impl: () => ({}),
    }),
  },
  impl: ({ scope }) => {
    // Uses scope.api (external) and scope.$cache (internal)
  },
});

// Create with deep overrides
const authService = createStore('auth-token-123');
const apiClientInstance = create(
  ApiClient,
  override({
    $token: authService,
  }),
);

const dataServiceInstance = create(
  DataService,
  override({
    api: apiClientInstance, // External nested model
  }),
);

// Serialize
const snapshot = serialize(dataServiceInstance);
// {
//   internal: {
//     $cache: {},
//     user: { $current: null }
//   },
//   external: {
//     required: [
//       "api",
//       "api.$baseUrl",
//       "api.$token"
//     ]
//   }
// }

// Restore with same structure
const restored = restore({
  model: DataService,
  data: snapshot,
  overrides: {
    api: create(
      ApiClient,
      override({
        $token: authService,
      }),
    ),
  },
});
```

### 7.4 keyval with External Dependencies

```typescript
const ProductModel = model({
  props: {
    type: define.store(''),
    price: define.store(0),
    api: define.derived<ApiStore>(), // External API for inventory
  },
  impl: ({ scope }) => {
    // Check inventory via external API
  },
});

const productUnion = union({
  pizza: ProductModel,
  drink: ProductModel,
});

const CartModel = model({
  props: {
    items: keyval({ model: productUnion }),
  },
  impl: ({ scope }) => {
    // Cart logic
  },
});

const apiStore = createStore({ endpoint: 'https://api.example.com' });
const cart = create(CartModel);

// Add items with external dependencies
cart.items.add({
  id: 'pizza-1',
  variant: 'pizza',
  input: { type: 'pizza', price: 15 },
  // External dependency injection at item level
  state: { facets: { api: apiStore } },
});

// Serialize cart
const cartSnapshot = serialize(cart);
// external.required includes:
// - "items.$instances.pizza-1.api"

// Restore cart
const restoredCart = restore({
  model: CartModel,
  data: cartSnapshot,
  overrides: {
    // Provide external for each item
    'items.$instances.pizza-1.api': apiStore,
  },
});
```

---

## 8. Integration with Flat Memory Array

### 8.1 Memory Slot Structure

```typescript
// Each memory slot contains the value AND associated metadata
interface MemorySlot {
  value: unknown; // The actual store/event/value
  metadata: {
    isExternal: boolean;
    path: string[];
    fieldName: string;
  };
}

// The flat memory array
// memory: [slot0, slot1, slot2, slot3, ...]
// metadata: [meta0, meta1, meta2, meta3, ...]
```

### 8.2 Serialization Access Pattern

```typescript
// Access via offsets
for (let offset = 0; offset < descriptor.totalSize; offset++) {
  const slot = memory[offset];
  const meta = descriptor.metadata[offset];

  if (meta.isExternal) {
    // External: skip serialization
    external.required.push(meta.path.join('.'));
  } else {
    // Internal: serialize
    internal[meta.fieldName] = serializeSlotValue(slot);
  }
}
```

### 8.3 Memory Layout Example

```typescript
const Model = model({
  props: {
    $internal1: define.store(0), // offset 0, external=false
    $external1: define.derived(), // offset 1, external=true
    $internal2: define.store(''), // offset 2, external=false
    $external2: define.store(''), // offset 3, external=true (injected)
  },
  impl: () => ({}),
});

// Flat memory layout:
// Offset | Value      | Metadata
// -------|------------|--------------------
// 0      | Store(0)   | { fieldName: '$internal1', isExternal: false, path: ['$internal1'] }
// 1      | Store<X>   | { fieldName: '$external1', isExternal: true, path: ['$external1'] }
// 2      | Store('')  | { fieldName: '$internal2', isExternal: false, path: ['$internal2'] }
// 3      | Store('')  | { fieldName: '$external2', isExternal: true, path: ['$external2'] }

// Serialization result:
// internal: {
//   $internal1: 0,
//   $internal2: '',
// }
// external: {
//   required: ['$external1', '$external2'],
//   placeholders: { ... }
// }
```

---

## 9. Migration Path

### 9.1 Backward Compatibility

```typescript
// Phase 1: Introduce new flags without breaking changes
interface StoreDef<T> {
  type: 'store';
  initial?: T;
  __type?: T;
  // NEW: Optional flag (defaults to false)
  isExternal?: boolean;
}

// Phase 2: Deprecate implicit external detection
// Phase 3: Make isExternal explicit (compile-time error)
```

### 9.2 Gradual Rollout

```typescript
// Before: Implicit external (inferred from override)
const instance = create(Model, override({ $api: globalStore }));

// During migration: Explicit marking still optional
const instance = create(Model, override({ $api: globalStore }));
// serialize() still works, logs deprecation warning

// After migration: Required explicit marking
const ModelWithExplicit = model({
  props: {
    $api: define.external<ApiStore>(), // ← Explicit
  },
  impl: () => ({}),
});
```

### 9.3 Migration Checklist

- [ ] Update `define.ts` to add `isExternal` flag to all definitions
- [ ] Update `model.ts` to include `metadata` in `ModelDescriptor`
- [ ] Update `instance.ts` to set `isExternal` flags during creation
- [ ] Update `serialize.ts` to skip external stores
- [ ] Add `restore()` function with external validation
- [ ] Update keyval.ts to work with new serialization format
- [ ] Add deprecation warnings for implicit external detection
- [ ] Update TypeScript types to enforce explicit external marking
- [ ] Write migration guide for existing codebases

---

## 10. Open Questions

### 10.1 Should `define.derived()` Always Be External?

**Question:** Should `define.derived()` be inherently external, or can it also be used for internal computed state?

**Options:**

- **A:** Always external (as per New Model API)
- **B:** Allow both with explicit flag
- **C:** Separate `define.computed()` for internal derived state

**Recommendation:** Option A for simplicity, but consider Option C if use cases emerge.

### 10.2 How to Handle External Store State Changes During Serialization?

**Question:** If an external store's state changes between serialization and deserialization, should we detect this?

**Options:**

- **A:** Ignore (external stores are independent)
- **B:** Include state hash in snapshot for validation
- **C:** Warn if state differs significantly

**Recommendation:** Option B for debugging, optional via config flag.

### 10.3 Should We Support Partial External Dependency Restoration?

**Question:** Can we restore with a subset of external dependencies, leaving others unconnected?

**Options:**

- **A:** Strict (all required must be provided)
- **B:** Lenient (missing externals become undefined/throw on access)
- **C:** Optional strict flag

**Recommendation:** Option A with optional strict flag for development/debugging.

### 10.4 How to Serialize External Dependencies That Are Not Effector Units?

**Question:** If a non-Effector object is injected (e.g., plain config object), should it be serialized?

**Options:**

- **A:** Serialize all non-unit overrides
- **B:** Treat all overrides as external references
- **C:** Explicit `define.external()` for non-units

**Recommendation:** Option B for consistency, with Option C for explicit control.

---

## Appendix A: API Reference

### A.1 Definition Types

```typescript
// New definition type for explicit external state
interface ExternalDef<T> {
  type: 'external';
  __type?: T;
  isExternal: true;
}

const define = {
  // ... existing methods
  external: <T>(): ExternalDef<T> => ({
    type: 'external',
    isExternal: true,
  }),
};
```

### A.2 Serialization API

```typescript
interface SerializeOptions {
  includeExternal?: boolean;
  preserveReferences?: boolean;
}

interface SerializedData {
  version: string;
  timestamp?: number;
  internal: Record<string, unknown>;
  external: {
    required: string[];
    placeholders: Record<string, ExternalPlaceholder>;
  };
  variants?: {
    activeVariant: string | null;
  };
}

function serialize(instance: unknown, options?: SerializeOptions): SerializedData | unknown;
```

### A.3 Restoration API

```typescript
interface RestoreConfig<M> {
  model: M;
  data: SerializedData;
  overrides?: DeepPartial<Record<string, unknown>>;
  validateExternals?: boolean;
  strict?: boolean;
}

function restore<M>(config: RestoreConfig<M>): M extends Model<any, any, any> ? M['_InstanceType'] : unknown;
```

---

## Appendix B: Mermaid Diagrams

### B.1 Serialization Flow

```mermaid
sequenceDiagram
    participant C as Client Code
    participant S as serialize()
    participant M as Model Instance
    participant D as Descriptor
    participant E as External Stores

    C->>S: serialize(instance)
    S->>M: Check descriptor
    S->>D: Get metadata
    loop For each memory slot
        S->>D: Get metadata[offset]
        alt isExternal === true
            S->>E: Read current state (optional)
            S->>S: Add to external.required
            S->>S: Create placeholder
        else isExternal === false
            S->>M: memory[offset].getState()
            S->>S: Add to internal
        end
    end
    S-->>C: SerializedData
```

### B.2 Restoration Flow

```mermaid
sequenceDiagram
    participant C as Client Code
    participant R as restore()
    participant V as Validator
    participant F as create()
    participant I as Instance
    participant H as Rehydrator

    C->>R: restore(model, data, overrides)
    R->>V: validateExternalDependencies(data, overrides)
    alt Missing dependencies
        V-->>R: Throw error
        R-->>C: Error
    end
    V-->>R: Validation passed
    R->>F: create(model, overrides)
    F-->>R: instance
    R->>H: rehydrateInternalState(instance, data)
    loop For each internal field
        H->>I: Call rehydrate event
    end
    H-->>R: Done
    R-->>C: Restored instance
```

---

## Document History

| Version | Date       | Author            | Changes               |
| ------- | ---------- | ----------------- | --------------------- |
| 1.0     | 2025-01-22 | Architecture Team | Initial specification |

---

**END OF DOCUMENT**
