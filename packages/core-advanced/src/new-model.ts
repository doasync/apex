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
// 1. Движок Определений (Strict & Precise)
// ============================================================================

type DefStore<T> = { kind: 'store'; default: T };
type DefEvent<T> = { kind: 'event'; _payload?: T };
type DefVal<T> = { kind: 'val'; value: T };
type DefDerived<T> = { kind: 'derived'; _type?: T };
type DefEffect<P, D, F = Error> = { kind: 'effect'; _p?: P; _d?: D; _f?: F };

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

type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };

// ============================================================================
// 2. Система Безопасности
// ============================================================================

type Overlap<A, B> = keyof A & keyof B;

type CollisionDetected<Msg extends string, Fix extends string> = {
  readonly '❌ COLLISION ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;
};

type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : CollisionDetected<
        `⚠️ RETURN ERROR: Key '${Overlap<Result, Existing> & string}' already exists in Props or Units.`,
        `💡FIX: Rename field '${Overlap<Result, Existing> & string}' in your Result.`
      >;

type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : CollisionDetected<
        `⚠️ CONFIG ERROR: Unit name '${Overlap<Props, Units> & string}' collides with a Prop name.`,
        `💡FIX: Rename field '${Overlap<Props, Units> & string}' in your Props or Units.`
      >;

// ============================================================================
// 3. Архитектура Модели
// ============================================================================

type NonNull<T> = T extends null | undefined ? never : T;

export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
}

// Исправленный ModelInstance: корректно обрабатывает Result = void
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

type ImplArgs<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
> = {
  scope: ResolveShape<Props> & {
    [K in keyof Units]: ModelInstance<
      NonNull<Units[K]['_config']['props']>,
      NonNull<Units[K]['_config']['units']>,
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
    ResolveShape<Props> & { [K in keyof Units]: unknown }
  >;
}

export function model<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Model<any, any, any>> = {},
  Result = {},
>(
  config: ModelConfig<Props, Units, Result> & ValidateConfig<Props, Units>,
): Model<Props, Units, Result> {
  return { _config: config } as Model<Props, Units, Result>;
}

// ============================================================================
// 4. Утилиты Путей (The Fix)
// ============================================================================

// Проверяем, является ли тип юнитом Effector. На юнитах мы ДОЛЖНЫ остановить рекурсию путей.
type IsUnit<T> = T extends Store<any> | Event<any> | Effect<any, any, any>
  ? true
  : false;

// Исправленный IsObject: не лезет внутрь функций и юнитов Effector
type IsObject<T> =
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
// 5. Фабрика
// ============================================================================
export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: DeepPartial<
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
  const build = (config: ModelConfig<any, any, any>, o: any) => {
    const scope: any = {};

    // 1. Собираем Props
    if (config.props) {
      for (const key in config.props) {
        const def = config.props[key];
        const val = o?.[key];
        if (val && (val.kind || val.graph)) {
          scope[key] = val;
          continue;
        }
        if (def.kind === 'store') scope[key] = createStore(val ?? def.default);
        else if (def.kind === 'event') scope[key] = createEvent();
        else if (def.kind === 'effect') scope[key] = val ?? createEffect();
        else if (def.kind === 'derived') {
          if (val === undefined)
            throw new Error(`Missing derived injection: ${key}`);
          scope[key] = val;
        } else scope[key] = val ?? def.value;
      }
    }

    // 2. Рекурсивно собираем Units
    if (config.units) {
      for (const key in config.units) {
        // Проверка коллизий: Unit не должен затирать Prop
        if (key in scope) {
          throw new Error(
            `[Factory] Collision: Unit '${key}' overwrites a Prop.`,
          );
        }
        scope[key] = build(config.units[key]._config, o?.[key]);
      }
    }

    // 3. Запускаем реализацию (impl)
    const res = config.impl({ scope });

    // === КРИТИЧЕСКОЕ ИСПРАВЛЕНИЕ: ПРОВЕРКА КОЛЛИЗИЙ РЕЗУЛЬТАТА ===
    if (res && typeof res === 'object') {
      for (const key in res) {
        // Если ключ из возврата impl уже есть в scope (как prop или unit) - ВЗРЫВАЕМСЯ
        if (Object.prototype.hasOwnProperty.call(scope, key)) {
          throw new Error(
            `[Factory] Collision: Result key '${key}' overwrites Scope.`,
          );
        }
      }
    }

    return { ...scope, ...res };
  };

  return build(modelDef._config, overrides as any) as any;
}

// ============================================================================
// 6. ПРИМЕР: Тот самый Пилот (Полностью рабочий)
// ============================================================================

const Engine = model({
  props: {
    $rpm: define.store(0),
    rev: define.event(),
  },
  impl: ({ scope }) => {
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
    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      source: scope.$fuel,
      fn: (fuel) => `Engine revved! Fuel left: ${fuel}`,
      target: scope.logger,
    });

    return {
      fly: createEvent<void>(),
    };
  },
});

// ТЕПЕРЬ ВСЁ ЗЕЛЕНОЕ:
const plane = create(
  Boeing747,
  override({
    logger: createEffect((msg: string) => console.log(msg)),
    $fuel: createStore(5000),
    'leftEngine.$rpm': createStore(900), // <== ОШИБКИ БОЛЬШЕ НЕТ
    'rightEngine.$rpm': createStore(1200),
  }),
);

plane.leftEngine.rev();
// В консоли будет лог от logger инжектированного через override.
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
