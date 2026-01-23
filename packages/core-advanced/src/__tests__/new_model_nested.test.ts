import { describe, it, expect, vi } from 'vitest';
import {
  fork,
  allSettled,
  serialize,
  sample,
  createStore,
  createEvent,
  createEffect,
} from 'effector';
import { define, model, create, override } from '../lab/new-model'; // Убедись, что здесь обновленная фабрика

describe('🛡️ DOMAIN-FREE ARCHITECTURE: EXHAUSTIVE SCOPE & SID VERIFICATION', () => {
  // --- Модели для теста (4 уровня вложенности) ---
  const Valve = model({
    props: { $isOpen: define.store(false), toggle: define.event() },
    impl: ({ scope }) => {
      sample({
        clock: scope.toggle,
        source: scope.$isOpen,
        fn: (o) => !o,
        target: scope.$isOpen,
      });
    },
  });

  const Engine = model({
    props: { $type: define.val('V8') },
    units: { fuelValve: Valve },
    impl: () => ({}),
  });

  const Ship = model({
    units: { mainEngine: Engine },
    props: { $shipName: define.store('Unnamed') },
    impl: () => ({}),
  });

  const Fleet = model({
    units: { flagship: Ship, scout: Ship },
    props: { emergencyAllStop: define.event() },
    impl: ({ scope }) => {
      sample({
        clock: scope.emergencyAllStop,
        target: [
          scope.flagship.mainEngine.fuelValve.toggle,
          scope.scout.mainEngine.fuelValve.toggle,
        ],
      });
    },
  });

  // --- ТЕСТ 1: ГЛУБОКАЯ ИЗОЛЯЦИЯ В SCOPE ---
  it('should propagate signals through 4 levels of nesting in isolated scopes WITHOUT domains', async () => {
    // SID префикс не нужен для fork/allSettled, только для serialize
    const myFleet = create(Fleet);

    const scopeA = fork();
    const scopeB = fork();
    // Запускаем событие в scopeA
    await allSettled(myFleet.emergencyAllStop, { scope: scopeA });

    // Проверяем: scopeA изменился
    expect(scopeA.getState(myFleet.flagship.mainEngine.fuelValve.$isOpen)).toBe(
      true,
    );
    // Проверяем: scopeB остался нетронутым
    expect(scopeB.getState(myFleet.flagship.mainEngine.fuelValve.$isOpen)).toBe(
      false,
    );

    console.log('✅ [Domain-Free] Isolation Verified.');
  });

  // --- ТЕСТ 2: ЖЕЛЕЗОБЕТОННАЯ СЕРИАЛИЗАЦИЯ С SID ---
  it('should generate predictable SIDs and correctly serialize the entire nested state', async () => {
    const sidPrefix = 'my-app';
    const myFleet = create(Fleet, {}, sidPrefix);

    const scope = fork();

    // Модифицируем состояние в разных частях дерева
    await allSettled(myFleet.flagship.$shipName, {
      scope,
      params: 'Enterprise',
    });
    await allSettled(myFleet.scout.mainEngine.fuelValve.toggle, { scope });

    // Снимаем снимок состояния
    const snapshot = serialize(scope);

    // Ожидаемые SID'ы, сгенерированные нашей фабрикой
    const expectedShipNameSid = `${sidPrefix}/flagship/$shipName`;
    const expectedValveSid = `${sidPrefix}/scout/mainEngine/fuelValve/$isOpen`;

    // Проверяем, что snapshot содержит наши данные по сгенерированным ключам
    expect(snapshot).toHaveProperty(expectedShipNameSid);
    expect(snapshot[expectedShipNameSid]).toBe('Enterprise');

    expect(snapshot).toHaveProperty(expectedValveSid);
    expect(snapshot[expectedValveSid]).toBe(true);

    console.log('✅ [Domain-Free] Serialization with generated SIDs Verified.');
    console.log('Generated SIDs found:', {
      expectedShipNameSid,
      expectedValveSid,
    });
  });

  // --- ТЕСТ 3: ХИРУРГИЧЕСКИЙ OVERRIDE В SCOPE ---
  it('should respect deep overrides within a scoped computation', async () => {
    const sidPrefix = 'override-test';
    const myFleet = create(
      Fleet,
      override({
        'scout.$shipName': 'Voyager',
        'flagship.mainEngine.$type': 'Warp Core', // Переопределяем define.val
      }),
      sidPrefix,
    );

    const scope = fork({
      // `values` позволяет задать начальное состояние для скоупа
      // Мы можем использовать сгенерированный SID для этого
      values: {
        [`${sidPrefix}/flagship/$shipName`]: 'Defiant',
      },
    });

    // Проверяем, что начальные значения в скоупе применились
    expect(scope.getState(myFleet.flagship.$shipName)).toBe('Defiant');

    // Проверяем, что override для define.val сработал
    expect(myFleet.flagship.mainEngine.$type).toBe('Warp Core');

    // Проверяем, что override для другого юнита тоже сработал
    expect(scope.getState(myFleet.scout.$shipName)).toBe('Voyager');

    console.log('✅ [Domain-Free] Deep Overrides in Scope Verified.');
  });

  // --- ТЕСТ 4: ПРОВЕРКА ЧИСТОТЫ ФАБРИКИ ---
  it('should not rely on any global state or hidden domains', () => {
    // Этот тест доказывает, что наши юниты "чистые" и не привязаны
    // к какому-либо неявному домену.
    const instance = create(Valve);

    // Внутреннее свойство Effector'а, которое указывает на домен
    // @ts-ignore
    expect(instance.$isOpen.domain).toBeUndefined();
    // @ts-ignore
    expect(instance.toggle.domain).toBeUndefined();

    console.log('✅ [Domain-Free] Factory Cleanliness Verified.');
  });
});
