# New Model API Specification

The `new-model` API is the sole successor for defining models in the Harvard Architecture. It replaces the legacy `input/facets` configuration with a more structured, fractal-friendly approach based on `props`, `units`, and `impl`.

## 1. API Structure (Props, Units, Impl)

The `model()` function accepts a configuration object with three primary sections:

```typescript
interface ModelConfig<Props, Units, Result> {
  props?: Props; // Dictionary of define.* descriptors (Stores, Events, Vals)
  units?: Units; // Dictionary of nested Model definitions (Fractal composition)
  impl: (args: ImplArgs) => Result; // Implementation logic receiving the scope
}
```

- **Props**: Define the local state and events for the model. These are the building blocks.
- **Units**: Enable recursive composition by including other models. This allows for a tree-like architecture.
- **Impl**: A function where the actual Effector logic is defined using the combined `scope` of `props` and `units`.

## 2. Factory Methods (Descriptor Types)

Models are defined using factory methods that return descriptors. These descriptors are analyzed by the compiler to pre-calculate memory offsets.

| Method                   | Internal Descriptor                          | Runtime Type       |
| :----------------------- | :------------------------------------------- | :----------------- |
| `define.store<T>(val)`   | `{ kind: 'store', default: T }`              | `StoreWritable<T>` |
| `define.event<T>()`      | `{ kind: 'event', _payload?: T }`            | `EventCallable<T>` |
| `define.val<T>(val)`     | `{ kind: 'val', value: T }`                  | `T`                |
| `define.derived<T>()`    | `{ kind: 'derived', _type?: T }`             | `Store<T>`         |
| `define.effect<P,D,F>()` | `{ kind: 'effect', _p?: P, _d?: D, _f?: F }` | `Effect<P,D,F>`    |

## 3. The Factory - create()

The `create()` function instantiates a model by:

1. Allocating a flat memory array based on the pre-calculated `totalSize`.
2. Initializing `props` into their designated memory slots (Hydration).
3. Recursively mapping nested `units` to their pre-calculated offsets.
4. Executing the `impl` function with the constructed `scope`.

```typescript
function create<M>(modelDef: M, overrides: DeepPartial<ModelInstance<M>>, sidPrefix?: string): ModelInstance<M>;
```

## 4. Path-based Overrides

The `override()` helper allows for precise dependency injection and state initialization using dot-notation paths:

```typescript
const plane = create(
  Boeing747,
  override({
    $fuel: 5000,
    'leftEngine.$rpm': 900,
    'rightEngine.$rpm': 1200,
  }),
);
```

## 5. Type Safety & Collisions

The API ensures type safety by preventing name collisions between `props`, `units`, and the values returned by `impl` at compile-time using the `__LOCK__: never` pattern.

---

_Note: This API completely replaces the legacy configuration format. No backward compatibility is maintained to ensure maximum performance and a clean mental model._
