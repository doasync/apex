# Harvard Architecture Unification Plan: API & Engine

## Executive Summary

The goal of this plan is to **replace** the old `input`/`facets` API with the new `props`/`units`/`impl` API (`new-model.ts`) while maintaining the **performance and stability** of the `core-advanced` "Harvard Architecture" implementation.

- **New API**: `props`, `units`, `impl` based composition (replacing `input`/`facets`/`fn`).
- **Backend**: Harvard Architecture (AOT compilation, Flat Memory Array, O(1) Accessors).

This directive mandates a full replacement of the legacy API to simplify the codebase and avoid dual-mode maintenance. The `new-model` structure becomes the exclusive way to define models, serving as the source for Harvard engine compilation.

## 1. Architectural Alignment

| Feature        | New Model API (Target DX) | Harvard Engine (Internal)    | New API Target                                            |
| :------------- | :------------------------ | :--------------------------- | :-------------------------------------------------------- |
| **Structure**  | `props`, `units`, `impl`  | Flat Descriptor              | Map `props` -> `schema`, `units` -> `facets`.             |
| **Memory**     | Recursive Scope Objects   | Flat `unknown[]` Array       | Use Flat Array, but expose nested Accessor API (Refs).    |
| **Definition** | `define.store/event/val`  | Internal Descriptors         | Standardize on `define.ts` as the sole definition source. |
| **Variants**   | N/A (Implicit)            | Explicit `VariantDescriptor` | Replace explicit variants with composition of models.     |
| **Injection**  | `overrides` object        | Path mapping                 | Use Path-to-Offset mapping for injections.                |

## 2. Implementation Phases

### Phase 1: Unify Definitions

We need a single source of truth for "what a model is made of".

1.  **Update `packages/core-advanced/src/define.ts`**:
    - Add `val<T>(value: T)`: Constant configuration values.
    - Add `derived<T>()`: For stores that _must_ be injected (no default).
    - Add `effect<P, D, F>()`: For side-effect interfaces.
    - These become the primitive building blocks for the new API.

### Phase 2: Rewrite Compiler (`model.ts`)

The `model()` function's configuration analysis is being fully rewritten to support only the new API. Legacy `input`/`facets` support will be removed.

1.  **Update `ModelConfig` Interface**:
    ```typescript
    interface ModelConfig<Props, Units, Result> {
      props?: Props;
      units?: Units;
      impl?: (scope: Scope<Props, Units>) => Result;
    }
    ```
2.  **Rewrite `analyzeModel`**:
    - Exclusively analyze `props` as the source for `schema` (Stores, Events, Refs).
    - Exclusively analyze `units` as the source for `facets` (Recursively analyze).
    - Discard logic for accepting old `input`/`facets` styles.
    - Calculate `totalSize` and offsets based on this new traversal.
3.  **Generate Accessor**:
    - Ensure the generated Accessor mimics the nested structure of `units`.
    - E.g., `instance.unitA.subUnitB.$store` should resolve to the correct offset.

### Phase 3: Refactor Factory (`instance.ts`)

The runtime creation process needs to bridge the gap between the flat memory and the tree-like API.

1.  **Update `create()`**:
    - Allocate the flat memory array (`new Array(descriptor.totalSize)`).
    - **Hydration**: Initialize definitions from `props` into the memory array.
    - **Unit Recursion**: Instead of recursively _creating_ objects, recursively _access_ the memory regions using the pre-calculated offsets.
2.  **Scope Construction**:
    - The `impl` function expects a `scope` object.
    - Construct this `scope` by creating a lightweight proxy/accessor wrapper around the memory region for the current model.

### Phase 4: Dependency Injection (Overrides)

The `new-model` API relies heavily on `overrides` for testing and composition.

1.  **Implement `override` utility from new-model.ts**:
    - Function to parse dot-notation paths (`"engine.left.$rpm"`).
    - Map these paths to the internal structure of the `Model`.
2.  **Runtime Injection**:
    - In `create()`, when initializing memory, check for overrides.
    - If an override exists for a path, use the provided value (Store/Event) instead of creating a new one.

### Phase 5: Variant Support

Bring the powerful Variant/Polymorphism engine from Harvard into the new API.

1.  **Try to find a way to replace `variant`**:
    - Allow defining a specific unit or prop as a "Switchable" point.
    - Use the `tag` approach (store string value determines active variant).
