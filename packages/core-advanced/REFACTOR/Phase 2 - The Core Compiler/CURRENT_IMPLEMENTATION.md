Now I have all the necessary files. Let me provide a comprehensive summary of the baseline implementation:

---

## Baseline Implementation Summary

### 1. [`packages/core-advanced/src/define.ts`](packages/core-advanced/src/define.ts)

**Complete Code:**

```typescript
export type StoreDef<T> = {
  type: "store";
  initial?: T;
  __type?: T;
};

export type EventDef<T> = {
  type: "event";
  __type?: T;
};

export type ArrayDef<T> = {
  type: "array";
  item: unknown;
  __type?: T[];
};

export type RefDef = {
  type: "ref";
  kind: "self" | "tag";
  name?: string;
};
export const define = {
  store: <T>(initial?: T): StoreDef<T> => ({
    type: "store",
    initial,
  }),
  event: <T>(): EventDef<T> => ({
    type: "event",
  }),
  array: <T>(item: unknown): ArrayDef<T> => ({
    type: "array",
    item,
  }),
};

export const ref = {
  self: { type: "ref", kind: "self" } as const,
  tag: (name: string): RefDef => ({ type: "ref", kind: "tag", name }),
};

export function isRef(value: unknown): value is RefDef {
  return (
    !!value &&
    typeof value === "object" &&
    "type" in value &&
    (value as { type: unknown }).type === "ref"
  );
}
```

**Key Observations:**

- **Three descriptor types**: [`StoreDef<T>`](packages/core-advanced/src/define.ts:1-5), [`EventDef<T>`](packages/core-advanced/src/define.ts:7-10), [`ArrayDef<T>`](packages/core-advanced/src/define.ts:12-16), plus [`RefDef`](packages/core-advanced/src/define.ts:18-22) for references
- **Factory object [`define`](packages/core-advanced/src/define.ts:23-35)**: Contains three methods:
  - [`store()`](packages/core-advanced/src/define.ts:24-27) - Creates store descriptors with optional initial value
  - [`event()`](packages/core-advanced/src/define.ts:28-30) - Creates event descriptors (no initial value)
  - [`array()`](packages/core-advanced/src/define.ts:31-34) - Creates array descriptors with item type
- **Reference helpers**: [`ref.self`](packages/core-advanced/src/define.ts:38) and [`ref.tag(name)`](packages/core-advanced/src/define.ts:39) for self-references and tag-based references
- **Type guard**: [`isRef()`](packages/core-advanced/src/define.ts:42-49) to detect reference descriptors

**Missing for Refactoring:**

- No `val` factory (for plain values)
- No `derived` factory (for computed values)
- No `effect` factory (for side-effectful operations)

---

### 2. [`packages/core-advanced/src/model.ts`](packages/core-advanced/src/model.ts)

**Complete Code:**

