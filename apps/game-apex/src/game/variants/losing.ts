import { model, define } from '@effector/model-apex';

export const losingModel = model({
  props: {
    $score: define.store(0),
    $color: define.store('red'),
    $intensity: define.store(0),
  },
  impl(instance) {
    const $intensity = instance.$score.map((s: number) =>
      Math.min(Math.abs(s) * 5, 100),
    );
    const $dynamicRed = $intensity.map(
      (i: number) => `rgba(255, 0, 0, ${0.3 + i / 140})`,
    );

    return {
      $color: $dynamicRed,
      $intensity,
    };
  },
});
