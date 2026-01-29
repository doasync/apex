import type { Store, Event, Effect, StoreWritable, EventCallable } from 'effector';
import type { Generic, ApplyReplacement } from './mapper';

export { T_MARKER, Generic, ApplyReplacement } from './mapper';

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
// 2. NEW API TYPES - DYNAMIC FLAT COMPOSITION
// ============================================================================

/**
 * ModeCase - Represents a single mode case in the new flat mode API.
 * Can be either:
 * 1. A simple Model reference (shorthand)
 * 2. A configuration object with model, optional props override, and inject function
 *
 * @example
 * // Shorthand: Simple Model
 * { winning: winningModel }
 *
 * // Configuration Object: Advanced Setup
 * {
 *   losing: {
 *     model: losingModel,
 *     props: { $multiplier: define.store(0.2) },
 *     inject: (scope) => ({ $score: scope.$score }),
 *   }
 * }
 */
export type ModeCase<
  ModelType extends Model<any, any, any, any, any>,
> = ModelType | {
    model: ModelType;
    props?: Partial<Definition>;
    inject?: (scope: any) => Partial<any>;
  };

/**
 * ModeGroup - New flat structure for mode groups.
 * Direct mapping of case names to ModeCase definitions.
 * Replaces the old nested source/match/cases structure.
 *
 * @example
 * {
 *   state: {
 *     winning: winningModel,
 *     losing: { model: losingModel, inject: (s) => ({ $score: s.$score }) },
 *     draw: drawModel,
 *   }
 * }
 */
export type ModeGroup<
  ParentProps = Record<string, Definition>,
> = Record<string, ModeCase<Model<any, any, any, any, any>>>;

/**
 * SingleModeManager - Manager API for a single mode case.
 * Provides lifecycle control and state observation for one mode.
 */
export type SingleModeManager = {
  /** Reactive store indicating if this mode is currently active */
  $active: Store<boolean>;
  /** Event to manually enter/activate this mode */
  enter: EventCallable<void>;
  /** Event to manually exit/deactivate this mode */
  exit: EventCallable<void>;
  /** Event triggered when mode active state changes */
  changed: Event<{ from: boolean; to: boolean }>;
};

/**
 * ModeGroupManager - Manager API for an entire mode group.
 * Provides access to the currently active mode and all mode case managers.
 *
 * @template Cases - Record of case names to their respective Model types
 */
export type ModeGroupManager<
  Cases extends Record<string, any>,
> = {
  /** Currently active mode name (or null if idle) - writable for manual control */
  $current: StoreWritable<string | null>;
  /** Reactive store indicating if no mode is currently active */
  $idle: Store<boolean>;
  /** Access to individual mode case managers */
} & {
  [K in keyof Cases]: SingleModeManager;
};

/**
 * FeatureManager - Manager API for a single feature.
 * Provides lifecycle control for toggleable features.
 */
export type FeatureManager = {
  $active: Store<boolean>;
  enable?: Event<void>;
  disable?: Event<void>;
  toggle?: Event<void>;
  changed: Event<{ from: boolean; to: boolean }>;
};

/**
 * ManualFeatureManager - Manager API for dynamic manual features.
 */
export type ManualFeatureManager = {
  $active: Store<boolean>;
  enable: EventCallable<void>;
  disable: EventCallable<void>;
  toggle: EventCallable<void>;
  changed: Event<{ from: boolean; to: boolean }>;
};

/**
 * ReactiveFeatureManager - Manager API for reactive features (read-only).
 */
export type ReactiveFeatureManager = {
  $active: Store<boolean>;
  changed: Event<{ from: boolean; to: boolean }>;
};

/**
 * FeatureDefinition - Supports three feature definition styles:
 *
 * 1. **Static Feature** (Model): Always active, no control API
 *    ```ts
 *    brain: InternalLogic
 *    ```
 *
 * 2. **Dynamic Manual Feature**: Controlled via enable/disable/toggle events
 *    ```ts
 *    logger: Logger.active(false) // { __type: 'dynamic', model: Logger, initial: false }
 *    ```
 *
 * 3. **Reactive Feature**: State controlled externally via a store
 *    ```ts
 *    analytics: Analytics.active($enabledStore) // { __type: 'reactive', model: Analytics, $control: $enabledStore }
 *    ```
 */
export type FeatureDefinition =
  /** Static feature - always active, no manager API provided */
  | Model<any, any, any, any, any>
  /** Dynamic manual feature - with initial state, provides full manager API */
  | {
      __type: 'dynamic';
      model: Model<any, any, any, any, any>;
      initial: boolean;
    }
  /** Reactive feature - controlled externally, provides read-only API */
  | {
      __type: 'reactive';
      model: Model<any, any, any, any, any>;
      $control: Store<boolean>;
    };

/**
 * ImplEnvironment - The second argument to `impl` providing manager APIs.
 * Provides access to:
 * - Mode managers for each mode group
 * - Feature managers for dynamic features
 *
 * @template Features - Feature definition record
 * @template Modes - Mode group definitions
 */
