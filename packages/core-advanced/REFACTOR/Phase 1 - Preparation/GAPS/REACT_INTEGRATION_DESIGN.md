# React Integration Strategy for Gap 7 (Harvard Unification Plan)

## Executive Summary

This document outlines the strategy for integrating React hooks with the new **Accessor API** introduced by the Harvard Architecture Unification Plan (Phase 3, Section 2). The `create()` function now returns generated **Accessor Classes** that wrap flat memory arrays with getters/setters. This design aims to ensure `packages/react` hooks continue to work correctly while providing an optimized, type-safe API for consuming models in React components.

**Strategy**: **Hybrid Approach** - Support both the existing Proxy-based keyval pattern (for backward compatibility) and the new Accessor Class pattern (for future code), with adapters and utilities for conversion between the two.

---

## 1. Analysis of Existing Accessor Implementation

### 1.1 Accessor Class Generation

Location: [`packages/core-advanced/src/model.ts`](../../core-advanced/src/model.ts:296-338)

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

### 1.2 Instance Creation

Location: [`packages/core-advanced/src/instance.ts`](../../core-advanced/src/instance.ts:88-89)

```typescript
// Creates Accessor instance wrapping flat memory array
const instance = new $descriptor.AccessorClass(memory, 0) as any;
```

### 1.3 Fine-Grained Updates

Location: [`packages/core-advanced/src/instance.ts`](../../core-advanced/src/instance.ts:82-83)

```typescript
// Event emitted when any memory slot changes
const $$updates = createEvent<number>();
```

The Accessor pattern supports fine-grained subscriptions through the `$$updates` event, which emits the offset of changed memory slots.

---

## 2. Review of Current React Hooks

### 2.1 Existing Hooks (packages/react/src/index.tsx)

| Hook                                                | Purpose                             | Current Implementation                                   |
| --------------------------------------------------- | ----------------------------------- | -------------------------------------------------------- |
| [`useUnit`](../../react/src/index.tsx:15)           | Subscribe to Effector stores/events | Delegates to `effector-react`'s `useUnit`                |
| [`useEntityItem`](../../react/src/index.tsx:196)    | Get item from keyval by ID          | Uses `useStoreMap` on keyval stores                      |
| [`useEntityList`](../../react/src/index.tsx:226)    | Iterate over keyval items           | Uses `useList` with `EntityProvider`                     |
| [`useItemApi`](../../react/src/index.tsx:294)       | Get event handlers for item         | Returns bound events with key parameter                  |
| [`useEditItemField`](../../react/src/index.tsx:323) | Edit specific field of item         | Returns field-specific setters                           |
| [`useEditKeyval`](../../react/src/index.tsx:350)    | Get keyval edit events              | Returns `edit` event                                     |
| `ModelProvider`                                     | Provide model instance to children  | Creates instance with `spawn()` and provides via context |
| `EntityProvider`                                    | Provide keyval context to children  | Sets model and value in stack context                    |

### 2.2 useLens Hook (apps/fast-food/src/view/hooks.ts)

Location: [`apps/fast-food/src/view/hooks.ts`](../../../apps/fast-food/src/view/hooks.ts:6-59)

```typescript
export function useLens<T>(lens: Lens | Store<T> | T, fallback: T): T {
  const storeRef = useRef<Store<T> | null>(null);
  const lensRef = useRef<Lens | null>(null);

  const $store = useMemo(() => {
    if (is.store(lens)) return lens as Store<T>;

    if (!isLens(lens)) {
      return createStore(fallback);
    }

    // Memoization logic: check if lens is stable
    const l = lens as Lens;
    const pathStr = l.path?.join('.') || '';
    const lensId = is.store(l.id) ? 'stable' : String(l.id || '');

    if (storeRef.current && lensRef.current && ((lensRef.current as any).path?.join('.') || '') === pathStr && (is.store(lensRef.current.id) ? 'stable' : String(lensRef.current.id || '')) === lensId && (lensRef.current as Lens).state === l.state) {
      return storeRef.current;
    }

    // Create new store from lens
    const s = select(lens).fallback(fallback) as Store<T>;
    storeRef.current = s;
    lensRef.current = l;
    return s;
  }, [lens, fallback]);

  return useUnit($store);
}
```

**Key Characteristics**:

- **Memoization**: Avoids recreating stores when lens hasn't changed
- **Identity check**: Compares `lens.id`, `lens.path`, and `lens.state` for stability
- **Fallback support**: Returns fallback value if lens is invalid

### 2.3 keyval Lens Pattern

Location: [`packages/core-advanced/src/keyval.ts`](../../core-advanced/src/keyval.ts:423-441)

```typescript
// Returns a Proxy that provides lazy access to instance fields
const getItem = (idOrStore: string | Store<string | null> | Event<string> | Event<{ id: string }>) => {
  const key = is.unit(idOrStore) ? idOrStore : String(idOrStore);
  if (proxyCache.has(key)) return proxyCache.get(key); // Cached per ID

  const proxy = createItemProxy($instances, $state, idOrStore, config.model, $activeVariants);
  proxyCache.set(key, proxy);
  return proxy;
};
```

