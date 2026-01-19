import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent } from 'effector';
import { model } from '../model';
import { define } from '../define';
import { create } from '../instance';

describe('memory leak reproduction', () => {
  it('should verify that internal source store is cleaned up on instance destroy', () => {
    const sideEffect = vi.fn();
    const updateInput = createEvent<number>();
    const $input = createStore(0).on(updateInput, (_, v) => v);

    const myModel = model({
      input: {
        $i: define.store(0),
      },
      variant: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        source: ({ $i }: any) => {
          // Create a derived store that has a side effect
          // This derived store becomes the internal $source
          return $i.map((x: number) => {
            sideEffect(x);
            return x;
          });
        },
        cases: {
          a: (x: number) => x > 5,
          b: (x: number) => x <= 5,
        },
      },
    });

    const instance = create(myModel, {
      input: {
        $i: $input,
      },
    });

    // Initial state: map is called immediately upon creation/subscription
    expect(sideEffect).toHaveBeenCalled();
    const initialCalls = sideEffect.mock.calls.length;

    // Update input
    updateInput(1);
    expect(sideEffect).toHaveBeenCalledTimes(initialCalls + 1);

    // Destroy instance
    instance.destroy();

    // Update input again - should NOT trigger sideEffect if cleaned up
    updateInput(2);

    // If leak exists, sideEffect will be called again
    // If fixed, sideEffect remains at (initialCalls + 1)
    expect(sideEffect).toHaveBeenCalledTimes(initialCalls + 1);
  });
});
