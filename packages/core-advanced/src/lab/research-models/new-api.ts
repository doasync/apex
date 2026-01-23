import {
  createStore,
  createEvent,
  createEffect,
  Store,
  Event,
  StoreWritable,
  EventCallable,
  sample,
} from 'effector';

// ============================================================================
// 1. Движок Типизации (The Type Engine)
// ============================================================================

// --- DEFINITIONS (Schema) ---

type DefStore<T> = { kind: 'store'; default: T };
type DefEvent<T> = { kind: 'event'; _payload?: T };
type DefVal<T> = { kind: 'val'; value: T };
// NEW: Определение для вычисляемых сторов (только чтение)
type DefDerived<T> = { kind: 'derived'; _type?: T };

// Union всех возможных определений
type Definition = DefStore<any> | DefEvent<any> | DefVal<any> | DefDerived<any>;

// Helper для создания определений (API)
export const define = {
  // Создает обычный стор (можно писать)
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),

  // Создает слот под ивент
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),

  // Создает простое значение (константу)
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),

  // NEW: Создает слот под вычисляемый стор.
  // Требует обязательного инжекта при создании, так как нет дефолтного значения.
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),
};

// --- RESOLVERS (Превращаем схемы в Effector-юниты) ---

// Магия 1: Превращаем Definition в реальный тип
type ResolveUnit<D> =
  D extends DefStore<infer T>
    ? StoreWritable<T> // Обычные сторы всегда Writable
    : D extends DefDerived<infer T>
      ? Store<T> // Derived могут быть любыми Store (в т.ч. read-only)
      : D extends DefEvent<infer T>
        ? EventCallable<T>
        : D extends DefVal<infer T>
          ? T
          : D;

// Магия 2: Проходимся по объекту схемы и резолвим каждое поле
type ResolveShape<S> = {
  [K in keyof S]: ResolveUnit<S[K]>;
};

// --- INJECTORS (Типы для overrides при создании) ---

// Магия 3: Что можно подать на вход при создании инстанса?
type Injectable<D> =
  // В обычный стор можно писать, поэтому требуем StoreWritable или значение
  D extends DefStore<infer T>
    ? T | StoreWritable<T>
    : // В derived стор писать нельзя (обычно), поэтому принимаем любой Store
      D extends DefDerived<infer T>
      ? Store<T>
      : D extends DefEvent<infer T>
        ? Event<T>
        : D extends DefVal<infer T>
          ? T
          : never;

type ResolveOverrides<S> = {
  [K in keyof S]?: Injectable<S[K]>;
};

// ============================================================================
// 2. Типизация Трейтов и Моделей
// ============================================================================

// --- TRAIT SYSTEM ---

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

// --- MODEL SYSTEM ---

// Вычисляем итоговые пропсы модели (Свои пропсы + Пропсы трейтов)
type ModelProps<
  P extends Record<string, Definition>,
  Tr extends Record<string, Trait<any>>,
> = ResolveShape<P> & {
  [K in keyof Tr]: ResolveShape<Tr[K]['shape']>;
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
  main: (args: {
    context: Context;
    props: ModelProps<Props, Traits>;
  }) => Result;
}

export function model<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
>(config: ModelConfig<Context, Props, Traits, Result>) {
  return config;
}

// ============================================================================
// 3. Factory (Сборка с поддержкой типов)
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

  // Runtime фабрика юнитов
  const createUnit = (def: any, inject: any, keyName: string) => {
    // 1. Если передали готовый юнит Effector'а (через override)
    if (inject && (inject.kind || inject.graph)) return inject;

    // 2. Создаем Store (обычный)
    if (def.kind === 'store') {
      return createStore(inject ?? def.default);
    }

    // 3. Создаем Derived Store (заглушка)
    // Мы не можем создать "дефолтный" derived стор, так как у него нет значения.
    // Пользователь ОБЯЗАН передать его через overrides.
    if (def.kind === 'derived') {
      throw new Error(
        `Missing injection for derived unit: "${keyName}". Derived units must be injected via 'props' overrides.`,
      );
    }

    // 4. Создаем Event
    if (def.kind === 'event') {
      return createEvent();
    }

    // 5. Просто значение
    return inject ?? def.value;
  };

  const buildShape = (shape: any, injects: any = {}) => {
    const acc: any = {};
    for (const key in shape) {
      acc[key] = createUnit(shape[key], injects[key], key);
    }
    return acc;
  };

  // 1. Свои пропсы
  const mainProps = buildShape(modelDef.props, overrides.props as any);

  // 2. Пропсы трейтов
  const traitProps: any = {};
  if (modelDef.trait) {
    for (const key in modelDef.trait) {
      const tr = modelDef.trait[key];
      const injected = (overrides.props as any)?.[key];
      const instance = buildShape(tr.shape, injected);

      traitProps[key] = instance;
      if (tr.setup) tr.setup(instance);
    }
  }

  const allProps = { ...mainProps, ...traitProps };

  const result = modelDef.main({ context: ctx, props: allProps });

  return {
    result,
    props: allProps as ModelProps<Props, Traits>,
    context: ctx,
  };
}

// ============================================================================
// 4. Тест-драйв (Проверка типов)
// ============================================================================

const loggerFx = createEffect((msg: string) => console.log(msg));

// 1. TRAIT
const namedTrait = trait({
  $name: define.store('Anonymous'),
  rename: define.event<string>(),
}).use(({ $name, rename }) => {
  // $name is Writable, so it works as target
  sample({ clock: rename, target: $name });
});

