# API Contract: Core-Advanced ↔ Fast-Food

## Purpose

This document defines the contract between the reactive kernel (`packages/core-advanced`) and the application layer (`apps/fast-food`). Team Alpha writes it; Team Beta implements it.

## Core API: Lens

### Current Signature

```typescript
export type Lens = {
  __type: 'lens';
  source: Store<Record<string, unknown>>; // The map of instances ($instances)
  state: Store<Record<string, unknown>>; // The map of instance states ($state)
  id: Store<string | null>;
  path: string[];
  fallbackValue?: unknown;
  variantName?: string;
  facetName?: string;

  /**
   * Optional: Event that emits the index of the changed slot
   * Used for fine-grained subscription support
   */
  readonly $$updates?: import('effector').Event<number>;

  /**
   * Optional: Raw memory array for direct offset access
   * Enables O(1) access to memory slots
   */
  readonly memory?: unknown[];

  /**
   * Optional: Base offset for this lens's memory region
   * Used for calculating absolute memory offsets
   */
  readonly baseOffset?: number;

  /**
   * Optional: Model descriptor for offset calculation
   * Required for fine-grained subscription path resolution
   */
  readonly descriptor?: ModelDescriptor;
};

export function toStore(lens: Lens): Store<unknown>;
export function select(lens: Lens): { fallback(value: unknown): Store<unknown> };
```

### Fine-Grained Subscription System

The Lens provides fine-grained subscription capabilities through the `FineGrainedLens` interface:

```typescript
export interface FineGrainedLens extends Lens {
  /**
   * Subscribe to updates at a specific offset in the fixed memory array
   * @param offset - The memory offset to subscribe to
   * @returns A store that updates only when this offset changes
   * 
   * This enables O(1) access patterns where components subscribe only to
   * the specific memory slot they care about, rather than the entire state.
   */
  subscribeToOffset(offset: number): Store<unknown>;

  /**
   * Event that emits the index of the changed slot
   * Required for fine-grained subscription support
   */
  readonly $$updates: import('effector').Event<number>;

  /**
   * Raw memory array for direct offset access
   * Enables constant-time property access without Proxy overhead
   */
  readonly memory: unknown[];

  /**
   * Base offset for this lens's memory region
   * Used to calculate absolute memory offsets for nested properties
   */
  readonly baseOffset: number;

  /**
   * Model descriptor for offset calculation
   * Contains schema information to resolve path to offset mappings
   */
  readonly descriptor: ModelDescriptor;
}
```

#### `toStore()` Automatic Fine-Grained Subscription

The [`toStore()`](packages/core-advanced/src/lens.ts:178) function automatically uses offset-based subscriptions when a lens provides the required properties:

```typescript
function toStore(lens: Lens): Store<unknown> {
  // If lens has $$updates and memory access, use fine-grained subscription
  if (
    lens.$$updates &&
    lens.memory !== undefined &&
    lens.baseOffset !== undefined &&
    lens.path.length > 0
  ) {
    const offset = calculateOffset(lens.path, lens.baseOffset, lens.descriptor);

    if (offset !== null) {
      // Create offset-based subscription
      return createOffsetSubscription(
        lens.$$updates,
        offset,
        lens.memory,
        lens.memory[offset],
      );
    }
  }

  // Fallback to combine-based subscription for backward compatibility
  return combine(lens.state, lens.id, /* ... */);
}
```

**Backward Compatibility**: Lenses without `$$updates`, `memory`, or `baseOffset` automatically fall back to the traditional [`combine`](packages/core-advanced/src/lens.ts:204)-based approach, ensuring existing code continues to work without modification.

## Core API: Model

### Current Signature

```typescript
export interface Model<
  Input,
  Facets,
  Variants,
  FnResult = Record<string, unknown>,
> {
  $descriptor?: ModelDescriptor;
  config: {
    input?: Input;
    extra?: Input;
    facets?: Facets;
    traits?: unknown[];
    variant?: Variants;
    impl?: /* ... */;
    fn?: (input: InferInput<Input>, facets: InferFacets<Facets>) => FnResult;
    init?: (data: unknown) => unknown;
  };
  init: (data: unknown) => unknown;
  _InstanceType: {
    input: InferInput<Input>;
    facets: InferFacets<Facets>;
    activeVariant: Store<string | null>;
    variant: Variants extends { cases: Record<string, unknown> }
      ? {
          [K in keyof Variants['cases']]: {
            enter: Event<void>;
            leave: Event<void>;
          };
        }
      : Record<string, never>;

    /**
     * Event emitted when any memory slot in this model changes
     * Payload is the offset of the changed slot in the fixed memory array
     * 
     * This event enables the fine-grained subscription system by providing
     * precise notification of which memory slot was modified.
     * 
     * @see FineGrainedLens.subscribeToOffset()
     */
    $$updates: Event<number>;

    destroy: () => void;
  } & FnResult;
}
```

### Memory Update Flow