2.  **Concatenation Strategy**:
    - Ensure all variant possibilities are pre-allocated in memory (as per Harvard spec) to allow zero-allocation switching.

## 3. Migration Strategy: Atomic Replacement

We are moving away from a gradual merge to an **Atomic Replacement** strategy. The goal is to verify the new implementation's behavioral parity using Golden Master tests before doing a hard cutover.

1.  **Golden Master Verification**: Use the `packages/core-advanced/src/__tests__/golden-master/` suite to capture the output descriptors of existing models.
2.  **Parallel Development**: Implement the new API in `model.ts` while keeping the old one temporarily for comparison in tests, but targeting a single release where the old is removed.
3.  **Verification**: The new `model()` function must generate identical (or functionally superior) Harvard descriptors for the same logic, verified by Golden Master snapshots.
4.  **Hard Cutover**: Replace the contents of `model.ts`/`instance.ts` and remove all legacy `input`/`facets` code.

---

## 4. Keyval Integration Strategy (Polymorphic Lists)

### 4.1 Current Architecture Analysis

The current Harvard implementation provides `keyval()` and `union()` for managing polymorphic collections:

```typescript
// Current Harvard approach (apps/fast-food/src/models/cart.ts)
export const productUnion = union({
  pizza: pizzaModel,
  drink: drinkModel,
  coffee: coffeeModel,
  // ... 6 more product models
});

const cartModel = keyval({ model: productUnion });
```

**Key Components:**

- **`union()`**: Creates a type-safe union of multiple model definitions
- **`keyval()`**: Creates a collection store with polymorphic item support
  - `$items`: Array of item IDs
  - `$activeVariants`: Records which variant each item uses
  - `$instances`: Actual model instances for each item
  - `$state`: Serialized state for persistence
  - `getItem(id)`: Returns LensProxy for accessing items
  - `add/update/remove`: Collection operations

### 4.2 Unification Challenge

The `new-model` API uses `units` for nested composition but lacks a native concept of polymorphic collections. We need to bridge this gap.

### 4.3 Integration Approach

#### Option A: Compose keyval as a Unit

Treat `keyval` as a first-class unit that can be used within `units`:

```typescript
// Proposed unified approach
export const cart = model({
  props: {
    $activeRestaurant: define.store<string | null>(null),
  },
  units: {
    items: keyval<Union<Products>>(), // New type-safe keyval
  },
  impl: ({ scope }) => {
    // Access polymorphic items
    sample({
      clock: scope.items.add,
      source: scope.$activeRestaurant,
      fn: (restaurantId, item) => ({ ...item, restaurantId }),
    });
  },
});
```

**Implementation Requirements:**

1. Extend `keyval` to accept the new `define` schema style
2. Generate type-safe Union types from model definitions
3. Maintain O(1) access pattern via LensProxy

#### Option B: Inline Union Definition

Define polymorphic lists inline within the new API:

```typescript
// Alternative approach with inline polymorphism
export const cart = model({
  props: {
    $items: define.store<Record<string, ProductData>>({}),
    $variants: define.store<Record<string, string>>({}),
    addProduct: define.event<{ id: string; type: ProductType; data: ProductData }>(),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.addProduct,
      fn: ({ type, data }) => ({
        type,
        data,
      }),
      // Type-safe dispatch based on type
    });
  },
});
```

**Trade-offs:**

- ❌ Loses the O(1) accessor pattern
- ❌ Requires manual variant management
- ✅ Simpler mental model
- ✅ No new primitives needed

### 4.4 Recommended Solution: Hybrid Approach

**Phase 1: Port keyval to New API**
Create a `keyval` implementation that works with both APIs:

```typescript
// packages/core-advanced/src/keyval.ts
export const keyval = <M extends Union<Record<string, Model<any, any, any>>>>(config: { model: M }) => {
  // Returns a keyval instance that's compatible with new-model
  return {
    $items: createStore<string[]>([]),
    $state: createStore<Record<string, unknown>>({}),
    add: createEvent<{ id: string; variant: string; input: unknown }>(),
    update: createEvent<{ id: string; input?: Partial<unknown> }>(),
    remove: createEvent<string>(),
    getItem: (id: string) => new LensProxy(/* ... */),
  };
};

// Type-safe union creator for new-model
export const union = <M extends Record<string, Model<any, any, any>>>(models: M): Union<M> => ({ type: 'union', models });
```

**Phase 2: Define Integration Pattern**
Show how to use keyval within new-model composition:

