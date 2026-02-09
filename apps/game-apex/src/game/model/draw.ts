import { model, define } from '@effector/model-apex';

/**
 * Draw Model
 * Simple model for draw state with gray color.
 */
export const drawModel = model({
  api: {
    $color: define.store('gray'),
  },
});
