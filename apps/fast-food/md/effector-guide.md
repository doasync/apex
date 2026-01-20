# Guide to Effector

### An In-Depth Architectural Analysis

**Abstract:** This document provides a comprehensive summary and architectural
analysis of Effector, a reactive state management library for JavaScript
applications. Tailored for senior software engineers, this guide eschews a
superficial API reference in favor of an in-depth exploration of the library's
core philosophy, design patterns, performance characteristics, and advanced use
cases. We will deconstruct the fundamental concepts of units, reactive data
flow, and isolated contexts, comparing them to established paradigms like Redux
and MobX. The focus will remain on the "why" behind Effector's design, its
implications for building scalable, maintainable, and testable enterprise-grade
applications, and the nuances required for production implementation, including
server-side rendering, testing strategies, and team adoption.

---

## **Part I: The Philosophical Foundation**

### **Chapter 1: The Effector Paradigm - A Shift in State Management**

At its core, Effector is not merely another state management library; it is an
embodiment of a specific architectural paradigm rooted in functional reactive
programming (FRP) and data-flow principles. For a senior engineer accustomed to
patterns from libraries like Redux or MobX, understanding this philosophical
underpinning is paramount to leveraging Effector effectively.

#### **1.1. From Imperative Mutation to Declarative Reactions**

The most significant mental shift required when adopting Effector is moving from
an imperative to a declarative model.

- **Imperative Model (e.g., Redux Thunks):** In this model, the developer
  explicitly orchestrates a sequence of state changes. A typical asynchronous
  action involves dispatching a "start" action, executing a promise, and then
  dispatching either a "success" or "failure" action. The developer is
  responsible for the _how_ and _when_ of each state transition. This leads to
  verbose, often boilerplate-heavy code that describes the process step-by-step.

- **Declarative Model (Effector):** Effector abstracts this orchestration away.
  Instead of describing the sequence of actions, the developer declares the
  _relationships_ between different parts of the system. You define what happens
  _when_ an event occurs, what state is _derived from_ another, and how effects
  are _triggered_. Effector's reactive kernel then manages the execution flow,
  ensuring that dependencies are updated automatically and efficiently. This
  shifts the developer's focus from managing the process to defining the
  system's structure.

**Nuance for Seniors:** This is more than just syntactic sugar. The declarative
model fundamentally changes how you reason about your application. Logic is no
longer contained within long, procedural functions but is distributed across a
graph of interconnected, independent units. This makes the system more resilient
to change, as modifying one part of the graph has predictable, localized
consequences, rather than potentially breaking a long chain of imperative
commands.

#### **1.2. The Core Philosophy: Separation of Concerns**

Effector's design is built upon a strict separation of concerns, which it
enforces through its core primitives. This is a familiar concept, but Effector
provides a specific, opinionated implementation of it.

- **Business Logic vs. UI Logic:** Effector's primary goal is to provide a
  framework for describing the business logic of an application, completely
  independent of the UI. The UI's role is simplified to two things:

  1.  Displaying state derived from Effector stores.
  2.  Triggering Effector events in response to user interactions. This makes
      the core application logic portable, framework-agnostic, and easier to
      test in isolation.

- **State vs. Events vs. Side Effects:** Effector provides distinct primitives
  for each of these concerns:
  - **State (`Store`):** The "what is." It represents the application's data at
    a given point in time. It is a reactive value container.
  - **Events (`Event`):** The "what happened." They are signals of intent or
    occurrences. They carry data but hold no state themselves. They are the
    entry points for data into the reactive system.
  - **Side Effects (`Effect`):** The "how to interact with the outside world."
    They encapsulate asynchronous operations, API calls, or any interaction that
    is not a pure function.

**Nuance for Seniors:** This tripartite separation is stricter than in many
other libraries. For example, in Redux, an "action" can be both a signal of
intent and, via thunks, the container for a side effect. In Effector, this is
disallowed. An `Event` can _trigger_ an `Effect`, but it cannot perform the side
effect itself. This enforced separation leads to cleaner, more predictable data
flows.

#### **1.3. The Principle of Atomic State**

Unlike Redux, which promotes a single, monolithic state tree, Effector strongly
encourages the use of many small, independent, or "atomic" stores.

