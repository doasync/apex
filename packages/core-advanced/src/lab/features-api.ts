import {
  createStore,
  createEvent,
  createEffect,
  is,
  Store,
  Event,
  Effect,
  StoreWritable,
  EventCallable,
} from 'effector';

// ============================================================================
// 1. DEFINITIONS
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

export const define = {
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),
  effect: <P = any, D = any, F = Error>(): DefEffect<P, D, F> => ({
    kind: 'effect',
  }),
  array: <T>(initial: T[] = []): DefArray<T> => ({
    kind: 'array',
    default: initial,
  }),
};

// ============================================================================
// 2. TYPE SYSTEM & RESOLVERS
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

// Flattens intersection types for cleaner hover tooltips
type Flat<T> = 0 extends 1 & T
  ? {}
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: T[K] }
    : T;

// The Runtime Instance is now a FLAT object containing Props & Features & Modes
export type InferInstance<M> =
  M extends Model<infer P, infer F, infer Mod, infer R>
    ? Flat<
        ResolveShape<P> & { // Props
          [K in keyof F as string extends K ? never : K]: InferInstance<F[K]>; // Features
        } & {
          [G in keyof Mod as string extends G ? never : G]: Mod[G] extends {
            cases: infer C;
          }
            ? {
                [K in keyof C as string extends K ? never : K]: InferInstance<
                  C[K] extends Model ? C[K] : never
                >;
              }
            : {}; // Modes
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R) // Impl Result
      >
    : never;

// Configuration structure for Overrides (Keeps structure for safe hydration)
export type InferConfigStructure<M> =
  M extends Model<infer P, infer F, infer Mod, any>
    ? {
        props?: ResolveShape<P>;
        features?: {
          [K in keyof F]?: InferConfigStructure<F[K]>;
        };
        modes?: {
          [G in keyof Mod]?: {
            [C in keyof Mod[G]['cases']]?: InferConfigStructure<
              Mod[G]['cases'][C]
            >;
          };
        };
      }
    : never;

export type ModelInstance<
  P extends Record<string, Definition>,
  F extends Record<string, Model<any, any, any, any>>,
  M extends Record<string, any>,
  R,
> = InferInstance<Model<P, F, M, R>>;

export interface ModeGroup<ParentProps, SourceValue, CaseKeys extends string> {
  source: (
    scope: ParentProps,
  ) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any> };
}

// ============================================================================
// 3. COLLISION SYSTEM (Triple Check)
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string, Keys> = {
  [K in Msg]: Keys;
} & { __LOCK__: never };

// Checks overlaps between Props, Features, and Modes
export type ValidateConfig<Props, Features, Modes> =
  Overlap<Props, Features> extends never
    ? Overlap<Props, Modes> extends never
      ? Overlap<Features, Modes> extends never
        ? unknown
        : CollisionDetected<
            'CONFIG_ERROR: Feature name collides with Mode name',
            Overlap<Features, Modes>
          >
      : CollisionDetected<
          'CONFIG_ERROR: Prop name collides with Mode name',
          Overlap<Props, Modes>
        >
    : CollisionDetected<
        'CONFIG_ERROR: Prop name collides with Feature name',
        Overlap<Props, Features>
      >;

export type ValidateResult<Result, Props, Features, Modes> =
  Overlap<Result, Props> extends never
    ? Overlap<Result, Features> extends never
      ? Overlap<Result, Modes> extends never
        ? Result
        : CollisionDetected<
            'RETURN_ERROR: Result key collides with Mode name',
            Overlap<Result, Modes>
          >
      : CollisionDetected<
          'RETURN_ERROR: Result key collides with Feature name',
          Overlap<Result, Features>
        >
    : CollisionDetected<
        'RETURN_ERROR: Result key collides with Prop name',
        Overlap<Result, Props>
      >;

// ============================================================================
// 4. MODEL & COMPILER
// ============================================================================

export interface Model<
  Props extends Record<string, Definition> = any,
  Features extends Record<string, Model<any, any, any, any>> = any,
  Modes extends Record<string, any> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Features, Modes, Result>;
  $descriptor: ModelDescriptor;
}

export interface ModelConfig<
  Props extends Record<string, Definition>,
  Features extends Record<string, Model<any, any, any, any>>,
  Modes extends Record<string, any>,
  Result,
> {
  props?: Props;
  features?: Features;
  modes?: Modes & {
    [K in keyof Modes]: ModeGroup<ResolveShape<Props>, any, any>;
  };
  impl?: (
    // Scope is passed as the first argument, flattened
    scope: ModelInstance<Props, Features, Modes, void>,
  ) => ValidateResult<Result, ResolveShape<Props>, Features, Modes>;
}

