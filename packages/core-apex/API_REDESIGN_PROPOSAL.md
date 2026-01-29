# API Redesign Proposal: Dynamic Composition & Injection

## 1. Executive Summary

This proposal outlines a major architectural shift from "Static Nested Composition" to **"Dynamic Flat Composition"** with Dependency Injection. This addresses key verbosity issues, lack of parent-child data flow, and inflexible lifecycle management.

### Key Changes

1.  **Flat Modes API**: Removed nested `cases`, `source`, and `match` properties. Modes are defined directly as a map of cases.
2.  **Manual Lifecycle Control**: Logic moved from config object to `impl`, giving full control via a new `modes` manager API.
3.  **Dependency Injection**: Parent models can `inject` dependencies into children, solving the "disconnected store" problem.
4.  **Inline Redefinition**: Child models can be customized (props overridden) directly at the point of definition.

---

## 2. The New API Structure

### 2.1 Mode Definition

The `modes` configuration is now a flat map of Mode Groups. Each group contains its cases directly. Cases can be simple Models or Configuration Objects.

```typescript
export const GameModel = model({
  output: {
    $score: define.Store(0),
    titleChanged: define.Event<string>(),
    onMessage: define.Action<{ result: string }>(),
    brain: InternalLogic,
    logger: define.model(Logger, {
      active: false
    }),
    state: define.switch({
      winning: InternalLogic,
      losing
    }
  },

  features: {
    // Static Feature (Always On)
    brain: InternalLogic,
    // Dynamic Feature (Initially Off)
    logger: {
      model: Logger,
      active: false
    },
  },

  modes: {
    // Mode Group
    state: {
      // Simple Model
      winning: winningModel,

      // Advanced Setup
      losing: {
        model: losingModel,

        // Feature 1: Inline Redefinition of defaults
        props: {
          $multiplier: 0.2,
        },

        // Feature 2: Inline Redefinition of input defaults
        input: {
          $score: 100,
          name: 'Sam'
        },
      },

      draw: drawModel,
    },
  },

  impl: () => {

    const messageReceived = createEvent<string>();

    workflow({
      clock: {
        message: sendMessage,
      },
      source: { $store, config },
      target: { $store, onMessage },
      action: {
        message: (target, payload) => {
          target.onMessage(message);
          target.$store(message);
        }
      }
    })

    //  Как фабрика
    action({
      clock: increment,
      update: $counter,
      handler: (setCounter, currentCount)=> setCounter(currentCount + 1)
    });
    sendMessage('hello')
  }
});
```

### 2.2 Lifecycle Management (The `impl` Signature)

We introduce a structured API object as the second argument to `impl`.

```typescript
impl: (scope, { modes, features }) => {
  // 1. Reactive Mode Switching (Manual Logic)
  const $targetMode = scope.$score.map((s) => {
    if (s > 0) return 'winning';
    if (s < 0) return 'losing';
    return 'draw';
  });

  // Bind to manager
  sample({
    source: $targetMode,
    target: modes.state.$current,
  });

  // 2. Feature Interaction
  sample({
    clock: modes.state.losing.enter,
    target: features.logger.enable,
  });
};
```

---

## 3. Manager API Specifications

These APIs are available both inside `impl` only.

### 3.1 Active Mode Accessor API (`modes`)

**Problem:** No built-in way to access the currently active mode or its properties in the View.

**Solution:** The `modes` object provides reactive accessors (accessible from the second argument of `impl`).

- `modes.[group].$current`: `StoreWritable<string | null>` - Currently active mode name (or null if idle).
- `modes.[group].$idle`: `Store<boolean>` - True if no mode is active.
- `modes.[group].[case].$active`: `Store<boolean>` - True if this specific mode case is active.
- `modes.[group].[case].enter`: `Event<void>` - Called to activate this mode or when it is activated.
- `modes.[group].[case].exit`: `Event<void>` - Called to deactivate this mode or when it is deactivated.
- `modes.[group].[case].changed`: `Event<{ from: boolean, to: boolean }>` - Triggers on mode change.

### 3.2 Feature Lifecycle API (`features`)

**Problem:** No built-in way to enable/disable features dynamically.

**Solution:** The `features` parameter in `impl` provides toggle capabilities:

**Solution:**

- `features.[key].$active`: `Store<boolean>` - True if enabled.
- `features.[key].enable`: `Event<void>` - Turn feature on.
- `features.[key].disable`: `Event<void>` - Turn feature off.
- `features.[key].toggle`: `Event<void>` - Toggle state.
- `features.[key].changed`: `Event<{ key: string, from: boolean, to: boolean }>` - Triggers when any feature is changed

We will support three styles of feature definition (static and dynamic):

1.  **`Model` (No call)**: Static. Just the Model Instance. Always on.
2.  **`Model.active(false/true)`**: Manual. Dynamic Control API (`enable`, `disable`, `toggle`).
3.  **`Model.active($store)`**: Reactive. Dynamic Read-only State. Controlled externally.

---

## 4. Injection & Data Flow

### 4.1 Injection Mechanics

To support the `inject` pattern, we enable a Strict Dependency Flow:

1.  **Parent** owns the state (Props).
2.  **Child** declares needs (Deps).
3.  **Parent** injects values (Injection).

```typescript
// Child Model
const Child = model({
  deps: { $data: define.store(0) }, // "I need this"
  impl: (p, { deps }) => {
    /* use deps.$data */
  },
});

// Parent Model
const Parent = model({
  props: { $data: define.store(42) }, // "I have this"
  modes: {
    group: {
      child: {
        model: Child,
        inject: (s) => ({ $data: s.$data }), // "Here, take this"
      },
    },
  },
});
```
