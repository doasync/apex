# HKT (Higher-Kinded Type) Simulation Design Specification

## Document Information

**Author:** Architect Mode
**Date:** 2025-01-22
**Status:** Design Phase
**Target Package:** `@effector/model` core-advanced
**Related:** Harvard Unification Plan - Phase 3, Gap 1

---

## 1. Executive Summary

This specification documents the design for implementing Higher-Kinded Type (HKT) simulation in the `core-advanced` package. The primary goal is to enable generic type constructors (like `Model` and `Union`) to be passed as generic arguments to `keyval()` and other collection factories while preserving full type safety.

The solution leverages the `this`-deferral technique described in [PAPER.md](../apps/models-research/PAPER.md#52-higher-kinded-types-hkt-simulation) to work around TypeScript's lack of native HKT support.

### Key Objectives

1. **Enable `keyval<Union<Products>>()` syntax** - Allow passing type constructors as generic parameters
2. **Preserve type safety** - No `any` or type assertions in the public API
3. **Maintain backward compatibility** - Existing code continues to work
4. **Support both API styles** - Work with Harvard `input/facets` and new `props/units` APIs

---

## 2. Problem Analysis

### 2.1 The HKT Limitation in TypeScript

TypeScript does not natively support Higher-Kinded Types. This means:

```typescript
// ❌ NOT POSSIBLE in TypeScript
function keyval<M<_,_,_>>(model: M): Keyval<M> {
  // Cannot pass a type constructor as a value
}
```

When we try to write:

```typescript
keyval<Union<Products>>({ model: productUnion });
```

TypeScript cannot preserve the generic structure of `Union<Products>` through the type parameter `M`.

### 2.2 The Gap in Current Implementation

The current `keyval` implementation:

```typescript
// Current: Works but loses type information
export function keyval<M extends Union<any> | Model<any, any, any>>(config: KeyvalConfig<M>): Keyval<M>;
```

**Problems:**

1. **Type Erasure:** When `M` is inferred, the specific variant structure of `Union<Products>` is lost
2. **API Incompatibility:** The new API's `props`/`units` structure is not represented
3. **No Generic Factories:** Cannot create reusable collection types like `List<T>` where `T` is any model

### 2.3 The Target Use Case

From the Harvard Unification Plan, we want to support:

```typescript
// Desired API
const productUnion = union({
  pizza: pizzaModel,
  drink: drinkModel,
  coffee: coffeeModel,
  // ... 6 more product models
});

const cartModel = model({
  props: {
    $activeRestaurant: define.store<string | null>(null),
  },
  units: {
    items: keyval<Union<Products>>(), // ✅ Type-safe generic factory
  },
  impl: ({ scope }) => {
    // scope.items has full type information
    sample({
      clock: scope.items.add,
      source: scope.$activeRestaurant,
      fn: (restaurantId, item) => ({ ...item, restaurantId }),
    });
  },
});
```

---

## 3. The `this`-Deferral Technique

### 3.1 Core Concept

The `this`-deferral technique exploits TypeScript's delayed resolution of `this` in interfaces to carry generic type information through intermediate type constructors.

**Reference from PAPER.md:**

```typescript
interface HKT<Param> {
  readonly _URI: unique symbol;
  new (param: Param): any;
}
```

### 3.2 Adaptation for Effector Models

We adapt this technique for our specific needs:

```typescript
interface ModelBox<Params, Units, Result> {
  readonly _URI: unique symbol;
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;
}
```

The key insight is that `this` is resolved when the interface is instantiated, allowing us to capture the generic parameters at usage time.

---

## 4. ModelBox Interface Design

### 4.1 Primary Box Interface

```typescript
declare const _modelBoxURI: unique symbol;

/**
 * A box that wraps a Model type constructor, enabling HKT-like behavior.
 *
 * The `this` type parameter is used to defer type resolution until
 * the box is instantiated by keyval or other collection factories.
 */
export interface ModelBox<Props extends Record<string, Definition> = {}, Units extends Record<string, Model<any, any, any>> = {}, Result extends Record<string, unknown> = {}> {
  readonly [_modelBoxURI]: unique symbol;

  // The boxed model configuration (deferred via this)
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;

  // Runtime model reference
  readonly model: Model<Props, Units, Result>;

  // Optional: Input type for create()
  readonly _input?: this extends ModelBox<infer P, any, any> ? InferConfigInput<P> : never;
}
```

### 4.2 UnionBox Interface

For polymorphic unions, we need a specialized box:

```typescript
declare const _unionBoxURI: unique symbol;

/**
 * A box that wraps a Union type, enabling polymorphic keyval collections.
 *
 * Preserves the mapping of variant names to their boxed models.
 */
export interface UnionBox<M extends Record<string, Model<any, any, any>>> {
  readonly [_unionBoxURI]: unique symbol;

  readonly type: 'union';

  // The union variants (deferred via this)
  readonly models: this extends UnionBox<infer U>
    ? { [K in keyof U]: ModelBox<...> }
    : M;

  // Compute the union of all variant input types
  readonly _input: this extends UnionBox<infer U>
    ? { [K in keyof U]: InferKeyvalInput<U[K]> }[keyof U]
    : never;
}
```

### 4.3 Boxing Utilities

```typescript
/**
 * Wrap a Model definition in a ModelBox for type-level manipulation.
 */
export function asBox<Props extends Record<string, Definition> = {}, Units extends Record<string, Model<any, any, any>> = {}, Result extends Record<string, unknown> = {}>(modelDef: Model<Props, Units, Result>): ModelBox<Props, Units, Result> {
  return {
    [_modelBoxURI]: _modelBoxURI,
    _config: modelDef.config as any,
    model: modelDef,
  } as any;
}

/**
 * Create a UnionBox from a union of models.
 */
export function asUnionBox<M extends Record<string, Model<any, any, any>>>(unionDef: Union<M>): UnionBox<M> {
  // Wrap each model in the union with ModelBox
  const boxedModels: any = {};
  for (const [key, model] of Object.entries(unionDef.models)) {
    boxedModels[key] = asBox(model);
  }

  return {
    [_unionBoxURI]: _unionBoxURI,
    type: 'union',
    models: boxedModels,
  } as any;
}
```

---

## 5. Enhanced keyval Type Signatures

### 5.1 Box-Aware Overloads

The `keyval` function will support both boxed and unboxed models:

```typescript
/**
 * Overload 1: Accept a ModelBox (new API style)
 */
export function keyval<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>, Result extends Record<string, unknown>>(config: { model: ModelBox<Props, Units, Result> }): KeyvalBoxed<Props, Units, Result>;

/**
 * Overload 2: Accept a UnionBox (polymorphic)
 */
export function keyval<M extends Record<string, Model<any, any, any>>>(config: { model: UnionBox<M> }): KeyvalUnionBoxed<M>;

/**
 * Overload 3: Backward compatible (direct model/union)
 */
export function keyval<M extends Union<any> | Model<any, any, any>>(config: KeyvalConfig<M>): Keyval<M>;
```

### 5.2 Boxed Keyval Types

```typescript
/**
 * Keyval for a single boxed model (new API style)
 */
export type KeyvalBoxed<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>, Result extends Record<string, unknown>> = Omit<Keyval<Model<Props, Units, Result>>, 'add' | 'update'> & {
  // add uses resolved input type from the box
  add: EventCallable<{
    id: string;
    input: InferConfigInput<Props>;
    state?: Record<string, unknown>;
  }>;

  // update uses resolved input type from the box
  update: EventCallable<{
    id: string;
    input?: Partial<InferConfigInput<Props>>;
    state?: Record<string, unknown>;
  }>;

  // getItem returns properly typed LensProxy
  getItem: (id: string) => LensProxy<Model<Props, Units, Result>>;
};

/**
 * Keyval for a UnionBox (polymorphic)
 */
export type KeyvalUnionBoxed<M extends Record<string, Model<any, any, any>>> = Omit<Keyval<Union<M>>, 'add' | 'update'> & {
  // add accepts the union of all variant inputs
  add: EventCallable<{
    id: string;
    variant?: keyof M;
    input: UnionInput<M>;
    state?: Record<string, unknown>;
  }>;

  // update accepts the union of all variant inputs
  update: EventCallable<{
    id: string;
    input?: Partial<UnionInput<M>>;
    state?: Record<string, unknown>;
  }>;
};

/**
 * Helper: Compute union of all variant input types
 */
type UnionInput<M extends Record<string, Model<any, any, any>>> = {
  [K in keyof M]: InferKeyvalInput<M[K]>;
}[keyof M];
```

---

## 6. Implementation Strategy

### 6.1 Architecture Overview

```mermaid
graph TB
    subgraph "User Code"
        A[Model Definitions]
        B[Union Definition]
    end

    subgraph "Boxing Layer"
        C[asBox utility]
        D[asUnionBox utility]
    end

    subgraph "Type Layer"
        E[ModelBox Interface]
        F[UnionBox Interface]
    end

    subgraph "keyval Factory"
        G[Overloaded keyval]
        H[Type Resolution via this-deferral]
    end

    subgraph "Runtime"
        I[LensProxy Accessors]
        J[$state Stores]
    end

    A --> C --> E --> G
    B --> D --> F --> G
    G --> H --> I --> J
```

### 6.2 Implementation Phases

#### Phase 1: Core Box Types

1. Create `packages/core-advanced/src/hkt.ts`
2. Define `ModelBox` and `UnionBox` interfaces
3. Implement `asBox` and `asUnionBox` utilities
4. Write unit tests for type inference

#### Phase 2: keyval Integration

1. Update `packages/core-advanced/src/keyval.ts`
2. Add overloaded signatures supporting boxed types
3. Implement runtime unboxing logic
4. Preserve backward compatibility

#### Phase 3: Type Inference Validation

1. Create test suite for type inference
2. Verify `keyval<Union<Products>>()` works
3. Test nested models with boxes
4. Validate serialization/deserialization

### 6.3 Runtime Unboxing Logic

```typescript
// Inside keyval implementation
function unboxModel(boxed: ModelBox<any, any, any>): Model<any, any, any> {
  // Check if it's a boxed model
  if ('_modelBoxURI' in boxed) {
    return boxed.model;
  }
  // Return as-is for backward compatibility
  return boxed as any;
}

function unboxUnion(boxed: UnionBox<any>): Union<any> {
  // Check if it's a boxed union
  if ('_unionBoxURI' in boxed) {
    // Unbox each model in the union
    const models: any = {};
    for (const [key, boxedModel] of Object.entries(boxed.models)) {
      models[key] = unboxModel(boxedModel);
    }
    return { type: 'union', models };
  }
  // Return as-is for backward compatibility
  return boxed as any;
}
```

---

## 7. Complete Type Signature Examples

### 7.1 Single Model Box

```typescript
// Model definition
const EngineModel = model({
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

// Create boxed version
const EngineBox = asBox(EngineModel);

// Use with keyval
const enginesList = keyval({ model: EngineBox });

// ✅ Type-safe usage
enginesList.add({
  id: 'engine-1',
  input: { $rpm: 1000 }, // Type checked against EngineModel props
});

const engine = enginesList.getItem('engine-1');
// engine.$rpm: Store<number>
// engine.rev: EventCallable<void>
```

### 7.2 Union Box

```typescript
// Define models
const PizzaModel = model({
  props: {
    type: define.store('pizza'),
    basePrice: define.store(0),
    sizes: define.store<SizeOption[]>([]),
  },
  units: {
    product: productTrait,
  },
  impl: ({ scope }) => ({
    /* ... */
  }),
});

const DrinkModel = model({
  props: {
    type: define.store('drink'),
    flavor: define.store(''),
  },
  impl: ({ scope }) => ({
    /* ... */
  }),
});

// Create union box
const ProductUnion = asUnionBox(
  union({
    pizza: PizzaModel,
    drink: DrinkModel,
  }),
);

// Use with keyval
const cart = keyval({ model: ProductUnion });

// ✅ Type-safe add
cart.add({
  id: 'item-1',
  variant: 'pizza',
  input: {
    type: 'pizza',
    basePrice: 150,
    sizes: [{ id: 'M', price: 0 }],
  },
});

// ❌ Type error - missing required field
cart.add({
  id: 'item-2',
  variant: 'pizza',
  input: {
    type: 'pizza',
    // basePrice is missing - compile error!
  },
});
```

### 7.3 Generic Factory Pattern

```typescript
// Define a reusable list factory
function createList<M extends ModelBox<any, any, any>>(name: string, modelBox: M): KeyvalBoxed<M extends ModelBox<infer P, infer U, infer R> ? P : never, M extends ModelBox<any, infer U, any> ? U : never, M extends ModelBox<any, any, infer R> ? R : never> {
  return keyval({ model: modelBox });
}

// Usage
const users = createList('users', asBox(UserModel));
const products = createList('products', asUnionBox(productUnion));

// ✅ Full type inference preserved
users.add({
  id: 'user-1',
  input: { $name: 'Alice', $email: 'alice@example.com' },
});
```

---

## 8. Compatibility with Flat Memory Architecture

### 8.1 Integration Points

The HKT simulation must work with the existing Harvard Architecture:

1. **ModelDescriptor:** The `$descriptor` on Model instances remains unchanged
2. **Flat Memory Array:** The `memory` and `baseOffset` access pattern is preserved
3. **LensProxy:** The existing proxy mechanism works with boxed types

### 8.2 Type System Alignment

```typescript
// Existing Harvard Model
interface Model<Input, Facets, Variants, FnResult> {
  $descriptor?: ModelDescriptor;
  config: {
    /* ... */
  };
  _InstanceType: {
    /* ... */
  };
}

// New API Model (via new-api-12.ts)
interface Model<Props, Units, Result> {
  _config: ModelConfig<Props, Units, Result>;
}

// ModelBox bridges both styles
interface ModelBox<Props, Units, Result> {
  readonly _config: {
    props?: Props;
    units?: Units;
    impl?: Result;
  };
  readonly model: Model<Props, Units, Result>;
}
```

### 8.3 Memory Layout Preservation

The `ModelBox` does not change the runtime memory layout:

- Flat arrays (`unknown[]`) continue to store all instance data
- Offsets are computed at model definition time (unchanged)
- LensProxy access pattern uses same path resolution

---

## 9. Limitations and Edge Cases

### 9.1 Known Limitations

1. **Boxing Overhead:** Every model/union must be explicitly boxed
   - **Mitigation:** Can add `autoBox` wrapper for common patterns

2. **Type Complexity:** The `this`-deferral technique creates complex type signatures
   - **Mitigation:** Provide simplified helpers like `createList<T>`

3. **Conditional Type Inference:** Some edge cases may require manual type annotations
   - **Example:** Deeply nested unions with mixed model styles

4. **Union Variant Disambiguation:** When two variants have similar input shapes
   - **Mitigation:** The `variant` parameter is required for add operations

### 9.2 Edge Cases

#### Case 1: Empty Union

```typescript
const EmptyUnion = asUnionBox(union({}));

const emptyList = keyval({ model: EmptyUnion });
// ✅ Type: KeyvalUnionBoxed<{}> (no variants)
// ❌ Runtime: Cannot add items (no variants available)
```

#### Case 2: Single Variant Union

```typescript
const SingleVariant = asUnionBox(
  union({
    only: SingleModel,
  }),
);

const singleList = keyval({ model: SingleVariant });
// ✅ Works but equivalent to single model box
// Recommendation: Use asBox(SingleModel) instead
```

#### Case 3: Recursive Models

```typescript
// Self-referential model with box
const Category = model({
  props: {
    name: define.store(''),
    subcategories: define.array(ModelBox<any, any, any>), // ⚠️ Box in array
  },
  impl: ({ scope }) => ({
    /* ... */
  }),
});

// Requires special handling for recursive boxed types
```

### 9.3 TypeScript Version Requirements

- **Minimum:** TypeScript 5.0+
- **Recommended:** TypeScript 5.1+ (better inference with `this`)
- **Target:** Use features available in TS 5.0 for maximum compatibility

---

## 10. Testing Strategy

### 10.1 Type-Level Tests

```typescript
import { expectType } from 'tsd';

// Test: ModelBox preserves type information
const box = asBox(TestModel);
expectType<ModelBox<typeof TestModel.props, typeof TestModel.units, typeof TestModel._Result>>(box);

// Test: UnionBox infers union of inputs
const unionBox = asUnionBox(productUnion);
expectType<UnionBox<typeof productUnion.models>>(unionBox);

// Test: keyval with ModelBox produces correct types
const list1 = keyval({ model: box });
expectType<EventCallable<{ id: string; input: InferConfigInput<typeof TestModel.props> }>>(list1.add);

// Test: keyval with UnionBox produces union types
const list2 = keyval({ model: unionBox });
expectType<EventCallable<{ id: string; variant?: keyof typeof productUnion.models; input: UnionInput<typeof productUnion.models> }>>(list2.add);
```

### 10.2 Runtime Tests

```typescript
describe('HKT Simulation - ModelBox', () => {
  it('should preserve model behavior after boxing', () => {
    const model = TestModel;
    const box = asBox(model);

    const instance = create(box.model);
    expect(instance).toHaveProperty('$test');
  });

  it('should work with keyval for single model', () => {
    const list = keyval({ model: asBox(SimpleModel) });

    list.add({ id: '1', input: { $value: 42 } });

    const item = list.getItem('1');
    expect(item.$value.getState()).toBe(42);
  });

  it('should work with keyval for union', () => {
    const unionBox = asUnionBox(productUnion);
    const list = keyval({ model: unionBox });

    list.add({
      id: '1',
      variant: 'pizza',
      input: { type: 'pizza', basePrice: 100 },
    });

    const item = list.getItem('1');
    expect(item.$price.getState()).toBe(100);
  });
});
```

### 10.3 Integration Tests

```typescript
describe('HKT Simulation - Integration', () => {
  it('should work with existing Harvard models', () => {
    const harvardModel = model({
      input: { $value: define.store(0) },
      facets: {},
      fn: () => ({}),
    });

    const list = keyval({ model: asBox(harvardModel) });
    // Should work despite different internal structure
  });

  it('should support nested boxed models', () => {
    const Inner = model({ props: { $x: define.store(0) }, impl: () => ({}) });
    const Outer = model({
      props: { $y: define.store(0) },
      units: { inner: Inner },
      impl: ({ scope }) => ({}),
    });

    const list = keyval({ model: asBox(Outer) });
    const item = list.getItem('1');

    expect(item.$y).toBeDefined();
    expect(item.inner.$x).toBeDefined();
  });
});
```

---

## 11. Migration Path

### 11.1 Backward Compatibility

Existing code continues to work without changes:

```typescript
// Old style (still supported)
const list = keyval({ model: myModel });
const unionList = keyval({ model: myUnion });
```

### 11.2 Migration Steps

1. **Phase 1: No Changes Required**
   - All existing code works unchanged
   - New box utilities are opt-in

2. **Phase 2: Gradual Adoption**
   - New code can use boxed patterns
   - Migrate high-value modules first

3. **Phase 3: Deprecation (Future)**
   - Mark old style as `@deprecated`
   - Provide codemod for automatic migration

### 11.3 Migration Example

```typescript
// Before (old style)
const cartModel = keyval({ model: productUnion });

// After (new style)
const cartModel = keyval({ model: asUnionBox(productUnion) });

// Benefits:
// - Better type inference for add/update
// - Support for generic factory patterns
// - Consistent with new API style
```

---

## 12. Future Enhancements

### 12.1 Auto-Boxing

```typescript
// Future: Auto-box models passed to keyval
// Implemented via overload resolution
const list = keyval({ model: myModel }); // Auto-boxed
```

### 12.2 Type-Level Map

```typescript
// Future: Map over boxed types
type MappedBox<B> = B extends ModelBox<infer P, infer U, infer R> ? ModelBox<MappedProps<P>, MappedUnits<U>, MappedResult<R>> : never;
```

### 12.3 Box Composition

```typescript
// Future: Compose multiple boxes
type ComposedBox<B1, B2> = ModelBox<PropsOf<B1> & PropsOf<B2>, UnitsOf<B1> & UnitsOf<B2>, ResultOf<B1> & ResultOf<B2>>;
```

---

## 13. Appendix A: Reference Implementation

### 13.1 Complete ModelBox Definition

```typescript
// packages/core-advanced/src/hkt.ts
import { Model, InferConfigInput } from './model';
import { Definition } from './define';
import { Union, InferKeyvalInput } from './keyval';

// ============================================================================
// Type Symbols for Branding
// ============================================================================

declare const _modelBoxURI: unique symbol;
declare const _unionBoxURI: unique symbol;

// ============================================================================
// ModelBox Interface
// ============================================================================

export interface ModelBox<Props extends Record<string, Definition> = {}, Units extends Record<string, Model<any, any, any>> = {}, Result extends Record<string, unknown> = {}> {
  readonly [_modelBoxURI]: unique symbol;
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;
  readonly model: Model<Props, Units, Result>;
  readonly _input?: this extends ModelBox<infer P, any, any> ? InferConfigInput<P> : never;
}

// ============================================================================
// UnionBox Interface
// ============================================================================

export interface UnionBox<M extends Record<string, Model<any, any, any>>> {
  readonly [_unionBoxURI]: unique symbol;
  readonly type: 'union';
  readonly models: this extends UnionBox<infer U> ? { [K in keyof U]: ModelBox<any, any, any> } : M;
  readonly _input?: this extends UnionBox<infer U> ? { [K in keyof U]: InferKeyvalInput<U[K]> }[keyof U] : never;
}

// ============================================================================
// Boxing Utilities
// ============================================================================

export function asBox<Props extends Record<string, Definition> = {}, Units extends Record<string, Model<any, any, any>> = {}, Result extends Record<string, unknown> = {}>(modelDef: Model<Props, Units, Result>): ModelBox<Props, Units, Result> {
  return {
    [_modelBoxURI]: _modelBoxURI,
    _config: modelDef.config as any,
    model: modelDef,
  } as any;
}

export function asUnionBox<M extends Record<string, Model<any, any, any>>>(unionDef: Union<M>): UnionBox<M> {
  const boxedModels: any = {};
  for (const [key, model] of Object.entries(unionDef.models)) {
    boxedModels[key] = asBox(model);
  }

  return {
    [_unionBoxURI]: _unionBoxURI,
    type: 'union',
    models: boxedModels,
  } as any;
}

// ============================================================================
// Type Guards
// ============================================================================

export function isModelBox(value: unknown): value is ModelBox<any, any, any> {
  return !!value && typeof value === 'object' && _modelBoxURI in value;
}

export function isUnionBox(value: unknown): value is UnionBox<any> {
  return !!value && typeof value === 'object' && _unionBoxURI in value;
}
```

### 13.2 Updated keyval Signatures

```typescript
// Add to packages/core-advanced/src/keyval.ts

import { ModelBox, UnionBox, isModelBox, isUnionBox } from './hkt';

// ... existing Keyval type definitions ...

// Helper types for boxed keyval
export type KeyvalBoxed<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>, Result extends Record<string, unknown>> = Omit<Keyval<Model<Props, Units, Result>>, 'add' | 'update'> & {
  add: EventCallable<{
    id: string;
    input: InferConfigInput<Props>;
    state?: Record<string, unknown>;
  }>;
  update: EventCallable<{
    id: string;
    input?: Partial<InferConfigInput<Props>>;
    state?: Record<string, unknown>;
  }>;
  getItem: (id: string) => LensProxy<Model<Props, Units, Result>>;
};

export type KeyvalUnionBoxed<M extends Record<string, Model<any, any, any>>> = Omit<Keyval<Union<M>>, 'add' | 'update'> & {
  add: EventCallable<{
    id: string;
    variant?: keyof M;
    input: UnionInput<M>;
    state?: Record<string, unknown>;
  }>;
  update: EventCallable<{
    id: string;
    input?: Partial<UnionInput<M>>;
    state?: Record<string, unknown>;
  }>;
};

// Helper: Compute union of all variant input types
type UnionInput<M extends Record<string, Model<any, any, any>>> = {
  [K in keyof M]: InferKeyvalInput<M[K]>;
}[keyof M];

// Overload implementations

// Overload 1: ModelBox
export function keyval<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>, Result extends Record<string, unknown>>(config: { model: ModelBox<Props, Units, Result> }): KeyvalBoxed<Props, Units, Result>;

// Overload 2: UnionBox
export function keyval<M extends Record<string, Model<any, any, any>>>(config: { model: UnionBox<M> }): KeyvalUnionBoxed<M>;

// Implementation signature
export function keyval<M extends Union<any> | Model<any, any, any>>(config: KeyvalConfig<M>): Keyval<M> {
  // Unboxing logic
  let unboxedConfig: KeyvalConfig<M>;

  if (isUnionBox(config.model)) {
    // Unbox UnionBox
    const boxed = config.model as UnionBox<any>;
    const models: any = {};
    for (const [key, boxedModel] of Object.entries(boxed.models)) {
      models[key] = (boxedModel as ModelBox<any, any, any>).model;
    }
    unboxedConfig = { model: { type: 'union', models } } as any;
  } else if (isModelBox(config.model)) {
    // Unbox ModelBox
    unboxedConfig = { model: (config.model as ModelBox<any, any, any>).model } as any;
  } else {
    // Already unboxed
    unboxedConfig = config;
  }

  // ... rest of existing implementation using unboxedConfig ...
}
```

---

## 14. Summary

This specification provides a complete design for implementing HKT simulation in `core-advanced`:

1. **`ModelBox` and `UnionBox` interfaces** using `this`-deferral
2. **Boxing utilities** (`asBox`, `asUnionBox`) for type-level wrapping
3. **Enhanced `keyval` signatures** supporting both boxed and unboxed inputs
4. **Full backward compatibility** with existing code
5. **Type-safe generic factory patterns** for reusable collection types

The solution enables the desired `keyval<Union<Products>>()` syntax while maintaining full type safety and compatibility with the flat memory array architecture.

---

**End of Specification**