When a store in the model's memory is modified, the [`wrapStoreWithUpdates()`](packages/core-advanced/src/instance.ts:25) helper automatically emits the offset:

```typescript
function wrapStoreWithUpdates<T>(
  store: WritableStore<T>,
  offset: number,
  updatesEvent: EventCallable<number>,
): WritableStore<T> {
  // Sample store changes and emit offset
  sample({
    clock: store,
    filter: () => true,
    fn: () => offset,
    target: updatesEvent,
  });
  return store;
}
```

This ensures that every store change is propagated through the [`$$updates`](packages/core-advanced/src/model.ts:111) event, enabling lenses to subscribe to specific memory offsets.

## Harvard Architecture: Offset-Based Subscriptions

The fine-grained subscription system is built on top of the Harvard Architecture's fixed memory layout. Key benefits:

### O(1) Access Pattern

1. **Fixed Memory Layout**: Each model instance has a pre-calculated memory size with known offsets for each property.

2. **Direct Array Indexing**: Accessing a property is a simple `memory[offset]` operation, with constant time complexity.

3. **Path-to-Offset Resolution**: The [`calculateOffset()`](packages/core-advanced/src/lens.ts:135) function resolves a property path to its memory offset:

```typescript
export function calculateOffset(
  path: string[],
  baseOffset: number,
  descriptor?: ModelDescriptor,
): number | null {
  if (!descriptor || descriptor.type !== 'model') {
    return null;
  }

  let currentOffset = baseOffset;
  let currentDesc = descriptor;

  for (let i = 0; i < path.length; i++) {
    const key = path[i];

    // Handle facets (e.g., ['facets', 'user', 'name'])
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

    // Handle schema fields
    if (currentDesc.schema && currentDesc.schema[key]) {
      const fieldDesc = currentDesc.schema[key];
      currentOffset += fieldDesc.offset;
    } else {
      return null; // Path not found
    }
  }

  return currentOffset;
}
```

### Memory Layout Example

For a model with the following structure:

```typescript
const UserModel = model({
  input: {
    name: store(''),
    email: store(''),
  },
  facets: {
    profile: ProfileModel,
  },
});
```

The memory layout would be:

```
Offset 0: $name (Store<string>)
Offset 1: $email (Store<string>)
Offset 2-4: profile facet (3 slots based on ProfileModel descriptor)
```

