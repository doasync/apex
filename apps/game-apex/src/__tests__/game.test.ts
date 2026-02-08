import { describe, it, expect, vi } from 'vitest';
import { fork, allSettled, createWatch, createStore } from 'effector';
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
    it('should directly switch modes via set event', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Initial state should be 'draw'
      expect(scope.getState(game.state.__.$current)).toBe('draw');

      // Directly switch to winning
      await allSettled(game.state.__.set, { scope, params: 'winning' });

      expect(scope.getState(game.state.__.$current)).toBe('winning');

      // After switch, winning should be active
      expect(scope.getState(game.state.winning.__.$active)).toBe(true);
      // losing should be inactive (but we can check $active through safe accessor)
      expect(scope.getState(game.state.losing.__.$active)).toBe(false);
    });

    it('should switch to winning mode when score is positive', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Watch color changes to capture the value before mode switch
      const colorChanges: string[] = [];
      createWatch({
        unit: game.$color,
        fn: (v) => colorChanges.push(v),
        scope,
      });

      // Stimulate: update score
      await allSettled(game.updateScore, { scope, params: 10 });

      expect(scope.getState(game.$activeMode)).toBe('winning');
      // $color should be updated via the sample
      expect(scope.getState(game.$color)).toBe('green');
      // Verify we got green during the transition
      expect(colorChanges).toContain('green');
    });

    it('should switch to losing mode when score is negative', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Watch color changes to capture the value before mode switch
      const colorChanges: string[] = [];
      createWatch({
        unit: game.$color,
        fn: (v) => colorChanges.push(v),
        scope,
      });

      // Stimulate: update score
      await allSettled(game.updateScore, { scope, params: -10 });

      expect(scope.getState(game.$activeMode)).toBe('losing');
      // $color should be updated via the sample to the losing color
      const currentColor = scope.getState(game.$color);
      expect(currentColor).toContain('rgba(255, 0, 0,');
      expect(colorChanges.some((c) => c.includes('rgba(255, 0, 0,'))).toBe(true);
    });

    it('should switch to draw mode when score is zero', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Stimulate: go from 10 to 0 to ensure change event fires
      await allSettled(game.updateScore, { scope, params: 10 });
      await allSettled(game.updateScore, { scope, params: 0 });

      expect(scope.getState(game.$activeMode)).toBe('draw');
      expect(scope.getState(game.$color)).toBe('gray');
    });

    it('should update $current mode store via manager API', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Use direct set instead of updateScore - more reliable
      await allSettled(game.state.__.set, { scope, params: 'winning' });
      expect(scope.getState(game.state.__.$current)).toBe('winning');

      await allSettled(game.state.__.set, { scope, params: 'draw' });
      expect(scope.getState(game.state.__.$current)).toBe('draw');
    });
  });

  describe('dependency injection', () => {
    it('should calculate intensity from shared $score in losing model', async () => {
      // With deferred unions, deps are injected via create() in impl using sharedDeps
      // The $score is already shared to all variants via GameModel's impl
      const game = create(GameModel);
      const scope = fork();

      // Switch to losing mode first
      await allSettled(game.updateScore, { scope, params: -90 });

      // Intensity formula: Math.min(Math.floor(Math.abs(score) * (100 / 90)), 100)
      // For score -90: Math.min(Math.floor(90 * 1.111...), 100) = 100
      const intensity = scope.getState(game.state.losing.$intensity);
      expect(intensity).toBe(100);
    });

    it('should recalculate intensity when score changes', async () => {
      const game = create(GameModel);
      const scope = fork();

      // Switch to losing mode and update score
      await allSettled(game.updateScore, { scope, params: -45 });
      // For score -45: Math.min(Math.floor(45 * 1.111...), 100) = 50
      let intensity = scope.getState(game.state.losing.$intensity);
      expect(intensity).toBe(50);

      await allSettled(game.updateScore, { scope, params: -90 });
      // For score -90: Math.min(Math.floor(90 * 1.111...), 100) = 100
      intensity = scope.getState(game.state.losing.$intensity);
      expect(intensity).toBe(100);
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
      expect(scope.getState(game.logger.__.$active)).toBe(false);

      // Switch to losing
      await allSettled(game.updateScore, { scope, params: -10 });
      expect(scope.getState(game.logger.__.$active)).toBe(true);

      // Switch back to draw
      await allSettled(game.updateScore, { scope, params: 0 });
      expect(scope.getState(game.logger.__.$active)).toBe(false);
    });
  });

  describe('mode lifecycle events', () => {
    it('should provide enter/exit detection via $active store', async () => {
      const winningEnterSpy = vi.fn();
      const winningExitSpy = vi.fn();

      const game = create(GameModel);
      const scope = fork();

      // Use scope-aware watching - subscribe before any state changes
      // Note: We need to use the raw store to watch with scope
      const $active = game.state.winning.__.$active;

      // Set up scoped watch using effector's internal mechanisms
      // The watch will fire for all scope updates
      $active.watch((active: boolean) => {
        if (active) {
          winningEnterSpy();
        } else {
          winningExitSpy();
        }
      });

      // Reset spies after initial watch trigger (which happens immediately)
      winningEnterSpy.mockClear();
      winningExitSpy.mockClear();

      // Trigger transition to winning
      await allSettled(game.state.__.set, { scope, params: 'winning' });
      expect(winningEnterSpy).toHaveBeenCalled();
      expect(winningExitSpy).not.toHaveBeenCalled();

      // Reset for next check
      winningEnterSpy.mockClear();

      // Trigger transition away from winning
      await allSettled(game.state.__.set, { scope, params: 'losing' });
      expect(winningExitSpy).toHaveBeenCalled();
      expect(winningEnterSpy).not.toHaveBeenCalled();
    });
  });
});
