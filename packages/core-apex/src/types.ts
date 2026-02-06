import type { Store, Event, Effect, StoreWritable, EventCallable, Unit } from 'effector';
import type { Generic, ApplyReplacement } from './mapper';
import type { UnitDefinition, UnitKind, UnitDirection } from './definitions';

export { T_MARKER, Generic, ApplyReplacement } from './mapper';
export { UnitDefinition, UnitKind, UnitDirection } from './definitions';

// ============================================================================
// V2.0 TYPE SYSTEM - CONTEXT-BASED TYPE RESOLUTION
// ============================================================================

export type AccessContextV2 = 'public' | 'setup';

export interface TypeMarker<T> {
  __typeMarker: T;
}

export type IsTypeMarker<T> = T extends TypeMarker<any> ? true : false;
export type IsGeneric<T> = T extends Generic<any> ? true : false;

export type ExtractType<D extends UnitDefinition<any>> =
  D extends UnitDefinition<infer T, any, any, any> ? T : never;

export type ExtractTypes<D extends UnitDefinition<any>> =
  D extends UnitDefinition<infer P, infer D1, infer D2, infer F> ? [P, D1, D2, F] : never;

export type ResolveUnitV2<
  D extends UnitDefinition<any>,
  Ctx extends AccessContextV2 = 'public',
> = D extends { kind: 'store'; direction: 'in' }
  ? Ctx extends 'setup'
    ? StoreWritable<ExtractType<D>>
    : Store<ExtractType<D>>
  : D extends { kind: 'event'; direction: 'in' }
    ? Ctx extends 'setup'
      ? EventCallable<ExtractType<D>>
      : Event<ExtractType<D>>
    : D extends { kind: 'action'; direction: 'bi' }
      ? EventCallable<ExtractType<D>>
      : D extends { kind: 'effect'; direction: 'bi' }
        ? ExtractTypes<D> extends [infer P, infer D1, infer D2, infer F]
          ? Effect<P, D1, F>
          : never
        : never;

export type AnyModel = Model<any, any, any, any, any>;

// ============================================================================
// MODEL MATERIALIZATION TYPES (V2.0)
// ============================================================================

export type IsMaterializable<T> = T extends UnitDefinition<any> | AnyModel ? true : false;

export type ResolveShapeV2<
  Api extends Record<string, any>,
  Ctx extends AccessContextV2 = 'public',
> = {
  [K in keyof Api]: Api[K] extends UnitDefinition<any>
    ? ResolveUnitV2<Api[K], Ctx>
    : Api[K] extends AnyModel
      ? Materialize<Api[K], Ctx>
      : Api[K] extends Record<string, any>
        ? ResolveShapeV2<Api[K], Ctx>
        : Api[K];
};

export type MaterializeOne<T, Ctx extends AccessContextV2 = 'public'> =
  T extends UnitDefinition<any>
    ? ResolveUnitV2<T, Ctx>
    : T extends AnyModel
      ? Materialize<T, Ctx>
      : T;

export type MaterializeDeps<
  Deps extends Record<string, any>,
  Ctx extends AccessContextV2 = 'public',
> = {
  [K in keyof Deps]: Deps[K] extends UnitDefinition<any>
    ? ResolveUnitV2<Deps[K], Ctx>
    : Deps[K] extends AnyModel
      ? Materialize<Deps[K], Ctx>
      : Deps[K];
};

export type Materialize<M extends AnyModel, Ctx extends AccessContextV2 = 'public'> =
  M extends Model<infer Config, any, any, any, any>
    ? ResolveShapeV2<Config extends { api: infer Api extends Record<string, any> } ? Api : {}, Ctx>
    : never;

// ============================================================================
// 1. DEFINITIONS (INSTRUCTION SET)
// ============================================================================

export type PortDirection = 'in' | 'out' | 'bi';
export type DefOptional<T extends Definition> = T & { optional: true };
export type Definition = UnitDefinition<any, any, any, any> | AnyModel | Generic<any>;

// ============================================================================
// 2. NEW API TYPES - DYNAMIC FLAT COMPOSITION (V2.0)
// ============================================================================

export type UnwrapModel<T> =
  T extends Model<any, any, any, any, any>
    ? T
    : T extends { model: infer M extends Model<any, any, any, any, any> }
      ? M
      : never;

/**
 * ModeGroupController - Public Switchboard controls for a mode group under `__`.
 * Defined in ARCHITECTURE_RESOLUTION.md 4.2.1
 */
