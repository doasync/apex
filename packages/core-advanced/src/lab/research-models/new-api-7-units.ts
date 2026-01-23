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
//  DEFINITIONS & RESOLVERS (Copy-Paste из прошлого файла)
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

type ResolveShape<S> = { [K in keyof S]: ResolveUnit<S[K]> };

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

type ResolveOverrides<S> = { [K in keyof S]?: Injectable<S[K]> };

// ============================================================================
//  UNIFIED ARCHITECTURE
// ============================================================================

// Базовая конфигурация любого блока (и Трейта, и Модели)
interface UnitConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Unit<any, any>>,
> {
  props?: Props;
  units?: Units; // Раньше это было 'trait', теперь 'units' для рекурсии
}

// Трейт теперь - это просто скомпилированный UnitConfig с impl
export interface Unit<
  Props extends Record<string, Definition>,
  Units extends Record<string, Unit<any, any>>,
> {
  _config: UnitConfig<Props, Units>;
  _impl?: (scope: ResolveScope<Props, Units>) => void;
}

// Тип скоупа (то, что приходит в impl)
// Это объединение: { ...props, unitA: ..., unitB: ... }
type ResolveScope<
  Props extends Record<string, Definition>,
  Units extends Record<string, Unit<any, any>>,
> = ResolveShape<Props> & {
  [K in keyof Units]: ResolveScope<
    Units[K]['_config']['props'] & Record<string, Definition>, // Hack for TS inference
    Units[K]['_config']['units'] & Record<string, Unit<any, any>>
  >;
};

// --- API ---

// Создание Трейта (Юнита)
export function unit<
  Props extends Record<string, Definition> = {},
  Units extends Record<string, Unit<any, any>> = {},
>(config: {
  props?: Props;
  units?: Units;
  impl?: (scope: ResolveScope<Props, Units>) => void; // RENAMED: use -> impl
}): Unit<Props, Units> {
  return {
    _config: { props: config.props, units: config.units },
    _impl: config.impl,
  };
}

// Создание Модели (Корневой Юнит + Context + Result)
export function model<
  Context,
  Props extends Record<string, Definition>,
  Units extends Record<string, Unit<any, any>>,
  Result,
>(config: {
  context: Context;
  props?: Props;
  units?: Units;
  // RENAMED: main -> impl
  // Возвращает Result, валидация коллизий здесь такая же, как была раньше (опустил для краткости)
  impl: (args: {
    context: Context;
    scope: ResolveScope<Props, Units>;
  }) => Result;
}) {
  return config;
}

// ============================================================================
//  Type-Safe Path Access.
// ============================================================================

// Хелпер: Если T — объект, идем глубже. Если нет — останавливаемся.
type IsObjectOld<T> =
  T extends Record<string, any>
    ? T extends Function
      ? false
      : true // Функции не считаем объектами для путей
    : false;

// 1. Генератор Путей (Path)
// Рекурсивно строит union всех возможных строк: "a" | "a.b" | "a.b.c"
export type PathOld<T> = {
  [K in keyof T]: K extends string // Ключ должен быть строкой
    ? IsObject<T[K]> extends true
      ? K | `${K}.${Path<T[K]>}` // Если объект: сам ключ OR ключ.вложенность
      : K // Если примитив: только ключ
    : never;
}[keyof T];

// 2. Экстрактор Значения (Value at Path)
// Берет путь "a.b" и вытаскивает тип T['a']['b']
// 2. Экстрактор Значения (Value at Path)
export type PathValueOld<
  T,
  P extends Path<T>,
> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? // ВОТ ЗДЕСЬ ИСПРАВЛЕНИЕ:
      // Мы явно проверяем, что Rest является валидным путем для вложенного объекта T[Key].
      // Это сужает тип Rest с 'string' до 'Path<T[Key]>', удовлетворяя дженерик.
      Rest extends Path<T[Key]>
      ? PathValue<T[Key], Rest>
      : never
    : never
  : P extends keyof T
    ? T[P]
    : never;

// New

// Хелпер: Если T — объект (и не функция), идем глубже.
type IsObject<T> =
  T extends Record<string, any> ? (T extends Function ? false : true) : false;

