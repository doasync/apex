# Cross-Mode Shared State Pattern - Apex v2.0

## Executive Summary

Apex v2.0 enforces strict **Single Ownership** doctrine with identity-based linking. This document details the **Orchestration Pattern**, the correct way to handle state that must persist across mode switches within a model.

## 1. The Single Ownership Doctrine

In Apex v2.0, **Data has exactly one owner**. Only the model that defines a store in its `setup` logic (or owns the definition in its `api`) holds the right to mutate it. External features and modes interact with this state via **Actions** (Message Passing).

## 2. The Orchestration Pattern

Since mode cases in v2.0 are materialized statically and currently do not support dynamic dependency injection via `deps`, the recommended pattern for sharing state is **Parent-led Orchestration**.

### 2.1 Pattern Architecture

1.  **Shared State Owner:** The parent model defines and owns the shared state stores and actions in its own "Nucleus" (inside its `setup`).
2.  **Mode API Ports:** Mode cases define API properties (actions/events) that act as "Request" and "Response" ports.
3.  **Manual Bonding:** The parent's `setup` function manually wires its internal logic to the mode cases' API ports using `sample`.
4.  **Lifecycle Gating:** Signals from the parent to the mode only propagate if the mode is active. Signals from the mode to the parent only trigger if the mode is active. This is enforced by Apex's internal **Active Defense** system.

### 2.2 Benefits

-   **Zero Latency:** Identity-based linking ensures signals move with zero overhead.
-   **Seamless Persistence:** State remains in the parent's Nucleus when modes evaporate.
-   **Isolated Logic:** Mode-specific logic is strictly isolated and created/destroyed on switch.
-   **Explicit Wiring:** All connections are declared in the parent's `setup`, providing a clear map of data flow.

## 3. Implementation Example

```typescript
import { model, define, create } from '@effector-apex/core';
import { sample } from 'effector';

// 1. Define Mode Cases with Request/Response Ports
const WinningMode = model({
  api: {
    $celebration: define.store('none'),
    // Port: Input from parent
    triggerCelebration: define.action<string>(),
    // Port: Output to parent
    scoreRecorded: define.event<number>(),
  },
  setup: (context) => {
    sample({
      clock: context.api.triggerCelebration,
      target: context.api.$celebration,
    });
  },
});

// 2. Define the Orchestrator Model
const GameModel = model({
  api: {
    $sharedScore: define.store(0),
    recordScore: define.action<number>(),
  },
  modes: {
    state: {
      winning: WinningMode,
      losing: LosingMode,
    },
  },
  setup: (context) => {
    // A. Shared State Management
    sample({
      clock: context.api.recordScore,
      target: context.api.$sharedScore,
    });

    // B. Bonding Parent Nucleus to Mode Ports
    // Wire Parent -> Mode
    sample({
      clock: context.api.$sharedScore,
      filter: (score) => score > 100,
      fn: () => '🎉 SUPER WIN!',
      target: context.modes.state.winning.triggerCelebration,
    });

    // Wire Mode -> Parent
    sample({
      clock: context.modes.state.winning.scoreRecorded,
      target: context.api.recordScore,
    });
  },
});
```

## 4. Best Practices for Testing

Following the **Fork Doctrine**, tests should isolate the logic using Effector `Scope`.

1.  **Isolate:** Always use `fork()` to create a clean testing environment.
2.  **Wait:** Use `allSettled()` to wait for the completion of all reactive chains.
3.  **Inspect:** Assert results using `scope.getState()`.

```typescript
test('shared state persists across mode switches', async () => {
  const instance = create(GameModel);
  const scope = fork();

  // 1. Enter winning mode
  await allSettled(instance.modes.state.winning.enter, { scope });

  // 2. Update shared score
  await allSettled(instance.recordScore, { scope, params: 150 });

  // 3. Verify mode received the update
  expect(scope.getState(instance.modes.state.winning.$celebration)).toBe('🎉 SUPER WIN!');

  // 4. Switch mode
  await allSettled(instance.modes.state.losing.enter, { scope });

  // 5. Verify shared state remains in parent
  expect(scope.getState(instance.$sharedScore)).toBe(150);
});
```

## 5. Conclusion

The Orchestration Pattern is the primary mechanism for cross-mode state management in Apex v2.0. By making the parent responsible for wiring its children's ports to its own shared logic, Apex maintains strict isolation and single ownership while providing flexible and high-performance communication.
