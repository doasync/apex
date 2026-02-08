import type { Store, Event, Effect, StoreWritable, EventCallable, Unit } from 'effector';
import type { Generic, ApplyReplacement } from './mapper';
import type {
  UnitDefinition,
  UnitKind,
  UnitDirection,
  UnionDefinition,
  GroupDefinition,
} from './definitions';

export { T_MARKER, Generic, ApplyReplacement } from './mapper';
export {
  UnitDefinition,
  UnitKind,
  UnitDirection,
  UnionDefinition,
  GroupDefinition,
} from './definitions';

// ============================================================================
// TYPE SYSTEM
// ============================================================================

export type AccessContext = 'public' | 'impl';

export interface TypeMarker<T> {
  __typeMarker: T;
}

export type IsTypeMarker<T> = T extends TypeMarker<any> ? true : false;
export type IsGeneric<T> = T extends Generic<any> ? true : false;

export type ExtractType<D extends UnitDefinition<any>> =
  D extends UnitDefinition<infer T, any, any, any> ? T : never;

export type ExtractTypes<D extends UnitDefinition<any>> =
  D extends UnitDefinition<infer P, infer D1, infer D2, infer F> ? [P, D1, D2, F] : never;

export type ResolveUnit<D, C extends AccessContext = 'public'> = D extends {
  kind: 'store';
  direction: 'in';
}
  ? C extends 'impl'
    ? StoreWritable<ExtractType<D>>
    : Store<ExtractType<D>>
  : D extends { kind: 'storeWritable'; direction: 'bi' }
    ? StoreWritable<ExtractType<D>>
  : D extends { kind: 'action'; direction: 'bi' }
    ? EventCallable<ExtractType<D>>
  : D extends { kind: 'event'; direction: 'in' }
    ? C extends 'impl'
      ? EventCallable<ExtractType<D>>
      : Event<ExtractType<D>>
  : D extends { kind: 'eventCallable'; direction: 'out' }
    ? EventCallable<ExtractType<D>>
  : D extends { kind: 'effect'; direction: 'in' | 'bi' }
    ? ExtractTypes<D> extends [infer P, infer D1, infer D2, infer F]
      ? Effect<P, D1, F>
      : Effect<any, any, any>
  : D extends { kind: 'effectCallable'; direction: 'out' }
    ? ExtractTypes<D> extends [infer P, infer D1, infer D2, infer F]
      ? Effect<P, D1, F>
      : Effect<any, any, any>
  : D extends UnionDefinition
    ? ResolveUnion<D, C>
  : D extends GroupDefinition
    ? ResolveGroup<D, C>
  : never;

export type AnyModel = Model<any, any, any> | UnionDefinition | GroupDefinition;

// ============================================================================
// APEX 3.2: DEFERRED TYPE UTILITIES
// ============================================================================

/**
 * Extract keys of deferred structural types from the API.
 * Deferred types are:
 * - unions/groups marked with `deferred: true`
 * - unions/groups where any variant/member has required deps
 * - models with required (non-optional) dependencies
 */
export type DeferredKeys<T> = T extends object
  ? {
      [K in keyof T]: T[K] extends UnionDefinition
        ? // Union is deferred if explicitly deferred OR any variant has required deps
          T[K]['deferred'] extends true
          ? K
          : UnionHasVariantWithDeps<T[K]> extends true
            ? T[K]['deferred'] extends false
              ? never // Explicitly not deferred
              : K // Auto-deferred due to variant deps
            : never
        : T[K] extends GroupDefinition
          ? // Group is deferred if explicitly deferred OR any member has required deps
            T[K]['deferred'] extends true
            ? K
            : GroupHasMemberWithDeps<T[K]> extends true
              ? T[K]['deferred'] extends false
                ? never // Explicitly not deferred
                : K // Auto-deferred due to member deps
              : never
          : // Model is deferred if explicitly deferred OR has required deps
            T[K] extends Model<any, infer D, any>
            ? D extends Record<string, Definition>
              ? T[K] extends { _config: { deferred: true } }
                ? K // Explicitly deferred
                : HasRequiredDep<D> extends true
                  ? T[K] extends { _config: { deferred: false } }
                    ? never // Explicitly not deferred despite having deps
                    : K // Auto-deferred due to required deps
                  : never // No required deps, not deferred
              : never
            : never;
    }[keyof T]
  : never;

/**
 * APEX 3.2: Check if a union has any variant with required dependencies.
 */
