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
        ? EventCallable<T> // Fix: EventCallable для вызова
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
// 2. Система Безопасности (Error Messages as Keys)
// ============================================================================

// Хелпер для обнаружения пересечений
type Overlap<A, B> = keyof A & keyof B;

// ТРЮК: Мы создаем объект, где КЛЮЧИ — это сообщения об ошибках.
// TypeScript будет жаловаться, что этих ключей не хватает в твоем объекте.
type ConfigCollisionError<Keys extends string> = {
  [K in `⛔ CONFIG ERROR: Trait '${Keys}' collides with Prop name`]: never;
} & {
  '💡 SOLUTION: Rename the Prop or the Trait in model configuration': never;
};

type ResultCollisionError<Keys extends string> = {
  [K in `⛔ RETURN ERROR: Field '${Keys}' duplicates a Prop or Trait`]: never;
} & {
  "💡 SOLUTION: Rename this field in 'main' return object to be unique": never;
};

// Проверяет Props vs Traits (в конфиге)
type ValidateConfig<Props, Traits> =
  Overlap<Props, Traits> extends never
    ? unknown
    : ConfigCollisionError<Overlap<Props, Traits> & string>;

// Проверяет Result vs Existing (Props + Traits)
type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : ResultCollisionError<Overlap<Result, Existing> & string>;

// ============================================================================
// 3. Модели и Трейты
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

// Тип для аргументов main
type MainArgs<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
> = {
  context: Context;
  // Сливаем всё в один объект props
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

  // ВАЖНО: Если есть коллизия, TS подменит тип Result на ResultCollisionError
  main: (
    args: MainArgs<Context, Props, Traits>,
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
  // Если здесь коллизия, конфиг подчеркнется с ошибкой ConfigCollisionError
  config: ModelConfig<Context, Props, Traits, Result> &
    ValidateConfig<Props, Traits>,
) {
  return config as ModelConfig<Context, Props, Traits, Result>;
}

// ============================================================================
// 4. Factory (Runtime Validation & Merging)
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

// Итоговый тип инстанса: Плоское слияние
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

  // --- Runtime Collision Detector ---
  const assertNoCollision = (
    target: object,
    source: object,
    section: string,
  ) => {
    for (const key in source) {
      if (key in target) {
        throw new Error(
          `[Factory] Name Collision Detected! Key '${key}' from '${section}' already exists in the instance.`,
        );
      }
    }
  };

  // 1. Build Base Props
  const baseInstance = buildShape(modelDef.props, overrides.props as any);

  // 2. Build Traits
  if (modelDef.trait) {
    for (const key in modelDef.trait) {
      // Runtime Check: Props vs Traits
      if (key in baseInstance) {
        throw new Error(
          `[Factory] Trait name '${key}' collides with a prop name.`,
        );
      }

      const tr = modelDef.trait[key];
      const injected = (overrides.props as any)?.[key];
      const instance = buildShape(tr.shape, injected);

      // Монтируем трейт в корень
      baseInstance[key] = instance;

      if (tr.setup) tr.setup(instance);
    }
  }

  // 3. Execute Main
  const result = modelDef.main({ context: ctx, props: baseInstance });

  // 4. Merge Result (Runtime Check)
  assertNoCollision(baseInstance, result as any, 'Main Result');

  const finalInstance = { ...baseInstance, ...result };

  // Возвращаем чистый инстанс
  return finalInstance as Instance<Props, Traits, Result>;
}

// ============================================================================
// 5. Тест-драйв: The Boeing Pilot
// ============================================================================

// --- Setup ---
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

// --- Model Definition ---

const BoeingPilot = model({
  context: {
    printer: showStatusFx,
    companyName: 'Boeing',
    flyRate: 200,
  },

  // Собственные пропсы (в корне)
  props: {
    $amountDue: define.store(0),
  },

  // Трейты (в корне как неймспейсы)
  trait: {
    person: personTrait,
    pilot: pilotTrait,
  },

  main: ({ context, props }) => {
    // 1. Логика статуса и принтера (Fix: используем target array)
    sample({
      clock: props.pilot.fly,
      source: props.person.$name,
      fn: (name) => `${name} flies for ${context.companyName}!`,
      target: [props.pilot.$status, context.printer],
    });

    // 2. Логика зарплаты (Fix: берем rate из замыкания)
    sample({
      clock: props.pilot.$totalFlights,
      source: props.$amountDue,
      fn: (due) => due + context.flyRate,
      target: props.$amountDue,
    });

    // --- ПРОВЕРКА ОШИБОК ТИПОВ ---

    // Раскомментируй для проверки коллизии:
    // return { $amountDue: createStore(0) };

    // В консоли IDE будет написано:
    // Type ... is missing the following properties ...:
    // "⛔ RETURN ERROR: Field '$amountDue' duplicates a Prop or Trait",
    // "💡 SOLUTION: Rename this field in 'main' return object to be unique"

    return {
      $walletUI: props.$amountDue.map((v) => `$${v}`),
      person: define.store(0),
    };
  },
});

// --- Instantiation ---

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

// --- Usage (Flat API) ---

console.log('Employer:', pilotInstance.person.employer);
// "Top Gun"

console.log('Balance:', pilotInstance.$amountDue.getState());
// 1000

pilotInstance.pilot.fly();
// Console: [TEST]: Maverick flies for Boeing!

console.log('New Balance:', pilotInstance.$amountDue.getState());
// 1200