**Key Characteristics**:

- **Proxy-based**: Returns a Proxy object with `get` traps
- **Cached per ID**: Same ID returns same Proxy instance
- **Lazy access**: Properties are accessed via Proxy's `get` handler
- **Lens properties**: Proxy exposes `source`, `state`, `id`, `path` for Lens pattern

### 2.4 Component Usage Pattern

Location: [`apps/fast-food/src/view/ProductScreen.tsx`](../../../apps/fast-food/src/view/ProductScreen.tsx:20-21)

```typescript
// Current pattern: Access facet fields directly
const draftItem = draftModel.getItem('draft');

const name = useLens((draftItem as any).facets.product.$name, '');
const price = useLens((draftItem as any).facets.product.$price, 0);
```

---

## 3. Identified Potential Issues

### Issue #1: Pattern Duality (Accessor Class vs. Proxy)

**Problem**: The Harvard Unification Plan introduces `AccessorClass` instances (via `create()`), while existing keyval implementations return Proxy-based lens objects (via `getItem()`).

**Impact**:

- Components may receive different object types depending on model access pattern
- Existing code assumes Proxy interface (`source`, `state`, `id`, `path`)
- New code using `create()` expects Accessor interface (direct property access)

**Example**:

```typescript
// Old pattern (keyval.getItem())
const item = keyval.getItem('id');
// item is a Proxy with __type: 'lens'

// New pattern (create())
const instance = create(model, config);
// instance is an AccessorClass instance
```

### Issue #2: Direct Property Access vs. Lens API

**Problem**: Current components use direct property access (`item.facets.product.$name`) with `useLens`, which expects a Lens object with `source`, `state`, `id`, and `path` properties.

**Impact**:

- `useLens` may not correctly identify Accessor instances
- Memoization logic in `useLens` may fail for Accessor-based access
- Different access patterns require different integration approaches

**Example**:

```typescript
// Current: Works with Proxy
const item = keyval.getItem('id');
useLens(item.facets.product.$name, fallback);

// New: Accessor returns direct store
const instance = create(model);
const nameStore = instance.facets.product.$name; // This is already a Store!
useLens(nameStore, fallback); // Should use useUnit instead
```

### Issue #3: Facet Identity and Cache

**Problem**: AccessorClass lazy-creates and caches facet instances in `_facets`. While this ensures stable facet identity, the cached instances are per-instance, not per-access.

**Considerations**:

- ✅ **Good**: Facets are cached, so repeated access returns same instance
- ✅ **Good**: This supports referential equality in React
- ⚠️ **Caution**: Different accessor instances have different `_facets` caches

**Impact**: Minimal for single-instance usage, but relevant for keyval patterns that create multiple instances.

### Issue #4: Fine-Grained Subscription Compatibility

**Problem**: Accessor instances expose `$$updates` event for offset-based fine-grained subscriptions. Current `useLens` implementation uses `select()` and `combine()` which may not utilize this optimization.

**Impact**:

- Potential performance regression if not utilizing `$$updates`
- Need to detect and leverage fine-grained subscriptions when available

### Issue #5: Type Safety and Migration

**Problem**: Existing TypeScript types assume Proxy/Lens pattern. New Accessor pattern requires different type definitions.

**Impact**:

- Type assertions (`as any`) currently used in components
- Migration path needs to be type-safe and gradual

---

## 4. Design Solutions

### Solution #1: Pattern Detection Utilities

Create utility functions to detect and distinguish between Accessor and Proxy patterns.

```typescript
// packages/react/src/utils.ts

/**
 * Check if value is an AccessorClass instance
 * AccessorClass has: memory, baseOffset, _facets (internal cache)
 */
export function isAccessor(val: unknown): val is { memory: unknown[]; baseOffset: number } {
  return !!val && typeof val === 'object' && 'memory' in val && 'baseOffset' in val;
}

/**
 * Check if value is a keyval Proxy (Lens)
 * Lens has: __type: 'lens', source, state, id, path
 */
export function isLens(val: unknown): val is Lens {
  if (!val || typeof val !== 'object') return false;
  return (val as { __type: unknown }).__type === 'lens' || (is.store((val as Lens).source) && is.store((val as Lens).id) && Array.isArray((val as Lens).path));
}

/**
 * Check if value is an Effector Store/Event
 */
export function isUnit(val: unknown): boolean {
  return is.store(val) || is.event(val);
}
```

### Solution #2: Unified Subscription Hook (`useModel`)

Create a new hook that works with both Accessor and Lens patterns.