```typescript
import { Store, StoreWritable, EventCallable } from "effector";
import { Facet, InferFacetCtx, FacetShape } from "./facet";
import { StoreDef, ArrayDef, EventDef } from "./define";

export type InferInput<I> = {
  [K in keyof I]: I[K] extends StoreDef<infer T>
    ? StoreWritable<T>
    : I[K] extends ArrayDef<infer T>
      ? StoreWritable<T[]>
      : StoreWritable<unknown>;
};

export type InferConfigInput<I> = {
  [K in keyof I]?: I[K] extends StoreDef<infer T>
    ? T | Store<T>
    : I[K] extends ArrayDef<infer T>
      ? T[] | Store<T[]>
      : unknown;
};

export type InferFacets<F> = {
  [K in keyof F]: F[K] extends Facet<infer S> ? InferFacetCtx<S> : never;
};

export type InferImplementation<S extends FacetShape> = {
  [K in keyof S]?: S[K] extends StoreDef<infer T>
    ? StoreWritable<T> | StoreDef<T>
    : S[K] extends ArrayDef<infer T>
      ? StoreWritable<T[]> | ArrayDef<T>
      : S[K] extends EventDef<infer T>
        ? EventCallable<T> | EventDef<T>
        : S[K] extends Facet<infer FS>
          ? InferImplementation<FS>
          : unknown;
};

import { Event } from "effector";

export type Offset = number;

export interface FieldDescriptor {
  kind: "store" | "event" | "ref" | "array";
  offset: Offset;
  initial?: unknown;
}

export interface FacetDescriptor {
  offset: Offset;
  descriptor: ModelDescriptor;
}

export interface VariantDescriptor {
  tagOffset: Offset;
  cases: Record<string, { offset: Offset; descriptor: ModelDescriptor }>;
}

export interface ModelDescriptor {
  type: "model";
  totalSize: number;
  schema: Record<string, FieldDescriptor>;
  facets: Record<string, FacetDescriptor>;
  variants?: VariantDescriptor;
  AccessorClass: new (memory: unknown[], baseOffset?: number) => unknown;
}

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
    impl?:
      | Record<
          string,
          (
            input: InferInput<Input>,
            facets: InferFacets<Facets>,
          ) => Record<string, unknown>
        >
      | ((
          input: InferInput<Input>,
          facets: InferFacets<Facets>,
        ) => Record<string, unknown>);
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
          [K in keyof Variants["cases"]]: {
            enter: Event<void>;
            leave: Event<void>;
          };
        }
      : Record<string, never>;
    /**
     * Event emitted when any memory slot in this model changes
     * Payload is the offset of the changed slot
     */
    $$updates: Event<number>;
    destroy: () => void;
  } & FnResult;
}

export function model<
  Input extends Record<string, unknown>,
  Facets extends Record<string, unknown>,
  Variants extends {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    source: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cases: Record<string, any>;
  },
  FnResult extends Record<string, unknown> = Record<string, unknown>,
>(config: {
  input?: Input;
  extra?: Input;
  facets?: Facets;
  traits?: unknown[];
  variant?: Variants;
  impl?:
    | Record<
        string,
        (
          input: InferInput<Input>,
          facets: InferFacets<Facets>,
        ) => void | Record<string, unknown>
      >
    | ((
        input: InferInput<Input>,
        facets: InferFacets<Facets>,
      ) => void | Record<string, unknown>);
  fn?: (
    input: InferInput<Input>,
    facets: InferFacets<Facets>,
  ) => FnResult | void;
  init?: (data: unknown) => unknown;
}): Model<Input, Facets, Variants, FnResult> {
  const descriptor = analyzeModel(config);
  return {
    config,
    init: config.init || (() => ({})),
    $descriptor: descriptor,
  } as unknown as Model<Input, Facets, Variants, FnResult>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function implement<S extends Record<string, any>>(
  facet: Facet<S>,
  implementation: InferImplementation<S>,
) {
  return {
    type: "implementation",
    facet,
    impl: implementation,
  };
}

function analyzeModel(config: {
  input?: Record<string, any>;
  extra?: Record<string, any>;
  facets?: Record<string, any>;
  variant?: { cases: Record<string, any> };
}): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // 1. Analyze Inputs/Extras
  const fields = { ...config.input, ...config.extra };
  for (const [key, def] of Object.entries(fields)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fieldDef = def as any;
    let kind: "store" | "event" | "ref" | "array" = "store";
    let initial = fieldDef;

    if (
      fieldDef &&
      typeof fieldDef === "object" &&
      "type" in fieldDef &&
      ["store", "event", "array", "ref"].includes(fieldDef.type)
    ) {
      kind = fieldDef.type;
      if (kind === "ref") {
        initial = fieldDef;
      } else {
        initial = fieldDef.initial;
      }
    } else if (
      fieldDef &&
      typeof fieldDef === "object" &&
      fieldDef.$descriptor &&
      fieldDef.$descriptor.type === "model"
    ) {
      kind = "ref";
    }

    schema[key] = {
      kind,
      offset: currentOffset++,
      initial,
    };
  }

  // 2. Analyze Facets
  if (config.facets) {
    for (const [key, facetDef] of Object.entries(config.facets)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fDef = facetDef as any;
      let descriptor: ModelDescriptor;

      if (fDef.$descriptor) {
        descriptor = fDef.$descriptor;
      } else if (fDef.shape) {
        // Recursively analyze shape
        descriptor = analyzeModel({ input: fDef.shape });
      } else {
        // Fallback for raw object shapes
        descriptor = analyzeModel({ input: fDef });
      }

      facets[key] = {
        offset: currentOffset,
        descriptor,
      };
      currentOffset += descriptor.totalSize;
    }
  }

  // 3. Analyze Variants
  let variantsDescriptor: VariantDescriptor | undefined;
  if (config.variant) {
    const tagOffset = currentOffset++;
    const cases: Record<
      string,
      { offset: Offset; descriptor: ModelDescriptor }
    > = {};

    // Analyze each variant case
    for (const [caseName, caseShape] of Object.entries(config.variant.cases)) {
      // Analyze the shape of the variant
      // Case shape can be a raw object or a Model definition
      let caseDesc: ModelDescriptor;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const shape = caseShape as any;
      if (shape.$descriptor) {
        caseDesc = shape.$descriptor;
      } else {
        // Assume it's a raw input shape for now
        caseDesc = analyzeModel({ input: shape });
      }

      cases[caseName] = {
        offset: currentOffset,
        descriptor: caseDesc,
      };

      // Concatenation Strategy: Advance offset by the size of this variant
      currentOffset += caseDesc.totalSize;
    }

    variantsDescriptor = { tagOffset, cases };
  }

  // 4. Generate Accessor Class
  const AccessorClass = generateAccessorClass({
    type: "model",
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
  });

  return {
    type: "model",
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
    AccessorClass,
  };
}

function generateAccessorClass(desc: Omit<ModelDescriptor, "AccessorClass">) {
  class GeneratedModel {
    memory: unknown[];
    baseOffset: number;
    _facets: Record<string, unknown> = {};

    constructor(memory: unknown[], baseOffset = 0) {
      this.memory = memory;
      this.baseOffset = baseOffset;
    }
  }

  // Define Getters for Fields
  for (const [key, field] of Object.entries(desc.schema)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return this.memory[this.baseOffset + field.offset];
      },
      enumerable: true,
    });
  }

  // Define Getters for Facets
  for (const [key, facet] of Object.entries(desc.facets)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        if (!this._facets[key]) {
          this._facets[key] = new facet.descriptor.AccessorClass(
            this.memory,
            this.baseOffset + facet.offset,
          );
        }
        return this._facets[key];
      },
      enumerable: false,
    });
  }

  return GeneratedModel as unknown as new (
    memory: unknown[],
    baseOffset?: number,
  ) => unknown;
}
```

