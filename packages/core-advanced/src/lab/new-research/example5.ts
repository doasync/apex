/**
 * @file apex-models.ts
 * @description High-performance Harvard Architecture model compiler for Effector.
 * Features strict memory layout, O(1) field access, and RAII logic lifecycle.
 */

import {
  createStore,
  createEvent,
  createEffect,
  is,
  createNode,
  withRegion,
  clearNode,
  Store,
  Event,
  Effect,
  StoreWritable,
  EventCallable,
  Node,
} from 'effector';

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
// 2. TYPE RESOLUTION (VIRTUAL MEMORY)
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;

// Resolves a static Definition to a runtime Effector Unit or Value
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

// Flatten utility: forces TS to pre-calculate the type instead of showing aliases
type Flat<T> = 0 extends 1 & T
  ? {}
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: T[K] }
    : T;

// The Grand Unifier: Calculates the final Instance Scope from a Model Config
export type InferInstance<M> =
  M extends Model<infer P, infer F, infer Mo, infer R>
    ? Flat<
        ResolveShape<P> & {
          // 1. Local Props
          [K in keyof F as string extends K ? never : K]: InferInstance<F[K]>;
        } & {
          // 2. Nested Features
          [G in keyof Mo as string extends G ? never : G]: Mo[G] extends {
            cases: infer C;
          }
            ? {
                [K in keyof C as string extends K ? never : K]: InferInstance<
                  C[K] extends Model ? C[K] : never
                >;
              }
            : {};
        } & (R extends void | undefined ? {} : 0 extends 1 & R ? {} : R) // 3. Mode Groups (e.g. behavior.aggressive.dps) // 4. Impl Results
      >
    : never;

// Re-exportable alias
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
// 3. COLLISION SYSTEM (STATIC ANALYZER)
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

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
// 4. MODEL COMPILER & INSTRUCTION MEMORY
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
  // Simplified Impl: receives scope directly
  impl?: (
    scope: ModelInstance<Props, Features, Modes, void>,
  ) => ValidateResult<
    Result,
    InferInstance<Model<Props, Features, Modes, void>>
  >;
}

// The core Compiler Entry Point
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

