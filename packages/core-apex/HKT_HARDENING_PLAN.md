# Architectural Plan: Enterprise HKT Type Hardening

This plan outlines the strategy to harden the Higher-Kinded Type (HKT) implementation in `effector-model`, addressing "Greedy Recursive Mapping," "Mangled Methods," and "Intersection Collapses."

## 1. TypeMapper Utility Architecture
We will extract type resolution into a new module `packages/core-apex/src/mapper.ts` to isolate complexity. The core utility `ApplyReplacement<T, Replacement>` will replace the current `SubstituteGeneric`.

### Core Flow
```mermaid
graph TD
    A[Input Type T] --> B{Is Atomic/Leaf?}
    B -- Yes --> C[Return T as-is]
    B -- No --> D{Is Generic Marker?}
    D -- Yes --> E[Return Replacement]
    D -- No --> F{Is Intersection?}
    F -- Yes --> G[Deconstruct & Merge]
    F -- No --> H{Is BuiltIn Container?}
    H -- Map/Set/Promise --> I[Map Inner Types Only]
    H -- Array/Tuple --> J[Map Member Types]
    H -- No --> K[Iterate Props (Preserve Modifiers)]
```

---

## 2. "Atomic" & "Leaf" Safeguards (Anti-Mangling)
To solve **Mangled Methods** (e.g., `Date.toISOString()` disappearing), we will define strict termination points for recursion.

```typescript
// These types must NEVER be deeply traversed.
// They are opaque values to the type system.
export type BuiltInLeaf =
  | Function
  | Date
  | RegExp
  | Error
  | Uint8Array
  | ArrayBuffer
  | SharedArrayBuffer;

// Logic:
// T extends BuiltInLeaf ? T : ...
```

---

## 3. Container & HKT Support
To solve **Map/Set Instability**, we must generic-replace *only* the content, preserving the container's prototype.

```typescript
// Support for Map, Set, Promise, and extensible HKTs (Result/Option)
type ResolveContainer<T, R, D extends number> = 
  T extends Map<infer K, infer V> ? Map<ApplyReplacement<K, R, D>, ApplyReplacement<V, R, D>> :
  T extends Set<infer U> ? Set<ApplyReplacement<U, R, D>> :
  T extends Promise<infer U> ? Promise<ApplyReplacement<U, R, D>> :
  // Extensibility point for Result/Option in future
  T;
```

---

## 4. Intersection De-construction
To fix **Intersection Collapses** (where `{ meta: string }` evaporates), we must "peel" the intersection.

```typescript
// Deconstructs 'T & U' to apply replacement to each side separately
type ResolveIntersection<T, R, D extends number> =
  T extends infer A & infer B 
    ? ApplyReplacement<A, R, D> & ApplyReplacement<B, R, D> 
    : never; // fallback handled in main type
```

---

## 5. Modifier Preservation (Readonly/Optional)
To satisfy **Enterprise Requirements**, the recursive step for plain objects must strictly preserve modifiers using Homomorphic Mapped Types.

```typescript
type ResolveObject<T, R, D extends number> = {
  // '+readonly' ensures we don't accidentally make things mutable
  // '?' preservation is automatic in homomorphic maps [K in keyof T]
  readonly [K in keyof T]: ApplyReplacement<T[K], R, NextDepth<D>>
};
```

---

## 6. Type-Level Testing Strategy
We will introduce `tsd` (for simpler TS assertions) to `packages/core-apex`.

**Action Items:**
1.  **Install**: `pnpm add -D tsd` in `packages/core-apex`.
2.  **Config**: Create `packages/core-apex/tsd.json` or allow default.
3.  **Suites**: Create `packages/core-apex/__tests__/generics_correctness.test-d.ts`.
4.  **Tests**:
    *   `expectType<Date>(instance.createdAt)` (Must not be `Object`)
    *   `expectType<string>(instance.meta)` (Must preserve intersection props)
    *   `expectError(instance.readonlyProp = 'fail')` (Must preserve strictness)

### Circular Protection
We will implement a `Depth` recursion limit (Max 8) to fail gracefully rather than crashing the TS compiler for circular references.
