import type { Generic } from './mapper';
import { T_MARKER } from './mapper';

// Re-export T_MARKER for use in model.ts
export { T_MARKER } from './mapper';

/**
 * UnitKind - The kind of unit defined in the API.
 * One of: 'store', 'event', 'action', 'effect'
 */
export type UnitKind =
  | 'store'
  | 'storeWritable'
  | 'event'
  | 'eventCallable'
  | 'action'
  | 'effect'
  | 'effectCallable'
  | 'model'
  | 'derived'
  | 'union'
  | 'group';

/**
 * UnitDirection - The data flow direction of the unit.
 * - 'in': Data flows IN to the model; uses sample-based wiring
 * - 'bi': Bidirectional; uses identity sharing (direct reference assignment)
 */
export type UnitDirection = 'in' | 'bi';

/**
 * StoreConfig - Configuration options for store definitions.
 */
export interface StoreConfig<T = unknown> {
  /** Initial default value for the store */
  default?: T;
  /** Optional identifier for the store */
  id?: string;
  /** Whether the store is optional (can be omitted) */
  optional?: boolean;
}

/**
 * EventConfig - Configuration options for event definitions.
 */
export interface EventConfig {
  /** Optional identifier for the event */
  id?: string;
  /** Whether the event is optional (can be omitted) */
  optional?: boolean;
}

/**
 * EffectConfig - Configuration options for effect definitions.
 */
export interface EffectConfig {
  /** Optional identifier for the effect */
  id?: string;
  /** Whether the effect is optional (can be omitted) */
  optional?: boolean;
}

export type DefStore<T> = {
  kind: 'store';
  direction: 'in';
  default?: T;
  id?: string;
  optional?: boolean;
};
export type DefStoreWritable<T> = {
  kind: 'storeWritable';
  direction: 'bi';
  default?: T;
  id?: string;
  optional?: boolean;
};
export type DefEvent<T> = {
  kind: 'event';
  direction: 'in';
  _payload?: T;
  id?: string;
  optional?: boolean;
};
export type DefEventCallable<T> = {
  kind: 'eventCallable';
  direction: 'out';
  _payload?: T;
  id?: string;
  optional?: boolean;
};
export type DefAction<T> = {
  kind: 'action';
  direction: 'bi';
  _payload?: T;
  id?: string;
  optional?: boolean;
};
export type DefEffect<P, D, F = Error> = {
  kind: 'effect';
  direction: 'in' | 'bi';
  _p?: P;
  _d?: D;
  _f?: F;
  id?: string;
  optional?: boolean;
};
export type DefEffectCallable<P, D, F = Error> = {
  kind: 'effectCallable';
  direction: 'out';
  _p?: P;
  _d?: D;
  _f?: F;
  id?: string;
  optional?: boolean;
};
export type UnionDefinition = {
  kind: 'union';
  variants: Record<string, any>;
  initial: string | null;
  /** APEX 3.1: When true, this union is NOT available in impl's api param and MUST be created via create() + return */
  deferred?: boolean;
};

export type GroupDefinition = {
  kind: 'group';
  members: Record<string, any>;
  initial: string[] | null;
  /** APEX 3.1: When true, this group is NOT available in impl's api param and MUST be created via create() + return */
  deferred?: boolean;
};

/**
 * UnitDefinition - A definition of a model unit property.
 * Discriminated union of all possible unit types.
 */
export type UnitDefinition<T = unknown, P = unknown, D = unknown, F = unknown> =
  | DefStore<T>
  | DefStoreWritable<T>
  | DefEvent<T>
  | DefEventCallable<T>
  | DefAction<T>
  | DefEffect<P, D, F>
  | DefEffectCallable<P, D, F>
  | UnionDefinition
  | GroupDefinition;

/**
 * TypeMarker - A marker for generic type parameters.
 * Used to define models with generic types that are resolved at instantiation.
 */
export type TypeMarker<ID extends string = 'T'> = Generic<ID>;

/**
 * Definition API - Apex v2.0 Instruction Set
 *
 * Provides factory functions for creating typed definitions for model properties.
 * These definitions are used to configure model properties with the new v2.0 specification.
 *
 * @example
 * ```ts
 * const Counter = model({
 *   api: {
 *     $count: define.store(0),
 *     increment: define.action<number>(),
 *     reset: define.event(),
 *     fetchUser: define.effect<number, User>(),
 *   },
 * });
 * ```
 */
