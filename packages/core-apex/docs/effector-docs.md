## PART I: THE KINETIC MANIFESTO

### Chapter 1: The Reactive Mindset

You have been lied to.

For years, frontend development has been sold to you as "Component State." You were told to shove your business logic, your data fetching, and your complex decision trees inside the visual layer—inside React components, inside `useEffect`, inside specific framework lifecycles.

This is a structural failure. It is a violation of the Separation of Concerns principle so egregious that it has cost the industry billions of dollars in technical debt.

When you couple your application's **Logic** (the "Rules") with its **View** (the "Renderer"), you create a fragile system. You create a system where moving a button breaks the checkout process. You create a system where testing the logic requires spinning up a headless browser (JSDOM/Cypress), which is slow, flaky, and expensive. You create spaghetti code that no one wants to touch because the "Display" and the "Data" are fused together like melted plastic.

Effector is not a "state management library" in the way Redux, MobX, or Zustand presented themselves. Those are libraries for storing data. Effector is a **Runtime Logic Engine**. It is a way to construct the brain of your application separately from the body. It allows you to build a system that runs in a void—independent of React, Vue, or the DOM—and then simply "projects" its state onto a screen.

#### 1.1 The Inversion of Control

In the imperative world (standard React, plain JS), you tell the computer _how_ to do things, step by step, usually inside an event handler:

> _"When the user clicks the button, read the input value. Then, check if it's valid. If it is, start a loader. Then, fetch the API. Then, save the result..."_

This is fragile. If you need to trigger this flow from somewhere else (e.g., a keyboard shortcut), you have to duplicate the logic or wrap it in a hook that is hard to test.

In the Effector (Declarative/Functional Reactive Programming) world, you define the _relationships_ between events and reality. You construct a pipeline, a topology of data:

> _"The Input Store is the source. The Button Click is the clock. When the clock ticks, sample the source. Filter by validity. Target the API Effect."_

You are building a circuit board. You wire the connections once during the application boot. Then, you let the electricity (data) flow through it. You don't manage the flow manually; the circuit manages it based on the laws of physics you defined.

#### 1.2 The Single Truth: Events and Reactions

Stop thinking in "updates." Start thinking in "reactions."

In a legacy mindset, you think: _"I need to update the user store."_ This leads to imperative setters exposed everywhere.
In a Kinetic mindset, you think: _"What **caused** this change? Is it a User Login? A Token Refresh? A Profile Update?"_

We do not manually set values. We **react** to signals.

- We do NOT say: `setUser(data)`.
- We say: `fetchProfileFx.doneData` **is connected to** `$user`.

This seems like semantics. It is not. It is the difference between spaghetti code and a **Directed Acyclic Graph (DAG)**. In a DAG, you can trace the lineage of every piece of data. You know exactly where it came from. There is no hidden mutation. There is no `this.state =`. There is only **Cause** and **Effect**.

#### 1.3 The Myth of "Global" State

Here is where the documentation usually fails you. They tell you to create global variables. `$user`, `$counter`.

This works for a Hello World. It fails in production. It fails in Micro-Frontends. It fails in Server-Side Rendering (SSR).

In a real, scalable architecture—the kind we are building in this playbook—we don't just dump variables in the global scope. We build **Models**. We use **Factories** (via `@withease/factories`).

A "Model" is a self-contained graph of logic. It describes how a specific feature _works_, not just what data it _holds_.

- The "Login Feature" is a model.
- The "User Session" is a model.
- The "Product List" is a model.

These models communicate through explicit public APIs (Events and Stores). They do not reach into each other's guts to mutate state.

#### 1.4 The Law of No Abstractions

Effector gives you low-level primitives. `createEvent`, `createStore`, `createEffect`, `sample`.

**Do not fear the verbosity.**

Junior developers try to hide these wires. They create generic `makeApiRequest` wrappers that hide the logic. They create "Base Stores" that try to handle everything generically.
Senior developers (You) expose the wires. We want to see the flow. We want to see exactly how the `submit` event triggers the `validate` logic, which triggers the `post` effect.

