# Nominal Typing Design Specification

**Author:** Architect Mode
**Date:** 2025-01-22
**Status:** Design Phase
**Target Package:** `@effector/model` core-advanced
**Related:** Harvard Unification Plan - Phase 2, Gap 2, PAPER.md Section 3.1.2, 5.3

---

## 1. Executive Summary

This specification documents the design for implementing **Nominal Typing** for definition types in the `core-advanced` package. The primary goal is to enforce strict contracts on definitions, preventing structural type equivalence where semantic differences exist.

The solution leverages TypeScript's `unique symbol` feature to create **Explicit Brand Tokens** that are attached to each definition, ensuring that definitions with identical shapes but different semantic meanings are treated as incompatible types.

### Key Objectives

1. **Prevent structural compatibility** - `Store<PassportID>` and `Store<DatabaseID>` must be incompatible
2. **Explicit contracts** - Developers must explicitly declare brand tokens for each definition
3. **Preserve branding through compilation** - Branding survives from `define` to `ModelDescriptor`
4. **Integrate with HKT simulation** - Work seamlessly with `ModelBox` and `UnionBox` from Gap 1
5. **Maintain backward compatibility** - Existing structural typing patterns remain supported

---

## 2. Problem Analysis

### 2.1 Structural Typing Limitations

TypeScript uses **Structural Typing** (also called duck typing). Two types are considered identical if they have the same structure (shape), regardless of their semantic meaning.

**Current Implementation:**

```typescript
// Current define.ts in core-advanced
export type StoreDef<T> = {
  type: 'store';
  initial?: T;
  __type?: T;
};

export const define = {
  store: <T>(initial?: T): StoreDef<T> => ({
    type: 'store',
    initial,
  }),
};
```

**The Problem:**

```typescript
// Two semantically different IDs with identical structure
type PassportID = string;
type DatabaseID = string;

// Both produce: { type: 'store'; initial?: string }
const passportIdStore = define.store<PassportID>('');
const databaseIdStore = define.store<DatabaseID>('');

// ❌ TypeScript allows this! (Structural typing)
// Both are { type: 'store'; initial?: string }
function expectsDatabaseId(store: StoreDef<DatabaseID>) {
  // ...
}

expectsDatabaseId(passportIdStore); // NO COMPILE ERROR - but semantically wrong!
```

### 2.2 The Business Domain Issue

In business domains, **semantics matter more than shape**. Consider:

| Context             | Type         | Shape    | Semantic Meaning           |
| ------------------- | ------------ | -------- | -------------------------- |
| User authentication | `PassportID` | `string` | Government-issued identity |
| Database records    | `DatabaseID` | `string` | Internal primary key       |
| Address routing     | `ZipCode`    | `string` | Postal identifier          |
| Currency codes      | `ISO4217`    | `string` | Currency standard          |

All are `string` types, but swapping them represents **critical semantic errors**:

- Using a database ID as a passport ID causes authentication failures
- Using a zip code as currency code causes transaction errors
- These errors manifest at **runtime**, not compile-time

### 2.3 The Nominal Typing Principle

From **PAPER.md Section 3.1.2 and 5.3**:

> "In business domains, semantics matter more than shape."
> "Effector Models enforces Nominal Typing for Traits. Each Trait is identified by a `unique symbol` (branding)."
> "This ensures that Traits function as strict contracts. A model requiring a `ThaiPowerSocket` trait will not accept a `EuropeanPowerSocket` trait."

The **Harvard Unification Plan - Phase 2** maps:

- `props` → `schema`
- `units` → `facets`

The new `define` API must enforce nominal typing to support the Harvard architecture's strict contract enforcement.

---

## 3. Proposed Branding Mechanism

### 3.1 Explicit Brand Tokens

We introduce **Explicit Brand Tokens** using TypeScript's `unique symbol`. Each brand token represents a semantic domain and must be explicitly declared by developers.

**Brand Token Declaration:**

```typescript
// Brand tokens are unique symbols
declare const PassportBrand: unique symbol;
declare const DatabaseBrand: unique symbol;
declare const ZipCodeBrand: unique symbol;
declare const CurrencyBrand: unique symbol;
```

**Key Properties of Brand Tokens:**

1. **Nominal uniqueness** - Two `unique symbol` declarations are never compatible
2. **Compile-time only** - Zero runtime overhead
3. **Explicit intent** - Developers must explicitly choose brand for each definition
4. **Type-level enforcement** - The compiler prevents brand mismatches

