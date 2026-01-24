import { model, define } from '@effector/model-apex';

export const visualModel = model({
  props: {
    $color: define.store('gray'),
  },
});
