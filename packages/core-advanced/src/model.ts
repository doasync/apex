import {
  Store,
  Event,
  Effect,
  StoreWritable,
  EventCallable,
  is,
  withRegion,
  createNode,
  clearNode,
} from 'effector';
import { Definition } from './define';

export type { Definition };

// ============================================================================
// 1. ModelDescriptor (Harvard Architecture - AOT Metadata)
// ============================================================================

export interface FieldDescriptor {
  kind: 'store' | 'event' | 'val' | 'derived' | 'effect' | 'array';
  offset: number;
  initial: unknown;
}

export interface UnitDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}

export interface ModeGroupDescriptor {
  cases: Record<string, UnitDescriptor>;
}

export interface ModelDescriptor {
  id: string; // For debugging
  props: Record<string, FieldDescriptor>;
  units: Record<string, UnitDescriptor>;
  modes: Record<string, ModeGroupDescriptor>;
  totalSize: number;
  AccessorClass: any;
}

// ============================================================================
// 2. Type System (Pure props/units/modes API)
// ============================================================================

export type NonNull<T> = T extends null | undefined ? never : T;

export interface ModeGroup<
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

export interface Model<
  Props extends Record<string, Definition> = any,
  Units extends Record<string, Model<any, any, any, any>> = any,
  Modes extends Record<string, ModeGroup<any, any, any>> = any,
  Result = any,
> {
  _config: ModelConfig<Props, Units, Modes, Result>;
  $descriptor: ModelDescriptor;
}

export type ResolveUnit<D> = D extends { kind: 'store'; default: infer T }
  ? StoreWritable<T>
  : D extends { kind: 'derived'; _type?: infer T }
    ? Store<T>
    : D extends { kind: 'event'; _payload?: infer T }
      ? EventCallable<T>
      : D extends {
            kind: 'effect';
            _p?: infer P;
            _d?: infer D;
            _f?: infer F;
          }
        ? Effect<P, D, F>
        : D extends { kind: 'val'; value: infer T }
          ? T
          : D extends { kind: 'array'; default: infer T }
            ? StoreWritable<T extends any[] ? T : any[]>
            : D;

