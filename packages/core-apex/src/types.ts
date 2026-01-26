import type { Store, Event, Effect, StoreWritable, EventCallable } from 'effector';

export declare const T_MARKER: unique symbol;
export type Generic<ID extends string = 'T'> = { [T_MARKER]: ID };

// ============================================================================
// 1. DEFINITIONS (INSTRUCTION SET)
// ============================================================================

export type DefStore<T> = { kind: 'store'; default: T };
export type DefEvent<T> = { kind: 'event'; _payload?: T };
export type DefVal<T> = { kind: 'val'; value: T };
export type DefDerived<T> = { kind: 'derived'; _type?: T };
export type DefEffect<P, D, F = Error> = {
  kind: 'effect';
  _p?: P;
  _d?: D;
  _f?: F;
};
export type DefArray<T> = { kind: 'array'; default: T[] };

export type Definition =
  | DefStore<unknown>
  | DefEvent<unknown>
  | DefVal<unknown>
  | DefDerived<unknown>
  | DefEffect<unknown, unknown, unknown>
  | DefArray<unknown>;

// ============================================================================
// 2. TYPE RESOLUTION (VIRTUAL MEMORY)
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;

export type ResolveUnit<D> = D extends { kind: 'store'; default: infer T }
  ? StoreWritable<T>
  : D extends { kind: 'derived'; _type?: infer T }
    ? Store<T>
    : D extends { kind: 'event'; _payload?: infer T }
      ? EventCallable<T>
      : D extends { kind: 'effect'; _p?: infer P; _d?: infer D; _f?: infer F }
        ? Effect<P, D, F>
        : D extends { kind: 'val'; value: infer T }
          ? T
          : D extends { kind: 'array'; default: infer T }
            ? StoreWritable<T extends any[] ? T : any[]>
            : D;

export type ResolveShape<S> = 0 extends 1 & S
  ? {}
  : { [K in keyof S as string extends K ? never : K]: ResolveUnit<S[K]> };

type Flat<T> = 0 extends 1 & T
  ? {}
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: T[K] }
    : T;

export type InferInstance<M> =
  M extends Model<infer P, any, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> & {
          [K in keyof F as string extends K ? never : K]: InferInstance<F[K]>;
        } & {
          [G in keyof Mo as string extends G ? never : G]: Mo[G] extends {
            cases: infer C;
          }
            ? {
                [K in keyof C as string extends K ? never : K]: InferInstance<
                  C[K] extends Model ? C[K] : never
                >;
              }
            : {};
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R)
      >
    : never;

export type ModeGroup<ParentProps, SourceValue, CaseKeys extends string> = {
  source: (
    scope: ParentProps,
  ) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any, any> };
};

// ============================================================================
// 3. UTILITIES
// ============================================================================

/**
 * SubstituteGeneric - Recursively replaces Generic markers.
 * Strategy: "Smart Lookup or Broadcast"
 * 1. Checks if Replacement has a property matching the Generic ID (for Map-like injection).
 * 2. If not, falls back to using the entire Replacement (Broadcast).
 */
export type SubstituteGeneric<T, Replacement, ID extends string = 'T'> =
  T extends Generic<infer GID>
    ? Replacement extends { [K in GID]: infer MapVal }
      ? MapVal
      : Replacement
    : T extends StoreWritable<infer V>
      ? StoreWritable<SubstituteGeneric<V, Replacement, ID>>
    : T extends Store<infer V>
      ? Store<SubstituteGeneric<V, Replacement, ID>>
    : T extends EventCallable<infer V>
      ? EventCallable<SubstituteGeneric<V, Replacement, ID>>
    : T extends Event<infer V>
      ? Event<SubstituteGeneric<V, Replacement, ID>>
    : T extends Effect<infer P, infer D, infer F>
      ? Effect<SubstituteGeneric<P, Replacement, ID>, SubstituteGeneric<D, Replacement, ID>, SubstituteGeneric<F, Replacement, ID>>
    : T extends Map<infer K, infer V>
      ? Map<SubstituteGeneric<K, Replacement, ID>, SubstituteGeneric<V, Replacement, ID>>
    : T extends Set<infer U>
      ? Set<SubstituteGeneric<U, Replacement, ID>>
    : T extends Date
      ? Date
    : T extends Promise<infer U>
      ? Promise<SubstituteGeneric<U, Replacement, ID>>
    : T extends Array<infer U>
      ? Array<SubstituteGeneric<U, Replacement, ID>>
    : T extends Partial<Generic<infer GID>>
      ? [keyof T] extends [never]
        ? T
        : keyof T extends keyof Generic<any>
          ? Replacement extends { [K in GID]: infer MapVal }
            ? Partial<MapVal>
            : Partial<Replacement>
          : { [K in keyof T]: SubstituteGeneric<T[K], Replacement, ID> }
    : T extends object
      ? { [K in keyof T]: SubstituteGeneric<T[K], Replacement, ID> }
      : T;

// ============================================================================
// 4. MODEL CONFIGURATION
// ============================================================================

export interface Model<
  Props extends Record<string, Definition> = any,
  Context extends Record<string, Definition> = any,
  Features extends Record<string, Model<any, any, any, any, any>> = any,
  Modes extends Record<string, any> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Context, Features, Modes, Result>;
  $descriptor: ModelDescriptor;
}

export interface ModelConfig<
  Props extends Record<string, Definition> = any,
  Context extends Record<string, Definition> = any,
  Features extends Record<string, Model<any, any, any, any, any>> = any,
  Modes extends Record<string, any> = any,
  Result = any,
> {
  props?: Props;
  context?: Context;
  features?: Features;
  modes?: Modes & {
    [K in keyof Modes]: ModeGroup<ResolveShape<Props>, any, any>;
  };
  impl?: (
    scope: InferInstance<Model<Props, Context, Features, Modes, void>>,
    env: { context: ResolveShape<Context> },
  ) => any;
}

export interface ModelDescriptor {
  props: Record<string, { kind: string; offset: number; initial: any }>;
  features: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  modes: Record<
    string,
    { cases: Record<string, { offset: number; descriptor: ModelDescriptor }> }
  >;
  totalSize: number;
  AccessorClass: new (
    memory: unknown[],
    baseOffset: number,
    ctrl?: unknown,
  ) => any;
}

export type GenericKeys<P> = P extends undefined
  ? never
  : {
      [K in keyof P]: P[K] extends { kind: 'store'; default: infer D }
        ? [Exclude<D, Generic<any>>] extends [never]
          ? K
          : never
        : P[K] extends { kind: 'val'; value: infer V }
          ? [Exclude<V, Generic<any>>] extends [never]
            ? K
            : never
          : never;
    }[keyof P];

export type RequiredInitials<P, Inst> = {
  [K in GenericKeys<P>]: K extends keyof Inst
    ? Inst[K] extends StoreWritable<infer V>
      ? V | StoreWritable<V>
      : Inst[K]
    : never;
};

export type CreateOptions<M extends Model, Inst = InferInstance<M>> = {
  model: M;
  context?: ResolveShape<M['_config']['context']>;
} & (GenericKeys<M['_config']['props']> extends never
  ? { props?: DeepPartial<Inst> }
  : {
      props: DeepPartial<Inst> & RequiredInitials<M['_config']['props'], Inst>;
    });

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends StoreWritable<infer V>
    ? V | StoreWritable<V>
    : T[P] extends Store<infer V>
      ? V | Store<V>
      : T[P] extends object
        ? DeepPartial<T[P]>
        : T[P];
};
