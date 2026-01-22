Now I have both the specification and the actual implementation. Let me provide a comprehensive analysis comparing them:

---

## Complete Analysis: NEW_MODEL_API Spec vs Implementation

### 1. Definition Descriptors (Implementation: Lines 17-36)

The implementation defines the internal descriptor types for the `define` factory:

| Factory Method                                                           | Internal Descriptor Type | Fields                                       |
| ------------------------------------------------------------------------ | ------------------------ | -------------------------------------------- |
| [`define.store<T>(val: T)`](packages/core-advanced/src/new-model.ts:31)  | `DefStore<T>`            | `{ kind: 'store'; default: T }`              |
| [`define.event<T>()`](packages/core-advanced/src/new-model.ts:32)        | `DefEvent<T>`            | `{ kind: 'event'; _payload?: T }`            |
| [`define.val<T>(val: T)`](packages/core-advanced/src/new-model.ts:33)    | `DefVal<T>`              | `{ kind: 'val'; value: T }`                  |
| [`define.derived<T>()`](packages/core-advanced/src/new-model.ts:34)      | `DefDerived<T>`          | `{ kind: 'derived'; _type?: T }`             |
| [`define.effect<P, D, F>()`](packages/core-advanced/src/new-model.ts:35) | `DefEffect<P, D, F>`     | `{ kind: 'effect'; _p?: P; _d?: D; _f?: F }` |

---

### 2. Model Type Definition (Lines 89-95)

```typescript
export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
}
```

The `Model` type stores its configuration internally via `_config`, enabling type introspection.

---

### 3. ModelConfig Interface (Lines 123-136)

```typescript
interface ModelConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  props?: Props;           // Optional
  units?: Units;           // Optional
  impl: (args: ImplArgs<Props, Units>) => ValidateResult<Result, ...>;
}
```

**Key Observation**: Both `props` and `units` are **optional** in the implementation, unlike the spec which implies they're required.

---

### 4. ModelInstance Type (Lines 98-108)

```typescript
export type ModelInstance<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    NonNull<Units[K]["_config"]["props"]>,
    NonNull<Units[K]["_config"]["units"]>,
    ReturnType<Units[K]["_config"]["impl"]>
  >;
} & (Result extends void | undefined ? {} : Result);
```

The instance type is a merged intersection of:

1. Resolved props (converted from descriptors to actual Effector units)
2. Recursively resolved nested units
3. The impl result (conditionally merged if non-void)

---

### 5. Type-Level Safety System (Lines 56-81)

```typescript
type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string, Fix extends string> = {
  readonly '❌ COLLISION ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;  // Makes type impossible to satisfy
};

type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : CollisionDetected<...>;

type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : CollisionDetected<...>;
```

**Compile-time safety**: Uses the `__LOCK__: never` pattern to prevent compilation when collisions occur.

---

### 6. Path Utilities (Lines 167-210)

```typescript
export type Path<T> = {
  [K in keyof T]: K extends string
    ? IsObject<NonNull<T[K]>> extends true
      ? K | `${K}.${Path<NonNull<T[K]>>}`
      : K
    : never;
}[keyof T];

export type PathValue<T, P extends Path<T>> = /* recursive lookup */;

export function override<T>(flat: PathOverrides<T>): DeepPartial<T> {
  // Converts { 'a.b.c': value } to { a: { b: { c: value } } }
  // Runtime: iterates through keys and builds nested structure
}
```

**Note**: The [`Path<T>`](packages/core-advanced/src/new-model.ts:167) utility uses [`IsObject<T>`](packages/core-advanced/src/new-model.ts:158) to detect when to stop recursion - it excludes functions and Effector units to prevent infinite types.

---

### 7. The Factory Function - `create()` (Lines 217-279)