export type ImplEnvironment<
  Features extends Record<string, FeatureDefinition> = Record<string, FeatureDefinition>,
  Modes extends Record<string, ModeGroup> = Record<string, ModeGroup>,
  Deps = any,
> = {
  /** Access to injected dependencies */
  deps: Deps;
  /** Access to mode group managers */
  modes: {
    [K in keyof Modes]: ModeGroupManager<
      Modes[K] extends Record<string, any> ? Modes[K] : never
    >;
  };
  /** Access to feature managers (only for dynamic/reactive features) */
  features: {
    [K in keyof Features]: Features[K] extends { __type: 'dynamic' }
      ? ManualFeatureManager
      : Features[K] extends { __type: 'reactive' }
        ? ReactiveFeatureManager
        : never;
  };
};

// ============================================================================
// 3. TYPE RESOLUTION (VIRTUAL MEMORY)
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

export type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };

type Flat<T> = T extends object
    ? { [K in keyof T]: T[K] }
    : T;

/**
 * InferInstance - Infers the runtime instance type from a Model.
 *
 * Now includes proper handling for:
 * - Features (both static and dynamic)
 * - Mode groups with new flat structure
 * - Manager API access (via ImplEnvironment in impl)
 *
 * The instance provides access to:
 * 1. Props (resolved definitions)
 * 2. Features (their instances)
 * 3. Modes (case instances)
 * 4. Result (from impl)
 */
export type InferInstance<M> =
  M extends Model<infer P, any, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> & {
          [K in keyof F]: F[K] extends Model<any, any, any, any, any>
            ? InferInstance<F[K]>
            : F[K] extends { __type: 'dynamic' | 'reactive'; model: infer FM extends Model<any, any, any, any, any> }
              ? InferInstance<FM>
              : never;
        } & {
          [G in keyof Mo]: Mo[G] extends Record<string, any>
            ? {
                [K in keyof Mo[G]]: Mo[G][K] extends {
                    model: infer CM extends Model<any, any, any, any, any>;
                  }
                  ? InferInstance<CM>
                  : Mo[G][K] extends Model<any, any, any, any, any>
                    ? InferInstance<Mo[G][K]>
                    : never;
              }
            : {};
        } & {
          /** Access to mode group managers */
          modes: {
            [K in keyof Mo]: ModeGroupManager<
              Mo[K] extends Record<string, any> ? Mo[K] : never
            >;
          };
          /** Access to feature managers (only for dynamic/reactive features) */
          features: {
            [K in keyof F]: F[K] extends { __type: 'dynamic' }
              ? ManualFeatureManager
              : F[K] extends { __type: 'reactive' }
                ? ReactiveFeatureManager
                : F[K] extends Model<any, any, any, any, any>
                  ? null
                  : never;
          };
          /** Access to all managers from a single root */
          managers: {
            modes: {
              [K in keyof Mo]: ModeGroupManager<
                Mo[K] extends Record<string, any> ? Mo[K] : never
              >;
            };
            features: {
              [K in keyof F]: F[K] extends { __type: 'dynamic' }
                ? ManualFeatureManager
                : F[K] extends { __type: 'reactive' }
                  ? ReactiveFeatureManager
                  : never;
            };
          };
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R)
      >
    : never;

// ============================================================================
// 4. LEGACY MODE GROUP TYPE (for backward compatibility)
// ============================================================================

/**
 * @deprecated Use the new flat ModeGroup type instead.
 * Kept for backward compatibility during migration.
 */
export type LegacyModeGroup<
  ParentProps extends Record<string, Definition>,
  SourceValue,
  CaseKeys extends string,
> = {
  source: (
    scope: ParentProps,
  ) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any, any> };
};

// ============================================================================
// 5. MODEL CONFIGURATION
// ============================================================================

/**
 * Model - The core model type representing a composable state machine.
 *
 * @template Props - Props definitions (stores, events, effects, etc.)
 * @template Deps - Dependencies that must be injected
 * @template Features - Feature definitions (static, dynamic, or reactive)
 * @template Modes - Mode group definitions (flat structure)
 * @template Result - Additional result type from impl
 */