**Key Observations:**

**Interface Definitions:**

- [`Offset`](packages/core-advanced/src/model.ts:39) - Type alias for `number` representing memory offset
- [`FieldDescriptor`](packages/core-advanced/src/model.ts:41-45) - Describes a field with kind, offset, and initial value
- [`FacetDescriptor`](packages/core-advanced/src/model.ts:47-50) - Describes a facet with offset and nested descriptor
- [`VariantDescriptor`](packages/core-advanced/src/model.ts:52-55) - Describes variants with tagOffset and cases mapping
- [`ModelDescriptor`](packages/core-advanced/src/model.ts:57-64) - Complete descriptor containing schema, facets, variants, totalSize, and AccessorClass
- [`Model<T>`](packages/core-advanced/src/model.ts:66-114) - Main model interface with config, init, and \_InstanceType

**[`model()`](packages/core-advanced/src/model.ts:116-156) Function:**

- Accepts config with `input`, `extra`, `facets`, `traits`, `variant`, `impl`, `fn`, `init`
- Calls [`analyzeModel()`](packages/core-advanced/src/model.ts:170-294) to generate the descriptor
- Returns a Model object with `$descriptor` attached

**[`analyzeModel()`](packages/core-advanced/src/model.ts:170-294) - Static Analysis Logic:**

- **Step 1: Analyze Inputs/Extras** (lines 180-214)
  - Merges `input` and `extra` into `fields`
  - **Runtime loop**: `for (const [key, def] of Object.entries(fields))` (line 182)
  - Detects field kind (`store`, `event`, `array`, `ref`) by checking `fieldDef.type`
  - Increments `currentOffset` for each field
  - Creates [`FieldDescriptor`](packages/core-advanced/src/model.ts:41-45) entries in `schema`

- **Step 2: Analyze Facets** (lines 216-239)
  - **Runtime loop**: `for (const [key, facetDef] of Object.entries(config.facets))` (line 218)
  - Recursively analyzes facet shapes via [`analyzeModel()`](packages/core-advanced/src/model.ts:170-294)
  - Advances `currentOffset` by `descriptor.totalSize`

- **Step 3: Analyze Variants** (lines 241-275)
  - **Runtime loop**: `for (const [caseName, caseShape] of Object.entries(config.variant.cases))` (line 251)
  - Assigns tagOffset and analyzes each case
  - Uses **concatenation strategy** for variant memory layout
  - Advances offset by each case's totalSize

- **Step 4: Generate Accessor Class** (lines 277-293)
  - Calls [`generateAccessorClass()`](packages/core-advanced/src/model.ts:296-338) which defines getters dynamically

**[`generateAccessorClass()`](packages/core-advanced/src/model.ts:296-338):**

- Creates a `GeneratedModel` class with `memory`, `baseOffset`, `_facets`
- **Runtime loop**: Defines getters for each field in schema (lines 309-316)
- **Runtime loop**: Defines lazy-initializing getters for facets (lines 318-332)

**Critical Runtime Loops in `analyzeModel`:**
| Line | Loop | Purpose |
|------|------|---------|
| 182 | `Object.entries(fields)` | Analyze input/extra fields |
| 218 | `Object.entries(config.facets)` | Analyze facets recursively |
| 251 | `Object.entries(config.variant.cases)` | Analyze variant cases |
| 309 | `Object.entries(desc.schema)` | Generate field getters |
| 319 | `Object.entries(desc.facets)` | Generate facet getters |

---

### 3. [`packages/core-advanced/src/instance.ts`](packages/core-advanced/src/instance.ts)

**Complete Code:**

