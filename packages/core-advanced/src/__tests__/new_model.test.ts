import { describe, it, expect, vi } from 'vitest';
import { createStore, createEffect, sample } from 'effector';
import { define, model, create, override } from '../new-model'; // Путь к твоему файлу

describe('Unified Model Architecture: Performance & Integrity Tests', () => {
  // ==========================================================================
  // ТЕСТ 1: ИЗОЛЯЦИЯ СОСТОЯНИЯ (The Isolation Chamber)
  // Проверяем, что два инстанса одной модели живут в разных реальностях.
  // ==========================================================================
  // ============================================================================
  // 5. Фабрика (Modern, Domain-Free, SID-Aware)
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
    // Рекурсивный билдер теперь отслеживает текущий путь в графе
    const build = (
      config: ModelConfig<any, any, any>,
      o: any,
      parentPath: string = '',
    ) => {
      const scope: any = {};

      // 1. Создаем Props
      if (config.props) {
        for (const key in config.props) {
          const def = config.props[key];
          const val = o?.[key];

          // Формируем уникальный SID на основе полного пути (e.g. "fleet.ship.engine.$rpm")
          const currentPath = parentPath ? `${parentPath}.${key}` : key;

          if (val && (val.kind || val.graph)) {
            scope[key] = val;
            continue;
          }

          if (def.kind === 'store') {
            // ИНЖЕКТИМ SID: Это ключ к сериализации без Доменов и Плагинов
            scope[key] = createStore(val ?? def.default, { sid: currentPath });
          } else if (def.kind === 'event') scope[key] = createEvent();
          else if (def.kind === 'effect') scope[key] = val ?? createEffect();
          else if (def.kind === 'derived') {
            if (val === undefined)
              throw new Error(`Missing derived injection: ${key}`);
            scope[key] = val;
          } else scope[key] = val ?? def.value;
        }
      }

      // 2. Создаем Units (Дети)
      if (config.units) {
        for (const key in config.units) {
          const currentPath = parentPath ? `${parentPath}.${key}` : key;
          // Пробрасываем путь глубже
          scope[key] = build(config.units[key]._config, o?.[key], currentPath);
        }
      }

      const res = config.impl({ scope });
      return { ...scope, ...res };
    };

    return build(modelDef._config, overrides as any) as any;
  }
  // ==========================================================================
  // ТЕСТ 2: ГЛУБОКИЕ ОВЕРРАЙДЫ (The Sniper Injection)
  // Проверяем, что утилита override пробивает вложенность до самого дна.
  // ==========================================================================
  describe('Deep Path Overrides', () => {
    const Engine = model({
      props: { $rpm: define.store(0) },
      impl: () => ({}),
    });

    const Vehicle = model({
      units: {
        engine: Engine,
      },
      impl: () => ({}),
    });

    it('should inject values into nested models using string paths', () => {
      const customRpm = createStore(5000);

      const car = create(
        Vehicle,
        override({
          'engine.$rpm': customRpm,
        }),
      );

      expect(car.engine.$rpm).toBe(customRpm);
      expect(car.engine.$rpm.getState()).toBe(5000);
    });

    it('should support mixed value and store overrides', () => {
      const plane = create(
        Vehicle,
        override({
          'engine.$rpm': createStore(9000), // Просто значение, которое станет стором
        }),
      );

      expect(plane.engine.$rpm.getState()).toBe(9000);
    });
  });

  // ==========================================================================
  // ТЕСТ 3: ЛОГИКА И СВЯЗИ (The Logic Chain)
  // Проверяем, что sample и зависимости работают внутри impl.
  // ==========================================================================
  describe('Internal Logic & Samples', () => {
    it('should correctly wire logic between props and units', () => {
      const logger = vi.fn();
      const logFx = createEffect(logger);

      const LoggerModel = model({
        props: {
          log: define.effect<string, void>(),
          trigger: define.event<string>(),
        },
        impl: ({ scope }) => {
          sample({
            clock: scope.trigger,
            target: scope.log,
          });
        },
      });

      const instance = create(
        LoggerModel,
        override({
          log: logFx,
        }),
      );

      instance.trigger('Target Acquired');
      expect(logger).toHaveBeenCalledWith('Target Acquired');
    });
  });

  // ==========================================================================
  // ТЕСТ 4: ОБЯЗАТЕЛЬНЫЕ ИНЖЕКЦИИ (The Safety Belt)
  // Проверяем, что derived сторы требуют инъекции в рантайме.
  // ==========================================================================
  describe('Derived & Mandatory Injections', () => {
    const MandatoryModel = model({
      props: {
        $data: define.derived<string>(),
      },
      impl: () => ({}),
    });

    it('should throw error if derived store is not injected', () => {
      expect(() => {
        create(MandatoryModel, {});
      }).toThrow(/Missing derived injection/);
    });

    it('should work when derived store is properly injected', () => {
      const $source = createStore('Active');
      const instance = create(
        MandatoryModel,
        override({
          $data: $source,
        }),
      );
      expect(instance.$data.getState()).toBe('Active');
    });
  });

  // ==========================================================================
  // ТЕСТ 5: РЕКУРСИВНАЯ СБОРКА (Fractal Assembly)
  // Проверяем коллизии и сборку сложной иерархии.
  // ==========================================================================
  describe('Recursive Assembly', () => {
    const SubUnit = model({
      props: { $val: define.store(1) },
      impl: ({ scope }) => ({
        $doubled: scope.$val.map((v) => v * 2),
      }),
    });

    const Root = model({
      units: {
        child: SubUnit,
      },
      impl: ({ scope }) => ({
        $total: scope.child.$doubled.map((v) => v + 10),
      }),
    });

    it('should assemble complex hierarchies and resolve all result fields', () => {
      const instance = create(
        Root,
        override({
          'child.$val': createStore(5),
        }),
      );

      expect(instance.child.$val.getState()).toBe(5);
      expect(instance.child.$doubled.getState()).toBe(10);
      expect(instance.$total.getState()).toBe(20);
    });

    it('should detect name collisions at runtime', () => {
      const BrokenModel = model({
        props: { same: define.val(1) },
        impl: () =>
          ({
            same: 2, // Коллизия с пропом
          }) as any,
      });

      expect(() => create(BrokenModel)).toThrow(/Collision: Result key 'same'/);
    });
  });
});
