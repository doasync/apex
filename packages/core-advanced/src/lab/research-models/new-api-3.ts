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
// Мы делаем ключи, которые выглядят как текст, чтобы IDE показывала их в тултипе.
// Тип 'never' гарантирует, что ты никогда не сможешь вернуть такой объект случайно.
type Reject<Reason extends string, Keys, Action extends string> = {
  readonly '❌ ERROR': Reason;
  readonly '⚠️ DUPLICATE KEYS': Keys;
  readonly '💡 SOLUTION': Action;
  readonly __LOCK__: never; // Блокирует присваивание
};

// Проверяет Result vs Existing (Props + Traits)
type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : Reject<
        'Return object contains keys that already exist in Props or Traits.',
        Overlap<Result, Existing>,
        'Rename these fields in your return statement. All names must be unique.'
      >;

// Проверяет Props vs Traits (в конфиге)
type ValidateConfig<Props, Traits> =
  Overlap<Props, Traits> extends never
    ? unknown
    : Reject<
        'Trait names collide with defined Props.',
        Overlap<Props, Traits>,
        'Rename the Trait key or the Prop key in your configuration.'
      >;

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

  // ВАЖНО: Если есть ошибка, TS заменит ожидаемый тип на наш Reject-объект
  main: (
    args: MainArgs<Context, Props, Traits>,
  ) => ValidateResult<
    Result,
    ResolveShape<Props> & { [K in keyof Traits]: any }
  >;
}

// Функция model с валидацией конфига
export function model<
  Context,
  Props extends Record<string, Definition>,
  Traits extends Record<string, Trait<any>>,
  Result,
>(
  // Если здесь коллизия, весь аргумент config подчеркнется красным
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

  // 1. Build Base Props (Proprietary fields)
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

      // Монтируем трейт в корень инстанса (или в неймспейс, как в конфиге)
      // В данном дизайне трейты лежат под своими ключами (namespace)
      baseInstance[key] = instance;

      if (tr.setup) tr.setup(instance);
    }
  }

  // 3. Execute Main
  // В main мы передаем всё слитое воедино
  const result = modelDef.main({ context: ctx, props: baseInstance });

  // 4. Merge Result (Runtime Check: Result vs Everything Else)
  assertNoCollision(baseInstance, result as any, 'Main Result');

  const finalInstance = { ...baseInstance, ...result };

  // Возвращаем чистый инстанс без контекста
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

  // Собственные пропсы (попадут в корень инстанса)
  props: {
    $amountDue: define.store(0),
    lol: define.val('kek'),
  },

  // Трейты (попадут в корень инстанса как 'person' и 'pilot')
  trait: {
    person: personTrait,
    pilot: pilotTrait,
  },

  main: ({ context, props }) => {
    // ВНИМАНИЕ: props здесь уже содержит { $amountDue, person, pilot }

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
    // Раскомментируй строку ниже, чтобы увидеть ошибку TS:
    // return { $amountDue: createStore(0) };
    // Error: Type ... is missing properties ... '{ error: "Name Collision Detected"; duplicates: "$amountDue"; }'

    // Раскомментируй, чтобы проверить коллизию с именем трейта:
    // return { pilot: createStore(0) };

    return {
      // Возвращаем только новые, вычисляемые поля
      $walletUI: props.$amountDue.map((v) => `$${v}`),
      lol: props.$amountDue.map((v) => `$${v}`),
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
    // pilot можно не передавать, там всё дефолтное
  },
});

// --- Usage (Flat API) ---

// 1. Доступ к полям трейтов (напрямую через неймспейсы трейтов в корне)
console.log('Employer:', pilotInstance.person.employer);

// 2. Доступ к собственным пропсам (в корне)
console.log('Start Balance:', pilotInstance.$amountDue.getState());

// 3. Доступ к результату main (в корне)
console.log('UI Wallet:', pilotInstance.$walletUI.getState());

// 4. Действие
pilotInstance.pilot.fly();
// Console: [TEST]: Maverick flies for Boeing!

console.log('New Balance:', pilotInstance.$amountDue.getState());
// 1200
