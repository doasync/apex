import { describe, it, expect, vi } from 'vitest';
import {
  createStore,
  createEvent,
  createEffect,
  sample,
  fork,
  allSettled,
  serialize,
  createDomain, // Добавим домен для чистоты эксперимента
} from 'effector';
import { define, model, create, override } from '../lab/new-model';

describe('⚡️ EFFECTOR SCOPE BATTLEGROUND: FORK, SETTLE, SERIALIZE', () => {
  // Модель сложного счетчика с эффектом
  const HeavyModel = model({
    props: {
      $count: define.store(0),
      inc: define.event<number>(),
      // Эффект для имитации асинхронщины
      saveFx: define.effect<number, string>(),
    },
    impl: ({ scope }) => {
      // Реактивная связь 1: inc -> $count
      sample({
        clock: scope.inc,
        source: scope.$count,
        fn: (count, step) => count + step,
        target: scope.$count,
      });

      // Реактивная связь 2: $count -> saveFx
      sample({
        clock: scope.$count,
        target: scope.saveFx,
      });

      return {
        $status: scope.saveFx.pending.map((p) => (p ? 'saving' : 'idle')),
      };
    },
  });

  it('should maintain absolute isolation between two FORKS', async () => {
    // 1. Создаем инстанс модели
    // Примечание: В реальном приложении лучше оборачивать юниты в домен,
    // чтобы Effector легче их индексировал.
    const instance = create(
      HeavyModel,
      override({
        saveFx: createEffect(async (n: number) => `Saved ${n}`),
      }),
    );

    // 2. Создаем два независимых SCOPE
    const scopeA = fork();
    const scopeB = fork();

    // 3. Вызываем события в РАЗНЫХ скоупах через allSettled
    // Это имитирует два параллельных запроса к серверу
    await allSettled(instance.inc, { scope: scopeA, params: 10 });
    await allSettled(instance.inc, { scope: scopeB, params: 20 });

    // 4. ПРОВЕРКА: Стейты в скоупах должны быть разными
    // Используем getState(unit, scope)
    expect(scopeA.getState(instance.$count)).toBe(10);
    expect(scopeB.getState(instance.$count)).toBe(20);

    // Глобальный стейт должен остаться дефолтным (0)
    expect(instance.$count.getState()).toBe(0);
  });

  it('should correctly SERIALIZE and capture the state of a model instance', async () => {
    // Для serialize важны SID. При динамическом создании через фабрику
    // Effector может не присвоить SID автоматически.
    // В боевом коде рекомендуется использовать babel-plugin или вручную задавать SID.
    const saveFx = createEffect(async (payload: number) => 'ok');
    const instance = create(
      HeavyModel,
      override({
        // Принудительно задаем SID для теста сериализации
        $count: createStore(0, { sid: 'unique-count-id' }),
        saveFx,
      }),
    );

    const scope = fork();

    // Жмем на ивент внутри скоупа
    await allSettled(instance.inc, { scope, params: 42 });

    // 5. SERIALIZE: Извлекаем снимок состояния
    const snapshot = serialize(scope);

    // Проверяем, что наш стор попал в снимок по своему SID
    expect(snapshot).toHaveProperty('unique-count-id', 42);
    expect(snapshot['unique-count-id']).toBe(42);
  });

  it('should track complex ASYNC chains across models in a scope', async () => {
    const logSpy = vi.fn();

    const FinalModel = model({
      props: {
        $result: define.store('none'),
        trigger: define.event<string>(),
        processFx: define.effect<string, string>(),
      },
      impl: ({ scope }) => {
        sample({
          clock: scope.trigger,
          target: scope.processFx,
        });
        sample({
          clock: scope.processFx.doneData,
          target: scope.$result,
        });
      },
    });

    const instance = create(
      FinalModel,
      override({
        processFx: createEffect(async (p: string) => {
          await new Promise((r) => setTimeout(r, 10)); // Имитация задержки
          logSpy(p);
          return `Processed: ${p}`;
        }),
      }),
    );

    const scope = fork();

    // allSettled ЖДЕТ завершения всех эффектов в графе
    await allSettled(instance.trigger, { scope, params: 'data' });

    expect(logSpy).toHaveBeenCalledWith('data');
    expect(scope.getState(instance.$result)).toBe('Processed: data');
  });
});
