import { Definition } from './define';

// ============================================================================
// 1. ModelDescriptor (Harvard Architecture - AOT Metadata)
// ============================================================================

export interface FieldDescriptor {
  kind: 'store' | 'event' | 'val' | 'derived' | 'effect' | 'ref' | 'array';
  offset: number;
  initial: unknown;
}

export interface FacetDescriptor {
  offset: number;
  descriptor: ModelDescriptor;
}

export interface ModelDescriptor {
  schema: Record<string, FieldDescriptor>;
  facets?: Record<string, FacetDescriptor>;
  totalSize: number;
  AccessorClass: new (memory: unknown[], baseOffset: number) => unknown;
}

// ============================================================================
// 2. Type System (Matching new-model.ts API)
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;

export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
  $descriptor: ModelDescriptor;
}

// Result types from descriptors
export type ResolveUnit<D> = D extends { kind: 'store'; default: infer T }
  ? import('effector').StoreWritable<T>
  : D extends { kind: 'derived'; _type?: infer T }
    ? import('effector').Store<T>
    : D extends { kind: 'event'; _payload?: infer T }
      ? import('effector').EventCallable<T>
      : D extends {
            kind: 'effect';
            _p?: infer P;
            _d?: infer D;
            _f?: infer F;
          }
        ? import('effector').Effect<P, D, F>
        : D extends { kind: 'val'; value: infer T }
          ? T
          : D extends { kind: 'array'; initial?: infer T }
            ? import('effector').StoreWritable<T extends any[] ? T : any[]>
            : D extends {
                  kind: 'ref';
                  initial?: infer T;
                }
              ? T
              : D;

export type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };

export type ModelInstance<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    NonNull<Units[K]['_config']['props']>,
    NonNull<Units[K]['_config']['units']>,
    ReturnType<Units[K]['_config']['impl']>
  >;
} & (Result extends void | undefined ? {} : Result);

export interface ImplArgs<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
> {
  scope: ResolveShape<Props> & {
    [K in keyof Units]: ModelInstance<
      NonNull<Units[K]['_config']['props']>,
      NonNull<Units[K]['_config']['units']>,
      ReturnType<Units[K]['_config']['impl']>
    >;
  };
}

export type Overlap<A, B> = keyof A & keyof B;

export type CollisionDetected<Msg extends string, Fix extends string> = {
  readonly '❌ COLLISION ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;
};

export type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : CollisionDetected<
        `⚠️ RETURN ERROR: Key '${Overlap<Result, Existing> & string}' already exists in Props or Units.`,
        `💡FIX: Rename field '${Overlap<Result, Existing> & string}' in your Result.`
      >;

export type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : CollisionDetected<
        `⚠️ CONFIG ERROR: Unit name '${Overlap<Props, Units> & string}' collides with a Prop name.`,
        `💡FIX: Rename field '${Overlap<Props, Units> & string}' in your Props or Units.`
      >;

export interface ModelConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  props?: Props;
  units?: Units;
  impl: (
    args: ImplArgs<Props, Units>,
  ) => ValidateResult<
    Result,
    ResolveShape<Props> & { [K in keyof Units]: unknown }
  >;
}

// ============================================================================
// 3. Compiler (Harvard Architecture - AOT Analysis)
// ============================================================================

function analyzeModel<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
>(config: ModelConfig<Props, Units, any>): ModelDescriptor {
  let offset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // Process props
  if (config.props) {
    for (const key in config.props) {
      const def = config.props[key];
      const kind = (def as any).kind || (def as any).type;
      let initial: unknown;

      if (kind === 'store') {
        initial = (def as any).default;
      } else if (kind === 'array') {
        initial = (def as any).initial ?? [];
      } else if (kind === 'event') {
        initial = undefined; // Events have no initial value
      } else if (kind === 'val') {
        initial = (def as any).value;
      } else if (kind === 'derived' || kind === 'ref') {
        initial = def; // Keep the descriptor for injection
      } else if (kind === 'effect') {
        initial = def; // Keep the descriptor for injection
      } else {
        initial = def;
      }

      schema[key] = { kind: kind as any, offset, initial };
      offset += 1;
    }
  }

  const propsSize = offset;

  // Process units (facets)
  if (config.units) {
    for (const key in config.units) {
      const unit = config.units[key];
      const unitDescriptor = unit.$descriptor || analyzeModel(unit._config);
      facets[key] = { offset, descriptor: unitDescriptor };
      offset += unitDescriptor.totalSize;
    }
  }

  // Generate AccessorClass with pre-calculated offsets
  const baseOffset = 0;

  class GeneratedModel {
    constructor(
      public memory: unknown[],
      public baseOffset: number,
    ) {}

    static get [Symbol.species]() {
      return GeneratedModel;
    }
  }

  // Add property getters using O(1) offsets
  for (const key in schema) {
    const field = schema[key];
    if (
      field.kind === 'val' ||
      field.kind === 'derived' ||
      field.kind === 'ref' ||
      field.kind === 'effect'
    ) {
      // Static values are direct properties
    } else {
      Object.defineProperty(GeneratedModel.prototype, key, {
        get() {
          return this.memory[this.baseOffset + field.offset];
        },
        enumerable: true,
      });
    }
  }

  // Add facet accessors
  for (const key in facets) {
    const facet = facets[key];
    const AccessorClass = facet.descriptor.AccessorClass;
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return new AccessorClass(this.memory, this.baseOffset + facet.offset);
      },
      enumerable: true,
    });
  }

  return {
    schema,
    facets,
    totalSize: offset,
    AccessorClass: GeneratedModel as any,
  };
}

// ============================================================================
// 4. Model Factory (Compiler Entry Point)
// ============================================================================

export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any>> = {},
  Result = {},
>(
  config: ModelConfig<Props, Units, Result> & ValidateConfig<Props, Units>,
): Model<Props, Units, Result> {
  const $descriptor = analyzeModel(config);

  return {
    _config: config,
    $descriptor,
  };
}

// ============================================================================
// 5. Path Utilities (Deep Overrides)
// ============================================================================

export type IsUnit<T> = T extends
  | import('effector').Store<any>
  | import('effector').Event<any>
  | import('effector').Effect<any, any, any>
  ? true
  : false;

export type IsObject<T> =
  T extends Record<string, any>
    ? T extends Function
      ? false
      : IsUnit<T> extends true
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
  P extends Path<T>,
> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? Rest extends Path<NonNull<T[Key]>>
      ? PathValue<NonNull<T[Key]>, Rest>
      : never
    : never
  : P extends keyof T
    ? T[P]
    : never;

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type PathOverrides<T> = { [P in Path<T>]?: PathValue<T, P> };

export function override<T>(flat: PathOverrides<T>): DeepPartial<T> {
  const result: any = {};
  for (const path in flat) {
    if (!Object.prototype.hasOwnProperty.call(flat, path)) continue;
    const value = flat[path as keyof typeof flat];
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) current[key] = value;
      else {
        if (!current[key]) current[key] = {};
        current = current[key];
      }
    }
  }
  return result;
}

// ============================================================================
// 6. DeepPartial Type (for overrides)
// ============================================================================

export type AnyModelInstance = ModelInstance<any, any, any>;

export { Definition };
