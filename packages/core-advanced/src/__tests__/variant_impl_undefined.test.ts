import { describe, it, expect } from 'vitest';
import { model, define, create } from '../index';
import { Store } from 'effector';

describe('Model Instance - Variant Implementation Robustness', () => {
  it('should not throw if a variant implementation returns undefined', () => {
    const m = model({
      input: {
        $status: define.store<'active' | 'inactive'>('active'),
      },
      variant: {
        source: (input: { $status: Store<'active' | 'inactive'> }) =>
          input.$status,
        cases: {
          active: (v: string) => v === 'active',
          inactive: (v: string) => v === 'inactive',
        },
      },
      impl: {
        active: () => {
          // returns undefined
        },
        inactive: () => {
          return {
            // returns something
          };
        },
      },
    });

    expect(() => create(m)).not.toThrow();
  });

  it('should not throw if a main implementation returns undefined', () => {
    const m = model({
      input: {
        $foo: define.store(0),
      },
      impl: () => {
        // returns undefined
      },
    });

    expect(() => create(m)).not.toThrow();
  });
});
