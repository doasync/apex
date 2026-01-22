import {
  createStore,
  createEvent,
  createEffect,
  Store,
  Event,
  EventCallable,
  StoreWritable,
  sample,
} from 'effector';

// ============================================================================
// 1. Движок Типизации (The Core)
// ============================================================================

// --- DEFINITIONS ---
type DefStore<T> = { kind: 'store'; default: T };
type DefEvent<T> = { kind: 'event'; _payload?: T };
type DefVal<T> = { kind: 'val'; value: T };
type DefDerived<T> = { kind: 'derived'; _type?: T };

type Definition = DefStore<any> | DefEvent<any> | DefVal<any> | DefDerived<any>;

export const define = {
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),
};

// --- RESOLVERS ---
type ResolveUnit<D> =
  D extends DefStore<infer T>
    ? StoreWritable<T>
    : D extends DefDerived<infer T>
      ? Store<T>
      : D extends DefEvent<infer T>
        ? EventCallable<T>
        : D extends DefVal<infer T>
          ? T
          : D;

type ResolveShape<S> = {
  [K in keyof S]: ResolveUnit<S[K]>;
};

// --- INJECTORS ---
type Injectable<D> =
  D extends DefStore<infer T>
    ? T | StoreWritable<T>
    : D extends DefDerived<infer T>
      ? Store<T>
      : D extends DefEvent<infer T>
        ? EventCallable<T>
        : D extends DefVal<infer T>
          ? T
          : never;

type ResolveOverrides<S> = {
  [K in keyof S]?: Injectable<S[K]>;
};

// ============================================================================
// 2. Система Безопасности (Collision Detection System)
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string, Fix extends string> = {
  readonly '❌ COLLISION ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;
};

// Проверяет Result vs Existing (Props + Traits)
type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : CollisionDetected<
        `⚠️ BUILD ERROR: Returned object contains key '${Overlap<Result, Existing> & string}' that already exists in Props or Traits.`,
        `💡FIX: Rename field '${Overlap<Result, Existing> & string}' in your build return. All names must be unique.`
      >;

// Проверяет Props vs Traits (в конфиге)
type ValidateConfig<Props, Traits> =
  Overlap<Props, Traits> extends never
    ? unknown
    : CollisionDetected<
        `⚠️ CONFIG ERROR: Trait name '${Overlap<Props, Traits> & string}' already exists in Props.`,
        `💡FIX: Rename field '${Overlap<Props, Traits> & string}' in your Props or Traits.`
      >;

// ============================================================================
// 3. Модели, Трейты и Хелперы
// ============================================================================

interface Trait<Shape extends Record<string, Definition>> {
  shape: Shape;
  setup?: (resolved: ResolveShape<Shape>) => void;
}

export function trait<S extends Record<string, Definition>>(shape: S) {
  const t: Trait<S> = { shape };
  return {
    ...t,
    use: (fn: (props: ResolveShape<S>) => void) => {
      t.setup = fn;
      return t;
    },
  };
}

// --- REDEFINE (Переопределение трейтов) ---
type RedefineConfig<S extends Record<string, Definition>> = {
  trait: Trait<S>;
  props?: Partial<S>;
  use?: (
    props: ResolveShape<S>,
    originalSetup: (props: ResolveShape<S>) => void,
  ) => void;
};

export function redefine<S extends Record<string, Definition>>(
  config: RedefineConfig<S>,
): Trait<S> {
  const newShape = { ...config.trait.shape, ...config.props };
  const newSetup = (instance: ResolveShape<S>) => {
    const originalSetup = config.trait.setup || (() => {});
    if (config.use) {
      config.use(instance, originalSetup);
    } else {
      originalSetup(instance);
    }
  };
  return { shape: newShape, setup: newSetup };
}

// --- MODEL ARGS ---
type BuildArgs<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
> = {
  context: Context;
  props: ResolveShape<Props> & {
    [K in keyof Traits]: ResolveShape<Traits[K]['shape']>;
  };
};

interface ModelConfig<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
> {
  context: Context;
  props: Props;
  trait?: Traits;

  // Renamed from 'main' to 'build'
  build: (
    args: BuildArgs<Context, Props, Traits>,
  ) => ValidateResult<
    Result,
    ResolveShape<Props> & { [K in keyof Traits]: any }
  >;
}

export function model<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
>(
  config: ModelConfig<Context, Props, Traits, Result> &
    ValidateConfig<Props, Traits>,
) {
  return config as ModelConfig<Context, Props, Traits, Result>;
}

// ============================================================================
// 4. Factory (Runtime Merging & Validation)
// ============================================================================

type CreateOverrides<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
> = {
  context?: Partial<Context>;
  props?: ResolveOverrides<Props> & {
    [K in keyof Traits]?: ResolveOverrides<Traits[K]['shape']>;
  };
};

type Instance<
  P extends Record<string, Definition>,
  Tr extends Record<string, Trait<any>>,
  R,
