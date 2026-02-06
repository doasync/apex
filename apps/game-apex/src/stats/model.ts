import { model, define } from '@effector/model-apex';
import { sample, createEvent } from 'effector';
import { interval } from 'patronum';

export const StatsModel = model({
  api: {
    $totalLosingTime: define.store(0),
  },
  deps: {
    $isLosing: define.store(false),
  },
  setup: ({ deps, api, mounted }) => {
    const start = createEvent();
    const stop = createEvent();

    const { tick } = interval({
      timeout: 1000,
      start,
      stop,
    });

    // Start timer when losing (either on change or on mount)
    sample({
      clock: [deps.$isLosing, mounted],
      source: deps.$isLosing,
      filter: Boolean,
      target: start,
    });

    // Stop timer when not losing
    sample({
      clock: deps.$isLosing,
      filter: (v) => !v,
      target: stop,
    });

    api.$totalLosingTime.on(tick, (time) => time + 1);
  },
});