```typescript
import {
  createStore,
  createEvent,
  combine,
  sample,
  Store,
  Event,
  is,
  clearNode,
  StoreWritable,
  EventCallable,
  createNode,
  withRegion,
} from "effector";
import {
  Model,
  InferConfigInput,
  InferInput,
  InferFacets,
  ModelDescriptor,
  VariantDescriptor,
} from "./model";
import { StoreDef, ArrayDef, isRef } from "./define";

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

type WritableStore<T> = StoreWritable<T> & { rehydrate: EventCallable<T> };

function createWritableStore<T>(
  initial: T,
  config?: { skipVoid?: boolean },
): WritableStore<T> {
  const $store = createStore(initial, config);
  const rehydrate = createEvent<T>();
  $store.on(rehydrate, (_, payload) => payload);
  ($store as unknown as { rehydrate: EventCallable<T> }).rehydrate = rehydrate;
  return $store as WritableStore<T>;
}

export function create<
  Input extends Record<string, unknown>,
  Facets extends Record<string, unknown>,
  Variants extends {
    source: unknown;
    cases: Record<string, (val: any) => boolean>;
  },
  FnResult = Record<string, unknown>,
>(
  modelDef: Model<Input, Facets, Variants, FnResult>,
  config: {
    input?: InferConfigInput<Input>;
    state?: Record<string, unknown>;
  } = {},
): Model<Input, Facets, Variants, FnResult>["_InstanceType"] {
  const { config: modelConfig, $descriptor } = modelDef;

  if (!$descriptor) {
    throw new Error(
      'Model descriptor not found. Ensure the model is created with the latest version of "model" function.',
    );
  }

  const instanceNode = createNode();

  return withRegion(instanceNode, () => {
    // 1. Memory Allocation (Fixed Size)
    const memory = new Array($descriptor.totalSize);

    // Create updates event for fine-grained subscriptions
    const $$updates = createEvent<number>();

    // 2. Initialize Slots (Hydration - Linear Pass)
    initializeState($descriptor, memory, 0, config, $$updates);

    // 3. Create Accessor Instance (Proxy to memory)
    const instance = new $descriptor.AccessorClass(memory, 0) as any;

    // 4. Variant Logic Setup (Active Tag)
    let $activeVariant: Store<string | null> = createStore<string | null>(
      null,
      {
        skipVoid: false,
      },
    );
    const variantEvents: Record<
      string,
      { enter: Event<void>; leave: Event<void> }
    > = {};

    // 4.1 Variant Source Logic
    if (modelConfig.variant && $descriptor.variants) {
      const { source, cases } = modelConfig.variant;
      const sourceFn = source as (input: unknown) => unknown;

      // We pass 'instance' as the input to sourceFn.
      const sourceValue = sourceFn(instance);

      let $source: Store<unknown>;
      if (is.store(sourceValue)) {
        $source = sourceValue as Store<unknown>;
      } else {
        $source = createStore(sourceValue, { skipVoid: false });
      }

      $activeVariant = $source.map((val: unknown) => {
        for (const [name, check] of Object.entries(cases)) {
          if ((check as (v: unknown) => boolean)(val)) return name;
        }
        return null;
      });

      // Place the active variant tag in memory
      memory[$descriptor.variants.tagOffset] = $activeVariant;

      const $prevVariant = createStore<string | null>(null, {
        skipVoid: false,
      });

      const variantTransition = sample({
        clock: $activeVariant,
        source: $prevVariant,
        fn: (prev, current) => ({ prev, current }),
      });

      sample({
        clock: variantTransition,
        fn: ({ current }) => current,
        target: $prevVariant,
      });

      for (const caseName of Object.keys(cases)) {
        const enter = createEvent<void>();
        const leave = createEvent<void>();
        variantEvents[caseName] = { enter, leave };

        sample({
          clock: variantTransition,
          filter: ({ current }) => current === caseName,
          target: enter,
        });

        sample({
          clock: variantTransition,
          filter: ({ prev, current }) =>
            prev === caseName && current !== caseName,
          target: leave,
        });
      }
    }

    // 5. Run Implementations (Behavior)
    // 5.1 Main Logic (fn)
    let fnResult: Record<string, unknown> = {};
    if (modelConfig.fn) {
      fnResult =
        (modelConfig.fn(
          instance as unknown as InferInput<Input>,
          instance as unknown as InferFacets<Facets>,
        ) as Record<string, unknown>) || {};
    }

    // 5.2 Variant Logic (impl)
    const variantImpls: Record<string, Record<string, unknown>> = {};
    if (modelConfig.impl) {
      if (typeof modelConfig.impl === "function") {
        const implResult = (modelConfig.impl as any)(
          instance as unknown as InferInput<Input>,
          instance as unknown as InferFacets<Facets>,
        ) as Record<string, unknown>;
        fnResult = { ...fnResult, ...implResult };
      } else {
        for (const [variantName, implFn] of Object.entries(modelConfig.impl)) {
          variantImpls[variantName] = (implFn as any)(
            instance as unknown as InferInput<Input>,
            instance as unknown as InferFacets<Facets>,
          );
        }
      }
    }
    // Bind fnResult to instance before linking memory, so refs can resolve against it
    const reserved = new Set([
      "facets",
      "destroy",
      "variant",
      "activeVariant",
      "input",
      "getVariant",
      "__impls",
      "__fn",
      "$$updates",
    ]);
    for (const [key, value] of Object.entries(fnResult)) {
      if (!reserved.has(key) && !(key in instance)) {
        Object.defineProperty(instance, key, {
          value,
          enumerable: true,
          writable: true,
        });
      }
    }

    // 6. Bind Logic to Memory (The "Linker")
    bindLogicToMemory(
      $descriptor,
      memory,
      0,
      fnResult,
      variantImpls,
      instance,
      $activeVariant,
      instance, // Pass instance as rootInstance
    );

    // 7. Finalize Instance Object (Compat props)
    const destroy = () => {
      const fnRes = fnResult as unknown as { destroy?: () => void };
      if (typeof fnRes.destroy === "function") {
        fnRes.destroy();
      }

      // Cleanup memory items
      for (const val of memory) {
        if (
          val &&
          typeof val === "object" &&
          typeof (val as any).destroy === "function"
        ) {
          (val as any).destroy();
        } else if (is.store(val)) {
          const state = (val as Store<unknown>).getState();
          if (Array.isArray(state)) {
            for (const item of state) {
              if (
                item &&
                typeof item === "object" &&
                typeof (item as any).destroy === "function"
              ) {
                (item as any).destroy();
              }
            }
          } else if (
            state &&
            typeof state === "object" &&
            typeof (state as any).destroy === "function"
          ) {
            (state as any).destroy();
          }
        }
      }

      clearNode(instanceNode);
    };

    const facetsMap: Record<string, unknown> = {};
    if ($descriptor.facets) {
      for (const key of Object.keys($descriptor.facets)) {
        Object.defineProperty(facetsMap, key, {
          get: () => instance[key],
          enumerable: true,
        });
      }
    }

    const getVariant = (name: string) => {
      if (!$descriptor.variants || !$descriptor.variants.cases[name]) {
        return null;
      }
      const variantInfo = $descriptor.variants.cases[name];
      const Accessor = variantInfo.descriptor.AccessorClass;
      return new Accessor(memory, variantInfo.offset);
    };

    Object.defineProperties(instance, {
      facets: { value: facetsMap, enumerable: true },
      destroy: { value: destroy, enumerable: false },
      variant: { value: variantEvents, enumerable: false },
      activeVariant: { value: $activeVariant, enumerable: true },
      input: { value: instance, enumerable: false },
      getVariant: { value: getVariant, enumerable: false },
      __impls: { value: variantImpls, enumerable: false },
      __fn: { value: fnResult, enumerable: false },
      $$updates: { value: $$updates, enumerable: true },
    });

    return instance;
  });
}

// --- Helpers ---
function initializeState(
  descriptor: ModelDescriptor,
  memory: unknown[],
  baseOffset: number,
  config: { input?: any; state?: any },
  updates?: EventCallable<number>,
) {
  for (const [key, field] of Object.entries(descriptor.schema)) {
    const offset = baseOffset + field.offset;
    const val = config.input?.[key];

    if (field.kind === "store") {
      const initial = val !== undefined ? val : field.initial;
      if (is.store(initial)) {
        memory[offset] = initial;
      } else {
        memory[offset] = createWritableStore(initial, { skipVoid: false });
        if (updates) {
          memory[offset] = wrapStoreWithUpdates(
            memory[offset] as WritableStore<unknown>,
            offset,
            updates,
          );
        }
      }
    } else if (field.kind === "event") {
      memory[offset] = createEvent();
    } else if (field.kind === "array") {
      const initial = val !== undefined ? val : field.initial;
      memory[offset] = createWritableStore(
        Array.isArray(initial) ? initial : [],
        { skipVoid: false },
      );
      if (updates) {
        memory[offset] = wrapStoreWithUpdates(
          memory[offset] as WritableStore<unknown>,
          offset,
          updates,
        );
      }
    } else if (field.kind === "ref") {
      memory[offset] = val !== undefined ? val : field.initial;
    }
  }

  if (descriptor.facets) {
    for (const [key, facetDesc] of Object.entries(descriptor.facets)) {
      initializeState(
        facetDesc.descriptor,
        memory,
        baseOffset + facetDesc.offset,
        { input: config.state?.[key] },
        updates,
      );
    }
  }

  if (descriptor.variants) {
    memory[baseOffset + descriptor.variants.tagOffset] = createStore(null);
    for (const [caseName, caseInfo] of Object.entries(
      descriptor.variants.cases,
    )) {
      initializeState(
        caseInfo.descriptor,
        memory,
        baseOffset + caseInfo.offset,
        {},
        updates,
      );
    }
  }
}

function bindLogicToMemory(
  descriptor: ModelDescriptor,
  memory: unknown[],
  baseOffset: number,
  fnResult: Record<string, unknown>,
  variantImpls: Record<string, Record<string, unknown>>,
  instance: any,
  $activeVariant: Store<string | null>,
  rootInstance: any = instance,
) {
  // 1. Schema Fields
  for (const [key, field] of Object.entries(descriptor.schema)) {
    const offset = baseOffset + field.offset;

    // Resolve ref tags
    if (field.kind === "ref") {
      const val = memory[offset];
      if (isRef(val) && val.kind === "tag" && val.name) {
        // Look up in root instance
        if (rootInstance[val.name]) {
          memory[offset] = rootInstance[val.name];
        }
      }
    }

    let baseOverride = fnResult[key];
    if (fnResult.impl && (fnResult.impl as any)[key]) {
      baseOverride = (fnResult.impl as any)[key];
    }

    if (baseOverride !== undefined) {
      baseOverride = normalizeValue(baseOverride);
      memory[offset] = baseOverride;
    }

    // Collect variant overrides for multiplexing
    const variantsForField: Record<string, unknown> = {};
    for (const [vName, vImpl] of Object.entries(variantImpls)) {
      const val = normalizeValue(((vImpl?.impl as any) || vImpl || {})[key]);
      if (val !== undefined) {
        variantsForField[vName] = val;
      }
    }

    // Reactive Multiplexing (Stores)
    if (
      Object.keys(variantsForField).length > 0 &&
      (field.kind === "store" || field.kind === "array")
    ) {
      const names = Object.keys(variantsForField).filter((n) =>
        is.store(variantsForField[n]),
      );
      if (names.length > 0) {
        const baseStore = memory[offset] as Store<unknown>;

        memory[offset] = combine(
          [
            $activeVariant,
            baseStore,
            ...names.map((n) => variantsForField[n] as Store<unknown>),
          ],
          ([active, baseVal, ...vals]) => {
            const idx = names.indexOf(active as string);
            if (idx !== -1) return vals[idx];
            return baseVal;
          },
          { skipVoid: false },
        );

        if ((baseStore as any).rehydrate) {
          const rehydrate = createEvent();
          (memory[offset] as any).rehydrate = rehydrate;
          sample({ clock: rehydrate, target: (baseStore as any).rehydrate });
        }
      }
    }

    // Reactive Multiplexing (Events)
    if (Object.keys(variantsForField).length > 0 && field.kind === "event") {
      const names = Object.keys(variantsForField).filter((n) =>
        is.event(variantsForField[n]),
      );
      if (names.length > 0) {
        const rootEvent = memory[offset] as Event<unknown>;
        for (const name of names) {
          sample({
            clock: rootEvent,
            filter: $activeVariant.map((v) => v === name),
            target: variantsForField[name] as EventCallable<unknown>,
          });
        }
      }
    }
  }

  // 2. Facets
  if (descriptor.facets) {
    for (const [key, facetDesc] of Object.entries(descriptor.facets)) {
      const facetFnResult = (fnResult[key] || {}) as Record<string, unknown>;
      const facetVariantImpls: Record<string, Record<string, unknown>> = {};
      for (const [vName, vImpl] of Object.entries(variantImpls)) {
        if (vImpl && (vImpl as any)[key]) {
          facetVariantImpls[vName] = (vImpl as any)[key];
        }
      }

      bindLogicToMemory(
        facetDesc.descriptor,
        memory,
        baseOffset + facetDesc.offset,
        ((facetFnResult as any).impl || facetFnResult || {}) as Record<
          string,
          unknown
        >,
        facetVariantImpls,
        instance[key],
        $activeVariant,
        rootInstance,
      );
    }
  }

  // 3. Variants
  if (descriptor.variants) {
    for (const [caseName, caseInfo] of Object.entries(
      descriptor.variants.cases,
    )) {
      const caseImpl = variantImpls[caseName] || {};
      bindLogicToMemory(
        caseInfo.descriptor,
        memory,
        baseOffset + caseInfo.offset,
        caseImpl as Record<string, unknown>,
        {},
        {},
        $activeVariant,
        rootInstance,
      );
    }
  }
}

function normalizeValue(val: any) {
  if (
    val &&
    typeof val === "object" &&
    "type" in val &&
    (val.type === "store" || val.type === "array")
  ) {
    const initial =
      val.initial === undefined && val.type === "array" ? [] : val.initial;
    return createWritableStore(initial, { skipVoid: false });
  }
  if (val && typeof val === "object" && "type" in val && val.type === "event") {
    return createEvent();
  }
  return val;
}
```