When accessing `profile.name`, the offset calculation would be:
- `baseOffset`: 2 (profile facet offset)
- Path: `['name']` → offset + 0 = 2 (name field offset within ProfileModel)
- Final memory offset: `2 + 0 = 2` (within the instance's memory array)

### Fine-Grained Subscription Creation

The [`createOffsetSubscription()`](packages/core-advanced/src/lens.ts:114) function creates a store that updates only when the specific offset changes:

```typescript
function createOffsetSubscription(
  updates: import('effector').Event<number>,
  offset: number,
  memory: unknown[],
  initialValue: unknown,
): Store<unknown> {
  const store = createStore(initialValue);

  sample({
    clock: updates,
    filter: (changedOffset) => changedOffset === offset,
    fn: () => {
      // Re-fetch value from memory at this offset
      return memory[offset];
    },
    target: store,
  });

  return store;
}
```

This ensures that a component subscribing to a specific property only re-renders when that property changes, not when unrelated properties are modified.

## Application Layer: React Hooks

### Current Implementation

```typescript
export function useLens<T>(lens: Lens | Store<T> | T, fallback: T): T;
```

### Fine-Grained Subscription Usage

The hook automatically benefits from the new subscription mechanisms when the lens provides them:

```typescript
export function useLens<T>(lens: Lens | Store<T> | T, fallback: T): T {
  // toStore() internally handles the fine-grained subscription
  // If the lens has $$updates, memory, baseOffset, and descriptor,
  // it creates an offset-based subscription automatically
  const store = toStore(normalizeLens(lens, fallback));
  return useStore(store);
}
```

No changes to the hook are required—the improvement is transparent to application code.

## Data Flow: Correct Consumption Pattern

### ❌ ANTI-PATTERN (Breaking)

```typescript
const $cartByRestaurant = (cartModel as any).$instances.map((instances) => {
  Object.entries(instances).forEach(([id, instance]) => {
    // WRONG: Using .getState() inside reactive .map()
    const isDeleted = product.$isDeleted.getState();
    const price = product.$price.getState();
  });
  return grouped;
});
```

### ✅ CORRECT PATTERN

```typescript
// Option 1: Use combine for reactive derivation
const $cartByRestaurant = combine(cartModel.$instances, (instances) => {
  // Derive from reactive values, not imperative snapshots
  return transformInstancesToGrouped(instances);
});

// Option 2: Use Lens with fine-grained subscription
const cartGroupedLens = createCartGroupedLens(cartModel);
const $cartByRestaurant = toStore(cartGroupedLens);

// The toStore() function automatically uses offset-based subscriptions
// when the lens provides $$updates, memory, baseOffset, and descriptor.
```

## Usage Examples

### Example 1: Fine-Grained Subscription with Lens

```typescript
import { model, store } from '@effector-model/core-advanced';
import { getItem } from '@effector-model/keyval';
import { toStore } from '@effector-model/lens';

const ProductModel = model({
  input: {
    name: store(''),
    price: store(0),
    isDeleted: store(false),
  },
});

const products = create(ProductModel);

// Create a lens for a specific product
const productLens = getItem(products, 'product-123');

// Convert to store - automatically uses fine-grained subscription
// Only re-renders when 'name' field changes
const $productName = toStore(productLens);

// Subscribing to a nested field
const profileLens = select(getItem(products, 'user-456'))
  .facet('profile');

const $profileName = toStore(profileLens); // Only updates when profile.name changes
```

### Example 2: Manual Offset Subscription

```typescript
import { select } from '@effector-model/lens';

const userLens = getItem(users, 'user-1');

// If you need direct control over the subscription
if ('subscribeToOffset' in userLens) {
  const $email = userLens.subscribeToOffset(1); // Offset for 'email' field
  
  // This store only updates when memory slot 1 changes
  $email.watch((value) => console.log('Email changed:', value));
}
```

### Example 3: Facet Navigation with Fine-Grained Subscriptions

```typescript
const OrderModel = model({
  input: {
    status: store('pending'),
  },
  facets: {
    items: ItemsFacet,
    shipping: ShippingFacet,
  },
});

const order = create(OrderModel);
const orderLens = getItem(orders, 'order-1');

// Navigate to a nested property in a facet
const $shippingAddress = toStore(
  select(orderLens)
    .facet('shipping')
    .path((s) => s.address)
);

// This store automatically uses offset-based subscription
// Only updates when shipping.address changes, not when items change
```

### Example 4: Backward Compatibility

```typescript
// Old code that doesn't provide fine-grained subscriptions still works
const legacyLens = {
  source: $instances,
  state: $state,
  id: $currentId,
  path: ['field'],
};

// toStore() automatically falls back to combine-based approach
const $value = toStore(legacyLens);

// The lens will use the traditional combine pattern
// ensuring existing code continues to work
```

## Performance Constraints

- **O(1) Access**: Direct memory array indexing ensures constant time access to any property
- **No Proxy Usage**: Runtime values are accessed via generated prototypes, avoiding Proxy overhead
- **Linear Initialization**: O(N) for N fields during model creation
- **Fine-Grained Reactivity**: Components subscribe only to specific memory offsets, minimizing re-renders
- **Memory Efficiency**: Fixed-size arrays prevent dynamic allocation overhead

### Performance Characteristics

| Operation | Complexity | Notes |
|-----------|-----------|-------|
| Property Access | O(1) | Direct array indexing via offset |
| Offset Calculation | O(P) | P = path depth (typically < 5) |
| Subscription Creation | O(1) | Single store creation |
| State Update | O(1) | Offset emission via `$$updates` |
| Model Initialization | O(N) | N = total number of fields |

## TypeScript Strictness

- All interfaces must be fully typed
- No `any` usage in production code
- Strict null checks enabled
- Fine-grained subscription APIs are fully typed with TypeScript

### Type Guards

```typescript
import { isLens } from '@effector-model/lens';

if (isLens(value)) {
  // value is typed as Lens
  if ('subscribeToOffset' in value) {
    // value is typed as FineGrainedLens
    const $value = value.subscribeToOffset(0);
  }
}
```

## Backward Compatibility

The offset-based subscription system is designed to be fully backward compatible:

1. **Optional Properties**: [`$$updates`](packages/core-advanced/src/model.ts:111), [`memory`](packages/core-advanced/src/lens.ts:14), [`baseOffset`](packages/core-advanced/src/lens.ts:15), and [`descriptor`](packages/core-advanced/src/lens.ts:16) are optional on the [`Lens`](packages/core-advanced/src/lens.ts:4) type.

2. **Automatic Fallback**: The [`toStore()`](packages/core-advanced/src/lens.ts:178) function automatically falls back to the combine-based approach when fine-grained subscriptions are not available.

3. **No Breaking Changes**: Existing code continues to work without modification.

4. **Progressive Enhancement**: Code can gradually adopt the fine-grained subscription system as needed.

## Migration Guide

If you have existing code using the traditional combine-based subscriptions:

### Before

```typescript
const $userEmail = combine(
  userModel.$instances,
  userModel.$state,
  (instances, state) => {
    // Derive email from state map
    const userId = currentUserId.getState();
    const userState = state[userId];
    return userState?.email;
  }
);
```

### After

```typescript
// The lens approach with automatic fine-grained subscription
const userLens = getItem(userModel, currentUserId);
const $userEmail = toStore(userLens);

// $userEmail now automatically uses offset-based subscription
// Only updates when the specific email field changes
```

No code changes are required—the new system is transparent and provides automatic performance improvements when lenses are used.