```typescript
// packages/react/src/useModel.ts

import { useMemo, useRef } from 'react';
import { useUnit } from 'effector-react';
import { isAccessor, isLens, isUnit } from './utils';

/**
 * Unified hook for subscribing to model properties
 * Supports: AccessorClass, Lens (Proxy), and direct Store/Event
 *
 * @param value - The model property to subscribe to
 * @param fallback - Fallback value if subscription fails
 * @returns Current value of the property
 */
export function useModel<T>(value: unknown | Store<T> | Event<T>, fallback: T): T {
  const storeRef = useRef<Store<T> | null>(null);
  const accessorRef = useRef<{ memory: unknown[]; baseOffset: number } | null>(null);
  const lensRef = useRef<Lens | null>(null);

  const $store = useMemo(() => {
    // Case 1: Direct Store/Event
    if (isUnit(value)) {
      return value as Store<T>;
    }

    // Case 2: Accessor Class instance
    if (isAccessor(value)) {
      const accessor = value as { memory: unknown[]; baseOffset: number };

      // Check if accessor has stable memory reference
      if (accessorRef.current && accessorRef.current.memory === accessor.memory && accessorRef.current.baseOffset === accessor.baseOffset) {
        return storeRef.current!;
      }

      // Accessor properties are already Stores - return as-is
      // Note: value should be a specific property like instance.facets.product.$name
      // which returns a Store directly via getter
      if (is.store(value as any)) {
        accessorRef.current = accessor;
        storeRef.current = value as Store<T>;
        return storeRef.current;
      }

      return createStore(fallback);
    }

    // Case 3: Lens (keyval Proxy)
    if (isLens(value)) {
      const lens = value as Lens;
      const pathStr = lens.path?.join('.') || '';
      const lensId = is.store(lens.id) ? 'stable' : String(lens.id || '');

      // Memoization: check if lens is stable
      if (storeRef.current && lensRef.current && ((lensRef.current as any).path?.join('.') || '') === pathStr && (is.store(lensRef.current.id) ? 'stable' : String(lensRef.current.id || '')) === lensId && (lensRef.current as Lens).state === lens.state) {
        return storeRef.current;
      }

      // Create store from lens using select()
      // Import select from @effector-model/core-advanced
      const s = select(lens).fallback(fallback) as Store<T>;
      storeRef.current = s;
      lensRef.current = lens;
      accessorRef.current = null;
      return s;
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

import { useEffect, useMemo, useRef } from 'react';
import { useUnit } from 'effector-react';
import { isAccessor } from './utils';

/**
 * Optimized hook for Accessor pattern with fine-grained subscriptions
 * Leverages $$updates event for offset-based subscriptions
 *
 * @param accessor - AccessorClass instance
 * @param path - Property path to subscribe to
 * @param fallback - Fallback value
 * @returns Current value of the property
 */
export function useAccessor<T>(accessor: { memory: unknown[]; baseOffset: number; descriptor?: any; $$updates?: Event<number> }, path: string[], fallback: T): T {
  const valueRef = useRef<T>(fallback);

  // Calculate offset for the path
  const offset = useMemo(() => {
    if (!accessor.descriptor) return -1;
    return calculateOffset(path, accessor.baseOffset, accessor.descriptor);
  }, [accessor, path]);

  // Get initial value from memory
  const initialValue = useMemo(() => {
    if (offset === -1) return fallback;
    const val = accessor.memory[offset];
    return val === undefined || val === null ? fallback : (val as T);
  }, [accessor, offset, fallback]);

  valueRef.current = initialValue;

  // Subscribe to $$updates for fine-grained updates
  const updates = accessor.$$updates;
  if (updates) {
    useUnit(updates);

    useEffect(() => {
      const unsub = updates.watch((changedOffset) => {
        if (changedOffset === offset) {
          const newVal = accessor.memory[offset];
          valueRef.current = newVal === undefined || newVal === null ? fallback : (newVal as T);
          // Force re-render by updating state
          // Note: This requires a React state setter
        }
      });
      return () => unsub();
    }, [updates, accessor, offset, fallback]);
  }

  // For simple implementation, use a local state
  const [, forceUpdate] = useMemo(() => {
    const [, set] = useState({});
    return [_, () => set({})] as const;
  }, []);

  useEffect(() => {
    if (updates) {
      return updates.watch((changedOffset) => {
        if (changedOffset === offset) {
          forceUpdate();
        }
      });
    }
  }, [updates, offset, forceUpdate]);

  return valueRef.current;
}

function calculateOffset(path: string[], baseOffset: number, descriptor: any): number {
  if (!descriptor || descriptor.type !== 'model') return -1;

  let currentOffset = baseOffset;
  let currentDesc = descriptor;

  for (let i = 0; i < path.length; i++) {
    const key = path[i];

    if (key === 'facets' && currentDesc.facets) {
      if (i + 1 < path.length) {
        const facetName = path[i + 1];
        const facetDesc = currentDesc.facets[facetName];
        if (facetDesc) {
          currentOffset += facetDesc.offset;
          currentDesc = facetDesc.descriptor;
          i++; // Skip facetName as we've processed it
          continue;
        }
      }
    }

    if (currentDesc.schema && currentDesc.schema[key]) {
      currentOffset += currentDesc.schema[key].offset;
    } else {
      return -1; // Path not found
    }
  }

  return currentOffset;
}
```

