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
      expect(scope.getState(game.managers.modes.state.$current)).toBe('winning');

      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.managers.modes.state.$current)).toBe('draw');
    });
  });

  describe('dependency injection', () => {
    it('should inject $score into losing model and calculate intensity', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate
      await allSettled(game.updateScore, { scope, params: -10 });

      const intensity = scope.getState(game.state.losing.$intensity);
      // With new multiplier (1.11): intensity = |score| * 1.11 = 10 * 1.11 = 11.1
      expect(intensity).toBeCloseTo(11.1, 2);
    });

    it('should recalculate intensity when injected score changes', async () => {
      const game = create(GameModel);
      const scope = fork();

      await allSettled(game.updateScore, { scope, params: -10 });
      await allSettled(game.updateScore, { scope, params: -20 });
      // With new multiplier (1.11): intensity = |score| * 1.11 = 20 * 1.11 = 22.2
      expect(scope.getState(game.state.losing.$intensity)).toBeCloseTo(22.2, 2);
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
      expect(scope.getState(game.features.logger!.$active)).toBe(false);

      // Switch to losing
      await allSettled(game.updateScore, { scope, params: -10 });
      expect(scope.getState(game.features.logger!.$active)).toBe(true);

      // Switch back to draw
      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.features.logger!.$active)).toBe(false);
    });
  });

  describe('mode lifecycle events', () => {
    it('should provide enter/exit events for mode cases', async () => {
      const winningEnterSpy = vi.fn();
      const winningExitSpy = vi.fn();

      const game = create(GameModel);
      const scope = fork();

      game.managers.modes.state.winning.enter.watch(winningEnterSpy);
      game.managers.modes.state.winning.exit.watch(winningExitSpy);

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
