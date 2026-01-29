import { model, define } from '@effector/model-apex';

export const winningModel = model({
  props: {
    $color: define.store('green'),
  },
});
