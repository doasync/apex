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

type Flat<T> = 0 extends 1 & T
  ? {}
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: T[K] }
    : T;

export type InferInstance<M> =
  M extends Model<infer P, infer U, infer V, infer R>
    ? Flat<
        {
          props: ResolveShape<P>;
          units: {
            [K in keyof U as string extends K ? never : K]: InferInstance<U[K]>;
          };
          variants: {
            [G in keyof V as string extends G ? never : G]: V[G] extends {
              cases: infer C;
            }
              ? {
                  [K in keyof C as string extends K ? never : K]: InferInstance<
                    C[K] extends Model ? C[K] : never
                  >;
                }
              : {};
          };
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R)
      >
    : never;

export type ModelInstance<
  P extends Record<string, Definition>,
  U extends Record<string, Model<any, any, any, any>>,
  V extends Record<string, any>,
  R,
> = InferInstance<Model<P, U, V, R>>;

export interface VariantGroup<
  ParentProps,
  SourceValue,
  CaseKeys extends string,
> {
  source: (
    props: ParentProps,
  ) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any> };
}

// ============================================================================
// 3. COLLISION SYSTEM
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string> = {
  [K in Msg]: '❌ ERROR';
} & { __LOCK__: never };

export type ValidateResult<Result, Props, Units> =
  Overlap<Result, Props> extends never
    ? Overlap<Result, Units> extends never
      ? Result
      : CollisionDetected<`RETURN_ERROR: Key collides with a Unit name.`>
    : CollisionDetected<`RETURN_ERROR: Key collides with a Prop name.`>;

export type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : CollisionDetected<`CONFIG_ERROR: Unit name collides with a Prop name.`>;

// ============================================================================
// 4. MODEL & COMPILER
// ============================================================================

export interface Model<
  Props extends Record<string, Definition> = any,
  Units extends Record<string, Model<any, any, any, any>> = any,
  Variants extends Record<string, any> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Units, Variants, Result>;
  $descriptor: ModelDescriptor;
}

export interface ModelConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Variants extends Record<string, any>,
  Result,
> {
  props?: Props;
  units?: Units;
  variants?: Variants & {
    [K in keyof Variants]: VariantGroup<ResolveShape<Props>, any, any>;
  };
  impl?: (args: {
    scope: ModelInstance<Props, Units, Variants, void>;
  }) => ValidateResult<Result, ResolveShape<Props>, Units>;
}

export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any, any>> = {},
  Variants extends Record<string, any> = {},
  Result = {},
>(
  config: ModelConfig<Props, Units, Variants, Result> &
    ValidateConfig<Props, Units>,
): Model<Props, Units, Variants, Result> {
  const $descriptor = analyzeModel(config as any);
  return { _config: config, $descriptor } as any;
}

export interface ModelDescriptor {
  props: Record<string, { kind: string; offset: number; initial: any }>;
  units: Record<string, { offset: number; descriptor: ModelDescriptor }>;
  variants: Record<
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
  const units: Record<string, any> = {};
  const variants: Record<string, any> = {};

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

  if (config.units) {
    for (const k in config.units) {
      const u = config.units[k];
      const desc = u.$descriptor || analyzeModel(u._config);
      units[k] = { offset, descriptor: desc };
      offset += desc.totalSize;
    }
  }

  if (config.variants) {
    for (const gn in config.variants) {
      variants[gn] = { cases: {} };
      for (const cn in config.variants[gn].cases) {
        const cm = config.variants[gn].cases[cn];
        const desc = cm.$descriptor || analyzeModel(cm._config);
        variants[gn].cases[cn] = { offset, descriptor: desc };
        offset += desc.totalSize;
      }
    }
  }

  class GeneratedAccessor {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {}
  }