If you hide the wiring, you hide the bugs. In this playbook, we embrace the "explicit." We write the `sample`. We write the connections. We make the logic **Visual** through code.

#### 1.5 Deprecated Paradigms: The Kill List

Based on the latest directives from the Core team and modern architectural standards, the following concepts are **DEAD**:

1.  **`guard`**: This was the old way to stop a signal based on a condition. It has been fully absorbed by `sample`. Using `guard` now just signals that you haven't read the changelog since 2021.
    - **Replacement:** Use `sample({ filter: ... })`.
2.  **Imperative `.getState()`**: Reading a store value imperatively inside a thunk or event handler is a race condition waiting to happen. It reads the value at the _wrong time_ (execution time vs. trigger time).
    - **Replacement:** Always use `sample` with `source: $store`. Let the engine handle the timing/synchronicity.
3.  **`.watch`**: You used this to "do things" when an event fired. "I'll just log here," or "I'll just route here." Stop. `.watch` breaks the reactive chain. It is a side effect that the graph doesn't see.
    - **Replacement:** Use `effector/inspect` for logging. Use `sample` + `Effect` for side effects.
4.  **`createDomain`**: It was an attempt to group units. It failed. It adds overhead, leaks memory if not careful, and provides "magic" hooks (`onCreateStore`) that make logic hard to trace.
    - **Replacement:** Use factories/models to group units logically via file structure. Use Scope for isolation.
5.  **`forward`**: A redundant artifact. It simply connects an event to a target. `sample` does this better and allows for future expansion (adding source/filter) without rewriting the operator.
    - **Replacement:** Use `sample({ clock: source, target: destination })`.

---

### Chapter 2: The Trinity of Primitives

Listen closely. In the Effector universe, you are not building objects and classes. You are not writing reducers and actions that live in different folders because "Redux said so."

You are handling three fundamental types of matter. These are your Lego bricks. Your atoms. Master these, and you master the physics of your application. They are: **Events** (The Impulse), **Stores** (The Memory), and **Effects** (The Work).

Everything else in Effector is just glue to hold these three together.

#### 2.1 Events: The Impulse

An `Event` is a declaration of intent. It is a signal that something _happened_.
It has no state. It does not hold data over time. It fires, carries a payload, and vanishes into the void. Think of it like a pistol shot—you hear the bang, you see the bullet, and then it's over.

**Syntax:**

```typescript
import { createEvent } from 'effector';

// An event without data (a void signal)
const submitPressed = createEvent();

// An event carrying specific data (Typed)
const emailChanged = createEvent<string>();
```

**The Mental Model:**
Do not name events as commands (`updateEmail`). Name them as occurrences (`emailChanged`). A command implies you know what will happen. An occurrence implies you are just broadcasting news. The _logic_ decides what happens next, not the event itself.

**Transformation:**
Events are cheap. You can create derived events from other events using `.map()`, `.filter()` or `.prepend()`.

```typescript
// Transforming the payload: Pure logic only.
const emailNormalized = emailChanged.map((email) => email.trim().toLowerCase());
```

_Note:_ `emailNormalized` triggers whenever `emailChanged` triggers, but with a cleaned-up payload. Pure functions only inside `.map`. No side effects.

#### 2.2 Stores: The Memory

A `Store` is a container for a value that changes over time. It is your "State."
Unlike Redux, we do not have one giant God-Object. We have **Atomic Stores**. Small, focused units of state that represent one specific thing.

**Syntax:**

```typescript
import { createStore } from 'effector';

// Initial state is mandatory.
const $email = createStore<string>('');
const $counter = createStore(0);
```

_The `$` prefix:_ This is Hungarian notation. It is optional, but if you don't use it, you are making your life harder. `$name` tells your brain immediately: "This is a reactive store, not a static string."

**The Golden Rule of Mutation:**
You **cannot** mutate a store imperatively. You will not find a `$email.setValue('test')` method. This is by design. If you could change stores from anywhere, your app would be unmanageable chaos.

Stores change **only** in reaction to Units (Events, Effects, or other Stores).

