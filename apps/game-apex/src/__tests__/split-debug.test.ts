import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { allSettled, createStore, createEvent, sample, split, fork, is } from 'effector';
import { model, define, action, create } from '@effector/model-apex';
import { GameModel } from '../game/model';

describe('SPLIT vs SAMPLE Debug', () => {
  it('should prove split does not fire on initial value', async () => {
    const $source = createStore<boolean>(false);  // Initial: false
    const trueFired = createEvent<void>();
    const falseFired = createEvent<void>();
    const $trueCount = createStore<number>(0);
    const $falseCount = createStore<number>(0);

    $trueCount.on(trueFired, (n) => n + 1);
    $falseCount.on(falseFired, (n) => n + 1);

    split({
      source: $source,
      match: String,
      cases: {
        true: trueFired,
        false: falseFired,
      },
    });

    const scope = fork();

    console.log('\n=== SPLIT INITIAL VALUE TEST ===');
    console.log('Initial $source:', scope.getState($source));
    console.log('Initial trueCount:', scope.getState($trueCount));
    console.log('Initial falseCount:', scope.getState($falseCount));

    // Toggle to true
    await allSettled($source, { scope, params: true });
    console.log('After true - trueCount:', scope.getState($trueCount), 'falseCount:', scope.getState($falseCount));

    // Toggle back to false
    await allSettled($source, { scope, params: false });
    console.log('After false - trueCount:', scope.getState($trueCount), 'falseCount:', scope.getState($falseCount));

    // PROOF: split never fired for initial false value!
    // Only fired when actually changing value
    expect(scope.getState($trueCount)).toBe(1);  // Only fired once when going false->true
    expect(scope.getState($falseCount)).toBe(1); // Only fired once when going true->false
  });

  it('should prove sample does NOT fire on initial value (no clock provided)', async () => {
    const $source = createStore<string>('draw');  // Initial: 'draw'
    const drawTarget = createEvent<void>();
    const loseTarget = createEvent<void>();
    const $drawCount = createStore<number>(0);
    const $loseCount = createStore<number>(0);

    $drawCount.on(drawTarget, (n) => n + 1);
    $loseCount.on(loseTarget, (n) => n + 1);

    sample({
      source: $source,
      filter: (val) => val === 'draw',
      target: drawTarget,
    });
    sample({
      source: $source,
      filter: (val) => val === 'lose',
      target: loseTarget,
    });

    const scope = fork();

    console.log('\n=== SAMPLE INITIAL VALUE TEST ===');
    console.log('Initial $source:', scope.getState($source));
    console.log('Initial drawCount:', scope.getState($drawCount));
    console.log('Initial loseCount:', scope.getState($loseCount));

    // CORRECTED: sample does NOT fire on initial value when no clock is provided
    // It only fires when source changes and filter passes
    expect(scope.getState($drawCount)).toBe(0);  // Did NOT fire for initial value
    expect(scope.getState($loseCount)).toBe(0);  // Never fired because filter never passed

    // Now change the source to trigger sample
    await allSettled($source, { scope, params: 'lose' });  // Change to 'lose'
    expect(scope.getState($drawCount)).toBe(0);  // Still 0 because filter no longer passes
    expect(scope.getState($loseCount)).toBe(1);  // Fired because filter passes for 'lose'
  });

  it('should debug what happens with split and variant $active', async () => {
    const game = create(GameModel);
    const scope = fork();

    // Watch the losing $active store directly
    const losingActiveChanges: boolean[] = [];
    game.state.losing.__.$active.watch((v: boolean) => {
      losingActiveChanges.push(v);
      console.log('[WATCH] losing.$active changed to:', v);
    });

    // Watch the state.__.$current store
    const currentChanges: (string | null)[] = [];
    game.state.__.$current.watch((v: string | null) => {
      currentChanges.push(v);
      console.log('[WATCH] state.__.$current changed to:', v);
    });

    // Watch logger $active
    const loggerActiveChanges: boolean[] = [];
    game.logger.__.$active.watch((v: boolean) => {
      loggerActiveChanges.push(v);
      console.log('[WATCH] logger.$active changed to:', v);
    });

    // Watch the score store
    game.$score.watch((v: number) => {
      console.log('[WATCH] $score changed to:', v);
    });

    // Watch the action
    game.updateScore.watch((v: number) => {
      console.log('[WATCH] updateScore called with:', v);
    });

    // Initial state - draw mode (losing is inactive)
    console.log('\n=== INITIAL STATE (draw mode) ===');
    console.log('$score:', scope.getState(game.$score));
    console.log('$current mode:', scope.getState(game.state.__.$current));
    console.log('losing.$active:', scope.getState(game.state.losing.__.$active));
    console.log('logger.$active:', scope.getState(game.logger.__.$active));

    // Switch to winning mode
    console.log('\n=== SWITCH TO WINNING (score: 10) ===');
    console.log('About to call updateScore with 10...');
    console.log('game.state.__.set exists?', !!game.state.__.set);
    console.log('game.state.__.set type:', typeof game.state.__.set);
    console.log('game.state id:', (game.state as any).ctrl?.name);
    console.log('game.state.winning id:', (game.state.winning as any).ctrl?.name);
    console.log('Are they the same?', (game.state.winning as any).ctrl?.name === 'root#1.state.winning#3');
    
    // Test calling set directly
    console.log('Testing direct set call to "winning"...');
    await allSettled(game.state.__.set, { scope, params: 'winning' });
    console.log('After direct set to winning:');
    console.log('  $current mode:', scope.getState(game.state.__.$current));
    console.log('  winning.$active:', scope.getState(game.state.winning.__.$active));
    
    // Now test via updateScore
    console.log('\nNow testing via updateScore(-10)...');
    await allSettled(game.updateScore, { scope, params: -10 });
    console.log('$score:', scope.getState(game.$score));
    console.log('$current mode:', scope.getState(game.state.__.$current));
    console.log('winning.$active:', scope.getState(game.state.winning.__.$active));
    console.log('losing.$active:', scope.getState(game.state.losing.__.$active));
    console.log('logger.$active:', scope.getState(game.logger.__.$active));

    console.log('\n--- Color filter debug ---');
    const mode = scope.getState(game.state.__.$current);
    // Note: At this point we're in 'losing' mode
    // Only the active mode's stores are accessible
    let color: string;
    if (mode === 'losing') {
      color = scope.getState(game.state.losing.$color);
    } else if (mode === 'winning') {
      color = scope.getState(game.state.winning.$color);
    } else {
      color = scope.getState(game.state.draw.$color);
    }
    console.log('mode:', mode);
    console.log('selected color:', color);
    console.log('filter result:', typeof color === 'string');

    // Switch to losing mode
    console.log('\n=== SWITCH TO LOSING (score: -10) ===');
    await allSettled(game.updateScore, { scope, params: -10 });
    console.log('$score:', scope.getState(game.$score));
    console.log('$current mode:', scope.getState(game.state.__.$current));
    console.log('winning.$active:', scope.getState(game.state.winning.__.$active));
    console.log('losing.$active:', scope.getState(game.state.losing.__.$active));
    console.log('logger.$active:', scope.getState(game.logger.__.$active));

    // Switch back to draw mode
    console.log('\n=== SWITCH BACK TO DRAW (score: 0) ===');
    await allSettled(game.updateScore, { scope, params: 0 });
    console.log('$score:', scope.getState(game.$score));
    console.log('$current mode:', scope.getState(game.state.__.$current));
    console.log('losing.$active:', scope.getState(game.state.losing.__.$active));
    console.log('logger.$active:', scope.getState(game.logger.__.$active));

    // Test the actual assertion
    expect(scope.getState(game.logger.__.$active)).toBe(false);
  });

  it('should compare split vs sample behavior with raw $active', async () => {
    // Create a simple test model with split
    const $activeSource = createStore<boolean>(false);
    const enable = createEvent<void>();
    const disable = createEvent<void>();

    // Test 1: Using split
    const splitEnable = createEvent<void>();
    const splitDisable = createEvent<void>();
    const $splitActive = createStore<boolean>(false);

    $splitActive.on(splitEnable, () => true);
    $splitActive.on(splitDisable, () => false);

    split({
      source: $activeSource,
      match: String,
      cases: {
        true: splitEnable,
        false: splitDisable,
      },
    });

    // Test 2: Using sample
    const sampleEnable = createEvent<void>();
    const sampleDisable = createEvent<void>();
    const $sampleActive = createStore<boolean>(false);

    $sampleActive.on(sampleEnable, () => true);
    $sampleActive.on(sampleDisable, () => false);

    sample({
      source: $activeSource,
      filter: (active) => active === true,
      target: sampleEnable,
    });
    sample({
      source: $activeSource,
      filter: (active) => active === false,
      target: sampleDisable,
    });

    const scope = fork({
      values: [[$activeSource, false]],
    });

    console.log('\n=== RAW $active TEST ===');
    console.log('Initial $activeSource:', scope.getState($activeSource));
    console.log('Initial split active:', scope.getState($splitActive));
    console.log('Initial sample active:', scope.getState($sampleActive));

    // Toggle to true
    await allSettled($activeSource, { scope, params: true });
    console.log('After true - split:', scope.getState($splitActive), 'sample:', scope.getState($sampleActive));

    // Toggle to false
    await allSettled($activeSource, { scope, params: false });
    console.log('After false - split:', scope.getState($splitActive), 'sample:', scope.getState($sampleActive));

    // Toggle to true again
    await allSettled($activeSource, { scope, params: true });
    console.log('After true again - split:', scope.getState($splitActive), 'sample:', scope.getState($sampleActive));

    expect(scope.getState($splitActive)).toBe(true);
    expect(scope.getState($sampleActive)).toBe(true);
  });

  it('should check if $active is being guarded/wrapped', async () => {
    const game = create(GameModel);
    const scope = fork();

    console.log('\n=== CHECKING $active TYPE ===');

    // Access the raw $active store
    const losingActiveStore = game.state.losing.__.$active;
    console.log('losing.__.$active type:', typeof losingActiveStore);
    console.log('losing.__.$active kind:', (losingActiveStore as any).kind);
    console.log('losing.__.$active state:', scope.getState(losingActiveStore));

    // Check if it has RAW_UNIT (would indicate it's wrapped)
    const rawUnit = (losingActiveStore as any)[Symbol.for('apex.raw_unit')];
    console.log('Has RAW_UNIT?', !!rawUnit);
    if (rawUnit) {
      console.log('RAW_UNIT state:', scope.getState(rawUnit));
    }

    // Check __ properties
    console.log('losing.__ keys:', Object.keys(game.state.losing.__));
    console.log('losing.__.$active === isActiveStore?', game.state.losing.__.$active === (game.state.losing as any).ctrl.isActiveStore);
  });
});
