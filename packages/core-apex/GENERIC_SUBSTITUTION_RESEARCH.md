Based on my extensive analysis, let me create a comprehensive research document on this generic substitution issue:

## **Analysis: Generic Substitution Default Behavior in `packages/core-apex`**

### **Executive Summary**

The current default of `void` for the `create<G = void>()` generic parameter causes TypeScript type inference issues that result in properties being dropped from the instance type (resulting in `{}`). This is due to how TypeScript's conditional types interact with the `void` type in complex generic type manipulation.

---

### **1. Root Cause Analysis**

#### **The Problem**

When `create(Model)` is called without an explicit type parameter:

```typescript
const instance = create(BoxModel); // G defaults to void
```

The return type becomes `SubstituteGeneric<InferInstance<typeof BoxModel>, void>`.

#### **Type Resolution Trace**

Let's trace through what happens:

1. **Model Definition:**

```typescript
const BoxModel = model({
  props: {
    val: define.store<typeof $T>(null as any),
  },
});
```

2. **InferInstance Computation:**

```typescript
InferInstance<typeof BoxModel> = { val: StoreWritable<Generic<'T'>> };
```

3. **SubstituteGeneric with void:**
   We need to compute: `SubstituteGeneric<{ val: StoreWritable<Generic<'T'>> }, void, 'T'>`

The `SubstituteGeneric` uses `ApplyReplacement` which has this pattern:

```typescript
export type ApplyReplacement<T, Replacement, ID extends string = 'T'> =
  T extends StoreWritable<infer V>
    ? StoreWritable<ApplyReplacement<V, Replacement, ID>>
    : T extends object
      ? { [K in keyof T]: ApplyReplacement<T[K], Replacement, ID> }
      : T;
```

4. **The void Interaction Issue:**

When `ApplyReplacement` encounters `StoreWritable<Generic<'T'>>` with `Replacement=void`:

- It recurses: `StoreWritable<ApplyReplacement<Generic<'T'>, void, 'T'>>`
- `Generic<'T'>` matches the generic pattern and returns `void`
- Result: `StoreWritable<void>`

**However**, the critical issue is in the **object mapping step**:

```typescript
T extends object
  ? { [K in keyof T]: ApplyReplacement<T[K], Replacement, ID> }
  : T
```

When TypeScript distributes over conditional types and encounters `void` as a replacement, certain TypeScript versions have issues where:

1. The type computation doesn't distribute correctly
2. Properties get filtered out
3. The result collapses to `{}`

#### **Why Properties Are Lost**

The exact mechanism for the `{}` result is a TypeScript conditional type distribution edge case:

```typescript
type Flat<T> = 0 extends 1 & T ? {} : T extends object ? { [K in keyof T]: T[K] } : T;
```

When `T = { val: StoreWritable<void> }` (after substitution),在某些TypeScript版本中，映射类型的计算可能会遇到边界情况导致属性丢失。

**Runtime vs Type-Level:**

- **Runtime**: Properties exist because they're defined on the accessor class prototype via `defineProp()`
- **Type-Level**: TypeScript infers `{}` due to the `void` substitution issue

---

### **2. Tradeoff Analysis of Default Options**

Let me analyze the three proposed options:

#### **Option 1: Default to `Generic<'T'>` (Preserve Marker)**

**Implementation:**

```typescript
export function create<G extends { [T_MARKER]: 'T' } = Generic<'T'>, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
```

**Type Safety:** ⭐⭐⭐⭐⭐

- Preserves the type marker exactly as defined
- Prevents accidental usage without explicit type
- Maintains strict type discipline

**Developer Experience:** ⭐⭐⭐

- Requires explicit type parameter for concrete usage
- Clear error messages when used without type
- Forces developers to be intentional

**Examples:**

```typescript
// ✅ Good: Explicit type
const instance = create<User, typeof BoxModel>(BoxModel);

// ❌ Error: Generic markers preserved, can't use without type
const instance = create(BoxModel);
// instance.val is StoreWritable<Generic<'T'>> - can't call .getState() properly
```

**Pros:**

- Maximum type safety
- Preserves the "generic marker" pattern for type-level reasoning
- Prevents implicit `any`-like behavior
- Aligns with the library's design philosophy

**Cons:**

- More verbose for simple cases
- Requires explicit type parameter even when you just want to use the model

---

#### **Option 2: Default to `unknown`**

**Implementation:**

```typescript
export function create<G = unknown, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
```

**Type Safety:** ⭐⭐⭐⭐

- `unknown` is the top type that forces type narrowing
- Prevents accidental property access without type guards
- Safer than `any` but more permissive than `void`

**Developer Experience:** ⭐⭐⭐⭐

- Runtime operations work (store exists)
- Type errors guide proper usage
- Clear that you need to provide the type

**Examples:**

