import type { Store, Event, Effect, StoreWritable, EventCallable, Unit } from 'effector';
import type { Generic, ApplyReplacement } from './mapper';
import type { UnitDefinition, UnitKind, UnitDirection } from './definitions';

export { T_MARKER, Generic, ApplyReplacement } from './mapper';
export { UnitDefinition, UnitKind, UnitDirection } from './definitions';

// ============================================================================
// V2.0 TYPE SYSTEM - CONTEXT-BASED TYPE RESOLUTION
// ============================================================================

/**
 * AccessContextV2 - Determines what type access level is needed for v2.0 type system.
 * - 'public': Returns read-only types where appropriate (Store for 'in' stores, Event for 'in' events)
 * - 'setup': Returns full access types (StoreWritable for stores, EventCallable for events)
 */
export type AccessContextV2 = 'public' | 'setup';

/**
 * TypeMarker - A marker interface for generic type parameters.
 * Used to define models with generic types that are resolved at instantiation.
 *
 * @template T - The generic type to mark
 *
 * @example
 * ```ts
 * type MyGeneric<T> = TypeMarker<T>;
 * ```
 */
export interface TypeMarker<T> {
  /** Type marker symbol for identifying generic types */
  __typeMarker: T;
}

/**
 * IsTypeMarker - Type guard to check if a type is a TypeMarker.
 *
 * @template T - The type to check
 *
 * @example
 * ```ts
 * type IsMarked = IsTypeMarker<TypeMarker<string>>; // true
 * type IsNotMarked = IsTypeMarker<string>; // false
 * ```
 */
export type IsTypeMarker<T> = T extends TypeMarker<any> ? true : false;

/**
 * IsGeneric - Type guard to check if a type is a Generic marker.
 *
 * @template T - The type to check
 *
 * @example
 * ```ts
 * type IsGen = IsGeneric<Generic<'T'>>; // true
 * type IsNotGen = IsGeneric<string>; // false
 * ```
 */
export type IsGeneric<T> = T extends Generic<any> ? true : false;

/**
 * ExtractType - Extracts the primary type parameter from a UnitDefinition.
 *
 * @template D - The UnitDefinition to extract from
 *
 * @example
 * ```ts
 * type Def = UnitDefinition<string>;
 * type Extracted = ExtractType<Def>; // string
 * ```
 */
export type ExtractType<D extends UnitDefinition<any>> = D extends UnitDefinition<infer T, any, any, any>
  ? T
  : never;

/**
 * ExtractTypes - Extracts all type parameters from a UnitDefinition.
 * Returns a tuple of [T, P, D, F].
 *
 * @template D - The UnitDefinition to extract from
 *
 * @example
 * ```ts
 * type Def = UnitDefinition<number, string, void, Error>;
 * type Extracted = ExtractTypes<Def>; // [number, string, void, Error]
 * ```
 */
export type ExtractTypes<D extends UnitDefinition<any>> = D extends UnitDefinition<
  infer P,
  infer D1,
  infer D2,
  infer F
>
  ? [P, D1, D2, F]
  : never;

/**
 * ResolveUnitV2 - Resolves a UnitDefinition to its Effector Unit type based on context.
 *
 * This is the core type resolution function for the Apex v2.0 type system.
 * It returns different types based on:
 * - The unit's kind (store, event, action, effect)
 * - The unit's direction (in, bi)
 * - The access context (public vs setup)
 *
 * @template D - The UnitDefinition to resolve
 * @template Ctx - The AccessContextV2 ('public' or 'setup')
 *
 * **Store kind - 'in' direction:**
 * - setup context: StoreWritable<T> (full write access)
 * - public context: Store<T> (read-only access)
 *
 * **Event kind - 'in' direction:**
 * - setup context: EventCallable<T> (can trigger events)
 * - public context: Event<T> (can only listen)
 *
 * **Action kind - 'bi' direction:**
 * - Both contexts: EventCallable<T> (always callable)
 *
 * **Effect kind - 'bi' direction:**
 * - Both contexts: Effect<P, D, F> (always callable)
 *
 * @example
 * ```ts
 * // Store definition
 * type StoreDef = UnitDefinition<number> & { kind: 'store'; direction: 'in' };
 * type PublicStore = ResolveUnitV2<StoreDef, 'public'>; // Store<number>
 * type SetupStore = ResolveUnitV2<StoreDef, 'setup'>; // StoreWritable<number>
 *
 * // Event definition
 * type EventDef = UnitDefinition<string> & { kind: 'event'; direction: 'in' };
 * type PublicEvent = ResolveUnitV2<EventDef, 'public'>; // Event<string>
 * type SetupEvent = ResolveUnitV2<EventDef, 'setup'>; // EventCallable<string>
 * ```
 */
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