### Solution #4: Enhanced `useLens` with Accessor Support

Update existing `useLens` hook to handle Accessor pattern.

```typescript
// packages/react/src/useLens.ts (enhanced)

import { useMemo, useRef } from 'react';
import { useUnit } from 'effector-react';
import { select, isLens, isAccessor, isUnit } from '@effector-model/core-advanced';
import { isUnit as isEffectorUnit } from './utils';

export function useLens<T>(lens: Lens | Store<T> | T | { memory: unknown[]; baseOffset: number }, fallback: T): T {
  const storeRef = useRef<Store<T> | null>(null);
  const lensRef = useRef<Lens | null>(null);
  const accessorRef = useRef<{ memory: unknown[]; baseOffset: number } | null>(null);

  const $store = useMemo(() => {
    // Case 1: Direct Store/Event
    if (isEffectorUnit(lens)) {
      return lens as Store<T>;
    }

    // Case 2: Accessor Class (NEW)
    if (isAccessor(lens)) {
      const accessor = lens as { memory: unknown[]; baseOffset: number };

      // Check stability via memory and baseOffset reference
      if (accessorRef.current && accessorRef.current.memory === accessor.memory && accessorRef.current.baseOffset === accessor.baseOffset) {
        return storeRef.current!;
      }

      // Accessor properties are already Stores/Events
      // We can use them directly with useUnit
      if (isUnit(lens as any)) {
        accessorRef.current = accessor;
        storeRef.current = lens as Store<T>;
        return storeRef.current;
      }

      return createStore(fallback);
    }

    // Case 3: Lens (EXISTING)
    if (isLens(lens)) {
      const l = lens as Lens;
      const pathStr = l.path?.join('.') || '';
      const lensId = is.store(l.id) ? 'stable' : String(l.id || '');

      // Existing memoization logic
      if (storeRef.current && lensRef.current && ((lensRef.current as any).path?.join('.') || '') === pathStr && (is.store(lensRef.current.id) ? 'stable' : String(lensRef.current.id || '')) === lensId && (lensRef.current as Lens).state === l.state) {
        return storeRef.current;
      }

      // Create store from lens
      const s = select(l).fallback(fallback) as Store<T>;
      storeRef.current = s;
      lensRef.current = l;
      accessorRef.current = null;
      return s;
    }

    return createStore(fallback);
  }, [lens, fallback]);

  return useUnit($store);
}
```

### Solution #5: Accessor to Lens Adapter

Provide utility to convert Accessor instances to Lens for compatibility with existing code.

```typescript
// packages/react/src/adapters.ts

import { Lens } from '@effector-model/core-advanced';
import { isAccessor } from './utils';

/**
 * Convert Accessor instance to Lens for compatibility
 *
 * @param accessor - AccessorClass instance
 * @param path - Property path (e.g., ['facets', 'product', '$name'])
 * @returns Lens object compatible with useLens
 */
export function accessorToLens(accessor: { memory: unknown[]; baseOffset: number; descriptor?: any; $$updates?: Event<number> }, path: string[]): Lens {
  return {
    __type: 'lens',
    source: createStore({}), // Source is the instances map (would need context)
    state: createStore({}), // State is the instances state (would need context)
    id: createStore('accessor'),
    path,
    fallbackValue: undefined,
    memory: accessor.memory,
    baseOffset: accessor.baseOffset,
    descriptor: accessor.descriptor,
    $$updates: accessor.$$updates,
  };
}

/**
 * Create a Lens from an Accessor property
 *
 * @param property - The property from Accessor (should be a Store/Event)
 * @returns Lens wrapping the property
 */
export function accessorPropertyToLens<T>(property: Store<T> | Event<T> | unknown): Lens {
  return {
    __type: 'lens',
    source: is.store(property) ? (property as Store<T>) : createStore({}),
    state: createStore({}),
    id: is.store(property) ? property : createStore(''),
    path: [],
    fallbackValue: is.store(property) ? (property as Store<T>).getState() : undefined,
  };
}
```

### Solution #6: Enhanced keyval.getItem with Accessor Detection

Update keyval's `getItem` to detect and handle Accessor instances.