export interface Model<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Deps, Features, Modes, Result>;
  $descriptor: ModelDescriptor;

  /**
   * Defines this Model as a feature with optional dynamic activation control.
   *
   * Supports three feature definition styles:
   * 1. **Static Feature** (no argument): Model is always active.
   *    ```ts
   *    brain: InternalLogic  // Static - always on
   *    ```
   *
   * 2. **Dynamic Manual Feature** (boolean): Model with manual control API.
   *    ```ts
   *    logger: Logger.active(false)  // Initially off, can be enabled/disabled via events
   *    ```
   *
   * 3. **Dynamic Reactive Feature** (Store<boolean>): Model controlled externally.
   *    ```ts
   *    analytics: Analytics.active($analyticsEnabled)  // State controlled by $analyticsEnabled store
   *    ```
   *
   * @param initial - Optional initial state (boolean) or external control store (Store<boolean>)
   * @returns A feature definition that can be used in a model's `features` configuration
   *
   * @example Static Feature (Always On)
   * ```ts
   * export const GameModel = model({
   *   features: {
   *     brain: InternalLogic,  // Always active
   *   },
   * });
   * ```
   *
   * @example Dynamic Manual Feature
   * ```ts
   * export const GameModel = model({
   *   features: {
   *     logger: Logger.active(false),  // Initially off
   *   },
   *   impl: (scope, { features }) => {
   *     // Enable logger on score change
   *     sample({
   *       clock: scope.$score,
   *       target: features.logger.enable,
   *     });
   *   },
   * });
   * ```
   *
   * @example Dynamic Reactive Feature
   * ```ts
   * const $analyticsEnabled = createStore(false);
   *
   * export const GameModel = model({
   *   features: {
   *     analytics: Analytics.active($analyticsEnabled),  // Controlled externally
   *   },
   * });
   * ```
   */
  active(): FeatureDefinition;
  active(initial: boolean): FeatureDefinition & { __type: 'dynamic'; initial: boolean };
  active($control: Store<boolean>): FeatureDefinition & { __type: 'reactive'; $control: Store<boolean> };
}

/**
 * ModelConfig - Configuration object for creating a Model.
 *
 * @template Props - Props definitions
 * @template Deps - Dependencies to be injected
 * @template Features - Feature definitions
 * @template Modes - Mode group definitions
 * @template Result - Return type from impl
 */
export interface ModelConfig<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  /** Props definitions - stores owned by this model */
  props?: Props;
  /** Dependencies - values that must be injected */
  deps?: Deps;
  /** Features - static, dynamic, or reactive feature definitions */
  features?: Features;
  /** Modes - flat mode group definitions */
  modes?: Modes;
  /** Implementation function with access to manager APIs */
  impl?: (
    scope: InferInstance<Model<Props, Deps, Features, Modes, void>>,
    env: ImplEnvironment<Features, Modes, ResolveShape<Deps>>,
  ) => Result;
}

// ============================================================================
// 6. MODEL DESCRIPTOR & MANAGER METADATA
// ============================================================================

/**
 * ModeManagerMetadata - Metadata about a mode group for manager API generation.
 * This is stored in the ModelDescriptor for use by the factory at runtime.
 */
export type ModeManagerMetadata = {
  /** The name of the mode group */
  groupName: string;
  /** List of case names in this mode group */
  cases: string[];
  /** Whether this mode group has a manager API (always true for new flat modes) */
  hasManager: boolean;
};

/**
 * FeatureManagerMetadata - Metadata about a feature for manager API generation.
 * This is stored in the ModelDescriptor for use by the factory at runtime.
 */
export type FeatureManagerMetadata = {
  /** The feature key name */
  key: string;
  /** The type of feature definition */
  type: 'dynamic' | 'reactive' | 'static';
  /** Whether this feature has a manager API (true for dynamic/reactive) */
  hasManager: boolean;
  /** Initial state for dynamic features */
  initial?: boolean;
};

/**
 * InjectConfig - Metadata about dependency injection in mode cases.
 * This is stored in the ModelDescriptor for use by the factory at runtime.
 */
export type InjectConfig = {
  /** The mode group name */
  modeGroup: string;
  /** The case name within the mode group */
  caseName: string;
  /** The injection function that maps parent scope to child deps */
  injectFn: (scope: any) => Partial<any>;
};

/**
 * ModelDescriptor - Internal descriptor used for model instantiation.
 * Contains metadata about props, features, and modes for runtime processing.
 */
export interface ModelDescriptor {
  /** Props definitions with offset information */
  props: Record<string, { kind: string; offset: number; initial: any; isDep?: boolean }>;
  /** Features with offset and descriptor information */
  features: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  /** Modes with cases, offset, and descriptor information */
  modes: Record<string, { cases: Record<string, { offset: number; descriptor: ModelDescriptor }> }>;
  /** Total memory size required for this model */
  totalSize: number;
  /** The generated accessor class for this model */
  AccessorClass: new (memory: unknown[], baseOffset: number, ctrl?: unknown) => any;
  /** Metadata about mode groups for manager API generation */
  modeManagers: ModeManagerMetadata[];
  /** Metadata about features for manager API generation */
  featureManagers: FeatureManagerMetadata[];
  /** Dependency injection configurations for mode cases */
  injectConfigs: InjectConfig[];
  /** Whether this model uses the legacy mode structure */
  hasLegacyModes: boolean;
}

// ============================================================================
// 6. UTILITIES
// ============================================================================

/**
 * SubstituteGeneric - Recursively replaces Generic markers.
 *
 * @deprecated Use ApplyReplacement from ./mapper instead.
 * Kept for backward compatibility within the codebase.
 */
export type SubstituteGeneric<T, Replacement, ID extends string = 'T'> = ApplyReplacement<
  T,
  Replacement,
  ID
>;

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
  deps?: ResolveShape<M['_config']['deps']>;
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
