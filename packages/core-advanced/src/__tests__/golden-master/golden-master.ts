/**
 * Golden Master Test Framework
 *
 * This module provides utilities for verifying that the new `props/units` API
 * generates byte-identical internal `ModelDescriptor` objects as the old
 * `input/facets` API.
 *
 * Design Reference: packages/core-advanced/gaps/GOLDEN_MASTER_TESTS_DESIGN.md
 */

import type {
  ModelDescriptor,
  FieldDescriptor,
  FacetDescriptor,
  VariantDescriptor,
  Offset,
} from '../../model';

/**
 * Normalized descriptor type that removes circular references and ensures
 * deterministic serialization for JSON comparison.
 *
 * The AccessorClass is excluded because it's a class constructor that
 * contains circular references and cannot be stringified.
 */
export interface NormalizedDescriptor {
  type: 'model';
  totalSize: number;
  schema: Record<string, NormalizedFieldDescriptor>;
  facets: Record<string, NormalizedFacetDescriptor>;
  variants?: NormalizedVariantDescriptor;
}

export interface NormalizedFieldDescriptor {
  kind: 'store' | 'event' | 'ref' | 'array';
  offset: Offset;
  initial?: unknown;
}

export interface NormalizedFacetDescriptor {
  offset: Offset;
  descriptor: NormalizedDescriptor;
}

export interface NormalizedVariantDescriptor {
  tagOffset: Offset;
  cases: Record<string, { offset: Offset; descriptor: NormalizedDescriptor }>;
}

/**
 * Normalizes a ModelDescriptor for JSON comparison.
 *
 * Key operations:
 * 1. Removes AccessorClass (circular reference)
 * 2. Recursively normalizes nested descriptors
 * 3. Sorts object keys for deterministic stringification
 *
 * @param descriptor - The raw ModelDescriptor to normalize
 * @returns A normalized descriptor suitable for JSON comparison
 */
export function normalizeDescriptor(
  descriptor: ModelDescriptor,
): NormalizedDescriptor {
  return {
    type: descriptor.type,
    totalSize: descriptor.totalSize,
    schema: sortKeys(descriptor.schema),
    facets: normalizeFacets(descriptor.facets),
    variants: descriptor.variants
      ? normalizeVariants(descriptor.variants)
      : undefined,
  };
}

/**
 * Recursively normalizes facet descriptors.
 *
 * @param facets - The raw facet descriptors
 * @returns Normalized facet descriptors
 */
function normalizeFacets(
  facets: Record<string, FacetDescriptor>,
): Record<string, NormalizedFacetDescriptor> {
  const normalized: Record<string, NormalizedFacetDescriptor> = {};

  for (const [key, facet] of Object.entries(facets)) {
    normalized[key] = {
      offset: facet.offset,
      descriptor: normalizeDescriptor(facet.descriptor),
    };
  }

  return sortKeys(normalized);
}

/**
 * Normalizes variant descriptors.
 *
 * @param variants - The raw variant descriptor
 * @returns Normalized variant descriptor
 */
function normalizeVariants(
  variants: VariantDescriptor,
): NormalizedVariantDescriptor {
  const normalizedCases: Record<
    string,
    { offset: Offset; descriptor: NormalizedDescriptor }
  > = {};

  for (const [caseName, caseDesc] of Object.entries(variants.cases)) {
    normalizedCases[caseName] = {
      offset: caseDesc.offset,
      descriptor: normalizeDescriptor(caseDesc.descriptor),
    };
  }

  return {
    tagOffset: variants.tagOffset,
    cases: sortKeys(normalizedCases),
  };
}

/**
 * Sorts object keys alphabetically for deterministic JSON stringification.
 *
 * This is crucial because JSON.stringify key order can vary between
 * JavaScript engines, which would cause false negatives in comparisons.
 *
 * @param obj - The object to sort keys for
 * @returns A new object with sorted keys
 */
function sortKeys<T extends Record<string, unknown>>(obj: T): T {
  const sortedEntries = Object.entries(obj).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  return Object.fromEntries(sortedEntries) as T;
}

/**
 * Generates a human-readable diff between two JSON strings.
 *
 * @param expected - The expected JSON string
 * @param actual - The actual JSON string
 * @returns A formatted diff string
 */
