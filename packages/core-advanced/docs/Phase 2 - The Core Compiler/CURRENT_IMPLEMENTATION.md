# Baseline Implementation Summary (Refactored)

This document summarizes the core components of the Harvard Architecture as they are being refactored to support the new `props/units` API exclusively.

## 1. `define.ts`

The `define` factory provides the descriptors used to define model `props`.

### Descriptors

- `StoreDef<T>`: Represents a reactive store.
- `EventDef<T>`: Represents a reactive event.
- `ArrayDef<T>`: Represents a reactive array.
- `DefVal<T>`: Represents a constant value.
- `DefDerived<T>`: Represents a computed/injected value.
- `DefEffect<P, D, F>`: Represents a side-effect.

## 2. `model.ts`

The `model` module handles the **Analysis Phase** (module load time).

### `analyzeModel()`

This function performs synchronous static analysis of the `props` and `units` configuration.

- **Input Parsing**: Maps `props` to the internal `schema` with calculated memory offsets.
- **Recursive Flattening**: Recursively analyzes `units`, calculating offsets for nested model memory blocks.
- **Accessor Generation**: Generates a class with prototype getters for O(1) access to memory slots.

## 3. `instance.ts`

The `instance` module handles the **Instantiation Phase** (runtime).

### `create()`

Instantiates a model using the pre-calculated descriptor.

- **Memory Allocation**: Allocates a single flat array based on `descriptor.totalSize`.
- **Hydration**: Fills memory slots with initial values from `props` or overrides.
- **Accessor Creation**: Returns an instance of the pre-generated `AccessorClass`.

## 4. `facet.ts`

Facets provide a way to define structural requirements and shared behavior, now fully integrated into the `units` configuration of the new API.

---

_Note: The legacy `input/facets` configuration is no longer supported in this implementation. All models must transition to the `props/units` structure._