// 2. MODEL
const UserCard = model({
  context: {
    api: { log: loggerFx },
  },
  props: {
    $age: define.store(18),
    // Пример использования Derived: мы ожидаем, что нам снаружи передадут
    // какой-то стор, который зависит от чего-то, и мы будем его только читать.
    $serverStatus: define.derived<string>(),
  },
  trait: {
    meta: namedTrait,
  },
  main: ({ context, props }) => {
    // props.$age -> StoreWritable<number>
    // props.$serverStatus -> Store<string> (Read-only)

    sample({
      clock: props.meta.$name,
      fn: (name) => `Name changed to ${name}`,
      target: context.api.log,
    });

    // Мы можем читать derived, но не писать в него
    sample({
      clock: props.$serverStatus,
      target: context.api.log,
    });

    return {
      $fullName: props.meta.$name,
      isAdult: props.$age.map((a) => a >= 18),
    };
  },
});

// 3. CREATE INSTANCE
// Создаем внешний "грязный" стор для примера derived
const $masterStatus = createStore('ONLINE');
const $readOnlyStatus = $masterStatus.map((s) => `Server is ${s}`);

const user = create(UserCard, {
  props: {
    $age: 21,

    // ОБЯЗАТЕЛЬНО инжектим derived, иначе будет ошибка в runtime
    // Здесь мы можем передать ЛЮБОЙ Store (даже map)
    $serverStatus: $readOnlyStatus,

    meta: {
      // Здесь мы можем передать только StoreWritable или значение.
      // Если передать $readOnlyStatus сюда, TS выдаст ошибку!
      $name: createStore('Johny'),
    },
  },
});

// 4. CONSUME
// user.props.$serverStatus // Store<string>
// user.props.meta.rename('Jack')

// -----------------------------------------------------------------------

// --- 1. Эффекты (Внешний мир) ---
const showStatusFx = createEffect(async (lines: string) => {
  console.log(`[SYSTEM]: ${lines}`);
});

// --- 2. Трейты (Reusable Parts) ---

const personTrait = trait({
  // StoreWritable<string>
  $name: define.store('No Name'),
  // Просто значение (string)
  employer: define.val('Unknown Inc.'),
});

const pilotTrait = trait({
  $status: define.store('On the ground'),
  $totalFlights: define.store(0),
  fly: define.event<void>(),
  land: define.event<void>(),
}).use((props) => {
  // Логика внутри трейта
  // props.$totalFlights - это StoreWritable, поэтому target работает
  sample({
    source: props.$totalFlights,
    clock: props.fly,
    fn: (n) => n + 1,
    target: props.$totalFlights,
  });
});

// --- 3. Модель (Assembly) ---

const BoeingPilot = model({
  // Зависимости и конфигурация
  context: {
    printer: showStatusFx,
    companyName: 'Boeing', // Хардкодим или передаем при создании
    flyRate: 200,
  },

  // Собственное состояние модели (не трейтов)
  props: {
    // Пример: у модели есть свой "кошелек", которого нет в трейтах
    $amountDue: define.store(0),
  },

  // Подключаем трейты
  trait: {
    pilot: pilotTrait,
    person: personTrait,
  },

  // Сборка логики
  main: ({ context, props }) => {
    // --- СЦЕНАРИЙ 1: ВЗЛЕТ (FLY) ---
    sample({
      clock: props.pilot.fly,
      source: props.person.$name,
      fn: (name) => `${name} took off in a ${context.companyName}!`,
      target: [props.pilot.$status, context.printer],
    });

    // --- СЦЕНАРИЙ 2: ПОСАДКА (LAND) ---
    // 2.1. Меняем статус и логируем
    sample({
      clock: props.pilot.land,
      source: props.person.$name,
      fn: (name) => `${name} landed safely.`,
      target: [props.pilot.$status, context.printer],
    });

    // 2.2. ПЛАТИМ ДЕНЬГИ (только при посадке)
    sample({
      clock: props.pilot.land, // <--- ТРИГГЕР ТЕПЕРЬ ЗДЕСЬ
      source: props.$amountDue,
      fn: (due) => due + context.flyRate,
      target: props.$amountDue,
    });

    return {
      // Вернул как ты просил, без алиасов
      $amountDue: props.$amountDue,
      $status: props.pilot.$status,
    };
  },
});

// --- 4. Инстанцирование (The Real World) ---

// Создаем "грязный" стор для теста защиты типов
const $readOnlyStore = createStore('Hackerman').map((name) => `Mr. ${name}`);

const pilotInstance = create(BoeingPilot, {
  context: {
    // Можем подменить принтер на тестовый
    printer: createEffect((t: string) => console.warn(`[TEST]: ${t}`)),
  },
  props: {
    // Инжектим свои пропсы
    $amountDue: 1000, // Начальный бонус

    // Инжектим пропсы трейта 'person'
    person: {
      // $name: $readOnlyStore, // <--- ОШИБКА TS: Argument of type 'Store<string>' is not assignable to 'StoreWritable<string>'
      $name: createStore('Maverick'), // А так можно, это Writable
      employer: 'Top Gun Academy', // Переопределяем значение
    },

    // Инжектим пропсы трейта 'pilot'
    pilot: {
      $totalFlights: 5, // Опытный пилот
    },
  },
});

// --- 5. Использование ---

// Доступ к полям
console.log(pilotInstance.props.person.employer);
// "Top Gun Academy"

// 1. ВЗЛЕТ
pilotInstance.props.pilot.fly();
// Status: "Maverick took off..."
// Money: 0 (Пока не заплатили)

// ... полет нормальный ...

// 2. ПОСАДКА
pilotInstance.props.pilot.land();
// Status: "Maverick landed safely."
// Money: 200 (Дзынь!)

console.log(pilotInstance.result.$amountDue.getState());
// 1200 (1000 старта + 200 за полет)

console.log(pilotInstance.result.$status.getState());
// Статус