type UnionHasVariantWithDeps<U extends UnionDefinition> =
  U['variants'] extends Record<string, infer V>
    ? V extends Model<any, infer D, any>
      ? D extends Record<string, Definition>
        ? HasRequiredDep<D>
        : false
      : false
    : false;

/**
 * APEX 3.2: Check if a group has any member with required dependencies.
 */
type GroupHasMemberWithDeps<G extends GroupDefinition> =
  G['members'] extends Record<string, infer M>
    ? M extends Model<any, infer D, any>
      ? D extends Record<string, Definition>
        ? HasRequiredDep<D>
        : false
      : false
    : false;

/**
 * Filter out deferred keys from a type.
 * Used to hide deferred types from api parameter in impl context.
 */
export type ExcludeDeferred<T, DeferredK extends keyof T = never> = Omit<T, DeferredK>;

// ============================================================================
// MODEL MATERIALIZATION TYPES
// ============================================================================

export type Compute<T> = T extends Function ? T : { [K in keyof T]: T[K] } & {};

export type ResolveShape<S, C extends AccessContext = 'public'> = Compute<{
  [K in keyof S]: S[K] extends UnitDefinition<any, any, any, any>
    ? ResolveUnit<S[K], C>
    : S[K] extends AnyModel
      ? InferInstance<S[K]>
      : S[K] extends Record<string, any>
        ? ResolveShape<S[K], C>
        : S[K];
}>;

export type MaterializeOne<T, C extends AccessContext = 'public'> =
  T extends UnitDefinition<any>
    ? ResolveUnit<T, C>
    : T extends AnyModel
      ? InferInstance<T>
      : T;

export type MaterializeDeps<
  Deps extends Record<string, any>,
  Ctx extends AccessContext = 'public',
> = ResolveShape<Deps, Ctx>;

export type Materialize<M extends AnyModel, Ctx extends AccessContext = 'public'> =
  M extends Model<infer Props, any, any>
    ? ResolveShape<Props, Ctx>
    : M extends UnionDefinition
      ? ResolveUnion<M, Ctx>
    : M extends GroupDefinition
      ? ResolveGroup<M, Ctx>
    : never;

// ============================================================================
// STRUCTURAL CONTROLLERS
// ============================================================================

export type UnionController = {
  /** The key of the currently active variant. */
  $current: Store<string | null>;
  /** Command to switch variant */
  set: EventCallable<string | null>;
};

export type GroupController = {
  /** Set of currently active member keys. */
  $current: Store<Set<string>>;
  /** Enable a member */
  enable: EventCallable<string>;
  /** Disable a member */
  disable: EventCallable<string>;
  /** Toggle a member */
  toggle: EventCallable<string>;
  /** Master switch */
  all: EventCallable<boolean>;
};

export type SingleModeLifecycle = {
  /** Reactive store indicating if this specific mode is active */
  $active: Store<boolean>;
  /** Command to enable this mode */
  enable: EventCallable<void>;
};

export type InstanceLifecycle = {
  /** Reactive store indicating if the instance is active */
  $active: Store<boolean>;
  /** Command to enable the instance */
  enable: EventCallable<void>;
  /** Command to disable the instance */
  disable: EventCallable<void>;
  /** Command to toggle active state */
  toggle: EventCallable<void>;
};

export type PrivateInstanceLifecycle = {
  /** Reactive store indicating if the instance is active */
  $active: StoreWritable<boolean>;
  /** Command to enable the instance */
  enable: EventCallable<void>;
  /** Command to disable the instance */
  disable: EventCallable<void>;
  /** Command to toggle active state */
  toggle: EventCallable<void>;
};

// ============================================================================
// STRUCTURAL RESOLUTION
// ============================================================================

export type UnionSwitchboard<U extends UnionDefinition> = {
  [K in keyof U['variants']]: MaterializeOne<U['variants'][K], 'public'> & {
    __: SingleModeLifecycle;
  };
} & {
  __: UnionController;
};

export type ResolveUnion<U extends UnionDefinition, Ctx extends AccessContext = 'public'> = UnionSwitchboard<U>;

export type GroupCollection<G extends GroupDefinition> = {
  [K in keyof G['members']]: MaterializeOne<G['members'][K], 'public'> & {
    __: InstanceLifecycle;
  };
} & {
  __: GroupController;
};

export type ResolveGroup<G extends GroupDefinition, Ctx extends AccessContext = 'public'> = GroupCollection<G>;