- **Single Store (Redux):** A single object represents the entire application
  state. This simplifies time-travel debugging and state serialization but can
  lead to performance issues (requiring memoized selectors like `reselect`) and
  organizational challenges as the application grows. Every action results in a
  new root state object, and all connected components are potentially
  re-evaluated.

- **Atomic Stores (Effector):** Each logical piece of data resides in its own
  store (e.g., `$currentUser`, `$posts`, `$isLoading`). This has several
  profound architectural implications:
  1.  **Granular Updates:** When a store updates, only the units and UI
      components that depend _specifically on that store_ are re-evaluated. This
      provides exceptional performance out of the box without the need for
      manual memoization in most cases.
  2.  **Decentralized Logic:** Business logic is co-located with the data it
      pertains to, rather than being centralized in a single set of reducers.
      This aligns well with domain-driven design and feature-sliced
      architectures.
  3.  **Composable State:** Instead of selecting slices from a large tree, you
      build up complex state by `combine`-ing atomic stores. This is a
      "bottom-up" approach to state composition, as opposed to Redux's
      "top-down" selection.

**Nuance for Seniors:** The shift to atomic stores requires a change in thinking
about state shape. The goal is not to create a single, perfectly normalized
database-like structure, but rather to model the application's state as a
collection of independent, reactive values that can be composed as needed. This
can feel less structured initially but offers far greater flexibility and
performance at scale.

---

## **Part II: The Core Primitives - A Deep Dive**

This section provides an exhaustive analysis of Effector's core units: `Store`,
`Event`, and `Effect`. We will explore their APIs, but more importantly, their
architectural role and the nuances of their usage in production systems.

### **Chapter 2: `Store` - The Reactive State Container**

A `Store` is the fundamental unit for holding state in Effector. It is a
reactive container for a value that changes over time.

#### **2.1. Creation and Naming Conventions**

A store is created with `createStore(initialValue)`.

```typescript
const $counter = createStore(0);
const $user = createStore<User | null>(null);
```

The `$` prefix is a strong, community-enforced convention. It visually
distinguishes stores from other variables, immediately signaling that you are
dealing with a reactive value, not a static one. This small convention
significantly improves code readability in a large Effector codebase.

#### **2.2. The Principle of Immutability**

Effector's stores are built on the principle of immutability. When a store is
updated, you must return a _new_ value. Effector uses strict equality (`===`) to
check if the state has changed. If the new value is strictly equal to the old
one, no update is triggered.

**Correct Usage:**

```typescript
// For arrays
$users.on(userAdded, (users, newUser) => [...users, newUser]);

// For objects
$user.on(nameChanged, (user, newName) => ({ ...user, name: newName }));
```

**Incorrect Usage (Anti-Pattern):**

```typescript
// This will NOT trigger an update because the array reference is the same.
$users.on(userAdded, (users, newUser) => {
  users.push(newUser);
  return users;
});
```

**Nuance for Seniors:** This is a critical performance feature. By preventing
updates for identical values, Effector avoids unnecessary re-computations down
the dependency chain. For complex, nested objects, direct mutation is a common
source of bugs. While Effector doesn't freeze objects, adhering to immutability
is essential. For deeply nested state, using a library like `immer` within an
`.on()` handler is a valid and common pattern to simplify updates while
maintaining immutability.

#### **2.3. State Updates: The `.on()` and `.reset()` Methods**

The primary way to update a store is by subscribing it to an `Event` or `Effect`
using the `.on()` method.

```typescript
$counter.on(incremented, (currentValue) => currentValue + 1);
$user.on(userFetchedFx.doneData, (_, userPayload) => userPayload);
```

- The `.on()` method takes a "trigger" unit and a "reducer" function.
- The reducer receives the store's current state as its first argument and the
  trigger's payload as its second.
- It must return the new state. If it returns `undefined` or the same state, the
  update is skipped.

The `.reset()` method provides a convenient way to revert a store to its initial
state.

```typescript
const formCleared = createEvent();
const formSubmitted = createEvent();
$form.reset(formCleared, formSubmitted); // Can take multiple triggers
```

**Nuance for Seniors:** The `.on()` method allows a single store to react to
multiple, different triggers. This is a powerful pattern for consolidating state
logic. A single store can be updated by user actions (`Event`), the result of an
API call (`Effect.doneData`), or even changes in another store.

#### **2.4. Derived Stores: The Power of `.map()` and `combine()`**

