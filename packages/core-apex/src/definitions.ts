import type {
  DefStore,
  DefEvent,
  DefVal,
  DefDerived,
  DefEffect,
  DefArray,
  Generic,
  DefStoreWritable,
  DefEventCallable,
  DefEffectCallable,
  DefOptional,
  Definition,
} from './types';

/**
 * Definition API - Instruction Set
 *
 * Provides factory functions for creating typed definitions for model properties.
 * These definitions are used to configure model properties, events, values, effects,
 * derived stores, and arrays.
 */
export const define = {
  /**
   * Creates a generic type marker.
   * Used to define models with generic types that are resolved at instantiation.
   * @template ID - The identifier for the generic type (defaults to "T").
   * @param id - Optional identifier to override the default "T".
   * @returns A Generic<ID> marker.
   */
  type: <ID extends string = 'T'>(id?: ID): Generic<ID> => ({}) as any,

  /**
   * Creates a store definition with an initial default value.
   * @template T - The type of the store's value.
   * @param val - The initial default value for the store.
   * @returns A DefStore<T> definition.
   */
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val, direction: 'in' }),

  /**
   * Creates a writable store definition with an initial default value.
   * @template T - The type of the store's value.
   * @param val - The initial default value for the store.
   * @returns A DefStoreWritable<T> definition.
   */
  storeWritable: <T>(val: T): DefStoreWritable<T> => ({
    kind: 'storeWritable',
    direction: 'bi',
    default: val,
  }),

  /**
   * Creates an event definition.
   * @template T - The type of the event's payload (defaults to void).
   * @returns A DefEvent<T> definition.
   */
  event: <T = void>(): DefEvent<T> => ({ kind: 'event', direction: 'in' }),

  /**
   * Creates an event callable definition (emitter port).
   * @template T - The type of the event's payload (defaults to void).
   * @returns A DefEventCallable<T> definition.
   */
  eventCallable: <T = void>(): DefEventCallable<T> => ({
    kind: 'eventCallable',
    direction: 'out',
    _payload: undefined as any,
  }),

  /**
   * Creates a value definition with a constant value.
   * @template T - The type of the value.
   * @param val - The constant value.
   * @returns A DefVal<T> definition.
   */
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),

  /**
   * Creates a derived store definition.
   * @template T - The type of the derived store's value.
   * @returns A DefDerived<T> definition.
   */
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),

  /**
   * Creates an effect definition.
   * @template P - The type of the effect's payload (defaults to any).
   * @template D - The type of the effect's done data (defaults to any).
   * @template F - The type of the effect's failure (defaults to Error).
   * @returns A DefEffect<P, D, F> definition.
   */
  effect: <P = any, D = any, F = Error>(): DefEffect<P, D, F> => ({
    kind: 'effect',
    direction: 'in',
  }),

  /**
   * Creates an effect callable definition (requestor port).
   * @template P - The type of the effect's payload (defaults to any).
   * @template D - The type of the effect's done data (defaults to any).
   * @template F - The type of the effect's failure (defaults to Error).
   * @returns A DefEffectCallable<P, D, F> definition.
   */
  effectCallable: <P = any, D = any, F = Error>(): DefEffectCallable<P, D, F> => ({
    kind: 'effectCallable',
    direction: 'out',
    _p: undefined as any,
    _d: undefined as any,
    _f: undefined as any,
  }),

  /**
   * Creates an array definition with an initial value.
   * @template T - The type of elements in the array.
   * @param initial - The initial array value (defaults to empty array).
   * @returns A DefArray<T> definition.
   */
  array: <T>(initial: T[] = []): DefArray<T> => ({
    kind: 'array',
    default: initial,
  }),

  /**
   * Marks a port-based definition as optional.
   * @template T - The definition type to mark as optional.
   * @param def - The definition to mark as optional.
   * @returns A DefOptional<T> definition with optional flag set to true.
   *
   * @example
   * ```ts
   * model({
   *   props: {
   *     optionalStore: define.optional(define.store(0)),
   *   },
   * })
   * ```
   */
  optional: <T extends Definition>(def: T): DefOptional<T> => ({
    ...def,
    optional: true,
  }),
};
