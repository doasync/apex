import {
  createStore,
  createEvent,
  createEffect,
  Store,
  Event,
  EventCallable,
  StoreWritable,
  sample,
  Effect,
} from 'effector';

// ============================================================================
// 1. Движок Определений (Definitions)
// ============================================================================

type DefStore<T> = { kind: 'store'; default: T };
type DefEvent<T> = { kind: 'event'; _payload?: T };
type DefVal<T> = { kind: 'val'; value: T };
type DefDerived<T> = { kind: 'derived'; _type?: T };
type DefEffect<Params, Done, Fail = Error> = {
  kind: 'effect';
  _p?: Params;
  _d?: Done;
  _f?: Fail;
};

type Definition =
  | DefStore<unknown>
  | DefEvent<unknown>
  | DefVal<unknown>
  | DefDerived<unknown>
  | DefEffect<unknown, unknown, unknown>;

export const define = {
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),
  effect: <P, D, F = Error>(): DefEffect<P, D, F> => ({ kind: 'effect' }),
};

// --- RESOLVERS ---

type ResolveUnit<D> =
  D extends DefStore<infer T>
    ? StoreWritable<T>
    : D extends DefDerived<infer T>
      ? Store<T>
      : D extends DefEvent<infer T>
        ? EventCallable<T>
        : D extends DefEffect<infer P, infer D, infer F>
          ? Effect<P, D, F>
          : D extends DefVal<infer T>
            ? T
            : D;

type ResolveShape<S> = {
  [K in keyof S]: ResolveUnit<S[K]>;
};

// ============================================================================
// 2. Система Безопасности (Safety System)
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type ConfigError<Msg extends string, Fix extends string> = {
  readonly ConfigError: Msg;
  readonly DuplicateKeys: Fix;
  readonly __FORBIDDEN__: never;
};

type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : ConfigError<
        `🚫 COLLISION ERROR: Return object contains key '${Overlap<Result, Existing> & string}' that already exists in Props or Units.`,
        `🎯 FIX: Rename field '${Overlap<Result, Existing> & string}' in your Result. Names must be unique.`
      >;

type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : ConfigError<
        `🚫 COLLISION ERROR: Unit name '${Overlap<Props, Units> & string}' collides with a Prop name.`,
        `🎯 FIX: Rename unit or prop '${Overlap<Props, Units> & string}'. All names must be unique.`
      >;

// ============================================================================
// 3. Архитектура Модели (The Clean Architecture)
// ============================================================================

// Хелпер: отсекаем null и undefined (Критически важно для рекурсии!)
type NonNull<T> = T extends null | undefined ? never : T;

export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
}

// Тип инстанса: Props + Units + Result (Плоский объект)
// ИСПРАВЛЕНИЕ: Используем NonNull при доступе к _config, иначе типы схлопываются в never
export type ModelInstance<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    NonNull<Units[K]['_config']['props']>, // <--- FIX
    NonNull<Units[K]['_config']['units']>, // <--- FIX
    ReturnType<Units[K]['_config']['impl']>
  >;
} & Result;

// Аргументы для функции impl
type ImplArgs<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
> = {
  // ИСПРАВЛЕНИЕ: Используем NonNull здесь тоже
  scope: ResolveShape<Props> & {
    [K in keyof Units]: ModelInstance<
      NonNull<Units[K]['_config']['props']>, // <--- FIX
      NonNull<Units[K]['_config']['units']>, // <--- FIX
      ReturnType<Units[K]['_config']['impl']>
    >;
  };
};

interface ModelConfig<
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
    ResolveShape<Props> & { [K in keyof Units]: any }
  >;
}

// === MAIN FUNCTION ===

export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any>> = {},
  Result = {},
>(
  config: ModelConfig<Props, Units, Result> & ValidateConfig<Props, Units>,
): Model<Props, Units, Result> {
  return { _config: config } as any;
}

// ============================================================================
// 4. Утилиты Путей (Path Utilities)
// ============================================================================

type IsObject<T> =
  T extends Record<string, any> ? (T extends Function ? false : true) : false;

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

type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};
type PathOverrides<T> = { [P in Path<T>]?: PathValue<T, P> };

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
// 5. Фабрика (Recursive)
// ============================================================================

export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: DeepPartial<
    // ИСПРАВЛЕНИЕ: Используем NonNull и здесь для вывода типа оверрайдов
    ModelInstance<
      NonNull<M['_config']['props']>,
      NonNull<M['_config']['units']>,
      {}
    >
  > = {},
): ModelInstance<
  NonNull<M['_config']['props']>,
  NonNull<M['_config']['units']>,
  ReturnType<M['_config']['impl']>