**The Basic Updater (`.on`):**
For simple updates, use `.on()`. It’s a reducer attached directly to the store.

```typescript
$email.on(emailChanged, (currentValue, newPayload) => newPayload);

// If the reducer returns UNDEFINED, the update is skipped.
// If the reducer returns the SAME reference, the update is skipped.
```

**Modern Resetting (`.reinit`):**
In the old days, we used `.reset()`. It was messy syntax sugar.
Now, every store has a `.reinit()` method. It is an event that, when triggered, sets the store back to its initial value (the one you passed to `createStore`).

```typescript
const formClosed = createEvent();

// Explicit, readable, clean.
sample({
  clock: formClosed,
  target: $email.reinit,
});
```

**Derived Stores:**
Do not manually sync stores. If Store B depends on Store A, map it.

```typescript
const $isValid = $email.map((email) => email.includes('@'));
```

`$isValid` is not a separate state you have to manage. It is a shadow of `$email`. It is always consistent.

**The Atomic Database (Normalization)**
Beginners often create Atomic Stores containing massive arrays (`createStore<User[]>`). This is an anti-pattern. If you update User #5, you create a new reference for the whole array, triggering re-renders for _all_ list items.

**The Rule:** Normalize your entities.

1.  `$userIds`: `Store<string[]>` (The order/list).
2.  `$usersById`: `Store<Record<string, User>>` (The data dictionary).

**Why:** When User 5 updates their name, you update _one_ key in the `$usersById` record. The `$userIds` store remains referentially equal. Only the specific row component subscribed to User 5 will re-render. This is the companion pattern to `useStoreMap`.

#### 2.3 Effects: The Work

This is where Effector leaves the competition in the dust.
An `Effect` is a container for a side effect—usually an async operation like an API call. But it is not _just_ a function. It is a reactive entity with built-in state.

**Syntax:**

```typescript
import { createEffect } from 'effector';

const saveUserFx = createEffect(async (user: User) => {
  const response = await api.post('/users', user);
  return response.data;
});
```

**The Built-in Lifecycle:**
Every time you create an effect, Effector gives you free logic units attached to it. You don't need to write them. They just exist.

1.  **`saveUserFx.pending`**: A `Store<boolean>`. `true` when the effect is running. Bind this directly to your spinner.
2.  **`saveUserFx.doneData`**: An `Event` that fires with the _result_ on success.
3.  **`saveUserFx.failData`**: An `Event` that fires with the _error_ on failure.
4.  **`saveUserFx.inFlight`**: A `Store<number>`. How many requests are currently active?

**Why this changes the game:**
In other libraries, handling loading states and errors is boilerplate hell. In Effector, it looks like this:

```typescript
// Wiring the result directly to state
const $currentUser = createStore<User | null>(null);

$currentUser.on(saveUserFx.doneData, (_, user) => user);

// Handling the error
const $error = createStore<string>('');

$error.on(saveUserFx.failData, (_, error) => error.message);
$error.reset(saveUserFx.done); // Clear error on success
```

Clean. Readable. No `try/catch` blocks inside your components. The Effect _is_ the `try/catch`.

#### 2.4 The Graph (Internal Mechanics)

It is crucial to understand that Effector builds a **Graph** at startup. When you write `sample`, you are creating a link (a Node) in memory.
When an event fires, Effector performs a **Topological Sort** of the graph. It calculates the execution order of all dependencies.

- React uses a "Two-Phase Commit" (Render -> Commit).
- Effector uses a "Push-Pull" model. It pushes data through pure functions and pulls data from stores only when necessary.

This guarantees consistency. If Event A triggers Store B and Store C, and Store D depends on both B and C, Effector ensures D updates exactly once, with the final values of B and C.

---

## PART II: THE LOGIC ENGINE (FLOW CONTROL)

### Chapter 3: The Pulse - `sample`

This is it. If you learn only one thing from this entire Playbook, learn `sample`.

`sample` is the heartbeat of your application. It is the only operator that truly matters for flow control. Everything else is either syntactic sugar or a specialized utility. `sample` is the Universal Operator.