/**
 * AnyModel - Represents a Model with any generic type parameters.
 * Used for type signatures where specific model parameters are not needed.
 */
export type AnyModel = Model<any, any, any, any, any>;

// ============================================================================
// MODEL MATERIALIZATION TYPES (V2.0)
// ============================================================================

/**
 * IsMaterializable - Type guard to check if a type can be materialized.
 * A type is materializable if it's a UnitDefinition or an AnyModel.
 *
 * @template T - The type to check
 *
 * @example
 * ```ts
 * type IsMat1 = IsMaterializable<UnitDefinition<number>>; // true
 * type IsMat2 = IsMaterializable<AnyModel>; // true
 * type IsMat3 = IsMaterializable<string>; // false
 * ```
 */
export type IsMaterializable<T> = T extends UnitDefinition<any> | AnyModel ? true : false;

/**
 * ResolveShapeV2 - Resolves a model's api object to concrete types.
 * This v2.0 version handles both UnitDefinition and nested AnyModel.
 *
 * For each property in the Api object:
 * - If it's a UnitDefinition: resolves it using ResolveUnitV2 based on context
 * - If it's an AnyModel: recursively materializes it
 * - Otherwise: returns the type as-is
 *
 * @template Api - The API object (Record<string, UnitDefinition | AnyModel | any>)
 * @template Ctx - The AccessContextV2 ('public' or 'setup')
 *
 * @example
 * ```ts
 * const MyModel = model({
 *   api: {
 *     $count: define.store(0),
 *     increment: define.action<number>(),
 *     nested: NestedModel,
 *   },
 * });
 *
 * // In public context (read-only access)
 * type PublicShape = ResolveShapeV2<typeof MyModel._config.api, 'public'>;
 * // = { $count: Store<number>, increment: EventCallable<number>, nested: PublicShape<NestedModel> }
 *
 * // In setup context (full access)
 * type SetupShape = ResolveShapeV2<typeof MyModel._config.api, 'setup'>;
 * // = { $count: StoreWritable<number>, increment: EventCallable<number>, nested: SetupShape<NestedModel> }
 * ```
 */
export type ResolveShapeV2<
  Api extends Record<string, any>,
  Ctx extends AccessContextV2 = 'public',
> = {
  [K in keyof Api]: Api[K] extends UnitDefinition<any>
    ? ResolveUnitV2<Api[K], Ctx>
    : Api[K] extends AnyModel
      ? Materialize<Api[K], Ctx>
      : Api[K];
};

/**
 * MaterializeOne - Materialize a single value (UnitDefinition or Model).
 *
 * @template T - The type to materialize
 * @template Ctx - The AccessContextV2 ('public' or 'setup')
 *
 * @example
 * ```ts
 * // Materializing a UnitDefinition
 * type StorePublic = MaterializeOne<UnitDefinition<number>, 'public'>; // Store<number>
 * type StoreSetup = MaterializeOne<UnitDefinition<number>, 'setup'>; // StoreWritable<number>
 *
 * // Materializing a Model
 * type ModelPublic = MaterializeOne<MyModel, 'public'>; // Public API of MyModel
 *
 * // Non-materializable types pass through
 * type Plain = MaterializeOne<string, 'public'>; // string
 * ```
 */