export type InferInstance<M> =
  M extends Model<infer P, infer D, infer R>
    ? Compute<
        ResolveShape<P, 'public'> &
          ResolveShape<D, 'public'> &
          ModelInstanceMethods<ResolveShape<P, 'public'>> & {
            /** Lifecycle controls for the instance */
            __: InstanceLifecycle;
          } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R)
      >
    : M extends UnionDefinition
      ? ResolveUnion<M, 'public'>
    : M extends GroupDefinition
      ? ResolveGroup<M, 'public'>
    : never;

// ============================================================================
// MODEL CONFIGURATION
// ============================================================================

export type MappedModel<
  M extends AnyModel,
  Mapping extends Record<string, any>,
> =
  M extends Model<infer Props, infer Deps, infer Result>
    ? Model<
        ApplyReplacement<Props, Mapping> extends infer R
          ? R extends Record<string, Definition>
            ? R
            : any
          : any,
        ApplyReplacement<Deps, Mapping> extends infer R
          ? R extends Record<string, Definition>
            ? R
            : any
          : any,
        Result
      >
    : M;

export interface ModelInstanceMethods<P = any> {
  /** Create an adapter projection with transformations */
  map<T extends Partial<{ [K in keyof P]: TransformFunction<P, K> }>>(
    transforms: T,
  ): MappedInstance<P, T>;
}

export type TransformFunction<P, K extends keyof P> =
  P[K] extends Store<infer V>
    ? (val: V) => any
    : P[K] extends Event<infer V>
      ? (val: V) => any
      : P[K] extends Effect<infer P_IN, any, any>
        ? (val: P_IN) => any
        : P[K] extends EventCallable<infer V_IN>
          ? (val: V_IN) => any
          : (val: any) => any;

export type MappedInstance<P, T> = P & {
  [K in keyof T]: K extends keyof P
    ? P[K] extends Store<any>
      ? T[K] extends (val: any) => infer R
        ? Store<R>
        : never
      : P[K] extends Effect<any, any, any>
        ? T[K] extends (val: infer V_IN) => any
          ? Effect<V_IN, any, any>
          : never
        : P[K] extends EventCallable<any>
          ? T[K] extends (val: infer V_IN) => any
            ? EventCallable<V_IN>
            : never
          : P[K] extends Event<any>
            ? T[K] extends (val: any) => infer R
              ? Event<R>
              : never
            : T[K] extends (val: any) => infer R
              ? R
              : never
    : never;
};

/**
 * Model - The core model type (Blueprint).
 */
export interface Model<
  Props extends { [K in keyof Props]: Definition } = any,
  Deps extends { [K in keyof Deps]: Definition } = any,
  Result = any,
> {
  _config: ModelConfig<Props, Deps, Result>;
  $descriptor: ModelDescriptor;

  mapGeneric<Mapping extends Record<string, any>>(
    mapping: Mapping,
  ): MappedModel<Model<Props, Deps, Result>, Mapping>;
}

/**
 * APEX 3.2: Helper type to check if a model has required (non-optional) dependencies.
 */
type HasRequiredDep<Deps extends Record<string, Definition>> = {
  [K in keyof Deps]: Deps[K] extends { optional: true } ? never : K;
}[keyof Deps] extends never
  ? false
  : true;

/**
 * ModelConfig - Configuration object for creating a Model (Blueprint).
 */
export interface ModelConfig<
  Props extends { [K in keyof Props]: Definition } = any,
  Deps extends { [K in keyof Deps]: Definition } = any,
  Result = any,
> {
  api?: Props;
  deps?: Deps;
  impl?: (context: ImplContext<Props, Deps>) => Result;
  /** APEX 3.2: Explicitly mark model as deferred. Auto-detected based on required deps if not specified. */
  deferred?: boolean;
}

/**
 * APEX 3.1: ImplContext with conditional API exposure.
 * 
 * Deferred structural types (unions/groups marked with deferred: true)
 * are EXCLUDED from the `api` parameter. They MUST be created using `create()`
 * and returned from the factory function.
 */
export type ImplContext<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
> = {
  /** Inputs/Dependencies (Privileged views inside impl) */
  deps: ResolveShape<Deps, 'impl'>;
  /** 
   * Outputs/State with structural accessors.
   * APEX 3.1: Deferred structural types are NOT exposed here.
   * They must be created via `create()` and returned from impl.
   */
  api: ResolveShape<ExcludeDeferred<Props, DeferredKeys<Props>>, 'impl'>;
  /** Privileged access to OWN lifecycle and orchestrate children */
  __: PrivateInstanceLifecycle;
  /** Event that fires when model implementation executes */
  mounted: Event<void>;
  /**
   * APEX 3.1: Factory function for creating structural types.
   * This is the ONLY way to instantiate deferred unions/groups.
   */
  create: CreateFactory;
};