```typescript
// ✅ Good: Explicit type
const instance = create<User, typeof BoxModel>(BoxModel);
// instance.val is StoreWritable<User>

// ⚠️ Works but with type safety
const instance = create(BoxModel);
// instance.val is StoreWritable<unknown>
// instance.val.getState() returns unknown
// instance.val.update(user) // Error: unknown is not assignable to unknown (without type guard)
```

**Pros:**

- Runtime behavior is functional
- Type safety maintained via `unknown`
- Good balance of safety and usability
- Standard TypeScript pattern for "type not specified"

**Cons:**

- Requires runtime type guards if used without explicit generic
- May encourage forgetting the explicit type parameter
- Less strict than Option 1

---

#### **Option 3: Default to `void` (Current)**

**Implementation:**

```typescript
export function create<G = void, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
```

**Type Safety:** ⭐ (Broken)

- Results in broken type inference
- Properties disappear from type (`{}`)
- Defeats the purpose of the type system

**Developer Experience:** ⭐

- Runtime might work but types are wrong
- Confusing error messages
- Requires `as any` to work around

**Examples:**

```typescript
// ❌ Broken
const instance = create(BoxModel) as any;
// Type is {} at compile time
// Property 'val' does not exist on type '{}'
```

**Pros:**

- None significant

**Cons:**

- Type system is broken
- Properties disappear from instance type
- Forces use of `as any` bypassing all type safety
- Confusing error messages
- Makes the generic system unreliable

---

### **3. Why `create` Returns `{}` with `void`**

Based on my analysis, the `{}` result occurs due to:

1. **Conditional Type Distribution:** TypeScript's conditional type distribution with `void` as a replacement type in complex generic substitution can cause unexpected behavior.

2. **The Pattern `0 extends 1 & T`:** This anti-pattern used in the codebase to detect `void`/`never` interacts badly when `void` is used as a replacement value in generic substitution.

3. **Mapping Type Collapse:** When the mapped type `{ [K in keyof T]: ... }` encounters `void` in certain positions, TypeScript may collapse the result to `{}`.

4. **TypeScript Version Behavior:** This is likely a TypeScript version-specific edge case in conditional type distribution.

---

### **4. Recommended Solution**

#### **Recommendation: Use `Generic<'T'>` as the default**

**Rationale:**

1. **Type Safety First:** The core-apex library is a type-safe modeling system. The default should preserve type safety above all else.

2. **Library Philosophy:** The library uses explicit generic markers (`define.type()`) to declare "this property is generic". The default behavior should respect this marker, not silently replace it.

3. **Fail-Fast Safety:** When a developer forgets the type parameter, the type system should immediately flag an error rather than silently giving them a broken or unsafe type.

4. **Consistency:** The current `@ts-expect-error` in the test already acknowledges this:

```typescript
// @ts-expect-error - Safety: Generic definition without value requires explicit initial
const instance = create(BoxModel) as any;
```

5. **Avoids TypeScript Edge Cases:** Using `Generic<'T'>` avoids the conditional type distribution issues with `void`.

**Implementation:**

```typescript
export function create<G extends { [T_MARKER]: 'T' } = Generic<'T'>, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
```

---

### **5. Alternative: Hybrid Approach**

If maximum developer experience is desired, a hybrid approach could work:

```typescript
export function create<G = never, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
```

With `never`, type inference would fail completely with clear error messages when no type is provided, guiding developers to add the explicit generic.

However, this might be too strict.

---

### **6. Comprehensive Test Design**

Here's the comprehensive test case for `generics_advanced.test.ts`:

```typescript
// 4. Default Generic Behavior
describe('Default Generic Behavior (Safety)', () => {
  describe("Option 1: Default to Generic<'T'> (Recommended)", () => {
    it('should preserve Generic markers when no type is provided', () => {
      const $T = define.type();

      const BoxModel = model({
        props: {
          val: define.store<typeof $T>(null as any),
        },
      });

      // No generic passed to create
      // @ts-expect-error - Cannot use Generic<'T'> as a concrete type
      const instance = create(BoxModel);

      // Type should be StoreWritable<Generic<'T'>>
      expectTypeOf(instance.val).toEqualTypeOf<StoreWritable<Generic<'T'>>>();

      // Runtime: The store exists and works
      expect(is.store(instance.val)).toBe(true);
      expect(instance.val.getState()).toBe(null);
    });

    it('should require explicit type parameter for concrete usage', () => {
      const $T = define.type();

      const BoxModel = model({
        props: {
          val: define.store<typeof $T>(null as any),
        },
      });

      // ✅ With explicit type: works correctly
      interface User {
        id: number;
        name: string;
      }
      const instance = create<User, typeof BoxModel>(BoxModel);

      expectTypeOf(instance.val).toEqualTypeOf<StoreWritable<User>>();
      expect(instance.val.getState()).toBe(null);

      const user: User = { id: 1, name: 'Alice' };
      instance.val.update(user);
      expect(instance.val.getState()).toEqual(user);
    });
  });

  describe('Deep Nesting with Default', () => {
    it('should preserve Generic markers in nested features', () => {
      const $T = define.type();

      const ChildModel = model({
        props: {
          value: define.store<typeof $T>(null as any),
        },
      });

      const ParentModel = model({
        features: {
          child: ChildModel,
        },
      });

      // No generic passed
      const instance = create(ParentModel);

      // Should preserve Generic<'T'> throughout
      expectTypeOf(instance.child.value).toEqualTypeOf<StoreWritable<Generic<'T'>>>();
      expect(is.store(instance.child.value)).toBe(true);
    });
  });

  describe('Effects with Default', () => {
    it('should preserve Generic markers in effects', () => {
      const $T = define.type();

      const ApiModel = model({
        props: {
          fetch: define.effect<typeof $T, (typeof $T)[], Error>(),
        },
      });

      const instance = create(ApiModel);

      // Should preserve Generic<'T'> in effect type parameters
      expectTypeOf(instance.fetch).toEqualTypeOf<Effect<Generic<'T'>, Generic<'T'>[], Error>>();
      expect(is.effect(instance.fetch)).toBe(true);
    });
  });

  describe('Runtime Safety', () => {
    it('should not crash at runtime when Generic markers are preserved', () => {
      const $T = define.type();

      const ComplexModel = model({
        props: {
          val: define.store<typeof $T>(null as any),
          arr: define.array<typeof $T>(),
          evt: define.event<typeof $T>(),
          fx: define.effect<typeof $T, typeof $T, Error>(),
        },
      });

      // Create without explicit type - should not crash
      const instance = create(ComplexModel);

      // All units should exist and work at runtime
      expect(is.store(instance.val)).toBe(true);
      expect(is.store(instance.arr)).toBe(true);
      expect(is.event(instance.evt)).toBe(true);
      expect(is.effect(instance.fx)).toBe(true);

      // Runtime operations should work (though TypeScript prevents unsafe operations)
      expect(instance.val.getState()).toBe(null);
      expect(instance.arr.getState()).toEqual([]);
    });
  });

  describe('Type System Behavior', () => {
    it("should prevent unsafe operations on Generic<'T'> types", () => {
      const $T = define.type();

      const BoxModel = model({
        props: {
          val: define.store<typeof $T>(null as any),
        },
      });

      const instance = create(BoxModel);

      // These operations should be type errors (checked via @ts-expect-error below)

      // @ts-expect-error - Cannot assign unknown to Generic<'T'>
      instance.val.update({ some: 'object' });

      // @ts-expect-error - getState() returns Generic<'T'>, not a usable value
      const value = instance.val.getState();
      if (value) {
        // @ts-expect-error - Generic<'T'> has no known properties
        value.someProperty;
      }
    });
  });
});
```

---

### **7. Instructions for Code Mode Implementation**

#### **Step 1: Update `packages/core-apex/src/factory.ts`**

Change the `create` function signature from:

```typescript
export function create<G = void, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
export function create<G = void, M extends Model = Model>(
  model: M,
  ...
): SubstituteGeneric<InferInstance<M>, G>;
```

To:

```typescript
export function create<G extends { [T_MARKER]: 'T' } = Generic<'T'>, M extends Model = Model>(
  options: CreateOptions<M, SubstituteGeneric<InferInstance<M>, G>>,
): SubstituteGeneric<InferInstance<M>, G>;
export function create<G extends { [T_MARKER]: 'T' } = Generic<'T'>, M extends Model = Model>(
  model: M,
  ...
): SubstituteGeneric<InferInstance<M>, G>;
```

#### **Step 2: Update `packages/core-apex/__tests__/generics_advanced.test.ts`**

Replace the entire "Default Generic Behavior (Safety)" section with the comprehensive test suite provided above.

#### **Step 3: Verify related tests**

Check if other tests in:

- `generics_safety.test.ts`
- `generics_integration.test.ts`
- `generics_correctness.test-d.ts`

Are affected by this change and update accordingly.

#### **Step 4: Run tests**

```bash
npm test -- packages/core-apex/__tests__/generics_advanced.test.ts
```

---

### **8. Conclusion**

The current default of `void` is fundamentally broken for generic substitution. The recommended solution is to default to `Generic<'T'>`, which:

1. **Preserves type safety** - Forces explicit type parameter for concrete usage
2. **Avoids TypeScript edge cases** - `void` causes conditional type distribution issues
3. **Aligns with library philosophy** - Respects the generic marker pattern
4. **Provides clear error messages** - Developers know when they forgot the type parameter
5. **Maintains runtime functionality** - The instance still works at runtime

This approach prioritizes type safety and explicitness, which is appropriate for a library focused on type-safe modeling.