```typescript
export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: DeepPartial<ModelInstance<..., {}, {}>> = {},
  sidPrefix?: string,
): ModelInstance<...> {
  const build = (config, o, path) => {
    const scope: any = {};

    // 1. Resolve Props (lines 239-265)
    if (config.props) {
      for (const key in config.props) {
        const currentPath = [...path, key];
        const sid = sidPrefix ? `${sidPrefix}/${currentPath.join('/')}` : undefined;
        const def = config.props[key];
        const val = o?.[key];

        if (val && (val.kind || val.graph)) {
          // Already an Effector unit or descriptor - use as-is
          scope[key] = val;
          continue;
        }

        switch (def.kind) {
          case 'store': scope[key] = createStore(val ?? def.default, { sid }); break;
          case 'event': scope[key] = createEvent({ sid }); break;
          case 'effect': scope[key] = val ?? createEffect({ sid }); break;
          case 'derived':
            if (val === undefined) throw new Error(`Missing derived injection: ${key}`);
            scope[key] = val;
            break;
          case 'val': scope[key] = val ?? def.value; break;
        }
      }
    }

    // 2. Resolve Units (lines 267-272) - Recursively build nested models
    if (config.units) {
      for (const key in config.units) {
        scope[key] = build(config.units[key]._config, o?.[key], [...path, key]);
      }
    }

    // 3. Execute impl and merge (lines 274-275)
    const res = config.impl({ scope });
    return { ...scope, ...res };
  };

  return build(modelDef._config, overrides, []) as any;
}
```

**Key Implementation Details**:

- Uses `sidPrefix` for Effector SID generation (replaces the `domain` parameter mentioned in the HARVARD plan)
- Detection of Effector units via `val.kind || val.graph` (line 249)
- Runtime loop through props/units (this is what the AOT compilation analysis identified as needing optimization)

---

### 8. ResolveUnit Type Transformer (Lines 40-51)

```typescript
type ResolveUnit<D> =
  D extends DefStore<infer T>
    ? StoreWritable<T>
    : D extends DefDerived<infer T>
      ? Store<T>
      : D extends DefEvent<infer T>
        ? EventCallable<T>
        : D extends DefEffect<infer P, infer D, infer F>
          ? Effect<P, D, F>
          : D extends DefVal<infer T>
            ? T
            : D;

type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };
```

Converts descriptor types to their runtime Effector equivalents.

---

### 9. Complete Example from Implementation (Lines 285-337)

The file contains a fully functional example:

```typescript
const Engine = model({
  props: {
    $rpm: define.store(0),
    rev: define.event(),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.rev,
      source: scope.$rpm,
      fn: (s) => s + 500,
      target: scope.$rpm,
    });
  },
});

const Boeing747 = model({
  props: {
    logger: define.effect<string, void>(),
    companyName: define.val("Boeing"),
    $fuel: define.store(100),
  },
  units: {
    leftEngine: Engine,
    rightEngine: Engine,
  },
  impl: ({ scope }) => {
    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      source: scope.$fuel,
      fn: (fuel) => `Engine revved! Fuel left: ${fuel}`,
      target: scope.logger,
    });
    return { fly: createEvent<void>() };
  },
});

const plane = create(
  Boeing747,
  override({
    logger: createEffect((msg: string) => console.log(msg)),
    $fuel: createStore(5000),
    "leftEngine.$rpm": createStore(900),
    "rightEngine.$rpm": createStore(1200),
  }),
);
```

---

### Summary of Discrepancies between Spec and Implementation

| Aspect                    | Specification                          | Implementation                         |
| ------------------------- | -------------------------------------- | -------------------------------------- |
| **Props/Units Required**  | Implied required                       | Optional (`props?:`, `units?:`)        |
| **create() domain param** | Not specified                          | Uses `sidPrefix?: string` instead      |
| **Collision Type**        | Runtime error                          | Compile-time error (`__LOCK__: never`) |
| **Derived Check**         | "Missing derived injection: $propName" | `"Missing derived injection: ${key}"`  |

---

I've analyzed both the specification (`NEW_MODEL_API.md`) and the implementation (`packages/core-advanced/src/new-model.ts`). Here's the complete content and analysis:

---

## 1. API Structure (Props, Units, Impl) - Implementation Details

The `model()` function accepts an optional configuration with three parts:

```typescript
interface ModelConfig<Props, Units, Result> {
  props?: Props;           // Dictionary of define.* descriptors
  units?: Units;           // Dictionary of nested Model definitions
  impl: (args: ImplArgs) => ValidateResult<Result, ...>;
}
```

**Props** become the base scope; **Units** enable recursive fractal composition; **Impl** receives `{ scope }` and returns additional units merged into the instance.

---

## 2. Factory Methods - Descriptor Types

| Method                                                                 | Internal Descriptor                          | Result Type        |
| ---------------------------------------------------------------------- | -------------------------------------------- | ------------------ |
| [`define.store<T>(val)`](packages/core-advanced/src/new-model.ts:31)   | `{ kind: 'store', default: T }`              | `StoreWritable<T>` |
| [`define.event<T>()`](packages/core-advanced/src/new-model.ts:32)      | `{ kind: 'event', _payload?: T }`            | `EventCallable<T>` |
| [`define.val<T>(val)`](packages/core-advanced/src/new-model.ts:33)     | `{ kind: 'val', value: T }`                  | `T`                |
| [`define.derived<T>()`](packages/core-advanced/src/new-model.ts:34)    | `{ kind: 'derived', _type?: T }`             | `Store<T>`         |
| [`define.effect<P,D,F>()`](packages/core-advanced/src/new-model.ts:35) | `{ kind: 'effect', _p?: P, _d?: D, _f?: F }` | `Effect<P,D,F>`    |

---

## 3. Key Type Definitions

```typescript
// Model Definition
interface Model<Props, Units, Result> {
  _config: ModelConfig<Props, Units, Result>;
}

// Instance Type (merged intersection)
type ModelInstance<Props, Units, Result> =
  ResolveShape<Props> &
  { [K in keyof Units]: ModelInstance<...> } &
  (Result extends void ? {} : Result);

// Path Utilities for overrides
type Path<T> = { [K in keyof T]: K | `${K}.${Path<T[K]>}` }[keyof T];
type PathValue<T, P> = /* recursive lookup */;
```

---

## 4. Runtime Safety System

**Compile-time**: Uses `CollisionDetected<Msg, Fix>` with `__LOCK__: never` to prevent compilation on:

- Prop/Unit name collisions ([`ValidateConfig`](packages/core-advanced/src/new-model.ts:75))
- Result/Scope collisions ([`ValidateResult`](packages/core-advanced/src/new-model.ts:67))

**Runtime**: Throws `Error("Missing derived injection: ${key}")` when `define.derived()` values are not provided.

---

## 5. The Factory - create()

```typescript
function create<M>(modelDef: M, overrides: DeepPartial<...>, sidPrefix?: string): ModelInstance<...>
```

The `create()` function:

1. Accepts `sidPrefix` for SID generation (instead of domain)
2. Recursively builds `props` → units (stores, events, effects, derived, vals)
3. Recursively builds nested `units` models
4. Calls `impl({ scope })` and merges result with scope
5. Uses override detection: `val.kind || val.graph` to identify pre-existing Effector units

---

## 6. override() Helper

```typescript
function override<T>(flat: PathOverrides<T>): DeepPartial<T>;
```

Converts flat path notation to nested objects:

```javascript
override({ 'a.b.c': value }) → { a: { b: { c: value } } }
```

---

## Key Differences from Spec

1. **Props/Units are optional** in implementation vs implied required in spec
2. **sidPrefix** used instead of domain parameter
3. **Compile-time collisions** via `__LOCK__: never` pattern instead of pure runtime
4. **Runtime loops** in `create()` build function - identified by AOT compilation analysis for optimization

The implementation is fully functional with comprehensive test examples demonstrating basics, fractal nesting, dependency injection, safety checks, and path-based overrides.
