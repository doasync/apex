import { create } from '@effector/model-apex';
import { GameModel } from './model';
import { StatsModel } from '../stats/model';

export const game = create(GameModel);

// Stats instance - inject $isLosing from game
export const stats = create({
  model: StatsModel,
  deps: {
    $isLosing: game.$isLosing,
  },
});