export function model<
  Props extends Record<string, Definition> = {},
  Features extends Record<string, Model<any, any, any, any>> = {},
  Modes extends Record<string, any> = {},
  Result = {},
>(
  config: ModelConfig<Props, Features, Modes, Result> &
    ValidateConfig<Props, Features, Modes>,
): Model<Props, Features, Modes, Result> {
  const $descriptor = analyzeModel(config as any);
  return { _config: config, $descriptor } as any;
}

export interface ModelDescriptor {
  props: Record<string, { kind: string; offset: number; initial: any }>;
  features: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  modes: Record<
    string,
    { cases: Record<string, { offset: number; descriptor: ModelDescriptor }> }
  >;
  totalSize: number;
  AccessorClass: new (memory: unknown[], baseOffset: number) => any;
}

const INSTANCES = Symbol.for('effector-model.instances');

export function analyzeModel(
  config: ModelConfig<any, any, any, any>,
): ModelDescriptor {
  let offset = 0;
  const props: Record<string, any> = {};
  const features: Record<string, any> = {};
  const modes: Record<string, any> = {};

  // 1. Analyze Props
  if (config.props) {
    for (const k in config.props) {
      const d = config.props[k];
      props[k] = {
        kind: d.kind,
        offset: offset++,
        initial: (d as any).default ?? (d as any).value,
      };
    }
  }

  // 2. Analyze Features (formerly units)
  if (config.features) {
    for (const k in config.features) {
      const u = config.features[k];
      const desc = u.$descriptor || analyzeModel(u._config);
      features[k] = { offset, descriptor: desc };
      offset += desc.totalSize;
    }
  }

  // 3. Analyze Modes (formerly variants)
  if (config.modes) {
    for (const gn in config.modes) {
      modes[gn] = { cases: {} };
      for (const cn in config.modes[gn].cases) {
        const cm = config.modes[gn].cases[cn];
        const desc = cm.$descriptor || analyzeModel(cm._config);
        modes[gn].cases[cn] = { offset, descriptor: desc };
        offset += desc.totalSize;
      }
    }
  }

  // 4. Generate Flat Accessor
  class GeneratedAccessor {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {}
  }

  // A. Define Props directly on instance
  for (const k in props) {
    const f = props[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get() {
        return this.memory[this.baseOffset + f.offset];
      },
      set:
        f.kind === 'val'
          ? undefined
          : function (v: any) {
              this.memory[this.baseOffset + f.offset] = v;
            },
      enumerable: true,
    });
  }

  // B. Define Features directly on instance (Flattened)
  for (const k in features) {
    const u = features[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get() {
        const abs = this.baseOffset + u.offset;
        const mem = this.memory as any;
        const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
        if (cache[abs]) return cache[abs];
        return (cache[abs] = new u.descriptor.AccessorClass(this.memory, abs));
      },
      enumerable: true,
    });
  }

  // C. Define Modes directly on instance (Flattened)
  for (const gn in modes) {
    Object.defineProperty(GeneratedAccessor.prototype, gn, {
      get() {
        const gObj = {};
        for (const cn in modes[gn].cases) {
          const c = modes[gn].cases[cn];
          Object.defineProperty(gObj, cn, {
            get: () => {
              const abs = this.baseOffset + c.offset;
              const mem = this.memory as any;
              const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
              if (cache[abs]) return cache[abs];
              return (cache[abs] = new c.descriptor.AccessorClass(
                this.memory,
                abs,
              ));
            },
            enumerable: true,
          });
        }
        return gObj;
      },
      enumerable: true,
    });
  }

  return {
    props,
    features,
    modes,
    totalSize: offset,
    AccessorClass: GeneratedAccessor as any,
  };
}