  Object.defineProperty(GeneratedAccessor.prototype, 'props', {
    get(this: GeneratedAccessor) {
      const mem = this.memory as any;
      const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
      const key = `${this.baseOffset}_p`;
      if (cache[key]) return cache[key];
      const pObj = {};
      for (const k in props) {
        const f = props[k];
        Object.defineProperty(pObj, k, {
          get: () => this.memory[this.baseOffset + f.offset],
          set:
            f.kind === 'val'
              ? undefined
              : (v) => {
                  this.memory[this.baseOffset + f.offset] = v;
                },
          enumerable: true,
        });
      }
      return (cache[key] = pObj);
    },
  });

  Object.defineProperty(GeneratedAccessor.prototype, 'units', {
    get(this: GeneratedAccessor) {
      const mem = this.memory as any;
      const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
      const key = `${this.baseOffset}_u`;
      if (cache[key]) return cache[key];
      const uObj = {};
      for (const k in units) {
        const u = units[k];
        Object.defineProperty(uObj, k, {
          get: () => {
            const abs = this.baseOffset + u.offset;
            if (cache[abs]) return cache[abs];
            return (cache[abs] = new u.descriptor.AccessorClass(
              this.memory,
              abs,
            ));
          },
          enumerable: true,
        });
      }
      return (cache[key] = uObj);
    },
  });