```typescript
// apps/fast-food/src/models/cart.ts (migrated)
export const pizzaModel = model({
  props: {
    type: define.store('pizza'),
    basePrice: define.store(0),
    name: define.store(''),
    sizes: define.store<SizeOption[]>([]),
    doughs: define.store<{ id: string; label: string }[]>([]),
  },
  units: {
    product: productTrait,
    size: sizeTrait,
    ingredients: ingredientsTrait,
  },
  impl: ({ scope }) => ({
    $calculatedPrice: combine(scope.basePrice, scope.size.$selected, (base, selected) => base + selected.price),
  }),
});

export const cartModel = model({
  props: {
    $activeRestaurant: define.store<string | null>(null),
  },
  units: {
    items: keyval<
      Union<{
        pizza: typeof pizzaModel;
        drink: typeof drinkModel;
        coffee: typeof coffeeModel;
        // ...
      }>
    >({ model: productUnion }),
  },
  impl: ({ scope }) => {
    const $totalPrice = combine(scope.items.$state, (state) => {
      return Object.values(state).reduce((sum: number, item: any) => {
        const price = item?.facets?.product?.$price || 0;
        const quantity = item?.facets?.product?.$quantity || 0;
        const isDeleted = item?.facets?.product?.$isDeleted || false;
        return isDeleted ? sum : sum + price * quantity;
      }, 0);
    });

    return { $totalPrice };
  },
});
```

### 4.5 Migration Steps for keyval

1. **Update keyval types** to support new-model's `define` definitions exclusively.
2. **Remove union compatibility layer**—focus only on the new model structure.
3. **Preserve LensProxy** pattern for O(1) access.
4. **Focus on new-model compatible implementation** without legacy baggage.

---

## 5. Serialize Integration Strategy (Snapshot/Restore)

### 5.1 Current Implementation Analysis

The current `serialize()` function provides simple recursive serialization:

```typescript
// packages/core-advanced/src/serialize.ts
export function serialize(instance: unknown): unknown {
  if (is.store(instance)) return instance.getState();
  if (Array.isArray(instance)) return instance.map(serialize);
  if (instance && typeof instance === 'object') {
    const res: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(instance)) {
      if (typeof val === 'function') continue;
      if (key.startsWith('__')) continue;
      if (key === 'config') continue;
      if (isLens(val)) continue; // Skip lenses
      if (is.store(val)) res[key] = val.getState();
      else if (is.event(val)) continue;
      else res[key] = serialize(val);
    }
    return res;
  }
  return instance;
}
```

### 5.2 Usage in Fast-Food App

The serialize function is used for cart persistence and draft restoration:

```typescript
// apps/fast-food/src/models/app.ts (line 275)
const snapshot = serialize(instance) as any;

return {
  item: {
    id: params.editId || crypto.randomUUID(),
    variant: ((instance as any)._variant as string) || (snapshot.activeVariant as string),
    input: { ...(snapshot as ProductData), restaurantId: params.restaurantId },
    state: { facets: snapshot.facets },
  },
  // ...
};
```

### 5.3 Unification Requirements

The serialization strategy must handle:

1. **Flat memory arrays** (Harvard architecture)
2. **Recursive scope objects** (new-model API)
3. **Lenses and proxies** (skip during serialization)
4. **Effector units** (stores, events, effects)
5. **Active variant tracking** (for polymorphic items)

### 5.4 Enhanced Serialization Strategy

