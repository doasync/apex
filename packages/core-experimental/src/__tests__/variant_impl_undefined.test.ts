import { describe, it, expect } from 'vitest';
import { model, define, create } from '../index';

describe('Model Instance - Variant Implementation Robustness', () => {
  it('should not throw if a variant implementation returns undefined', () => {
    const m = model({
      input: {
        $status: define.store<'active' | 'inactive'>('active'),
      },
      variant: {
        source: (input: any) => input.$status,
        cases: {
          active: (v: any) => v === 'active',
          inactive: (v: any) => v === 'inactive',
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