Derived state is a cornerstone of reactive programming, and Effector provides
two primary tools for it:

- **`.map(fn)`:** Creates a new store whose value is derived from a single
  source store. The mapping function is only re-run when the source store's
  value changes.

  ```typescript
  const $fullName = createStore('John Doe');
  const $initials = $fullName.map((name) =>
    name
      .split(' ')
      .map((part) => part[0])
      .join(''),
  ); // $initials will be 'JD'
  ```

- **`combine(...stores, fn)`:** Creates a new store derived from the values of
  multiple source stores. The `combine` function is highly optimized; its
  reducer is only called when one of the source stores changes, and it batches
  updates. If multiple source stores update in the same "tick," the reducer is
  only called once with the final values.

  ```typescript
  const $firstName = createStore('John');
  const $lastName = createStore('Doe');
  const $fullName = combine(
    $firstName,
    $lastName,
    (first, last) => `${first} ${last}`,
  );
  ```

**Architectural Implication:** Derived stores should be your default tool for
computed data. Avoid calculating derived values inside your UI components. By
defining these relationships at the business logic layer, you create a more
efficient, testable, and reusable system. The UI simply subscribes to the final,
computed store (`$initials`, `$fullName`).

#### **2.5. Reading Store Values: `useUnit` vs. `getState`**

- **`useUnit` (in React/Vue/Solid):** This is the **correct and recommended**
  way to read a store's value within a UI component. It subscribes the component
  to the store, ensuring it re-renders on updates. It also correctly handles
  `Scope` for SSR and testing.

- **`.getState()`:** This method provides a "snapshot" of the store's current
  value. It is **synchronous and non-reactive**. It should **NEVER** be used in
  your application's business logic, as this breaks the reactive data flow and
  can lead to race conditions. Its only legitimate use cases are:
  1.  **Testing:** To assert a store's final state after a series of operations.
  2.  **Integration with non-Effector libraries:** When you need to pass a
      static value to a third-party tool.
  3.  **Debugging:** For quick inspection in the console.

**Nuance for Seniors:** The temptation to use `.getState()` to solve a complex
data dependency is a significant anti-pattern. If you find yourself needing it,
it's a sign that your data flow is not correctly defined. The solution is almost
always to restructure your logic using `sample` to get the value from the store
at the exact moment it's needed.

### **Chapter 3: `Event` - The Declarative Signal**

An `Event` is the primary mechanism for introducing data and signaling intent
into the Effector system. It is a function-like object that, when called, pushes
a payload into the reactive graph.

#### **3.1. The Role of an Event**

An `Event` is a declaration that "something happened." It is intentionally
simple and holds no logic itself.

- **User Actions:** `buttonClicked`, `formSubmitted`
- **System Events:** `appMounted`, `routeChanged`
- **Data Payloads:** `userProfileReceived`, `errorOccurred`

Events can be created with or without a payload type:

```typescript
const pageLoaded = createEvent(); // Payload is void
const userNameChanged = createEvent<string>(); // Payload is a string
```

#### **3.2. Event Composition: `map`, `filter`, `prepend`**

Events are composable, allowing you to create complex, declarative data flows.

- **`.map(fn)`:** Creates a _new, derived event_ that fires after the source
  event, with a transformed payload.

  ```typescript
  const formSubmitted = createEvent<FormData>();
  const userEmailSubmitted = formSubmitted.map((formData) =>
    formData.get('email'),
  );
  ```

- **`.filter({ fn })`:** Creates a _new, derived event_ that fires only if the
  payload of the source event passes the filter predicate.

  ```typescript
  const keyPressed = createEvent<KeyboardEvent>();
  const enterKeyPressed = keyPressed.filter({
    fn: (event) => event.key === 'Enter',
  });
  ```

- **`.prepend(fn)`:** This is the inverse of `.map()`. It creates a _new,
  callable event_ that, when called, transforms its payload and then calls the
  _original_ event. This is extremely useful for creating more specific,
  user-friendly APIs for a generic underlying event.

  ```typescript
  // Generic event for logging
  const logReceived = createEvent<{
    level: 'info' | 'warn' | 'error';
    message: string;
  }>();

  // Specific, user-friendly events created with prepend
  const infoLogged = logReceived.prepend((message: string) => ({
    level: 'info',
    message,
  }));
  const errorLogged = logReceived.prepend((error: Error) => ({
    level: 'error',
    message: error.message,
  }));

  infoLogged('User logged in'); // Calls logReceived with the structured payload
  errorLogged(new Error('API failed'));
  ```