export type MaterializeOne<T, Ctx extends AccessContextV2 = 'public'> = T extends UnitDefinition<any>
  ? ResolveUnitV2<T, Ctx>
  : T extends AnyModel
    ? Materialize<T, Ctx>
    : T;

/**
 * MaterializeDeps - Resolves a model's deps object to required types.
 * Similar to ResolveShape but specifically for dependency resolution.
 *
 * @template Deps - The deps object (Record<string, UnitDefinition | AnyModel | any>)
 * @template Ctx - The AccessContextV2 ('public' or 'setup')
 *
 * @example
 * ```ts
 * const MyModel = model({
 *   deps: {
 *     $userId: define.store(''),
 *     authService: AuthModel,
 *   },
 * });
 *
 * type DepsPublic = MaterializeDeps<typeof MyModel._config.deps, 'public'>;
 * // = { $userId: Store<string>, authService: PublicShape<AuthModel> }
 *
 * type DepsSetup = MaterializeDeps<typeof MyModel._config.deps, 'setup'>;
 * // = { $userId: StoreWritable<string>, authService: SetupShape<AuthModel> }
 * ```
 */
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

/**
 * Materialize - Main materialization type that resolves a Model definition.
 * Converts a Model into its concrete Effector types based on context.
 *
 * This type extracts the API configuration from a Model and resolves all
 * UnitDefinition and nested Model types to their concrete Effector types.
 *
 * @template M - The Model to materialize (AnyModel)
 * @template Ctx - The AccessContextV2 ('public' or 'setup')
 *
 * @example
 * ```ts
 * // Simple model materialization
 * const SimpleModel = model({
 *   api: {
 *     $count: define.store(0),
 *     increment: define.action<number>(),
 *     reset: define.event(),
 *   },
 * });
 *
 * // Materialized type in public context (read-only)
 * type PublicApi = Materialize<typeof SimpleModel, 'public'>;
 * // = { $count: Store<number>, increment: EventCallable<number>, reset: Event<void> }
 *
 * // Materialized type in setup context (full access)
 * type SetupApi = Materialize<typeof SimpleModel, 'setup'>;
 * // = { $count: StoreWritable<number>, increment: EventCallable<number>, reset: EventCallable<void> }
 *
 * // Nested model materialization
 * const ParentModel = model({
 *   api: {
 *     child: ChildModel,
 *     $parentData: define.store(null),
 *   },
 * });
 *
 * type ParentPublic = Materialize<typeof ParentModel, 'public'>;
 * // = { child: PublicApi<ChildModel>, $parentData: Store<null> }
 * ```
 */
export type Materialize<M extends AnyModel, Ctx extends AccessContextV2 = 'public'> =
  M extends Model<infer Config, any, any, any, any>
    ? ResolveShapeV2<Config extends { api: infer Api extends Record<string, any> } ? Api : {}, Ctx>
    : never;

/**
 * ModelConfigV2 - Configuration object for creating a Model with v2.0 type system.
 *
 * @template Props - API definitions (v2 UnitDefinition types)
 * @template Deps - Dependencies that must be injected
 *
 * @example
 * ```ts
 * const config: ModelConfigV2 = {
 *   api: {
 *     $count: { kind: 'store', direction: 'in', default: 0 },
 *     increment: { kind: 'action', direction: 'bi' },
 *   },
 *   deps: {
 *     $userId: { kind: 'store', direction: 'in', default: '' },
 *   },
 * };
 * ```
 */
export type ModelConfigV2 = {
  /** API definitions - stores owned by this model (outputs/public interface) */
  api?: Record<string, AnyModel | UnitDefinition>;
  /** Dependencies - values that must be injected */
  deps?: Record<string, AnyModel | UnitDefinition>;
  /** Additional configuration properties */
  [key: string]: any;
};