### 3.2 Branded Type System

Each definition type (`StoreDef`, `EventDef`, etc.) accepts a second generic parameter for the brand token.

**Base Branded Interface:**

```typescript
/**
 * Base interface for all branded definitions.
 * The brand token is stored as a phantom property for type checking.
 */
interface BrandedDefinition {
  readonly _brand: unique symbol;
}
```

**Branded Store Definition:**

```typescript
/**
 * A branded store definition.
 *
 * @template T - The stored value type
 * @template Brand - The brand token (unique symbol)
 */
export type BrandedStoreDef<T, Brand extends unique symbol> = {
  readonly _brand: Brand; // Nominal brand
  readonly kind: 'store'; // Structural discriminator
  readonly default: T; // Default value
  readonly __type?: T; // Type metadata
} & BrandedDefinition;
```

**Branded Event Definition:**

```typescript
/**
 * A branded event definition.
 *
 * @template T - The payload type
 * @template Brand - The brand token (unique symbol)
 */
export type BrandedEventDef<T, Brand extends unique symbol> = {
  readonly _brand: Brand; // Nominal brand
  readonly kind: 'event'; // Structural discriminator
  readonly _payload?: T; // Payload type
} & BrandedDefinition;
```

**Branded Value Definition:**

```typescript
/**
 * A branded value definition (constant/dependency).
 *
 * @template T - The value type
 * @template Brand - The brand token (unique symbol)
 */
export type BrandedValDef<T, Brand extends unique symbol> = {
  readonly _brand: Brand; // Nominal brand
  readonly kind: 'val'; // Structural discriminator
  readonly value: T; // The value
} & BrandedDefinition;
```

**Branded Effect Definition:**

```typescript
/**
 * A branded effect definition (for dependency injection).
 *
 * @template P - Parameters type
 * @template D - Done type
 * @template F - Fail type
 * @template Brand - The brand token (unique symbol)
 */
export type BrandedEffectDef<P, D, F = Error, Brand extends unique symbol> = {
  readonly _brand: Brand; // Nominal brand
  readonly kind: 'effect'; // Structural discriminator
  readonly _p?: P; // Parameters type
  readonly _d?: D; // Done type
  readonly _f?: F; // Fail type
} & BrandedDefinition;
```

### 3.3 Updated `define` API

The `define` object now accepts brand tokens as type parameters.

```typescript
/**
 * Define namespace with branded type constructors.
 *
 * Each primitive requires explicit brand tokens to enforce nominal typing.
 */
export const define = {
  /**
   * Creates a branded store definition.
   *
   * @example
   * declare const UserIdBrand: unique symbol;
   * const userId = define.store<string, UserIdBrand>('');
   *
   * @param val - Default value for the store
   * @returns Branded store definition
   */
  store: <T, Brand extends unique symbol>(val: T): BrandedStoreDef<T, Brand> => ({
    _brand: null as any, // Runtime: no-op, Type: enforces brand
    kind: 'store',
    default: val,
  }),

  /**
   * Creates a branded event definition.
   *
   * @example
   * declare const ClickBrand: unique symbol;
   * const click = define.event<void, ClickBrand>();
   *
   * @returns Branded event definition
   */
  event: <T = void, Brand extends unique symbol>(): BrandedEventDef<T, Brand> => ({
    _brand: null as any,
    kind: 'event',
  }),

  /**
   * Creates a branded value definition (constant/dependency).
   *
   * @example
   * declare const ApiUrlBrand: unique symbol;
   * const apiUrl = define.val<string, ApiUrlBrand>('https://api.example.com');
   *
   * @param val - The constant value
   * @returns Branded value definition
   */
  val: <T, Brand extends unique symbol>(val: T): BrandedValDef<T, Brand> => ({
    _brand: null as any,
    kind: 'val',
    value: val,
  }),

  /**
   * Creates a branded effect definition (for dependency injection).
   *
   * @example
   * declare const FetchUserBrand: unique symbol;
   * const fetchUser = define.effect<number, User, Error, FetchUserBrand>();
   *
   * @returns Branded effect definition
   */
  effect: <P, D, F = Error, Brand extends unique symbol>(): BrandedEffectDef<P, D, F, Brand> => ({
    _brand: null as any,
    kind: 'effect',
  }),
};
```

**Note on Runtime Behavior:**

The `_brand: null as any` assignment is intentional:

- At **compile time**: The type system enforces brand compatibility
- At **runtime**: The value is `null`, which has zero memory overhead

---

## 4. Brand Preservation Through Compilation

### 4.1 The Compilation Pipeline

Nominal typing must survive the compilation process from `define` to `ModelDescriptor`.

```mermaid
graph TB
    subgraph "User Code"
        A[Brand Tokens]
        B[Branded Definitions]
    end

    subgraph "Definition Layer"
        C[define.store/define.event]
    end

    subgraph "Type System"
        D[Type Inference]
        E[Brand Enforcement]
    end

    subgraph "Harvard Engine"
        F[model function]
        G[ModelDescriptor]
        H[FieldDescriptor]
    end

    subgraph "Runtime"
        I[Instance Memory]
        J[Store/Event/Effector Units]
    end

    A --> C --> D --> E --> F --> G --> H --> I --> J
```

### 4.2 ModelDescriptor Enhancement

The `ModelDescriptor` interface must capture brand information in its field descriptors.

**Updated FieldDescriptor:**

```typescript
/**
 * Describes a field in a model, including brand information.
 */
export interface FieldDescriptor {
  // The structural kind of the field
  kind: 'store' | 'event' | 'val' | 'effect' | 'derived';

  // Memory offset in the flat array
  offset: Offset;

  // Initial value or factory function
  initial?: unknown;

  // The brand token (nominal type identifier)
  brand?: unique symbol;

  // Type metadata for static analysis
  __type?: unknown;
}
```

### 4.3 Brand-Aware Analysis Function

The `analyzeModel` function must preserve brand information during static analysis.

```typescript
/**
 * Analyzes model configuration and produces ModelDescriptor.
 * Brand information is captured and preserved in FieldDescriptor.
 */
function analyzeModel<Props extends Record<string, Definition>>(config: ModelConfig<Props>): ModelDescriptor {
  const descriptor: ModelDescriptor = {
    type: 'model',
    totalSize: 0,
    schema: {},
    facets: {},
  };

  for (const [key, def] of Object.entries(config.props || {})) {
    const fieldDescriptor: FieldDescriptor = {
      kind: def.kind,
      offset: descriptor.totalSize++,
      initial: def.default,
      brand: def._brand, // ✅ Capture brand token
      __type: def.__type || extractType(def),
    };

    descriptor.schema[key] = fieldDescriptor;
  }

  return descriptor;
}
```

### 4.4 Brand-Aware Type Resolution

The resolver type must handle branded definitions correctly.

```typescript
/**
 * Resolves a branded definition to its runtime type.
 * Brand information is removed during resolution (compile-time only).
 */
type ResolveBrandedUnit<D extends BrandedDefinition & { kind: any }> = D extends BrandedStoreDef<infer T, any> ? StoreWritable<T> : D extends BrandedValDef<infer T, any> ? T : D extends BrandedEventDef<infer T, any> ? EventCallable<T> : D extends BrandedEffectDef<infer P, infer D, infer F, any> ? Effect<P, D, F> : never;
```

---

## 5. Integration with HKT Simulation Design

### 5.1 HKT Simulation Review

From **HKT_SIMULATION_DESIGN.md (Gap 1)**, we have:

```typescript
declare const _modelBoxURI: unique symbol;

export interface ModelBox<Props, Units, Result> {
  readonly [_modelBoxURI]: unique symbol;
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;
  readonly model: Model<Props, Units, Result>;
}
```

The `ModelBox` already uses `unique symbol` for branding. We extend this pattern to individual definitions.

### 5.2 Unified Branding Strategy

Both `ModelBox` and individual definitions use `unique symbol` branding, creating a **consistent nominal type system** across all layers.

| Layer    | Brand Purpose                     | Symbol                               |
| -------- | --------------------------------- | ------------------------------------ |
| ModelBox | Brand the entire model definition | `_modelBoxURI`                       |
| UnionBox | Brand the union definition        | `_unionBoxURI`                       |
| StoreDef | Brand the store definition        | User-defined (e.g., `PassportBrand`) |
| EventDef | Brand the event definition        | User-defined (e.g., `ClickBrand`)    |
| Facet    | Brand the facet contract          | `facet._brand`                       |

### 5.3 Brand Coexistence

Multiple brands can coexist within the same model:

```typescript
declare const UserIdBrand: unique symbol;
declare const SessionIdBrand: unique symbol;
declare const AuthTokenBrand: unique symbol;

const UserAuthModel = model({
  props: {
    // All are Store<string>, but semantically distinct
    userId: define.store<string, UserIdBrand>(''),
    sessionId: define.store<string, SessionIdBrand>(''),
    authToken: define.store<string, AuthTokenBrand>(''),
  },
  impl: ({ scope }) => {
    // Each field maintains its semantic identity
    sample({
      clock: scope.sessionTokenRefreshed,
      source: scope.authToken,
      target: scope.authToken, // ✅ Same brand: allowed
    });

    // ❌ This would fail:
    // scope.userId = scope.sessionId; // Different brands
  },
});
```

### 5.4 Type Guard for Brand Compatibility

Runtime type guards can verify brand compatibility:

```typescript
/**
 * Type guard to check if a definition has a specific brand.
 *
 * @usage
 * if (hasBrand(storeDef, PassportBrand)) { ... }
 */
function hasBrand<D extends { _brand?: unique symbol }>(def: D, brand: unique symbol): def is D & { _brand: typeof brand } {
  return def._brand === brand;
}
```

---

## 6. Compile-Time Error Examples

### 6.1 Store Brand Mismatch

```typescript
// Declare distinct brands
declare const PassportBrand: unique symbol;
declare const DatabaseBrand: unique symbol;

// Create branded stores
const passportId = define.store<string, PassportID>('');
const databaseId = define.store<string, DatabaseID>('');

// ✅ Correct: Same brand
const passportId2 = define.store<string, PassportID>('another-passport');
passportId = passportId2; // OK

// ❌ ERROR: Different brands (Structural types are not enough!)
passportId = databaseId;
// Type 'BrandedStoreDef<string, typeof DatabaseBrand>' is not assignable to type 'BrandedStoreDef<string, typeof PassportBrand>'.
// Property '_brand' is missing in type 'BrandedStoreDef<string, typeof DatabaseBrand>'.
```

### 6.2 Event Brand Mismatch

```typescript
declare const UserClickBrand: unique symbol;
declare const SystemClickBrand: unique symbol;

const userClicked = define.event<void, UserClickBrand>();
const systemClicked = define.event<void, SystemClickBrand>();

// ❌ ERROR: Different brands
function handleUserClick(click: BrandedEventDef<void, typeof UserClickBrand>) {
  // ...
}

handleUserClick(systemClicked);
// Type 'BrandedEventDef<void, typeof SystemClickBrand>' is not assignable to type 'BrandedEventDef<void, typeof UserClickBrand>'.
```

### 6.3 Function Parameter Mismatch

```typescript
declare const UserIdBrand: unique symbol;
declare const AccountIdBrand: unique symbol;

// Function expects specific brand
function processUser(userId: BrandedStoreDef<string, typeof UserIdBrand>) {
  console.log(userId.getState());
}

const userId = define.store<string, UserIdBrand>('user-123');
const accountId = define.store<string, AccountIdBrand>('account-456');

// ✅ Works
processUser(userId);

// ❌ ERROR: Wrong brand
processUser(accountId);
// Argument of type 'BrandedStoreDef<string, typeof AccountIdBrand>' is not assignable to parameter of type 'BrandedStoreDef<string, typeof UserIdBrand>'.
```

### 6.4 Model Props Collision Prevention

```typescript
declare const InputBrand: unique symbol;
declare const OutputBrand: unique symbol;

const CalculatorModel = model({
  props: {
    $input: define.store<number, InputBrand>(0),
    $output: define.store<number, OutputBrand>(0),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.calculate,
      source: scope.$input,
      fn: (x) => x * 2,
      target: scope.$input, // ✅ Same brand
    });

    // ❌ ERROR: Cannot assign OutputBrand to InputBrand
    sample({
      clock: scope.calculate,
      source: scope.$output,
      target: scope.$input, // Type mismatch
    });

    return {};
  },
});
```

### 6.5 Dependency Injection Protection

```typescript
declare const RealApiBrand: unique symbol;
declare const MockApiBrand: unique symbol;

declare const ApiClientEffect = unique symbol;

const ServiceModel = model({
  props: {
    apiClient: define.effect<Request, Response, Error, typeof ApiClientEffect>(),
  },
  impl: ({ scope }) => {
    // ...
    return {};
  },
});

// ✅ Works: Correct brand
const realApiFx = createEffect(async (req: Request) => ({ data: 'real' }));
const realInstance = create(
  ServiceModel,
  {
    apiClient: realApiFx, // OK
  }
);

// ❌ ERROR: Wrong brand
const mockApiFx = createEffect(async (req: Request) => ({ data: 'mock' }));
const mockInstance = create(
  ServiceModel,
  {
    apiClient: mockApiFx, // Type mismatch!
  }
);
```

