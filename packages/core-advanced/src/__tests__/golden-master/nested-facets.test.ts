/**
 * Golden Master Tests: Category 2 - Nested Facets/Units
 *
 * These tests establish golden master descriptors for models with
 * nested facet/unit composition.
 *
 * Reference: packages/core-advanced/gaps/GOLDEN_MASTER_TESTS_DESIGN.md
 * Section 4.2: Category 2 - Nested Facets/Units
 */

import { describe, it, expect } from 'vitest';
import { legacyModel as model } from '../../legacy-adapter';
import { facet } from '../../facet';
import { define } from '../../define';
import { assertDescriptorsEqual } from './golden-master';

describe('Golden Master: Nested Facets (Category 2)', () => {
  describe('Single Facet', () => {
    it('should generate correct descriptor with single facet', () => {
      const FacetModel = facet({
        $value: define.store(10),
      });

      const oldDef = model({
        input: {
          $count: define.store(0),
        },
        facets: {
          nested: FacetModel,
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(2); // 1 (schema) + 1 (facet)
      expect(oldDef.$descriptor!.schema).toEqual({
        $count: {
          kind: 'store',
          offset: 0,
          initial: 0,
        },
      });
      expect(oldDef.$descriptor!.facets).toHaveProperty('nested');
      expect(oldDef.$descriptor!.facets.nested.offset).toBe(1);
      expect(oldDef.$descriptor!.facets.nested.descriptor.totalSize).toBe(1);
    });
  });

  describe('Multiple Facets', () => {
    it('should allocate sequential offsets for multiple facets', () => {
      const FacetA = facet({
        $a: define.store(1),
      });

      const FacetB = facet({
        $b: define.store(2),
      });

      const FacetC = facet({
        $c: define.store(3),
      });

      const oldDef = model({
        input: {},
        facets: {
          a: FacetA,
          b: FacetB,
          c: FacetC,
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(3); // 3 facets, each with size 1
      expect(oldDef.$descriptor!.facets.a.offset).toBe(0);
      expect(oldDef.$descriptor!.facets.b.offset).toBe(1);
      expect(oldDef.$descriptor!.facets.c.offset).toBe(2);
    });

    it('should handle input with multiple facets', () => {
      const FacetA = facet({
        $x: define.store(0),
      });

      const FacetB = facet({
        $y: define.store(0),
      });

      const oldDef = model({
        input: {
          $base: define.store(100),
        },
        facets: {
          a: FacetA,
          b: FacetB,
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(3); // 1 (base) + 1 (a) + 1 (b)
      expect(oldDef.$descriptor!.schema.$base.offset).toBe(0);
      expect(oldDef.$descriptor!.facets.a.offset).toBe(1);
      expect(oldDef.$descriptor!.facets.b.offset).toBe(2);
    });
  });

  describe('Deep Nesting', () => {
    it('should handle nested facet within facet', () => {
      const InnerFacet = facet({
        $inner: define.store('inner'),
      });

      const OuterFacet = facet({
        $outer: define.store('outer'),
        // Nested facets in facets require using Facet<any> which is allowed in shape
        inner: InnerFacet,
      });

      const oldDef = model({
        input: {
          $root: define.store('root'),
        },
        facets: {
          outer: OuterFacet,
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      // Root: 1, Outer: 1 + 1 (Inner) = 2, Inner: 1
      // Total: 1 (root) + 2 (outer) = 3
      expect(oldDef.$descriptor!.totalSize).toBe(3);

      // Verify nesting structure
      expect(oldDef.$descriptor!.facets.outer.offset).toBe(1);
      expect(oldDef.$descriptor!.facets.outer.descriptor.totalSize).toBe(2);
      // Note: nested facets within facets are stored at offset relative to parent
      // The current implementation allocates them within the parent's descriptor
      const outerDescriptor = oldDef.$descriptor!.facets.outer.descriptor;
      if (outerDescriptor.facets?.inner) {
        expect(outerDescriptor.facets.inner.offset).toBe(1); // Relative to OuterFacet
      }
    });
  });

  describe('Facet with Shape', () => {
    it('should analyze facet shape recursively', () => {
      const oldDef = model({
        input: {},
        facets: {
          shaped: facet({
            $x: define.store(1),
            $y: define.store(2),
            trigger: define.event(),
          }),
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      expect(oldDef.$descriptor!.totalSize).toBe(3); // Shaped facet has 3 fields
      expect(oldDef.$descriptor!.facets.shaped.descriptor.schema).toEqual({
        $x: {
          kind: 'store',
          offset: 0,
          initial: 1,
        },
        $y: {
          kind: 'store',
          offset: 1,
          initial: 2,
        },
        trigger: {
          kind: 'event',
          offset: 2,
        },
      });
    });
  });

  describe('Extra Input + Facets', () => {
    it('should merge input and extra before facet allocation', () => {
      const FacetModel = facet({
        $facetValue: define.store(0),
      });

      const oldDef = model({
        input: {
          $input1: define.store(1),
        },
        extra: {
          $extra1: define.store(2),
        },
        facets: {
          facet1: FacetModel,
        },
      });

      expect(oldDef.$descriptor).toBeDefined();
      // Schema: input1 (0), extra1 (1)
      // Facet: facet1 at offset 2
      expect(oldDef.$descriptor!.totalSize).toBe(3);

      // Verify schema fields are merged
      expect(oldDef.$descriptor!.schema).toHaveProperty('$input1');
      expect(oldDef.$descriptor!.schema).toHaveProperty('$extra1');
      expect(oldDef.$descriptor!.schema.$input1.offset).toBe(0);
      expect(oldDef.$descriptor!.schema.$extra1.offset).toBe(1);

      // Verify facet offset
      expect(oldDef.$descriptor!.facets.facet1.offset).toBe(2);
    });
  });

  describe('Golden Master Verification (Pre-Phase 2)', () => {
    /**
     * NOTE: These tests document golden master descriptors for nested models.
     *
     * After Phase 2, equivalent `props/units` models will be tested
     * for byte-identical descriptor generation.
     */

    it('should document golden master for nested facet model', () => {
      const SubFacet = facet({
        $sub: define.store('sub'),
      });

      const goldenMaster = model({
        input: {
          $main: define.store('main'),
        },
        facets: {
          sub: SubFacet,
        },
      });

      const descriptor = goldenMaster.$descriptor!;
      expect(descriptor.totalSize).toBe(2);
      expect(Object.keys(descriptor.schema)).toEqual(['$main']);
      expect(Object.keys(descriptor.facets)).toEqual(['sub']);
      expect(descriptor.schema.$main.offset).toBe(0);
      expect(descriptor.facets.sub.offset).toBe(1);
    });

    it('should document golden master for deeply nested model', () => {
      const Level3 = facet({
        $l3: define.store(3),
      });

      const Level2 = facet({
        $l2: define.store(2),
        // Level3 facet is referenced here
        l3: Level3,
      });

      const Level1 = facet({
        $l1: define.store(1),
        // Level2 facet is referenced here
        l2: Level2,
      });

      const goldenMaster = model({
        input: {
          $l0: define.store(0),
        },
        facets: { l1: Level1 },
      });

      const descriptor = goldenMaster.$descriptor!;
      // Current behavior: nested facets in shapes are treated as stores (size 1)
      // Level3 size: 1 ($l3)
      // Level2 size: 2 ($l2 + l3 as store)
      // Level1 size: 2 ($l1 + l2 as store)
      // Root size: 3 ($l0 + l1 facet)
      expect(descriptor.totalSize).toBe(3);

      // Verify nested structure
      expect(descriptor.facets.l1.descriptor.totalSize).toBe(2);
      // Nested facets in shapes end up in schema currently
      expect(descriptor.facets.l1.descriptor.schema.l2).toBeDefined();
    });
  });
});