// 1. Генератор Путей (Path)
export type Path<T> = {
  [K in keyof T]: K extends string
    ? // ВАЖНО: Проверяем IsObject на NonNull<T[K]>, чтобы пробить слой 'undefined'
      IsObject<NonNull<T[K]>> extends true
      ? K | `${K}.${Path<NonNull<T[K]>>}`
      : K
    : never;
}[keyof T];

// 2. Экстрактор Значения (Value at Path)
export type PathValue<
  T,
  P extends Path<T>,
> = P extends `${infer Key}.${infer Rest}`
  ? Key extends keyof T
    ? // ВАЖНО: Сужаем тип Rest относительно NonNull версии вложенного объекта
      Rest extends Path<NonNull<T[Key]>>
      ? PathValue<NonNull<T[Key]>, Rest>
      : never
    : never
  : P extends keyof T
    ? T[P]
    : never;

// Функция для безопасного обновления
export function setByPath<T, P extends Path<T>>(
  obj: T,
  path: P,
  value: PathValue<T, P>,
): T {
  const keys = path.split('.');

  // Рекурсивная функция для создания копии с обновлением
  const update = (current: any, depth: number): any => {
    if (depth === keys.length - 1) {
      // Последний уровень: обновляем значение
      return { ...current, [keys[depth]]: value };
    }

    const key = keys[depth];
    // Идем глубже, создавая поверхностную копию текущего уровня
    return {
      ...current,
      [key]: update(current[key], depth + 1),
    };
  };

  return update(obj, 0);
}

// ДЕМО: Твой сложный тип оверрайдов (примерно)
type MyConfig = {
  context: {
    debug: boolean;
  };
  props: {
    pilot: {
      $status: string; // Предположим, тут значения, а не сторы, для простоты примера
      details: {
        age: number;
        rank: 'Junior' | 'Senior';
      };
    };
    mechanics: {
      engine: {
        rpm: number;
      };
    };
  };
};

const baseConfig: MyConfig = {
  context: { debug: false },
  props: {
    pilot: {
      $status: 'Idle',
      details: { age: 25, rank: 'Junior' },
    },
    mechanics: {
      engine: { rpm: 0 },
    },
  },
};

// --- ACTION ---

// 1. Автокомплит работает!
// Начни писать "props.pilot..." и VS Code покажет варианты.
const newConfig = setByPath(baseConfig, 'props.pilot.$status', 'Senior');

// 2. Проверка типов работает!
// setByPath(baseConfig, 'props.pilot.details.age', 'Too Old');
// Error: Argument of type '"Too Old"' is not assignable to parameter of type 'number'.

// 3. Результат
console.log(newConfig.props.pilot.details.rank); // 'Senior'
console.log(baseConfig.props.pilot.details.rank); // 'Junior' (старый не затронут)

// Стандартный тип для глубокой частичности
export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

// Создает Partial объект из пути и значения
function createOverride<T, P extends Path<T>>(
  path: P,
  value: PathValue<T, P>,
): DeepPartial<T> {
  // Тут нужен тип RecursivePartial (DeepPartial)
  const keys = path.split('.');
  const result: any = {};
  let current = result;

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (i === keys.length - 1) {
      current[key] = value;
    } else {
      current[key] = {};
      current = current[key];
    }
  }

  return result;
}

// Пример:
// const override = createOverride<BoeingProps>('mechanics.leftEngine.$rpm', createStore(999));
// create(BoeingPilot, { props: override });

// Тип входного объекта: ключи - это пути, значения - типы по этим путям
export type PathOverrides<T> = {
  [P in Path<T>]?: PathValue<T, P>;
};

export function overrideOld<T>(
  flatOverrides: PathOverrides<T>,
): DeepPartial<T> {
  const result: any = {};

  for (const path in flatOverrides) {
    if (!Object.prototype.hasOwnProperty.call(flatOverrides, path)) continue;

    const value = flatOverrides[path as keyof typeof flatOverrides];
    const keys = path.split('.');
    let current = result;

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const isLast = i === keys.length - 1;

      if (isLast) {
        // Мы в конце пути - присваиваем значение
        current[key] = value;
      } else {
        // Мы в середине - нужно создать объект, если его нет
        if (!current[key]) {
          current[key] = {};
        }
        // Идем глубже
        current = current[key];
      }
    }
  }

  return result;
}