**Architectural Implication:** Use `prepend` to create a clean, intention-driven
API for your modules. The internal logic can rely on a single, generic event
(`logReceived`), while the public-facing API exposes several specific,
easy-to-use events.

#### **3.3. `merge` and `split` for Advanced Flow Control**

- **`merge([...units])`:** Creates a new event that fires whenever _any_ of the
  source units fire. It unifies multiple data streams into one.

  ```typescript
  const userUpdated = createEvent<User>();
  const adminUpdated = createEvent<Admin>();
  const anyUserTypeUpdated = merge([userUpdated, adminUpdated]);
  ```

- **`split(source, { case1: predicate1, ... })`:** This is the inverse of
  `merge`. It takes a single source unit and routes its payload to different
  output events based on predicates. It's a reactive `switch` statement.

  ```typescript
  const messageReceived = createEvent<Message>();

  const { userMessage, systemMessage, errorMessage } = split(messageReceived, {
    userMessage: (message) => message.type === 'user',
    systemMessage: (message) => message.type === 'system',
    errorMessage: (message) => message.type === 'error',
  });

  // Now you can subscribe to each specific message type
  userMessage.watch(handleUserMessage);
  ```

**Nuance for Seniors:** `split` is a powerful tool for separating concerns.
Instead of having a single large handler with an `if/else` or `switch` block,
you can declaratively route data to different, independent processing pipelines.
This improves modularity and testability.

### **Chapter 4: `Effect` - The Asynchronous Workhorse**

An `Effect` is a container for side effects, most commonly asynchronous
operations like API calls. It automatically manages the lifecycle of these
operations, providing state for pending status and events for success and
failure.

#### **4.1. The Structure of an Effect**

An `Effect` is created with a handler function. This function can be synchronous
or asynchronous.

```typescript
const fetchUserFx = createEffect(async (userId: string): Promise<User> => {
  const response = await fetch(`/api/users/${userId}`);
  if (!response.ok) throw new Error('Request failed');
  return response.json();
});
```

The effect is a callable unit, just like an event: `fetchUserFx('user-123')`.

#### **4.2. Automatic State and Event Derivation**

This is the most powerful feature of effects. For every effect, Effector
automatically creates several derived units:

- **`.pending` (`Store<boolean>`):** A store that is `true` while the effect is
  running. Extremely useful for showing loading indicators in the UI.
- **`.inFlight` (`Store<number>`):** A store that tracks the number of
  concurrent executions of the effect. Useful for rate limiting or displaying a
  count of active requests.
- **`.done` (`Event<{ params, result }>`):** An event that fires upon successful
  resolution of the handler. The payload contains the original `params` and the
  `result`.
- **`.fail` (`Event<{ params, error }>`):** An event that fires when the handler
  rejects or throws an error. The payload contains the original `params` and the
  `error`.
- **`.finally` (`Event<{ status, ... }>`):** An event that fires on both success
  and failure.
- **`.doneData` and `.failData`:** Convenience events that carry only the
  `result` or `error` respectively, simplifying subscriptions.

**Architectural Implication:** This built-in state management eliminates a huge
amount of boilerplate code. You no longer need to manually manage `isLoading`,
`error`, and `data` states for every API call. The logic is declarative:

```typescript
const $user = createStore(null).on(fetchUserFx.doneData, (_, user) => user);
const $isLoading = fetchUserFx.pending;
const $error = createStore(null).on(
  fetchUserFx.failData,
  (_, error) => error.message,
);
```

The UI can then subscribe to these three stores to render a complete, robust
data-fetching component.

#### **4.3. `attach`: Creating Specialized Effects**

The `attach` function is a powerful tool for creating new effects based on
existing ones. It allows you to "pre-fill" some of the parameters of a base
effect, often by sourcing them from a store.

**Use Case:** Imagine a generic `authorizedRequestFx` that needs an auth token
for every call. Instead of passing the token manually every time, you can create
specialized effects.