export type ModeGroupController = {
  /** The key of the currently active mode. Read-only for public consumers. */
  $current: Store<string | null>;
  /** Fires on successful transition */
  changed: Event<{ from: string; to: string }>;
  /** Command to request a mode switch */
  setMode: EventCallable<string | null>;
};

/**
 * PrivateModeGroupController - Writable Switchboard controls for setup context.
 */
export type PrivateModeGroupController = {
  /** The key of the currently active mode. Writable for the owner. */
  $current: StoreWritable<string | null>;
  /** Fires on successful transition */
  changed: Event<{ from: string; to: string }>;
  /** Command to request a mode switch */
  setMode: EventCallable<string | null>;
};

/**
 * SingleModeLifecycle - Lifecycle API for a single mode case under `__`.
 * Defined in ARCHITECTURE_RESOLUTION.md 4.2.2
 */
export type SingleModeLifecycle = {
  /** Reactive store indicating if this specific mode is active */
  $active: Store<boolean>;
  /** Command to enable this mode (alias for group.__.setMode(caseName)) */
  enable: EventCallable<void>;
};

/**
 * InstanceLifecycle - Public lifecycle API for a model instance under `__`.
 * Defined in ARCHITECTURE_RESOLUTION.md 4.1
 */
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

/**
 * PrivateInstanceLifecycle - Privileged lifecycle API for setup context.
 * Defined in ARCHITECTURE_RESOLUTION.md 6.2
 */
export type PrivateInstanceLifecycle = {
  /** Reactive store indicating if the instance is active (writable inside setup) */
  $active: StoreWritable<boolean>;
  /** Command to enable the instance */
  enable: EventCallable<void>;
  /** Command to disable the instance */
  disable: EventCallable<void>;
  /** Command to toggle active state */
  toggle: EventCallable<void>;
};

/**
 * ModeCase - Represents a single mode case in the new flat mode API.
 */
export type ModeCase<ModelType extends Model<any, any, any, any, any>> =
  | ModelType
  | {
      model: ModelType;
      props?: Partial<Definition>;
    };

/**
 * ModeGroup - New flat structure for mode groups.
 */
export type ModeGroup = Record<string, ModeCase<Model<any, any, any, any, any>>>;

export type FeatureDefinition =
  | Model<any, any, any, any, any>
  | {
      __type: 'dynamic';
      model: Model<any, any, any, any, any>;
      initial: boolean;
    }
  | {
      __type: 'reactive';
      model: Model<any, any, any, any, any>;
      $control: Store<boolean>;
    };

/**
 * SetupContext - The single context object passed to `setup`.
 * Defined in ARCHITECTURE_RESOLUTION.md 6.2
 */
export type SetupContext<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = Record<string, FeatureDefinition>,
  Modes extends Record<string, ModeGroup> = Record<string, ModeGroup>,
> = {
  /** Inputs/Dependencies (Privileged views inside setup) */
  deps: ResolveShape<Deps, 'setup'>;
  /** Outputs/State with flat accessors to modes and features */
  api: Flat<
    ResolveShape<Props, 'setup'> & { [K in keyof Features]: InferInstance<Features[K]> } & {
      [G in keyof Modes]: {
        [C in keyof Modes[G]]: InferInstance<UnwrapModel<Modes[G][C]>> & {
          __: SingleModeLifecycle;
        };
      } & {
        /** Mode group controller (Private/Writable for owner) */
        __: PrivateModeGroupController;
      };
    }
  >;
  /** Privileged access to OWN lifecycle and orchestrate children */
  __: PrivateInstanceLifecycle;
  /** Event that fires when model implementation executes */
  mounted: Event<void>;
};

// ============================================================================
// 3. TYPE RESOLUTION (VIRTUAL MEMORY)
// ============================================================================

export type AccessContext = 'public' | 'setup';

export type ResolveUnit<D, C extends AccessContext = 'public'> = D extends {
  kind: 'store';
  direction: 'in';
}
  ? C extends 'setup'
    ? StoreWritable<ExtractType<D>>
    : Store<ExtractType<D>>
  : D extends { kind: 'storeWritable'; direction: 'bi' }
    ? StoreWritable<ExtractType<D>>
    : D extends { kind: 'action'; direction: 'bi' }
      ? EventCallable<ExtractType<D>>
      : D extends { kind: 'event'; direction: 'in' }
        ? C extends 'setup'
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
              : never;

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

type Flat<T> = Compute<T>;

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

export interface ModelInstanceMethods<P = any> {
  /** Create an adapter projection with transformations */
  map<T extends Partial<{ [K in keyof P]: TransformFunction<P, K> }>>(
    transforms: T,
  ): MappedInstance<P, T>;
}