```typescript
// packages/core-advanced/src/serialize.ts (enhanced)
export function serialize(instance: unknown): unknown {
  // Handle Harvard flat memory instances
  if (isHarvardInstance(instance)) {
    return serializeHarvardInstance(instance);
  }

  // Handle new-model scope objects
  if (isNewModelScope(instance)) {
    return serializeNewModelScope(instance);
  }

  // Handle stores
  if (is.store(instance)) return instance.getState();

  // Handle arrays
  if (Array.isArray(instance)) return instance.map(serialize);

  // Handle plain objects
  if (instance && typeof instance === 'object') {
    const res: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(instance)) {
      if (typeof val === 'function') continue;
      if (key.startsWith('__')) continue;
      if (key === 'config' || key === '_config') continue;
      if (isLens(val)) continue;
      if (is.unit(val) && !is.store(val)) continue; // Skip non-store units

      res[key] = serialize(val);
    }
    return res;
  }

  return instance;
}

// Helper: Detect Harvard instances
function isHarvardInstance(val: unknown): val is { memory: unknown[]; baseOffset: number } {
  return !!val && typeof val === 'object' && 'memory' in val && 'baseOffset' in val;
}

// Helper: Detect new-model scopes
function isNewModelScope(val: unknown): val is { scope: Record<string, unknown> } {
  return !!val && typeof val === 'object' && 'scope' in val;
}

// Serialize Harvard instances (preserves flat structure)
function serializeHarvardInstance(instance: { memory: unknown[]; baseOffset: number; $descriptor?: any }): unknown {
  if (!instance.$descriptor) return {};

  const descriptor = instance.$descriptor;
  const result: Record<string, unknown> = {};

  // Serialize schema fields
  for (const [key, field] of Object.entries(descriptor.schema)) {
    const value = instance.memory[instance.baseOffset + field.offset];
    result[key] = serialize(value);
  }

  // Serialize facets recursively
  for (const [key, facet] of Object.entries(descriptor.facets)) {
    const facetInstance = (instance as any)[key];
    result[key] = serialize(facetInstance);
  }

  // Serialize variants
  if (descriptor.variants) {
    const activeVariant = (instance as any).activeVariant?.getState();
    if (activeVariant) {
      result.activeVariant = activeVariant;
    }
  }

  return result;
}

// Serialize new-model scopes
function serializeNewModelScope(instance: { scope: Record<string, unknown> }): unknown {
  return serialize(instance.scope);
}
```

### 5.5 Restore/Rehydrate Strategy

The current implementation uses `rehydrate` events on writable stores. We need a unified approach:

```typescript
// packages/core-advanced/src/serialize.ts (restore)
export interface RestoreConfig<M> {
  model: M;
  data: unknown;
  overrides?: DeepPartial<any>;
}

export function restore<M extends Model<any, any, any> | any>(config: RestoreConfig<M>): M extends Model<any, any, any> ? ReturnType<typeof create<M>> : unknown {
  const { model, data, overrides } = config;

  // Create instance with overrides
  const instance = create(model as any, overrides || {});

  // Rehydrate from serialized data
  rehydrateInstance(instance, data);

  return instance;
}

function rehydrateInstance(instance: any, data: unknown): void {
  if (!data || typeof data !== 'object') return;

  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const target = instance[key];

    // Handle stores with rehydrate support
    if (target && typeof target === 'object' && 'rehydrate' in target) {
      (target as { rehydrate: EventCallable<unknown> }).rehydrate(value);
    }
    // Handle nested objects (facets, units)
    else if (target && typeof target === 'object' && value && typeof value === 'object') {
      rehydrateInstance(target, value);
    }
    // Handle Harvard instance facets
    else if (key === 'facets' && instance.facets) {
      for (const [facetName, facetData] of Object.entries(value as Record<string, unknown>)) {
        if (instance.facets[facetName]) {
          rehydrateInstance(instance.facets[facetName], facetData);
        }
      }
    }
    // Handle Harvard instance inputs
    else if (key === 'input' && instance.input) {
      rehydrateInstance(instance.input, value);
    }
  }
}
```

### 5.6 Migration Steps for serialize

1. **Enhance serialize()** to handle the new Harvard-backed new-model instances.
2. **Add restore()** function for consistent deserialization.
3. **Update keyval** to use new restore for item rehydration.
4. **Add snapshot/restore tests** for the new architecture.

---

## 6. Concrete Migration Examples

### 6.1 PizzaModel Migration (Facet Composition)

#### Current Harvard Implementation