```typescript
const $authToken = createStore<string | null>(null);

// A generic effect that makes an authorized request
const authorizedRequestFx = createEffect(
  async ({ token, path, body }: { token: string; path: string; body: any }) => {
    // ... API call logic using the token
  },
);

// A specialized effect for fetching the user profile
const fetchUserProfileFx = attach({
  effect: authorizedRequestFx,
  source: $authToken,
  mapParams: (userId: string, token) => ({
    // (params, source)
    token,
    path: `/users/${userId}`,
    body: undefined,
  }),
});

// Now, calling the specialized effect is simple and clean
fetchUserProfileFx('user-123'); // The auth token is automatically read from $authToken
```

**Nuance for Seniors:** `attach` is a form of dependency injection at the
business logic layer. It allows you to create highly reusable, generic base
effects (like `authorizedRequestFx`) and then create specific, context-aware
effects without rewriting logic. This promotes DRY principles while maintaining
clear dependencies.

---

## **Part III: The Reactive Glue - Mastering Data Flow**

The true power of Effector is unlocked by understanding how to connect its core
units. This section focuses on the operators that form the "glue" of the
reactive system, with a deep dive into `sample`.

### **Chapter 5: `sample` - The Heart of Effector**

`sample` is the most critical operator for orchestrating data flow. It allows
you to declaratively create dependencies between units, trigger actions based on
events, and source data from stores at the precise moment it's needed. Prefer
`sample` with `filter` over deprecated `guard`.

#### **5.1. The `sample` Formula**

This is the swiss knife. The mental model for `sample` is: **"When `clock`
fires, take the latest value from `source`, filter the data with `filter`,
transform the with `fn`, and send it to `target`."**

Simplified pseudo type:

```
config: {
  clock?: Unit | Unit[],
  source?: Unit | Unit[] | { [key: string]: Unit },
  fn?: (source: SourceValue, clock: ClockValue) => Target
  filter?: Store<boolean> | (source: SourceValue, clock: ClockValue) => boolean,
  target?: Unit | Unit[],
}
```

```typescript
type Tuple<T = unknown> = [T?, ...T[]];
type Combinable = { [key: string]: Store<any> } | Tuple<Store<any>>;
type Source<A> = Unit<A> | Combinable;
type Clock<B> = Unit<B> | Tuple<Unit<any>>;
type Target = UnitTargetable<any> | Tuple<any>;

export function sample<
  A,
  X extends GetSource<S>,
  B = any,
  S extends Source<A> = Source<A>,
  C extends Clock<B> = Clock<B>,
  T extends Target = Target,
>(config: {
  source?: S; // The data source. An Event, Effect, or Store.
  clock?: C; // The trigger unit. An Event, Effect, Store.
  filter?: (source: GetSource<S>, clock: GetClock<C>) => source is X;
  fn?: (source: GetSource<S>, clock: GetClock<C>) => T;
  target?: MultiTarget<T, X>; // The destination
}): T;
```

#### **5.2. Solving Race Conditions**

**The Problem (Imperative approach):**

```typescript
const $form = createStore({ name: '' });
const submitClicked = createEvent();

submitClicked.watch(() => {
  const formData = $form.getState(); // Unsafe!
  // By the time this watch runs, $form might have already changed again.
  // This is a race condition.
  submitFormFx(formData);
});
```

If you find yourself needing .getState(), you might be doing something wrong!
Avoid imperative state access using .getState() in business logic. Prefer sample
over .getState().

**The Solution (`sample`):**

```typescript
sample({
  clock: submitClicked,
  source: $form,
  target: submitFormFx,
});
```

`sample` guarantees that it will use the value of `$form` _at the exact moment
`submitClicked` was fired_. It provides transactional consistency for your data
flows.

#### **5.3. Advanced `sample` Configurations**

- **`fn` for Data Transformation:** You can provide a function to transform the
  data from `source` and `clock` before it's sent to `target`.

  ```typescript
  sample({
    clock: userLoggedIn, // Payload is User
    source: $settings, // Value is Settings
    fn: (settings, user) => ({
      // (sourceValue, clockPayload)
      userId: user.id,
      theme: settings.theme,
    }),
    target: applyUserPreferencesFx,
  });
  ```

- **`filter` for Conditional Execution:** You can provide a store or a predicate
  function to conditionally block the `sample` from firing.

  ```typescript
  const $isFormValid = createStore(false);

  sample({
    clock: submitClicked,
    source: $form,
    filter: $isFormValid, // Only fires if $isFormValid is true
    target: submitFormFx,
  });
  ```