> {
  const config = modelDef._config;

  const build = (
    currentConfig: ModelConfig<any, any, any>,
    currentOverrides: any,
  ) => {
    const scope: any = {};

    // 1. Строим Props
    if (currentConfig.props) {
      for (const key in currentConfig.props) {
        const def = currentConfig.props[key];
        const val = currentOverrides?.[key];

        if (val && (val.kind || val.graph)) {
          scope[key] = val;
          continue;
        }

        if (def.kind === 'store') {
          scope[key] = createStore(val ?? def.default);
        } else if (def.kind === 'event') {
          scope[key] = createEvent();
        } else if (def.kind === 'effect') {
          scope[key] = val ?? createEffect();
        } else if (def.kind === 'derived') {
          if (val === undefined)
            throw new Error(
              `[Factory] Derived unit '${key}' missing injection.`,
            );
          scope[key] = val;
        } else {
          scope[key] = val ?? def.value;
        }
      }
    }

    // 2. Строим Units
    if (currentConfig.units) {
      for (const key in currentConfig.units) {
        if (key in scope)
          throw new Error(
            `[Factory] Collision: Unit '${key}' overwrites a Prop.`,
          );

        const childModel = currentConfig.units[key];
        const childOverrides = currentOverrides?.[key];

        scope[key] = build(childModel._config, childOverrides);
      }
    }

    // 3. Запускаем impl
    const result = currentConfig.impl({ scope });

    for (const key in result) {
      if (key in scope)
        throw new Error(
          `[Factory] Collision: Result key '${key}' overwrites Scope.`,
        );
    }

    return { ...scope, ...result };
  };

  return build(config, overrides);
}

// ============================================================================
// 6. ПРИМЕР: Тот самый Пилот (Working)
// ============================================================================

const Engine = model({
  props: {
    $rpm: define.store(0),
    rev: define.event(),
  },
  impl: ({ scope }) => {
    // scope.$rpm корректно резолвится как StoreWritable<number>
    sample({
      clock: scope.rev,
      source: scope.$rpm,
      fn: (s) => s + 500,
      target: scope.$rpm,
    });
  },
});

const Boeing747 = model({
  props: {
    logger: define.effect<string, void>(),
    companyName: define.val('Boeing'),
    $fuel: define.store(100),
  },

  units: {
    leftEngine: Engine,
    rightEngine: Engine,
  },

  impl: ({ scope }) => {
    // ТЕПЕРЬ ОШИБКИ НЕТ
    // TS знает, что scope.leftEngine - это полноценный инстанс

    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      fn: () =>
        `Engine revved! Fuel: ${scope.$fuel.getState()} | Company: ${scope.companyName}`,
      target: scope.logger,
    });

    return {
      fly: define.event<void>(),
    };
  },
});

const plane = create(
  Boeing747,
  override({
    logger: createEffect((msg: string) => console.log(`[SYSTEM]: ${msg}`)),
    companyName: 'Airbus',
    $fuel: createStore(5000),
    'leftEngine.$rpm': createStore(900),
  }),
);

plane.leftEngine.rev();
// [SYSTEM]: Engine revved! Fuel: 5000 | Company: Airbus

// ============================================================================
// TEST 1: The Basics (Primitives & Logic)
// Проверяем: store, event, val, impl, result
// ============================================================================
console.group('TEST 1: Basics');

const Counter = model({
  props: {
    $count: define.store(0),
    step: define.val(1), // Конфигурация
    inc: define.event(),
  },
  impl: ({ scope }) => {
    // Простая логика
    sample({
      clock: scope.inc,
      source: scope.$count,
      fn: (count) => count + scope.step,
      target: scope.$count,
    });

    return {
      // Возвращаем вычисляемое состояние (Result)
      $double: scope.$count.map((c) => c * 2),
    };
  },
});

const counter = create(
  Counter,
  override({
    $count: createStore(10), // Override start value
    step: 5, // Override config
  }),
);

counter.inc();
console.log('Count (15):', counter.$count.getState());
console.log('Double (30):', counter.$double.getState());

console.groupEnd();

// ============================================================================
// TEST 2: Fractal Architecture (Nesting Models)
// Проверяем: units, deep access, scope merging
// ============================================================================
console.group('TEST 2: Fractals');

const Pixel = model({
  props: {
    $color: define.store('#000'),
    setColor: define.event<string>(),
  },
  impl: ({ scope }) => {
    sample({ clock: scope.setColor, target: scope.$color });
  },
});

const Screen = model({
  props: {
    resolution: define.val('4k'),
  },
  units: {
    topLeft: Pixel,
    topRight: Pixel,
    // Можно вкладывать сколько угодно глубоко...
  },
  impl: ({ scope }) => {
    // Массовое управление
    const clearAll = createEvent();

    sample({
      clock: clearAll,
      fn: () => '#FFF',
      target: [scope.topLeft.$color, scope.topRight.$color],
    });

    return { clearAll };
  },
});