// ============================================================================
// 1. DEFINITIONS (INSTRUCTION SET)
// ============================================================================

export type PortDirection = 'in' | 'out' | 'bi';

// Store types - read-only and two-way ports
export type DefStore<T> = { kind: 'store'; default: T; direction: 'in' };
export type DefStoreWritable<T> = { kind: 'storeWritable'; default: T; direction: 'bi' };

// Event types - observer and emitter ports
export type DefEvent<T> = { kind: 'event'; _payload?: T; direction: 'in' };
export type DefEventCallable<T> = { kind: 'eventCallable'; _payload?: T; direction: 'out' };
export type DefAction<T> = { kind: 'action'; _payload?: T; direction: 'bi' };

// Effect types - watcher and requestor ports
export type DefEffect<P, D, F = Error> = {
  kind: 'effect';
  _p?: P;
  _d?: D;
  _f?: F;
  direction: 'in';
};
export type DefEffectCallable<P, D, F = Error> = {
  kind: 'effectCallable';
  _p?: P;
  _d?: D;
  _f?: F;
  direction: 'out';
};

// Static value types (no direction)
export type DefVal<T> = { kind: 'val'; value: T };
export type DefDerived<T> = { kind: 'derived'; _type?: T };
export type DefArray<T> = { kind: 'array'; default: T[] };

// Optional definition wrapper
export type DefOptional<T extends Definition> = T & { optional: true };

// Definition union type
export type Definition =
  | DefStore<unknown>
  | DefStoreWritable<unknown>
  | DefEvent<unknown>
  | DefEventCallable<unknown>
  | DefAction<unknown>
  | DefVal<unknown>
  | DefDerived<unknown>
  | DefEffect<unknown, unknown, unknown>
  | DefEffectCallable<unknown, unknown, unknown>
  | DefArray<unknown>;

// ============================================================================
// 2. NEW API TYPES - DYNAMIC FLAT COMPOSITION
// ============================================================================

/**
 * ModeCase - Represents a single mode case in the new flat mode API.
 * Can be either:
 * 1. A simple Model reference (shorthand)
 * 2. A configuration object with model and optional props override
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
 *   }
 * }
 *
 * @deprecated Use the mode manager's inject() method inside impl instead.
 * The old inject property in mode case config is deprecated in favor of calling
 * modes.{groupName}.{caseName}.inject() in the impl function.
 */
export type ModeCase<ModelType extends Model<any, any, any, any, any>> =
  | ModelType
  | {
      model: ModelType;
      props?: Partial<Definition>;
      /** @deprecated Use modes.{groupName}.{caseName}.inject() in impl instead */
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
export type ModeGroup<ParentProps = Record<string, Definition>> = Record<
  string,
  ModeCase<Model<any, any, any, any, any>>
>;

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
  /** Inject dependencies into this mode case from parent scope */
  inject?: (deps: Record<string, Unit<any>>) => void;
};

/**
 * ModeGroupManager - Manager API for an entire mode group.
 * Provides access to the currently active mode and all mode case managers.
 *
 * @template Cases - Record of case names to their respective Model types
 */