**Key Observations:**

**Helper Functions:**

- [`wrapStoreWithUpdates()`](packages/core-advanced/src/instance.ts:25-38) - Wraps store to emit offset on changes via `$$updates` event
- [`createWritableStore()`](packages/core-advanced/src/instance.ts:42-51) - Creates a store with attached `rehydrate` event

**[`create()`](packages/core-advanced/src/instance.ts:53-300) - Main Instantiation Function:**

| Step | Description                                                                       | Lines   |
| ---- | --------------------------------------------------------------------------------- | ------- |
| 1    | **Memory Allocation** - Fixed size array based on `$descriptor.totalSize`         | 80      |
| 2    | **Initialize Slots** - Calls `initializeState()` (runtime loop)                   | 86      |
| 3    | **Create Accessor Instance** - Instantiates pre-generated `AccessorClass`         | 89      |
| 4    | **Variant Logic Setup** - Creates `$activeVariant` store and `enter/leave` events | 92-162  |
| 5    | **Run Implementations** - Executes `fn` and `impl` to get behavior                | 164-213 |
| 6    | **Bind Logic to Memory** - Calls `bindLogicToMemory()` (runtime loops)            | 216-225 |
| 7    | **Finalize Instance** - Adds `destroy`, `facets`, `$$updates`, etc.               | 228-298 |