```typescript
// packages/core-advanced/src/keyval.ts (enhanced getItem)

import { isAccessor } from '@effector-model/react';

const getItem = (idOrStore: string | Store<string | null> | Event<string> | Event<{ id: string }>) => {
  const key = is.unit(idOrStore) ? idOrStore : String(idOrStore);
  if (proxyCache.has(key)) return proxyCache.get(key);

  // Check if instances contain Accessor instead of old-style instances
  const instances = $instances.getState();
  const id = typeof key === 'string' ? key : key.getState();
  const instance = instances[id!];

  // If instance is an Accessor, return a lightweight wrapper
  if (instance && isAccessor(instance)) {
    return createAccessorWrapper(instance, id!, $instances, $state, config.model);
  }

  // Default: create Proxy
  const proxy = createItemProxy($instances, $state, idOrStore, config.model, $activeVariants);
  proxyCache.set(key, proxy);
  return proxy;
};

/**
 * Create a Proxy-compatible wrapper for Accessor instances
 * This maintains backward compatibility with existing code
 */
function createAccessorWrapper(accessor: { memory: unknown[]; baseOffset: number; descriptor?: any; $$updates?: Event<number> }, id: string, $instances: Store<Record<string, unknown>>, $state: Store<Record<string, unknown>>, modelDef: any) {
  return new Proxy(
    {},
    {
      get: (target, prop) => {
        if (prop === '__type') return 'lens';
        if (prop === 'source') return $instances;
        if (prop === 'state') return $state;
        if (prop === 'id') return createStore(id);
        if (prop === 'path') return [];
        if (prop === 'memory') return accessor.memory;
        if (prop === 'baseOffset') return accessor.baseOffset;
        if (prop === 'descriptor') return accessor.descriptor;
        if (prop === '$$updates') return accessor.$$updates;

        // Return direct property from accessor
        return (accessor as any)[prop];
      },
    },
  );
}
```

---

## 5. Component Examples with New Accessor API

### Example 1: Basic Store Subscription

```typescript
import { useModel } from '@effector-model/react';

export const ProductName = ({ instance }: { instance: any }) => {
  // Direct property access - returns Store<string>
  const nameStore = instance.facets.product.$name;

  // Use unified hook - works with both Accessor and Lens
  const name = useModel(nameStore, '');

  return <h1>{name}</h1>;
};
```

### Example 2: Fine-Grained Accessor Subscription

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

### Example 3: Event Handler Binding

```typescript
import { useUnit } from '@effector-model/react';

export const QuantitySelector = ({ instance }: { instance: any }) => {
  // Accessor returns direct events
  const { increment, decrement } = useUnit({
    increment: instance.facets.product.increment,
    decrement: instance.facets.product.decrement,
  });

  return (
    <div>
      <button onClick={decrement}>-</button>
      <button onClick={increment}>+</button>
    </div>
  );
};
```

### Example 4: Backward Compatible with keyval

```typescript
import { useLens } from '@effector-model/react';
import { useModel } from '@effector-model/react';

export const ProductScreen = ({ itemOrInstance }: { itemOrInstance: any }) => {
  // Detect pattern and use appropriate hook
  const isKeyvalItem = (itemOrInstance as any).__type === 'lens';

  if (isKeyvalItem) {
    // Use existing useLens for Proxy pattern
    const name = useLens((itemOrInstance as any).facets.product.$name, '');
    const price = useLens((itemOrInstance as any).facets.product.$price, 0);

    return <div>{name}: ${price}</div>;
  }

  // Use new useModel for Accessor pattern
  const name = useModel(itemOrInstance.facets.product.$name, '');
  const price = useModel(itemOrInstance.facets.product.$price, 0);

  return <div>{name}: ${price}</div>;
};
```

### Example 5: Facet Access with Specialized Hook

```typescript
import { useFacet } from '@effector-model/react';

export const ProductDetails = ({ instance }: { instance: any }) => {
  // Use specialized hook for facet access
  const productFacet = useFacet(instance, 'product');

  const name = useModel(productFacet.$name, '');
  const price = useModel(productFacet.$price, 0);
  const quantity = useModel(productFacet.$quantity, 1);

  return (
    <div>
      <h2>{name}</h2>
      <p>Price: ${price}</p>
      <p>Quantity: {quantity}</p>
    </div>
  );
};
```

### Example 6: Nested Path Access

```typescript
import { useAccessor } from '@effector-model/react';

export const IngredientItem = ({ instance }: { instance: any }) => {
  // Access nested facet field
  const selectedExtras = useAccessor(
    instance,
    ['facets', 'ingredients', '$selectedExtras'],
    {}
  );

  return (
    <div>
      {Object.entries(selectedExtras).map(([id, selected]) => (
        <label key={id}>
          <input type="checkbox" checked={selected} />
          {id}
        </label>
      ))}
    </div>
  );
};
```

---

## 6. Necessary Changes to packages/react

### 6.1 New Files

| File                                | Purpose                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| `packages/react/src/utils.ts`       | Pattern detection utilities (`isAccessor`, `isLens`, `isUnit`) |
| `packages/react/src/useModel.ts`    | Unified subscription hook for all patterns                     |
| `packages/react/src/useAccessor.ts` | Optimized hook for Accessor with fine-grained subscriptions    |
| `packages/react/src/useFacet.ts`    | Specialized hook for facet access                              |
| `packages/react/src/adapters.ts`    | Conversion utilities (Accessor ↔ Lens)                         |

### 6.2 Modified Files

