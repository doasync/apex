import { describe, it, expect } from 'vitest';
import { createStore, fork } from 'effector';
import { create } from '@effector/model-apex';
import { gameModel } from '../game/model';

/**
 * Tests for Game Apex core logic including mode switching and visual state.
 */
describe('Game Apex Logic', () => {
  describe('gameModel mode switching', () => {
    it('should calculate intensity correctly in losing mode via prop passing', async () => {
      const $score = createStore(-10);
      const game = create({
        model: gameModel,
        props: {
          $score,
          state: {
            losing: { $score }, // Explicitly pass score to child
          },
        } as any,
      });

      const scope = fork();

      const intensity = scope.getState((game as any).state.losing.$intensity);
      expect(intensity).toBe(50);
    });

    it('should calculate color correctly in losing mode', async () => {
      const $score = createStore(-20);
      const game = create({
        model: gameModel,
        props: {
          $score,
          state: {
            losing: { $score },
          },
        } as any,
      });

      const scope = fork();

      const color = scope.getState((game as any).state.losing.$color);
      expect(color).toContain('rgba(255, 0, 0,');
    });
  });
});
