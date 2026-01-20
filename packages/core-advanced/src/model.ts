import { Store, StoreWritable, EventCallable } from 'effector';
import { Facet, InferFacetCtx, FacetShape } from './facet';
import { StoreDef, ArrayDef, EventDef } from './define';

export type InferInput<I> = {
  [K in keyof I]: I[K] extends StoreDef<infer T>
    ? StoreWritable<T>
    : I[K] extends ArrayDef<infer T>
      ? StoreWritable<T[]>
      : StoreWritable<unknown>;
};

export type InferConfigInput<I> = {
  [K in keyof I]?: I[K] extends StoreDef<infer T>
    ? T | Store<T>
    : I[K] extends ArrayDef<infer T>
      ? T[] | Store<T[]>
      : unknown;
};

export type InferFacets<F> = {
  [K in keyof F]: F[K] extends Facet<infer S> ? InferFacetCtx<S> : never;
};

export type InferImplementation<S extends FacetShape> = {
  [K in keyof S]?: S[K] extends StoreDef<infer T>
    ? StoreWritable<T> | StoreDef<T>
    : S[K] extends ArrayDef<infer T>
      ? StoreWritable<T[]> | ArrayDef<T>
      : S[K] extends EventDef<infer T>
        ? EventCallable<T> | EventDef<T>
        : S[K] extends Facet<infer FS>
          ? InferImplementation<FS>
          : unknown;
};

import { Event } from 'effector';

export type Offset = number;

export interface FieldDescriptor {
  kind: 'store' | 'event' | 'ref' | 'array';
  offset: Offset;
  initial?: unknown;
}

export interface FacetDescriptor {
  offset: Offset;
  descriptor: ModelDescriptor;
}

export interface VariantDescriptor {
  tagOffset: Offset;
  cases: Record<string, { offset: Offset; descriptor: ModelDescriptor }>;
}

export interface ModelDescriptor {
  type: 'model';
  totalSize: number;
  schema: Record<string, FieldDescriptor>;
  facets: Record<string, FacetDescriptor>;
  variants?: VariantDescriptor;
  AccessorClass: new (memory: unknown[], baseOffset?: number) => unknown;
}

export interface Model<
  Input,
  Facets,
  Variants,
  FnResult = Record<string, unknown>,
> {
  $descriptor?: ModelDescriptor;
  config: {
    input?: Input;
    extra?: Input;
    facets?: Facets;
    traits?: unknown[];
    variant?: Variants;
    impl?:
      | Record<
          string,
          (
            input: InferInput<Input>,
            facets: InferFacets<Facets>,
          ) => Record<string, unknown>
        >
      | ((
          input: InferInput<Input>,
          facets: InferFacets<Facets>,
        ) => Record<string, unknown>);
    fn?: (input: InferInput<Input>, facets: InferFacets<Facets>) => FnResult;
    init?: (data: unknown) => unknown;
  };
  init: (data: unknown) => unknown;
  _InstanceType: {
    input: InferInput<Input>;
    facets: InferFacets<Facets>;
    activeVariant: Store<string | null>;
    variant: Variants extends { cases: Record<string, unknown> }
      ? {
          [K in keyof Variants['cases']]: {
            enter: Event<void>;
            leave: Event<void>;
          };
        }
      : Record<string, never>;
    /**
     * Event emitted when any memory slot in this model changes
     * Payload is the offset of the changed slot
     */
    $$updates: Event<number>;
    destroy: () => void;
  } & FnResult;
}

export function model<
  Input extends Record<string, unknown>,
  Facets extends Record<string, unknown>,
  Variants extends {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    source: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    cases: Record<string, any>;
  },
  FnResult extends Record<string, unknown> = Record<string, unknown>,