| File                                   | Changes                                                 |
| -------------------------------------- | ------------------------------------------------------- |
| `packages/react/src/index.tsx`         | Export new hooks, re-export enhanced `useLens`          |
| `packages/core-advanced/src/keyval.ts` | Enhance `getItem` to detect and wrap Accessor instances |

### 6.3 Updated Exports

```typescript
// packages/react/src/index.tsx

export * from '@effector-model/core-advanced/lens';

// Existing hooks
export { useEntityItem, useEntityList, useItemApi, useEditItemField, useEditKeyval, ModelProvider, EntityProvider } from './hooks';

// New hooks
export { useModel } from './useModel';
export { useAccessor } from './useAccessor';
export { useFacet } from './useFacet';

// Utilities
export { isAccessor, isLens, isUnit } from './utils';
export { accessorToLens, accessorPropertyToLens } from './adapters';

// Enhanced useLens (updated for Accessor support)
export { useLens } from './useLens';
```

---

## 7. Testing Strategy

### 7.1 Unit Tests

```typescript
// packages/react/src/__tests__/utils.test.ts
describe('Pattern Detection Utils', () => {
  it('should detect Accessor instances', () => {
    const accessor = createAccessorInstance();
    expect(isAccessor(accessor)).toBe(true);
    expect(isLens(accessor)).toBe(false);
  });

  it('should detect Lens (Proxy) instances', () => {
    const lens = keyval.getItem('test-id');
    expect(isLens(lens)).toBe(true);
    expect(isAccessor(lens)).toBe(false);
  });
});

// packages/react/src/__tests__/useModel.test.tsx
describe('useModel', () => {
  it('should subscribe to Accessor properties', () => {
    const instance = create(model, config);
    const { result } = renderHook(() => useModel(instance.facets.product.$name, ''));

    expect(result.current).toBe('Test Product');
  });

  it('should subscribe to Lens properties', () => {
    const lens = keyval.getItem('test-id');
    const { result } = renderHook(() => useModel(lens.facets.product.$name, ''));

    expect(result.current).toBe('Test Product');
  });

  it('should subscribe to direct Stores', () => {
    const $store = createStore('test');
    const { result } = renderHook(() => useModel($store, ''));

    expect(result.current).toBe('test');
  });
});
```

### 7.2 Integration Tests

```typescript
// packages/react/src/__tests__/integration.test.tsx
describe('Accessor + React Integration', () => {
  it('should render components using Accessor pattern', () => {
    const instance = create(productModel, { input: { name: 'Coffee', price: 5 } });

    const { result } = renderHook(() => useModel(instance.facets.product.$name, ''));
    expect(result.current).toBe('Coffee');
  });

  it('should handle facet access correctly', () => {
    const instance = create(productModel, config);

    const { result } = renderHook(() => useFacet(instance, 'product'));
    expect(result).toHaveProperty('$name');
    expect(result).toHaveProperty('$price');
  });

  it('should maintain referential equality', () => {
    const instance = create(productModel, config);

    const { result: result1 } = renderHook(() => instance.facets.product);
    const { result: result2 } = renderHook(() => instance.facets.product);

    // Facets should be cached and return same instance
    expect(result1.current).toBe(result2.current);
  });
});
```

### 7.3 E2E Tests (fast-food app)

```typescript
// apps/fast-food/e2e/accessor-integration.spec.ts
test.describe('Accessor Pattern Integration', () => {
  test('should render product details with Accessor pattern', async ({ page }) => {
    await page.goto('/menu/restaurant-1');
    await page.click('[data-testid="product-card-coffee"]');

    // Verify that useModel hook works
    await expect(page.locator('[data-testid="product-name"]')).toHaveText('Cappuccino');
    await expect(page.locator('[data-testid="product-price"]')).toHaveText('$5.00');
  });

  test('should handle quantity changes with Accessor pattern', async ({ page }) => {
    await page.goto('/product/preview/draft');

    // Increment quantity
    await page.click('[data-testid="quantity-increment"]');
    await expect(page.locator('[data-testid="quantity-value"]')).toHaveText('2');

    // Decrement quantity
    await page.click('[data-testid="quantity-decrement"]');
    await expect(page.locator('[data-testid="quantity-value"]')).toHaveText('1');
  });
});
```

### 7.4 Performance Tests

```typescript
// packages/react/src/__tests__/performance.test.tsx
describe('Performance: Fine-Grained Subscriptions', () => {
  it('should only re-render when specific offset changes', () => {
    const instance = create(model, config);
    const renders = jest.fn();

    const TestComponent = () => {
      renders();
      const value = useAccessor(instance, ['facets', 'product', '$name'], '');
      return <div>{value}</div>;
    };

    const { rerender } = render(<TestComponent />);

    // Update unrelated field - should NOT trigger re-render
    instance.facets.product.$price.setState(100);
    expect(renders).toHaveBeenCalledTimes(1);

    // Update name field - SHOULD trigger re-render
    instance.facets.product.$name.setState('New Name');
    expect(renders).toHaveBeenCalledTimes(2);
  });
});
```

