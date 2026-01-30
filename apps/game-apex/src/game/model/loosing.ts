import { model, define } from '@effector/model-apex';
import { sample } from 'effector';

/**
 * Losing Model
 * Handles the losing state of the game with intensity-based red color.
 *
 * Dependencies:
 * - $score: Injected from parent model to calculate intensity
 *
 * Internal State:
 * - $intensity: Calculated from |score| * 5, capped at 100
 * - $color: Red color with opacity based on intensity
 */
export const losingModel = model({
  deps: {
    $score: define.store<number>(0),
  },
  api: {
    $intensity: define.store<number>(0),
    $color: define.store<string>('rgba(255, 0, 0, 0.3)'),
  },
  impl: ({ deps, api }) => {
    // 1. Score -> Intensity
    // Max intensity (100) reached at score = -20 (with multiplier 5)
    // Note: $score is injected from parent and accessible via deps.$score
    sample({
      clock: deps.$score,
      fn: (score: number) => Math.min(Math.abs(score) * 5, 100),
      target: api.$intensity,
    });

    // 2. Intensity -> Color
    // Opacity formula: 0.3 + intensity / 140
    // At intensity 0 -> 0.3 opacity
    // At intensity 100 -> ~1.014 opacity (clamped by browser to 1)
    sample({
      clock: api.$intensity,
      fn: (i: number) => `rgba(255, 0, 0, ${0.3 + i / 140})`,
      target: api.$color,
    });
  },
});
