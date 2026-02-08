import { model, define, action, create } from '@effector/model-apex';
import { sample, split } from 'effector';
import { winningModel } from './model/winning';
import { losingModel } from './model/loosing';
import { drawModel } from './model/draw';

// Simple feature for demonstration
const LoggerFeature = model({
  api: {
    $lastLog: define.store(''),
    log: define.event<string>(),
  },
  impl: ({ api }) => {
    sample({
      clock: api.log,
      fn: (message: string) => `[${new Date().toISOString()}] ${message}`,
      target: api.$lastLog,
    });
  },
});

// Define union for mutually exclusive game states
const GameState = define.union({
  initial: 'draw',
  variants: {
    winning: winningModel,
    losing: losingModel,
    draw: drawModel,
  },
  deferred: true,
});

/**
 * Game Model (Apex 3.0)
 *
 * Main game model that manages:
 * - Score tracking
 * - Mode switching (winning/losing/draw) via Union
 * - Color display based on current mode
 * - Dynamic feature (logger) via Group
 */
export const GameModel = model({
  api: {
    $score: define.store(0),
    updateScore: define.action<number>(),
    $color: define.store('gray'),
    $activeMode: define.store('draw'),
    $isLosing: define.store(false),
    logger: LoggerFeature,
    state: GameState,
  },

  impl: ({ api }) => {
    // Create the union with required deps injected
    const state = create({
      model: GameState,
      sharedDeps: {
        $score: api.$score,
      },
    });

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
        setMode: state.__.set,
        $activeMode: api.$activeMode,
      },
      commit: (target, score) => {
        const newMode = score > 0 ? 'winning' : score < 0 ? 'losing' : 'draw';
        target.setMode(newMode);
        target.$activeMode(newMode);
      },
    });

    // Color selection: Current Mode + Mode Colors -> $color
    sample({
      source: {
        mode: state.__.$current,
        winning: state.winning.$color,
        draw: state.draw.$color,
        losing: state.losing.$color,
      },
      filter: ({ mode, winning, draw, losing }: any) => {
        const color = mode === 'winning' ? winning : mode === 'losing' ? losing : draw;
        return typeof color === 'string';
      },
      fn: ({ mode, winning, draw, losing }: any) => {
        return mode === 'winning' ? winning : mode === 'losing' ? losing : draw;
      },
      target: api.$color,
    });

    // Feature interaction: Enable logger when losing, disable otherwise
    split({
      source: state.losing.__.$active,
      match: String,
      cases: {
        true: api.logger.__.enable,
        false: api.logger.__.disable,
      },
    });

    // Set initial logger state based on current mode (since split doesn't fire on initial)
    // When mode changes to losing, enable logger; otherwise disable
    sample({
      source: state.__.$current,
      filter: (mode: string | null) => mode !== 'losing',
      target: api.logger.__.disable,
    });

    // Input wiring: updateScore action -> $score store
    sample({
      clock: api.updateScore,
      target: api.$score,
    });

    // Return the created state to satisfy the api contract
    return { state };
  },
});
