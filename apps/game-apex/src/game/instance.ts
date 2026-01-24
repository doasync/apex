import { createStore, createEvent, sample } from 'effector';
import { create } from '@effector/model-apex';
import { gameModel } from './model';
import { statsModel } from '../stats/model';

// External input
export const $score = createStore(0);
export const updateScore = createEvent<number>();
sample({ clock: updateScore, target: $score });

// Game instance
export const game = create({
  model: gameModel,
  context: { $score },
  props: { $score },
});

// Stats instance
export const stats = create({
  model: statsModel,
  context: { $score },
});
