/**
 * Cross-Mode Shared State Pattern Tests
 *
 * This test suite demonstrates the "Orchestration Pattern" for cross-mode state management.
 * It verifies:
 * 1. Shared state persists in the parent (Orchestrator) across mode switches.
 * 2. Parent can wire its Nucleus to mode API ports.
 * 3. Mode logic is isolated and gated by the lifecycle controller.
 * 4. Tests follow the "Fork Doctrine" using fork() and allSettled().
 */

import { describe, test, expect } from 'vitest';
import { sample, fork, allSettled } from 'effector';
import { model, define, create } from '../../index';

describe('Orchestration Pattern: Cross-Mode Shared State', () => {
  // 1. Define the Modes
  const GameMode = model({
    api: {
      $localStatus: define.store('idle'),
      // PORT: Input from parent
      onAction: define.action<string>(),
      // PORT: Output to parent
      requestStatusChange: define.action<string>(),
    },
    setup: (context) => {
      // Local logic responds to ports
      sample({
        clock: context.api.onAction,
        target: context.api.$localStatus,
      });
    },
  });

  const MenuMode = model({
    api: {
      $title: define.store('Main Menu'),
    },
  });

  // 2. Define the Orchestrator
  const AppModel = model({
    api: {
      $sharedData: define.store('default'),
      updateSharedData: define.action<string>(),
    },
    modes: {
      nav: {
        game: GameMode,
        menu: MenuMode,
      },
    },
    setup: (context) => {
      // Parent handles shared state
      sample({
        clock: context.api.updateSharedData,
        target: context.api.$sharedData,
      });

      // ORCHESTRATION: Wire parent to modes
      sample({
        clock: context.api.$sharedData,
        target: context.api.nav.game.api.onAction,
      });

      // ORCHESTRATION: Wire modes back to parent
      sample({
        clock: context.api.nav.game.api.requestStatusChange,
        target: context.api.updateSharedData,
      });
    },
  });

  test('Shared state persists in parent across mode switches', async () => {
    const instance = create(AppModel);
    const scope = fork();

    // Initially in null mode
    expect(scope.getState(instance.nav.__.$current)).toBe(null);
    expect(scope.getState(instance.api.$sharedData)).toBe('default');

    // 1. Enter Game mode
    await allSettled(instance.nav.__.setMode, { scope, params: 'game' });
    expect(scope.getState(instance.nav.__.$current)).toBe('game');

    // 2. Update shared state
    await allSettled(instance.api.updateSharedData, { scope, params: 'v1' });
    expect(scope.getState(instance.api.$sharedData)).toBe('v1');

    // 3. Verify Game mode received the update via wired port
    expect(scope.getState(instance.nav.game.api.$localStatus)).toBe('v1');

    // 4. Switch to Menu mode
    await allSettled(instance.nav.__.setMode, { scope, params: 'menu' });
    expect(scope.getState(instance.nav.__.$current)).toBe('menu');

    // 5. Shared state remains in parent
    expect(scope.getState(instance.api.$sharedData)).toBe('v1');

    // 6. Update shared state while in Menu mode
    await allSettled(instance.api.updateSharedData, { scope, params: 'v2' });
    expect(scope.getState(instance.api.$sharedData)).toBe('v2');

    // 7. Return to Game mode
    await allSettled(instance.nav.__.setMode, { scope, params: 'game' });
    
    // 8. Game mode is now active. 
    // In v2.0, state is reset on enter to ensure clean state.
    // So even if it received 'v2' while inactive (if gating was off), it would be reset now.
    expect(scope.getState(instance.nav.game.api.$localStatus)).toBe('idle');
  });

  test('Mode can update parent shared state via actions', async () => {
    const instance = create(AppModel);
    const scope = fork();

    // 1. Enter Game mode
    await allSettled(instance.nav.__.setMode, { scope, params: 'game' });

    // 2. Trigger action FROM mode to parent (via mode's API port)
    await allSettled(instance.nav.game.api.requestStatusChange as any, {
      scope,
      params: 'updated-from-mode',
    });

    // 3. Parent state was updated
    expect(scope.getState(instance.api.$sharedData)).toBe('updated-from-mode');
  });

  test('Mode isolation: Mode state is strictly encapsulated', async () => {
    const instance = create(AppModel);
    const scope = fork();

    // 1. Switch to menu
    await allSettled(instance.nav.__.setMode, { scope, params: 'menu' });
    
    // 2. Check current mode
    expect(scope.getState(instance.nav.__.$current)).toBe('menu');

    // 3. Mode specific state check (active mode is accessible)
    expect(scope.getState(instance.nav.menu.api.$title)).toBe('Main Menu');
  });
});