In a declarative system, you don't say "do X, then do Y". You say "When X happens, if Condition C is met, take Data D, transform it, and put it into Y."

`sample` is the function that defines this sentence.

#### 3.1 The Anatomy of `sample`

The `sample` function is a configuration object. It takes pieces of your graph and wires them together. It resolves strictly, synchronously, and logically.

```typescript
sample({
  clock: Unit | Unit[],   // WHEN: The trigger. (Event, Effect, Store)
  source: Unit | Object,  // WITH: The data you need. (Store, Object of Stores)
  filter: Unit | Fn,      // IF: The gatekeeper. (Store, Predicate function)
  fn: Function,           // TRANSFORM: The mapper. (Data prep)
  target: Unit | Unit[]   // THEN: The destination. (Event, Effect, Store)
});
```

Let's break down the mechanics.

**1. The `clock` (The Trigger)**
This is what starts the reaction. It can be a user click (Event), a server response (Effect.done), or a value changing ($store).

- If you pass an array `[eventA, eventB]`, the sample fires if _any_ of them triggers.

**2. The `source` (The Context)**
This is the data you need _at the moment_ the clock ticks.
Crucially, `sample` resolves the `source` **at the exact instant the clock fires**. This eliminates race conditions. You are not reading "current state" arbitrarily; you are grabbing the state exactly when the trigger happens.

- If you omit `source`, the `clock`'s payload becomes the data.

**3. The `filter` (The Guard)**
The bouncer. If this function returns `false`, the signal stops dead. It never reaches the target.

- It can be a boolean store: `$isValid`.
- It can be a function receiving `(sourceData, clockData)`.

**4. The `fn` (The Transformation)**
The place for pure logic. Prepare the data for the target.

- It receives `(sourceData, clockData)`.
- It must be **PURE**. No side effects here. Just math.

**5. The `target` (The Effect)**
Where the result goes.

- If `target` is a Store, it updates the store.
- If `target` is an Effect, it calls the effect.
- If `target` is an Event, it triggers the event.
- **Target is optional.** If you omit it, `sample` returns a _new Unit_ (usually an Event) that fires whenever the logic completes. This is powerful for creating "Derived Events."

#### 3.2 The Race Condition Killer

This is the classic bug in imperative code (e.g., inside a React `useEffect` or a Thunk):

```javascript
// IMPERATIVE TRASH 🗑️
async function handleCheckout() {
  const cart = await getCart(); // wait...
  const user = globalUser; // What if user changed while we waited?
  // Who knows what state the app is in now?
  api.buy(cart, user);
}
```

Here is the Kinetic `sample` equivalent. It is atomic.

```typescript
// KINETIC PRECISION 💎
sample({
  clock: checkoutPressed, // Trigger
  source: {
    // Grab THESE values RIGHT NOW
    cart: $cartItems,
    user: $currentUser,
  },
  filter: $isAuthorized, // Only if authorized
  target: buyFx, // Execute
});
```

Effector freezes time. When `checkoutPressed` fires, it grabs the cart and user **in the same tick**. There is no `await`. There is no gap for state to drift. It is transactionally consistent.

#### 3.3 The `target` Chaining Pattern

One `sample` connects two nodes. To build a workflow, you chain them. This creates a traceable pipeline.

```typescript
// Step 1: Validate form on submit
sample({
  clock: formSubmitted,
  source: $formData,
  filter: validateForm, // pure function
  target: formValidReceived,
});

// Step 2: Send API request if valid
sample({
  clock: formValidReceived,
  target: submitApiFx,
});

// Step 3: Notification on success
sample({
  clock: submitApiFx.done,
  fn: () => 'Success!',
  target: showNotification,
});
```

_Wait, why not put it all in one function?_
Because each step is distinct. Step 1 is validation logic. Step 2 is network logic. Step 3 is UI logic. Separating them means you can test Step 1 without mocking an API. You can trigger `formValidReceived` manually in a test to skip validation and test the network layer.

#### 3.4 Handling Arguments: The `fn` Signature

