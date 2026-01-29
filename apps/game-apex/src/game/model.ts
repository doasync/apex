import { model, define } from '@effector/model-apex';
import { winningModel } from './model/winning';
import { losingModel } from './model/loosing';
import { drawModel } from './model/draw';
import { sample, createEvent } from 'effector';

// Simple feature for demonstration
const loggerFeature = model({
  props: { $lastLog: define.store('') },
  impl: (props) => {
    const log = createEvent<string>();
    sample({ clock: log, target: props.$lastLog });
    return { log };
  },
});

export const GameModel = model({
  props: {
    $score: define.store(0),
    updateScore: define.event<number>(),
    $color: define.store('gray'),
    $activeMode: define.store('draw'),
    $isLosing: define.derived<boolean>(),
  },

  features: {
    logger: loggerFeature.active(false),
  },

  modes: {
    state: {
      winning: winningModel,
      losing: {
        model: losingModel,
        inject: (scope: any) => ({
          $score: scope.$score,
        }),
      },
      draw: drawModel,
    },
  },

  impl: (scope, { modes, features }) => {
    // Debug logging
    scope.$activeMode.watch((m) => console.log(`[GameModel] $activeMode changed to: ${m}`));

    // Derived: IsLosing from ActiveMode
    const $isLosing = scope.$activeMode.map((mode) => mode === 'losing');

    // 1. Reactive derivation: Score -> Mode Name
    sample({
      clock: scope.$score,
      fn: (score: number) => {
        console.log(`[GameModel] Recalculating target mode for score: ${score}`);
        if (score > 0) return 'winning';
        if (score < 0) return 'losing';
        return 'draw';
      },
      target: [scope.$activeMode, modes.state.$current],
    });

    // 2. Reactive derivation: Active Mode -> Visual Color
    sample({
      clock: [
        modes.state.$current,
        scope.state.winning.$color,
        scope.state.losing.$color,
        scope.state.draw.$color,
      ],
      source: {
        mode: modes.state.$current,
        winning: scope.state.winning.$color,
        losing: scope.state.losing.$color,
        draw: scope.state.draw.$color,
      },
      fn: ({ mode, winning, losing, draw }) => {
        console.log(`[GameModel] Recalculating color for mode: ${mode}`);
        if (mode === 'winning') return winning;
        if (mode === 'losing') return losing;
        return draw;
      },
      target: scope.$color,
    });

    // 3. Feature interaction: logger active in losing mode
    sample({
      clock: modes.state.losing.enter,
      target: features.logger.enable,
    });

    sample({
      clock: modes.state.losing.exit,
      target: features.logger.disable,
    });

    // 4. Input wiring
    sample({
      clock: scope.updateScore,
      target: scope.$score,
    });

    // Return derived stores for injection
    return { $isLosing };
  },
});
