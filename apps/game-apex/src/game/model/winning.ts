import { model, define } from '@effector/model-apex';

/**
 * Winning Model
 * Simple model for winning state with green color.
 */
export const winningModel = model({
  api: {
    $color: define.store('green'),
  },
});
