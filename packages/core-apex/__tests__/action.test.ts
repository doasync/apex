import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, createEffect, fork, allSettled } from 'effector';
import { action } from '../src/action';

describe('action() helper', () => {
  it('should trigger on clock and update target store', async () => {
    const $s = createStore(0);
    const trigger = createEvent<number>();

    action({
      clock: trigger,
      target: { $s },
      commit: (target, _, payload) => {
        target.$s(payload);
      },
    });

    const scope = fork();
    await allSettled(trigger, { scope, params: 10 });
    expect(scope.getState($s)).toBe(10);
  });

  it('should read from source', async () => {
    const $source = createStore(5);
    const $target = createStore(0);
    const trigger = createEvent<void>();

    action({
      clock: trigger,
      source: { val: $source },
      target: { $target },
      commit: (target, { val }) => {
        target.$target(val * 2);
      },
    });

    const scope = fork();
    await allSettled(trigger, { scope });
    expect(scope.getState($target)).toBe(10);
  });

  it('should apply operations atomically (order check)', async () => {
    const $s = createStore(0);
    const trigger = createEvent<void>();

    action({
      clock: trigger,
      target: { $s },
      commit: (target) => {
        target.$s(1);
        target.$s(2);
        target.$s(3);
      },
    });

    const scope = fork();
    await allSettled(trigger, { scope });

    expect(scope.getState($s)).toBe(3);
  });

  it('should filter execution', async () => {
    const $s = createStore(0);
    const trigger = createEvent<number>();

    action({
      clock: trigger,
      target: { $s },
      filter: (p) => p > 5,
      commit: (target, _, payload) => {
        target.$s(payload);
      },
    });

    const scope = fork();
    await allSettled(trigger, { scope, params: 3 });
    expect(scope.getState($s)).toBe(0);

    await allSettled(trigger, { scope, params: 10 });
    expect(scope.getState($s)).toBe(10);
  });

  it('should support multiple targets (events, effects, stores)', async () => {
    const $s = createStore(0);
    const ev = createEvent<number>();
    const fx = createEffect((p: number) => p);
    const trigger = createEvent<number>();

    // 1. Establish relationships
    const $evCount = createStore(0).on(ev, (_, p) => {
      console.log('3. on', p);
      return p;
    });
    const $fxCount = createStore(0).on(fx, (_, p) => p);
    ev.watch((payload) => console.log('2. watch', payload));
    // 2. Action setup
    action({
      clock: trigger,
      target: { $s, ev, fx },
      commit: (target, _, payload) => {
        console.log('1. commit', payload);
        target.$s(payload);
        target.ev(payload + 1);
        target.fx(payload + 2);
      },
    });

    // 3. Fork and trigger
    const scope = fork();

    await allSettled(trigger, { scope, params: 10 });

    expect(scope.getState($s)).toBe(10);
    expect(scope.getState($evCount)).toBe(11);
    expect(scope.getState($fxCount)).toBe(12);
  });

  it('should support shorthand return for single target', async () => {
    const $s = createStore(0);
    const trigger = createEvent<number>();

    action({
      clock: trigger,
      target: { $s },
      commit: (_, __, payload) => payload * 2,
    });

    const scope = fork();
    await allSettled(trigger, { scope, params: 10 });
    expect(scope.getState($s)).toBe(20);
  });

  it('should handle array clocks', async () => {
    const $s = createStore(0);
    const e1 = createEvent<void>();
    const e2 = createEvent<void>();

    action({
      clock: [e1, e2],
      target: { $s },
      commit: (target) => {
        target.$s(1);
      },
    });

    const scope = fork();
    await allSettled(e1, { scope });
    expect(scope.getState($s)).toBe(1);

    await allSettled($s, { scope, params: 0 }); // reset
    await allSettled(e2, { scope });
    expect(scope.getState($s)).toBe(1);
  });

  it('should warn and no-op if no clock provided', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const $s = createStore(0);

    action({
      target: { $s },
      commit: (target: any) => {
        target.$s(1);
      },
    } as any);

    expect(warnSpy).toHaveBeenCalledWith(
      '[action] No clock provided. The action will not be automatically triggered.',
    );
    warnSpy.mockRestore();
  });
});
