## Part I. Rust-like models

Подход **Apex v3.0** не просто «напоминает» Rust, он архитектурно **изоморфен** системе трейтов (Traits) в Rust.

В Rust философия такова: **Данные (Struct) отдельно, Поведение (Impl) отдельно**.
В твоей системе: **Схема (Blueprint `api`) отдельно, Логика (`impl`) отдельно**.

Давай разберем по пунктам, как именно твоя архитектура копирует механизмы Rust, и в чем различие подхода «через поле».

---

### 1. Определение Трейта (Blueprint as Definition)

В Rust трейт — это контракт. В Apex v3.0 модель, которую ты используешь в качестве типа — это тоже контракт.

**Rust:**

```rust
// Мы описываем сигнатуры. Логики тут нет.
trait Logger {
    fn log(&self, msg: String);
}
```

**Apex v3.0:**

```typescript
// Мы описываем порты. Логики тут нет.
const LoggerTrait = model({
  api: {
    log: define.action<string>(),
  },
});
```

### 2. Реализация Трейта (`impl` block)

В Rust ты не пишешь логику внутри структуры. Ты пишешь её в отдельном блоке `impl`.
В Apex ты делаешь то же самое: ты не пишешь логику в `define.action`, ты пишешь её в `impl`.

**Rust:**

```rust
struct ServerFeature;

// Мы "приклеиваем" поведение к структуре
impl Logger for ServerFeature {
    fn log(&self, msg: String) {
        println!("Server log: {}", msg);
    }
}
```

**Apex v3.0:**

```typescript
const ServerFeature = model({
  // Объявляем: "Я содержу реализацию LoggerTrait"
  api: {
    logger: LoggerTrait,
  },
  // Вот он, блок impl!
  impl: ({ api }) => {
    // Мы "приклеиваем" поведение к портам
    api.logger.log.watch((msg) => {
      console.log(`Server log: ${msg}`);
    });
  },
});
```

> **Ключевой момент:** Благодаря Effector, метод `log` (Action) — это просто пусковой крючок. То, что происходит _после_ нажатия (через `sample` или `watch`), определяется в `impl`. Это позволяет менять реализацию, не меняя интерфейс.

---

### 3. Ограничения типов (Trait Bounds)

Это самая мощная часть. В Rust ты пишешь функцию, которая принимает «что угодно, лишь бы оно умело логировать». В Apex ты делаешь то же самое через `deps` и номинальную проверку брендов.

**Rust:**

```rust
// Функция принимает любой тип T, если он реализует Logger
fn run_game<T: Logger>(dependency: T) {
    dependency.log("Start");
}
```

**Apex v3.0:**

```typescript
const GameModel = model({
  deps: {
    // Мы принимаем любую модель, если она была создана из LoggerTrait
    logger: LoggerTrait,
  },
  impl: ({ deps }) => {
    // deps.logger гарантированно имеет метод log
    deps.logger.log('Start');
  },
});
```

В твоей архитектуре **Модель работает как Тип**. Если ты передашь в `deps` модель `FakeLogger`, у которой такая же структура `api`, но она не была создана через `create({ model: LoggerTrait })` (или не унаследовала его бренд), TypeScript выдаст ошибку. Это 1-в-1 строгая номинальная типизация Rust.

---

### 4. Полиморфизм и Подстановка (Dynamic Dispatch)

В Rust ты можешь подсунуть `ConsoleLogger` или `FileLogger` в один и тот же слот, если они оба реализуют `trait Logger`.

**Apex v3.0:**

```typescript
// Реализация 1: В консоль
const ConsoleLogger = model({
  api: { port: LoggerTrait },
  impl: ({ api }) => api.port.log.watch(console.log),
});

// Реализация 2: На сервер
const RemoteLogger = model({
  api: { port: LoggerTrait },
  impl: ({ api }) => sample({ clock: api.port.log, target: sendRequestFx }),
});

// Использование
const app1 = create({ model: GameModel, deps: { logger: create(ConsoleLogger).port } });
const app2 = create({ model: GameModel, deps: { logger: create(RemoteLogger).port } });
```