The `fn` argument is the common stumbling block. Remember the order: **(Source, Clock)**.

> _Mnemonic:_ **S.C.** (Source, Clock). You look at the Source (Context) first, then the Clock (Trigger).

```typescript
sample({
  clock: buttonClicked, // payload: MouseEvent
  source: $username, // payload: string
  fn: (name, event) => {
    // name is 'Johny', event is MouseEvent
    return { name, timestamp: event.timeStamp };
  },
  target: analyticsFx,
});
```

If you don't provide a `source`, `fn` receives `(clock, clock)`. Redundant, but consistent.

#### 3.5 Avoiding Circular Dependencies

Since `sample` binds everything together, you might end up importing `Store A` into `Model B` and `Event B` into `Model A`.
Circular dependencies crash Metro bundlers and Webpack.

**The Fix:**
Keep your links **unidirectional**.

1.  **Events/Stores/Effects** definition at the top.
2.  **`sample`** calls at the bottom.

Better yet, use the **model** file structure we'll discuss in Chapter 6 (Factories). But for now, just remember: declare your units _before_ you wire them.

---

### Chapter 4: Precision & Types

TypeScript is not just a linter; it is your contract. If your Effector code compiles but crashes at runtime because `undefined` slipped through, you failed.

Effector's type inference is generally world-class, but `sample` has a blind spot. It knows what comes _in_, but when you use `filter` to block data, TypeScript doesn't inherently know that the data coming _out_ is now safer.

We need to fix this manually. We need **Precision**.

#### 4.1 The "Narrowing" Problem

Look at this scenario. You have a store that can be a User or `null`.

```typescript
interface User {
  id: string;
  name: string;
}
const $currentUser = createStore<User | null>(null);

const buttonClicked = createEvent();

sample({
  clock: buttonClicked,
  source: $currentUser,
  // Logic: Only proceed if user exists
  filter: (user) => user !== null,
  target: deleteUserFx,
});
```

**The Compilation Error:**
TypeScript screams at `target: deleteUserFx`.
Why?

- `$currentUser` is `User | null`.
- `deleteUserFx` expects `User`.
- TypeScript sees the `filter`, but for the `sample` return type, it is conservative. It thinks `null` might still pass through because a generic boolean function doesn't modify the _type_ of its argument.

You are forcing a square peg (Maybe User) into a round hole (User).

#### 4.2 The Solution: Type Predicates (User-Defined Type Guards)

To shut TypeScript up _correctly_, we don't cast (`as User` is for cowards). We teach TypeScript about our filter logic using a **Type Predicate**.

A predicate is a function return type that looks like: `arg is Type`.

```typescript
// The Fix: Explicitly tell TS "If this returns true, 'user' is definitively 'User'"
sample({
  clock: buttonClicked,
  source: $currentUser,
  filter: (user): user is User => user !== null,
  target: deleteUserFx,
});
```

Now the pipeline is green.

1.  Source is `User | null`.
2.  Filter proves it is `User`.
3.  Target receives `User`.
    Precision achieved.

#### 4.3 `assert` Pattern for Invariants

Sometimes filtering isn't enough. Sometimes invalid state shouldn't just be ignored—it should raise an alarm because it represents a bug in your logic.

We can create a utility using `split` (more on that next chapter) or a dedicated thrower to catch "impossible" states.

```typescript
const doCriticalAction = createEvent();

sample({
  clock: doCriticalAction,
  source: $state,
  filter: (state) => !state.isValid,
  target: logErrorFx, // Or some alert system
});
```

In robust systems, I prefer defining **Custom Guards**.

```typescript
import { not } from 'patronum';

sample({
  clock: submit,
  filter: not($isLoading), // Cleaner than arrows
  target: saveFx,
});
```

Using `patronum` (the utility library we will cover in Chapter 7) keeps your samples clean and readable.

#### 4.4 Typing `createEffect`

Effects need clear contracts. Define the **Params**, the **Result**, and the **Error**.

```typescript
// createEffect<Params, Done, Fail>()
const fetchUserFx = createEffect<string, User, Error>(async (id) => {
  // ...
});
```