**Memory Allocation Logic:**

- Line 80: `const memory = new Array($descriptor.totalSize)` - **Fixed-size allocation** (no runtime loops here)
- The totalSize is pre-calculated in [`analyzeModel()`](packages/core-advanced/src/model.ts:170-294)

**Runtime Loops in `create()`:**
| Line | Loop | Purpose |
|------|------|---------|
| 119 | `Object.entries(cases)` | Find matching variant from source value |
| 144 | `Object.keys(cases)` | Create enter/leave events for each variant |
| 185 | `Object.entries(modelConfig.impl)` | Run variant-specific implementations |
| 205 | `Object.entries(fnResult)` | Bind fnResult properties to instance |
| 234 | `for (const val of memory)` | Destroy loop for cleanup |
| 269 | `Object.keys($descriptor.facets)` | Create facetsMap getters |

**[`initializeState()`](packages/core-advanced/src/instance.ts:303-374) - Runtime Loops:**
| Line | Loop | Purpose |
|------|------|---------|
| 310 | `Object.entries(descriptor.schema)` | Initialize each field (store/event/array/ref) |
| 349 | `Object.entries(descriptor.facets)` | Recursively initialize facets |
| 363 | `Object.entries(descriptor.variants.cases)` | Initialize variant cases |

**[`bindLogicToMemory()`](packages/core-advanced/src/instance.ts:376-516) - Runtime Loops:**
| Line | Loop | Purpose |
|------|------|---------|
| 387 | `Object.entries(descriptor.schema)` | Bind logic to each field |
| 414 | `Object.entries(variantImpls)` | Collect variant overrides for multiplexing |
| 473 | `Object.entries(descriptor.facets)` | Recursively bind facet logic |
| 477 | `Object.entries(variantImpls)` | Collect facet variant impls |
| 501 | `Object.entries(descriptor.variants.cases)` | Bind logic to variant cases |