```typescript
// apps/fast-food/src/models/products/pizza.ts (current)
import { model, define } from '@effector-model/core-advanced';
import { combine, sample } from 'effector';
import { productTrait, sizeFacet, doughFacet, ingredientsFacet } from '../traits';

export const pizzaModel = model({
  input: {
    type: define.store('pizza'),
    basePrice: define.store(0),
    name: define.store(''),
    description: define.store(''),
    sizes: define.store<SizeOption[]>([]),
    doughs: define.store<{ id: string; label: string }[]>([]),
    extraIngredients: define.store<IngredientOption[]>([]),
    defaultIngredients: define.store<{ id: string; name: string }[]>([]),
    defaultSize: define.store<string | undefined>(undefined),
    defaultDough: define.store<string | undefined>(undefined),
    restaurantId: define.store(''),
  },
  variant: {
    source: (input: any) => input.type,
    cases: {
      pizza: (t: any) => t === 'pizza',
    },
  },
  facets: {
    product: productTrait,
    size: sizeFacet,
    dough: doughFacet,
    ingredients: ingredientsFacet,
  },
  init: (data: any) => ({
    size: { $size: data.defaultSize, $options: data.sizes || [] },
    dough: { $dough: data.defaultDough, $options: data.doughs || [] },
  }),
  fn: (input, facets) => {
    const $sizeCost = combine(facets.size.$size, input.sizes, (id, options) => {
      const list = Array.isArray(options) ? options : Object.values(options || {});
      return list.find((s: any) => s.id === id)?.price || 0;
    });

    const $extrasCost = combine(facets.ingredients.$selectedExtras, input.extraIngredients, (selected, options) => {
      const list = Array.isArray(options) ? options : Object.values(options || {});
      return list.reduce((sum: number, ing: any) => {
        if (selected[ing.id]) return sum + ing.price;
        return sum;
      }, 0);
    });

    const $calculatedPrice = combine(input.basePrice, $sizeCost, $extrasCost, (base, size, extras) => (base || 0) + (size || 0) + (extras || 0));

    return {
      product: {
        $name: input.name,
        $description: input.description,
        $image: input.image,
        $nutritionalInfo: input.nutritionalInfo,
        $price: $calculatedPrice,
        $restaurantId: input.restaurantId,
        $quantity: facets.product.$quantity,
        $isDeleted: facets.product.$isDeleted,
        increment: facets.product.increment,
        decrement: facets.product.decrement,
        restore: facets.product.restore,
        hardDelete: facets.product.hardDelete,
      },
      size: {
        $options: input.sizes,
        $size: facets.size.$size,
        setSize: facets.size.setSize,
      },
      dough: {
        $options: input.doughs,
        $dough: facets.dough.$dough,
        setDough: facets.dough.setDough,
      },
      ingredients: {
        $selectedExtras: facets.ingredients.$selectedExtras,
        $removedDefaults: facets.ingredients.$removedDefaults,
        toggleExtra: facets.ingredients.toggleExtra,
        toggleDefault: facets.ingredients.toggleDefault,
      },
    };
  },
});
```

#### Migrated New-Model Implementation

```typescript
// apps/fast-food/src/models/products/pizza.ts (migrated)
import { model, define } from '@effector-model/core-advanced';
import { combine, sample, Store, Event } from 'effector';
import { productTrait, sizeTrait, doughTrait, ingredientsTrait } from '../traits';

export const pizzaModel = model({
  // === PROPS (formerly 'input') ===
  props: {
    type: define.store('pizza'),
    basePrice: define.store(0),
    name: define.store(''),
    description: define.store(''),
    composition: define.store(''),
    image: define.store(''),
    nutritionalInfo: define.store<{ calories: number; weight: number } | null>(null),
    sizes: define.store<SizeOption[]>([]),
    doughs: define.store<{ id: string; label: string }[]>([]),
    extraIngredients: define.store<IngredientOption[]>([]),
    defaultIngredients: define.store<{ id: string; name: string }[]>([]),
    defaultSize: define.store<string | undefined>(undefined),
    defaultDough: define.store<string | undefined>(undefined),
    restaurantId: define.store(''),
  },

  // === UNITS (formerly 'facets') ===
  units: {
    product: productTrait,
    size: sizeTrait,
    dough: doughTrait,
    ingredients: ingredientsTrait,
  },

  // === IMPLEMENTATION ===
  impl: ({ scope }) => {
    // Size cost calculation
    const $sizeCost = combine(scope.size.$size, scope.sizes, (id, options) => {
      const list = Array.isArray(options) ? options : Object.values(options || {});
      return list.find((s: any) => s.id === id)?.price || 0;
    });

    // Extras cost calculation
    const $extrasCost = combine(scope.ingredients.$selectedExtras, scope.extraIngredients, (selected, options) => {
      const list = Array.isArray(options) ? options : Object.values(options || {});
      return list.reduce((sum: number, ing: any) => {
        if (selected[ing.id]) return sum + ing.price;
        return sum;
      }, 0);
    });

    // Total price calculation
    const $calculatedPrice = combine(scope.basePrice, $sizeCost, $extrasCost, (base, size, extras) => (base || 0) + (size || 0) + (extras || 0));

    // Return facet implementations (formerly in 'fn')
    return {
      product: {
        $name: scope.name,
        $description: scope.description,
        $composition: scope.composition,
        $image: scope.image,
        $nutritionalInfo: scope.nutritionalInfo,
        $price: $calculatedPrice,
        $restaurantId: scope.restaurantId,
        $quantity: scope.product.$quantity,
        $isDeleted: scope.product.$isDeleted,
        increment: scope.product.increment,
        decrement: scope.product.decrement,
        restore: scope.product.restore,
        hardDelete: scope.product.hardDelete,
      },
      size: {
        $options: scope.sizes,
        $size: scope.size.$size,
        setSize: scope.size.setSize,
      },
      dough: {
        $options: scope.doughs,
        $dough: scope.dough.$dough,
        setDough: scope.dough.setDough,
      },
      ingredients: {
        $selectedExtras: scope.ingredients.$selectedExtras,
        $removedDefaults: scope.ingredients.$removedDefaults,
        toggleExtra: scope.ingredients.toggleExtra,
        toggleDefault: scope.ingredients.toggleDefault,
      },
    };
  },

  // === INIT (unchanged) ===
  init: (data: any) => ({
    size: { $size: data.defaultSize, $options: data.sizes || [] },
    dough: { $dough: data.defaultDough, $options: data.doughs || [] },
  }),
});
```