  if (Object.keys(variants).length > 0) {
    Object.defineProperty(GeneratedAccessor.prototype, 'variants', {
      get(this: GeneratedAccessor) {
        const vObj = {};
        for (const gn in variants) {
          Object.defineProperty(vObj, gn, {
            get: () => {
              const gObj = {};
              for (const cn in variants[gn].cases) {
                const c = variants[gn].cases[cn];
                Object.defineProperty(gObj, cn, {
                  get: () => {
                    const abs = this.baseOffset + c.offset;
                    const cache = (this.memory as any)[INSTANCES];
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
        return vObj;
      },
    });
  }

  return {
    props,
    units,
    variants,
    totalSize: offset,
    AccessorClass: GeneratedAccessor as any,
  };
}

// ============================================================================
// 5. PATH & OVERRIDE UTILS (HARDENED)
// ============================================================================

/**
 * Terminal types stop the recursion.
 * We include all primitives to prevent entering their prototype/length props.
 */
type Terminal =
  | Store<any>
  | Event<any>
  | Effect<any, any, any>
  | Model<any, any, any, any>
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined;

type Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export type Path<T, D extends number = 5> = [D] extends [never]
  ? never
  : 0 extends 1 & T
    ? never
    : T extends Terminal
      ? never
      : T extends object
        ? string extends keyof T
          ? never
          : {
              [K in keyof T & string]: T[K] extends Terminal
                ? K
                : K | `${K}.${Path<T[K], Prev[D]>}`;
            }[keyof T & string]
        : never;

/**
 * Direct PathValue lookup.
 * TypeScript handles literal string key navigation reliably when used this way.
 */
export type PathValue<T, P extends string> = P extends `${infer K}.${infer R}`
  ? K extends keyof T
    ? PathValue<T[K], R>
    : never
  : P extends keyof T
    ? T[P]
    : never;

export function override<T>(
  flat: 0 extends 1 & T
    ? never
    : {
        [K in Path<T>]?: PathValue<T, K & string>;
      },
): any {
  const res: any = {};
  for (const p in flat) {
    const keys = p.split('.');
    let cur = res;
    for (let i = 0; i < keys.length; i++) {
      if (i === keys.length - 1) cur[keys[i]] = (flat as any)[p];
      else cur = cur[keys[i]] = cur[keys[i]] || {};
    }
  }
  return res;
}

// ============================================================================
// 6. FACTORY
// ============================================================================

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export function create<M extends Model>(
  modelDef: M,
  overrides: DeepPartial<InferInstance<M>> = {},
): InferInstance<M> {
  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = {};
  const inst = new desc.AccessorClass(mem, 0);

  const walk = (m: Model, offset: number, o: any) => {
    const d = m.$descriptor;
    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.props?.[k];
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
        // Correctly hydrate define.val and other props
        mem[offset + f.offset] = val !== undefined ? val : f.initial;
      }
    }
    if (m._config.units) {
      for (const k in d.units)
        walk(m._config.units[k], offset + d.units[k].offset, o?.units?.[k]);
    }
    if (m._config.variants) {
      for (const gn in d.variants) {
        for (const cn in d.variants[gn].cases) {
          walk(
            m._config.variants[gn].cases[cn],
            offset + d.variants[gn].cases[cn].offset,
            o?.variants?.[gn]?.[cn],
          );
        }
      }
    }
  };

  walk(modelDef, 0, overrides);
  const res = modelDef._config.impl?.({ scope: inst });
  if (res && typeof res === 'object' && !('__LOCK__' in res))
    Object.assign(inst, res);
  return inst as any;
}

// ============================================================================
// 7. TESTS (Verification)
// ============================================================================

/**
 * FIXED: assertType helper
 * Now checks if ACTUAL (T) is assignable to EXPECTED (U).
 */
export function assertType<T extends U, U>(..._args: []) {}

const Child = model({
  props: { $c: define.store(0) },
  impl: () => ({ $childResult: createStore('child') }),
});

const Parent = model({
  props: {
    $num: define.store(0),
    trigger: define.event<number>(),
  },
  units: {
    left: Child,
    right: Child,
  },
  impl: ({ scope }) => {
    assertType<typeof scope.props.$num, StoreWritable<number>>();

    // ✅ PASSES: StoreWritable<string> is assignable to Store<string>
    assertType<typeof scope.units.right.$childResult, Store<string>>();

    return { $summary: createStore('parent') };
  },
});

const parent = create(
  Parent,
  override<InferInstance<typeof Parent>>({
    'units.left.props.$c': createStore(5),

    // @ts-expect-error - ❌ Typo Check Still Works
    'units.left.props.$typo': createStore(0),
  }),
);

// ============================================================================
// 1. THE COMPONENTS (Leaf Models)
// ============================================================================

const InternalLogic = model({
  props: {
    $value: define.store(0),
    $value2: define.store(0),
    update: define.event<number>(),
  },
  impl: ({ scope }) => {
    return {
      $isPositive: scope.props.$value.map((v) => v > 0),
      hiddenInternal: 'secret',
    };
  },
});

const Logger = model({
  props: {
    logFx: define.effect<string, void>(),
  },
  impl: () => ({ lastLog: createStore('') }),
});

// ============================================================================
// 2. THE MULTIVERSE (Variants)
// ============================================================================

const CombatMode = model({
  props: { $dps: define.store(100), attack: define.event() },
  impl: () => ({ $isAggressive: createStore(true) }),
});

const SocialMode = model({
  props: { $charisma: define.store(10), talk: define.event<string>() },
  impl: () => ({ $isFriendly: createStore(true) }),
});

// ============================================================================
// 3. THE MONSTER (Deep Fractal + Multiverse + Results)
// ============================================================================

export const ApexMonster = model({
  props: {
    // Primitives
    $name: define.store('Godzilla'),
    $tags: define.array<string>(['kaiju', 'atomic']),
    rank: define.val(1),
    rank2: define.val(1),

    // Dependencies (Inversion of Control)
    apiFx: define.effect<number, { success: boolean }>(),
    externalStatus: define.derived<boolean>(),

    // Core Events
    spawn: define.event<void>(),
  },

  units: {
    // Fractal Composition
    brain: InternalLogic,
    logger: Logger,
  },

  variants: {
    // Multiverse Groups
    behavior: {
      source: (props) => props.$name, // Logical link
      cases: {
        aggressive: CombatMode,
        passive: SocialMode,
      },
    },
  },

  impl: ({ scope }) => {
    // --- VERIFY SCOPE INFERENCE ---

    // 1. Verify Props
    assertType<typeof scope.props.$name, StoreWritable<string>>();
    assertType<typeof scope.props.rank, number>();
    assertType<typeof scope.props.externalStatus, Store<boolean>>();

    // 2. Verify Nested Unit Access (Props & Results)
    assertType<typeof scope.units.brain.props.$value, StoreWritable<number>>();
    assertType<typeof scope.units.brain.$isPositive, Store<boolean>>(); // Child Result
    assertType<typeof scope.units.logger.lastLog, Store<string>>(); // Child Result

    // 3. Verify Multiverse Access
    assertType<
      typeof scope.variants.behavior.aggressive.props.$dps,
      StoreWritable<number>
    >();
    assertType<
      typeof scope.variants.behavior.aggressive.$isAggressive,
      Store<boolean>
    >();
    assertType<
      typeof scope.variants.behavior.passive.props.talk,
      EventCallable<string>
    >();

    return {
      // Monster Public API
      $isDead: scope.units.brain.props.$value.map((v) => v <= -100),
      action: createEvent(),
    };
  },
});

// ============================================================================
// 4. THE FACTORY & OVERRIDES (Sniping Defense)
// ============================================================================

const instance = create(
  ApexMonster,
  override<InferInstance<typeof ApexMonster>>({
    // ROOT OVERRIDES
    'props.$name': createStore('King Kong'),
    'props.rank': 99,
    'props.externalStatus': createStore(true),

    // DEEP FRACTAL OVERRIDES
    'units.brain.props.$value': createStore(50) as StoreWritable<number>,
    'units.logger.props.logFx': createEffect((s: string) => console.log(s)),

    // MULTIVERSE OVERRIDES (Injecting into potential realities)
    'variants.behavior.aggressive.props.$dps': createStore(5000),
    'variants.behavior.passive.props.$charisma': createStore(100),

    // --- NEGATIVE TESTS (Typo Protection) ---

    // @ts-expect-error - ❌ Typo in Path
    'units.brain.props.$val_typo': createStore(0),

    // @ts-expect-error - ❌ Typo in Variant Name
    'variants.behavior.PEACEFUL.props.$charisma': createStore(0),

    // --- NEGATIVE TESTS (Type Integrity) ---

    // @ts-expect-error - ❌ Value Type Mismatch (Store<string> vs Store<number>)
    'units.brain.props.$value2': createStore('NaN'),

    // @ts-expect-error - ❌ Primitive Type Mismatch (number vs string)
    'props.rank2': 'First Place',
  }),
);

// ============================================================================
// 5. FINAL INSTANCE VERIFICATION (End-to-End)
// ============================================================================

// 1. Root Props
assertType<typeof instance.props.$name, StoreWritable<string>>();

// 2. Fractal Pathing
assertType<typeof instance.units.brain.$isPositive, Store<boolean>>();
assertType<
  typeof instance.units.logger.props.logFx,
  Effect<string, void, any>
>();

// 3. Variant Pathing
assertType<
  typeof instance.variants.behavior.aggressive.props.$dps,
  StoreWritable<number>
>();
assertType<
  typeof instance.variants.behavior.passive.$isFriendly,
  Store<boolean>
>();

// 4. Monster Results
assertType<typeof instance.$isDead, Store<boolean>>();
assertType<typeof instance.action, EventCallable<void>>();

// ============================================================================
// 6. COLLISION HARDENING (Safety Tests)
// ============================================================================

// --- CASE A: Prop vs Unit Collision ---
// @ts-expect-error - ❌ Unit 'core' collides with Prop 'core'
const CollisionA = model({
  props: { core: define.store(0) },
  units: { core: InternalLogic },
  impl: () => ({}),
});

// --- CASE B: Result vs Prop Collision ---

const CollisionB = model({
  props: { $status: define.store('idle') },
  // @ts-expect-error - ❌ Result '$status' collides with Prop '$status'
  impl: () => {
    return {
      $status: createStore('busy'),
    };
  },
});

// --- CASE C: Result vs Unit Collision ---
const CollisionC = model({
  units: { brain: InternalLogic },
  // @ts-expect-error - ❌ Result 'brain' collides with Unit 'brain'
  impl: () => {
    return {
      brain: createStore({}),
    };
  },
});
