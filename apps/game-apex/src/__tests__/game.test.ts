import { describe, it, expect, vi } from 'vitest';
import { fork, allSettled } from 'effector';
import { create } from '@effector/model-apex';
import { GameModel } from '../game/model';

/**
 * Tests for Game Apex core logic using the new API.
 *
 * Note: Following the Kinetic Manifesto, we treat the model as a logic engine.
 * We stimulate the engine via events and observe the resulting state changes.
 */
describe('Game Apex Logic (New API)', () => {
  describe('mode switching via manager API', () => {
    it('should switch to winning mode when score is positive', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate: update score
      await allSettled(game.updateScore, { scope, params: 10 });

      expect(scope.getState(game.$activeMode)).toBe('winning');
      expect(scope.getState(game.state.winning.$color)).toBe('green');
    });

    it('should switch to losing mode when score is negative', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate: update score
      await allSettled(game.updateScore, { scope, params: -10 });

      expect(scope.getState(game.$activeMode)).toBe('losing');
      expect(scope.getState(game.state.losing.$color)).toContain('rgba(255, 0, 0,');
    });

    it('should switch to draw mode when score is zero', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate: go from 10 to 0 to ensure change event fires
      await allSettled(game.updateScore, { scope, params: 10 });
      await allSettled(game.updateScore, { scope, params: 0 });

      expect(scope.getState(game.$activeMode)).toBe('draw');
      expect(scope.getState(game.state.draw.$color)).toBe('gray');
    });

    it('should update $current mode store via manager API', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate transition
      await allSettled(game.updateScore, { scope, params: 10 });
      expect(scope.getState(game.state.__.$current)).toBe('winning');

      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.state.__.$current)).toBe('draw');
    });
  });

  describe('dependency injection', () => {
    it('should inject $score into losing model and calculate intensity', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate
      await allSettled(game.updateScore, { scope, params: -10 });

      const intensity = scope.getState(game.state.losing.$intensity);
      // With multiplier (5): intensity = |score| * 5 = 10 * 5 = 50
      expect(intensity).toBeCloseTo(50, 2);
    });

    it('should recalculate intensity when injected score changes', async () => {
      const game = create(GameModel);
      const scope = fork();

      await allSettled(game.updateScore, { scope, params: -10 });
      await allSettled(game.updateScore, { scope, params: -20 });
      // With multiplier (5): intensity = |score| * 5 = 20 * 5 = 100
      expect(scope.getState(game.state.losing.$intensity)).toBeCloseTo(100, 2);
    });
  });

  describe('color propagation', () => {
    it('should update $color based on active mode', async () => {
      const game = create(GameModel);
      const scope = fork();

      await allSettled(game.updateScore, { scope, params: 10 });
      expect(scope.getState(game.$color)).toBe('green');

      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.$color)).toBe('gray');

      await allSettled(game.updateScore, { scope, params: -5 });
      expect(scope.getState(game.$color)).toContain('rgba(255, 0, 0,');
    });
  });

  describe('features', () => {
    it('should enable logger feature in losing mode', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Initially winning (10)
      await allSettled(game.updateScore, { scope, params: 10 });
      expect(scope.getState(game.logger!.$active)).toBe(false);

      // Switch to losing
      await allSettled(game.updateScore, { scope, params: -10 });
      expect(scope.getState(game.logger!.$active)).toBe(true);

      // Switch back to draw
      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.logger!.$active)).toBe(false);
    });
  });

  describe('mode lifecycle events', () => {
    it('should provide enter/exit detection via $active store', async () => {
      const winningEnterSpy = vi.fn();
      const winningExitSpy = vi.fn();
      let initialActive = true; // Flag to skip initial watch value

      const game = create(GameModel);
      const scope = fork();

      // Watch the $active store to detect when mode enters/exits
      scope.getState(game.state.winning.__.$active); // initial: false
      game.state.winning.__.$active.watch((active) => {
        if (initialActive) {
          initialActive = false; // Skip first (initial) value
        } else if (active) {
          winningEnterSpy();
        } else {
          winningExitSpy();
        }
      });

      // Trigger transition to winning
      await allSettled(game.updateScore, { scope, params: 5 });
      expect(winningEnterSpy).toHaveBeenCalled();
      expect(winningExitSpy).not.toHaveBeenCalled();

      // Trigger transition away from winning
      await allSettled(game.updateScore, { scope, params: -5 });
      expect(winningExitSpy).toHaveBeenCalled();
    });
  });
});