**Override Handling (Runtime):**

1. Line 391-399: Resolves ref tags against `rootInstance`
2. Line 401-409: Applies base overrides from `fnResult`
3. Line 412-418: Collects variant-specific overrides
4. Line 421-451: Creates reactive multiplexing for stores with variants
5. Line 454-468: Creates reactive multiplexing for events with variants

---

### Summary of Runtime Loops (Target for AOT Elimination)

**In `analyzeModel()` (Model definition time):**

- Currently runtime loops → **Should stay** (this is the compilation phase)

**In `create()` (Model instantiation time):**
| Location | Loop | Can be AOT? |
|----------|------|-------------|
| `initializeState()` | `Object.entries(descriptor.schema)` | **Yes** - Can pre-generate initialization code |
| `initializeState()` | `Object.entries(descriptor.facets)` | **Yes** - Recursive can be pre-generated |
| `initializeState()` | `Object.entries(descriptor.variants.cases)` | **Yes** - Can pre-generate |
| `bindLogicToMemory()` | `Object.entries(descriptor.schema)` | **Yes** - Can pre-generate binding code |
| `bindLogicToMemory()` | `Object.entries(variantImpls)` | **Yes** - Can pre-generate variant switch |
| `bindLogicToMemory()` | `Object.entries(descriptor.facets)` | **Yes** - Recursive can be pre-generated |
| `bindLogicToMemory()` | `Object.entries(descriptor.variants.cases)` | **Yes** - Can pre-generate |
| `create()` variant setup | `Object.keys(cases)` | **Maybe** - Dynamic event creation may need runtime |

---

### Additional Context: [`packages/core-advanced/src/facet.ts`](packages/core-advanced/src/facet.ts)

