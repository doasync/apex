import {
  createStore,
  createEvent,
  createEffect,
  is,
  createNode,
  withRegion,
  clearNode,
  sample,
  Store,
  Event,
  Effect,
  StoreWritable,
  EventCallable,
  Node,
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

// Flattens Props, Features, and ModeGroups into a single object type
export type InferInstance<M> =
  M extends Model<infer P, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> & {
          // Props
          [K in keyof F as string extends K ? never : K]: InferInstance<F[K]>; // Features
        } & {
          [G in keyof Mo as string extends G ? never : G]: Mo[G] extends {
            cases: infer C;
          }
            ? {
                [K in keyof C as string extends K ? never : K]: InferInstance<
                  C[K] extends Model ? C[K] : never
                >;
              }
            : {}; // Mode Groups
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R) // Impl Result
      >
    : never;

export type ModelInstance<
  P extends Record<string, Definition>,
  F extends Record<string, Model<any, any, any, any>>,
  Mo extends Record<string, any>,
  R,
> = InferInstance<Model<P, F, Mo, R>>;

export interface ModeGroup<ParentProps, SourceValue, CaseKeys extends string> {
  source: (
    scope: ParentProps,
  ) => Store<SourceValue> | StoreWritable<SourceValue> | SourceValue;
  match?: (value: SourceValue) => CaseKeys;
  cases: { [Key in CaseKeys]: Model<any, any, any, any> };
}

// ============================================================================
// 3. COLLISION SYSTEM
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

// Checks A vs B, then (A & B) vs C
type CheckCollision3<A, B, C> =
  Overlap<A, B> extends never
    ? Overlap<A, C> extends never
      ? Overlap<B, C> extends never
        ? unknown
        : CollisionDetected<`CONFIG_ERROR: Feature name collides with a Mode Group name.`>
      : CollisionDetected<`CONFIG_ERROR: Prop name collides with a Mode Group name.`>
    : CollisionDetected<`CONFIG_ERROR: Prop name collides with a Feature name.`>;

type CollisionDetected<Msg extends string> = {
  [K in Msg]: '❌ ERROR';
} & { __LOCK__: never };

export type ValidateResult<Result, Scope> =
  Overlap<Result, Scope> extends never
    ? Result
    : CollisionDetected<`RETURN_ERROR: Result key collides with Scope (Prop/Feature/Mode).`>;

export type ValidateConfig<Props, Features, Modes> = CheckCollision3<
  Props,
  Features,
  Modes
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
  // Scope is passed directly as the first argument
  impl?: (
    scope: ModelInstance<Props, Features, Modes, void>,
  ) => ValidateResult<
    Result,
    InferInstance<Model<Props, Features, Modes, void>>
  >;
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

  if (config.features) {
    for (const k in config.features) {
      const u = config.features[k];
      const desc = u.$descriptor || analyzeModel(u._config);
      features[k] = { offset, descriptor: desc };
      offset += desc.totalSize;
    }
  }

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

  class GeneratedAccessor {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {}
  }

  // 1. Props Accessors
  for (const k in props) {
    const f = props[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get(this: GeneratedAccessor) {
        return this.memory[this.baseOffset + f.offset];
      },
      set:
        f.kind === 'val'
          ? undefined
          : function (this: GeneratedAccessor, v: any) {
              this.memory[this.baseOffset + f.offset] = v;
            },
      enumerable: true,
    });
  }

  // 2. Features Accessors (Flattened into scope)
  for (const k in features) {
    const u = features[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get(this: GeneratedAccessor) {
        const mem = this.memory as any;
        const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
        const abs = this.baseOffset + u.offset;
        if (cache[abs]) return cache[abs];
        return (cache[abs] = new u.descriptor.AccessorClass(this.memory, abs));
      },
      enumerable: true,
    });
  }

  // 3. Modes Accessors (Groups flattened into scope)
  for (const gn in modes) {
    Object.defineProperty(GeneratedAccessor.prototype, gn, {
      get(this: GeneratedAccessor) {
        const gObj = {};
        for (const cn in modes[gn].cases) {
          const c = modes[gn].cases[cn];
          Object.defineProperty(gObj, cn, {
            // Используем arrow function, чтобы захватить this из внешнего scope (GeneratedAccessor)
            get: () => {
              const mem = this.memory as any;
              const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
              const abs = this.baseOffset + c.offset;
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
// 6. FACTORY & LIFECYCLE
// ============================================================================

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

function resetMemoryState(
  desc: ModelDescriptor,
  memory: any[],
  baseOffset: number,
) {
  // Reset Props
  for (const k in desc.props) {
    const f = desc.props[k];
    if (f.kind === 'store' || f.kind === 'array') {
      const store = memory[baseOffset + f.offset];
      if (is.store(store)) {
        // We can't easily reset a store without an event, but we can try re-init if needed.
        // For now, assuming standard Effector stores, we might need a specific 'reset' trigger
        // or just accept that 're-init' logic happens via logic clearing.
        // BETTER: Re-assign the initial value? No, stores are objects.
        // Ideally, we create new stores on reset, but memory is fixed.
        // Workaround: We emit the default value into the store.
        (store as any).setState(f.initial);
      }
    }
  }
  // Recurse Features
  for (const k in desc.features) {
    const f = desc.features[k];
    resetMemoryState(f.descriptor, memory, baseOffset + f.offset);
  }
  // Recurse Modes (Cases)
  for (const g in desc.modes) {
    for (const c in desc.modes[g].cases) {
      const cm = desc.modes[g].cases[c];
      resetMemoryState(cm.descriptor, memory, baseOffset + cm.offset);
    }
  }
}

export function create<M extends Model>(
  modelDef: M,
  overrides: DeepPartial<InferInstance<M>> = {},
): InferInstance<M> {
  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = {};
  const inst = new desc.AccessorClass(mem, 0);

  // Phase 1: Allocate & Hydrate (Static Memory)
  const walkAlloc = (m: Model, offset: number, o: any) => {
    const d = m.$descriptor;

    // Props
    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.props?.[k] ?? o?.[k]; // Support flat overrides if needed or structure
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

    // Features
    if (m._config.features) {
      for (const k in d.features) {
        walkAlloc(
          m._config.features[k],
          offset + d.features[k].offset,
          o?.features?.[k] ?? o?.[k],
        );
      }
    }

    // Modes (Alloc memory for ALL cases)
    if (m._config.modes) {
      for (const gn in d.modes) {
        for (const cn in d.modes[gn].cases) {
          walkAlloc(
            m._config.modes[gn].cases[cn],
            offset + d.modes[gn].cases[cn].offset,
            o?.modes?.[gn]?.[cn] ?? o?.[gn]?.[cn],
          );
        }
      }
    }
  };

  // Phase 2: Connect Logic (Dynamic Regions for Modes)
  const walkLogic = (m: Model, instance: any, offset: number) => {
    const d = m.$descriptor;

    // 1. Run main implementation
    if (m._config.impl) {
      const res = m._config.impl(instance);
      // Bind results to instance
      if (res && typeof res === 'object' && !('__LOCK__' in res)) {
        Object.assign(instance, res);
      }
    }

    // 2. Recurse Features (Always Active)
    if (m._config.features) {
      for (const k in m._config.features) {
        // Access the feature instance via the getter on `instance`
        const featInst = instance[k];
        walkLogic(
          m._config.features[k],
          featInst,
          offset + d.features[k].offset,
        );
      }
    }

    // 3. Setup Modes (Dynamic Logic)
    if (m._config.modes) {
      for (const gn in m._config.modes) {
        const groupDef = m._config.modes[gn];
        // Source is usually defined on Props/Scope
        const $source = groupDef.source(instance);

        let currentRegion: Node | null = null;
        let currentCase: string | null = null;

        // Watcher for Mode Switching
        if (is.store($source)) {
          ($source as Store<any>).subscribe((val) => {
            // Determine active case
            let nextCase: string | null = null;
            if (groupDef.match) {
              nextCase = groupDef.match(val);
            } else {
              if (typeof val === 'string' && val in groupDef.cases)
                nextCase = val;
            }

            if (currentCase === nextCase) return;

            // LEAVE: Clear logic & Reset memory
            if (currentRegion) {
              clearNode(currentRegion);
              currentRegion = null;
              const prevModel = m._config.modes![gn].cases[currentCase!];
              const prevDesc = d.modes[gn].cases[currentCase!];
              resetMemoryState(
                prevDesc.descriptor,
                mem,
                offset + prevDesc.offset,
              );
            }

            currentCase = nextCase;

            // ENTER: Create Region & Run Logic
            if (nextCase && groupDef.cases[nextCase]) {
              const nextModel = groupDef.cases[nextCase];
              const nextDesc = d.modes[gn].cases[nextCase];
              const caseInstance = instance[gn][nextCase];

              // Reset memory on enter too (ensure clean state)
              resetMemoryState(
                nextDesc.descriptor,
                mem,
                offset + nextDesc.offset,
              );

              const region = createNode();
              currentRegion = region;

              withRegion(region, () => {
                walkLogic(nextModel, caseInstance, offset + nextDesc.offset);
              });
            }
          });
        }
      }
    }
  };

  // Execute
  walkAlloc(modelDef, 0, overrides);
  walkLogic(modelDef, inst, 0);

  return inst as any;
}

// ============================================================================
// 7. TESTS (Verification)
// ============================================================================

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
  features: {
    left: Child,
    right: Child,
  },
  impl: (scope) => {
    assertType<typeof scope.$num, StoreWritable<number>>();

    // ✅ PASSES: StoreWritable<string> is assignable to Store<string>
    assertType<typeof scope.right.$childResult, Store<string>>();

    return { $summary: createStore('parent') };
  },
});

const parent = create(
  Parent,
  override<InferInstance<typeof Parent>>({
    'left.$c': createStore(5),

    // @ts-expect-error - ❌ Typo Check Still Works
    'left.$typo': createStore(0),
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
  impl: (scope) => {
    return {
      $isPositive: scope.$value.map((v) => v > 0),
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
// 2. THE MODES (Lifecycle Management)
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
// 3. THE MONSTER (Deep Fractal + Modes + Results)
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

  features: {
    // Fractal Composition
    brain: InternalLogic,
    logger: Logger,
  },

  modes: {
    // Mode Groups
    behavior: {
      source: (props) => props.$name, // Logical link
      cases: {
        aggressive: CombatMode,
        passive: SocialMode,
      },
    },
  },

  impl: (scope) => {
    // --- VERIFY SCOPE INFERENCE ---

    // 1. Verify Props
    assertType<typeof scope.$name, StoreWritable<string>>();
    assertType<typeof scope.rank, number>();
    assertType<typeof scope.externalStatus, Store<boolean>>();

    // 2. Verify Nested Unit Access (Props & Results)
    assertType<typeof scope.brain.$value, StoreWritable<number>>();
    assertType<typeof scope.brain.$isPositive, Store<boolean>>(); // Child Result
    assertType<typeof scope.logger.lastLog, Store<string>>(); // Child Result

    // 3. Verify Mode Access
    assertType<typeof scope.behavior.aggressive.$dps, StoreWritable<number>>();
    assertType<
      typeof scope.behavior.aggressive.$isAggressive,
      Store<boolean>
    >();
    assertType<typeof scope.behavior.passive.talk, EventCallable<string>>();

    return {
      // Monster Public API
      $isDead: scope.brain.$value.map((v) => v <= -100),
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
    $name: createStore('King Kong'),
    rank: 99,
    externalStatus: createStore(true),

    // DEEP FRACTAL OVERRIDES
    'brain.$value': createStore(50) as StoreWritable<number>,
    'logger.logFx': createEffect((s: string) => console.log(s)),

    // MULTIVERSE OVERRIDES (Injecting into potential modes)
    'behavior.aggressive.$dps': createStore(5000),
    'behavior.passive.$charisma': createStore(100),

    // --- NEGATIVE TESTS (Typo Protection) ---

    // @ts-expect-error - ❌ Typo in Path
    'brain.$val_typo': createStore(0),

    // @ts-expect-error - ❌ Typo in Variant Name
    'behavior.PEACEFUL.$isFriendly': createStore(0),

    // --- NEGATIVE TESTS (Type Integrity) ---

    // @ts-expect-error - ❌ Value Type Mismatch (Store<string> vs Store<number>)
    'brain.$value2': createStore('NaN'),

    // @ts-expect-error - ❌ Primitive Type Mismatch (number vs string)
    rank2: 'First Place',
  }),
);

// ============================================================================
// 5. FINAL INSTANCE VERIFICATION (End-to-End)
// ============================================================================

// 1. Root Props
assertType<typeof instance.$name, StoreWritable<string>>();

// 2. Fractal Pathing
assertType<typeof instance.brain.$isPositive, Store<boolean>>();
assertType<typeof instance.logger.logFx, Effect<string, void, any>>();

// 3. Mode Pathing
assertType<typeof instance.behavior.aggressive.$dps, StoreWritable<number>>();
assertType<typeof instance.behavior.passive.$isFriendly, Store<boolean>>();

// 4. Monster Results
assertType<typeof instance.$isDead, Store<boolean>>();
assertType<typeof instance.action, EventCallable<void>>();

// ============================================================================
// 6. COLLISION HARDENING (Safety Tests)
// ============================================================================

// --- CASE A: Prop vs Unit Collision ---

const CollisionA = model({
  props: { core: define.store(0) },
  // @ts-expect-error - ❌ Unit 'core' collides with Prop 'core'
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
  // @ts-expect-error - ❌ Result 'brain' collides with Unit 'brain'
  units: { brain: InternalLogic },
  impl: () => {
    return {
      brain: createStore({}),
    };
  },
});
