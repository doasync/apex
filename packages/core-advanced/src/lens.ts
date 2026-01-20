import { Store, createStore, combine, is, sample } from 'effector';
import { ModelDescriptor } from './model';

export type Lens = {
  __type: 'lens';
  source: Store<Record<string, unknown>>; // The map of instances ($instances)
  state: Store<Record<string, unknown>>; // The map of instance states ($state)
  id: Store<string | null>;
  path: string[];
  fallbackValue?: unknown;
  variantName?: string;
  facetName?: string;
  $$updates?: import('effector').Event<number>;
  memory?: unknown[];
  baseOffset?: number;
  descriptor?: ModelDescriptor;
};

export interface FineGrainedLens extends Lens {
  /**
   * Subscribe to updates at a specific offset in the fixed memory array
   * @param offset - The memory offset to subscribe to
   * @returns A store that updates only when this offset changes
   */
  subscribeToOffset(offset: number): Store<unknown>;

  /**
   * Event that emits the index of the changed slot
   */
  readonly $$updates: import('effector').Event<number>;

  /**
   * Raw memory array for direct offset access
   */
  readonly memory: unknown[];

  /**
   * Base offset for this lens's memory region
   */
  readonly baseOffset: number;

  /**
   * Model descriptor for offset calculation
   */
  readonly descriptor: ModelDescriptor;
}

export function isLens(val: unknown): val is Lens {
  if (!val || typeof val !== 'object') return false;
  return (
    (val as { __type: unknown }).__type === 'lens' ||
    (is.store((val as Lens).source) &&
      is.store((val as Lens).id) &&
      Array.isArray((val as Lens).path))
  );
}

export function select(source: Lens | Store<unknown>) {
  let currentLens: Lens;

  if (isLens(source)) {
    currentLens = {
      __type: 'lens',
      source: source.source,
      state: source.state,
      id: source.id,
      path: [...(source.path || [])],
      fallbackValue: source.fallbackValue,
      variantName: source.variantName,
      facetName: source.facetName,
    };
  } else {
    const type = typeof source;
    const isNull = source === null;
    throw new Error(
      `select() source must be a Lens (from getItem). Received: ${
        isNull ? 'null' : type
      }`,
    );
  }

  const builder = {
    variant: (name: string) => {
      return select({ ...currentLens, variantName: name });
    },
    facet: (name: string) => {
      const nextPath = [...currentLens.path];
      // Facets are stored under 'facets' key in the state
      nextPath.push('facets', name);
      return select({ ...currentLens, path: nextPath, facetName: name });
    },
    path: (fn: (scope: Record<string, unknown>) => unknown) => {
      const nextPath = [...currentLens.path];
      const proxyHandler: ProxyHandler<object> = {
        get: (_: object, prop: string | symbol) => {
          if (typeof prop === 'string') {
            nextPath.push(prop);
            return new Proxy({}, proxyHandler);
          }
          return null;
        },
      };
      const proxy = new Proxy({}, proxyHandler);
      fn(proxy as Record<string, unknown>);
      return select({ ...currentLens, path: nextPath });
    },
    fallback: (val: unknown) => {
      return toStore({ ...currentLens, fallbackValue: val });
    },
  };
  return builder;
}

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

    // Check for facets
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

    // Check schema fields
    if (currentDesc.schema && currentDesc.schema[key]) {
      const fieldDesc = currentDesc.schema[key];
      currentOffset += fieldDesc.offset;
      // Continue with the rest of the path
      // For nested fields in facets, the currentDesc may have changed
    } else {
      return null; // Path not found
    }
  }

  return currentOffset;
}

function toStore(lens: Lens): Store<unknown> {
  // If lens has $$updates and memory access, use fine-grained subscription
  if (
    lens.$$updates &&
    lens.memory !== undefined &&
    lens.baseOffset !== undefined &&
    lens.path.length > 0
  ) {
    // Calculate the offset for this lens's path
    const offset = calculateOffset(lens.path, lens.baseOffset, lens.descriptor);

    if (offset !== null) {
      // Get initial value from memory
      const initialValue = lens.memory[offset];
      // Create offset-based subscription
      return createOffsetSubscription(
        lens.$$updates,
        offset,
        lens.memory,
        initialValue,
      );
    }
  }

  // Use $state for reactive updates (primitive snapshots)
  if (lens.state) {
    return combine(
      lens.state,
      lens.id,
      (stateMap, id) => {
        if (!id || !stateMap[id]) return lens.fallbackValue;

        let value: unknown = stateMap[id];

        // Traverse the path on the primitive snapshot
        for (const key of lens.path) {
          if (!value || typeof value !== 'object') return lens.fallbackValue;
          value = (value as any)[key];
        }

        return value === undefined ? lens.fallbackValue : value;
      },
      { skipVoid: false },
    );
  }

  // Fallback for old behavior (should not happen with new keyval)
  return createStore(lens.fallbackValue);
}
