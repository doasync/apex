/**
 * Return Validation Tests
 *
 * Tests for verifying that impl() returns only what is defined in api.
 * Returning anything not defined in api should throw an error.
 */

import { describe, test, expect } from 'vitest';
import { createEvent } from 'effector';
import { model, define, create } from '../../index';

describe('Impl Return Validation', () => {
  test('should throw when returning a unit not defined in api', () => {
    const TestModel = model({
      api: {
        $value: define.store(0),
      },
      impl: () => {
        // Returning a unit that was NOT defined in api
        const log = createEvent<string>();
        return { log };
      },
    });

    // This should throw because 'log' is not defined in api
    expect(() => create(TestModel)).toThrow(/not defined in api|invalid return|extra key/i);
  });

  test('should throw when returning multiple units not in api', () => {
    const TestModel = model({
      api: {
        $count: define.store(0),
      },
      impl: () => {
        return {
          extraEvent: createEvent(),
          anotherStore: define.store(''),
        };
      },
    });

    expect(() => create(TestModel)).toThrow(/not defined in api|invalid return|extra key/i);
  });

  test('should allow empty return from impl', () => {
    const TestModel = model({
      api: {
        $value: define.store(0),
      },
      impl: () => {
        // No return - this is valid
      },
    });

    expect(() => create(TestModel)).not.toThrow();
  });

  test('should allow returning only keys defined in api', () => {
    const TestModel = model({
      api: {
        $local: define.store('initial'),
        updateLocal: define.action<string>(),
      },
      impl: ({ api }) => {
        // Setup internal wiring
        return {
          $local: api.$local, // Returning the same store defined in api
        };
      },
    });

    expect(() => create(TestModel)).not.toThrow();
  });
});
