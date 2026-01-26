import type {
  Store,
  Event,
  Effect,
  StoreWritable,
  EventCallable,
} from 'effector';

// ============================================================================
// TYPE MARKERS
// ============================================================================

export declare const T_MARKER: unique symbol;
export type Generic<ID extends string = 'T'> = { [T_MARKER]: ID };

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * BuiltInLeaf types are opaque values to the type mapper.
 * We must NEVER traverse into them to avoid "method mangling".
 */
export type BuiltInLeaf =
  | Function
  | Date
  | RegExp
  | Error
  | Uint8Array
  | ArrayBuffer
  | SharedArrayBuffer
  | Boolean
  | Number
  | String;

// ============================================================================
// LOGIC
// ============================================================================

/**
 * ApplyReplacement - Recursively replaces Generic markers.
 * Optimized for distribution and minimal instantiation depth.
 */
export type ApplyReplacement<
  T,
  Replacement,
  ID extends string = 'T',
> = T extends Generic<infer GID>
  ? [Exclude<keyof T, keyof Generic<any>>] extends [never]
    ? // PURE GENERIC
      Replacement extends { [K in GID]: infer MapVal }
      ? MapVal
      : GID extends ID
        ? Replacement
        : T
    : // IMPURE GENERIC (Intersection)
      (Replacement extends { [K in GID]: infer MapVal }
        ? MapVal
        : GID extends ID
          ? Replacement
          : T) &
        {
          [K in keyof T as K extends keyof Generic<any>
            ? never
            : K]: ApplyReplacement<T[K], Replacement, ID>;
        }
  : T extends StoreWritable<infer V>
    ? StoreWritable<ApplyReplacement<V, Replacement, ID>>
    : T extends Store<infer V>
      ? Store<ApplyReplacement<V, Replacement, ID>>
      : T extends EventCallable<infer V>
        ? EventCallable<ApplyReplacement<V, Replacement, ID>>
        : T extends Event<infer V>
          ? Event<ApplyReplacement<V, Replacement, ID>>
          : T extends Effect<infer P, infer D, infer F>
            ? Effect<
                ApplyReplacement<P, Replacement, ID>,
                ApplyReplacement<D, Replacement, ID>,
                ApplyReplacement<F, Replacement, ID>
              >
            : T extends BuiltInLeaf
              ? T
              : T extends Map<infer K, infer V>
                ? Map<
                    ApplyReplacement<K, Replacement, ID>,
                    ApplyReplacement<V, Replacement, ID>
                  >
                : T extends Set<infer U>
                  ? Set<ApplyReplacement<U, Replacement, ID>>
                  : T extends Promise<infer U>
                    ? Promise<ApplyReplacement<U, Replacement, ID>>
                    : T extends (infer U)[]
                      ? ApplyReplacement<U, Replacement, ID>[]
                      : T extends readonly (infer U)[]
                        ? readonly ApplyReplacement<U, Replacement, ID>[]
                        : T extends object
                          ? {
                              [K in keyof T]: ApplyReplacement<
                                T[K],
                                Replacement,
                                ID
                              >;
                            }
                          : T;