- **Multiple Sources and Clocks:** You can provide arrays of units for `source`
  and `clock`. The `clock` will fire if _any_ of its units fire. The `source`
  will be an object or array of the latest values from all its source stores.

  ```typescript
  sample({
    clock: [formSubmitted, enterKeyPressed],
    source: { form: $form, user: $currentUser },
    target: submitDataFx,
  });
  ```

- **Omitting `target` to Create a Derived Unit:** If `target` is omitted,
  `sample` returns a new unit (an `Event` or a `Store`). This is an alternative,
  and often more powerful, way to create derived state compared to `.map()` or
  `combine()`.

  ```typescript
  // This creates a new event that fires with the user's name when the button is clicked.
  const showUserName = sample({
    clock: buttonClicked,
    source: $userName,
  });
  ```

**Architectural Implication:** `sample` is the primary tool for composition.
Your application logic should be a network of `sample` calls connecting your
stores, events, and effects. This creates a fully declarative, traceable, and
predictable system. Avoid imperative logic inside `.watch()` or component
lifecycle methods; express it with `sample` instead.

### **Chapter 6: `guard` and `split` - Conditional Flow Control**

While `sample` with `filter` can handle basic conditional logic, `guard`
(deprecated but illustrative) and `split` provide more powerful tools for
routing data flows.

- **`guard` (Deprecated):** This was a more explicit API for conditional
  sampling. It's now recommended to use `sample({ filter })` instead, as it's
  more versatile.

- **`split`:** This is the primary tool for routing a single data stream into
  multiple, mutually exclusive paths. It's a reactive `switch` statement.

  ```typescript
  const messageReceived = createEvent<Message>();

  const { user, system, error } = split(messageReceived, {
    user: (msg) => msg.type === 'user',
    system: (msg) => msg.type === 'system',
    error: (msg) => msg.type === 'error',
  });
  // The special `__` key can be used for a default case.

  // Now, each output is a separate event stream that can be handled independently.
  sample({ clock: user, target: displayUserMessage });
  sample({ clock: system, target: processSystemNotification });
  sample({ clock: error, target: logError });
  ```

**Nuance for Seniors:** `split` is an excellent tool for implementing state
machines. The source event represents a state transition trigger, and the
`split` cases represent the possible target states or actions based on the
current state and payload. This keeps state machine logic clean, declarative,
and easy to test.

---

## **Part IV: The Application Layer**

This section explores how to structure a full application using Effector,
focusing on isolated contexts (`Scope`) for SSR and testing, and deep
integration with React.

### **Chapter 7: `Scope` - The Power of Isolated Contexts**

`Scope` is arguably Effector's most advanced and powerful feature, enabling true
state isolation.

#### **7.1. The Problem `Scope` Solves**

In a server-side rendering (SSR) environment, multiple user requests are handled
concurrently by the same Node.js process. If you use a global state manager, the
state from one user's request can leak into another's, causing catastrophic data
integrity and security issues. `Scope` solves this by creating a completely
isolated "instance" of your Effector application for each request.

#### **7.2. The SSR Lifecycle with `Scope`**

1.  **`fork()` on the Server:** For each incoming request, you create a new
    `Scope`.

    ```typescript
    // On the server, for each request:
    const scope = fork();
    ```

2.  **Populate Initial State:** You can pre-populate the scope with initial
    values, such as data from a database or session.

    ```typescript
    const scope = fork({
      values: [
        [$currentUser, await getUserFromSession(req)],
        [$route, { path: req.path }],
      ],
    });
    ```

3.  **Run Logic with `allSettled()`:** This crucial function triggers a unit
    within a specific scope and returns a promise that resolves only after all
    resulting computations and effects have completed. This is how you wait for
    your server-side data fetching to finish.

    ```typescript
    await allSettled(pageLoaded, {
      scope,
      params: { page: 'dashboard' },
    });
    ```

4.  **`serialize()` the State:** Once all effects are settled, `serialize()`
    captures the state of all stores within the scope into a plain JavaScript
    object. This object is safe to `JSON.stringify`.

    ```typescript
    const finalState = serialize(scope);
    // finalState will look like: { "store1_sid": "value1", "store2_sid": 123 }
    ```