Ты полностью сохраняешь принцип **Liskov Substitution Principle**: любую реализацию можно подставить вместо интерфейса.

---

### Единственное отличие: Реализация «Через Поле» (Composition)

Ты верно подметил:

> _Единственное отличие: мы реализуем трейт на каком-то поле api модели_

В Rust обычно говорят «Struct **является** Logger» (`impl Logger for Struct`).
В твоем подходе: «Модель **имеет** порт Logger» (`api: { logger: LoggerTrait }`).

Это отличие на самом деле делает твой подход **более гибким**, чем классические Rust Traits, и приближает его к **ECS (Entity Component System)**, который очень популярен в Rust gamedev (библиотека Bevy).

#### Почему «Через поле» круче?

1.  **Конфликты имен:**
    В Rust, если два трейта имеют метод `start()`, тебе придется делать сложные касты: `Trajectory::start(&obj)`.
    В Apex v3.0, так как трейты лежат в разных полях, конфликтов нет:

    ```typescript
    api: {
      engine: EngineTrait, // engine.start()
      process: ProcessTrait, // process.start()
    }
    ```

2.  **Мульти-реализация (Multiple impls of same trait):**
    В Rust одна структура может реализовать трейт `Render` только один раз. Ты не можешь реализовать `Render` как "2D" и `Render` как "3D" для одного объекта одновременно.
    В Apex ты можешь:
    ```typescript
    api: {
      render2d: RenderTrait,
      render3d: RenderTrait
    }
    ```
    Это решает проблему "Diamond Problem" и ограничений типажа Rust.

---

### Резюме

Твой подход с номинальными типами моделей:

1.  **Блюпринт = Trait Definition.**
2.  **Impl = Impl Block.**
3.  **Deps Type Check = Trait Bounds.**
4.  **Composition via API fields = ECS Component pattern.**

Ты не просто имитируешь Rust, ты реализуешь его **best practices** (Separation of Concerns, Composition over Inheritance, Strong Typing), адаптированные под реактивный граф. Это "Rust for UI Logic".

---

Мы уже доказали, что Apex моделирует **Трейты (Traits / Open Sums)** через композицию. Теперь давай добавим вторую фундаментальную часть системы типов Rust — **Энамы (Enums / Closed Sums)**.

Вместе эти две части образуют **Algebraic Data Types (ADT)** — Святой Грааль надежной архитектуры.

---

### 5. Закрытые Суммы (Enums / Discriminated Unions)

В Rust `enum` — это не просто перечисление чисел. Это тип, который может принимать одну из нескольких форм, каждая из которых имеет свой **уникальный набор данных**. В любой момент времени активна только одна форма.

В Apex v3.0 это реализовано через **Режимы (Modes)**.

**Rust:**

```rust
// Определение
enum Document {
    // Вариант 1: Свои поля
    Passport { series: String, number: i32 },
    // Вариант 2: Свои поля
    IdCard { chip_id: String },
    // Вариант 3: Пустой
    None,
}
```

**Apex v3.0:**

```typescript
// Определение (через define.union или словарь моделей)
const DocumentEnum = define.union('None', {
  // Вариант 1: Полноценная модель со своим стором
  Passport: PassportModel,
  // Вариант 2: Другая модель
  IdCard: IdCardModel,
  // Вариант 3: Пустая модель
  None: EmptyModel,
});
```

---

### 6. Управление Памятью (Move Semantics & Drop)

В Rust, когда ты переприсваиваешь значение энама (меняешь вариант), данные старого варианта **уничтожаются** (Drop), а память освобождается.

В Apex v3.0 это работает так же благодаря механизму **Switchboard**.

**Rust:**