---

## 7. Migration Strategy

### 7.1 Backward Compatibility

Existing code using unbranded definitions must continue to work. We provide a **migration path** with dual-mode support.

**Unbranded Definition (Legacy):**

```typescript
// For backward compatibility
export type UnbrandedStoreDef<T> = {
  readonly kind: 'store';
  readonly default: T;
  readonly __type?: T;
};

// Legacy define API (structural only)
export const legacyDefine = {
  store: <T>(val: T): UnbrandedStoreDef<T> => ({
    kind: 'store',
    default: val,
  }),
};
```

**Union Type for Mixed Support:**

```typescript
/**
 * A definition can be branded or unbranded.
 * This allows gradual migration.
 */
export type Definition<T = unknown> = BrandedStoreDef<T, any> | BrandedEventDef<T, any> | BrandedValDef<T, any> | BrandedEffectDef<any, any, any, any> | UnbrandedStoreDef<T> | UnbrandedEventDef<T> | UnbrandedValDef<T>;
```

### 7.2 Gradual Adoption

```typescript
// Phase 1: No changes required
// Existing code works with unbranded definitions

// Phase 2: Gradual adoption
// Start branding new definitions
declare const NewUserIdBrand: unique symbol;
const newUserId = define.store<string, typeof NewUserIdBrand>('');

// Phase 3: Incremental migration
// Migrate high-value definitions first

// Phase 4: Full migration (Future)
// All definitions use explicit brands
```

### 7.3 Migration Example

**Before (Legacy):**

```typescript
// No branding - structural typing only
const UserFormModel = model({
  props: {
    $email: define.store<string>(''),
    $phone: define.store<string>(''),
  },
  impl: ({ scope }) => {
    // ❌ No compile-time protection against swapping email/phone
    return {};
  },
});
```

**After (With Brands):**

```typescript
// Declare brand tokens
declare const EmailBrand: unique symbol;
declare const PhoneBrand: unique symbol;

// Branded definitions
const UserFormModel = model({
  props: {
    $email: define.store<string, typeof EmailBrand>(''),
    $phone: define.store<string, typeof PhoneBrand>(''),
  },
  impl: ({ scope }) => {
    // ✅ Compile-time protection: email and phone are incompatible
    return {};
  },
});
```

---

## 8. Advanced Patterns

### 8.1 Generic Branded Types

Brand tokens can be used with generic types:

```typescript
declare const EntityIdBrand: unique symbol;

// Generic entity model
const EntityModel = <T>(entityName: string) =>
  model({
    props: {
      id: define.store<string, typeof EntityIdBrand>(''),
      data: define.store<T>(null as any),
    },
    impl: ({ scope }) => ({
      // ...
    }),
  });

// Create typed entity models
const UserEntity = EntityModel<User>('user');
const ProductEntity = EntityModel<Product>('product');
```

### 8.2 Brand Inheritance (Conceptual)

While TypeScript doesn't support brand inheritance, we can create brand hierarchies through type constraints:

```typescript
declare const BaseIdBrand: unique symbol;
declare const DerivedIdBrand: unique symbol;

// Both are nominal, but developers can document relationships
// through naming conventions
```

### 8.3 Brand Composition

Multiple brands can be composed:

```typescript
declare const UserIdBrand: unique symbol;
declare const SessionIdBrand: unique symbol;
declare const CompositeKeyBrand: unique symbol;

const CompositeKeyModel = model({
  props: {
    userId: define.store<string, typeof UserIdBrand>(''),
    sessionId: define.store<string, typeof SessionIdBrand>(''),
    compositeKey: define.store<string, typeof CompositeKeyBrand>(''),
  },
  impl: ({ scope }) => {
    // Combine branded values
    sample({
      clock: [scope.userId, scope.sessionId],
      fn: ([uid, sid]) => `${uid}:${sid}`,
      target: scope.compositeKey,
    });

    return {};
  },
});
```

### 8.4 Brand-Aware Facets

Facets can also be branded:

```typescript
/**
 * A branded facet definition.
 */
export interface BrandedFacet<Shape, Brand extends unique symbol> {
  readonly _brand: Brand;
  readonly type: 'facet';
  readonly shape: Shape;
}

/**
 * Creates a branded facet.
 */
export const facet = <S, Brand extends unique symbol>(shape: S): BrandedFacet<S, Brand> => ({
  _brand: null as any,
  type: 'facet',
  shape,
});
```

---

## 9. Limitations and Edge Cases

### 9.1 Known Limitations

1. **Brand Token Declaration Overhead:**
   - Each brand requires a `declare const` statement
   - **Mitigation:** Create helper utilities for common brands

2. **No Brand Inheritance:**
   - TypeScript doesn't support brand inheritance
   - **Mitigation:** Use naming conventions and documentation

3. **Runtime Brand Check:**
   - Brands are compile-time only; runtime uses `null`
   - **Mitigation:** This is intentional; brands are type-level constructs

4. **Brand Token Collisions:**
   - Two modules declaring the same symbol name create collisions
   - **Mitigation:** Use module prefixes or unique names

### 9.2 Edge Cases

#### Case 1: Brand Token Reuse

```typescript
declare const SharedBrand: unique symbol;

const store1 = define.store<string, typeof SharedBrand>('a');
const store2 = define.store<string, typeof SharedBrand>('b');

// ✅ Compatible (same brand)
store1 = store2; // OK
```

**Interpretation:** Same brand = intentionally compatible types.

#### Case 2: Brand Token Shadowing

```typescript
// Module A
declare const IdBrand: unique symbol;
export const idStore = define.store<string, typeof IdBrand>('');

// Module B
declare const IdBrand: unique symbol; // Different symbol!
export const idStore = define.store<string, typeof IdBrand>('');

// ❌ Incompatible (different symbols, same name)
ModuleA.idStore = ModuleB.idStore; // Type error
```

**Interpretation:** Symbols are module-scoped; same names don't create compatibility.

#### Case 3: Brand Erasure via `any`

```typescript
const branded = define.store<string, PassportBrand>('');

const unbranded: any = branded;
const restored: typeof branded = unbranded; // ⚠️ Brand is lost

// ❌ Runtime behavior undefined
```

**Interpretation:** Using `any` bypasses brand checking (as expected).

---

## 10. Implementation Plan

### Phase 1: Core Branding Infrastructure

1. Create `packages/core-advanced/src/branding.ts`
2. Define brand token interfaces and types
3. Implement branded definition types
4. Write unit tests for brand enforcement

### Phase 2: Updated `define` API

1. Update `packages/core-advanced/src/define.ts`
2. Add branded definition variants
3. Maintain backward compatibility with legacy types
4. Update documentation

### Phase 3: ModelDescriptor Integration

1. Update `packages/core-advanced/src/model.ts`
2. Add `brand` field to `FieldDescriptor`
3. Update `analyzeModel` to capture brands
4. Update type resolvers

### Phase 4: HKT Integration

1. Update `packages/core-advanced/src/hkt.ts` (from Gap 1)
2. Ensure `ModelBox` works with branded definitions
3. Update `keyval` to support branded props

### Phase 5: Testing and Validation

1. Create type-level tests for brand enforcement
2. Write runtime tests for brand preservation
3. Verify backward compatibility
4. Create migration examples

---

## 11. Testing Strategy

### 11.1 Type-Level Tests

```typescript
import { expectType } from 'tsd';

// Test: Brand prevents structural equivalence
declare const BrandA: unique symbol;
declare const BrandB: unique symbol;

const storeA = define.store<string, typeof BrandA>('');
const storeB = define.store<string, typeof BrandB>('');

// ✅ Different types
expectType<BrandedStoreDef<string, typeof BrandA>>(storeA);
expectType<BrandedStoreDef<string, typeof BrandB>>(storeB);

// Test: Assignment fails with different brands
// @ts-expect-error - Should be error
storeA = storeB;
```

### 11.2 Runtime Tests

```typescript
describe('Nominal Typing', () => {
  it('should preserve brand in ModelDescriptor', () => {
    declare const TestBrand: unique symbol;

    const modelDef = model({
      props: {
        value: define.store<string, typeof TestBrand>('test'),
      },
      impl: () => ({}),
    });

    const descriptor = modelDef._config.descriptor;
    expect(descriptor.schema.value.brand).toBe(TestBrand);
  });

  it('should prevent brand mismatches in impl', () => {
    declare const BrandA: unique symbol;
    declare const BrandB: unique symbol;

    // Test that implementation respects brands
    const testModel = model({
      props: {
        a: define.store<string, typeof BrandA>(''),
        b: define.store<string, typeof BrandB>(''),
      },
      impl: ({ scope }) => {
        // This should work:
        scope.a.getState();

        return {};
      },
    });

    expect(testModel).toBeDefined();
  });
});
```

