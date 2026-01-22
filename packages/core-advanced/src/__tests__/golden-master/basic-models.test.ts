/**
 * Golden Master Tests: Category 1 - Basic Models
 *
 * These tests establish the golden master descriptors for simple models
 * without nesting or complex composition.
 *
 * Reference: packages/core-advanced/gaps/GOLDEN_MASTER_TESTS_DESIGN.md
 * Section 4.1: Category 1 - Basic Models
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../define';
import { assertDescriptorsEqual } from './golden-master';

describe('Golden Master: Basic Models (Category 1)', () => {
  describe('Single Store', () => {
    it('should generate correct descriptor for single store with default value 0', () => {
      const oldDef = model({
        input: {
          $count: define.store(0),
        },
      });

      // Verify golden master structure
      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        $count: {
          kind: 'store',
          offset: 0,
          initial: 0,
        },
      });
      expect(oldDef.$descriptor!.facets).toEqual({});
    });

    it('should generate correct descriptor for single store with string default', () => {
      const oldDef = model({
        input: {
          $name: define.store(''),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        $name: {
          kind: 'store',
          offset: 0,
          initial: '',
        },
      });
    });

    it('should generate correct descriptor for single store with object default', () => {
      const oldDef = model({
        input: {
          $data: define.store({ value: 42 }),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        $data: {
          kind: 'store',
          offset: 0,
          initial: { value: 42 },
        },
      });
    });
  });

  describe('Single Event', () => {
    it('should generate correct descriptor for single event', () => {
      const oldDef = model({
        input: {
          trigger: define.event(),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        trigger: {
          kind: 'event',
          offset: 0,
        },
      });
    });

    it('should generate correct descriptor for typed event', () => {
      const oldDef = model({
        input: {
          click: define.event<{ x: number; y: number }>(),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        click: {
          kind: 'event',
          offset: 0,
        },
      });
    });
  });

  describe('Multiple Fields', () => {
    it('should generate sequential offsets for multiple stores', () => {
      const oldDef = model({
        input: {
          $a: define.store(1),
          $b: define.store(2),
          $c: define.store(3),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(3);
      expect(oldDef.$descriptor!.schema).toEqual({
        $a: {
          kind: 'store',
          offset: 0,
          initial: 1,
        },
        $b: {
          kind: 'store',
          offset: 1,
          initial: 2,
        },
        $c: {
          kind: 'store',
          offset: 2,
          initial: 3,
        },
      });
    });

    it('should generate sequential offsets for mixed stores and events', () => {
      const oldDef = model({
        input: {
          $a: define.store(1),
          e1: define.event(),
          $b: define.store(2),
          e2: define.event(),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(4);
      expect(oldDef.$descriptor!.schema).toEqual({
        $a: {
          kind: 'store',
          offset: 0,
          initial: 1,
        },
        e1: {
          kind: 'event',
          offset: 1,
        },
        $b: {
          kind: 'store',
          offset: 2,
          initial: 2,
        },
        e2: {
          kind: 'event',
          offset: 3,
        },
      });
    });
  });

  describe('Initial Values', () => {
    it('should preserve initial values correctly', () => {
      const oldDef = model({
        input: {
          $x: define.store(42),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.schema.$x.initial).toBe(42);
    });

    it('should handle undefined initial values', () => {
      const oldDef = model({
        input: {
          $x: define.store(undefined),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.schema.$x.initial).toBeUndefined();
    });

    it('should handle null initial values', () => {
      const oldDef = model({
        input: {
          $x: define.store(null),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.schema.$x.initial).toBeNull();
    });
  });

  describe('Array Fields', () => {
    it('should generate correct descriptor for array field', () => {
      const oldDef = model({
        input: {
          items: define.array<string>('item'),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(1);
      expect(oldDef.$descriptor!.schema).toEqual({
        items: {
          kind: 'array',
          offset: 0,
          initial: undefined,
        },
      });
    });
  });

  describe('Empty Models', () => {
    it('should handle model with no input', () => {
      const oldDef = model({});

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(0);
      expect(oldDef.$descriptor!.schema).toEqual({});
      expect(oldDef.$descriptor!.facets).toEqual({});
    });

    it('should handle model with empty input', () => {
      const oldDef = model({
        input: {},
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(0);
      expect(oldDef.$descriptor!.schema).toEqual({});
    });
  });

  describe('Golden Master Verification (Pre-Phase 2)', () => {
    /**
     * NOTE: These tests verify golden master descriptors from old API.
     *
     * Once Phase 2 (Core Compiler) is complete and the new-model API is
     * unified with the Harvard architecture, these tests will be extended to:
     *
     * 1. Create equivalent models using the new `props/units` API
     * 2. Compare descriptors using `assertDescriptorsEqual()`
     *
     * For now, we capture and document the expected descriptor structures.
     */

    it('should document golden master for single store model', () => {
      const goldenMaster = model({
        input: {
          $count: define.store(0),
        },
      });

      // Document golden master structure
      const descriptor = goldenMaster.$descriptor!;
      expect(descriptor.type).toBe('model');
      expect(descriptor.totalSize).toBe(1);
      expect(Object.keys(descriptor.schema)).toEqual(['$count']);
      expect(descriptor.schema.$count.offset).toBe(0);
      expect(descriptor.schema.$count.kind).toBe('store');
    });

    it('should document golden master for store + event model', () => {
      const goldenMaster = model({
        input: {
          $value: define.store(''),
          trigger: define.event(),
        },
      });

      const descriptor = goldenMaster.$descriptor!;
      expect(descriptor.totalSize).toBe(2);
      expect(Object.keys(descriptor.schema)).toEqual(['$value', 'trigger']);
      expect(descriptor.schema.$value.offset).toBe(0);
      expect(descriptor.schema.trigger.offset).toBe(1);
    });

    it('should document golden master for complex basic model', () => {
      const goldenMaster = model({
        input: {
          $a: define.store(1),
          $b: define.store(2),
          e1: define.event(),
          $c: define.store('test'),
          e2: define.event(),
        },
      });

      const descriptor = goldenMaster.$descriptor!;
      expect(descriptor.totalSize).toBe(5);

      // Verify sequential allocation
      const sortedKeys = Object.keys(descriptor.schema).sort();
      expect(sortedKeys).toEqual(['$a', '$b', '$c', 'e1', 'e2']);

      // Verify offsets are sequential
      const offsets = Object.values(descriptor.schema).map((f) => f.offset);
      expect(offsets).toEqual([0, 1, 2, 3, 4]);
    });
  });
});