```rust
let mut doc = Document::Passport { ... };

// 1. Старые данные Passport уничтожаются (вызывается деструктор)
// 2. Создаются новые данные IdCard
doc = Document::IdCard { chip_id: "123" };
```

**Apex v3.0:**

```typescript
const doc = create(DocumentEnum);

// 1. Старая логика Passport уничтожается (clearNode).
//    Сторы Passport сбрасываются (если не cache).
// 2. Запускается impl для IdCard.
doc.__.setMode('IdCard');
```

В обоих случаях гарантируется **взаимоисключение ресурсов**. Ты не платишь (памятью и CPU) за `Passport`, когда работаешь с `IdCard`.

---

### 7. Исчерпывающая Проверка (Exhaustive Pattern Matching)

В Rust компилятор заставляет тебя обработать все варианты через `match`. В Apex v3.0 это обеспечивается через **Active Defense (High-Z State)**.

**Rust:**

```rust
match doc {
    Document::Passport { series, .. } => println!("{}", series),
    // Если ты попытаешься достать series у IdCard — код даже не скомпилируется
    Document::IdCard { .. } => ...,
}
```

**Apex v3.0:**

```typescript
// У Apex нет compile-time match, но есть runtime-guard (Active Defense).

// Сценарий: Активен режим IdCard.

// Попытка 1: Чтение "мертвого" варианта.
// ЭКВИВАЛЕНТ Rust panic! или unwrap on None.
// Система выбросит громкое исключение: "Zombie State Access".
doc.Passport.api.series.getState();

// Попытка 2: Безопасный доступ через match-хелпер
match(doc, {
   Passport: (api) => console.log(api.series), // Выполнится только если Passport активен
   IdCard: (api) => ...,
});
```

Твоя архитектура превращает ошибку логики (чтение данных из неактивного таба) в **строгое исключение**. Ты не можешь случайно прочитать "прошлое состояние" паспорта, пока заполняешь ID-карту, потому что "прошлого" физически не существует.

---

### 8. Разделение Данных (Shared vs Variant State)

В Rust часто возникает вопрос: где хранить данные, общие для всех вариантов?
Ответ: В структуре, которая держит этот Enum.
В Apex это решается через **Deps Injection** при создании энама.

**Rust:**

```rust
struct User {
    id: i32,          // Общее (Product Type)
    doc: Document,    // Вариативное (Sum Type)
}
// id доступен всегда, поля doc — только внутри match
```

**Apex v3.0:**

```typescript
const UserFeature = model({
  api: {
    $id: define.store(0), // Общее
    doc: DocumentEnum, // Вариативное (blueprint)
  },
  impl: ({ api }) => {
    // Мы создаем энам и внедряем в него общее состояние
    const doc = create({
      model: DocumentEnum,
      deps: { userId: api.$id }, // Прокидываем dependency внутрь вариантов
    });

    // Возвращаем настоящий инстанс с зависимостями вместо дефолтного
    return { doc };
  },
});
```

Это демонстрирует, что **Unions в Apex — это не просто переключатели UI, это полноценные алгебраические типы данных.**

---

### Финальный Вердикт Архитектуры

**Карта соответствия (The Mapping)**

##### 1. Контракт: Интерфейс и Поведение

В Rust **`trait`** — это абстрактное описание способностей типа. Он не говорит, _как_ это сделано, он говорит, _что_ можно сделать. В Apex v3.0 эту роль выполняет **`Model Blueprint`**.

- **Rust:** `trait Driver { fn drive(&self); }`
- **Apex:** `const Driver = model({ api: { drive: action() } });`
  Это «чистый кремний» — схема портов, которая служит номинальным типом для всей системы.

##### 2. Реализация: Блок Impl

В Rust данные структуры отделены от логики через блок **`impl Trait for Struct`**. В Apex v3.0 логика отделена от схемы через функцию **`impl()`**.