#### Mapping Summary

| Harvard Concept     | New-Model Concept    | Notes                       |
| ------------------- | -------------------- | --------------------------- |
| `input`             | `props`              | Direct mapping              |
| `facets`            | `units`              | Direct mapping              |
| `fn(input, facets)` | `impl({ scope })`    | `scope` = `props` + `units` |
| `init(data)`        | `init(data)`         | Unchanged                   |
| `variant`           | (handled in Phase 5) | Future phase                |

---

### 6.2 AppModel Migration (Screen Routing)

#### Current Harvard Implementation

```typescript
// apps/fast-food/src/models/app.ts (current, simplified)
import { model, define, keyval, serialize, create } from '@effector-model/core-advanced';
import { createEvent, sample } from 'effector';
import { createCartModel, productUnion } from './cart';

export type ScreenName = 'restaurants' | 'menu' | 'product' | 'cart' | 'congrats' | 'globalCart';

const createAppImpl = () => {
  const { cartModel } = createCartModel();

  const draftModel = keyval({ model: productUnion });

  // Events
  const selectRestaurant = createEvent<string>();
  const openProduct = createEvent<ProductData>();
  const openCart = createEvent();
  const addToCart = createEvent();
  const editItem = createEvent<string>();

  const appModel = model({
    input: {
      $screen: define.store<ScreenName>('restaurants'),
      $params: define.store<any>({}),
    },
    variant: {
      source: (input: any) => input.$screen,
      cases: {
        restaurants: (s: ScreenName) => s === 'restaurants',
        menu: (s: ScreenName) => s === 'menu',
        product: (s: ScreenName) => s === 'product',
        cart: (s: ScreenName) => s === 'cart',
        congrats: (s: ScreenName) => s === 'congrats',
        globalCart: (s: ScreenName) => s === 'globalCart',
      },
    },
    impl: {
      restaurants: () => {
        sample({
          clock: selectRestaurant,
          fn: (id) => ({ screen: 'menu' as const, params: { restaurantId: id } }),
          target: updateState,
        });
      },
      menu: (input) => {
        sample({
          clock: openProduct,
          source: input.$params,
          fn: (params, data) => ({
            screen: 'product' as const,
            params: { mode: 'preview', draftId: 'draft', returnTo: 'menu' },
          }),
          target: updateStateWithDraft,
        });
      },
      product: (input) => {
        sample({
          clock: addToCart,
          source: { params: input.$params, draft: draftModel.$state },
          fn: ({ params, draft }) => {
            const instance = draft[params.draftId!];
            const snapshot = serialize(instance);
            return {
              item: {
                id: crypto.randomUUID(),
                variant: (instance as any)._variant || snapshot.activeVariant,
                input: { ...snapshot, restaurantId: params.restaurantId },
                state: { facets: snapshot.facets },
              },
            };
          },
          target: commitDraft,
        });
      },
      cart: (input) => {
        sample({
          clock: editItem,
          source: { cart: cartModel.$state, params: input.$params },
          fn: ({ cart, params }, id) => {
            const item = cart[id];
            const snapshot = serialize(item);
            return {
              screen: 'product' as const,
              params: { mode: 'preview', draftId: 'draft', editId: id },
              draft: {
                id: 'draft',
                variant: (item as any)._variant || snapshot.activeVariant,
                input: snapshot.extra || snapshot.input,
                state: snapshot.facets,
              },
            };
          },
          target: updateStateWithDraft,
        });
      },
      congrats: () => {
        sample({
          clock: finishOrder,
          fn: () => ({ screen: 'restaurants' as const, params: {} }),
          target: updateState,
        });
      },
    },
  });

  const appInstance = create(appModel);

  return { appInstance, cartModel, draftModel, events: { selectRestaurant, openProduct, openCart, addToCart, editItem } };
};
```

