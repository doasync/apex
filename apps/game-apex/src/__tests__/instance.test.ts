import { describe, it, expect } from 'vitest';
import { fork } from 'effector';
import { create } from '@effector/model-apex';
import { GameModel } from '../game/model';

/**
 * NOTE: These tests use fresh instances instead of singletons from instance.ts
 * to avoid the interval timer in StatsModel keeping the process alive.
 * 
 * The singleton pattern in instance.ts is used by the actual app and e2e tests,
 * but unit tests should use fresh instances for proper isolation.
 */
describe('Instance Tests (Fresh Instances)', () => {
  it('should create fresh game instance for each test', () => {
    const game = create(GameModel);
    const scope = fork();

    // Verify game instance has expected API
    expect(game.$isLosing).toBeDefined();
    expect(game.$score).toBeDefined();
    expect(game.updateScore).toBeDefined();

    // Verify initial state is false (draw mode)
    expect(scope.getState(game.$isLosing)).toBe(false);
    expect(scope.getState(game.$score)).toBe(0);
  });

  it('should have instances active by default in v2.0', () => {
    const game = create(GameModel);

    // In v2.0, instances are active by default
    // No .enable() calls should be needed
    expect(game.ctrl.isActive).toBe(true);
  });

  it('should allow multiple independent instances', () => {
    const game1 = create(GameModel);
    const game2 = create(GameModel);
    const scope = fork();

    // Verify they are separate instances
    expect(game1).not.toBe(game2);

    // Both should have the same initial state
    expect(scope.getState(game1.$score)).toBe(0);
    expect(scope.getState(game2.$score)).toBe(0);
  });
});
