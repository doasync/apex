# Gap Analysis for Replace Directive (Phase 1)

## Executive Summary

This document performs a gap analysis for the **Replace** directive, where the new `props/units` API and `Accessor Class` pattern fully replace the legacy `input/facets` and Proxy-based implementations. All "Gaps" are defined in terms of what is missing for a complete transition to the new architecture.

---

## 1. Core Model API Replacement

### Gap 1.1: HKT Simulation for `props/units`

The legacy API used structural typing that was difficult to genericize. The new `props/units` API requires a robust HKT (Higher-Kinded Type) simulation to support generic factories (like `keyval<T>`) without losing type safety.

- **Requirement**: Full implementation of `ModelBox` and `UnionBox` patterns.
- **Legacy Status**: Structural types and `input/facets` are to be removed entirely.

### Gap 1.2: Accessor Class Generation

Direct memory access via flat arrays is the core of the new architecture.

- **Requirement**: A compiler/generator that produces class constructors based on model descriptors. These classes must provide direct property access to memory slots.
- **Legacy Status**: Proxy-based `getItem` and structural state objects are to be replaced.

---

## 2. React Integration Replacement

### Gap 2.1: Accessor-Native Hooks

React integration must be rebuilt to favor `Accessor Class` instances over Proxies.

- **Requirement**: Implementation of `useModel`, `useAccessor`, and `useFacet` hooks that operate directly on Accessor instances and leverage `$$updates` for fine-grained subscriptions.
- **Legacy Status**: `useLens` and Proxy-detecting logic are considered legacy and will be phased out.

### Gap 2.2: Fine-Grained Subscription Optimization

The transition from `select()`/`combine()` to offset-based subscriptions is critical for performance.

- **Requirement**: Ensure all React hooks use the `$$updates` event and specific memory offsets.

---

## 3. Compiler & Tooling Gaps

### Gap 3.1: AOT Descriptor Generation

The "Replace" strategy requires that descriptors for the new API are available at runtime without the overhead of the legacy definition logic.

- **Requirement**: Tools to generate optimized descriptors from `props/units` definitions.

### Gap 3.2: Validation & Schema Enforcement

New models require strict enforcement of the `props` vs `units` distinction.

- **Requirement**: Build-time or runtime validation to ensure models conform to the new HKT-compatible structure.

---

## 4. Conclusion

The transition to the new architecture is a **full replacement**. No dual-support or backward compatibility layers will be maintained in the final implementation of Phase 1. All effort is focused on the superior performance and type safety of the `Accessor` and `HKT` patterns.
