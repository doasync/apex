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
// 1. Движок Типизации (The Type Engine)
// ============================================================================

// --- DEFINITIONS (Schema) ---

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
        ? EventCallable<T> // Fixed: EventCallable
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

// MAGIC: Проверка на коллизии ключей
type CheckCollisions<P, T> = keyof P & keyof T extends never
  ? unknown
  : { error: 'Name Collision Detected'; duplicates: keyof P & keyof T };

// Итоговый тип инстанса (Плоский объект)
type InstanceType<
  P extends Record<string, Definition>,
  Tr extends Record<string, Trait<any>>,
  Result,
> = ResolveShape<P> & {
  [K in keyof Tr]: ResolveShape<Tr[K]['shape']>;
} & Result;

// Пропсы, которые приходят в main (внутренняя кухня)
type InternalMainProps<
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
  // Запрещаем пересечение имен на уровне типов
  trait?: Traits & CheckCollisions<Props, Traits>;

  main: (args: {
    context: Context;
    // В main мы все еще получаем разделение, или уже слитое?
    // Для удобства внутри main пусть будет слитое, как и просили
    props: InternalMainProps<Props, Traits>;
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
// 3. Factory (Runtime Engine)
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

  // --- Runtime Unit Factory ---
  const createUnit = (def: any, inject: any, keyName: string) => {
    if (inject && (inject.kind || inject.graph)) return inject;
    if (def.kind === 'store') return createStore(inject ?? def.default);
    if (def.kind === 'derived') {
      throw new Error(
        `[EffectorModel] Missing injection for derived unit: "${keyName}".`,
      );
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

  // 1. Создаем собственные Props
  const mainProps = buildShape(modelDef.props, overrides.props as any);

  // 2. Создаем Traits
  const traitProps: any = {};
  if (modelDef.trait) {
    // RUNTIME COLLISION CHECK
    const propKeys = Object.keys(mainProps);
    const traitKeys = Object.keys(modelDef.trait);
    const duplicates = propKeys.filter((k) => traitKeys.includes(k));

    if (duplicates.length > 0) {
      throw new Error(
        `[EffectorModel] Naming collision detected! Keys "${duplicates.join(', ')}" exist in both 'props' and 'trait'.`,
      );
    }

    for (const key in modelDef.trait) {
      const tr = modelDef.trait[key];
      const injected = (overrides.props as any)?.[key];
      const instance = buildShape(tr.shape, injected);

      traitProps[key] = instance;
      if (tr.setup) tr.setup(instance);
    }
  }

  // 3. Сливаем всё в один объект для передачи в main
  const allProps = { ...mainProps, ...traitProps };

  // 4. Запускаем main
  const result = modelDef.main({ context: ctx, props: allProps });

  // 5. Возвращаем ПЛОСКИЙ объект
  // Приоритет: Result > Props/Traits
  // Context НЕ возвращаем.
  return {
    ...allProps,
    ...result,
  } as InstanceType<Props, Traits, Result>;
}

// ============================================================================
// 4. ТЕСТ-ДРАЙВ №1: Простая проверка типов
// ============================================================================

const loggerFx = createEffect((msg: string) => console.log(`[LOG]: ${msg}`));

const namedTrait = trait({
  $name: define.store('Anonymous'),
  rename: define.event<string>(),
}).use(({ $name, rename }) => {
  sample({ clock: rename, target: $name });
});

const UserCard = model({
  context: { api: { log: loggerFx } },
  props: {
    $age: define.store(18),
  },
  trait: {
    meta: namedTrait,
    // $age: namedTrait // <-- Если раскомментировать, TS выдаст ошибку коллизии!
  },
  main: ({ context, props }) => {
    sample({
      clock: props.meta.$name,
      fn: (n) => `User is now ${n}`,
      target: context.api.log,
    });
    return {
      // Экспортируем вычисляемое значение
      $isAdult: props.$age.map((a) => a >= 18),
    };
  },
});

const userInstance = create(UserCard);

// ПРОВЕРКА ПЛОСКОГО API:
// userInstance.$age.getState();      // Доступ к Prop напрямую
// userInstance.meta.rename('Johny'); // Доступ к Trait напрямую
// userInstance.$isAdult.getState();  // Доступ к Result напрямую
// userInstance.context               // ОШИБКА TS: Property 'context' does not exist

// ============================================================================
// 5. ТЕСТ-ДРАЙВ №2: THE BOEING PILOT (Fixed)
// ============================================================================

// --- Setup ---
const showStatusFx = createEffect(async (lines: string) => {
  console.log(`[SYSTEM]: ${lines}`);
});

// --- Traits ---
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

// --- Model ---
const BoeingPilot = model({
  context: {
    printer: showStatusFx,
    companyName: 'Boeing',
    flyRate: 200,
  },

  props: {
    $amountDue: define.store(0),
    pilot: define.store(0),
  },
  trait: {
    pilot: pilotTrait,
    person: personTrait,
  },

  main: ({ context, props }) => {
    // 1. Логика статуса и принтера (FIXED: clock is fly)
    sample({
      clock: props.pilot.fly,
      source: props.person.$name,
      fn: (name) => `${name} flies for ${context.companyName}!`,
      target: [props.pilot.$status, context.printer],
    });

    // 2. Логика зарплаты (FIXED: source is store, rate from closure)
    sample({
      clock: props.pilot.$totalFlights,
      source: props.$amountDue,
      fn: (due) => due + context.flyRate,
      target: props.$amountDue,
    });

    return {
      // Можем вернуть алиасы, если хотим красивый API
      $wallet: props.$amountDue,
      pilot: props.$amountDue,
    };
  },
});

// --- Instantiation ---

const pilotInstance = create(BoeingPilot, {
  // Context подменяем при желании (но наружу он не выйдет)
  context: {
    printer: createEffect((t: string) => console.log(`[TEST]: ${t}`)),
  },
  props: {
    $amountDue: 1000,
    person: {
      $name: createStore('Maverick'),
      employer: 'Top Gun Academy',
    },
    pilot: {
      $totalFlights: 5,
    },
  },
});

// --- Usage (Flat API) ---

// 1. Прямой доступ к пропсам трейтов
console.log(`Employer: ${pilotInstance.person.employer}`);
// > Employer: Top Gun Academy

// 2. Прямой доступ к собственным пропсам
console.log(`Initial Balance: ${pilotInstance.$amountDue.getState()}`);
// > Initial Balance: 1000

// 3. Вызов метода (теперь это Function, ошибки нет)
pilotInstance.pilot.fly();
// > [TEST]: Maverick flies for Boeing!

// 4. Проверка результата
console.log(`New Balance: ${pilotInstance.$wallet.getState()}`);
// > New Balance: 1200