// The output of AOT analysis (Metadata only)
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

  // 1. Compile Props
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

  // 2. Compile Features
  if (config.features) {
    for (const k in config.features) {
      const u = config.features[k];
      const desc = u.$descriptor || analyzeModel(u._config);
      features[k] = { offset, descriptor: desc };
      offset += desc.totalSize;
    }
  }

  // 3. Compile Modes (Allocate linear memory for ALL cases)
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

  // Generate JIT-like Accessor for O(1) access
  class GeneratedAccessor {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {}
  }

  // Direct Field Accessors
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

  // Feature Accessors (Cached View Wrappers)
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

  // Mode Group Accessors (Path: group.case)
  for (const gn in modes) {
    Object.defineProperty(GeneratedAccessor.prototype, gn, {
      get(this: GeneratedAccessor) {
        const gObj = {};
        for (const cn in modes[gn].cases) {
          const c = modes[gn].cases[cn];
          Object.defineProperty(gObj, cn, {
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
// 5. PATH VALIDATION & OVERRIDES
// ============================================================================

// 🛡️ STOP RECURSION at Terminal Types
// This prevents TS from indexing into Effector units, avoiding path explosion.
type IsTerminal<T> = T extends Store<any> | Event<any> | Effect<any, any, any>
  ? true
  : T extends Date | RegExp
    ? true
    : false;

// Only traverse Plain Objects that are NOT terminals
type IsObject<T> = T extends object
  ? T extends Function
    ? false
    : IsTerminal<T> extends true
      ? false
      : true
  : false;

/**
 * 🛣️ Path Calculation
 * Recursively builds dot-notation paths for all stores/units deep in the graph.
 */
export type Path<T> = {
  [K in keyof T]: K extends string
    ? IsObject<NonNull<T[K]>> extends true
      ? K | `${K}.${Path<NonNull<T[K]>>}` // Recurse
      : K // Stop
    : never;
}[keyof T];

/**
 * 🔎 Value Extraction
 * gets the correct type at the end of the dot-notation path.
 */
export type PathValue<
  T,
  P extends string,
> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? PathValue<NonNull<T[Key]>, Rest>
    : never
  : P extends keyof T
    ? T[P]
    : never;

// Standard override object shape (used for Autocomplete)
export type PathOverrides<T> = {
  [P in Path<T>]?: PathValue<T, P>;
};

// Result type required by factory
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

/**
 * 🛠️ override()
 *
 * THE "STRICT VALIDATOR" LIFEHACK:
 * Instead of just taking PathOverrides<T>, we capture the EXACT shape passed as `O`.
 * We then map over `keyof O`. If a key is NOT in `Path<T>`, we type it as `never`.
 *
 * This forces TypeScript to error specifically on keys that are typos, because
 * you cannot assign a value to `never`.
 */
export function override<
  T,
  const O extends Record<string, any>, // capture literal keys
>(
  flat: O & {
    [K in keyof O]: K extends Path<T>
      ? PathValue<T, K> // ✅ Correct Path -> Verify Type
      : never; // ❌ Invalid Path -> Force Error
  },
): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    if (!Object.prototype.hasOwnProperty.call(flat, path)) continue;
    const value = flat[path];
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) {
        current[key] = value;
      } else {
        if (!current[key]) current[key] = {};
        current = current[key];
      }
    }
  }
  return result;
}

// ============================================================================
// 6. RUNTIME FACTORY & LIFECYCLE (The Machine)
// ============================================================================

// Recursively resets all stores in a memory slice to their default values.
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
        // Assumption: store is standard or has internal setState access
        (store as any).setState(f.initial);
      }
    }
  }
  // Recurse Features
  for (const k in desc.features) {
    const f = desc.features[k];
    resetMemoryState(f.descriptor, memory, baseOffset + f.offset);
  }
  // Recurse Modes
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

  // --- Phase 1: Allocation & Hydration (Static Layout) ---
  const walkAlloc = (m: Model, offset: number, o: any) => {
    const d = m.$descriptor;

    // 1. Props
    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.[k]; // override value (root or nested)

      // Determine Initial Value
      let initial;
      if (f.kind === 'store' || f.kind === 'array') {
        initial =
          val !== undefined
            ? is.unit(val)
              ? val
              : createStore(val)
            : createStore(f.initial);
      } else if (f.kind === 'event') {
        initial = val || createEvent();
      } else if (f.kind === 'effect') {
        initial = val || createEffect();
      } else {
        initial = val !== undefined ? val : f.initial;
      }

      mem[offset + f.offset] = initial;
    }

    // 2. Features
    if (m._config.features) {
      for (const k in d.features) {
        walkAlloc(m._config.features[k], offset + d.features[k].offset, o?.[k]);
      }
    }

    // 3. Modes (Allocate linear memory for ALL possible cases)
    if (m._config.modes) {
      for (const gn in d.modes) {
        for (const cn in d.modes[gn].cases) {
          walkAlloc(
            m._config.modes[gn].cases[cn],
            offset + d.modes[gn].cases[cn].offset,
            o?.[gn]?.[cn],
          );
        }
      }
    }
  };

  // --- Phase 2: Logic Wiring (RAII & Connectivity) ---
  const walkLogic = (m: Model, instance: any, offset: number) => {
    const d = m.$descriptor;

    // A. Run Impl (connect scope)
    if (m._config.impl) {
      const res = m._config.impl(instance);
      if (res && typeof res === 'object' && !('__LOCK__' in res)) {
        Object.assign(instance, res);
      }
    }

    // B. Connect Features (Always On)
    if (m._config.features) {
      for (const k in m._config.features) {
        const featInst = instance[k];
        walkLogic(
          m._config.features[k],
          featInst,
          offset + d.features[k].offset,
        );
      }
    }

    // C. Connect Modes (Dynamic Lifecycle)
    if (m._config.modes) {
      for (const gn in m._config.modes) {
        const groupDef = m._config.modes[gn];
        const $source = groupDef.source(instance);

        let currentRegion: Node | null = null;
        let currentCase: string | null = null;

        // Reactive Switching Logic
        if (is.store($source)) {
          ($source as Store<any>).subscribe((val) => {
            // Determine active case key
            let nextCase: string | null = null;
            if (groupDef.match) {
              nextCase = groupDef.match(val);
            } else {
              // Default: match by string value equality
              if (typeof val === 'string' && val in groupDef.cases)
                nextCase = val;
            }

            if (currentCase === nextCase) return;

            // 🛑 LEAVE: Destroy Logic Region & Reset State
            if (currentRegion) {
              clearNode(currentRegion);
              currentRegion = null;

              if (currentCase && d.modes[gn].cases[currentCase]) {
                const prevDesc = d.modes[gn].cases[currentCase];
                resetMemoryState(
                  prevDesc.descriptor,
                  mem,
                  offset + prevDesc.offset,
                );
              }
            }

            currentCase = nextCase;

            // 🚀 ENTER: Create Logic Region & Wiring
            if (nextCase && groupDef.cases[nextCase]) {
              const nextModel = groupDef.cases[nextCase];
              const nextDesc = d.modes[gn].cases[nextCase];
              const caseInstance = instance[gn][nextCase];

              // Sanity Reset (fresh state)
              resetMemoryState(
                nextDesc.descriptor,
                mem,
                offset + nextDesc.offset,
              );

              // Create Region & Recurse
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

  // Ignite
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
  override({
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
  override({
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
// @ts-expect-error - ❌ Unit 'core' collides with Prop 'core'
const CollisionA = model({
  props: { core: define.store(0) },
  features: { core: InternalLogic }, // Changed units -> features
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
  features: { brain: InternalLogic }, // Changed units -> features
  // @ts-expect-error - ❌ Result 'brain' collides with Unit 'brain'
  impl: () => {
    return {
      brain: createStore({}),
    };
  },
});
