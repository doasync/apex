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
// NEW: Специальный тип для Эффектов, чтобы удобно инжектить API
type DefEffect<Params, Done, Fail = Error> = {
  kind: 'effect';
  _p?: Params;
  _d?: Done;
  _f?: Fail;
};

type Definition =
  | DefStore<any>
  | DefEvent<any>
  | DefVal<any>
  | DefDerived<any>
  | DefEffect<any, any, any>;

export const define = {
  store: <T>(val: T): DefStore<T> => ({ kind: 'store', default: val }),
  event: <T = void>(): DefEvent<T> => ({ kind: 'event' }),
  val: <T>(val: T): DefVal<T> => ({ kind: 'val', value: val }),
  derived: <T>(): DefDerived<T> => ({ kind: 'derived' }),
  // Хелпер для определения эффектов (как заглушка или для типизации)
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
  readonly '❌ CONFIG ERROR': Msg;
  readonly '💡 FIX': Fix;
  readonly __LOCK__: never;
};

type ValidateResult<Result, Existing> =
  Overlap<Result, Existing> extends never
    ? Result
    : ConfigError<
        `Return object contains key '${Overlap<Result, Existing> & string}' that already exists in Props or Units.`,
        `Rename field '${Overlap<Result, Existing> & string}' in your Result. Names must be unique.`
      >;

type ValidateConfig<Props, Units> =
  Overlap<Props, Units> extends never
    ? unknown
    : ConfigError<
        `Unit name '${Overlap<Props, Units> & string}' collides with a Prop name.`,
        `Rename unit or prop '${Overlap<Props, Units> & string}'. All names must be unique.`
      >;

// ============================================================================
// 3. Архитектура Модели (The Clean Architecture)
// ============================================================================

export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
}

// Тип инстанса: Props + Units + Result (Плоский объект)
export type ModelInstance<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    Units[K]['_config']['props'],
    Units[K]['_config']['units'],
    ReturnType<Units[K]['_config']['impl']>
  >;
} & Result;

// Аргументы для функции impl (теперь только scope!)
type ImplArgs<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
> = {
  // Scope содержит всё: и пропсы (включая зависимости), и юниты
  scope: ResolveShape<Props> & {
    [K in keyof Units]: ModelInstance<
      Units[K]['_config']['props'],
      Units[K]['_config']['units'],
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
// 5. Фабрика (No Context Edition)
// ============================================================================

export function create<M extends Model<any, any, any>>(
  modelDef: M,
  // Оверрайды принимают только пропсы и вложенные пропсы юнитов
  overrides: DeepPartial<
    ModelInstance<M['_config']['props'], M['_config']['units'], {}>
  > = {},
): ModelInstance<
  M['_config']['props'],
  M['_config']['units'],
  ReturnType<M['_config']['impl']>
> {
  const config = modelDef._config;

  const build = (
    currentConfig: ModelConfig<any, any, any>,
    currentOverrides: any,
  ) => {
    const scope: any = {};

    // 1. Строим Props (сюда теперь входят и зависимости типа API)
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
          // Если эффект не передали в оверрайдах, создаем "пустышку" или падаем?
          // Лучше требовать инжект или создавать базовый.
          // Если это просто типизация, можно создать реальный эффект.
          scope[key] = val ?? createEffect();
        } else if (def.kind === 'derived') {
          if (val === undefined)
            throw new Error(
              `[Factory] Derived unit '${key}' missing injection.`,
            );
          scope[key] = val;
        } else {
          // DefVal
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
    // Context больше нет, передаем только scope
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
// 6. ПРИМЕР: Тот самый Пилот (Refactored)
// ============================================================================

// --- Shared Models ---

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

// --- Root Model ---

const Boeing747 = model({
  // Зависимости (API, Config) теперь просто в Props!
  props: {
    // Внешняя зависимость (Logger)
    logger: define.effect<string, void>(),

    // Конфиг
    companyName: define.val('Boeing'),

    // Состояние
    $fuel: define.store(100),
  },

  units: {
    leftEngine: Engine,
    rightEngine: Engine,
  },

  impl: ({ scope }) => {
    // Доступ к зависимостям такой же, как к сторам: через scope

    // Логика
    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      fn: () =>
        `Engine revved! Fuel: ${scope.$fuel.getState()} | Company: ${scope.companyName}`,
      target: scope.logger,
    });

    return {
      // Публичный метод
      fly: define.event<void>(),
    };
  },
});

// --- Usage ---

const plane = create(
  Boeing747,
  override({
    // 1. Инжектим зависимости
    logger: createEffect((msg: string) => console.log(`[SYSTEM]: ${msg}`)),
    companyName: 'Airbus', // Ха! Переопределили константу

    // 2. Инжектим состояние
    $fuel: 5000,

    // 3. Инжектим вглубь юнитов
    'leftEngine.$rpm': createStore(900),
  }),
);

plane.leftEngine.rev();
// [SYSTEM]: Engine revved! Fuel: 5000 | Company: Airbus