const myScreen = create(Screen);

myScreen.topLeft.setColor('#F00'); // Управляем под-юнитом
console.log('TopLeft Color (#F00):', myScreen.topLeft.$color.getState());

myScreen.clearAll(); // Управляем через корень
console.log('TopLeft Clear (#FFF):', myScreen.topLeft.$color.getState());

console.groupEnd();

// ============================================================================
// TEST 3: Dependency Injection (Effects & API)
// Проверяем: define.effect, injection, mocking
// ============================================================================
console.group('TEST 3: DI');

const UserFetcher = model({
  props: {
    // Объявляем интерфейс зависимости
    fetchUserFx: define.effect<number, { name: string }>(),
    $user: define.store('Guest'),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.fetchUserFx.doneData,
      fn: (data) => data.name,
      target: scope.$user,
    });
  },
});

// Реализация API
const realApiFx = createEffect(async (id: number) => ({ name: `User ${id}` }));

const userModel = create(
  UserFetcher,
  override({
    // Инжектим реализацию
    fetchUserFx: realApiFx,
  }),
);

// Или мокаем для тестов
const mockModel = create(
  UserFetcher,
  override({
    fetchUserFx: createEffect(async (id: number) => ({ name: 'Mock User' })),
  }),
);

mockModel.fetchUserFx(1);
// Ждем резолва эффекта (в реальном тесте нужен await/allSettled)
setTimeout(() => {
  console.log('User (Mock User):', mockModel.$user.getState());
}, 100);

console.groupEnd();

// ============================================================================
// TEST 4: The Safety System (Compile-time Errors)
// Проверяем: ConfigError, ValidateConfig, ValidateResult
// ============================================================================

// --- CASE A: Prop vs Unit Collision ---
/* Раскомментируй, чтобы увидеть ошибку TS:
const CollisionModel = model({
  props: {
    data: define.store(0)
  },
  units: {
    data: Pixel // ❌ CONFIG ERROR: Unit name 'data' collides with a Prop name.
  },
  impl: ({ scope }) => ({})
});
*/

// --- CASE B: Result vs Scope Collision ---
/* Раскомментируй, чтобы увидеть ошибку TS:
const BadResultModel = model({
  props: {
    $val: define.store(0)
  },
  impl: ({ scope }) => {
    return {
      $val: createStore(1) // ❌ RETURN ERROR: Key '$val' already exists...
    }
  }
});
*/

// ============================================================================
// TEST 5: Derived Stores (Mandatory Injection)
// Проверяем: define.derived, runtime error if missing
// ============================================================================
console.group('TEST 5: Derived');

const Viewer = model({
  props: {
    // Мы ожидаем стор, который кто-то вычислит за нас.
    // У него нет дефолтного значения.
    $serverStatus: define.derived<string>(),
  },
  impl: ({ scope }) => {
    // Мы можем читать его
    return {
      $statusLabel: scope.$serverStatus.map((s) => `Status: ${s}`),
    };
  },
});

const $source = createStore('ONLINE');

// 1. Успешное создание
const viewer = create(
  Viewer,
  override({
    $serverStatus: $source, // Инжект обязателен!
  }),
);
console.log('Status Label:', viewer.$statusLabel.getState());

// 2. Ошибка рантайма (если забыли)
try {
  create(Viewer, {});
} catch (e: any) {
  console.log('Expected Error:', e.message);
  // [Factory] Derived unit '$serverStatus' missing injection.
}

console.groupEnd();

// ============================================================================
// TEST 6: Advanced Overrides (Path Utils)
// Проверяем: override(), deep partial update, createStore replacement
// ============================================================================
console.group('TEST 6: Overrides');

const EngineX = model({
  props: { $rpm: define.store(0) },
  impl: () => ({}),
});

const Plane = model({
  props: { id: define.val('Generic') },
  units: {
    left: Engine,
    right: Engine,
  },
  impl: () => ({}),
});

// Тут мы заменяем внутренние части самолета хирургической точностью
const modifiedPlane = create(
  Plane,
  override({
    // Меняем проп в корне
    id: 'Boeing 777',

    // Меняем дефолтное значение стора глубоко внутри
    'left.$rpm': createStore(5000),

    // Значение справа оставляем дефолтным (0)
  }),
);

console.log('Plane ID:', modifiedPlane.id);
console.log('Left Engine:', modifiedPlane.left.$rpm.getState());
console.log('Right Engine:', modifiedPlane.right.$rpm.getState());

console.groupEnd();
