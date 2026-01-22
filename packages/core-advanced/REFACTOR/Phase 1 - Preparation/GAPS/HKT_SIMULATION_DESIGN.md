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
3. **Universal `props/units` Support** - Optimized for the new API style across all collection types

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

The current `keyval` implementation lacks support for the new `props/units` structure in generic factories.

**Problems:**

1. **Type Erasure:** When `M` is inferred, the specific variant structure of `Union<Products>` is lost
2. **API Incompatibility:** The new API's `props`/`units` structure is not represented
3. **No Generic Factories:** Cannot create reusable collection types like `List<T>` where `T` is any model

---

## 3. The `this`-Deferral Technique

### 3.1 Core Concept

The `this`-deferral technique exploits TypeScript's delayed resolution of `this` in interfaces to carry generic type information through intermediate type constructors.

### 3.2 Adaptation for Effector Models

We adapt this technique for our specific needs:

```typescript
interface ModelBox<Params, Units, Result> {
  readonly _URI: unique symbol;
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;
}
```

---

## 4. ModelBox Interface Design

### 4.1 Primary Box Interface

```typescript
declare const _modelBoxURI: unique symbol;

export interface ModelBox<Props extends Record<string, Definition> = {}, Units extends Record<string, Model<any, any, any>> = {}, Result extends Record<string, unknown> = {}> {
  readonly [_modelBoxURI]: unique symbol;
  readonly _config: this extends ModelBox<infer P, infer U, infer R> ? { props?: P; units?: U; impl?: R } : never;
  readonly model: Model<Props, Units, Result>;
  readonly _input?: this extends ModelBox<infer P, any, any> ? InferConfigInput<P> : never;
}
```

### 4.2 UnionBox Interface

```typescript
declare const _unionBoxURI: unique symbol;

export interface UnionBox<M extends Record<string, Model<any, any, any>>> {
  readonly [_unionBoxURI]: unique symbol;
  readonly type: 'union';
  readonly models: this extends UnionBox<infer U> ? { [K in keyof U]: ModelBox<any, any, any> } : M;
  readonly _input: this extends UnionBox<infer U> ? { [K in keyof U]: InferKeyvalInput<U[K]> }[keyof U] : never;
}
```

---

## 5. Enhanced keyval Type Signatures

### 5.1 Box-Aware Overloads

The `keyval` function accepts boxed models:

```typescript
/**
 * Overload 1: Accept a ModelBox (new API style)
 */
export function keyval<Props extends Record<string, Definition>, Units extends Record<string, Model<any, any, any>>, Result extends Record<string, unknown>>(config: { model: ModelBox<Props, Units, Result> }): KeyvalBoxed<Props, Units, Result>;

/**
 * Overload 2: Accept a UnionBox (polymorphic)
 */
export function keyval<M extends Record<string, Model<any, any, any>>>(config: { model: UnionBox<M> }): KeyvalUnionBoxed<M>;
```

### 5.2 Boxed Keyval Types

```typescript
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

  getItem: (id: string) => AccessorInstance<Model<Props, Units, Result>>;
};
```

---

## 6. Implementation Strategy

### 6.1 Implementation Phases

#### Phase 1: Core Box Types

1. Define `ModelBox` and `UnionBox` interfaces
2. Implement `asBox` and `asUnionBox` utilities

#### Phase 2: keyval Integration

1. Update `packages/core-advanced/src/keyval.ts`
2. Add overloaded signatures supporting boxed types
3. Implement runtime unboxing logic

---

## 7. Runtime Unboxing Logic

```typescript
function unboxModel(boxed: ModelBox<any, any, any>): Model<any, any, any> {
  return boxed.model;
}

function unboxUnion(boxed: UnionBox<any>): Union<any> {
  const models: any = {};
  for (const [key, boxedModel] of Object.entries(boxed.models)) {
    models[key] = unboxModel(boxedModel as ModelBox<any, any, any>);
  }
  return { type: 'union', models };
}
```

---

## 8. Summary

This specification provides a complete design for implementing HKT simulation in `core-advanced`:

1. **`ModelBox` and `UnionBox` interfaces** using `this`-deferral
2. **Boxing utilities** (`asBox`, `asUnionBox`) for type-level wrapping
3. **Enhanced `keyval` signatures** supporting boxed inputs
4. **Optimized for Accessor-native architecture**

The solution enables the desired `keyval<Union<Products>>()` syntax while maintaining full type safety and alignment with the new `props/units` API.