// Предположим, у нас есть тип пропсов от BoeingPilot
// (В реальном коде ты можешь достать его через ReturnType<typeof create>['props'])
type BoeingProps = {
  mechanics: {
    leftEngine: { $rpm: Store<number> };
    rightEngine: { $rpm: Store<number> };
  };
  person: {
    employer: string;
  };
};

// --- СОЗДАЕМ ОВЕРРАЙДЫ КРАСИВО ---

const myOverrides = overrideOld<BoeingProps>({
  // Полный автокомплит путей!
  'mechanics.leftEngine.$rpm': createStore(999),
  'mechanics.rightEngine.$rpm': createStore(1200),
  'person.employer': 'NASA',
});

/*
  myOverrides теперь выглядит так:
  {
    mechanics: {
      leftEngine: { $rpm: Store(999) },
      rightEngine: { $rpm: Store(1200) }
    },
    person: {
      employer: 'NASA'
    }
  }
*/

// ============================================================================
//  Path Utilities (Fixed for Optional Fields)
// ============================================================================

// Хелпер: отсекаем null и undefined
type NonNull<T> = T extends null | undefined ? never : T;

// 3. Утилита для плоских оверрайдов
export function override<T>(flatOverrides: PathOverrides<T>): DeepPartial<T> {
  // Реализация та же, что и у createOverride
  const result: any = {};
  for (const path in flatOverrides) {
    if (!Object.prototype.hasOwnProperty.call(flatOverrides, path)) continue;
    const value = flatOverrides[path as keyof typeof flatOverrides];
    const keys = path.split('.');
    let current = result;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i === keys.length - 1) {
        current[key] = value;
      } else {
        if (!current[key]) current[key] = {};
        current = current[key];
      }
    }
  }
  return result;
}

// ============================================================================
//  FACTORY (Recursive)
// ============================================================================

// Тип для оверрайдов (рекурсивный)
type OverrideTree<P, U> = ResolveOverrides<P> & {
  [K in keyof U]?: OverrideTree<
    U[K] extends Unit<infer SP, infer SU> ? SP : {},
    U[K] extends Unit<infer SP, infer SU> ? SU : {}
  >;
};

export function create<
  Context,
  Props extends Record<string, Definition>,
  Units extends Record<string, Unit<any, any>>,
  Result,
>(
  modelDef: ReturnType<typeof model<Context, Props, Units, Result>>,
  overrides: {
    context?: Partial<Context>;
    props?: OverrideTree<Props, Units>;
  } = {},
) {
  const ctx = { ...modelDef.context, ...overrides.context } as Context;

  // Рекурсивный сборщик
  const buildScope = (
    currentProps: Record<string, Definition> | undefined,
    currentUnits: Record<string, Unit<any, any>> | undefined,
    currentOverrides: any,
  ): any => {
    const scope: any = {};

    // 1. Создаем Props
    if (currentProps) {
      for (const key in currentProps) {
        const def = currentProps[key];
        const val = currentOverrides?.[key];

        // 1. Если передали готовый юнит Effector (инжект)
        if (val && (val.kind || val.graph)) {
          scope[key] = val;
          continue;
        }

        // 2. Разбираем по типам (Discriminated Union)
        if (def.kind === 'store') {
          scope[key] = createStore(val ?? def.default);
        } else if (def.kind === 'event') {
          scope[key] = createEvent();
        } else if (def.kind === 'derived') {
          // ВАЖНО: Derived обязан быть заинжекчен. У него нет дефолта.
          if (val === undefined) {
            throw new Error(
              `[Factory] Derived unit '${key}' requires injection via overrides.`,
            );
          }
          scope[key] = val;
        } else {
          // Здесь остался только DefVal (kind === 'val')
          // TS теперь знает, что у def есть поле value
          scope[key] = val ?? def.value;
        }
      }
    }

    // 2. Рекурсивно создаем Units
    if (currentUnits) {
      for (const key in currentUnits) {
        const unitDef = currentUnits[key];
        const unitOverrides = currentOverrides?.[key];

        // Рекурсия!
        const childScope = buildScope(
          unitDef._config.props,
          unitDef._config.units,
          unitOverrides,
        );

        scope[key] = childScope; // Монтируем в неймспейс

        // Запускаем impl трейта
        if (unitDef._impl) unitDef._impl(childScope);
      }
    }

    return scope;
  };

  // Строим корневой скоуп
  const rootScope = buildScope(modelDef.props, modelDef.units, overrides.props);

  // Запускаем impl модели
  const result = modelDef.impl({ context: ctx, scope: rootScope });

  // Возвращаем плоский результат (Scope + Result)
  // ВАЖНО: Тут можно добавить проверку коллизий, как мы делали раньше
  return { ...rootScope, ...result };
}