1.  **Params (`string`):** What goes in. `fetchUserFx('123')`.
2.  **Done (`User`):** The success payload. Types `.doneData`.
3.  **Fail (`Error`):** The rejection payload. Types `.failData`.

If you don't define the Error type, Effector defaults to `Error`, which is usually fine. But defining the Params and Result is mandatory for any public effect.

#### 4.5 The `Event` Transformation Trap

When you use `.map` on an event, TypeScript infers the new type automatically. This is usually good.
But sometimes, you want to decouple the types.

```typescript
const rawInputChanged = createEvent<string>();
// TS knows this is `number` now
const ageChanged = rawInputChanged.map((str) => parseInt(str));
```

**The Trap:** If `rawInputChanged` emits "hello", `ageChanged` emits `NaN`. TypeScript says it's a `number`.
TypeScript lies. `NaN` is technically a number, but logically garbage.

**The Fix:** Validation logic should happen _before_ state mapping.

```typescript
sample({
  clock: rawInputChanged,
  fn: parseInt,
  // Only allow valid numbers through
  filter: (n) => !Number.isNaN(n),
  target: $age,
});
```

Do not trust `.map` to handle runtime validity. `.map` is for shape changing, not validation. Use `sample` + `filter` for safety.

#### 4.6 Strict Null Checks

If your `tsconfig.json` does not have `"strictNullChecks": true`, Effector is useless to you. Effector relies on `null` and `undefined` being distinct types to manage flow correctly. If you are in a loose-mode codebase, fixing this config is your Step 0.

#### 4.7 The Type Inference Arsenal

You will often need to extract the type of a payload from a unit to type your component props or helper functions. Do not manually import types like `User`. Infer them from the source of truth—the Store.

Effector provides utility types. Use them.

```typescript
import { StoreValue, EventPayload, EffectResult } from 'effector';

// 1. Extracting State from a Store
type UserState = StoreValue<typeof $user>;

// 2. Extracting Params from an Event
type SubmitPayload = EventPayload<typeof submitForm>;

// 3. Extracting the Success Data from an Effect
type UserResponse = EffectResult<typeof fetchUserFx>;
```

**The "Read-Only" Interface Pattern:**
When exposing a model from a factory, you often want to prevent the consumer from triggering internal events. You want to expose `Event` (readonly), not `EventCallable`.

```typescript
// Inside Factory
const internalTick = createEvent();

return {
  // Consumer can watch this, but cannot fire it.
  tickOccurred: internalTick as Event<void>,
};
```

---

### Chapter 5: Routing Data

Linear logic is easy. "Button clicked -> Fetch Data" is kindergarten stuff.
Real enterprise logic branches. It forks. It loops. It converges.

> - User logs in. Is he an Admin? -> Go to Admin Dashboard.
> - User logs in. Is he a regular user? -> Go to Home Feed.
> - User logs in. Is his password expired? -> Go to Reset Password screen.

In legacy code, you solve this with a giant spaghetti `if/else` block inside a thunk or a watcher. In Effector, we treat logic flow like a railway system. We use **Switches** (`split`) and **Funnels** (`merge`).

#### 5.1 The Railway Switch: `split`

`split` allows you to take one event stream and divide it into multiple, mutually exclusive streams based on conditions.

There are two ways to use `split`. We will focus on the **declarative routing** variant, because it returns _events_ that you can continue to use in your graph.

**Syntax:**

```typescript
import { split, createEvent } from 'effector';

const messageReceived = createEvent<Message>();

// Divide the stream
const { userMessage, sysMessage, errorMessage } = split(messageReceived, {
  userMessage: (msg) => msg.type === 'user',
  sysMessage: (msg) => msg.type === 'system',
  // Special key '__' acts as 'default' or 'else'
  errorMessage: (msg) => msg.type === 'error',
});
```

**The Architecture of `split`:**
You now have three new events: `userMessage`, `sysMessage`, and `errorMessage`.
When `messageReceived` fires, Effector runs the predicates. The _first_ one that returns `true` "wins" the payload.