export const define = {
  /**
   * Creates a store definition.
   * Stores are unidirectional ('in') - data flows INTO the model.
   * Public API uses Store<T> (read-only), impl uses StoreWritable<T>.
   *
   * @template T - The type of the store's value.
   * @param config - Optional configuration (default value, id, optional flag).
   * @returns A UnitDefinition<T> with kind='store' and direction='in'.
   *
   * @example
   * ```ts
   * $count: define.store(0),
   * $name: define.store({ default: 'John' }),
   * ```
   */
  store: <T = unknown>(config?: T | StoreConfig<T>): DefStore<T> => {
    if (config === undefined || config === null) {
      return { kind: 'store', direction: 'in' };
    }
    if (typeof config === 'object' && !Array.isArray(config) && 'default' in config) {
      return { kind: 'store', direction: 'in', ...config };
    }
    return { kind: 'store', direction: 'in', default: config as T };
  },

  /**
   * Creates an event definition.
   * Events are unidirectional ('in') - data flows INTO the model.
   * Public API uses Event<T> (listen-only).
   *
   * @template T - The type of the event's payload (defaults to void).
   * @param config - Optional configuration (id, optional flag).
   * @returns A UnitDefinition<T> with kind='event' and direction='in'.
   *
   * @example
   * ```ts
   * reset: define.event(),
   * messageReceived: define.event<string>({ id: 'msg' }),
   * ```
   */
  event: <T = void>(config?: EventConfig): DefEvent<T> => ({
    kind: 'event',
    direction: 'in',
    ...config,
  }),

  /**
   * Creates an action definition.
   * Actions are bidirectional ('bi') - callable in both public and impl contexts.
   * Public API uses EventCallable<T>, impl uses EventCallable<T>.
   * Renamed from the old 'eventCallable' method.
   *
   * @template T - The type of the action's payload (defaults to void).
   * @param config - Optional configuration (id, optional flag).
   * @returns A UnitDefinition<T> with kind='action' and direction='bi'.
   *
   * @example
   * ```ts
   * increment: define.action<number>(),
   * toggle: define.action(),
   * ```
   */
  action: <T = void>(config?: EventConfig): DefAction<T> => ({
    kind: 'action',
    direction: 'bi',
    ...config,
  }),

  /**
   * Creates an effect definition.
   * Effects are bidirectional ('bi') - callable in both public and impl contexts.
   * Public API uses Effect<P,D,F>, impl uses Effect<P,D,F>.
   * Renamed from the old 'effectCallable' method.
   *
   * @template P - The type of the effect's payload (defaults to any).
   * @template D - The type of the effect's done data (defaults to any).
   * @template F - The type of the effect's failure (defaults to Error).
   * @param config - Optional configuration (id, optional flag).
   * @returns A UnitDefinition<P, D, F> with kind='effect' and direction='bi'.
   *
   * @example
   * ```ts
   * fetchUser: define.effect<number, User>(),
   * saveData: define.effect<Data, void, Error>({ id: 'save' }),
   * ```
   */
  effect: <P = any, D = any, F = Error>(config?: EffectConfig): DefEffect<P, D, F> => ({
    kind: 'effect',
    direction: 'bi',
    ...config,
  }),

  /**
   * Marks a port-based definition as optional.
   * Optional dependencies can be omitted when instantiating a model.
   *
   * @template T - The definition type to mark as optional.
   * @param definition - The definition to mark as optional.
   * @returns The same definition with optional flag set to true.
   *
   * @example
   * ```ts
   * logger: define.optional(define.effect<LogEntry, void>()),
   * ```
   */
  optional: <T extends UnitDefinition>(definition: T): T & { optional: true } => ({
    ...definition,
    optional: true,
  }),

  /**
   * Creates a generic type marker.
   * Used to define models with generic types that are resolved at instantiation.
   *
   * @template ID - The identifier for the generic type (defaults to "T").
   * @param id - Optional identifier to override the default "T".
   * @returns A TypeMarker<ID> (Generic<ID>).
   *
   * @example
   * ```ts
   * const GenericModel = model({
   *   api: {
   *     data: define.store(define.type()),
   *   },
   *   generics: ['T'],
   * });
   *
   * const instance = create(GenericModel, { T: string });
   * ```
   */
  type: <ID extends string = 'T'>(id?: ID): TypeMarker<ID> => {
    const marker: { [T_MARKER]: ID } = { [T_MARKER]: (id || 'T') as ID };
    return marker as TypeMarker<ID>;
  },

  /** Mutually Exclusive Variants (XOR / Sum Type) */
  union: (arg1: any, arg2?: any): UnionDefinition => {
    // Shorthand: (defaultKey, variants) OR (null, variants)
    if (typeof arg1 === 'string' || arg1 === null) {
      return { kind: 'union', initial: arg1, variants: arg2 };
    }
    // Full: ({ variants, initial, deferred })
    return { 
      kind: 'union', 
      variants: arg1.variants, 
      initial: arg1.initial,
      deferred: arg1.deferred,
    };
  },

  /** Compositional Members (AND / Product Type) */
  group: (arg1: any, arg2?: any): GroupDefinition => {
    // Shorthand: (initialKeys, members) OR (null, members) OR (true/false, members)
    if (Array.isArray(arg1) || arg1 === null || arg1 === true || arg1 === false) {
      return { kind: 'group', initial: arg1, members: arg2 };
    }
    // Full: ({ members, initial, deferred })
    return { 
      kind: 'group', 
      members: arg1.members, 
      initial: arg1.initial,
      deferred: arg1.deferred,
    };
  },
};