### 7.5 Migration Tests

```typescript
// packages/react/src/__tests__/migration.test.tsx
describe('Migration: Lens to Accessor', () => {
  it('should work with mixed patterns in same app', () => {
    const oldStyle = keyval.getItem('old-id');
    const newStyle = create(model, { input: { id: 'new-id' } });

    const { result: oldResult } = renderHook(() => useModel(oldStyle.facets.product.$name, ''));
    const { result: newResult } = renderHook(() => useModel(newStyle.facets.product.$name, ''));

    expect(oldResult.current).toBe('Product 1');
    expect(newResult.current).toBe('Product 2');
  });
});
```

---

## 8. Migration Guide

### 8.1 For Existing Code

**Step 1**: Update imports to use enhanced `useLens`

```typescript
// Before
import { useLens } from '@effector-model/react';

// After (no change required - useLens now supports Accessor)
import { useLens } from '@effector-model/react';
```

**Step 2**: Test existing components with Accessor pattern

```typescript
// Existing code continues to work
const name = useLens(item.facets.product.$name, '');
```

### 8.2 For New Code

**Option 1**: Use unified `useModel` hook

```typescript
import { useModel } from '@effector-model/react';

const name = useModel(instance.facets.product.$name, '');
const price = useModel(instance.facets.product.$price, 0);
```

**Option 2**: Use optimized `useAccessor` for fine-grained subscriptions

```typescript
import { useAccessor } from '@effector-model/react';

const name = useAccessor(instance, ['facets', 'product', '$name'], '');
const price = useAccessor(instance, ['facets', 'product', '$price'], 0);
```

**Option 3**: Use `useFacet` for facet access

```typescript
import { useFacet } from '@effector-model/react';

const product = useFacet(instance, 'product');
const name = useModel(product.$name, '');
```

### 8.3 Component Migration Pattern

```typescript
// Migrate from direct access to useModel

// Before
export const ProductComponent = ({ item }: { item: any }) => {
  const name = useLens(item.facets.product.$name, '');
  const price = useLens(item.facets.product.$price, 0);

  return <div>{name}: ${price}</div>;
};

// After (Recommended)
export const ProductComponent = ({ instance }: { instance: any }) => {
  const name = useModel(instance.facets.product.$name, '');
  const price = useModel(instance.facets.product.$price, 0);

  return <div>{name}: ${price}</div>;
};

// Alternative (Optimized for Accessor)
export const ProductComponent = ({ instance }: { instance: any }) => {
  const name = useAccessor(instance, ['facets', 'product', '$name'], '');
  const price = useAccessor(instance, ['facets', 'product', '$price'], 0);

  return <div>{name}: ${price}</div>;
};
```

---

## 9. Performance Considerations

### 9.1 Fine-Grained Subscription Benefits

The Accessor pattern with `$$updates` event provides significant performance benefits:

| Aspect                       | Old Pattern (Proxy + select)            | New Pattern (Accessor + $$updates) |
| ---------------------------- | --------------------------------------- | ---------------------------------- |
| **Subscription granularity** | Combines entire state object            | Single memory slot                 |
| **Re-render triggers**       | Any state change affects combined store | Only relevant offset changes       |
| **Memory usage**             | Creates combined stores for each path   | Single store per offset            |
| **Computation overhead**     | O(n) for each path traversal            | O(1) direct memory access          |

### 9.2 Memoization Strategy

The `useModel` hook implements smart memoization:

1. **Accessor detection**: Checks `memory` and `baseOffset` reference equality
2. **Lens detection**: Checks `path`, `id`, and `state` reference equality
3. **Store detection**: Returns as-is if already a Store

This ensures:

- Minimal re-creation of subscription stores
- Stable references across renders
- Efficient re-renders

### 9.3 Facet Cache Optimization

The Accessor's `_facets` cache ensures:

```typescript
// First access - creates facet
const facet1 = instance.facets.product; // Created and cached
const facet2 = instance.facets.product; // Returns cached instance

// Both references are equal
expect(facet1).toBe(facet2); // ✅ true
```

This supports React's referential equality and prevents unnecessary re-renders.

---

## 10. Type Safety

### 10.1 Union Types for Hooks

```typescript
// packages/react/src/types.ts

export type ModelValue<T> =
  | Store<T>
  | Event<T>
  | { memory: unknown[]; baseOffset: number } // Accessor
  | Lens; // Proxy

export type FacetAccessor<M, K extends keyof M> = M[K] extends Facet<infer S> ? ResolveShape<S> : never;
```

### 10.2 Generic Hook Types

```typescript
// packages/react/src/useModel.ts

export function useModel<T>(value: ModelValue<T>, fallback: T): T;
```

### 10.3 Type Guards

```typescript
// packages/react/src/utils.ts

export function isAccessor(val: unknown): val is AccessorInstance {
  return !!val && typeof val === 'object' && 'memory' in val && 'baseOffset' in val;
}
```

