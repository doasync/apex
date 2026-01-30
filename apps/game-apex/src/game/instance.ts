import { create } from '@effector/model-apex';
import { GameModel } from './model';
import { StatsModel } from '../stats/model';

// Game instance
export const game = create({ model: GameModel });

// Stats instance - inject $isLosing from game
export const stats = create({
  model: StatsModel,
  deps: {
    $isLosing: game.$isLosing,
  },
});
