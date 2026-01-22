import { describe, it, expect, vi } from 'vitest';
import { createStore, createEffect, sample } from 'effector';
import { define, model, create, override } from '../new-model'; // Путь к твоему файлу

describe('Unified Model Architecture: Performance & Integrity Tests', () => {
  // ==========================================================================
  // ТЕСТ 1: ИЗОЛЯЦИЯ СОСТОЯНИЯ (The Isolation Chamber)
  // Проверяем, что два инстанса одной модели живут в разных реальностях.
  // ==========================================================================
  describe('State Isolation', () => {
    const Counter = model({
      props: {
        $count: define.store(0),
        inc: define.event(),
      },
      impl: ({ scope }) => {
        sample({
          clock: scope.inc,
          source: scope.$count,
          fn: (s) => s + 1,
          target: scope.$count,
        });
      },
    });

    it('should maintain independent state between instances', () => {
      const alpha = create(Counter);
      const beta = create(Counter);

      alpha.inc();
      alpha.inc();

      expect(alpha.$count.getState()).toBe(2);
      expect(beta.$count.getState()).toBe(0); // Beta не должен знать про Alpha
    });
  });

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