function generateDiff(expected: string, actual: string): string {
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const diff: string[] = [];

  const maxLines = Math.max(expectedLines.length, actualLines.length);

  for (let i = 0; i < maxLines; i++) {
    const expLine = expectedLines[i];
    const actLine = actualLines[i];

    if (expLine === actLine) {
      diff.push(`  ${expLine}`);
    } else {
      if (expLine !== undefined) {
        diff.push(`- ${expLine}`);
      }
      if (actLine !== undefined) {
        diff.push(`+ ${actLine}`);
      }
    }
  }

  return diff.join('\n');
}

/**
 * Core assertion for golden master testing.
 *
 * Compares two ModelDescriptors and throws a detailed error if they differ.
 * This is the primary assertion used throughout the golden master test suite.
 *
 * @param oldDescriptor - The descriptor from the trusted old API (Golden Master)
 * @param newDescriptor - The descriptor from the new API (System Under Test)
 * @param context - A descriptive context string for the test case
 * @throws Error if descriptors are not byte-identical
 *
 * @example
 * ```ts
 * const oldDef = oldModel({ input: { $x: define.store(0) } });
 * const newDef = newModel({ props: { $x: define.store(0) } });
 *
 * assertDescriptorsEqual(
 *   oldDef.$descriptor!,
 *   newDef.$descriptor!,
 *   'Single Store Model'
 * );
 * ```
 */
export function assertDescriptorsEqual(
  oldDescriptor: ModelDescriptor,
  newDescriptor: ModelDescriptor,
  context: string,
): void {
  const normalizedOld = JSON.stringify(
    normalizeDescriptor(oldDescriptor),
    null,
    2,
  );
  const normalizedNew = JSON.stringify(
    normalizeDescriptor(newDescriptor),
    null,
    2,
  );

  if (normalizedOld !== normalizedNew) {
    const diff = generateDiff(normalizedOld, normalizedNew);

    throw new Error(
      `Golden Master assertion failed for: ${context}\n\n` +
        `Expected (Old API):\n${normalizedOld}\n\n` +
        `Actual (New API):\n${normalizedNew}\n\n` +
        `Diff:\n${diff}`,
    );
  }
}

/**
 * Helper function to extract specific field information from a descriptor.
 * Useful for debugging test failures.
 *
 * @param descriptor - The ModelDescriptor to inspect
 * @param fieldPath - Dot-notation path to the field (e.g., "$count.offset")
 * @returns The value at the specified path, or undefined if not found
 */
export function getFieldInfo(
  descriptor: ModelDescriptor,
  fieldPath: string,
): unknown {
  const parts = fieldPath.split('.');
  let current: unknown = descriptor;

  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * Creates a summary report for a descriptor comparison.
 *
 * @param oldDescriptor - The descriptor from the old API
 * @param newDescriptor - The descriptor from the new API
 * @returns A summary object highlighting key comparison points
 */
export function createDescriptorSummary(
  oldDescriptor: ModelDescriptor,
  newDescriptor: ModelDescriptor,
): {
  totalSizeMatch: boolean;
  schemaFieldCount: { old: number; new: number };
  facetCount: { old: number; new: number };
  variantPresent: { old: boolean; new: boolean };
} {
  return {
    totalSizeMatch: oldDescriptor.totalSize === newDescriptor.totalSize,
    schemaFieldCount: {
      old: Object.keys(oldDescriptor.schema).length,
      new: Object.keys(newDescriptor.schema).length,
    },
    facetCount: {
      old: Object.keys(oldDescriptor.facets).length,
      new: Object.keys(newDescriptor.facets).length,
    },
    variantPresent: {
      old: !!oldDescriptor.variants,
      new: !!newDescriptor.variants,
    },
  };
}

/**
 * Test helper that logs descriptor information for debugging.
 *
 * @param descriptor - The descriptor to log
 * @param label - A label for the log output
 */
export function logDescriptor(
  descriptor: ModelDescriptor,
  label: string,
): void {
  console.group(label);
  console.log('Total Size:', descriptor.totalSize);
  console.log('Schema Keys:', Object.keys(descriptor.schema));
  console.log('Facet Keys:', Object.keys(descriptor.facets));
  if (descriptor.variants) {
    console.log('Variant Cases:', Object.keys(descriptor.variants.cases));
  }
  console.log(
    'Full Descriptor:',
    JSON.stringify(normalizeDescriptor(descriptor), null, 2),
  );
  console.groupEnd();
}
