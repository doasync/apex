import {
  is,
  sample,
  scopeBind,
  createEffect,
  type Store,
  type StoreWritable,
  type EventCallable,
  type Effect,
  type Unit,
} from 'effector';
import { RAW_UNIT } from './lifecycle';

// ============================================================================
// 1. TYPE HELPERS
// ============================================================================

/**
 * Shape - A record of effector units (stores, events, effects)
 * Used to type the source and target configurations
 */
export type Shape = Record<string, any>;

/**
 * BoundTargets - A proxy object that queues operations instead of executing them
 * Each key is a function that accepts a payload for the corresponding target unit
 */
export type BoundTargets<T extends Shape> = {
  [K in keyof T]: {
    (payload?: InferPayload<T[K]>): void;
  };
};

/**
 * InferPayload - Infer the payload type from an effector unit
 * - StoreWritable: new value for the store
 * - EventCallable: payload for the event
 * - Effect: parameters for the effect
 */
type InferPayload<U> =
  U extends StoreWritable<infer V>
    ? V
    : U extends EventCallable<infer P>
      ? P
      : U extends Effect<infer P, any, any>
        ? P
        : any;

/**
 * StateOf - Extract the state type from a Shape
 * Recursively extracts values from stores, leaves other units as-is
 */
export type StateOf<S extends Shape> =
  S extends Record<string, infer U>
    ? U extends Store<infer V>
      ? V
      : U extends Record<string, any>
        ? StateOf<U>
        : unknown
    : never;

/**
 * TypeGuard - A function type for filtering values
 * Similar to effector's filter type guard
 */
export type TypeGuard = (value: any) => boolean;

/**
 * ClockPayload - Type alias for the payload from clock units
 */
export type ClockPayload = any;

/**
 * PayloadForSingleTarget - Return type when commit returns a single target payload
 */
export type PayloadForSingleTarget = any;

// ============================================================================
// 2. OPERATION QUEUE TYPES
// ============================================================================

/**
 * QueuedOperation - Represents a single operation to be applied
 * Queued during commit execution and applied atomically afterwards
 */
interface QueuedOperation {
  /** The target unit to apply the operation to */
  target: StoreWritable<any> | EventCallable<any> | Effect<any, any, any>;
  /** The payload to apply (new value for store, params for event/effect) */
  payload?: any;
  /** Whether this is a store update (vs event trigger or effect call) */
  isStoreUpdate?: boolean;
}

/**
 * OperationQueue - A queue of operations to be applied
 * Created fresh for each action execution
 */
type OperationQueue = QueuedOperation[];

// ============================================================================
// 3. PROXY-BASED TARGET CREATION
// ============================================================================

/**
 * Creates a proxy object that queues operations instead of executing them
 *
 * @param targets - The target units (stores, events, effects)
 * @param queue - The operation queue to append to
 * @returns A proxy object with function properties that queue operations
 */
function createTargetProxy<T extends Shape>(targets: T, queue: OperationQueue): BoundTargets<T> {
  const proxy: any = {};

  for (const key in targets) {
    const target = targets[key];

    proxy[key] = (payload?: any) => {
      // Determine the type of target and queue accordingly
      if (is.effect(target)) {
        queue.push({
          target: target as Effect<any, any, any>,
          payload,
          isStoreUpdate: false,
        });
      } else if (is.event(target)) {
        queue.push({
          target: target as EventCallable<any>,
          payload,
          isStoreUpdate: false,
        });
      } else if (is.store(target)) {
        queue.push({
          target: target as StoreWritable<any>,
          payload,
          isStoreUpdate: true,
        });
      } else {
        console.warn(
          `[action] Invalid target type for key '${key}'. Expected Store, Event, or Effect.`,
        );
      }
    };
  }

  return proxy as BoundTargets<T>;
}

// ============================================================================
// 4. OPERATION APPLICATION
// ============================================================================

/**
 * Applies all queued operations atomically
 * Operations are applied in the order they were queued
 *
 * @param queue - The operation queue to apply
 */
function applyOperations(queue: OperationQueue): void {
  console.log('[applyOperations] applying', queue.length, 'operations');
  for (const op of queue) {
    if (!op.target) {
      console.log('[applyOperations] skipping op with no target');
      continue;
    }

    console.log('[applyOperations] applying op:', {
      targetType: is.store(op.target) ? 'store' : is.event(op.target) ? 'event' : is.effect(op.target) ? 'effect' : 'unknown',
      targetName: (op.target as any).shortName || 'unnamed',
      targetId: (op.target as any).graphite?.id,
      payload: op.payload,
      isStoreUpdate: op.isStoreUpdate,
    });

    // In Effector 23, scopeBind ensures imperative triggers remain within current scope/transaction
    console.log('[applyOperations] scopeBinding target...');
    const trigger = scopeBind(op.target, { safe: true });
    console.log('[applyOperations] scopeBind returned:', !!trigger);

    if (is.store(op.target)) {
      if (typeof op.target.setState === 'function') {
        console.log('[applyOperations] using setState for store');
        op.target.setState(op.payload);
      } else {
        console.log('[applyOperations] triggering store update via scopeBound trigger');
        trigger(op.payload);
      }
    } else {
      console.log('[applyOperations] triggering event/effect via scopeBound trigger');
      const result = trigger(op.payload);
      console.log('[applyOperations] trigger returned:', result);
    }
  }
}