>(config: {
  input?: Input;
  extra?: Input;
  facets?: Facets;
  traits?: unknown[];
  variant?: Variants;
  impl?:
    | Record<
        string,
        (
          input: InferInput<Input>,
          facets: InferFacets<Facets>,
        ) => void | Record<string, unknown>
      >
    | ((
        input: InferInput<Input>,
        facets: InferFacets<Facets>,
      ) => void | Record<string, unknown>);
  fn?: (
    input: InferInput<Input>,
    facets: InferFacets<Facets>,
  ) => FnResult | void;
  init?: (data: unknown) => unknown;
}): Model<Input, Facets, Variants, FnResult> {
  const descriptor = analyzeModel(config);
  return {
    config,
    init: config.init || (() => ({})),
    $descriptor: descriptor,
  } as unknown as Model<Input, Facets, Variants, FnResult>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function implement<S extends Record<string, any>>(
  facet: Facet<S>,
  implementation: InferImplementation<S>,
) {
  return {
    type: 'implementation',
    facet,
    impl: implementation,
  };
}

function analyzeModel(config: {
  input?: Record<string, any>;
  extra?: Record<string, any>;
  facets?: Record<string, any>;
  variant?: { cases: Record<string, any> };
}): ModelDescriptor {
  let currentOffset = 0;
  const schema: Record<string, FieldDescriptor> = {};
  const facets: Record<string, FacetDescriptor> = {};

  // 1. Analyze Inputs/Extras
  const fields = { ...config.input, ...config.extra };
  for (const [key, def] of Object.entries(fields)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fieldDef = def as any;
    let kind: 'store' | 'event' | 'ref' | 'array' = 'store';
    let initial = fieldDef;

    if (
      fieldDef &&
      typeof fieldDef === 'object' &&
      'type' in fieldDef &&
      ['store', 'event', 'array', 'ref'].includes(fieldDef.type)
    ) {
      kind = fieldDef.type;
      if (kind === 'ref') {
        initial = fieldDef;
      } else {
        initial = fieldDef.initial;
      }
    } else if (
      fieldDef &&
      typeof fieldDef === 'object' &&
      fieldDef.$descriptor &&
      fieldDef.$descriptor.type === 'model'
    ) {
      kind = 'ref';
    }

    schema[key] = {
      kind,
      offset: currentOffset++,
      initial,
    };
  }

  // 2. Analyze Facets
  if (config.facets) {
    for (const [key, facetDef] of Object.entries(config.facets)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fDef = facetDef as any;
      let descriptor: ModelDescriptor;

      if (fDef.$descriptor) {
        descriptor = fDef.$descriptor;
      } else if (fDef.shape) {
        // Recursively analyze shape
        descriptor = analyzeModel({ input: fDef.shape });
      } else {
        // Fallback for raw object shapes
        descriptor = analyzeModel({ input: fDef });
      }

      facets[key] = {
        offset: currentOffset,
        descriptor,
      };
      currentOffset += descriptor.totalSize;
    }
  }

  // 3. Analyze Variants
  let variantsDescriptor: VariantDescriptor | undefined;
  if (config.variant) {
    const tagOffset = currentOffset++;
    const cases: Record<
      string,
      { offset: Offset; descriptor: ModelDescriptor }
    > = {};

    // Analyze each variant case
    for (const [caseName, caseShape] of Object.entries(config.variant.cases)) {
      // Analyze the shape of the variant
      // Case shape can be a raw object or a Model definition
      let caseDesc: ModelDescriptor;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const shape = caseShape as any;
      if (shape.$descriptor) {
        caseDesc = shape.$descriptor;
      } else {
        // Assume it's a raw input shape for now
        caseDesc = analyzeModel({ input: shape });
      }

      cases[caseName] = {
        offset: currentOffset,
        descriptor: caseDesc,
      };

      // Concatenation Strategy: Advance offset by the size of this variant
      currentOffset += caseDesc.totalSize;
    }

    variantsDescriptor = { tagOffset, cases };
  }

  // 4. Generate Accessor Class
  const AccessorClass = generateAccessorClass({
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
  });

  return {
    type: 'model',
    totalSize: currentOffset,
    schema,
    facets,
    variants: variantsDescriptor,
    AccessorClass,
  };
}

function generateAccessorClass(desc: Omit<ModelDescriptor, 'AccessorClass'>) {
  class GeneratedModel {
    memory: unknown[];
    baseOffset: number;
    _facets: Record<string, unknown> = {};

    constructor(memory: unknown[], baseOffset = 0) {
      this.memory = memory;
      this.baseOffset = baseOffset;
    }
  }

  // Define Getters for Fields
  for (const [key, field] of Object.entries(desc.schema)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        return this.memory[this.baseOffset + field.offset];
      },
      enumerable: true,
    });
  }

  // Define Getters for Facets
  for (const [key, facet] of Object.entries(desc.facets)) {
    Object.defineProperty(GeneratedModel.prototype, key, {
      get() {
        if (!this._facets[key]) {
          this._facets[key] = new facet.descriptor.AccessorClass(
            this.memory,
            this.baseOffset + facet.offset,
          );
        }
        return this._facets[key];
      },
      enumerable: false,
    });
  }

  return GeneratedModel as unknown as new (
    memory: unknown[],
    baseOffset?: number,
  ) => unknown;
}
