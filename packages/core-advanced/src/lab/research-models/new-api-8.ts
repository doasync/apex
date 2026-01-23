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
// 1. Движок Определений (Definitions)
// ============================================================================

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

// ============================================================================
// 2. Система Безопасности (Safety System)
// ============================================================================

// Хелпер для обнаружения пересечений
type Overlap<A, B> = keyof A & keyof B;

// Тип ошибки, который TypeScript покажет в тултипе
type ConfigError<Msg extends string, Fix extends string> = {
  readonly '❌ CONFIG ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;
};

// Проверяет Result (из impl) vs Existing (Props + Units)
type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : ConfigError<
        `Return object contains key '${Overlap<Result, Existing> & string}' that already exists in Props or Units.`,
        `Rename field '${Overlap<Result, Existing> & string}' in your Result. Names must be unique.`
      >;

// Проверяет Props vs Units (в конфиге)
type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : ConfigError<
        `Unit name '${Overlap<Props, Units> & string}' collides with a Prop name.`,
        `Rename unit or prop '${Overlap<Props, Units> & string}'. All names must be unique.`
      >;

// ============================================================================
// 3. Архитектура Модели (The Model Architecture)
// ============================================================================

// Интерфейс самой модели (результат функции model)
export interface Model<
  Context,
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Result,
> {
  _config: ModelConfig<Context, Props, Units, Result>;
}

// Тип инстанса модели (то, во что она превращается в рантайме)
// Это объединение: ResolvedProps & ResolvedUnits & Result
export type ModelInstance<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Result,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    Units[K]['_config']['props'],
    Units[K]['_config']['units'],
    ReturnType<Units[K]['_config']['impl']>
  >;
} & Result;

// Аргументы для функции impl
type ImplArgs<
  Context,
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
> = {
  context: Context;
  // Scope содержит пропсы и инстансы детей
  scope: ResolveShape<Props> & {
    [K in keyof Units]: ModelInstance<
      Units[K]['_config']['props'],
      Units[K]['_config']['units'],
      ReturnType<Units[K]['_config']['impl']>
    >;
  };
};

// Конфигурация модели
interface ModelConfig<
  Context,
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any, any>>,
  Result,
> {
  context?: Context; // Context требования (опционально для листьев)
  props?: Props;
  units?: Units;

  // Функция реализации
  impl: (
    args: ImplArgs<Context, Props, Units>,
  ) => // Валидируем результат на коллизии с scope (Props & Units)
  ValidateResult<Result, ResolveShape<Props> & { [K in keyof Units]: any }>;
}

// === MAIN FUNCTION ===

export function model<
  Context = {}, // По умолчанию контекст пустой
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any, any>> = {},
  Result = {},
>(
  // Валидируем конфиг (Props vs Units)
  config: ModelConfig<Context, Props, Units, Result> &
    ValidateConfig<Props, Units>,
): Model<Context, Props, Units, Result> {
  return { _config: config } as any;
}

// ============================================================================
// 4. Утилиты Путей (Path Utilities for Overrides)
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;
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

// Функция для создания плоских оверрайдов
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
// 5. Фабрика (Recursive Factory)
// ============================================================================

export function create<M extends Model<any, any, any, any>>(
  modelDef: M,
  // Вычисляем тип оверрайдов на основе структуры модели
  overrides: DeepPartial<{
    context: M['_config']['context'];
    props: ModelInstance<M['_config']['props'], M['_config']['units'], {}>;
    // ^ Мы используем ModelInstance но без Result, так как Result нельзя оверрайдить,
    // только входные данные (Props и Units recursive)
  }> = {},
): ModelInstance<
  M['_config']['props'],
  M['_config']['units'],
  ReturnType<M['_config']['impl']>
