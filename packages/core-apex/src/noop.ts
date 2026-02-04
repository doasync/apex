/**
 * No-op (dummy) effector units for optional dependencies.
 *
 * These units are safe to use but do nothing meaningful. They are used
 * when optional dependencies are not provided to the factory.
 */

import { createStore, createEvent, createEffect } from 'effector';
import type { Store, Event, Effect, StoreWritable, EventCallable } from 'effector';
import type { Definition } from './types';

// ============================================================================
// NO-OP STORES
// ============================================================================

/**
 * Creates a read-only no-op store that returns a default value.
 *
 * @template T - The store value type
 * @param defaultValue - The default value to return from the store
 * @returns A read-only Store that always returns the default value
 *
 * @example
 * ```ts
 * const store = noopStore(42);
 * // Store can be read, but writes are effectively no-ops
 * ```
 */
export function noopStore<T>(defaultValue: T): Store<T> {
  // Allow undefined as a valid value for optional noop stores
  return createStore(defaultValue, { skipVoid: false });
}

/**
 * Creates a writable no-op store that accepts writes but does nothing.
 *
 * @template T - The store value type
 * @param defaultValue - The default value to return from the store
 * @returns A writable StoreWritable that accepts writes but doesn't persist them
 *
 * @example
 * ```ts
 * const store = noopStoreWritable(42);
 * store.setState(100); // No-op - value remains 42
 * ```
 */
export function noopStoreWritable<T>(defaultValue: T): StoreWritable<T> {
  const store = createStore(defaultValue, { skipVoid: false });
  // The store is writable but writes are effectively no-ops
  return store;
}

// ============================================================================
// NO-OP EVENTS
// ============================================================================

/**
 * Creates a no-op event that can be listened to but never fires.
 *
 * @template T - The event payload type
 * @returns An Event that can be watched but never triggers
 *
 * @example
 * ```ts
 * const event = noopEvent<string>();
 * event.watch((payload) => console.log(payload)); // Never called
 * ```
 */
export function noopEvent<T = void>(): Event<T> {
  return createEvent<T>();
}

/**
 * Creates a no-op callable event that can be called but does nothing.
 *
 * @template T - The event payload type
 * @returns An EventCallable that can be called but has no effect
 *
 * @example
 * ```ts
 * const event = noopEventCallable<string>();
 * event('some data'); // No-op - nothing happens
 * ```
 */
export function noopEventCallable<T = void>(): EventCallable<T> {
  return createEvent<T>();
}

// ============================================================================
// NO-OP EFFECTS
// ============================================================================

/**
 * Creates a no-op effect that can be watched but never executes.
 *
 * @template P - Parameter type
 * @template D - Done value type
 * @template F - Fail/error type
 * @returns An Effect that can be watched but never resolves with meaningful data
 *
 * @example
 * ```ts
 * const effect = noopEffect<string, number>();
 * effect.done.watch(({ result }) => console.log(result)); // Never meaningful
 * ```
 */
export function noopEffect<P = any, D = any, F = Error>(): Effect<P, D, F> {
  const effect = createEffect<P, D, F>({
    handler: async () => {
      // Never resolves - or returns a default
      return undefined as D;
    },
  });
  return effect;
}

/**
 * Creates a no-op callable effect that returns a default value.
 *
 * @template P - Parameter type
 * @template D - Done value type
 * @template F - Fail/error type
 * @returns An Effect that can be called but always returns undefined as done value
 *
 * @example
 * ```ts
 * const effect = noopEffectCallable<string, number>();
 * const result = await effect('input'); // Returns undefined
 * ```
 */
export function noopEffectCallable<P = any, D = any, F = Error>(): Effect<P, D, F> {
  const effect = createEffect<P, D, F>({
    handler: async () => {
      // Returns a default done value
      return undefined as D;
    },
  });
  return effect;
}

// ============================================================================
// NO-OP UNIT FACTORY
// ============================================================================

/**
 * Creates an appropriate no-op unit based on the definition type.
 *
 * @param def - The Definition to create a no-op unit for
 * @returns A no-op unit matching the definition type, or undefined for non-port definitions
 *
 * @example
 * ```ts
 * const storeDef = define.store(42);
 * const store = createNoopUnit(storeDef); // Returns noopStore(42)
 *
 * const eventDef = define.event<string>();
 * const event = createNoopUnit(eventDef); // Returns noopEvent<string>()
 * ```
 */
export function createNoopUnit(def: Definition): any {
  if (!def) return undefined;

  switch (def.kind) {
    case 'store':
      return noopStore((def as any).initial ?? (def as any).default);
    case 'storeWritable':
      return noopStoreWritable((def as any).initial ?? (def as any).default);
    case 'event':
      return noopEvent();
    case 'eventCallable':
      return noopEventCallable();
    case 'action':
      // 'action' kind maps to EventCallable - use noopEventCallable()
      return noopEventCallable();
    case 'effect':
      return noopEffect();
    case 'effectCallable':
      return noopEffectCallable();
    case 'val':
    case 'derived':
    case 'array':
      // These don't need no-ops as they're not ports
      return undefined;
    default:
      // Exhaustiveness check for future definition types
      const _exhaustive: never = def;
      return undefined;
  }
}