/**
 * APEX 3.1: Factory function type for creating structural types.
 */
export type CreateFactory = {
  /** Create a union instance */
  <U extends UnionDefinition>(union: U, options?: { deps?: any; initial?: any }): ResolveUnion<U, 'public'>;
  /** Create a group instance */
  <G extends GroupDefinition>(group: G, options?: { deps?: any; initial?: any }): ResolveGroup<G, 'public'>;
  /** Create a model instance */
  <M extends Model<any, any, any>>(model: M, options?: { deps?: any }): InferInstance<M>;
};

// ============================================================================
// MODEL DESCRIPTOR
// ============================================================================

export type PortDirection = 'in' | 'out' | 'bi';
export type Definition = UnitDefinition<any, any, any, any> | AnyModel | Generic<any>;

export type UnionManagerMetadata = {
  key: string;
  variants: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  initial: string | null;
};

export type GroupManagerMetadata = {
  key: string;
  members: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  initial: string[] | null;
};

/**
 * APEX 3.1: ModelDescriptor now includes deferredKeys to track
 * structural types (unions/groups) that are marked with deferred: true.
 * These types require creation in impl() and must be returned from the factory.
 */
export interface ModelDescriptor {
  props: Record<
    string,
    {
      kind: UnitKind;
      offset: number;
      initial: any;
      default?: any;
      isDep: boolean;
      optional: boolean;
      direction: PortDirection;
      model?: AnyModel;
      union?: UnionDefinition;
      group?: GroupDefinition;
      /** APEX 3.1: True if this structural type is deferred */
      deferred?: boolean;
    }
  >;
  totalSize: number;
  AccessorClass: new (memory: unknown[], baseOffset: number, ctrl?: any) => any;
  unionManagers: UnionManagerMetadata[];
  groupManagers: GroupManagerMetadata[];
  /** APEX 3.1: Keys of deferred structural types that must be created in impl() */
  deferredKeys: string[];
}

// ============================================================================
// UTILITIES
// ============================================================================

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

export type OptionalKeys<T> = T extends any
  ? {
      [K in keyof T]: T[K] extends { optional: true } ? K : never;
    }[keyof T]
  : never;

export type RequiredKeys<T> = T extends any ? Exclude<keyof T, OptionalKeys<T>> : never;

export type ResolveCreateDeps<S> = {
  [K in RequiredKeys<S>]: S[K] extends UnitDefinition<any, any, any, any>
    ? ResolveUnit<S[K], 'public'>
    : S[K] extends AnyModel
      ? InferInstance<S[K]>
      : S[K];
} & {
  [K in OptionalKeys<S>]?: S[K] extends UnitDefinition<any, any, any, any>
    ? ResolveUnit<S[K], 'public'>
    : S[K] extends AnyModel
      ? InferInstance<S[K]>
      : S[K];
};

export type CreateOptions<M extends AnyModel, Inst = InferInstance<M>> = {
  model: M;
  isActive?: boolean;
  initial?: string | string[] | null | Record<string, string | string[] | null>; // For Unions/Groups
  sharedDeps?: Record<string, any>;
  deps?: M extends Model<any, infer D, any> ? ResolveCreateDeps<D> : Record<string, any>;
  props?: DeepPartial<Inst>;
};

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends StoreWritable<infer V>
    ? V | StoreWritable<V>
    : T[P] extends Store<infer V>
      ? V | Store<V>
      : T[P] extends object
        ? DeepPartial<T[P]>
        : T[P];
};

// ============================================================================
// APEX 3.1: RETURN CONTRACT TYPES
// ============================================================================

/**
 * APEX 3.1: Required return type for impl functions.
 * If the model has deferred structural types in api, they MUST be returned.
 * 
 * This type enforces that all deferred keys are present in the return type.
 */
export type RequiredReturns<
  Props extends Record<string, Definition>,
  DeferredK extends keyof Props = DeferredKeys<Props>,
> = DeferredK extends never
  ? // No deferred keys - return type is optional
    Record<string, any> | void
  : // Has deferred keys - they MUST be returned
    {
      [K in DeferredK]: Props[K] extends UnionDefinition
        ? ResolveUnion<Props[K], 'public'>
        : Props[K] extends GroupDefinition
          ? ResolveGroup<Props[K], 'public'>
          : never;
    } & Record<string, any>;