#### Migrated New-Model Implementation

```typescript
// apps/fast-food/src/models/app.ts (migrated)
import { model, define, keyval, serialize, create, override } from '@effector-model/core-advanced';
import { createEvent, sample, createStore } from 'effector';
import { createCartModel, productUnion } from './cart';

export type ScreenName = 'restaurants' | 'menu' | 'product' | 'cart' | 'congrats' | 'globalCart';

// === Screen Routing Model ===
export const appModel = model({
  props: {
    $screen: define.store<ScreenName>('restaurants'),
    $params: define.store<any>({}),
  },

  impl: ({ scope }) => {
    // === Events ===
    const selectRestaurant = createEvent<string>();
    const openProduct = createEvent<ProductData>();
    const openCart = createEvent();
    const addToCart = createEvent();
    const editItem = createEvent<string>();
    const finishOrder = createEvent();

    const updateState = createEvent<{ screen: ScreenName; params: any }>();
    const updateStateWithDraft = createEvent<{ screen: ScreenName; params: any; draft: any }>();
    const commitDraft = createEvent<{ item: any; editId?: string; returnTo: ScreenName }>();

    // === External Models ===
    const { cartModel } = createCartModel();
    const draftModel = keyval({ model: productUnion });

    // === Routing Logic (Screen-based state machine) ===
    sample({
      clock: selectRestaurant,
      fn: (id) => ({ screen: 'menu' as const, params: { restaurantId: id } }),
      target: updateState,
    });

    sample({
      clock: openProduct,
      source: scope.$params,
      fn: (params, data) => ({
        screen: 'product' as const,
        params: { mode: 'preview', draftId: 'draft', returnTo: 'menu' },
        draft: {
          id: 'draft',
          variant: data.type,
          input: { ...data, restaurantId: params.restaurantId },
          state: {
            facets: {
              product: {
                $name: data.name,
                $price: data.basePrice,
                $quantity: 1,
                $isDeleted: false,
              },
            },
          },
        },
      }),
      target: updateStateWithDraft,
    });

    sample({
      clock: addToCart,
      source: { params: scope.$params, draft: draftModel.$state },
      fn: ({ params, draft }) => {
        const instance = draft[params.draftId!];
        const snapshot = serialize(instance);
        return {
          item: {
            id: crypto.randomUUID(),
            variant: (instance as any)._variant || snapshot.activeVariant,
            input: { ...snapshot, restaurantId: params.restaurantId },
            state: { facets: snapshot.facets },
          },
        };
      },
      target: commitDraft,
    });

    sample({
      clock: editItem,
      source: { cart: cartModel.$state, params: scope.$params },
      fn: ({ cart, params }, id) => {
        const item = cart[id];
        const snapshot = serialize(item);
        return {
          screen: 'product' as const,
          params: { mode: 'preview', draftId: 'draft', editId: id },
          draft: {
            id: 'draft',
            variant: (item as any)._variant || snapshot.activeVariant,
            input: snapshot.extra || snapshot.input,
            state: snapshot.facets,
          },
        };
      },
      target: updateStateWithDraft,
    });

    sample({
      clock: commitDraft,
      fn: ({ item, editId, returnTo }) => ({
        screen: returnTo,
        params: editId ? { cartItemId: editId } : {},
      }),
      target: updateState,
    });

    sample({
      clock: finishOrder,
      fn: () => ({ screen: 'restaurants' as const, params: {} }),
      target: updateState,
    });

    // === Connect updates to stores ===
    sample({
      clock: [updateState, updateStateWithDraft],
      fn: ({ screen }) => screen,
      target: scope.$screen,
    });

    sample({
      clock: [updateState, updateStateWithDraft],
      fn: ({ params }) => params,
      target: scope.$params,
    });

    sample({
      clock: updateStateWithDraft,
      fn: ({ draft }) => draft,
      target: draftModel.add,
    });

    sample({
      clock: commitDraft,
      fn: ({ item, editId }) => (editId ? { ...item, id: editId } : item),
      target: cartModel.add,
    });

    // Return public API
    return {
      cartModel,
      draftModel,
      events: {
        selectRestaurant,
        openProduct,
        openCart,
        addToCart,
        editItem,
        finishOrder,
      },
    };
  },
});

// === Instance Creation ===
export const createApp = () => create(appModel);
```

