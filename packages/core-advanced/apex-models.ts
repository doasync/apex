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
  sample,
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
// 3. COLLISION SYSTEM
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type CheckCollision3<A, B, C> =
  Overlap<A, B> extends never
    ? Overlap<A, C> extends never
      ? Overlap<B, C> extends never
        ? unknown
        : CollisionDetected<`⛔ CONFIG ERROR: Feature name '${Overlap<B, C> &
            string}' collides with a Mode Group name.`>
      : CollisionDetected<`⛔ CONFIG ERROR: Prop name '${Overlap<A, C> &
          string}' collides with a Mode Group name.`>
    : CollisionDetected<`⛔ CONFIG ERROR: Prop name '${Overlap<A, B> &
        string}' collides with a Feature name.`>;

type CollisionDetected<Msg extends string> = {
  [K in Msg]: 'NAME COLLISION DETECTED';
} & { __LOCK__: never };

export type ValidateResult<Result, Scope> =
  Overlap<Result, Scope> extends never
    ? Result
    : CollisionDetected<`⛔ RETURN ERROR: Result key '${Overlap<Result, Scope> &
        string}' collides with Scope (Prop/Feature/Mode).`>;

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
  Context extends Record<string, Definition> = any,
  Features extends Record<string, Model<any, any, any, any, any>> = any,
  Modes extends Record<string, any> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Context, Features, Modes, Result>;
  $descriptor: ModelDescriptor;
}

export interface ModelConfig<
  Props extends Record<string, Definition>,
  Context extends Record<string, Definition>,
  Features extends Record<string, Model<any, any, any, any, any>>,
  Modes extends Record<string, any>,
  Result,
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
  ) => ValidateResult<
    Result,
    InferInstance<Model<Props, Context, Features, Modes, void>>
  >;
}

export function model<
  Props extends Record<string, Definition> = {},
  Context extends Record<string, Definition> = {},
  Features extends Record<string, Model<any, any, any, any, any>> = {},
  Modes extends Record<string, any> = {},
  Result = {},
>(
  config: ModelConfig<Props, Context, Features, Modes, Result> &
    ValidateConfig<Props, Features, Modes>,
): Model<Props, Context, Features, Modes, Result> {
  const $descriptor = analyzeModel(config as any);

  // Runtime Collision Check for Testing/Debug
  const cfg = config as any;
  if (cfg.props && cfg.features) {
    for (const k in cfg.props) {
      if (k in cfg.features) {
        cfg[`⛔ CONFIG ERROR: Prop name '${k}' collides with a Feature name.`] =
          'NAME COLLISION DETECTED';
      }
    }
  }

  return { _config: config, $descriptor } as any;
}

/**
 * 🛠️ redefine()
 * Creates a new Model definition by overriding the definitions of an existing Model.
 *
 * Updated to accept DeepPartial to support override() output.
 */