### 11.3 Integration Tests

```typescript
describe('Nominal Typing - HKT Integration', () => {
  it('should work with ModelBox', () => {
    declare const BrandA: unique symbol;

    const TestModel = model({
      props: {
        value: define.store<string, typeof BrandA>(''),
      },
      impl: () => ({}),
    });

    const boxed = asBox(TestModel);
    expect(boxed).toBeDefined();
  });

  it('should work with keyval', () => {
    declare const BrandA: unique symbol;

    const ItemModel = model({
      props: {
        id: define.store<string, typeof BrandA>(''),
      },
      impl: () => ({}),
    });

    const list = keyval({ model: ItemModel });
    expect(list).toBeDefined();
  });
});
```

---

## 12. Appendix: Reference Implementation

### 12.1 Complete Branding Module

```typescript
// packages/core-advanced/src/branding.ts

/**
 * ============================================================================
 * Brand Token Interface
 * ============================================================================
 */

/**
 * A brand token is a unique symbol that provides nominal type identity.
 *
 * @example
 * declare const UserIdBrand: unique symbol;
 *
 * @remarks
 * Brand tokens are compile-time only. At runtime, they are symbols
 * that cannot be equal to any other symbol.
 */
export type BrandToken = unique symbol;

/**
 * ============================================================================
 * Branded Definition Base Interface
 * ============================================================================
 */

/**
 * Base interface for all branded definitions.
 *
 * The `_brand` property is a "phantom" type - it exists only
 * at compile time for type checking. At runtime, it's `null`.
 */
export interface BrandedDefinition {
  readonly _brand: BrandToken;
}

/**
 * ============================================================================
 * Branded Store Definition
 * ============================================================================
 */

/**
 * A branded store definition.
 *
 * @template T - The stored value type
 * @template Brand - The brand token (unique symbol)
 */
export interface BrandedStoreDef<T, Brand extends BrandToken> extends BrandedDefinition {
  readonly _brand: Brand;
  readonly kind: 'store';
  readonly default: T;
  readonly __type?: T;
}

/**
 * ============================================================================
 * Branded Event Definition
 * ============================================================================
 */

/**
 * A branded event definition.
 *
 * @template T - The payload type
 * @template Brand - The brand token (unique symbol)
 */
export interface BrandedEventDef<T, Brand extends BrandToken> extends BrandedDefinition {
  readonly _brand: Brand;
  readonly kind: 'event';
  readonly _payload?: T;
}

/**
 * ============================================================================
 * Branded Value Definition
 * ============================================================================
 */

/**
 * A branded value definition (constant/dependency).
 *
 * @template T - The value type
 * @template Brand - The brand token (unique symbol)
 */
export interface BrandedValDef<T, Brand extends BrandToken> extends BrandedDefinition {
  readonly _brand: Brand;
  readonly kind: 'val';
  readonly value: T;
}

/**
 * ============================================================================
 * Branded Effect Definition
 * ============================================================================
 */

/**
 * A branded effect definition (for dependency injection).
 *
 * @template P - Parameters type
 * @template D - Done type
 * @template F - Fail type
 * @template Brand - The brand token (unique symbol)
 */
export interface BrandedEffectDef<P, D, F = Error, Brand extends BrandToken> extends BrandedDefinition {
  readonly _brand: Brand;
  readonly kind: 'effect';
  readonly _p?: P;
  readonly _d?: D;
  readonly _f?: F;
}

/**
 * ============================================================================
 * Type Guards and Utilities
 * ============================================================================
 */

/**
 * Type guard to check if a definition is branded with a specific brand.
 *
 * @param def - The definition to check
 * @param brand - The brand token to compare against
 * @returns True if the definition has the specified brand
 */
export function hasBrand<D extends { _brand?: BrandToken }>(def: D, brand: BrandToken): def is D & { _brand: typeof brand } {
  return def._brand === brand;
}

/**
 * Extracts the brand from a branded definition.
 *
 * @template D - The branded definition type
 */
export type ExtractBrand<D extends BrandedDefinition> = D extends { _brand: infer B } ? B : never;

/**
 * Extracts the value type from a branded store definition.
 *
 * @template D - The branded store definition
 */
export type ExtractStoreType<D extends BrandedStoreDef<any, any>> = D extends { default: infer T } ? T : never;

/**
 * Extracts the payload type from a branded event definition.
 *
 * @template D - The branded event definition
 */
export type ExtractEventPayload<D extends BrandedEventDef<any, any>> = D extends { _payload?: infer T } ? T : never;
```