- **Crucial Note:** By default, `split` is **exclusive**. Only _one_ branch executes. (Unlike `sample` chains which can run in parallel).

**Use Case: The Authentication Router**

Instead of a generic `loginSuccess` that dumps the user anywhere, use logic to route them.

```typescript
// Define the output events (The Routes)
const toAdminPanel = createEvent();
const toUserFeed = createEvent();
const toOnboarding = createEvent();

// The Logic
split({
  source: loginFx.doneData, // The User object
  match: {
    admin: (user) => user.role === 'admin',
    newbie: (user) => user.loginCount === 0,
  },
  cases: {
    admin: toAdminPanel,
    newbie: toOnboarding,
    __: toUserFeed, // The Default
  },
});
```

Now your UI just listens to `toAdminPanel`, `toUserFeed`, etc. The logic is decoupled.

#### 5.2 The Funnel: `merge`

Sometimes you have the opposite problem. You have 10 different ways to close a modal.

1.  User clicks "X".
2.  User presses "Escape".
3.  The form submits successfully.
4.  The user clicks the overlay background.

You do not want to write 4 separate `sample` calls to `$modal.reinit`. You want to **merge** the intents.

**Syntax:**

```typescript
import { merge } from 'effector';

const closeClicked = createEvent();
const escapePressed = createEvent();
const formSaved = saveFx.done;

// The Funnel
const closeModal = merge([closeClicked, escapePressed, formSaved]);

// Single logic point
$isOpen.reset(closeModal);
```

**Typing Warning:**
`merge` requires all input units to have compatible payloads. If one event triggers with `string` and another with `number`, `closeModal` will be `string | number`.
If the events don't match, map them to `void` first:

```typescript
const genericReset = merge([eventA.map(() => {}), eventB.map(() => {})]);
```

#### 5.3 The Anti-Pattern: The God Store

I see this constantly in refactored Redux apps. You bring the "Single Store" mentality to Effector.

**The Horror:**

```typescript
// 🤮 BAD ARCHITECTURE
const $globalUI = createStore({
  isModalOpen: false,
  modalType: null,
  activeTab: 'home',
  sidebarExpanded: true,
  theme: 'dark',
});
```

Why is this bad?

1.  **Performance:** If I toggle the Sidebar, I re-trigger the checks for the Modal and the Tab. `useUnit` has to do more work (or use selectors).
2.  **Coupling:** The Sidebar Logic is now physically tied to the Modal Logic. You can't separate them into files easily.
3.  **Updates:** Updating a nested object is annoying (`...state, modal: ...`).

**The Solution: Atomicity & Combinatorics**

Break it down.

```typescript
const $isModalOpen = createStore(false);
const $modalType = createStore<ModalType | null>(null);
const $activeTab = createStore('home');
```

But what if you need a specific combination? What if the UI needs to know if "The Settings Modal is open"?
Do not create a flag store for this. **Derive it.**

```typescript
// Derived store (Computation only)
const $isSettingsOpen = combine(
  $isModalOpen,
  $modalType,
  (isOpen, type) => isOpen && type === 'settings',
);
```

This `$isSettingsOpen` is free. It updates automatically. It uses memory only when observed.

#### 5.4 Pattern: Complex Routing (Case Study)

Let's build a real-world pattern: **The "Wizard" Form.**
Step 1 -> Step 2 -> Step 3.

**Legacy approach:**
A component with `step` state.

**Kinetic approach:**
A `split` driven model.

**The Correct Way:**
Sample the state first, then split the data.

```typescript
// Get the current step when Next is clicked
split({
  clock: nextClicked,
  source: $currentStep,
  match: {
    toStep2: (step) => step === 1,
    toStep3: (step) => step === 2,
    submit: (step) => step === 3,
  },
  cases: {
    toStep2: targetStep2Fx, // side effects per step
    toStep3: targetStep3Fx,
    submit: submitWizardFx,
  },
});
```

This is readable.

1. Event fires.
2. Logic reads state.
3. Switch routes the action.

---