```typescript
import { StoreWritable, EventCallable } from "effector";
import { StoreDef, EventDef, RefDef, ArrayDef } from "./define";

export interface FacetShape {
  [key: string]:
    | StoreDef<unknown>
    | EventDef<unknown>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    | Facet<any>
    | RefDef
    | ArrayDef<unknown>;
}

export type InferFacetCtx<S extends FacetShape> = {
  [K in keyof S]: S[K] extends StoreDef<infer T>
    ? StoreWritable<T>
    : S[K] extends ArrayDef<infer T>
      ? StoreWritable<T[]>
      : S[K] extends EventDef<infer T>
        ? EventCallable<T>
        : S[K] extends Facet<infer FS>
          ? InferFacetCtx<FS>
          : S[K] extends RefDef
            ? StoreWritable<unknown>
            : unknown;
};

export type Facet<S extends FacetShape> = {
  type: "facet";
  shape: S;
  _linker?: (ctx: InferFacetCtx<S>) => void;
  use: (linker: (ctx: InferFacetCtx<S>) => void) => Facet<S>;
};

export function facet<S extends FacetShape>(shape: S): Facet<S> {
  const f: Facet<S> = {
    type: "facet",
    shape,
    use: (linker) => {
      f._linker = linker;
      return f;
    },
  };
  return f;
}
```

**Key Interfaces:**

- [`FacetShape`](packages/core-advanced/src/facet.ts:4-12) - Union type of allowed facet field types
- [`InferFacetCtx<S>`](packages/core-advanced/src/facet.ts:14-26) - Type mapping from facet shape to effector units
- [`Facet<S>`](packages/core-advanced/src/facet.ts:28-33) - Main facet type with optional `_linker`

---

This baseline analysis identifies exactly which runtime loops need to be eliminated for AOT compilation, as outlined in the Harvard Unification Plan Phase 3. The main targets are the loops in [`initializeState()`](packages/core-advanced/src/instance.ts:303-374) and [`bindLogicToMemory()`](packages/core-advanced/src/instance.ts:376-516), which can be pre-generated during the [`analyzeModel()`](packages/core-advanced/src/model.ts:170-294) phase.

---

I've analyzed and summarized the complete baseline implementation of the three core files:

## Summary

### 1. **[`define.ts`](packages/core-advanced/src/define.ts)**

- Defines descriptor types: [`StoreDef<T>`](packages/core-advanced/src/define.ts:1-5), [`EventDef<T>`](packages/core-advanced/src/define.ts:7-10), [`ArrayDef<T>`](packages/core-advanced/src/define.ts:12-16), [`RefDef`](packages/core-advanced/src/define.ts:18-22)
- Factory object [`define`](packages/core-advanced/src/define.ts:23-35) with methods: `store()`, `event()`, `array()`
- Reference helpers: [`ref.self`](packages/core-advanced/src/define.ts:38), [`ref.tag(name)`](packages/core-advanced/src/define.ts:39)
- **Missing for refactoring**: `val`, `derived`, `effect` factory methods

### 2. **[`model.ts`](packages/core-advanced/src/model.ts)**

- **[`model()`](packages/core-advanced/src/model.ts:116-156)**: Creates model definitions, calls [`analyzeModel()`](packages/core-advanced/src/model.ts:170-294)
- **[`analyzeModel()`](packages/core-advanced/src/model.ts:170-294)**: Static analysis that:
  1. Analyzes input/extra fields (runtime loop at line 182)
  2. Analyzes facets recursively (runtime loop at line 218)
  3. Analyzes variants with concatenation strategy (runtime loop at line 251)
  4. Generates accessor class with dynamic getters (runtime loops at lines 309, 319)
- Returns [`ModelDescriptor`](packages/core-advanced/src/model.ts:57-64) with `totalSize`, `schema`, `facets`, `variants`, `AccessorClass`

### 3. **[`instance.ts`](packages/core-advanced/src/instance.ts)**

- **[`create()`](packages/core-advanced/src/instance.ts:53-300)**: Instantiates models with 7 steps:
  1. Fixed-size memory allocation (`new Array(totalSize)`)
  2. [`initializeState()`](packages/core-advanced/src/instance.ts:303-374) - recursive initialization with runtime loops
  3. Accessor instance creation
  4. Variant logic setup with enter/leave events
  5. Run implementations (`fn` and `impl`)
  6. [`bindLogicToMemory()`](packages/core-advanced/src/instance.ts:376-516) - recursive binding with runtime loops
  7. Finalize with `destroy`, `$$updates`, etc.

**Runtime Loops Targeted for AOT Elimination:**
| Function | Loop Lines | Purpose |
|----------|------------|---------|
| `initializeState()` | 310, 349, 363 | Initialize fields, facets, variants |
| `bindLogicToMemory()` | 387, 414, 473, 501 | Bind logic, collect variants, recursive binding |

The complete code content for all files has been provided above.