> {
  const config = modelDef._config;
  const ctx = { ...config.context, ...(overrides as any).context };

  // Рекурсивная функция сборки
  const build = (
    currentConfig: ModelConfig<any, any, any, any>,
    currentOverrides: any,
  ) => {
    const scope: any = {};

    // 1. Строим Props
    if (currentConfig.props) {
      for (const key in currentConfig.props) {
        const def = currentConfig.props[key];
        // Ищем инжект в оверрайдах
        const val = currentOverrides?.[key];

        // Инжект готового юнита
        if (val && (val.kind || val.graph)) {
          scope[key] = val;
          continue;
        }

        // Создание по определению
        if (def.kind === 'store') {
          scope[key] = createStore(val ?? def.default);
        } else if (def.kind === 'event') {
          scope[key] = createEvent();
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

    // 2. Строим Units (Дети)
    if (currentConfig.units) {
      for (const key in currentConfig.units) {
        // Runtime Check: Collision Props vs Units
        if (key in scope) {
          throw new Error(
            `[Factory] Collision: Unit '${key}' overwrites a Prop.`,
          );
        }

        const childModel = currentConfig.units[key];
        const childOverrides = currentOverrides?.[key]; // Проваливаемся глубже в оверрайды

        // РЕКУРСИЯ: Создаем инстанс ребенка
        // Важно: мы передаем тот же контекст (ctx), если ребенку он нужен
        // Но childOverrides уже сужены до конкретного поля
        const childInstance = build(childModel._config, childOverrides);

        scope[key] = childInstance;
      }
    }

    // 3. Запускаем impl
    const result = currentConfig.impl({ context: ctx, scope });

    // Runtime Check: Result vs Scope
    for (const key in result) {
      if (key in scope) {
        throw new Error(
          `[Factory] Collision: Result key '${key}' overwrites Scope (Prop or Unit).`,
        );
      }
    }

    // Мержим всё в один объект
    return { ...scope, ...result };
  };

  // Запуск сборки от корня
  return build(config, (overrides as any).props);
}

// ============================================================================
// 6. ПРИМЕРЫ (Test Drive)
// ============================================================================

// --- Пример 1: Простая модель (Лист) ---
const Engine = model({
  props: {
    $rpm: define.store(0),
    rev: define.event<void>(),
  },
  impl: ({ scope }) => {
    sample({
      clock: scope.rev,
      source: scope.$rpm,
      fn: (s) => s + 500,
      target: scope.$rpm,
    });

    // Возвращаем derived состояние
    return {
      $isHighRpm: scope.$rpm.map((r) => r > 3000),
    };
  },
});

// --- Пример 2: Композитная модель (Самолет) ---
const Plane = model({
  context: {
    logger: createEffect((msg: string) => console.log(`[LOG]: ${msg}`)),
  },
  props: {
    $fuel: define.store(100),
  },
  units: {
    leftEngine: Engine, // Вкладываем модель!
    rightEngine: Engine, // Вкладываем модель!
  },
  impl: ({ context, scope }) => {
    // В scope доступны и пропсы ($fuel), и юниты (leftEngine...)

    // Логика взаимодействия
    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      fn: () => 'Engine revved!',
      target: context.logger,
    });

    return {
      // Экспортируем методы для внешнего мира
      fullThrust: define.event<void>(), // (в реальном коде надо привязать логику)
    };
  },
});

// --- Пример 3: Создание с Override ---

// Тут мы используем нашу крутую утилиту override с автокомплитом путей
const myPlane = create(Plane, {
  props: override({
    // Пути работают сквозь вложенные модели!
    $fuel: 50,
    'leftEngine.$rpm': createStore(1000), // Инжект в левый двигатель
    'rightEngine.$rpm': createStore(1200),
  }),
});

// --- Использование ---
myPlane.leftEngine.rev();
// [LOG]: Engine revved!

console.log(myPlane.leftEngine.$rpm.getState());
// 1500 (1000 старт + 500 rev)

console.log(myPlane.leftEngine.$isHighRpm.getState());
// false

// --- Пример 4: Проверка безопасности типов ---

const BrokenModel = model({
  props: {
    data: define.store(1),
  },
  units: {
    // ОШИБКА: Имя юнита 'data' конфликтует с пропом 'data'
    // data: Engine
  },
  impl: ({ scope }) => {
    return {
      // ОШИБКА: Возвращаем ключ 'data', который уже есть в scope
      // data: createStore(2)
    };
  },
});
