import { model, define } from '@effector/model-apex';
import { sample, createEvent } from 'effector';
import { interval } from 'patronum';

export const statsModel = model({
  props: {
    $totalLosingTime: define.store(0),
  },
  context: {
    $score: define.store(0),
  },
  impl(instance, { context }) {
    const $isLosing = context.$score.map((score: number) => score < 0);

    const start = createEvent();
    const stop = createEvent();

    const { tick, isRunning: $isRunning } = interval({
      timeout: 1000,
      start,
      stop,
    });

    sample({
      clock: $isLosing,
      source: $isRunning,
      filter: (running: boolean, losing: boolean) => losing && !running,
      target: start,
    });

    sample({
      clock: $isLosing,
      source: $isRunning,
      filter: (running: boolean, losing: boolean) => !losing && running,
      target: stop,
    });

    sample({
      clock: tick,
      source: instance.$totalLosingTime,
      fn: (time: number) => time + 1,
      target: instance.$totalLosingTime,
    });
  },
});