5.  **Hydrate on the Client:** The serialized state is sent to the client (e.g.,
    in a `<script>` tag). On the client, you `fork()` a new scope and use the
    `values` option to "hydrate" it with the server-rendered state.

    ```typescript
    // On the client:
    const scope = fork({
      values: window.__INITIAL_STATE__,
    });
    ```

**The Role of SIDs (Stable IDs):** For `serialize` and `hydrate` to work,
Effector needs a way to match the server-side stores to the client-side stores.
This is done using a Stable ID (`sid`), a unique string identifier for each
unit. These are automatically generated by the `effector/babel-plugin` or
`@effector/swc-plugin`, which is why using one of them is **mandatory for SSR**.

#### **7.3. Testing with `Scope`**

`Scope` revolutionizes testing. Each test case can run in its own pristine,
isolated scope.

- **Mocking Effects:** The `handlers` option in `fork` allows you to provide
  mock implementations for effects on a per-scope basis.

  ```typescript
  test('login should succeed with correct credentials', async () => {
    const scope = fork({
      handlers: [
        [loginFx, async (credentials) => ({ id: '1', name: 'Test User' })],
      ],
    });

    await allSettled(loginFx, { scope, params: { user: 'test', pass: '123' } });

    // A valid use of
    expect(scope.getState($isAuthenticated)).toBe(true);
    expect(scope.getState($currentUser)?.name).toBe('Test User');
  });
  ```

#### **7.4. The "Scope Loss" Problem and `scopeBind`**

This is a critical nuance for senior engineers. Asynchronous operations in
JavaScript (like `setTimeout`, `addEventListener` callbacks) break the execution
context. If you call an Effector event from within such a callback, Effector
won't know which `Scope` it belongs to and will default to the global scope,
leading to bugs in SSR/testing environments.

**The Solution:** `scopeBind(unit)` creates a new function that is permanently
bound to the `Scope` in which `scopeBind` was called.

```typescript
const startTimerFx = createEffect(() => {
  // WRONG: tick() will be called in the global scope.
  // setInterval(() => tick(), 1000);

  // CORRECT: bind tick to the current scope.
  const boundTick = scopeBind(tick);
  setInterval(() => boundTick(), 1000);
});
```

**Best Practice:** The `useUnit` hook in `effector-react` automatically handles
this binding for you. You should almost never need `scopeBind` in your component
code if you are using `useUnit`. It's primarily for effects or integrations that
deal with external asynchronous APIs.

### **Chapter 8: React Integration Patterns**

Effector's React bindings (`effector-react`) provide hooks to connect the
reactive core to the UI layer efficiently.

#### **8.1. `useUnit` - The Universal Hook**

`useUnit` is the modern, recommended hook for all interactions. It can take a
single unit, an array of units, or a shape (object) of units.

- **For Stores:** It subscribes the component and returns the current value.
- **For Events/Effects:** It returns a memoized, scope-bound function to be used
  in event handlers.

```typescript
const { user, isLoading, onSave } = useUnit({
  user: $user,
  isLoading: saveUserFx.pending,
  onSave: saveUserFx,
});
```

#### **8.2. `useList` - Optimized List Rendering**

`useList($store, (item, index) => <Component />)` is a specialized hook for
rendering lists from a store containing an array. It is highly optimized:

- It memoizes each rendered item.
- It only re-renders items that have actually changed, even if the entire source
  array gets a new reference.
- It handles keys automatically.

This is far more performant than a simple `.map()` inside a component that
subscribes to the whole array store.

#### **8.3. `useStoreMap` - Granular Subscriptions**

When a component only needs a small, computed piece of data from a large store,
`useStoreMap` is the tool of choice. It prevents the component from re-rendering
when other, irrelevant parts of the source store change.

```typescript
// Component only re-renders when the specific user's name changes.
const UserName = ({ userId }) => {
  const name = useStoreMap({
    store: $users, // A large store of all users
    keys: [userId],
    fn: (users, [id]) => users[id]?.name || 'Loading...',
  });
  return <span>{name}</span>;
};
```

#### **8.4. `Gate` - Bridging React Props and Effector State**

A `Gate` is a special component/hook that synchronizes React props with an
Effector store. Its state (`Gate.state`) reflects the props of the currently
mounted component. It also provides `.open` and `.close` events that fire on
mount and unmount.

**Use Case:** Passing route parameters from a router (like React Router) into
the Effector data layer to trigger data fetching.