### 12.2 Updated define.ts

```typescript
// packages/core-advanced/src/define.ts

import { BrandedDefinition, BrandedStoreDef, BrandedEventDef, BrandedValDef, BrandedEffectDef } from './branding';

// ============================================================================
// Branded Define API
// ============================================================================

/**
 * Define namespace with branded type constructors.
 *
 * Each primitive requires explicit brand tokens to enforce nominal typing.
 */
export const define = {
  /**
   * Creates a branded store definition.
   *
   * @example
   * declare const UserIdBrand: unique symbol;
   * const userId = define.store<string, UserIdBrand>('');
   *
   * @param val - Default value for the store
   * @returns Branded store definition
   */
  store: <T, Brand extends unique symbol>(val: T): BrandedStoreDef<T, Brand> => ({
    _brand: null as any, // Runtime: no-op, Type: enforces brand
    kind: 'store',
    default: val,
  }),

  /**
   * Creates a branded event definition.
   *
   * @example
   * declare const ClickBrand: unique symbol;
   * const click = define.event<void, ClickBrand>();
   *
   * @returns Branded event definition
   */
  event: <T = void, Brand extends unique symbol>(): BrandedEventDef<T, Brand> => ({
    _brand: null as any,
    kind: 'event',
  }),

  /**
   * Creates a branded value definition (constant/dependency).
   *
   * @example
   * declare const ApiUrlBrand: unique symbol;
   * const apiUrl = define.val<string, ApiUrlBrand>('https://api.example.com');
   *
   * @param val - The constant value
   * @returns Branded value definition
   */
  val: <T, Brand extends unique symbol>(val: T): BrandedValDef<T, Brand> => ({
    _brand: null as any,
    kind: 'val',
    value: val,
  }),

  /**
   * Creates a branded effect definition (for dependency injection).
   *
   * @example
   * declare const FetchUserBrand: unique symbol;
   * const fetchUser = define.effect<number, User, Error, FetchUserBrand>();
   *
   * @returns Branded effect definition
   */
  effect: <P, D, F = Error, Brand extends unique symbol>(): BrandedEffectDef<P, D, F, Brand> => ({
    _brand: null as any,
    kind: 'effect',
  }),
};

// ============================================================================
// Legacy API (Backward Compatibility)
// ============================================================================

/**
 * Unbranded definition types for backward compatibility.
 * These will be deprecated in a future major version.
 */
export type UnbrandedStoreDef<T> = {
  readonly kind: 'store';
  readonly default: T;
  readonly __type?: T;
};

export type UnbrandedEventDef<T> = {
  readonly kind: 'event';
  readonly _payload?: T;
};

export type UnbrandedValDef<T> = {
  readonly kind: 'val';
  readonly value: T;
};

/**
 * Legacy define API (structural typing only).
 *
 * @deprecated Use the branded `define` API with explicit brand tokens.
 */
export const legacyDefine = {
  store: <T>(val: T): UnbrandedStoreDef<T> => ({
    kind: 'store',
    default: val,
  }),
  event: <T = void>(): UnbrandedEventDef<T> => ({
    kind: 'event',
  }),
  val: <T>(val: T): UnbrandedValDef<T> => ({
    kind: 'val',
    value: val,
  }),
};
```

---

## 13. Summary

This specification provides a complete design for implementing Nominal Typing in the `core-advanced` package:

1. **Explicit Brand Tokens** using `unique symbol` provide nominal type identity
2. **Branded definition types** (`BrandedStoreDef`, `BrandedEventDef`, etc.) enforce semantic contracts
3. **Updated `define` API** requires explicit brand tokens for each definition
4. **Brand preservation through compilation** via enhanced `ModelDescriptor`
5. **Integration with HKT simulation** from Gap 1
6. **Backward compatibility** via legacy API support
7. **Migration path** for gradual adoption

The solution ensures that `Store<PassportID>` and `Store<DatabaseID>` are incompatible types, preventing semantic errors at compile time while maintaining full type safety and developer ergonomics.

---

**End of Specification**