// ============================================================================
// 5. PATH & OVERRIDE UTILS
// ============================================================================

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export function create<M extends Model>(
  modelDef: M,
  // Overrides match the CONFIG structure for safety (structured injection)
  overrides: DeepPartial<InferConfigStructure<M>> = {},
): InferInstance<M> {
  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = {};
  const inst = new desc.AccessorClass(mem, 0);

  const walk = (m: Model, offset: number, o: any) => {
    const d = m.$descriptor;

    // 1. Hydrate Props
    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.props?.[k]; // Look in structured overrides

      if (f.kind === 'store' || f.kind === 'array') {
        const initial =
          val !== undefined
            ? is.unit(val)
              ? val
              : createStore(val)
            : createStore(f.initial);
        mem[offset + f.offset] = initial;
      } else if (f.kind === 'event') {
        mem[offset + f.offset] = val || createEvent();
      } else if (f.kind === 'effect') {
        mem[offset + f.offset] = val || createEffect();
      } else {
        mem[offset + f.offset] = val !== undefined ? val : f.initial;
      }
    }

    // 2. Hydrate Features
    if (m._config.features) {
      for (const k in d.features)
        walk(
          m._config.features[k],
          offset + d.features[k].offset,
          o?.features?.[k],
        );
    }

    // 3. Hydrate Modes
    if (m._config.modes) {
      for (const gn in d.modes) {
        for (const cn in d.modes[gn].cases) {
          walk(
            m._config.modes[gn].cases[cn],
            offset + d.modes[gn].cases[cn].offset,
            o?.modes?.[gn]?.[cn],
          );
        }
      }
    }
  };

  walk(modelDef, 0, overrides);

  // Impl receives the FLAT instance directly
  const res = modelDef._config.impl?.(inst);

  if (res && typeof res === 'object' && !('__LOCK__' in res))
    Object.assign(inst, res);

  return inst as any;
}

// ============================================================================
// 6. VERIFICATION TESTS
// ============================================================================

export function assertType<T extends U, U>(..._args: []) {}

// --- Leaf Component ---
const InternalLogic = model({
  props: {
    $value: define.store(0),
    update: define.event<number>(),
  },
  impl: (scope) => {
    // Flat access: scope.$value (not scope.props.$value)
    return {
      $isPositive: scope.$value.map((v) => v > 0),
    };
  },
});

const Logger = model({
  props: { logFx: define.effect<string, void>() },
  impl: () => ({ lastLog: createStore('') }),
});

// --- Modes ---
const CombatMode = model({
  props: { $dps: define.store(100) },
  impl: () => ({ $isAggressive: createStore(true) }),
});

const SocialMode = model({
  props: { $charisma: define.store(10) },
  impl: () => ({ $isFriendly: createStore(true) }),
});

// --- Main Model ---
export const ApexMonster = model({
  props: {
    $name: define.store('Godzilla'),
    spawn: define.event<void>(),
  },

  features: {
    brain: InternalLogic,
    logger: Logger,
  },

  modes: {
    behavior: {
      source: (scope) => scope.$name, // Flat access
      cases: {
        aggressive: CombatMode,
        passive: SocialMode,
      },
    },
  },

  // SCOPE IS NOW FLAT
  impl: (scope) => {
    // 1. Verify Prop Access (Directly on scope)
    assertType<typeof scope.$name, StoreWritable<string>>();

    // 2. Verify Feature Access (Directly on scope)
    assertType<typeof scope.brain.$value, StoreWritable<number>>();
    assertType<typeof scope.brain.$isPositive, Store<boolean>>();

    // 3. Verify Mode Access (Directly on scope)
    assertType<typeof scope.behavior.aggressive.$dps, StoreWritable<number>>();
    assertType<typeof scope.behavior.passive.$isFriendly, Store<boolean>>();

    return {
      $isDead: scope.brain.$value.map((v) => v <= -100),
    };
  },
});

// --- Factory Usage ---
const instance = create(
  ApexMonster,
  // Overrides match the CONFIG structure for clarity
  {
    props: {
      $name: createStore('King Kong'),
    },
    features: {
      brain: {
        props: {
          $value: createStore(50),
        },
      },
      logger: {
        props: {
          logFx: createEffect((s: string) => console.log(s)),
        },
      },
    },
    modes: {
      behavior: {
        aggressive: {
          props: {
            $dps: createStore(9000),
          },
        },
      },
    },
  },
);

// --- Instance Verification ---
// Instance is flat
assertType<typeof instance.$name, StoreWritable<string>>();
assertType<typeof instance.brain.$isPositive, Store<boolean>>();
assertType<typeof instance.behavior.aggressive.$dps, StoreWritable<number>>();
assertType<typeof instance.$isDead, Store<boolean>>();

// --- Safety: Collision Tests ---

// @ts-expect-error - ❌ Feature 'core' collides with Prop 'core'
const CollisionA = model({
  props: { core: define.store(0) },
  features: { core: InternalLogic },
  impl: () => ({}),
});

const CollisionB = model({
  props: { $status: define.store('idle') },
  // @ts-expect-error - ❌ Result '$status' collides with Prop '$status'
  impl: () => {
    return {
      $status: createStore('busy'),
    };
  },
});

const CollisionC = model({
  features: { brain: InternalLogic },
  // @ts-expect-error - ❌ Result 'brain' collides with Feature 'brain'
  impl: () => {
    return {
      brain: createStore({}),
    };
  },
});
