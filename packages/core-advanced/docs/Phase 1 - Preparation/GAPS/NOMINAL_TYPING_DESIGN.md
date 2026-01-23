# Nominal Typing Design Specification

**Author:** Architect Mode
**Date:** 2025-01-22
**Status:** Design Phase
**Target Package:** `@effector/model` core-advanced
**Related:** Harvard Unification Plan - Phase 2, Gap 2, PAPER.md Section 3.1.2, 5.3

---

## 1. Executive Summary

This specification documents the design for implementing **Nominal Typing** for definition types in the `core-advanced` package. The primary goal is to enforce strict contracts on definitions, preventing structural type equivalence where semantic differences exist.

The solution leverages TypeScript's `unique symbol` feature to create **Explicit Brand Tokens** that are attached to each definition.

### Key Objectives

1. **Prevent structural compatibility** - `Store<PassportID>` and `Store<DatabaseID>` must be incompatible
2. **Explicit contracts** - Developers must explicitly declare brand tokens for each definition
3. **Preserve branding through compilation** - Branding survives from `define` to `ModelDescriptor`
4. **Integrate with HKT simulation** - Work seamlessly with `ModelBox` and `UnionBox` from Gap 1

---

## 2. Proposed Branding Mechanism

### 2.1 Explicit Brand Tokens

We introduce **Explicit Brand Tokens** using TypeScript's `unique symbol`.

```typescript
// Brand tokens are unique symbols
declare const PassportBrand: unique symbol;
declare const DatabaseBrand: unique symbol;
```

### 2.2 Branded Type System

Each definition type (`StoreDef`, `EventDef`, etc.) accepts a generic parameter for the brand token.

```typescript
export type BrandedStoreDef<T, Brand extends unique symbol> = {
  readonly _brand: Brand;
  readonly kind: 'store';
  readonly default: T;
  readonly __type?: T;
};
```

### 2.3 Updated `define` API

The `define` object requires brand tokens as type parameters.

```typescript
export const define = {
  store: <T, Brand extends unique symbol>(val: T): BrandedStoreDef<T, Brand> => ({
    _brand: null as any,
    kind: 'store',
    default: val,
  }),
  // ... other primitives
};
```

---

## 3. Brand Preservation Through Compilation

The `ModelDescriptor` and static analysis logic are updated to capture and preserve these brand tokens, ensuring that the runtime architecture respects the nominal contracts defined at the API level.

---

## 4. Integration with HKT Simulation

Both `ModelBox` and individual definitions use `unique symbol` branding, creating a **consistent nominal type system** across the entire framework.

---

## 5. Summary

This specification provides a complete design for implementing Nominal Typing:

1. **Explicit Brand Tokens** provide nominal type identity.
2. **Branded definition types** enforce semantic contracts.
3. **Updated `define` API** requires explicit brand tokens.
4. **Full Replacement** - Structural typing without brands is no longer supported in the new API.

The solution ensures that `Store<PassportID>` and `Store<DatabaseID>` are incompatible types, preventing semantic errors at compile time.
