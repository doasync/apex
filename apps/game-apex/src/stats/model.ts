import { model, define } from '@effector/model-apex';
import { sample, createEvent } from 'effector';
import { interval } from 'patronum';

export const StatsModel = model({
  props: {
    $totalLosingTime: define.store(0),
  },
  deps: {
    $isLosing: define.derived<boolean>(),
  },
  impl(props, { deps }) {

    const start = createEvent();
    const stop = createEvent();

    const { tick, isRunning: $isRunning } = interval({
      timeout: 1000,
      start,
      stop,
    });

    sample({
      clock: deps.$isLosing,
      source: $isRunning,
      filter: (running: boolean, losing: boolean) => losing && !running,
      target: start,
    });

    sample({
      clock: deps.$isLosing,
      source: $isRunning,
      filter: (running: boolean, losing: boolean) => !losing && running,
      target: stop,
    });

    sample({
      clock: tick,
      source: props.$totalLosingTime,
      fn: (time: number) => time + 1,
      target: props.$totalLosingTime,
    });
  },
});
