import type { Store, Event, Effect, StoreWritable, EventCallable } from 'effector';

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
 * ApplyReplacement - A recursive type-level transpiler that walks model structures
 * and swaps Generic markers for concrete types.
 *
 * This is the core type transformation utility for the Apex v2.0 Type System.
 * It enables generic model definitions that are resolved at instantiation time
 * through `.use()` or `.map()` operations.
 *
 * ## Type Transformation Logic
 *
 * The utility handles three main categories of types:
 *
 * ### 1. Pure Generic
 * When a type is entirely a Generic (no extra properties), it performs direct
 * replacement. If the Generic ID exists in the Replacement map, it returns the
 * mapped type; otherwise, it returns the original type unchanged.
 *
 * ### 2. Impure Generic
 * When a type extends Generic but has additional properties, it creates an
 * intersection type. The replacement is applied to the generic part, and all
 * extra properties are recursively processed.
 *
 * ### 3. Recursive Structures
 * For nested Effector types and data structures, it recursively applies the
 * replacement transformation while preserving the outer type structure.
 *
 * @template T - The type to transform
 * @template Replacement - A record mapping Generic IDs to concrete types
 * @template ID - Optional default Generic ID (defaults to 'T')
 *
 * @example Pure Generic replacement
 * ```ts
 * type Result1 = ApplyReplacement<Generic<'T'>, { T: number }>;
 * // = number
 *
 * type Result2 = ApplyReplacement<Generic<'U'>, { T: number }>;
 * // = Generic<'U'> (no mapping for 'U')
 * ```
 *
 * @example Store with generic
 * ```ts
 * type Result = ApplyReplacement<Store<Generic<'T'>>, { T: string }>;
 * // = Store<string>
 * ```
 *
 * @example Nested model structure
 * ```ts
 * type ModelShape = {
 *   store: Store<Generic<'T'>>;
 *   items: Array<Generic<'T'>>;
 *   event: Event<Generic<'T'>>;
 * };
 *
 * type Result = ApplyReplacement<ModelShape, { T: number }>;
 * // = { store: Store<number>, items: Array<number>, event: Event<number> }
 * ```
 *
 * @example Impure Generic
 * ```ts
 * interface MyGeneric extends Generic<'T'> {
 *   extra: string;
 * }
 *
 * type Result = ApplyReplacement<MyGeneric, { T: number }>;
 * // = number & { extra: string }
 * ```
 *
 * @example Effect with multiple type parameters
 * ```ts
 * type Result = ApplyReplacement<
 *   Effect<Generic<'T'>, string, Error>,
 *   { T: number }
 * >;
 * // = Effect<number, string, Error>
 * ```
 *
 * @example Complex nested structure with multiple generics
 * ```ts
 * type ComplexShape = {
 *   data: Store<{
 *     items: Array<Generic<'Item'>>;
 *     selected: Generic<'Selected'> | null;
 *   }>;
 *   events: {
 *     addItem: EventCallable<Generic<'Item'>>;
 *     select: EventCallable<Generic<'Selected'>>;
 *   };
 * };
 *
 * type Result = ApplyReplacement<ComplexShape, { Item: User, Selected: string }>;
 * // = {
 * //     data: Store<{
 * //       items: Array<User>;
 * //       selected: string | null;
 * //     }>;
 * //     events: {
 * //       addItem: EventCallable<User>;
 * //       select: EventCallable<string>;
 * //     };
 * //   }
 * ```
 *
 * @example Built-in leaf types are preserved
 * ```ts
 * type Result = ApplyReplacement<Date, { T: string }>;
 * // = Date (no recursion into built-in types)
 * ```
 *
 * @example Maps and Sets
 * ```ts
 * type Result = ApplyReplacement<
 *   Map<Generic<'K'>, Generic<'V'>>,
 *   { K: string, V: number }
 * >;
 * // = Map<string, number>
 * ```
 */
export type ApplyReplacement<T, Replacement, ID extends string = 'T'> =
  // Case 1: Pure Generic - direct replacement when type is entirely a Generic
  T extends Generic<infer GID>
    ? [Exclude<keyof T, keyof Generic<any>>] extends [never]
      ? Replacement extends { [K in GID]: infer MapVal }
        ? MapVal
        : T
      : // Case 2: Impure Generic - replacement plus intersection with additional properties
        (Replacement extends { [K in GID]: infer MapVal }
          ? MapVal
          : T) & {
          [K in keyof T as K extends keyof Generic<any> ? never : K]:
            ApplyReplacement<T[K], Replacement, ID>;
        }
    : // Case 3: Recursive handling for Store, Event, Effect, arrays, and objects
    T extends StoreWritable<infer V>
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
                  ? Map<ApplyReplacement<K, Replacement, ID>, ApplyReplacement<V, Replacement, ID>>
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
                                [K in keyof T]: ApplyReplacement<T[K], Replacement, ID>;
                              }
                            : T;
