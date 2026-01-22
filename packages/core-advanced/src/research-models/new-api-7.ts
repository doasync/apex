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

// Хелпер для обнаружения пересечений
type Overlap<A, B> = keyof A & keyof B;

// МЕГА-ТИП ОШИБКИ
// Текст ошибки передается в дженерики (Msg, Fix), чтобы TS печатал их в заголовке ошибки.
type ConfigError<Msg extends string, Fix extends string> = {
  readonly ConfigError: Msg;
  readonly DuplicateKeys: Fix;
  readonly __FORBIDDEN__: never; // Блокирует создание такого объекта
};

// Проверяет Result vs Existing (Props + Traits)
// Используем Template Literal Types для вставки имени ключа в текст ошибки
type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : ConfigError<
        `🚫 COLLISION ERROR: Return object contains key '${Overlap<Result, Existing> & string}' that already exists in Props or Traits. Props key '${Overlap<Result, Existing> & string}' cannot be overwritten.`,
        `🎯 FIX: Rename field '${Overlap<Result, Existing> & string}' in your Result, Props, or Traits. All names must be unique.`
      >;

// Проверяет Props vs Traits (в конфиге)
type ValidateConfig<Props, Traits> =
  Overlap<Props, Traits> extends never
    ? unknown
    : ConfigError<
        `🚫 COLLISION ERROR: Trait name '${Overlap<Props, Traits> & string}' already exists in Props. Prop name '${Overlap<Props, Traits> & string}' collides with Trait name.`,
        `🎯 FIX: Rename field '${Overlap<Props, Traits> & string}' in your Props or Traits. All names must be unique.`
      >;

// ============================================================================
// 3. Модели и Трейты
// ============================================================================

interface Trait<Shape extends Record<string, Definition>> {
  shape: Shape;
  setupFn?: (resolved: ResolveShape<Shape>) => void;
}

export function trait<S extends Record<string, Definition>>(shape: S) {
  const t: Trait<S> = { shape };
  return {
    ...t,
    setup: (fn: (props: ResolveShape<S>) => void) => {
      t.setupFn = fn;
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
  // Сливаем Props и Traits для удобства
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

  // ВАЖНО: Валидация результата
  main: (
    args: MainArgs<Context, Props, Traits>,
  ) => ValidateResult<
    Result,
    ResolveShape<Props> & { [K in keyof Traits]: any }
  >;
}

// Функция model с валидацией конфига (Props vs Traits)
export function model<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
>(
  // Если здесь коллизия, TS покажет нашу CollisionDetected ошибку
  config: ModelConfig<Context, Props, Traits, Result> &
    ValidateConfig<Props, Traits>,
) {
  return config as ModelConfig<Context, Props, Traits, Result>;
}

// --- REDEFINE (Helper для переопределения трейтов) ---

type RedefineConfig<S extends Record<string, Definition>> = {
  trait: Trait<S>;
  // Позволяем переопределить определения (например, поменять дефолтное значение)
  props?: Partial<S>;
  // Позволяем обернуть или заменить логику
  setup?: (
    props: ResolveShape<S>,
    originalSetup: (props: ResolveShape<S>) => void,
  ) => void;
};

export function redefine<S extends Record<string, Definition>>(
  config: RedefineConfig<S>,
): Trait<S> {
  // 1. Мержим старую схему с новыми определениями
  // Это позволяет заменить define.store(0) на define.store(200)
  const newShape = { ...config.trait.shape, ...config.props };

  // 2. Создаем новую функцию setup
  const newSetup = (instance: ResolveShape<S>) => {
    const originalSetup = config.trait.setupFn || (() => {});

    if (config.setup) {
      // Если передали свою логику - вызываем её.
      // Передаем originalSetup вторым аргументом, чтобы юзер сам решил:
      // вызвать старую логику (super.setup()) или полностью её заменить.
      config.setup(instance, originalSetup);
    } else {
      // Если своей логики нет, просто запускаем старую (если она была)
      originalSetup(instance);
    }
  };

  return {
    shape: newShape,
    setupFn: newSetup,
  };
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

// Тип результата: Плоское объединение всех полей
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

  // --- Collision Detector ---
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

  // 2. Build Traits and Merge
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

      baseInstance[key] = instance;

      if (tr.setupFn) tr.setupFn(instance);
    }
  }

  // 3. Execute Main
  const result = modelDef.main({ context: ctx, props: baseInstance });

  // 4. Merge Result (Runtime Check: Result vs Everything Else)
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
}).setup((props) => {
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

  // Собственные пропсы (попадут в корень инстанса)
  props: {
    $amountDue: define.store(0),
    // person: define.store(0), // <--- РАСКОММЕНТИРУЙ, ЧТОБЫ УВИДЕТЬ ОШИБКУ (Config Collision)
  },

  // Трейты (попадут в корень инстанса как 'person' и 'pilot')
  trait: {
    person: personTrait,

    // ИСПОЛЬЗУЕМ REDEFINE
    pilot: redefine({
      trait: pilotTrait,

      // 1. Меняем дефолтное значение стора (было 0, стало 500)
      props: {
        $totalFlights: define.store(500),
      },

      // 2. Расширяем логику
      setup: (props, originalSetup) => {
        // Сначала запускаем "родную" логику трейта (счетчик +1)
        originalSetup(props);

        // Добавляем свою новую логику поверх
        sample({
          clock: props.fly,
          fn: () => console.log('>>> Custom Logic: Check pre-flight systems!'),
        });
      },
    }),
  },

  main: ({ context, props }) => {
    // Логика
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

    // --- TEST COLLISION TYPE CHECK ---

    // 1. Ошибка возврата (дубликат $amountDue)
    // return { $amountDue: createStore(0) };
    /*
      TS Error:
      Type ... is missing the following properties from type 
      'CollisionDetected<"⚠️ RETURN ERROR: Return object contains key '$amountDue' that already exists in Props or Traits...", "...">': 
      "❌ COLLISION ERROR", "💡 FIX", __LOCK__
    */

    return {
      $walletUI: props.$amountDue.map((v) => `$${v}`),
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

// --- Usage ---

pilotInstance.pilot.fly();
// [TEST]: Maverick flies for Boeing!

console.log('Balance:', pilotInstance.$amountDue.getState());
// Balance: 1200