// ============================================================================
// 5. ACTION CONFIGURATION TYPE
// ============================================================================

/**
 * ActionConfig - Configuration object for the action helper
 *
 * @template S - Source shape type (stores to read from)
 * @template T - Target shape type (stores/events/effects to write to)
 */
export interface ActionConfig<S extends Shape, T extends Shape> {
  /**
   * Trigger unit(s) that initiate the action
   * Can be a single unit or an array of units
   * If omitted, the action will not be automatically triggered
   */
  clock?: Unit<any> | Unit<any>[];

  /**
   * Source stores to read values from
   * The values are collected when clock fires and passed to commit
   */
  source?: S;

  /**
   * Target units to write to
   * Must be StoreWritable, EventCallable, or Effect
   */
  target: T;

  /**
   * Optional filter function
   * If provided, only executes commit when filter returns true
   */
  filter?: TypeGuard;

  /**
   * Transaction commit function
   * Receives a proxy target holder, source state, and clock payload
   * All operations on the target holder are queued and applied atomically
   *
   * @param holder - Proxy object that queues operations
   * @param state - Values read from source
   * @param payload - Payload from clock
   */
  commit: (
    holder: BoundTargets<T>,
    state: StateOf<S>,
    payload: ClockPayload,
  ) => void | PayloadForSingleTarget;
}

// ============================================================================
// 6. ACTION FUNCTION
// ============================================================================

/**
 * action - A helper for transactional logic in effector
 *
 * Provides a clean alternative to complex sample/split chains by:
 * 1. Reading from source stores when clock fires
 * 2. Executing a commit function with a proxy target holder
 * 3. Queuing all target operations in the holder
 * 4. Applying all queued operations atomically after commit returns
 *
 * @template S - Source shape type
 * @template T - Target shape type
 * @param config - Action configuration
 */
export function action<S extends Shape, T extends Shape>(config: ActionConfig<S, T>): void {
  const { clock, source, target, filter, commit } = config;

  const unwrap = (u: any) => (u && u[RAW_UNIT] ? u[RAW_UNIT] : u);

  // Unwrap target units
  const unwrappedTarget: any = {};
  for (const key in target) {
    unwrappedTarget[key] = unwrap(target[key]);
  }

  // Unwrap source if it's a record or a unit
  let unwrappedSource: any = undefined;
  if (source) {
    if (typeof source === 'object' && !is.unit(source)) {
      unwrappedSource = {};
      for (const key in source) {
        unwrappedSource[key] = unwrap(source[key]);
      }
    } else {
      unwrappedSource = unwrap(source);
    }
  }

  // If clock is provided, set up sample-based triggering
  if (clock) {
    const hasSource = unwrappedSource !== undefined;

    // Internal effect to handle scoped execution
    const runnerFx = createEffect((args: { source: any; clock: any }) => {
      const { source: sourceValue, clock: payload } = args;
      const queue: OperationQueue = [];
      const holder = createTargetProxy<T>(unwrappedTarget, queue);

      const result = commit(holder, sourceValue, payload);

      if (result !== undefined && Object.keys(unwrappedTarget).length === 1) {
        const firstTargetKey = Object.keys(unwrappedTarget)[0] as keyof T;
        const firstTarget = unwrappedTarget[firstTargetKey];
        queue.push({
          target: firstTarget,
          payload: result,
          isStoreUpdate: is.store(firstTarget),
        });
      }

      applyOperations(queue);
    });

    const unwrappedClock = Array.isArray(clock) ? clock.map(unwrap) : unwrap(clock);

    // Build sample config conditionally based on whether source is provided
    const sampleConfig: any = {
      clock: unwrappedClock,
      target: runnerFx,
    };

    if (filter) {
      sampleConfig.filter = filter;
    }

    if (hasSource) {
      sampleConfig.source = unwrappedSource;
      sampleConfig.fn = (src: any, clk: any) => {
        return { source: src, clock: clk };
      };
    } else {
      sampleConfig.fn = (payload: any) => {
        return { source: undefined, clock: payload };
      };
    }

    sample(sampleConfig);
  } else {
    console.warn('[action] No clock provided. The action will not be automatically triggered.');
  }
}

export { action as default };
