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
  impl: ({ deps, api }) => {
    const start = createEvent();
    const stop = createEvent();

    const { tick, isRunning: $isRunning } = interval({
      timeout: 1000,
      start,
      stop,
    });

    sample({
      clock: deps.$isLosing,
      source: { running: $isRunning, losing: deps.$isLosing },
      filter: ({ running, losing }) => losing && !running,
      target: start,
    });

    sample({
      clock: deps.$isLosing,
      source: { running: $isRunning, losing: deps.$isLosing },
      filter: ({ running, losing }) => !losing && running,
      target: stop,
    });

    sample({
      clock: tick,
      source: api.$totalLosingTime,
      fn: (time: number) => time + 1,
      target: api.$totalLosingTime,
    });
  },
});
