# Core-Apex V2.0 Migration Analysis

> **Generated:** 2026-02-04
> **Purpose:** Document current implementation and identify gaps for v2.0 redesign
> **Scope:** `packages/core-apex` and `apps/game-apex`

---

## Table of Contents

1. [Directory Structures](#1-directory-structures)
2. [Current API Surface](#2-current-api-surface)
3. [Architecture Patterns](#3-architecture-patterns)
4. [Type System Analysis](#4-type-system-analysis)
5. [Factory and Lifecycle Logic](#5-factory-and-lifecycle-logic)
6. [V2.0 Requirements](#6-v20-requirements)
7. [Gap Analysis](#7-gap-analysis)
8. [Migration Strategy](#8-migration-strategy)
9. [Risk Areas](#9-risk-areas)

---

## 1. Directory Structures

### 1.1 packages/core-apex Structure

```
packages/core-apex/
├── src/
│   ├── accessor.ts          # Accessor class generation and property definitions
│   ├── action.ts           # Transactional action helper
│   ├── collision.ts        # Name collision detection types
│   ├── definitions.ts      # Definition API (define.* methods)
│   ├── descriptor.ts        # AOT model analysis
│   ├── factory.ts          # Instance creation and wiring
│   ├── lifecycle.ts        # Zombie protection and lifecycle controllers
│   ├── mapper.ts           # Generic type replacement utilities
│   ├── model.ts            # model() function definition
│   ├── noop.ts            # No-op unit creation for optional deps
│   ├── paths.ts            # Path-based override utilities
│   ├── redefine.ts         # Model inheritance/redefinition
│   └── types.ts           # Core type definitions (700+ lines)
├── __tests__/
│   ├── action.test.ts
│   ├── active_method.test.ts
│   ├── definitions-new.test.ts
│   ├── feature-inject.test.ts
│   ├── generics_*.test.ts (multiple)
│   ├── leak.test.ts
│   ├── model.test.ts
│   ├── performance.test.ts
│   ├── port-binding.test.ts
│   └── utils/
│       ├── leak-detector.ts
│       └── leak-utils.ts
├── docs/
│   └── GENERIC_SUBSTITUTION_RESEARCH.md
├── index.ts                # Public API exports
├── package.json            # Package configuration
├── tsconfig.json          # TypeScript configuration
├── README.md              # (empty)
├── REDESIGN_DEFINE_SYSTEM_variant-1.md  # V2.0 design document
├── REDESIGN_DEFINE_SYSTEM_variant-2.md
├── REDESIGN_DEFINE_SYSTEM_variant-3.md
├── DEFINE_SYSTEM_TEST_PLAN.md
├── MEMORY_LEAK_REPORT.md
└── WORKFLOW_MEMORY_LEAK_INVESTIGATION.md
```

### 1.2 apps/game-apex Structure

```
apps/game-apex/
├── src/
│   ├── app/
│   │   ├── App.tsx          # Main React application
│   │   └── GameDemo.tsx     # Game demo component
│   ├── game/
│   │   ├── instance.ts        # Game model instantiation
│   │   ├── model.ts          # Main GameModel with modes
│   │   └── model/
│   │       ├── winning.ts      # Winning mode model
│   │       ├── loosing.ts      # Losing mode model (with deps injection)
│   │       └── draw.ts         # Draw mode model
│   ├── stats/
│   │   └── model.ts          # StatsModel (depends on game's $isLosing)
│   ├── index.css             # Application styles
│   ├── main.tsx             # Application entry point
│   └── __tests__/
│       ├── game.test.ts       # Game logic tests
│       └── ui.test.tsx        # UI component tests
├── e2e/
│   ├── smoke.spec.ts
│   ├── suite-a-user-flows.spec.ts
│   ├── suite-b-business-logic.spec.ts
│   ├── suite-c-ui-visual.spec.ts
│   └── ui.spec.ts
├── index.html
├── package.json
├── playwright.config.ts
├── postcss.config.js
├── project.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.d.ts
├── vite.config.js
├── vite.config.ts
└── vitest.config.ts
```

---

## 2. Current API Surface

### 2.1 Public Exports (index.ts)

```typescript
// Model Definition & Configuration
export { model } from './src/model';
export type { Model, ModelConfig, ModelDescriptor, ImplContext } from './src/types';

// Definition Construction
export { define } from './src/definitions';

// Instance Factory
export { create } from './src/factory';
export type { CreateOptions } from './src/types';

// Path Utilities & Overrides
export { override } from './src/paths';
export type { Path, PathValue } from './src/paths';

// Model Redefinition (Inheritance)
export { redefine } from './src/redefine';

// Lifecycle & low-level Utilities
export { unsafeZombieAccess, RAW_UNIT } from './src/lifecycle';

// Definition Types
export type {
  PortDirection,
  DefStoreWritable,
  DefEventCallable,
  DefEffectCallable,
  DefOptional,
} from './src/types';

// Action Helper
export { action } from './src/action';

// No-op Utilities
export { createNoopUnit } from './src/noop';

// Utility Types
export type { DeepPartial, InferInstance } from './src/types';
```

### 2.2 Definition API (`define` object)

```typescript
export const define = {
  // Generic type marker
  type: <ID extends string = 'T'>(id?: ID): Generic<ID>

  // Store definitions (DEPRECATED in v2.0: storeWritable)
  store: <T>(val: T): DefStore<T>              // direction: 'in'
  storeWritable: <T>(val: T): DefStoreWritable<T> // direction: 'bi'

  // Event definitions
  event: <T = void>(): DefEvent<T>                  // direction: 'in'
  eventCallable: <T = void>(): DefEventCallable<T>      // direction: 'out' → 'action' in v2.0

  // Value definitions (DEPRECATED in v2.0)
  val: <T>(val: T): DefVal<T>

  // Derived definitions (DEPRECATED in v2.0)
  derived: <T>(): DefDerived<T>
  array: <T>(initial: T[] = []): DefArray<T>

  // Effect definitions
  effect: <P = any, D = any, F = Error>(): DefEffect<P, D, F>           // direction: 'in'
  effectCallable: <P = any, D = any, F = Error>(): DefEffectCallable<P, D, F> // direction: 'out' → 'effect' in v2.0

  // Optional wrapper
  optional: <T extends Definition>(def: T): DefOptional<T>
}
```

### 2.3 Model Configuration Interface

```typescript
export interface ModelConfig<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  /** API definitions - stores owned by this model (outputs/public interface) */
  api?: Props;

  /** Dependencies - values that must be injected */
  deps?: Deps;

  /** Features - static, dynamic, or reactive feature definitions */
  features?: Features;

  /** Modes - flat mode group definitions */
  modes?: Modes;

  /** Implementation function with access to context object */
  impl?: (context: ImplContext<Props, Deps, Features, Modes>) => Result;
}
```

### 2.4 ImplContext (passed to `impl` function)

```typescript
export type ImplContext<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
> = {
  /** Inputs/Dependencies (ReadOnly views unless Writable defined) */
  deps: ResolveShape<Deps, 'public'>;

  /** Outputs/State (Full access even if defined as ReadOnly for public) */
  api: ResolveShape<Props, 'impl'>;

  /** Access to mode group managers */
  modes: {
    [K in keyof Modes]: ModeGroupManager<Modes[K]>;
  };

  /** Access to feature managers (only for dynamic/reactive features) */
  features: {
    [K in keyof Features]: Features[K] extends { __type: 'dynamic' }
      ? ManualFeatureManager
      : Features[K] extends { __type: 'reactive' }
        ? ReactiveFeatureManager
        : never;
  };

  /** Event that fires when the model implementation executes */
  mounted: Event<void>;
};
```

---

## 3. Architecture Patterns

### 3.1 Core Architecture

The current implementation follows a **Descriptor-Based** architecture with these key components:

#### 3.1.1 AOT (Ahead-Of-Time) Analysis

**Location:** [`src/descriptor.ts`](packages/core-apex/src/descriptor.ts:245)

The `analyzeModel()` function performs static analysis of model configurations:

```typescript
export function analyzeModel(config: ModelConfig<any, any, any, any, any>): ModelDescriptor {
  // 1. Analyze deps (marked with isDep: true)
  if (config.deps) {
    for (const key in config.deps) {
      props[key] = {
        kind: def.kind,
        offset: offset++, // Sequential memory offset
        initial: def.default ?? def.value,
        isDep: true, // Marker for dependency
        optional: def.optional || false,
        direction: def.direction,
      };
    }
  }

  // 2. Analyze api (regular properties)
  // 3. Analyze features (static, dynamic, reactive)
  // 4. Analyze modes (flat structure + legacy support)
  // 5. Generate AccessorClass with properties defined on prototype
}
```

**Output:** `ModelDescriptor` containing:

- `props`: Offset table for all properties (deps + api)
- `features`: Nested descriptors for features
- `modes`: Mode group case descriptors
- `totalSize`: Total memory allocation required
- `AccessorClass`: Dynamically generated class
- `modeManagers`, `featureManagers`: Manager API metadata
- `injectConfigs`: Dependency injection configurations
- `hasLegacyModes`: Flag for legacy mode support

#### 3.1.2 Memory-Based Instance Storage

**Location:** [`src/factory.ts`](packages/core-apex/src/factory.ts:103)

Instances use a **flat array-based memory model**:

```typescript
const mem = new Array(desc.totalSize);
(mem as any)[INSTANCES] = new Map(); // Cache for accessor instances
(mem as any)[CONTROLLERS] = new Map(); // Lifecycle controllers
(mem as any)[MANAGERS] = new Map(); // Manager APIs

const inst = new desc.AccessorClass(mem, 0, rootCtrl);
```

**Benefits:**

- Contiguous memory allocation
- Efficient offset-based access
- Support for mode switching and lifecycle management

#### 3.1.3 Accessor-Based Property Access

**Location:** [`src/accessor.ts`](packages/core-apex/src/accessor.ts:109)

Properties are defined on accessor prototype with computed offsets:

```typescript
export function defineProp(prototype: any, key: string, descriptor: PropDescriptor) {
  Object.defineProperty(prototype, key, {
    get(this: GeneratedAccessor) {
      const val = this.memory[this.baseOffset + descriptor.offset];
      // Zombie protection checks
      if (!this.ctrl.isActive) {
        throw new Error(`⛔ ZOMBIE ACCESS: ...`);
      }
      return val;
    },
    set: function (this: GeneratedAccessor, v: any) {
      if (!this.ctrl.isActive) {
        throw new Error(`⛔ ZOMBIE WRITE: ...`);
      }
      this.memory[this.baseOffset + descriptor.offset] = v;
    },
  });
}
```

#### 3.1.4 Zombie Protection System

**Location:** [`src/lifecycle.ts`](packages/core-apex/src/lifecycle.ts:82)

Proxy-based protection for inactive regions:

```typescript
export function safeUnit<T extends object>(unit: T, ctrl: LifecycleCtrl): T {
  return new Proxy(unit, {
    get(target, prop, receiver) {
      // Allow system properties for Effector graph maintenance
      if (typeof prop === 'symbol' || prop === 'kind' || prop === 'graph') {
        return Reflect.get(target, prop, receiver);
      }
      if (!ctrl.isActive) {
        throw new Error(`⛔ ZOMBIE STATE DETECTED: ...`);
      }
      return Reflect.get(target, prop, receiver);
    },
    apply(target, thisArg, args) {
      if (!ctrl.isActive) {
        throw new Error(`⛔ ZOMBIE LOGIC DETECTED: ...`);
      }
      return Reflect.apply(target as Function, thisArg, args);
    },
  });
}
```

### 3.2 Mode System

#### 3.2.1 Flat Mode Configuration (New, Recommended)

```typescript
modes: {
  state: {
    winning: winningModel,
    losing: losingModel,
    draw: drawModel,
  }
}
```

**Characteristics:**

- Direct case name to Model mapping
- Supports optional configuration objects with props/inject
- Generates Manager API automatically

#### 3.2.2 Legacy Mode Configuration (Deprecated)

```typescript
modes: {
  state: {
    source: (scope) => scope.$value,
    match: (value) => String(value),
    cases: {
      caseA: ModelA,
      caseB: ModelB,
    }
  }
}
```

**Characteristics:**

- Source/match/cases structure
- Dynamic mode switching
- No Manager API support
- Detected at runtime with warning

#### 3.2.3 Mode Manager API

```typescript
interface ModeGroupManager<Cases extends Record<string, any>> {
  $current: StoreWritable<string | null>;  // Currently active mode
  $idle: Store<boolean>;                  // No mode active
  [K in keyof Cases]: SingleModeManager     // Per-case managers
}

interface SingleModeManager {
  $active: Store<boolean>;               // This mode is active
  enter: EventCallable<void>;              // Activate this mode
  exit: EventCallable<void>;               // Deactivate this mode
  changed: Event<{from: boolean; to: boolean}>;
  inject?: (deps: Record<string, Unit<any>>) => void;  // Late injection
}
```

### 3.3 Feature System

#### 3.3.1 Feature Types

**Static Feature (Always Active):**

```typescript
features: {
  brain: InternalLogic,  // Direct model reference
}
```

**Dynamic Manual Feature (Toggleable):**

```typescript
features: {
  logger: Logger.active(false),  // { __type: 'dynamic', model, initial: false }
}
```

**Reactive Feature (Externally Controlled):**

```typescript
const $enabled = createStore(false);

features: {
  analytics: Analytics.active($enabled),  // { __type: 'reactive', model, $control }
}
```

#### 3.3.2 Feature Manager API

```typescript
interface ManualFeatureManager {
  $active: Store<boolean>;
  enable: EventCallable<void>;
  disable: EventCallable<void>;
  toggle: EventCallable<void>;
  changed: Event<{ from: boolean; to: boolean }>;
  inject?: (deps: Record<string, Unit<any>>) => void;
}

interface ReactiveFeatureManager {
  $active: Store<boolean>; // Read-only, linked to $control
  changed: Event<{ from: boolean; to: boolean }>;
}
```

### 3.4 Dependency Injection

**Injection via create():**

```typescript
const stats = create({
  model: StatsModel,
  deps: {
    $isLosing: game.$isLosing, // Inject from parent instance
  },
});
```

**Late Injection via Manager API:**

```typescript
// Inside parent's impl
modes.state.losing.inject({ $score: api.$score });
```

### 3.5 Port Binding System

**Location:** [`src/factory.ts`](packages/core-apex/src/factory.ts:385)

Ports are bound based on direction during `bindPort()`:

```typescript
function bindPort(childUnit, parentUnit, direction: PortDirection) {
  switch (direction) {
    case 'in': // Parent → Child
      if (is.store(parentRaw) && is.store(childRaw)) {
        sample({ source: parentRaw, target: childRaw });
      }
      break;

    case 'out': // Child → Parent
      if (is.event(childRaw) && is.event(parentRaw)) {
        sample({ clock: childRaw, target: parentRaw });
      }
      break;

    case 'bi': // Two-way
      if (is.store(childRaw) && is.store(parentRaw)) {
        sample({ source: parentRaw, target: childRaw });
        if (is.targetable(parentRaw)) {
          sample({ source: childRaw, target: parentRaw });
        }
      }
      break;
  }
}
```

---

## 4. Type System Analysis

### 4.1 Definition Types

**Current Definition Types (types.ts:13-54):**

```typescript
type Definition =
  | DefStore<unknown> // kind: 'store', direction: 'in'
  | DefStoreWritable<unknown> // kind: 'storeWritable', direction: 'bi'
  | DefEvent<unknown> // kind: 'event', direction: 'in'
  | DefEventCallable<unknown> // kind: 'eventCallable', direction: 'out'
  | DefVal<unknown> // kind: 'val' (no direction)
  | DefDerived<unknown> // kind: 'derived' (no direction)
  | DefEffect<unknown, unknown, unknown> // kind: 'effect', direction: 'in'
  | DefEffectCallable<unknown, unknown, unknown> // kind: 'effectCallable', direction: 'out'
  | DefArray<unknown>; // kind: 'array', direction: 'in'
```

### 4.2 AccessContext System

**Location:** [`types.ts:289-311`](packages/core-apex/src/types.ts:291)

The `ResolveUnit` type uses `AccessContext` to return different types:

```typescript
type AccessContext = 'public' | 'impl';

export type ResolveUnit<D, C extends AccessContext = 'public'> = D extends {
  kind: 'store';
  default: infer T;
  direction: 'in';
}
  ? C extends 'impl'
    ? StoreWritable<T>      // impl has full write access
    : Store<T>              // public has read-only access
  : D extends { kind: 'storeWritable'; default: infer T; direction: 'bi' }
    ? StoreWritable<T>        // bi is always writable
    : // ... other definition types
```

**Key Insight:** The type system enforces:

- Public API: Read-only stores, listen-only events
- Implementation context: Full write access

### 4.3 Generic Type Substitution

**Location:** [`mapper.ts`](packages/core-apex/src/mapper.ts:38)

Supports generic model definitions with type replacement:

```typescript
export type ApplyReplacement<T, Replacement, ID extends string = 'T'> =
  T extends Generic<infer GID>
    ? [Exclude<keyof T, keyof Generic<any>>] extends [never]
      ? // PURE GENERIC
        Replacement extends { [K in GID]: infer MapVal }
          ? MapVal
          : T
      : // IMPURE GENERIC (Intersection)
        (Replacement extends { [K in GID]: infer MapVal }
          ? MapVal
          : T) & {
          [K in keyof T as K extends keyof Generic<any> ? never : K]:
            ApplyReplacement<T[K], Replacement, ID>;
        }
    : // ... other type mappings (Store, Event, Effect, BuiltInLeaf, Map, Set, Array, Object, primitive)
```

### 4.4 Instance Type Inference

**Location:** [`types.ts:371-425`](packages/core-apex/src/types.ts:371)

Complex inference for nested instances:

```typescript
export type InferInstance<M> =
  M extends Model<infer P, any, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> &                                    // API units
        { [K in keyof F]: ... } &                        // Features
        { [G in keyof Mo]: { [K in keyof Mo[G]]: ... } & // Mode cases
        modes: { [K in keyof Mo]: ModeGroupManager<Mo[K]> } &   // Mode managers
        features: { [K in keyof F]: ... } &                 // Feature managers
        managers: { modes: {...}, features: {...} } &         // Root managers
        (R extends void | undefined ? {} : R)                 // impl return value
      >
    : never;
```

### 4.5 Collision Detection

**Location:** [`collision.ts`](packages/core-apex/src/collision.ts:29)

Type-level name collision detection:

```typescript
export type CheckCollision3<A, B, C> =
  Overlap<A, B> extends never
    ? Overlap<A, C> extends never
      ? Overlap<B, C> extends never
        ? unknown
        : CollisionDetected<`⛔ CONFIG ERROR: Feature name '${Overlap<B, C>}' collides with a Mode Group name.`>
      : CollisionDetected<`⛔ CONFIG ERROR: API name '${Overlap<A, C>}' collides with a Mode Group name.`>
    : CollisionDetected<`⛔ CONFIG ERROR: API name '${Overlap<A, B>}' collides with a Feature name.`>;
```

---

## 5. Factory and Lifecycle Logic

### 5.1 Factory Phases

**Location:** [`factory.ts`](packages/core-apex/src/factory.ts:77)

The `create()` function executes in three phases:

#### Phase 1: Allocation & Hydration (`walkAlloc`)

```typescript
function walkAlloc(m: Model, offset: number, overrides: any, ctrl: any, mem: any[]) {
  const d = m.$descriptor;
  (mem as any)[CONTROLLERS].set(offset, ctrl);

  // 1. Allocate API (including deps)
  for (const k in d.props) {
    let initial: any;

    if (f.kind === 'store' || f.kind === 'storeWritable' || f.kind === 'array') {
      initial =
        val !== undefined
          ? is.unit(val)
            ? val
            : createStore(val)
          : createStore(f.initial ?? null);
      initial = safeUnit(initial, ctrl); // Wrap in zombie protection
    }
    // ... handle event, effect, val, derived

    mem[offset + f.offset] = initial;
  }

  // 2. Allocate features (create sub-controllers)
  // 3. Allocate modes (create sub-controllers, initially inactive)
}
```

#### Phase 2: Logic Wiring (`walkLogic`)

```typescript
function walkLogic(m, instance, offset, isRoot, ctx, mem) {
  const d = m.$descriptor;
  const ctrl = (mem as any)[CONTROLLERS].get(offset);

  // 1. Build manager APIs BEFORE calling impl
  const managerApis = { modes: {}, features: {} };
  for (const modeMetadata of d.modeManagers) {
    managerApis.modes[modeMetadata.groupName] = createModeManager(...);
  }
  for (const featureMetadata of d.featureManagers) {
    managerApis.features[featureMetadata.key] = createFeatureManager(...);
  }

  // 2. Store manager APIs in memory
  (mem as any)[MANAGERS].set(offset, managerApis);

  // 3. Execute impl with context object
  if (m._config.impl) {
    const mounted = createEvent<void>();
    const context = {
      deps: depsObj,       // Input deps
      api: apiObj,         // Output api (full access)
      modes: managerApis.modes,
      features: managerApis.features,
      mounted,
    };

    mounted();
    const res = m._config.impl(context);

    // Handle return value from impl (wire into instance)
    if (res && typeof res === 'object') {
      for (const key in res) {
        const val = res[key];
        const allocated = instance[key];
        if (is.store(allocated) && is.store(val)) {
          sample({ source: val, target: allocated });
        }
        // ... event handling
        instance[key] = val;
      }
    }
  }

  // 4. Wire features STATICALLY
  // 5. Wire modes STATICALLY
}
```

#### Phase 3: Static Wiring

**Feature Lifecycle:**

```typescript
// Activation logic
sample({
  clock: featManager.$active,
  filter: (active) => active,
  target: createEffect(() => featCtrl.activate()),
});

// Deactivation logic
sample({
  clock: featManager.$active,
  filter: (active) => !active,
  target: createEffect(() => featCtrl.deactivate()),
});

// Reset on exit
sample({
  clock: featManager.$active,
  filter: (active) => !active,
  target: resetEvent, // Reset all stores in feature
});
```

**Mode Switching (Flat Structure):**

```typescript
// Static wiring for each mode case
for (const cn in modeCases) {
  const caseCtrl = (mem as any)[CONTROLLERS].get(caseOffset);

  // Reset before activation
  sample({
    clock: modeManager.$current.map((c) => c === cn),
    filter: (active) => !active,
    target: resetEvent,
  });

  // Activate/Deactivate based on selection
  sample({
    clock: modes.state.$current.map((c) => c === cn),
    target: createEffect(() => {
      if (active) caseCtrl.activate();
      else caseCtrl.deactivate();
    }),
  });
}
```

### 5.2 Lifecycle Controllers

**Location:** [`lifecycle.ts:58`](packages/core-apex/src/lifecycle.ts:65)

Simple state management for region activation:

```typescript
export interface LifecycleCtrl {
  isActive: boolean;
  name: string;
  activate: () => void;
  deactivate: () => void;
}

export function createLifecycleCtrl(name: string, initial: boolean): LifecycleCtrl {
  return {
    isActive: initial,
    name,
    activate() {
      this.isActive = true;
    },
    deactivate() {
      this.isActive = false;
    },
  };
}
```

### 5.3 Memory Reset

**Location:** [`lifecycle.ts:131`](packages/core-apex/src/lifecycle.ts:131)

Recursive reset of store values:

```typescript
export function resetMemoryState(desc: ModelDescriptor, memory: any[], baseOffset: number) {
  for (const k in desc.props) {
    const f = desc.props[k];
    if (!f.isDep && (f.kind === 'store' || f.kind === 'array')) {
      const store = memory[baseOffset + f.offset];
      if (is.store(store)) {
        (store as any).setState(f.initial); // Reset to initial value
      }
    }
  }
  // Recursively reset features and modes
}
```

### 5.4 Instance Purging

**Location:** [`lifecycle.ts:190`](packages/core-apex/src/lifecycle.ts:190)

Prevents memory leaks during mode switching:

```typescript
export function purgeInstances(
  memory: any[],
  instancesSymbol: symbol,
  startOffset: number,
  size: number,
) {
  const cache = (memory as any)[instancesSymbol] as InstancesCache;
  if (!cache || !(cache instanceof Map)) return;

  const endOffset = startOffset + size;

  // Remove accessor instances for the purged range
  for (const [offset, subMap] of cache.entries()) {
    if (offset >= startOffset && offset < endOffset) {
      cache.delete(offset);
    }
  }
}
```

---

## 6. V2.0 Requirements

Based on [`REDESIGN_DEFINE_SYSTEM_variant-1.md`](packages/core-apex/REDESIGN_DEFINE_SYSTEM_variant-1.md), the v2.0 redesign aims to:

### 6.1 "Single Owner" State Architecture

1. **Remove `StoreWritable` from public API**
   - Public: `Store<T>` (read-only)
   - Impl: `StoreWritable<T>` (full access)

2. **Mutation via Actions Only**
   - External consumers call `action` to trigger state changes
   - Model's impl listens to actions and mutates its stores

### 6.2 Identity-Based Wiring (Socket System)

1. **For `action` and `effect` (direction: 'bi')**:
   - Use **Reference Injection** (direct assignment, same object instance)
   - No `sample`-based synchronization

2. **For `store` and `event` (direction: 'in')**:
   - Retain `sample`-based unidirectional wiring

### 6.3 Simplified Definition API

| Current v1.x            | v2.0 Equivalent     | Notes                               |
| ----------------------- | ------------------- | ----------------------------------- |
| `define.storeWritable`  | -                   | **Removed** (violates Single Owner) |
| `define.val`            | `define.store`      | **Removed** (redundant)             |
| `define.array`          | `define.store<T[]>` | **Removed** (redundant)             |
| `define.effect`         | -                   | **Removed** (read-only effect odd)  |
| `define.derived`        | -                   | **Removed** (use sample/combine)    |
| `define.event`          | `define.event`      | Retained                            |
| `define.eventCallable`  | `define.action`     | **Renamed**                         |
| `define.effectCallable` | `define.effect`     | **Renamed**                         |

**v2.0 Definition Matrix:**

| Method     | Kind       | Direction | Public Type        | Setup Type         |
| ---------- | ---------- | --------- | ------------------ | ------------------ |
| `store()`  | `'store'`  | `'in'`    | `Store<T>`         | `StoreWritable<T>` |
| `event()`  | `'event'`  | `'in'`    | `Event<T>`         | `EventCallable<T>` |
| `action()` | `'action'` | `'bi'`    | `EventCallable<T>` | `EventCallable<T>` |
| `effect()` | `'effect'` | `'bi'`    | `Effect<P,D,F>`    | `Effect<P,D,F>`    |

### 6.4 Implementation Phases

**Phase 1: Type System Reconstruction**

- Update `ResolveUnit<Def, Context>` for Public vs Setup view
- Implement `Materialize<Model>` type mapping
- Strict deps resolution

**Phase 2: Descriptor Analysis Update**

- Update `analyzeModel()` for new kind strings
- Calculate offsets for final four unit types

**Phase 3: Factory Runtime Logic**

- Allocation: Create standard units
- Model Materialization: Recursively instantiate nested models
- Injection (Identity Logic):
  - `'action'`/`'effect'` → Identity sharing
  - `'store'`/`'event'` → sample-based wiring

**Phase 4: Collision & Safety Checks**

- Nominal validation for injected units
- Zombie protection for identity-shared units

---

## 7. Gap Analysis

### 7.1 Definition API Gaps

| Current Definition          | v2.0 Status                  | Impact | Action Required                             |
| --------------------------- | ---------------------------- | ------ | ------------------------------------------- |
| `DefStoreWritable`          | ❌ Removed                   | High   | Remove from types.ts, update all references |
| `DefVal`                    | ❌ Removed                   | Medium | Remove, replace with `DefStore`             |
| `DefDerived`                | ❌ Removed                   | Low    | Remove, derived values via sample/combine   |
| `DefArray`                  | ❌ Removed                   | Medium | Remove, replace with `DefStore<T[]>`        |
| `DefEffect` (read-only)     | ❌ Removed                   | Low    | Remove, only callable effects remain        |
| `DefEventCallable`          | ⚠️ Renamed to `DefAction`    | High   | Update all references                       |
| `DefEffectCallable`         | ⚠️ Renamed to `DefEffect`    | High   | Update all references                       |
| `define.storeWritable`      | ❌ Remove                    | High   | Remove from definitions.ts                  |
| `define.val`                | ❌ Remove                    | Medium | Remove from definitions.ts                  |
| `define.array`              | ❌ Remove                    | Medium | Remove from definitions.ts                  |
| `define.derived`            | ❌ Remove                    | Low    | Remove from definitions.ts                  |
| `define.effect` (read-only) | ❌ Remove                    | Low    | Remove from definitions.ts                  |
| `define.eventCallable`      | ⚠️ Rename to `define.action` | High   | Rename in definitions.ts                    |
| `define.effectCallable`     | ⚠️ Rename to `define.effect` | High   | Rename in definitions.ts                    |
| `define.action`             | ✅ New                       | High   | Add to definitions.ts                       |

### 7.2 Type System Gaps

#### 7.2.1 `AccessContext` Enforcement

**Current State:** The `ResolveUnit` type already has the `AccessContext` parameter and correctly returns different types based on context.

**Gap:** The type system exists but the **impl** parameter type is still called `impl`. The v2.0 plan calls it `setup`.

**Action:** Rename `impl` to `setup` throughout the codebase.

#### 7.2.2 Model Materialization Type

**Gap:** v2.0 introduces `Materialize<Model>` type but there's no current equivalent.

**Action:** Implement the `Materialize` type in `types.ts`:

```typescript
export type Materialize<M> =
  M extends Model<any, any, any, any, any> ? ResolveShape<M['_config']['api']> : never;
```

#### 7.2.3 Public Type Enforcement

**Gap:** Currently, `StoreWritable<T>` can appear in public instance via:

- `define.storeWritable` (direction: 'bi')
- `resolveShape` with context 'public' for direction 'bi'

**Action:** Ensure v2.0 type system always returns `Store<T>` (not writable) for public context when kind is `'store'`.

### 7.3 Factory Logic Gaps

#### 7.3.1 Identity Sharing for Actions/Effects

**Gap:** The current `bindPort()` function uses `sample()` for all directions, including 'bi'. v2.0 requires identity sharing for 'action' and 'effect' (direction: 'bi').

**Current Implementation:**

```typescript
// factory.ts:430 - 'bi' case always uses sample
case 'bi':
  if (is.store(childRaw) && is.store(parentRaw)) {
    sample({ source: parentRaw, target: childRaw });
    if (is.targetable(parentRaw)) {
      sample({ source: childRaw, target: parentRaw });
    }
  }
  break;
```

**Required Implementation:**

```typescript
case 'bi':
  if (kind === 'action' || kind === 'effect') {
    // Identity sharing: Direct reference assignment
    mem[childOffset] = parentUnit;
  } else if (kind === 'storeWritable') {
    // Legacy support: Keep sample-based bi-direction
    sample({ source: parentRaw, target: childRaw });
    if (is.targetable(parentRaw)) {
      sample({ source: childRaw, target: parentRaw });
    }
  }
  break;
```

#### 7.3.2 Model Materialization in Factory

**Gap:** v2.0 requires "Model as Type" - a model definition in `api` or `deps` should be recursively instantiated into parent's memory.

**Current State:** Models are only materialized in `features` and `modes`. Direct model references in `api`/`deps` are not supported.

**Action Required:** Implement recursive model instantiation for:

1. Nested models in `api` (child owns the model instance)
2. Nested models in `deps` (parent injects the model instance)

#### 7.3.3 Rename `impl` to `setup`

**Gap:** The function property in `ModelConfig` is called `impl`. v2.0 calls it `setup`.

**Impact:** High - affects user-facing API

**Action:**

1. Rename `impl` to `setup` in `ModelConfig` interface
2. Update `ImplContext` to `SetupContext`
3. Update all internal references
4. Keep legacy `impl` as deprecated alias if needed

### 7.4 No-Op Unit Gaps

**Gap:** The `createNoopUnit()` function needs to handle new definition types:

- `'action'` (new)
- `'effect'` (renamed from effectCallable)
- Remove support for deprecated types

**Action Required:** Update [`noop.ts`](packages/core-apex/src/noop.ts:160):

```typescript
export function createNoopUnit(def: Definition): any {
  switch (def.kind) {
    case 'store':
      return noopStore(def.default);
    case 'storeWritable': // Will be removed in v2.0
      return noopStoreWritable(def.default);
    case 'event':
      return noopEvent();
    case 'action': // NEW for v2.0
      return noopEventCallable();
    case 'effect': // Renamed in v2.0 (was effectCallable)
      return noopEffectCallable();
    case 'effectCallable': // Legacy, will be removed
      return noopEffectCallable();
    case 'val':
    case 'derived':
    case 'array': // Will be removed in v2.0
      return undefined;
  }
}
```

### 7.5 Path Override Gaps

**Gap:** The `Path` type in [`paths.ts`](packages/core-apex/src/paths.ts:58) may need updates to handle v2.0 definition types (specifically the removal of `storeWritable`).

**Action:** Review and update `PathValue` type:

- Remove `StoreWritable` handling for 'store' kind
- Ensure compatibility with new definition kinds

### 7.6 Action Helper Gaps

**Gap:** The `action` helper in [`action.ts`](packages/core-apex/src/action.ts:247) should be reviewed for v2.0 compatibility. It appears to be a utility for transactional logic and doesn't directly conflict with the new `define.action` definition kind.

**Action:** Verify no naming conflicts and ensure compatibility.

### 7.7 Documentation Gaps

**Gap:** The README.md is empty. There's no documentation for:

- How to use the current API
- Migration guide from v1.x to v2.0
- Examples of common patterns

**Action Required:** Create comprehensive documentation.

### 7.8 Game-Apex Usage Gaps

#### Analysis of Real-World Usage

**File:** [`apps/game-apex/src/game/model.ts`](apps/game-apex/src/game/model.ts:37)

```typescript
export const GameModel = model({
  api: {
    $score: define.storeWritable(0), // ⚠️ Will be removed
    updateScore: define.eventCallable<number>(), // ⚠️ Will be define.action
    $color: define.storeWritable('gray'), // ⚠️ Will be removed
    $activeMode: define.storeWritable('draw'), // ⚠️ Will be removed
  },
  // ...
  impl: ({ api, modes, features }) => {
    // ⚠️ Will be renamed to 'setup'
    // ...
  },
});
```

**Migration Required for Game-Apex:**

| Current Pattern         | v2.0 Pattern                              |
| ----------------------- | ----------------------------------------- |
| `define.storeWritable`  | `define.store` (public will be read-only) |
| `define.eventCallable`  | `define.action`                           |
| `impl: ({ api }) => {}` | `setup: ({ api }) => {}`                  |

---

## 8. Migration Strategy

### 8.1 Migration Phases

#### Phase 1: Type System Updates (Non-Breaking)

1. Add new definition types (`DefAction`)
2. Add deprecated markers to old types
3. Update `ResolveUnit` for v2.0 semantics
4. Keep legacy compatibility flags

#### Phase 2: API Transition (Breaking Change)

1. Add new `define.action()` method
2. Add deprecation warnings for:
   - `define.storeWritable`
   - `define.eventCallable`
   - `define.val`
   - `define.array`
   - `define.derived`
3. Publish migration guide

#### Phase 3: Factory Logic Updates

1. Implement identity sharing for `action`/`effect`
2. Update no-op unit handling
3. Update port binding logic

#### Phase 4: Cleanup (Major Breaking Change)

1. Remove deprecated definition methods
2. Remove deprecated type definitions
3. Rename `impl` to `setup`
4. Update all internal references

### 8.2 Migration Guide Structure

````markdown
# Migration Guide: v1.x → v2.0

## Breaking Changes

### 1. `storeWritable` → `store` with Read-Only Public API

**Before:**

```typescript
api: {
  $value: define.storeWritable(0),
}
```
````

**After:**

```typescript
api: {
  $value: define.store(0),  // Public: read-only Store<T>
},
setup: ({ api }) => {
  // Inside setup: full write access to api.$value as StoreWritable<T>
}
```

### 2. `eventCallable` → `action`

**Before:**

```typescript
api: {
  trigger: define.eventCallable<void>(),
}
```

**After:**

```typescript
api: {
  trigger: define.action<void>(),  // Public: EventCallable<T>
}
```

### 3. `impl` → `setup`

**Before:**

```typescript
model({
  api: {...},
  impl: ({ api, deps }) => {
    // Implementation
  },
})
```

**After:**

```typescript
model({
  api: {...},
  setup: ({ api, deps }) => {
    // Implementation
  },
})
```

### 4. Removed Definitions

- `define.val` → Use `define.store` with constant value
- `define.array` → Use `define.store<T[]>([])`
- `define.derived` → Use `sample` or `combine` in `setup`
- `define.effect` (read-only) → Use `define.effect` (callable only)

## Benefits of v2.0

1. **Strict Ownership**: Models have exclusive control over their state
2. **Identity-Based Wiring**: Zero-latency connections for actions/effects
3. **Simpler API**: Fewer definition methods, clearer semantics
4. **Better Type Safety**: Public API is read-only by default

```

### 8.3 Testing Strategy

1. **Unit Tests**: Add tests for new `define.action` and identity sharing
2. **Migration Tests**: Port existing test suites to v2.0 API
3. **Game-Apex**: Update as showcase app demonstrating v2.0
4. **Performance Tests**: Verify memory leak fixes with identity sharing

---

## 9. Risk Areas

### 9.1 High Risk Areas

| Area | Risk | Impact | Mitigation |
|-------|-------|---------|-------------|
| `storeWritable` removal | High | Existing models use writable stores in public API | Deprecation period, codemod |
| `eventCallable` → `action` rename | High | Breaking change in core API | Dual-release strategy |
| Identity sharing implementation | High | Complex runtime logic, memory safety issues | Thorough testing, manual review |
| `impl` → `setup` rename | High | Affects every model definition | Documentation, automated migration tool |
| Port binding logic changes | High | Can break existing wiring patterns | Extensive test coverage |

### 9.2 Medium Risk Areas

| Area | Risk | Impact | Mitigation |
|-------|-------|---------|-------------|
| No-op unit handling | Medium | Optional deps may not work correctly | Update all test cases |
| Path override system | Medium | Type inference may break | Review all path-related tests |
| Game-Apex migration | Medium | Showcase app may break | Migrate first, validate all flows |
| Legacy mode support | Medium | May conflict with new behavior | Clear deprecation path |

### 9.3 Low Risk Areas

| Area | Risk | Impact | Mitigation |
|-------|-------|---------|-------------|
| `val`/`array`/`derived` removal | Low | Less commonly used features | Simple find/replace |
| Read-only effect removal | Low | Rarely used pattern | N/A |
| Documentation updates | Low | No direct runtime impact | Continuous updates |

### 9.4 Unknown Areas

| Area | Risk | Impact | Research Needed |
|-------|-------|----------------|
| React integration patterns | Unknown | React components may use writable stores | Review component usage |
| SSR/Server-side rendering | Unknown | Effector fork/scoped behavior with identity sharing | SSR testing |
| TypeScript compilation performance | Unknown | Generic type substitution may be slow | Benchmark compilation times |

---

## Summary

### Key Findings

1. **Robust Foundation**: Current implementation has solid AOT analysis, memory management, and zombie protection.

2. **Complex API Surface**: Many definition types that serve similar purposes (`store` vs `storeWritable`, `val` vs `store`, etc.).

3. **Type System Works**: The `AccessContext`-based type resolution already implements the Public vs Setup split needed for v2.0.

4. **No Identity Sharing**: Current `bindPort()` uses `sample()` for all connections. v2.0 requires direct reference assignment for actions/effects.

5. **Breaking Changes**: The migration requires several breaking changes:
   - Remove `storeWritable`, `val`, `array`, `derived`, read-only `effect`
   - Rename `eventCallable` → `action`, `effectCallable` → `effect`
   - Rename `impl` → `setup`

6. **Game-Apex as Test Case**: The game model demonstrates typical patterns that need migration:
   - Uses `storeWritable` for mutable state
   - Uses `eventCallable` for callable events
   - Uses `impl` for implementation
   - Demonstrates dependency injection and mode switching

7. **Manager APIs Strong**: Mode and feature manager APIs are well-designed and should be preserved with minimal changes.

8. **Documentation Gap**: Empty README indicates need for comprehensive documentation.

### Recommendations

1. **Phased Migration**: Implement changes in phases to maintain backward compatibility where possible.

2. **Codemod Tools**: Create automated migration tools for common patterns (e.g., `storeWritable` → `store`).

3. **Testing Priority**: Focus on:
   - Identity sharing correctness
   - Zombie protection with identity-shared units
   - Memory leak prevention
   - Type inference accuracy

4. **Documentation First**: Write migration guide and examples before implementing breaking changes.

5. **Showcase Migration**: Update Game-Apex first as a reference implementation.

---

*End of Analysis*
```
