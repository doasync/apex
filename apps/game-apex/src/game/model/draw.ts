import { model, define } from '@effector/model-apex';

export const drawModel = model({
  props: {
    $color: define.store('gray'),
  },
});