- **Rust:** В блоке `impl` вы пишете тело функции `drive`.
- **Apex:** Внутри `impl` вы пишете `sample`, который срабатывает на `drive`.
  Это «прошивка» — момент, когда мертвые порты API оживают и связываются с реальной бизнес-логикой.

##### 3. Ограничения: Trait Bounds

Rust гарантирует безопасность через **`fn foo<T: Trait>(x: T)`**, требуя, чтобы тип реализовывал контракт. Apex v3.0 использует **`deps: { x: TraitModel }`** в паре с **номинальной проверкой брендов**.

- **Rust:** Компилятор проверяет, есть ли у типа нужный `impl`.
- **Apex:** Фабрика `create` проверяет, был ли инстанс в `deps` порожден именно от этого `TraitModel`.
  Это «защита от дурака» — вы не сможете подключить «аудио-кабель» в «розетку питания», даже если они оба выглядят как круглые штекеры.

##### 4. Варианты: Закрытые суммы (Unions)

Rust использует **`enum`** для создания типов, которые могут быть чем-то одним из списка. Apex v3.0 реализует это через **`create({ model: ApexUnion })`**.

- **Rust:** Перечисление вариантов, где каждый может нести свои данные.
- **Apex:** Словарь моделей (вариантов), где каждый — это изолированный `impl` со своим стейтом.
  Это «револьверный механизм» — архитектурная гарантия того, что в системе в один момент времени существует только одна активная реальность.

##### 5. Исключительность: Владение данными

В Rust в любой момент времени только **один вариант энама владеет памятью**. В Apex v3.0 только **один Core (логика режима) активен**, а остальные находятся в **High-Z (Z-состоянии)**.

- **Rust:** Если у вас `Option::Some`, то памяти под `None` просто нет.
- **Apex:** Если активен `Mode::A`, то логические связи `Mode::B` физически стерты из графа Effector.
  Это «энергоэффективность» — вы не тратите ресурсы на вычисления в скрытых или неактивных частях приложения.

##### 6. Деструкторы: Гарантированное уничтожение

Rust использует **`drop()`** при смене варианта энама или выходе из скоупа. Apex v3.0 использует **`clearNode()`** при переключении режима или выключении модели.

- **Rust:** Детерминированное освобождение ресурсов и памяти.
- **Apex:** Детерминированное уничтожение всех `sample`, `watch` и подписок дочерней модели.
  Это «гигиена графа» — полное отсутствие «зомби-логики» (когда скрытый компонент продолжает реагировать на события в фоне).

##### 7. Гарантии: Механизмы защиты

Rust полагается на **Compiler Checks** для предотвращения ошибок доступа. Apex v3.0 использует **Runtime Panics (Active Defense)**.

- **Rust:** Ошибка на этапе сборки.
- **Apex:** «Громкая ошибка» (исключение) при попытке обратиться к API выключенной модели.
  Это «принцип паники» — система лучше упадет с понятным стеком вызовов, чем позволит приложению работать в непредсказуемом, «отравленном» состоянии.

**Вывод:**
Это **Type-Safe State Machine Engine**, который позволяет писать фронтенд с надежностью системного ПО. Если архитектура Rust гарантирует отсутствие "Dangling Pointers" (висячих ссылок), то архитектура Apex гарантирует отсутствие "Zombie Logic" (висячих подписок и стейта).

## Part II. Bevy-like models

**ECS (Entity Component System)** — это доминирующий паттерн в современной разработке игр (в Rust это прежде всего движок **Bevy**).

Если ООП говорит «объект имеет данные и методы», а классический React говорит «компонент — это дерево», то ECS говорит: **«Мир — это плоская таблица данных, по которой бегают функции»**.

В контексте твоего **Apex v3.0**, ты уже неосознанно реализовал многие аспекты **"Static ECS"**. Давай разберем, какие крутые идеи оттуда можно забрать, чтобы сделать архитектуру еще мощнее.

---