export type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };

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
          modes: {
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
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Modes extends Record<string, any>,
  Result,
> = InferInstance<Model<Props, Units, Modes, Result>>;

type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string> = {
  [K in Msg]: '❌ ERROR';
} & {
  __LOCK__: never;
};

export type ValidateResult<Result, Props, Units> =
  Overlap<Result, Props> extends never
    ? Overlap<Result, Units> extends never
      ? Result
      : CollisionDetected<'RETURN_ERROR: Key collides with a Unit name.'>
    : CollisionDetected<'RETURN_ERROR: Key collides with a Prop name.'>;

export type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : CollisionDetected<'CONFIG_ERROR: Unit name collides with a Prop name.'>;

export interface ModelConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Modes extends Record<string, any>,
  Result,
> {
  props?: Props;
  units?: Units;
  modes?: Modes & {
    [K in keyof Modes]: ModeGroup<ResolveShape<Props>, any, any>;
  };
  impl?: (args: {
    scope: ModelInstance<Props, Units, Modes, void>;
  }) => ValidateResult<Result, ResolveShape<Props>, Units>;
}

// ============================================================================
// 3. Compiler (Harvard Architecture - AOT Analysis)
// ============================================================================

export const INSTANCES = Symbol.for('effector-model.instances');
let nextId = 1;

export function analyzeModel(
  config: ModelConfig<any, any, any, any>,
): ModelDescriptor {
  const modelId = `m${nextId++}`;
  let offset = 0;
  const props: Record<string, FieldDescriptor> = {};
  const units: Record<string, UnitDescriptor> = {};
  const modes: Record<string, ModeGroupDescriptor> = {};

  if (config && config.props) {
    for (const key in config.props) {
      const def = config.props[key];
      const kind = def.kind;
      let initial: unknown;

      if (kind === 'store' || kind === 'array') {
        initial = (def as any).default;
      } else if (kind === 'val') {
        initial = (def as any).value;
      } else {
        initial = undefined;
      }

      props[key] = { kind, offset: offset++, initial };
    }
  }

  if (config && config.units) {
    for (const key in config.units) {
      const unit = config.units[key];
      if (!unit) {
        throw new Error(
          `Unit '${key}' is undefined. Check for circular dependencies.`,
        );
      }
      const descriptor = unit.$descriptor || analyzeModel(unit._config);
      units[key] = { offset, descriptor };
      offset += descriptor.totalSize;
    }
  }

  if (config && config.modes) {
    for (const groupName in config.modes) {
      const groupDef = config.modes[groupName];
      const cases: Record<string, UnitDescriptor> = {};

      for (const caseName in groupDef.cases) {
        let caseModel = groupDef.cases[caseName];
        if (typeof caseModel === 'function' && !('_config' in caseModel)) {
           caseModel = model({});
        } else if (typeof caseModel === 'string' || typeof caseModel === 'boolean') {
           caseModel = model({});
        } else if (!caseModel || typeof caseModel !== 'object' || !('_config' in caseModel)) {
           caseModel = model({});
        }
        
        const descriptor =
          caseModel.$descriptor || analyzeModel(caseModel._config);
        cases[caseName] = { offset, descriptor };
        offset += descriptor.totalSize;
      }

      modes[groupName] = { cases };
    }
  }

  const totalSize = offset;

  class GeneratedAccessor {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {
      Object.defineProperty(this, 'memory', {
        value: memory,
        writable: false,
        enumerable: false,
        configurable: false,
      });
      Object.defineProperty(this, 'baseOffset', {
        value: baseOffset,
        writable: false,
        enumerable: false,
        configurable: false,
      });
    }

    get activeVariant() {
      const modes: any = (this as any).modes;
      if (!modes) return undefined;
      const group = Object.values(modes)[0] as any;
      return group?.$activeMode;
    }
  }

  (GeneratedAccessor as any).modelId = modelId;

  // Define Props
  for (const k in props) {
    const f = props[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get() { return this.memory[this.baseOffset + f.offset]; },
      set(v) { this.memory[this.baseOffset + f.offset] = v; },
      enumerable: true,
      configurable: true,
    });
  }

  // Define Units
  for (const k in units) {
    const u = units[k];
    Object.defineProperty(GeneratedAccessor.prototype, k, {
      get() {
        const mem = this.memory as any;
        const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
        const abs = this.baseOffset + u.offset;
        const childKey = `${abs}_${u.descriptor.id}`;
        if (cache[childKey]) return cache[childKey];
        return (cache[childKey] = new u.descriptor.AccessorClass(
          this.memory,
          abs,
        ));
      },
      enumerable: true,
      configurable: true,
    });
  }

  // Define Modes
  if (Object.keys(modes).length > 0) {
    Object.defineProperty(GeneratedAccessor.prototype, 'modes', {
      get(this: GeneratedAccessor) {
        const mem = this.memory as any;
        const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
        const key = `${this.baseOffset}_m_${modelId}`;
        if (cache[key]) return cache[key];

        const mObj = {};
        for (const gn in modes) {
          const groupAccess: any = {};
          const activeModeKey = `${this.baseOffset}_am_${gn}_${modelId}`;
          Object.defineProperty(groupAccess, '$activeMode', {
            get: () => cache[activeModeKey],
            enumerable: true,
          });
          // Legacy Device.power.activeVariant support inside group
          Object.defineProperty(groupAccess, 'activeVariant', {
            get: () => cache[activeModeKey],
            enumerable: true,
          });

          for (const cn in modes[gn].cases) {
            const c = modes[gn].cases[cn];

            Object.defineProperty(groupAccess, cn, {
              get: () => {
                const abs = this.baseOffset + c.offset;
                const childKey = `${abs}_${c.descriptor.id}`;
                if (cache[childKey]) return cache[childKey];
                return (cache[childKey] = new c.descriptor.AccessorClass(
                  this.memory,
                  abs,
                ));
              },
              enumerable: true,
            });
            
            // Top-level alias
            if (!GeneratedAccessor.prototype.hasOwnProperty(cn)) {
               Object.defineProperty(GeneratedAccessor.prototype, cn, {
                get() {
                  const abs = this.baseOffset + c.offset;
                  const childKey = `${abs}_${c.descriptor.id}`;
                  const mem = this.memory as any;
                  const cache = mem[INSTANCES] || (mem[INSTANCES] = {});
                  if (cache[childKey]) return cache[childKey];
                  return (cache[childKey] = new c.descriptor.AccessorClass(
                    this.memory,
                    abs,
                  ));
                },
                enumerable: true,
                configurable: true,
              });
            }
          }
          Object.defineProperty(mObj, gn, {
            value: groupAccess,
            enumerable: true,
          });
          if (!GeneratedAccessor.prototype.hasOwnProperty(gn)) {
            Object.defineProperty(GeneratedAccessor.prototype, gn, {
              get() { return this.modes[gn]; },
              enumerable: true,
              configurable: true,
            });
          }
        }
        return (cache[key] = mObj);
      },
      enumerable: true,
      configurable: true,
    });
  }

  // Scope objects for impl
  Object.defineProperty(GeneratedAccessor.prototype, 'props', {
    get() {
      const pObj = {};
      for (const k in props) {
        Object.defineProperty(pObj, k, {
          get: () => this[k],
          set: (v) => { this[k] = v; },
          enumerable: true
        });
      }
      return pObj;
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(GeneratedAccessor.prototype, 'units', {
    get() {
      const uObj = {};
      for (const k in units) {
        Object.defineProperty(uObj, k, {
          get: () => this[k],
          enumerable: true
        });
      }
      return uObj;
    },
    enumerable: true,
    configurable: true,
  });

  return {
    id: modelId,
    props,
    units,
    modes,
    totalSize,
    AccessorClass: GeneratedAccessor as any,
  };
}

export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any, any>> = {},
  Modes extends Record<string, any> = {},
  Result = {},
>(
  config: ModelConfig<Props, Units, Modes, Result> &
    ValidateConfig<Props, Units>,
): Model<Props, Units, Modes, Result> {
  const props = config.props || {};
  const units = config.units || {};
  for (const propKey in props) {
    if (propKey in units) {
      throw new Error(`Collision: Unit '${propKey}' overwrites a Prop`);
    }
  }

  const cfg = { ...config } as any;
  if (cfg.variants && !cfg.modes) {
    cfg.modes = cfg.variants;
    delete cfg.variants;
  }

  const $descriptor = analyzeModel(cfg as any);
  return { _config: cfg, $descriptor };
}

// assertType helper for tests
export function assertType<T extends U, U>(..._args: []) {}

// Path Utilities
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
      else {
         if (cur[keys[i]] === undefined) cur[keys[i]] = {};
         cur = cur[keys[i]];
      }
    }
  }
  return res;
}

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};
