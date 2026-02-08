/**
 * APEX 3.2: Union Auto-Deferred Tests
 */

import { describe, it, expect } from 'vitest';
import { define } from '../../definitions';
import { model } from '../../model';
import { create } from '../../factory';
import { createVariantWithDeps, createVariantWithoutDeps } from './fixtures';

describe('APEX 3.2: Union Auto-Deferred', () => {
  describe('Union with variant having required deps is auto-deferred', () => {
    it('should NOT include union with variant deps in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const VariantWithDeps = createVariantWithDeps();
      const VariantNoDeps = createVariantWithoutDeps();

      const MyUnion = define.union({
        variants: {
          withDeps: VariantWithDeps, // Has required deps
          noDeps: VariantNoDeps,     // No deps
        },
        initial: 'noDeps',
        // Auto-deferred because 'withDeps' variant has deps
      });

      const ParentModel = model({
        api: {
          $score: define.store(100),
          state: MyUnion,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          // Create the union with deps
          const state = create(MyUnion, {
            deps: {
              withDeps: { $score: api.$score },
              noDeps: {},
            },
          });
          return { state };
        },
      });

      create({ model: ParentModel });

      // Union should NOT be in api (auto-deferred)
      expect(receivedApiKeys).not.toContain('state');
    });

    it('should create union with deps via create factory', () => {
      const VariantWithDeps = createVariantWithDeps();
      const VariantNoDeps = createVariantWithoutDeps();

      const MyUnion = define.union({
        variants: {
          withDeps: VariantWithDeps,
          noDeps: VariantNoDeps,
        },
        initial: 'noDeps',
      });

      const ParentModel = model({
        api: {
          $score: define.store(100),
          state: MyUnion,
        },
        impl: ({ api, create }) => {
          // Verify that $score is available in api (not auto-deferred)
          expect(api.$score).toBeDefined();
          const state = create(MyUnion, {
            deps: {
              withDeps: { $score: api.$score },
            },
          });
          return { state };
        },
      });

      const instance = create({ model: ParentModel });

      // Union should be accessible
      expect(instance.state).toBeDefined();
      expect(instance.state.__).toBeDefined();
      expect(instance.state.__.$current).toBeDefined();
      expect(instance.state.__.set).toBeDefined();

      // Variant accessors should work
      expect(instance.state.withDeps).toBeDefined();
      expect(instance.state.noDeps).toBeDefined();
    });
  });

  describe('Union with all variants having no deps is NOT auto-deferred', () => {
    it('should include union with no-deps variants in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const Variant1 = createVariantWithoutDeps();
      const Variant2 = createVariantWithoutDeps();

      const MyUnion = define.union({
        variants: {
          v1: Variant1,
          v2: Variant2,
        },
        initial: 'v1',
      });

      const ParentModel = model({
        api: {
          state: MyUnion, // NOT auto-deferred (no variant has required deps)
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: ParentModel });

      // Union SHOULD be in api (not deferred)
      expect(receivedApiKeys).toContain('state');
    });
  });

  describe('Explicit deferred flag overrides auto-detection for unions', () => {
    it('should NOT defer union with explicit deferred: false even with variant deps', () => {
      const receivedApiKeys: string[] = [];
      const VariantWithDeps = createVariantWithDeps();
      const VariantNoDeps = createVariantWithoutDeps();

      const MyUnion = define.union({
        variants: {
          withDeps: VariantWithDeps,
          noDeps: VariantNoDeps,
        },
        initial: 'noDeps',
        deferred: false, // Explicitly NOT deferred
      });

      const ParentModel = model({
        api: {
          state: MyUnion,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          // Union should be available as "dumb shell"
          expect(api.state).toBeDefined();
          return {};
        },
      });

      create({ model: ParentModel });

      // Union SHOULD be in api
      expect(receivedApiKeys).toContain('state');
    });
  });
});
