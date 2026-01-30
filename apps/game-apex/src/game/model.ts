import { model, define, action } from '@effector/model-apex';
import { sample, createEvent } from 'effector';
import { winningModel } from './model/winning';
import { losingModel } from './model/loosing';
import { drawModel } from './model/draw';

// Simple feature for demonstration
const loggerFeature = model({
  api: {
    $lastLog: define.store(''),
  },
  impl: ({ api }) => {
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
 *
 * Design follows NEW_DESIGN_EXAMPLE.ts pattern:
 * - Uses action() helper for transactional logic
 * - Dependency injection into mode cases
 * - Each mode model owns its internal state
 */
export const GameModel = model({
  api: {
    $score: define.storeWritable(0),
    updateScore: define.eventCallable<number>(),
    $color: define.storeWritable('gray'),
    $activeMode: define.storeWritable('draw'),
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

  impl: ({ api, modes, features }) => {
    // Derived: IsLosing from ActiveMode
    const $isLosing = api.$activeMode.map((mode: string) => mode === 'losing');

    // Mode switching: Score -> Current Mode
    // Positive score -> winning, Negative -> losing, Zero -> draw
    // Also sync to api.$activeMode for backward compatibility
    action({
      clock: api.$score,
      source: api.$score,
      target: {
        $current: modes.state.$current,
        $activeMode: api.$activeMode,
      },
      commit: (target, score: number) => {
        const newMode = score > 0 ? 'winning' : score < 0 ? 'losing' : 'draw';
        target.$current(newMode);
        target.$activeMode(newMode);
      },
    });

    // Color selection: Current Mode + Mode Colors -> $color
    // Uses source-only sample to react to ANY of the mode colors updating
    sample({
      source: {
        mode: modes.state.$current,
        winning: (api as any).state.winning.$color,
        draw: (api as any).state.draw.$color,
        losing: (api as any).state.losing.$color,
      },
      fn: ({ mode, winning, draw, losing }: any) => {
        return mode === 'winning' ? winning : mode === 'losing' ? losing : draw;
      },
      target: api.$color,
    });

    // Feature interaction: Enable logger when losing, disable otherwise
    sample({
      clock: modes.state.losing.$active,
      filter: (active: boolean) => active,
      target: features.logger.enable,
    });

    sample({
      clock: modes.state.losing.$active,
      filter: (active: boolean) => !active,
      target: features.logger.disable,
    });

    // Input wiring: updateScore event -> $score store
    action({
      clock: api.updateScore,
      target: {
        $score: api.$score,
      },
      commit: (target, _: any, newScore: number) => {
        target.$score(newScore);
      },
    });

    // Inject $score dependency into losing mode
    modes.state.losing.inject?.({ $score: api.$score });

    // Return derived stores for external use
    return { $isLosing };
  },
});