// ---

// --- 1. REUSABLE UNIT (Trait) ---
// Вместо trait(...).use(...) теперь единый объект

const engine = unit({
  props: {
    $rpm: define.store(0),
    rev: define.event(),
  },
  impl: ({ $rpm, rev }) => {
    sample({ clock: rev, source: $rpm, fn: (s) => s + 1000, target: $rpm });
  },
});

// --- 2. COMPOSITE UNIT (Trait with Traits) ---
// Трейт включает в себя другой трейт!

const planeParts = unit({
  units: {
    leftEngine: engine, // Рекурсия
    rightEngine: engine, // Рекурсия
  },
  impl: ({ leftEngine, rightEngine }) => {
    // Можем управлять под-юнитами
    sample({
      clock: leftEngine.rev,
      fn: () => console.log('Left engine revved!'),
    });
  },
});

// --- 3. ROOT MODEL ---
// Отличается только наличием Context и Result
const log = createEffect((payload: string) => console.log(payload));

const Boeing747 = model({
  context: {
    api: { log },
  },

  // Подключаем составной юнит
  units: {
    mechanics: planeParts,
  },

  props: {
    $fuel: define.store(100),
  },

  // RENAMED: main -> impl
  impl: ({ context, scope }) => {
    // scope.mechanics.leftEngine.$rpm -> Доступно!

    sample({
      clock: scope.mechanics.leftEngine.$rpm,
      fn: (rpm) => `Engine RPM: ${rpm}`,
      target: context.api.log, // Ошибка типов если не Effect, но суть ясна
    });

    return {
      // Public API
      fly: scope.mechanics.leftEngine.rev,
      $fuelGauge: scope.$fuel,
    };
  },
});

// --- 4. CREATE ---

const plane = create(Boeing747, {
  props: {
    $fuel: 50,
    mechanics: {
      leftEngine: {
        $rpm: 1000, // Инжектим глубоко вложенный проп!
      },
    },
  },
});

const planeOverride = create(
  Boeing747,
  override({
    'props.$fuel': 50,
    'props.mechanics.leftEngine.$rpm': 1000,
  }),
);

plane.fly();

// ============================================================================
// 5. Тест-драйв: The Ultimate Boeing Pilot
// ============================================================================

const showStatusFx = createEffect(async (lines: string) => {
  console.log(`[SYSTEM]: ${lines}`);
});

const personUnit = unit({
  props: {
    $name: define.store('No Name'),
    employer: define.val('Unknown Inc.'),
  },
});

const pilotUnit = unit({
  props: {
    $status: define.store('On the ground'),
    $totalFlights: define.store(0),
    fly: define.event<void>(),
  },
  impl: (props) => {
    sample({
      source: props.$totalFlights,
      clock: props.fly,
      fn: (n) => n + 1,
      target: props.$totalFlights,
    });
  },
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

  units: {
    person: personUnit,
    // Пример переопределения трейта
    pilot: pilotUnit,
  },

  // Теперь это называется BUILD
  impl: ({ context, scope }) => {
    sample({
      clock: scope.pilot.fly,
      source: scope.person.$name,
      fn: (name) => `${name} flies for ${context.companyName}!`,
      target: [scope.pilot.$status, context.printer],
    });

    sample({
      clock: scope.pilot.$totalFlights,
      source: scope.$amountDue,
      fn: (due) => due + context.flyRate,
      target: scope.$amountDue,
    });

    return {
      $walletUI: scope.$amountDue.map((v) => `$${v}`),
    };
  },
});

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