#### Key Changes in Migration

| Aspect               | Harvard                              | New-Model                        | Notes                            |
| -------------------- | ------------------------------------ | -------------------------------- | -------------------------------- |
| **Screen Routing**   | `variant` with `source/cases`        | Manual `sample` chains           | Phase 5 will add variant support |
| **State Updates**    | Direct assignment to `input.$screen` | `sample` to `scope.$screen`      | Reactive pattern                 |
| **Scope Access**     | `input.$screen`, `facets.*`          | `scope.$screen`, `scope.units.*` | Unified access pattern           |
| **Event Definition** | Inside `impl` cases                  | Inside `impl` function           | Same approach                    |
| **External Models**  | Created outside, passed in           | Created inside `impl`            | Both valid patterns              |

---

## 7. Implementation Roadmap

### Phase 1: Foundation (Week 1-2)

- [x] Update `define.ts` to support `derived` and `effect` types
- [ ] Implement `trait()` as alias for `facet()`
- [ ] Create type-safe `override()` utility with path support

### Phase 2: Model Replacement (Week 3-4)

- [ ] Rewrite `model()` to exclusively accept `props`, `units`, `impl` signature
- [ ] Full rewrite of `analyzeModel()` for the new config structure
- [ ] Modify `create()` to build from new config format
- [ ] **Removal of Legacy API** (`input`/`facets`)

### Phase 3: Keyval Migration (Week 5-6)

- [ ] Create `union()` type for the new model API
- [ ] Port `keyval()` to work exclusively with new-model definitions
- [ ] Add LensProxy pattern preservation
- [ ] Write migration tests for cart model using Golden Master

### Phase 4: Serialize Update (Week 6-7)

- [ ] Implement `serialize()` for the new architecture
- [ ] Add `restore()` function for deserialization
- [ ] Update `keyval` to use new restore pattern
- [ ] Add snapshot/restore e2e tests

### Phase 5: Variant Support (Week 8-9)

- [ ] Design variant API compatible with new-model (via composition)
- [ ] Implement reactive multiplexing for variants
- [ ] Migrate AppModel screen routing to variant pattern
- [ ] Add transition event support (enter/leave)

### Phase 6: Full Migration & Validation (Week 10-12)

- [ ] Migrate all product models (Pizza, Drink, Coffee, etc.)
- [ ] Migrate AppModel routing logic
- [ ] Migrate CartModel with keyval
- [ ] Run full e2e test suite with Golden Master verification
- [ ] Performance benchmarking vs. current implementation

### Phase 7: Cleanup & Release (Week 13-14)

- [ ] Final removal of any legacy code remnants
- [ ] Update documentation and examples
- [ ] Release major version

---

## 8. Risk Assessment

| Risk                        | Impact | Mitigation                                                           |
| --------------------------- | ------ | -------------------------------------------------------------------- |
| **Type Safety Regression**  | High   | Maintain strict typing with compile-time checks for keyval unions    |
| **Performance Degradation** | Medium | Benchmark each phase against current implementation                  |
| **Breaking Changes**        | High   | Hard cutover mitigated by comprehensive Golden Master tests          |
| **Keyval Complexity**       | Medium | Keep O(1) access pattern, simplify API surface                       |
| **Serialize Inconsistency** | Medium | Write comprehensive tests for the new architecture                   |
| **Variant Timing**          | High   | Phase 5 explicitly addresses variant pattern through new composition |

---

## 9. Success Criteria

1. **API Replacement**: Single `model()` function exclusively uses `props/units/impl` pattern and generates optimized Harvard descriptors
2. **Keyval Compatibility**: Polymorphic collections work seamlessly with the new API
3. **Serialize Consistency**: Snapshot/restore works reliably for the new architecture
4. **Performance**: No more than 5% memory or CPU overhead vs. current Harvard implementation
5. **Test Coverage**: 100% of fast-food app e2e tests pass with migrated models
6. **Developer Experience**: Clear migration path with type-safe errors for incorrect usage