/**
 * InferInstance - Infers the runtime instance type from a Model.
 * Defined in ARCHITECTURE_RESOLUTION.md 4
 */
export type InferInstance<M> =
  M extends Model<infer P, infer D, infer F, infer Mo, infer R>
    ? Compute<
        ResolveShape<P, 'public'> &
          ResolveShape<D, 'public'> &
          ModelInstanceMethods<ResolveShape<P, 'public'>> & {
            /** Lifecycle controls for the instance */
            __: InstanceLifecycle;
          } & {
            [K in keyof F]: F[K] extends Model<any, any, any, any, any>
              ? InferInstance<F[K]>
              : F[K] extends { model: infer FM }
                ? InferInstance<FM>
                : any;
          } & {
            [G in keyof Mo]: {
              [K in keyof Mo[G]]: InferInstance<UnwrapModel<Mo[G][K]>> & {
                __: SingleModeLifecycle;
              };
            } & {
              /** Switchboard controls for the mode group */
              __: ModeGroupController;
            };
          } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R)
      >
    : never;

// ============================================================================
// 5. MODEL CONFIGURATION
// ============================================================================

export type MappedModel<
  M extends Model<any, any, any, any, any>,
  Mapping extends Record<string, any>,
> =
  M extends Model<infer Props, infer Deps, infer Features, infer Modes, infer Result>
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
        ApplyReplacement<Features, Mapping> extends infer R
          ? R extends Record<string, FeatureDefinition>
            ? R
            : any
          : any,
        ApplyReplacement<Modes, Mapping> extends infer R
          ? R extends Record<string, ModeGroup>
            ? R
            : any
          : any,
        Result
      >
    : never;

/**
 * Model - The core model type (Blueprint).
 */
export interface Model<
  Props extends { [K in keyof Props]: Definition } = any,
  Deps extends { [K in keyof Deps]: Definition } = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Deps, Features, Modes, Result>;
  $descriptor: ModelDescriptor;

  mapGeneric<Mapping extends Record<string, any>>(
    mapping: Mapping,
  ): MappedModel<Model<Props, Deps, Features, Modes, Result>, Mapping>;

  active(): FeatureDefinition;
  active(initial: boolean): FeatureDefinition & { __type: 'dynamic'; initial: boolean };
  active(
    $control: Store<boolean>,
  ): FeatureDefinition & { __type: 'reactive'; $control: Store<boolean> };
}

/**
 * ModelConfig - Configuration object for creating a Model (Blueprint).
 */
export interface ModelConfig<
  Props extends { [K in keyof Props]: Definition } = any,
  Deps extends { [K in keyof Deps]: Definition } = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  api?: Props;
  deps?: Deps;
  features?: Features;
  modes?: Modes;
  setup?: (context: SetupContext<Props, Deps, Features, Modes>) => Result;
}

// ============================================================================
// 6. MODEL DESCRIPTOR & MANAGER METADATA
// ============================================================================

export type ModeManagerMetadata = {
  groupName: string;
  cases: string[];
  hasManager: boolean;
};

export type FeatureManagerMetadata = {
  key: string;
  type: 'dynamic' | 'reactive' | 'static';
  hasManager: boolean;
  initial?: boolean;
};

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
    }
  >;
  features: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  modes: Record<string, { cases: Record<string, { offset: number; descriptor: ModelDescriptor }> }>;
  totalSize: number;
  AccessorClass: new (memory: unknown[], baseOffset: number, ctrl?: any) => any;
  modeManagers: ModeManagerMetadata[];
  featureManagers: FeatureManagerMetadata[];
}

// ============================================================================
// 6. UTILITIES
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

export type FeatureOptions<F extends Record<string, FeatureDefinition>> = {
  [K in keyof F]?: F[K] extends AnyModel
    ? Omit<CreateOptions<F[K]>, 'model'>
    : F[K] extends { model: infer FM extends AnyModel }
      ? Omit<CreateOptions<FM>, 'model'>
      : any;
};

export type CreateOptions<M extends AnyModel, Inst = InferInstance<M>> = {
  model: M;
  isActive?: boolean;
  features?: FeatureOptions<M['_config']['features']>;
} & (RequiredKeys<M['_config']['deps']> extends never
  ? { deps?: ResolveCreateDeps<M['_config']['deps']> }
  : { deps: ResolveCreateDeps<M['_config']['deps']> }) &
  (GenericKeys<M['_config']['api']> extends never
    ? { props?: DeepPartial<Inst> }
    : {
        props: DeepPartial<Inst> & RequiredInitials<M['_config']['api'], Inst>;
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
