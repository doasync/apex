import { model, define } from '@effector/model-apex';
import { winningModel } from './variants/winning';
import { losingModel } from './variants/losing';
import { drawModel } from './variants/draw';

export const gameModel = model({
  props: {
    $score: define.store(0),
  },
  context: {
    $score: define.store(0),
  },
  modes: {
    state: {
      source: (instance) => instance.$score,
      match: (score: number) => {
        if (score > 0) return 'winning';
        if (score < 0) return 'losing';
        return 'draw';
      },
      cases: {
        winning: winningModel,
        losing: losingModel,
        draw: drawModel,
      },
    },
  },
});