### 1. Концепция: Bundle (Наборы компонентов)

В Bevy (Rust ECS) ты редко добавляешь компоненты по одному. Ты используешь **Bundles**.

- **Bundle** — это именованный набор компонентов, которые всегда идут вместе.
- Например, `PlayerBundle` = `Transform` (координаты) + `Mesh` (графика) + `RigidBody` (физика).

**Как это применить в Apex v3.0:**
Твоя модель, которая в `api` просто агрегирует другие модели, — это и есть **Bundle**.

**Идея:** Не пиши логику в «Компонентах» (данных), пиши логику в «Системах» (родительских моделях).

```typescript
// --- Components (Чистые данные / Dumb Models) ---
const Transform = model({ api: { $x: define.store(0), $y: define.store(0) } });
const Health = model({ api: { $hp: define.store(100) } });
const Sprite = model({ api: { skin: define.store('warrior') } });

// --- Bundle (Агрегация без логики) ---
// В ECS это называется Archetype
const PlayerBundle = model({
  api: {
    pos: Transform,
    hp: Health,
    render: Sprite,
  },
});
```

Это меняет подход к проектированию: ты создаешь маленькие, переиспользуемые "атомы" данных, а собираешь их в сущности (Entities) через композицию в `api`.

---

### 2. Концепция: Systems (Логика отдельно от всего)

В ECS данные (`Transform`) не имеют методов. Логика живет в **Системах** — функциях, которые запрашивают данные.
`fn movement_system(query: Query<(&mut Transform, &Velocity)>)`

**Как это применить в Apex v3.0:**
Твоя функция `impl` в родительской модели — это и есть **System**.
Она берет `api` (где лежат компоненты) и связывает их.

**Идея:** "Behavior as a Component".
Вместо того чтобы писать логику движения внутри модели `Player`, вынеси её в отдельную модель-контроллер (`PhysicsSystem`), которая принимает `Transform` в `deps`.

```typescript
// --- System (Чистая логика / Behavior) ---
// В Rust: fn physics_system(query: Query<&mut Transform>)
const PhysicsSystem = model({
  deps: {
    // System Query: "Мне нужно что-то, у чего есть координаты"
    target: Transform,
  },
  impl: ({ deps }) => {
    // Вся логика движения ТУТ.
    // Transform ничего не знает о том, как он двигается.
    setInterval(() => deps.target.$x.map((x) => x + 1), 1000);
  },
});

// --- World (Сборка) ---
const GameLevel = model({
  api: {
    // Entity
    player: PlayerBundle,
    // System attached to Entity
    physics: PhysicsSystem,
  },
  impl: ({ api }) => {
    // Linking System to Component
    create({
      model: PhysicsSystem,
      deps: { target: api.player.pos },
    });
  },
});
```

Это дает **сумасшедшую гибкость**: ты можешь отключить физику, просто сделав `physics.__.disable()`, и игрок застынет, но данные ($x, $y) останутся. В ООП тебе пришлось бы наследовать `Player` от `FrozenPlayer`.

---

### 3. Концепция: Resources (Глобальные синглтоны)

В Bevy есть сущности (Entities), а есть **Resources** — уникальные данные, существующие в единственном экземпляре (Время, Настройки, AssetManager).
`fn timer_system(time: Res<Time>)`

**Как это применить в Apex v3.0:**
Это твои **Shared Dependencies**.
Если ты создаешь `Logger` или `AuthService` на самом верху и прокидываешь вниз через `deps`, они ведут себя как Ресурсы в ECS.

**Идея:** Явное разделение в голове архитектора на:

1.  **Components**: То, из чего состоит фича (принадлежит ей).
2.  **Resources**: То, что фича использует (принадлежит миру).

---

### 4. Концепция: Change Detection (Реакция на изменения)

ECS очень эффективен, потому что системы могут просить: "Дай мне только те сущности, где `Transform` изменился".
`Query<&Transform, Changed<Transform>>`