> = ResolveShape<P> & { [K in keyof Tr]: ResolveShape<Tr[K]['shape']> } & R;

export function create<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
>(
  modelDef: ModelConfig<Context, Props, Traits, Result>,
  overrides: CreateOverrides<Context, Props, Traits> = {},
) {
  const ctx = { ...modelDef.context, ...overrides.context } as Context;

  // --- Runtime Builders ---
  const createUnit = (def: any, inject: any, keyName: string) => {
    if (inject && (inject.kind || inject.graph)) return inject;
    if (def.kind === 'store') return createStore(inject ?? def.default);
    if (def.kind === 'derived') {
      if (!inject)
        throw new Error(
          `[Factory] Derived unit '${keyName}' requires injection via overrides.`,
        );
      return inject;
    }
    if (def.kind === 'event') return createEvent();
    return inject ?? def.value;
  };

  const buildShape = (shape: any, injects: any = {}) => {
    const acc: any = {};
    for (const key in shape) {
      acc[key] = createUnit(shape[key], injects[key], key);
    }
    return acc;
  };

  const assertNoCollision = (
    target: object,
    source: object,
    section: string,
  ) => {
    for (const key in source) {
      if (key in target) {
        throw new Error(
          `[Factory] Collision: Key '${key}' from '${section}' already exists.`,
        );
      }
    }
  };

  // 1. Base Props
  const baseInstance = buildShape(modelDef.props, overrides.props as any);

  // 2. Traits
  if (modelDef.trait) {
    for (const key in modelDef.trait) {
      if (key in baseInstance)
        throw new Error(`[Factory] Trait '${key}' collides with prop.`);

      const tr = modelDef.trait[key];
      const injected = (overrides.props as any)?.[key];
      const instance = buildShape(tr.shape, injected);

      baseInstance[key] = instance;
      if (tr.setup) tr.setup(instance);
    }
  }

  // 3. Build (Logic & Extensions)
  // Renamed from 'main' to 'build'
  const result = modelDef.build({ context: ctx, props: baseInstance });

  // 4. Merge Result
  assertNoCollision(baseInstance, result as any, 'Build Result');
  const finalInstance = { ...baseInstance, ...result };

  return finalInstance as Instance<Props, Traits, Result>;
}

// ============================================================================
// 5. Тест-драйв: The Ultimate Boeing Pilot
// ============================================================================

const showStatusFx = createEffect(async (lines: string) => {
  console.log(`[SYSTEM]: ${lines}`);
});

const personTrait = trait({
  $name: define.store('No Name'),
  employer: define.val('Unknown Inc.'),
});

const pilotTrait = trait({
  $status: define.store('On the ground'),
  $totalFlights: define.store(0),
  fly: define.event<void>(),
}).use((props) => {
  sample({
    source: props.$totalFlights,
    clock: props.fly,
    fn: (n) => n + 1,
    target: props.$totalFlights,
  });
});

const BoeingPilot = model({
  context: {
    printer: showStatusFx,
    companyName: 'Boeing',
    flyRate: 200,
  },

  props: {
    $amountDue: define.store(0),
  },

  trait: {
    person: personTrait,

    // Пример переопределения трейта
    pilot: redefine({
      trait: pilotTrait,
      props: {
        $totalFlights: define.store(500), // Начинаем с 500 полетов (Senior Pilot)
      },
      use: (props, original) => {
        original(props); // Выполняем базовую логику
        // Добавляем логику
        sample({
          clock: props.fly,
          fn: () => console.log('>>> Pre-flight checks complete.'),
        });
      },
    }),
  },

  // Теперь это называется BUILD
  build: ({ context, props }) => {
    sample({
      clock: props.pilot.fly,
      source: props.person.$name,
      fn: (name) => `${name} flies for ${context.companyName}!`,
      target: [props.pilot.$status, context.printer],
    });

    sample({
      clock: props.pilot.$totalFlights,
      source: props.$amountDue,
      fn: (due) => due + context.flyRate,
      target: props.$amountDue,
    });

    return {
      $walletUI: props.$amountDue.map((v) => `$${v}`),
    };
  },
});

// --- Usage ---

const pilotInstance = create(BoeingPilot, {
  context: {
    printer: createEffect((t: string) => console.log(`[TEST]: ${t}`)),
  },
  props: {
    $amountDue: 1000,
    person: {
      $name: createStore('Maverick'),
      employer: 'Top Gun',
    },
  },
});

pilotInstance.pilot.fly();
// Console:
// >>> Pre-flight checks complete.
// [TEST]: Maverick flies for Boeing!

console.log('Balance:', pilotInstance.$amountDue.getState());
// Balance: 1200 (1000 стартовых + 200 за полет)

console.log('Flights:', pilotInstance.pilot.$totalFlights.getState());
// Flights: 501 (500 стартовых + 1)