```typescript
const UserPageGate = createGate<{ userId: string }>();

// When the gate is mounted or its props change, fetch the user.
sample({
  clock: UserPageGate.state,
  fn: ({ userId }) => userId,
  target: fetchUserFx,
});

// In the React component for /users/:userId
const UserPage = () => {
  const { userId } = useParams();
  useGate(UserPageGate, { userId });

  // ... render logic
};
```

---

## **Part V: Production & Ecosystem**

This final part covers the practical aspects of running Effector in production,
including testing, tooling, and ecosystem libraries.

### **Chapter 9: Advanced Testing Strategies**

Building on the `Scope`-based testing foundation, we can devise more advanced
strategies.

- **Integration Testing:** Create scopes that mock only the outermost
  dependencies (e.g., the `fetch` API) but use the real implementations for all
  internal effects. This allows you to test the entire data flow of a feature.
- **Property-Based Testing:** Use libraries like `fast-check` to generate
  hundreds of random inputs and assert that your Effector model's invariants
  always hold true, regardless of the sequence of events.
- **End-to-End Workflow Testing:** Chain `allSettled` calls to simulate a
  complete user journey (e.g., add to cart -> checkout -> payment ->
  confirmation) within a single test, asserting the state at each step.

### **Chapter 10: Build Tooling - Babel & SWC Plugins**

Using the official Babel or SWC plugin is **not optional** for any serious
Effector project, especially one involving SSR.

- **Primary Function: SID Generation:** As explained, this is essential for
  `serialize`/`hydrate`. The plugins generate stable, unique IDs for every unit
  based on its file location and variable name.
- **Debugging Enhancements:** The plugins also inject the unit's name into its
  configuration, which provides much clearer error messages and logging.
- **Factory Support:** For custom abstractions (e.g., a `createForm` function
  that creates multiple stores and events internally), you must tell the plugin
  about these "factories" in its configuration. This allows the plugin to
  correctly prefix the SIDs of the inner units, ensuring they remain unique
  across different instances of the factory.

### **Chapter 11: The Effector Ecosystem**

The core Effector library is intentionally minimal. The ecosystem provides
powerful, high-quality libraries for common patterns.

- **`patronum`:** A "Swiss Army knife" utility library. It provides ready-made
  solutions for common tasks like debouncing, throttling, and complex
  conditional logic (`condition`, `every`, `some`). Senior engineers should look
  to `patronum` first before building custom solutions for these patterns.
- **`farfetched`:** A high-level library for data fetching built on top of
  Effector. It provides concepts like `Query` and `Mutation`, which handle
  caching, request deduplication, and stale-while-revalidate logic out of the
  box. For applications with complex data-fetching requirements, `farfetched`
  can save a significant amount of development time.
- **`atomic-router`:** A view-library-agnostic router that integrates deeply
  with Effector's reactive principles. It treats routes as first-class citizens,
  allowing you to build data flows that react to route changes declaratively.
- **`effector-forms`:** A library for managing complex form state, including
  validation, dirty states, and submission logic, all within the Effector
  paradigm.

---

## **Conclusion: An Architectural Verdict**

Effector is a powerful, mature, and highly-performant state management solution
that is exceptionally well-suited for complex, long-lived frontend applications.
Its strength lies in its philosophical consistency and the powerful abstractions
it provides.

For senior engineers, Effector offers:

1.  **A Robust Architectural Framework:** The principles of atomic stores,
    unidirectional data flow, and strict separation of concerns provide a solid
    foundation for scalable applications.
2.  **Unparalleled Testability:** The `Scope` API enables true unit and
    integration testing with complete isolation, a feature unmatched by most
    other state managers.
3.  **Performance by Design:** Granular reactivity and batched updates mean that
    applications are performant by default, without the need for extensive
    manual optimization.
4.  **Declarative Power:** Operators like `sample` and `split` allow developers
    to describe complex business logic in a clean, declarative, and highly
    composable way, reducing boilerplate and improving maintainability.

The primary investment required is a mental one: to unlearn the imperative
patterns of older libraries and embrace the reactive, data-flow-oriented
paradigm. For teams willing to make this investment, Effector provides the tools
to build some of the most robust, testable, and maintainable frontend systems
possible today. It is a state manager designed not just for building UIs, but
for architecting entire applications.