export function redefine<M extends Model>(
  target: M,
  overrides: DeepPartial<Exclude<M['_config']['props'], undefined>>,
): M {
  // 1. Shallow clone the config
  const newConfig = { ...target._config };

  // 2. Merge new definitions over old ones
  if (newConfig.props) {
    // Cast to any to bypass the DeepPartial vs Definition mismatch.
    // We trust that 'overrides' contains valid Definitions because override()
    // enforces value types at the call site.
    newConfig.props = { ...newConfig.props, ...(overrides as any) };
  }

  // 3. Re-analyze to generate correct descriptor for the new definition
  return model(newConfig as any) as M;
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
const CONTROLLERS = Symbol.for('apex.controllers');
export const RAW_UNIT = Symbol.for('apex.rawUnit');

let CONSTRUCTION_DEPTH = 0;
let ALLOW_ZOMBIE_ACCESS = false;

export function unsafeZombieAccess<T>(fn: () => T): T {
  console.warn(
    '[Apex] ⚠️ Using unsafeZombieAccess: Interacting with deactivated units. Associated logic is inactive.',
  );
  const prev = ALLOW_ZOMBIE_ACCESS;
  ALLOW_ZOMBIE_ACCESS = true;
  try {
    return fn();
  } finally {
    ALLOW_ZOMBIE_ACCESS = prev;
  }
}

interface LifecycleCtrl {
  isActive: boolean;
  name: string;
  activate: () => void;
  deactivate: () => void;
}

function createLifecycleCtrl(name: string, initial: boolean): LifecycleCtrl {
  return {
    isActive: initial,
    name,
    activate() {
      this.isActive = true;
    },
    deactivate() {
      this.isActive = false;
    },
  };
}

function safeUnit<T extends object>(unit: T, ctrl: LifecycleCtrl): T {
  return new Proxy(unit, {
    get(target, prop, receiver) {
      if (prop === RAW_UNIT) return target;
      // Allow system properties to bypass zombie check (required for runtime graph maintenance)
      if (
        typeof prop === 'symbol' ||
        prop === 'kind' ||
        prop === 'graph' ||
        prop === 'shortName' ||
        prop === 'sid' ||
        prop === 'defaultState'
      ) {
        return Reflect.get(target, prop, receiver);
      }
      if (CONSTRUCTION_DEPTH === 0 && !ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE STATE DETECTED: Attempted to access '${String(prop)}' on a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.get(target, prop, receiver);
    },
    apply(target, thisArg, args) {
      if (!ALLOW_ZOMBIE_ACCESS && !ctrl.isActive) {
        throw new Error(
          `⛔ ZOMBIE LOGIC DETECTED: Attempted to call a unit from inactive region '${ctrl.name}'.`,
        );
      }
      return Reflect.apply(target as Function, thisArg, args);
    },
  });
}

export function analyzeModel(
  config: ModelConfig<any, any, any, any, any>,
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
    public ctrl: LifecycleCtrl;
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {
      const controllers = (memory as any)[CONTROLLERS];
      this.ctrl = controllers
        ? controllers.get(baseOffset)
        : {
            isActive: true,
            name: 'Legacy/Raw',
            activate: () => {},
            deactivate: () => {},
          };
    }
  }

  for (const k in props) {
    const f = props[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get(this: GeneratedAccessor) {
        if (
          CONSTRUCTION_DEPTH === 0 &&
          !ALLOW_ZOMBIE_ACCESS &&
          !this.ctrl.isActive
        ) {
          throw new Error(
            `⛔ ZOMBIE ACCESS: Attempted to read prop '${k}' from inactive region '${this.ctrl.name}'.`,
          );
        }
        const val = this.memory[this.baseOffset + f.offset];
        if (val === undefined && (f.kind === 'store' || f.kind === 'array')) {
          console.warn(
            `[Apex] Accessing uninitialized prop '${k}' at offset ${this.baseOffset + f.offset}`,
          );
        }
        return val;
      },
      set:
        f.kind === 'val'
          ? undefined
          : function (this: GeneratedAccessor, v: any) {
              if (
                CONSTRUCTION_DEPTH === 0 &&
                !ALLOW_ZOMBIE_ACCESS &&
                !this.ctrl.isActive
              ) {
                throw new Error(
                  `⛔ ZOMBIE WRITE: Attempted to write prop '${k}' to inactive region '${this.ctrl.name}'.`,
                );
              }
              this.memory[this.baseOffset + f.offset] = v;
            },
      enumerable: true,
      configurable: true,
    });
  }

  for (const k in features) {
    const u = features[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get(this: GeneratedAccessor) {
        if (
          CONSTRUCTION_DEPTH === 0 &&
          !ALLOW_ZOMBIE_ACCESS &&
          !this.ctrl.isActive
        ) {
          throw new Error(
            `⛔ ZOMBIE ACCESS: Attempted to access feature '${k}' from inactive region '${this.ctrl.name}'.`,
          );
        }
        const mem = this.memory as any;
        const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
        const abs = this.baseOffset + u.offset;
        if (cache[abs]) return cache[abs];
        const inst = new u.descriptor.AccessorClass(this.memory, abs);
        return (cache[abs] = inst);
      },
      enumerable: true,
      configurable: true,
    });
  }

  for (const gn in modes) {
    Object.defineProperty(GeneratedAccessor.prototype, gn, {
      get(this: GeneratedAccessor) {
        if (
          CONSTRUCTION_DEPTH === 0 &&
          !ALLOW_ZOMBIE_ACCESS &&
          !this.ctrl.isActive
        ) {
          throw new Error(
            `⛔ ZOMBIE ACCESS: Attempted to access mode group '${gn}' from inactive region '${this.ctrl.name}'.`,
          );
        }
        const gObj = {};
        for (const cn in modes[gn].cases) {
          const c = modes[gn].cases[cn];
          Object.defineProperty(gObj, cn, {
            get: () => {
              if (
                CONSTRUCTION_DEPTH === 0 &&
                !ALLOW_ZOMBIE_ACCESS &&
                !this.ctrl.isActive
              ) {
                throw new Error(
                  `⛔ ZOMBIE ACCESS: Attempted to access mode case '${gn}.${cn}' from inactive region '${this.ctrl.name}'.`,
                );
              }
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
            configurable: true,
          });
        }
        return gObj;
      },
      enumerable: true,
      configurable: true,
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

// NEW: Identify Definitions to stop recursion
type IsDefinition<T> = T extends {
  kind: 'store' | 'event' | 'val' | 'derived' | 'effect' | 'array';
}
  ? true
  : false;

type IsTerminal<T> = T extends Store<any> | Event<any> | Effect<any, any, any>
  ? true
  : T extends Date | RegExp
    ? true
    : IsDefinition<T> extends true // 🛑 Stop at Definitions
      ? true
      : false;

type IsObject<T> = T extends object
  ? T extends Function
    ? false
    : IsTerminal<T> extends true
      ? false
      : true
  : false;

export type Path<T> = {
  [K in keyof T]: K extends string
    ? IsObject<NonNull<T[K]>> extends true
      ? K | `${K}.${Path<NonNull<T[K]>>}`
      : K
    : never;
}[keyof T];

export type PathValue<
  T,
  P extends string,
> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? PathValue<NonNull<T[Key]>, Rest>
    : never
  : P extends keyof T
    ? T[P] extends StoreWritable<infer V>
      ? V | StoreWritable<V>
      : T[P] extends Store<infer V>
        ? V | Store<V>
        : T[P]
    : never;

export type PathOverrides<T> = {
  [P in Path<T>]?: PathValue<T, P>;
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

export function override<T, const O extends Record<string, any>>(
  flat: PathOverrides<T> & {
    [K in keyof O]: K extends Path<T> ? PathValue<T, K> : never;
  },
): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    if (!Object.prototype.hasOwnProperty.call(flat, path)) continue;
    const value = (flat as any)[path];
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
// 6. FACTORY & LIFECYCLE
// ============================================================================

function resetMemoryState(
  desc: ModelDescriptor,
  memory: any[],
  baseOffset: number,
) {
  for (const k in desc.props) {
    const f = desc.props[k];
    if (f.kind === 'store' || f.kind === 'array') {
      const store = memory[baseOffset + f.offset];
      if (is.store(store)) {
        (store as any).setState(f.initial);
      }
    }
  }
  for (const k in desc.features) {
    const f = desc.features[k];
    resetMemoryState(f.descriptor, memory, baseOffset + f.offset);
  }
  for (const g in desc.modes) {
    for (const c in desc.modes[g].cases) {
      const cm = desc.modes[g].cases[c];
      resetMemoryState(cm.descriptor, memory, baseOffset + cm.offset);
    }
  }
}

function attachReset(
  desc: ModelDescriptor,
  memory: any[],
  baseOffset: number,
  trigger: Event<any>,
) {
  for (const k in desc.props) {
    const f = desc.props[k];
    if (f.kind === 'store' || f.kind === 'array') {
      const store = memory[baseOffset + f.offset];
      const rawStore = (store as any)[RAW_UNIT] || store;
      if (is.store(rawStore)) {
        (rawStore as StoreWritable<any>).reset(trigger);
      }
    }
  }
  for (const k in desc.features) {
    const f = desc.features[k];
    attachReset(f.descriptor, memory, baseOffset + f.offset, trigger);
  }
  for (const g in desc.modes) {
    for (const c in desc.modes[g].cases) {
      const cm = desc.modes[g].cases[c];
      attachReset(cm.descriptor, memory, baseOffset + cm.offset, trigger);
    }
  }
}

export type CreateOptions<M extends Model> = {
  model: M;
  context?: ResolveShape<M['_config']['context']>;
  props?: DeepPartial<InferInstance<M>>;
};

export function create<M extends Model>(
  optionsOrModel: M | CreateOptions<M>,
  legacyOverrides?: DeepPartial<InferInstance<M>>,
): InferInstance<M> {
  let modelDef: M;
  let props: DeepPartial<InferInstance<M>> = {};
  let context: any = {};

  // Support both create(model, overrides) and create({ model, context, props })
  if ('model' in optionsOrModel && 'context' in optionsOrModel) {
    modelDef = optionsOrModel.model;
    context = optionsOrModel.context || {};
    props = optionsOrModel.props || {};
  } else if ('_config' in optionsOrModel) {
    modelDef = optionsOrModel as M;
    props = legacyOverrides || {};
  } else {
    // Fallback for object syntax without context
    modelDef = (optionsOrModel as any).model;
    props = (optionsOrModel as any).props || {};
    context = (optionsOrModel as any).context || {};
  }

  const desc = modelDef.$descriptor;
  const mem = new Array(desc.totalSize);
  (mem as any)[INSTANCES] = {};
  (mem as any)[CONTROLLERS] = new Map<number, LifecycleCtrl>();
  const rootCtrl = createLifecycleCtrl('root', true);
  (mem as any)[CONTROLLERS].set(0, rootCtrl);

  const inst = new desc.AccessorClass(mem, 0);

  // --- Phase 1: Allocation & Hydration ---
  const walkAlloc = (m: Model, offset: number, o: any, ctrl: LifecycleCtrl) => {
    const d = m.$descriptor;

    // Register controller for this region start (crucial for Accessor lookup)
    (mem as any)[CONTROLLERS].set(offset, ctrl);

    for (const k in d.props) {
      const f = d.props[k];
      const val = o?.[k];
      let initial;
      if (f.kind === 'store' || f.kind === 'array') {
        initial =
          val !== undefined
            ? is.unit(val)
              ? val
              : createStore(val)
            : createStore(f.initial);
        // Wrap stores in SafeUnit
        if (is.store(initial)) {
          initial = safeUnit(initial, ctrl);
        }
      } else if (f.kind === 'event') {
        initial = val || createEvent();
        // Wrap events in SafeUnit
        if (is.event(initial)) {
          initial = safeUnit(initial, ctrl);
        }
      } else if (f.kind === 'effect') {
        initial = val || createEffect();
        // Wrap effects in SafeUnit
        if (is.effect(initial)) {
          initial = safeUnit(initial, ctrl);
        }
      } else {
        initial = val !== undefined ? val : f.initial;
      }
      mem[offset + f.offset] = initial;
    }

    if (m._config.features) {
      for (const k in d.features) {
        walkAlloc(
          m._config.features[k],
          offset + d.features[k].offset,
          o?.[k],
          ctrl, // Features share parent lifecycle
        );
      }
    }

    if (m._config.modes) {
      for (const gn in d.modes) {
        for (const cn in d.modes[gn].cases) {
          // Modes have their own lifecycle
          const caseOffset = offset + d.modes[gn].cases[cn].offset;
          const caseCtrl = createLifecycleCtrl(`${gn}.${cn}`, false); // Initially inactive

          walkAlloc(
            m._config.modes[gn].cases[cn],
            caseOffset,
            o?.[gn]?.[cn],
            caseCtrl,
          );
        }
      }
    }
  };

  // --- Phase 2: Logic Wiring ---
  const walkLogic = (
    m: Model,
    instance: any,
    offset: number,
    isRoot: boolean,
    ctx: any,
  ) => {
    const d = m.$descriptor;

    if (m._config.impl) {
      const args = isRoot
        ? [instance, { context: ctx }]
        : [instance, { context: {} }];

      const res = (m._config.impl as any)(...args);
      if (res && typeof res === 'object' && !('__LOCK__' in res)) {
        Object.assign(instance, res);
      }
    }

    if (m._config.features) {
      for (const k in m._config.features) {
        const featInst = instance[k];
        walkLogic(
          m._config.features[k],
          featInst,
          offset + d.features[k].offset,
          false,
          ctx,
        );
      }
    }

    if (m._config.modes) {
      for (const gn in m._config.modes) {
        const groupDef = m._config.modes[gn];
        const $source = groupDef.source(instance);

        if (is.store($source)) {
          let currentRegion: Node | null = null;
          let currentCaseName: string | null = null;
          const modeCases = groupDef.cases;

          const getCaseName = (val: any) => {
            if (groupDef.match) return groupDef.match(val);
            const strVal = String(val);
            if (strVal in groupDef.cases) return strVal;
            return null;
          };

          const caseResetEvents: Record<string, EventCallable<void>> = {};
          for (const cn in modeCases) {
            caseResetEvents[cn] = createEvent();
            const cDesc = d.modes[gn].cases[cn];
            attachReset(
              cDesc.descriptor,
              mem,
              offset + cDesc.offset,
              caseResetEvents[cn],
            );
          }

          const doSwitch = (val: any) => {
            const nextCase = getCaseName(val);
            if (currentCaseName === nextCase) return;

            if (currentRegion) {
              if (currentCaseName) {
                if (caseResetEvents[currentCaseName]) {
                  caseResetEvents[currentCaseName]();
                }
                // DEACTIVATE OLD REGION
                const oldDesc = d.modes[gn].cases[currentCaseName];
                const oldOffset = offset + oldDesc.offset;
                const oldCtrl = (mem as any)[CONTROLLERS].get(oldOffset);
                if (oldCtrl) oldCtrl.deactivate();
              }

              clearNode(currentRegion);
              currentRegion = null;
            }

            currentCaseName = nextCase;

            if (nextCase && modeCases[nextCase]) {
              const nextModel = modeCases[nextCase];
              const nextDesc = d.modes[gn].cases[nextCase];
              const caseInstance = instance[gn][nextCase];
              const caseOffset = offset + nextDesc.offset;

              // ACTIVATE NEW REGION
              const newCtrl = (mem as any)[CONTROLLERS].get(caseOffset);
              if (newCtrl) newCtrl.activate();

              if (caseResetEvents[nextCase]) caseResetEvents[nextCase]();

              currentRegion = createNode();
              withRegion(currentRegion, () => {
                walkLogic(nextModel, caseInstance, caseOffset, false, ctx);
              });
            }
          };

          const switchFx = createEffect(doSwitch);

          sample({
            source: $source,
            target: switchFx,
          });

          // Sync initial state
          doSwitch(($source as any).getState());
        }
      }
    }
  };

  try {
    CONSTRUCTION_DEPTH++;
    walkAlloc(modelDef, 0, props, rootCtrl);
    walkLogic(modelDef, inst, 0, true, context);
  } finally {
    CONSTRUCTION_DEPTH--;
  }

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
    $value3: define.store(0),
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
    'brain.$value': createStore(50),
    'logger.logFx': createEffect((s: string) => console.log(s)),

    // MULTIVERSE OVERRIDES (Injecting into potential modes)
    'behavior.aggressive.$dps': createStore(5000),
    'behavior.passive.$charisma': createStore(100),

    // --- NEGATIVE TESTS (Typo Protection) ---

    // @ts-expect-error - ❌ Typo in Path
    'brain.$val_typo': createStore(0),

    // @ts-expect-error - ❌ Typo in Variant Name
    'behavior.PEACEFUL.$isFriendly': createStore(true),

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

// ============================================================================
// EXAMPLE: BOEING PILOT
// ============================================================================

const loggerFx = createEffect(async (msg: string) => {
  console.log(`[Cockpit Radio]: ${msg}`);
});

const PersonFeature = model({
  props: {
    $name: define.store('Anonymous'),
    $wallet: define.store(0),
    employer: define.val('Unknown'),
  },
});

const PilotFeature = model({
  props: {
    $totalFlights: define.store(0),
    incFlights: define.event(),
  },
  impl: (scope) => {
    sample({
      clock: scope.incFlights,
      source: scope.$totalFlights,
      fn: (total) => total + 1,
      target: scope.$totalFlights,
    });
  },
});

const FlightMode = model({
  props: {
    $altitude: define.store(0),
    land: define.event<void>(),
  },
  impl: (scope) => {
    return {
      $isAtCruise: scope.$altitude.map((a) => a > 10000),
    };
  },
});

const GroundMode = model({
  props: {
    $fuelLevel: define.store(100),
    refuel: define.event<number>(),
    takeOff: define.event<void>(),
    getPaid: define.event<void>(),
  },
  impl: (scope) => {
    sample({
      clock: scope.refuel,
      source: scope.$fuelLevel,
      fn: (level, add) => Math.min(level + add, 100),
      target: scope.$fuelLevel,
    });
  },
});

const BoeingPilot = model({
  context: {
    printer: define.effect<string, void>(),
    $flyRate: define.store(500),
  },
  props: {
    $isFlying: define.store(false),
    reportStatus: define.event<void>(),
  },
  features: {
    /*
    person: redefine(PersonFeature, {
      employer: define.val('Beoing'),
    }),
    */
    person: redefine(
      PersonFeature,
      override({
        employer: define.val('Beoing'), // override can be used with deep props
      }),
    ),
    pilot: PilotFeature,
  },
  modes: {
    operation: {
      source: (scope) => scope.$isFlying,
      match: (isFlying) => (isFlying ? 'flight' : 'ground'),
      cases: { flight: FlightMode, ground: GroundMode },
    },
  },
  impl: (scope, { context }) => {
    const $pendingPayout = createStore(0);

    sample({
      clock: scope.operation.ground.takeOff,
      fn: () => true,
      target: [scope.$isFlying, scope.pilot.incFlights],
    });

    sample({
      clock: scope.operation.flight.land,
      fn: () => false,
      target: scope.$isFlying,
    });

    sample({
      clock: scope.pilot.incFlights,
      source: { current: $pendingPayout, rate: context.$flyRate },
      fn: ({ current, rate }) => current + rate,
      target: $pendingPayout,
    });

    sample({
      clock: scope.operation.ground.getPaid,
      source: { wallet: scope.person.$wallet, accrued: $pendingPayout },
      fn: ({ wallet, accrued }) => wallet + accrued,
      target: scope.person.$wallet,
    });

    sample({
      clock: scope.operation.ground.getPaid,
      target: $pendingPayout.reinit,
    });

    sample({
      clock: scope.reportStatus,
      source: {
        isFlying: scope.$isFlying,
        name: scope.person.$name,
        payout: $pendingPayout,
        altitude: scope.operation.flight.$altitude,
        fuelLevel: scope.operation.ground.$fuelLevel,
      },
      fn: (state) => {
        const report = state.isFlying
          ? `In Flight at ${state.altitude}m`
          : `On Ground (Fuel: ${state.fuelLevel}%)`;
        return `Report for ${state.name} (${scope.person.employer}): ${report}. Pending Pay: ${state.payout}$`;
      },
      target: context.printer,
    });

    return { $pendingPayout };
  },
});

// --- Factory Usage ---
const captainPilot = create({
  model: BoeingPilot,
  context: {
    printer: loggerFx,
    $flyRate: createStore(1500),
  },
  props: {
    person: {
      $name: createStore('Captain Maverick'),
    },
  },
});

// Test interactions
captainPilot.reportStatus();
captainPilot.operation.ground.takeOff();
// @ts-expect-error
captainPilot.operation.flight.$altitude.setState(11000);
captainPilot.reportStatus();
captainPilot.operation.flight.land();
captainPilot.operation.ground.getPaid();
