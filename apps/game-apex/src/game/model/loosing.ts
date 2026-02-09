import { model, define } from '@effector/model-apex';
import { sample, createEvent } from 'effector';

/**
 * Losing Model (Apex 3.0 Blueprint)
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
  impl: ({ deps, api, mounted }) => {
    // 1. Score -> Intensity
    sample({
      clock: [deps.$score, mounted],
      source: deps.$score,
      fn: (score) => {
        return Math.min(Math.floor(Math.abs(score) * (100 / 90)), 100);
      },
      target: api.$intensity,
    });

    // 3. Intensity -> Color
    sample({
      clock: api.$intensity,
      fn: (i) => {
        const alpha = Math.min(0.3 + i / 140, 1);
        return `rgba(255, 0, 0, ${alpha})`;
      },
      target: api.$color,
    });
  },
});
