import { model, define } from '@effector/model-apex';

export const losingModel = model({
  deps: {
    $score: define.store(0),
  },
  props: {
    $color: define.derived<string>(),
    $intensity: define.derived<number>(),
  },
  impl(props, { deps }) {
    // 1. Reactive derivation: Score -> Intensity
    // Max intensity (100) reached at score = -90 (not -20)
    const $intensity = deps.$score.map((score: number) =>
      Math.min(Math.abs(score) * 1.11, 100),
    );

    // 2. Reactive derivation: Intensity -> Color
    const $color = $intensity.map((i: number) => `rgba(255, 0, 0, ${0.3 + i / 140})`);

    return { $intensity, $color };
  },
});
