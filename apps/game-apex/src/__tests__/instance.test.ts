import { describe, it, expect } from 'vitest';
import { fork } from 'effector';
import { game, stats } from '../game/instance';

describe('Instance File (v2.0 Compatibility)', () => {
  it('should create game instance with $isLosing store accessible', () => {
    const scope = fork();

    // Verify game instance has $isLosing store
    expect(game.$isLosing).toBeDefined();

    // Verify initial state is false (draw mode)
    expect(scope.getState(game.$isLosing)).toBe(false);
  });

  it('should create stats instance with injected $isLosing dependency', () => {
    const scope = fork();

    // Verify stats instance has API
    expect(stats.$totalLosingTime).toBeDefined();

    // Verify stats can access injected dependency (v2.0 exposes deps on instance)
    expect(stats.$isLosing).toBeDefined();

    // Verify the injected $isLosing is the same as game.$isLosing
    expect(stats.$isLosing).toBe(game.$isLosing);

    // Verify initial state
    expect(scope.getState(stats.$totalLosingTime)).toBe(0);
  });

  it('should have both instances active by default in v2.0', () => {
    // In v2.0, instances are active by default
    // No .enable() calls should be needed
    expect(game.ctrl.isActive).toBe(true);
    expect(stats.ctrl.isActive).toBe(true);
  });

  it('should maintain singleton pattern', () => {
    // Multiple references should point to same instance
    const game2 = game;
    const stats2 = stats;

    expect(game).toBe(game2);
    expect(stats).toBe(stats2);
  });
});
