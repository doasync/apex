import { model, define, action, create } from '@effector/model-apex';
import { sample, createEvent, combine, split } from 'effector';
import { winningModel } from './model/winning';
import { losingModel } from './model/loosing';
import { drawModel } from './model/draw';

// Simple feature for demonstration
const loggerFeature = model({
  api: {
    $lastLog: define.store(''),
  },
  setup: ({ api }) => {
    const log = createEvent<string>();
    sample({
      clock: log,
      fn: (message: string) => `[${new Date().toISOString()}] ${message}`,
      target: api.$lastLog,
    });
    return { log };
  },
});

/**
 * Game Model
 *
 * Main game model that manages:
 * - Score tracking
 * - Mode switching (winning/losing/draw)
 * - Color display based on current mode
 * - Dynamic feature (logger) enabled in losing mode
 */
export const GameModel = model({
  api: {
    $score: define.store(0),
    updateScore: define.action<number>(),
    $color: define.store('gray'),
    $activeMode: define.store('draw'),
    $isLosing: define.store(false),
  },

  features: {
    logger: loggerFeature.active(false),
  },

  modes: {
    state: {
      winning: winningModel,
      losing: losingModel,
      draw: drawModel,
    },
  },

  setup: ({ api }) => {
    // Derived: IsLosing from ActiveMode
    sample({
      source: api.$activeMode,
      fn: (mode: string) => mode === 'losing',
      target: api.$isLosing,
    });

    // Mode switching: Score -> Current Mode
    action({
      clock: api.$score,
      source: api.$score,
      target: {
        setMode: api.state.__.setMode,
        $activeMode: api.$activeMode,
      },
      commit: (target, score: number) => {
        const newMode = score > 0 ? 'winning' : score < 0 ? 'losing' : 'draw';
        target.setMode(newMode);
        target.$activeMode(newMode);
      },
    });

    // Color selection: Current Mode + Mode Colors -> $color
    sample({
      source: {
        mode: api.state.__.$current,
        winning: api.state.winning.$color,
        draw: api.state.draw.$color,
        losing: api.state.losing.$color,
      },
      fn: ({ mode, winning, draw, losing }: any) => {
        return mode === 'winning' ? winning : mode === 'losing' ? losing : draw;
      },
      target: api.$color,
    });

    // Feature interaction: Enable logger when losing, disable otherwise
    split({
      source: api.state.losing.__.$active,
      match: String,
      cases: {
        true: api.logger.__.enable,
        false: api.logger.__.disable,
      },
    });

    // Input wiring: updateScore action -> $score store
    action({
      clock: api.updateScore,
      target: {
        $score: api.$score,
      },
      commit: (target, _, newScore: number) => {
        target.$score(newScore);
      },
    });
  },
});
