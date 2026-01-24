import type { Store, Event, Effect, StoreWritable } from 'effector';
import type { Definition, DeepPartial } from './types';

// ============================================================================
// PATH VALIDATION & OVERRIDES
// ============================================================================

/**
 * Helper type to filter out null and undefined from union types.
 */
type NonNull<T> = T extends null | undefined ? never : T;

/**
 * Type-level check to identify Definition objects.
 * Used to stop recursion when walking through model types.
 */
type IsDefinition<T> = T extends {
  kind: 'store' | 'event' | 'val' | 'derived' | 'effect' | 'array';
}
  ? true
  : false;

/**
 * Type-level check to identify terminal types.
 * Terminal types are leaf nodes that should stop recursion:
 * - Stores, Events, Effects (Effector units)
 * - Date, RegExp (native objects that should be treated as values)
 * - Definitions (model definitions)
 */
type IsTerminal<T> = T extends Store<any> | Event<any> | Effect<any, any, any>
  ? true
  : T extends Date | RegExp
    ? true
    : IsDefinition<T> extends true // 🛑 Stop at Definitions
      ? true
      : false;

/**
 * Type-level check to identify object types that should be traversed recursively.
 * Objects that are terminals or functions should NOT be traversed.
 */
type IsObject<T> = T extends object
  ? T extends Function
    ? false
    : IsTerminal<T> extends true
      ? false
      : true
  : false;

/**
 * Type that generates all valid dot-notation paths for a given type T.
 * For nested objects, generates paths like 'a', 'a.b', 'a.b.c', etc.
 *
 * @example
 * type T = { a: { b: number }, c: string };
 * type Paths = Path<T>; // 'a' | 'a.b' | 'c'
 */
export type Path<T> = {
  [K in keyof T]: K extends string
    ? IsObject<NonNull<T[K]>> extends true
      ? K | `${K}.${Path<NonNull<T[K]>>}`
      : K
    : never;
}[keyof T];

/**
 * Type that resolves the value type at a given path P in type T.
 * For StoreWritable types, returns both the value type and the store type.
 * For Store types, returns both the value type and the store type.
 *
 * @example
 * type T = { a: { b: StoreWritable<number> }, c: string };
 * type V1 = PathValue<T, 'a.b'>; // number | StoreWritable<number>
 * type V2 = PathValue<T, 'c'>;   // string
 */
export type PathValue<T, P extends string> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? PathValue<NonNull<T[Key]>, Rest>
    : never
  : P extends keyof T
    ? T[P] extends StoreWritable<infer V>
      ? V | StoreWritable<V>
      : T[P] extends Store<infer V>
        ? V | Store<V>
        : T[P]
    : never;

/**
 * Type that represents a flat object mapping paths to their values.
 * Used as input to the `override` function.
 *
 * @example
 * type T = { a: { b: number }, c: string };
 * type Overrides = PathOverrides<T>;
 * // { 'a'?: { b: number } | number, 'a.b'?: number | StoreWritable<number>, 'c'?: string }
 */
export type PathOverrides<T> = {
  [P in Path<T>]?: PathValue<T, P>;
};

/**
 * Converts a flat object with dot-notation paths to a nested deep partial object.
 * Useful for overriding nested values in model instances.
 *
 * @example
 * const flat = {
 *   'a.b': 42,
 *   'c': 'hello'
 * };
 * const nested = override(flat);
 * // Result: { a: { b: 42 }, c: 'hello' }
 *
 * @param flat - A flat object with dot-notation paths as keys
 * @returns A nested deep partial object
 */
export function override<
  T,
  const O extends Record<string, any> = Record<string, any>,
>(
  flat: PathOverrides<T> & {
    [K in keyof O]: K extends Path<T> ? PathValue<T, K> : never;
  },
): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    if (!Object.prototype.hasOwnProperty.call(flat, path)) continue;
    const value = (flat as any)[path];
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) {
        current[key] = value;
      } else {
        if (!current[key]) current[key] = {};
        current = current[key];
      }
    }
  }
  return result;
}