export type ModeGroupManager<Cases extends Record<string, any>> = {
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
  inject?: (deps: Record<string, Unit<any>>) => void;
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
  inject: (deps: Record<string, Unit<any>>) => void;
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
 * SetupEnvironment - The second argument to `setup` providing manager APIs.
 * Provides access to:
 * - Mode managers for each mode group
 * - Feature managers for dynamic features
 *
 * @template Features - Feature definition record
 * @template Modes - Mode group definitions
 */
export type SetupEnvironment<
  Features extends Record<string, FeatureDefinition> = Record<string, FeatureDefinition>,
  Modes extends Record<string, ModeGroup> = Record<string, ModeGroup>,
  Deps = any,
> = {
  /** Access to injected dependencies */
  deps: Deps;
  /** Access to mode group managers */
  modes: {
    [K in keyof Modes]: ModeGroupManager<Modes[K] extends Record<string, any> ? Modes[K] : never>;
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

/**
 * SetupContext - The single context object passed to `setup`.
 * Provides access to:
 * - deps: Inputs/Dependencies (ReadOnly views unless Writable defined)
 * - api: Outputs/State (Full access even if defined as ReadOnly for public)
 * - modes: ModeManager<Api>
 * - features: FeatureManager<Api>
 * - mounted: Event<void> - Fires when the model setup executes
 *
 * @template Props - API definitions
 * @template Deps - Dependencies that must be injected
 * @template Features - Feature definitions
 * @template Modes - Mode group definitions
 */
export type SetupContext<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = Record<string, FeatureDefinition>,
  Modes extends Record<string, ModeGroup> = Record<string, ModeGroup>,
> = {
  /** Inputs/Dependencies (ReadOnly views unless Writable defined) */
  deps: ResolveShape<Deps, 'public'>;
  /** Outputs/State (Full access even if defined as ReadOnly for public) */
  api: ResolveShape<Props, 'impl'>;
  /** Access to mode group managers */
  modes: {
    [K in keyof Modes]: ModeGroupManager<Modes[K] extends Record<string, any> ? Modes[K] : never>;
  };
  /** Access to feature managers (only for dynamic/reactive features) */
  features: {
    [K in keyof Features]: Features[K] extends { __type: 'dynamic' }
      ? ManualFeatureManager
      : Features[K] extends { __type: 'reactive' }
        ? ReactiveFeatureManager
        : never;
  };
  /** Event that fires when the model setup executes */
  mounted: Event<void>;
};

// ============================================================================
// 3. TYPE RESOLUTION (VIRTUAL MEMORY)
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;

/**
 * AccessContext - Determines what type access level is needed
 * - 'public': Returns types as defined (Store for 'in', StoreWritable for 'bi', etc.)
 * - 'setup': Returns full access types (StoreWritable for all stores, EventCallable for all events)
 */
export type AccessContext = 'public' | 'setup';

/**
 * ResolveUnit - Resolves a Definition to its Effector Unit type.
 *
 * @template D - The Definition type to resolve
 * @template C - The AccessContext ('public' or 'setup')
 *
 * When C is 'public' (default):
 * - store → Store<T> (read-only, as defined)
 * - storeWritable → StoreWritable<T> (writable, as defined)
 * - event → Event<T> (read-only, as defined)
 * - eventCallable → EventCallable<T> (callable, as defined)
 *
 * When C is 'setup':
 * - store → StoreWritable<T> (setup has full access to its own stores)
 * - storeWritable → StoreWritable<T> (writable, as defined)
 * - event → EventCallable<T> (setup can trigger its own events)
 * - eventCallable → EventCallable<T> (callable, as defined)
 */
export type ResolveUnit<D, C extends AccessContext = 'public'> = D extends {
  kind: 'store';
  default: infer T;
  direction: 'in';
}
  ? C extends 'setup'
    ? StoreWritable<T>
    : Store<T>
  : D extends { kind: 'storeWritable'; default: infer T; direction: 'bi' }
    ? StoreWritable<T>
    : D extends { kind: 'event'; _payload?: infer T; direction: 'in' }
      ? C extends 'setup'
        ? EventCallable<T>
        : Event<T>
      : D extends { kind: 'eventCallable'; _payload?: infer T; direction: 'out' }
        ? EventCallable<T>
        : D extends { kind: 'effect'; _p?: infer P; _d?: infer D; _f?: infer F; direction: 'in' }
          ? Effect<P, D, F>
          : D extends {
                kind: 'effectCallable';
                _p?: infer P;
                _d?: infer D;
                _f?: infer F;
                direction: 'out';
              }
            ? Effect<P, D, F>
            : D extends { kind: 'val'; value: infer T }
              ? T
              : D extends { kind: 'derived'; _type?: infer T }
                ? Store<T>
                : D extends { kind: 'array'; default: infer T }
                  ? StoreWritable<T extends any[] ? T : any[]>
                  : D;

/**
 * ResolveShape - Resolves a record of Definitions to their Effector Unit types.
 *
 * @template S - The shape (record of Definitions)
 * @template C - The AccessContext ('public' or 'impl')
 */
export type ResolveShape<S, C extends AccessContext = 'public'> = {
  [K in keyof S]: ResolveUnit<S[K], C>;
};

type Flat<T> = T extends object ? { [K in keyof T]: T[K] } : T;

/**
 * InferInstance - Infers the runtime instance type from a Model.
 *
 * Now includes proper handling for:
 * - Features (both static and dynamic)
 * - Mode groups with new flat structure
 * - Manager API access (via SetupEnvironment in setup)
 *
 * The instance provides access to:
 * 1. API (resolved definitions)
 * 2. Features (their instances)
 * 3. Modes (case instances)
 * 4. Result (from setup)
 */
export type InferInstance<M> =
  M extends Model<infer P, any, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> & {
          [K in keyof F]: F[K] extends Model<any, any, any, any, any>
            ? InferInstance<F[K]>
            : F[K] extends {
                  __type: 'dynamic' | 'reactive';
                  model: infer FM extends Model<any, any, any, any, any>;
                }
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
            [K in keyof Mo]: ModeGroupManager<Mo[K] extends Record<string, any> ? Mo[K] : never>;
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
              [K in keyof Mo]: ModeGroupManager<Mo[K] extends Record<string, any> ? Mo[K] : never>;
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
  source: (scope: ParentProps) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any, any> };
};

// ============================================================================
// 5. MODEL CONFIGURATION
// ============================================================================

/**
 * Model - The core model type representing a composable state machine.
 *
 * @template Props - API definitions (stores, events, effects, etc.)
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
  active(
    $control: Store<boolean>,
  ): FeatureDefinition & { __type: 'reactive'; $control: Store<boolean> };
}

/**
 * ModelConfig - Configuration object for creating a Model.
 *
 * @template Props - API definitions
 * @template Deps - Dependencies to be injected
 * @template Features - Feature definitions
 * @template Modes - Mode group definitions
 * @template Result - Return type from setup
 */
export interface ModelConfig<
  Props extends Record<string, Definition> = any,
  Deps extends Record<string, Definition> = any,
  Features extends Record<string, FeatureDefinition> = any,
  Modes extends Record<string, ModeGroup> = any,
  Result = any,
> {
  /** API definitions - stores owned by this model (outputs/public interface) */
  api?: Props;
  /** Dependencies - values that must be injected */
  deps?: Deps;
  /** Features - static, dynamic, or reactive feature definitions */
  features?: Features;
  /** Modes - flat mode group definitions */
  modes?: Modes;
  /** Setup function with access to context object */
  setup?: (context: SetupContext<Props, Deps, Features, Modes>) => Result;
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
 *
 * @deprecated This is now deprecated in favor of calling mode manager's inject()
 * method in the impl function. The old inject property in mode case config
 * should be replaced with direct injection calls: modes.{groupName}.{caseName}.inject(deps)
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
 * Contains metadata about API, features, and modes for runtime processing.
 *
 * V2.0 Changes:
 * - kind is now constrained to UnitKind ('store' | 'event' | 'action' | 'effect')
 * - isDep, optional, and direction are required fields
 * - Offsets are calculated sequentially for all properties (deps + api)
 */
export interface ModelDescriptor {
  /** API definitions with offset information */
  props: Record<
    string,
    {
      kind: UnitKind;
      offset: number;
      initial: any;
      default?: any; // For compatibility with Definition type
      isDep: boolean;
      optional: boolean;
      direction: PortDirection;
    }
  >;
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
} & (GenericKeys<M['_config']['api']> extends never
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
