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
} from 'effector';
import {
  Model,
  InferConfigInput,
  InferInput,
  InferFacets,
  ModelDescriptor,
  VariantDescriptor,
} from './model';
import { StoreDef, ArrayDef, isRef } from './define';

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
): Model<Input, Facets, Variants, FnResult>['_InstanceType'] {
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
      if (typeof modelConfig.impl === 'function') {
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
      'facets',
      'destroy',
      'variant',
      'activeVariant',
      'input',
      'getVariant',
      '__impls',
      '__fn',
      '$$updates',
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
      if (typeof fnRes.destroy === 'function') {
        fnRes.destroy();
      }

      // Cleanup memory items
      for (const val of memory) {
        if (
          val &&
          typeof val === 'object' &&
          typeof (val as any).destroy === 'function'
        ) {
          (val as any).destroy();
        } else if (is.store(val)) {
          const state = (val as Store<unknown>).getState();
          if (Array.isArray(state)) {
            for (const item of state) {
              if (
                item &&
                typeof item === 'object' &&
                typeof (item as any).destroy === 'function'
              ) {
                (item as any).destroy();
              }
            }
          } else if (
            state &&
            typeof state === 'object' &&
            typeof (state as any).destroy === 'function'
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

    if (field.kind === 'store') {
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
    } else if (field.kind === 'event') {
      memory[offset] = createEvent();
    } else if (field.kind === 'array') {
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
    } else if (field.kind === 'ref') {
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
    if (field.kind === 'ref') {
      const val = memory[offset];
      if (isRef(val) && val.kind === 'tag' && val.name) {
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
      (field.kind === 'store' || field.kind === 'array')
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
    if (Object.keys(variantsForField).length > 0 && field.kind === 'event') {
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
    typeof val === 'object' &&
    'type' in val &&
    (val.type === 'store' || val.type === 'array')
  ) {
    const initial =
      val.initial === undefined && val.type === 'array' ? [] : val.initial;
    return createWritableStore(initial, { skipVoid: false });
  }
  if (val && typeof val === 'object' && 'type' in val && val.type === 'event') {
    return createEvent();
  }
  return val;
}