---

## 11. Implementation Roadmap

### Phase 1: Foundation (Week 1)

- [ ] Create pattern detection utilities (`utils.ts`)
- [ ] Implement `useModel` unified hook
- [ ] Update `useLens` to handle Accessor pattern

### Phase 2: Optimization (Week 2)

- [ ] Implement `useAccessor` with fine-grained subscriptions
- [ ] Implement `useFacet` specialized hook
- [ ] Create adapter utilities

### Phase 3: Integration (Week 3)

- [ ] Enhance keyval `getItem` for Accessor detection
- [ ] Update packages/react exports
- [ ] Add TypeScript type definitions

### Phase 4: Testing (Week 4)

- [ ] Write unit tests for new hooks
- [ ] Write integration tests
- [ ] Update fast-food app e2e tests

### Phase 5: Documentation (Week 5)

- [ ] Create migration guide
- [ ] Update README with examples
- [ ] Add JSDoc comments to all hooks

---

## 12. Summary and Recommendations

### Key Principles

1. **Backward Compatibility**: Existing code using keyval and `useLens` continues to work
2. **Pattern Detection**: Automatic detection of Accessor vs. Lens vs. Store
3. **Unified API**: Single `useModel` hook works with all patterns
4. **Performance Optimization**: Leverage `$$updates` for fine-grained subscriptions
5. **Type Safety**: Comprehensive TypeScript types for all patterns

### Recommended Migration Path

1. **Short-term**: Use enhanced `useLens` (works with both patterns)
2. **Medium-term**: Adopt `useModel` for new code
3. **Long-term**: Use `useAccessor` for performance-critical components

### Success Criteria

- ✅ All existing React hooks work with Accessor pattern
- ✅ New hooks provide optimized subscriptions
- ✅ Type safety maintained across all patterns
- ✅ Fast-food app e2e tests pass with Accessor
- ✅ Performance regression < 5% compared to keyval
- ✅ Clear migration path for existing code

---

## Appendix: Reference Implementation

### A.1 Complete `useModel` Hook

```typescript
// packages/react/src/useModel.ts (complete implementation)

import { useMemo, useRef } from 'react';
import { useUnit } from 'effector-react';
import { select, isLens as isCoreLens, isUnit as isCoreUnit } from '@effector-model/core-advanced';
import { isAccessor, isLens, isUnit } from './utils';
import { Lens } from '@effector-model/core-advanced';

export function useModel<T>(value: unknown, fallback: T): T {
  const storeRef = useRef<Store<T> | null>(null);
  const accessorRef = useRef<{ memory: unknown[]; baseOffset: number } | null>(null);
  const lensRef = useRef<Lens | null>(null);

  const $store = useMemo(() => {
    // Case 1: Direct Effector Unit
    if (isUnit(value)) {
      return value as Store<T>;
    }

    // Case 2: Accessor Class
    if (isAccessor(value)) {
      const accessor = value as { memory: unknown[]; baseOffset: number };

      // Check stability via memory and baseOffset reference
      if (accessorRef.current && accessorRef.current.memory === accessor.memory && accessorRef.current.baseOffset === accessor.baseOffset) {
        return storeRef.current!;
      }

      // Accessor properties are already Stores/Events
      if (isCoreUnit(value as any)) {
        accessorRef.current = accessor;
        storeRef.current = value as Store<T>;
        return storeRef.current;
      }

      return createStore(fallback);
    }

    // Case 3: Lens (keyval Proxy)
    if (isLens(value)) {
      const lens = value as Lens;
      const pathStr = lens.path?.join('.') || '';
      const lensId = is.store(lens.id) ? 'stable' : String(lens.id || '');

      if (storeRef.current && lensRef.current && ((lensRef.current as any).path?.join('.') || '') === pathStr && (is.store(lensRef.current.id) ? 'stable' : String(lensRef.current.id || '')) === lensId && (lensRef.current as Lens).state === lens.state) {
        return storeRef.current;
      }

      const s = select(lens).fallback(fallback) as Store<T>;
      storeRef.current = s;
      lensRef.current = lens;
      accessorRef.current = null;
      return s;
    }

    return createStore(fallback);
  }, [value, fallback]);

  return useUnit($store);
}
```

### A.2 Complete `useFacet` Hook

```typescript
// packages/react/src/useFacet.ts (complete implementation)

import { useMemo } from 'react';
import { useModel } from './useModel';
import { isAccessor } from './utils';

export function useFacet<T>(instance: { memory: unknown[]; baseOffset: number }, facetName: string): T {
  const facet = useMemo(() => {
    // Accessor facets are lazy-created via property access
    // We return the property access pattern
    return (instance as any)[facetName] as T;
  }, [instance, facetName]);

  return facet;
}
```

---

**Document Version**: 1.0  
**Last Updated**: 2025-01-22  
**Status**: Design Phase - Pending Implementation Review