**Как это применить в Apex v3.0:**
Это нативно встроено в Effector (`store.updates`, `sample({ clock: ... })`).
Но идея ECS в том, чтобы **минимизировать** холостые прогоны. Твой **Active Defense** (High-Z State) — это и есть реализация этой идеи. Когда компонент выключен, он выпадает из всех "Queries" (подписок).

---

### 5. Концепция: Plugins (Модульность)

В Bevy ты собираешь приложение из плагинов:
`app.add_plugins(DefaultPlugins).add_plugins(MyGamePlugin)`

**Как это применить в Apex v3.0:**
Твоя структура `api` + `create()` позволяет создавать **Feature Flags** на стероидах.

```typescript
// app_plugins.ts
const DefaultPlugins = define.union(null, {
  Production: prodParams,
  Debug: debugParams,
});

// app.ts
const App = model({
  api: {
    // Plugin
    core: CoreLogic,
    // Plugin
    ui: UIStack,
    // Plugin (Optional/Switchable)
    devtools: DevTools.active(IS_DEV),
  },
});
```

### Главный урок из Rust ECS для Apex:

**"Composition over Inheritance" (Композиция важнее наследования)**.

В Apex v2.0/3.0 ты фактически уничтожил наследование (`extends`). Ты заменил его на структурную композицию в `api`.

- Вместо `class User extends Entity`, ты делаешь `User = { entity: Entity }`.
- Вместо `class Player extends User`, ты делаешь `Player = { user: User, inventory: Inventory }`.

Это делает твой граф **плоским** и **предсказуемым**, как таблица базы данных (или архетипы в ECS).

**Итог:** Твой Apex v3.0 — это **Static Archetypal ECS**.

- **Static**, потому что схема `api` известна при компиляции (в отличие от Bevy, где компоненты можно добавлять динамически, в Apex они "припаяны" в Shell).
- **Archetypal**, потому что каждая модель определяет уникальную комбинацию компонентов.

Это очень надежная архитектура для UI, где структура экрана редко меняется динамически так хаотично, как в играх.

## Part III. The future for models

Твоя архитектура **Apex v3.0** (The Iron Graph) уже является **Turing-complete** (функционально полной) системой для управления состоянием. Она может выразить любой конечный автомат, любую иерархию и любой поток данных с безопасностью уровня системного языка.

Однако, если мы смотрим на удобство разработки больших приложений (DX) и сложные UI-паттерны, есть **4 направления**, которым Apex можно «обучить», не ломая философию, а дополняя её.

Это то, чего обычно не хватает "чистым" архитектурам при столкновении с реальностью.

---

### 1. Динамические Коллекции (Аналог `Vec<T>` в Rust)

Сейчас Apex v3.0 идеально подходит для **статических** структур (Страница -> Сайдбар -> Виджет). Но что, если у тебя список из 500 задач, и у каждой задачи есть своя сложная логика (режимы редактирования, анимации, локальные сторы)?

**Проблема:**
Создавать 500 статических моделей вручную (`todos: { 1: Model, 2: Model... }`) невозможно. Использовать обычный массив сторов (`$todos: Store<Todo[]>`) лишает тебя инкапсуляции логики (у каждого Todo не будет своего `impl` и жизненного цикла).

**Решение: `define.list`**
Это фабрика динамических инстансов. Она управляет массивом дочерних "чипов".

```typescript
// definition
const TodoItem = model({ ... });

const TodoList = model({
  api: {
    // В Rust это было бы items: Vec<TodoItem>
    items: define.list(TodoItem, { key: 'id' }),
    add: define.action<string>()
  },
  impl: ({ api }) => {
    // 1. Spawning (Рождение)
    sample({
      clock: api.add,
      target: api.items.spawn // Создает новый инстанс TodoItem, запускает его impl
    });

    // 2. Querying (Массовая работа)
    // "Собрать данные со всех активных детей"
    const $validCount = api.items.query(item => item.$isValid).filter(Boolean).length;
  }
});
```

