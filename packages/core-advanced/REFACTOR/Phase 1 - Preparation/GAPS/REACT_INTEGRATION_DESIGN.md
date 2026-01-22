# React Integration Strategy for Gap 7 (Harvard Unification Plan)

## Executive Summary

This document outlines the strategy for integrating React hooks with the new **Accessor API** introduced by the Harvard Architecture Unification Plan (Phase 3, Section 2). The `create()` function returns generated **Accessor Classes** that wrap flat memory arrays with getters/setters.

**Strategy**: **Accessor Class Pattern** - Focus exclusively on the new Accessor Class pattern for React integration. All hooks and utilities are designed to work directly with generated Accessor instances and leverage fine-grained memory updates.

---

## 1. Analysis of Accessor Implementation

### 1.1 Accessor Class Generation

Location: [`packages/core-advanced/src/model.ts`](../../core-advanced/src/model.ts)

```typescript
function generateAccessorClass(desc: Omit<ModelDescriptor, 'AccessorClass'>) {
  class GeneratedModel {
    memory: unknown[];
    baseOffset: number;
    _facets: Record<string, unknown> = {};

    constructor(memory: unknown[], baseOffset = 0) {
      this.memory = memory;
      this.baseOffset = baseOffset;
    }
  }

  // Schema fields (Stores, Events, Refs)
  for (const [key, field] of Object.entries(desc.schema)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return this.memory[this.baseOffset + field.offset];
      },
      enumerable: true,
    });
  }

  // Facets (lazy-created, cached)
  for (const [key, facet] of Object.entries(desc.facets)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        if (!this._facets[key]) {
          this._facets[key] = new facet.descriptor.AccessorClass(this.memory, this.baseOffset + facet.offset);
        }
        return this._facets[key];
      },
      enumerable: false,
    });
  }

  return GeneratedModel as unknown as new (memory: unknown[], baseOffset?: number) => unknown;
}
```

**Key Characteristics**:

- **Getter-based access**: Properties are accessed via getters that read from `memory[offset]`
- **Direct Store reference**: Schema field getters return actual Effector Store/Event objects from memory
- **Lazy facet creation**: Facets are created on first access and cached in `_facets` map
- **Stable facet identity**: Multiple accesses to the same facet return the **same cached instance**

### 1.2 Fine-Grained Updates

Location: [`packages/core-advanced/src/instance.ts`](../../core-advanced/src/instance.ts)

```typescript
// Event emitted when any memory slot changes
const $$updates = createEvent<number>();
```

The Accessor pattern supports fine-grained subscriptions through the `$$updates` event, which emits the offset of changed memory slots.

---

## 2. Review of React Integration Gaps

### Gap #1: Transition to Accessor Class

**Problem**: Transitioning components to use Accessor Class instances instead of Proxy-based state.

**Impact**:

- Components must be updated to use direct property access
- Hooks must be replaced with Accessor-native versions
- Type definitions must reflect the new Accessor interface

### Gap #2: Direct Property Access

**Problem**: New Accessors return direct Stores. Existing hooks like `useLens` are redundant and should be replaced with simpler `useModel` or optimized `useAccessor` hooks.

### Gap #3: Fine-Grained Subscription Implementation

**Problem**: To reach peak performance, hooks must utilize the `$$updates` event for offset-based updates.

---

## 3. Design Solutions

### Solution #1: Accessor Utilities

Create utility functions to identify Accessor instances.

```typescript
// packages/react/src/utils.ts

/**
 * Check if value is an AccessorClass instance
 */
export function isAccessor(val: unknown): val is { memory: unknown[]; baseOffset: number } {
  return !!val && typeof val === 'object' && 'memory' in val && 'baseOffset' in val;
}

/**
 * Check if value is an Effector Store/Event
 */
export function isUnit(val: unknown): boolean {
  return is.store(val) || is.event(val);
}
```

### Solution #2: Accessor Property Hook (`useModel`)

Create a hook for subscribing to properties exposed by Accessor instances.

```typescript
// packages/react/src/useModel.ts

import { useMemo, useRef } from 'react';
import { useUnit } from 'effector-react';
import { isAccessor, isUnit } from './utils';

/**
 * Hook for subscribing to model properties (Stores/Events)
 *
 * @param value - The model property to subscribe to
 * @param fallback - Fallback value
 * @returns Current value of the property
 */
export function useModel<T>(value: unknown | Store<T> | Event<T>, fallback: T): T {
  const storeRef = useRef<Store<T> | null>(null);
  const accessorRef = useRef<{ memory: unknown[]; baseOffset: number } | null>(null);

  const $store = useMemo(() => {
    // Case 1: Direct Store/Event
    if (isUnit(value)) {
      return value as Store<T>;
    }

    // Case 2: Accessor Class instance property
    if (isAccessor(value)) {
      const accessor = value as { memory: unknown[]; baseOffset: number };

      if (accessorRef.current && accessorRef.current.memory === accessor.memory && accessorRef.current.baseOffset === accessor.baseOffset) {
        return storeRef.current!;
      }

      if (is.store(value as any)) {
        accessorRef.current = accessor;
        storeRef.current = value as Store<T>;
        return storeRef.current;
      }
    }

    return createStore(fallback);
  }, [value, fallback]);

  return useUnit($store);
}
```

### Solution #3: Fine-Grained Subscription Hook (`useAccessor`)

Create a hook specifically for Accessor pattern that leverages `$$updates` for optimal performance.

```typescript
// packages/react/src/useAccessor.ts

/**
 * Optimized hook for Accessor pattern with fine-grained subscriptions
 * Leverages $$updates event for offset-based subscriptions
 */
export function useAccessor<T>(accessor: { memory: unknown[]; baseOffset: number; descriptor?: any; $$updates?: Event<number> }, path: string[], fallback: T): T {
  // Implementation uses calculation of offset and direct memory read
  // with subscription to $$updates filtered by offset
}
```

### Solution #4: Facet Access Hook (`useFacet`)

Specialized hook for accessing facets while maintaining referential stability.

```typescript
// packages/react/src/useFacet.ts

export function useFacet<T>(instance: { memory: unknown[]; baseOffset: number }, facetName: string): T {
  return useMemo(() => (instance as any)[facetName] as T, [instance, facetName]);
}
```

---

## 4. Component Examples with Accessor API

### Replacement Pattern

```typescript
// Legacy (Proxy-based) - TO BE REMOVED
const name = useLens(item.facets.product.$name, '');

// Replacement (Accessor-based)
const name = useModel(instance.facets.product.$name, '');
```

### Optimized Usage

```typescript
import { useAccessor } from '@effector-model/react';

export const ProductPrice = ({ instance }: { instance: any }) => {
  // Optimized subscription using offset-based updates
  const price = useAccessor(
    instance,
    ['facets', 'product', '$price'],
    0
  );

  return <span>${price}</span>;
};
```

---

## 5. Implementation Roadmap

### Phase 1: Foundation

- [ ] Implement `useModel` hook
- [ ] Implement Accessor detection utilities

### Phase 2: Optimization

- [ ] Implement `useAccessor` with fine-grained subscriptions
- [ ] Implement `useFacet` specialized hook

### Phase 3: Integration

- [ ] Update packages/react exports to favor new hooks
- [ ] Remove legacy compatibility layers

---

## 6. Summary

The React integration strategy is moving to a **full replacement** of the Proxy/Lens pattern. The new Accessor-native hooks provide:

1. **Direct Access**: No Proxy overhead.
2. **Superior Performance**: Fine-grained subscriptions via memory offsets.
3. **Type Safety**: Better alignment with HKT-based model definitions.
