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

type Overlap<A, B> = keyof A & keyof B;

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
        `Return object contains key '${Overlap<Result, Existing> & string}' that already exists in Scope (Props or Units).`,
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
// 3. Архитектура Модели (The Unified Architecture)
// ============================================================================

export interface Model<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  _config: ModelConfig<Props, Units, Result>;
}

// Тип инстанса (Scope + Result)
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

// Scope - это всё, что доступно внутри impl
type ImplScope<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
> = ResolveShape<Props> & {
  [K in keyof Units]: ModelInstance<
    Units[K]['_config']['props'],
    Units[K]['_config']['units'],
    ReturnType<Units[K]['_config']['impl']>
  >;
};

interface ModelConfig<
  Props extends Record<string, Definition>,
  Units extends Record<string, Model<any, any, any>>,
  Result,
> {
  props?: Props;
  units?: Units;
  impl: (args: {
    scope: ImplScope<Props, Units>;
  }) => ValidateResult<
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
  config: {
    props?: Props;
    units?: Units;
    impl: (args: {
      scope: ImplScope<Props, Units>;
    }) => ValidateResult<
      Result,
      ResolveShape<Props> & { [K in keyof Units]: any }
    >;
  } & ValidateConfig<Props, Units>,
): Model<Props, Units, Result> {
  return { _config: config } as any;
}

// ============================================================================
// 4. Утилиты Путей (Overrides Utils)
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
// 5. Фабрика (Factory)
// ============================================================================

// Оверрайды теперь применяются к структуре { ...props, ...units }
// Мы используем ModelInstance без Result, так как Result не оверрайдится
type CreateInput<M extends Model<any, any, any>> = ModelInstance<
  M['_config']['props'],
  M['_config']['units'],
  {}
>;

export function create<M extends Model<any, any, any>>(
  modelDef: M,
  overrides: DeepPartial<CreateInput<M>> = {},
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

    // 1. Props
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

    // 2. Units (Recursive)
    if (currentConfig.units) {
      for (const key in currentConfig.units) {
        if (key in scope) {
          throw new Error(
            `[Factory] Collision: Unit '${key}' overwrites a Prop.`,
          );
        }
        const childModel = currentConfig.units[key];
        const childOverrides = currentOverrides?.[key];
        const childInstance = build(childModel._config, childOverrides);
        scope[key] = childInstance;
      }
    }

    // 3. Impl
    const result = currentConfig.impl({ scope });

    for (const key in result) {
      if (key in scope) {
        throw new Error(
          `[Factory] Collision: Result key '${key}' overwrites Scope.`,
        );
      }
    }

    return { ...scope, ...result };
  };

  return build(config, overrides as any);
}

// ============================================================================
// 6. ПРИМЕРЫ (Test Drive)
// ============================================================================

// --- Пример 1: Двигатель (Атомарная модель) ---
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

// --- Пример 2: Самолет (Композиция + Внешние зависимости) ---

// Определяем тип логгера (Effect)
type LoggerFx = (msg: string) => void;

const Plane = model({
  props: {
    $fuel: define.store(100),
    // Зависимость теперь просто Prop!
    // Мы можем задать дефолтный консоль лог, или null если обязательно инжектить
    logger: define.val<LoggerFx>(console.log),
  },
  units: {
    leftEngine: Engine,
    rightEngine: Engine,
  },
  impl: ({ scope }) => {
    // В scope есть всё! И логгер, и двигатели.

    // scope.logger -> ((msg: string) => void)
    // scope.leftEngine.rev -> EventCallable<void>

    sample({
      clock: [scope.leftEngine.rev, scope.rightEngine.rev],
      fn: () => `[System]: Engine revved! Fuel: ${scope.$fuel.getState()}`,
      target: createEffect(scope.logger), // Оборачиваем функцию в эффект для sample target
    });

    return {
      fly: define.event<void>(),
    };
  },
});

// --- Пример 3: Инстанцирование с Override ---

const myPlane = create(
  Plane,
  override({
    // Меняем зависимость (логгер)
    logger: (msg: string) => console.warn(`⚠️ ALERT: ${msg}`),

    // Меняем состояние
    $fuel: 500,

    // Лезем в кишки
    'leftEngine.$rpm': createStore(9000),
  }),
);

// --- Использование ---

// 1. Прямой доступ
myPlane.logger('Pre-flight check');
// Console: ⚠️ ALERT: Pre-flight check

// 2. Вложенные модели
myPlane.leftEngine.rev();
// Console: ⚠️ ALERT: [System]: Engine revved! Fuel: 500

console.log(myPlane.leftEngine.$rpm.getState());
// 9500