- **Как в ECS:** Это спавн сущностей (Entities).
- **Safety:** Список владеет детьми. `items.remove(id)` вызывает `clearNode` (Destructor) для конкретной задачи.

---

### 2. Capabilities (Контекст / Environment)

В Rust, если тебе нужно прокинуть `Logger` через 10 слоев вниз, ты устанешь писать `deps` в каждой структуре.

**Проблема:**
Prop Drilling в `deps`.

**Решение: Context Injection (Ambient Capabilities)**
Мы можем научить `create` принимать "Контекст окружения". Это работает как `Provider` в React, но строго типизировано.

```typescript
// definition
const LogCap = define.capability(LoggerModel); // Тип токена

// root impl
create({
  model: Root,
  // Внедряем в "Эфир"
  caps: [provide(LogCap, loggerInstance)],
});

// child (level 10 deep) impl
const DeepChild = model({
  impl: ({ useCapability }) => {
    // Магия: достаем из контекста, не требуя этого явно в deps родителя
    const logger = useCapability(LogCap);
    logger.log('Hello from deep');
  },
});
```

Это отход от "чистой" механики, но для DX в энтерпрайзе это часто необходимость.

---

### 3. Middleware (Трейты для Фабрики)

В Rust есть экосистема **Tower** (для серверов), где ты можешь обернуть любой сервис в слой логгирования, таймаутов или метрик, не меняя сам сервис.

**Проблема:**
Ты хочешь добавить телеметрию (Sentry / Analytics) ко всем экшенам во всех моделях приложения. Писать это в каждом `impl` — безумие.

**Решение: Factory Middleware**
Так как `create()` — это единственный вход, мы можем перехватывать создание инстансов.

```typescript
// config/telemetry.ts
const telemetryLayer = (blueprint, instance) => {
  // Автоматически вешаем логгер на все Actions этой модели
  for (const key in instance.api) {
    if (is.event(instance.api[key])) {
      instance.api[key].watch((p) => sendToSentry(blueprint.name, key, p));
    }
  }
  return instance;
};

// usage
create(AppModel, { middleware: [telemetryLayer] });
```

---

### 4. Интроспекция (DevTools Visualization)

Поскольку твоя архитектура — это **"Железный Граф"** (статическая схема соединений), ты можешь генерировать визуальные схемы автоматически.

**Чему научить:**

- Экспортировать JSON-граф из `root.__.inspect()`.
- Показать это в виде схемы (как в FPGA CAD системах или Blueprints в Unreal Engine).

Ты сможешь видеть не просто "текущий стейт" (как в Redux DevTools), а **"схему проводки"**:

- Какой провод идет от `Auth.api.submit`?
- Куда он входит? В `ApiRequest.input`.
- Почему кнопка не работает? Потому что модель в режиме `High-Z`.

Это превратит Apex из библиотеки в платформу.

---

### Итог: Что уже есть vs Что можно добавить

| Фича              | Apex v3.0 (Сейчас)                | Что можно добавить                  |
| :---------------- | :-------------------------------- | :---------------------------------- |
| **Структура**     | Статическая иерархия (Structs)    | Динамические списки (`Vec<Struct>`) |
| **Связи**         | Строгие Explicit Deps             | Неявный контекст (Capabilities)     |
| **Cross-cutting** | Ручная обертка                    | Middleware для фабрики              |
| **Debug**         | Ошибки в консоли (Active Defense) | Визуальный редактор/инспектор схемы |

Твоя текущая версия **идеальна для ядра**. То, что я перечислил выше — это "обвес" (stdlib), который делает работу приятной, когда проект разрастается до тысяч модулей.

Самое критичное для начала — это **пункт 1 (Динамические списки)**. Без этого строить UI со списками будет больно. Всё остальное — по мере роста.
