/**
 * APEX 3.2: Mixed Scenarios Tests
 */

import { describe, it, expect } from 'vitest';
import { createStore, sample } from 'effector';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';
import {
  createModelWithRequiredDeps,
  createModelWithoutDeps,
  createVariantWithDeps,
  createVariantWithoutDeps,
} from './fixtures';

describe('APEX 3.2: Mixed Scenarios', () => {
  it('should handle mix of auto-deferred and non-deferred types', () => {
    const receivedApiKeys: string[] = [];
    const AutoDeferredModel = createModelWithRequiredDeps();
    const NonDeferredModel = createModelWithoutDeps();
    const VariantWithDeps = createVariantWithDeps();
    const VariantNoDeps = createVariantWithoutDeps();

    const AutoDeferredUnion = define.union({
      variants: {
        v1: VariantWithDeps,
        v2: VariantNoDeps,
      },
      initial: 'v2',
    });

    const NonDeferredUnion = define.union({
      variants: {
        v1: VariantNoDeps,
        v2: VariantNoDeps,
      },
      initial: 'v1',
    });

    const ParentModel = model({
      api: {
        $score: define.store(100),
        // Auto-deferred (has required deps)
        autoChild: AutoDeferredModel,
        // NOT auto-deferred
        normalChild: NonDeferredModel,
        // Auto-deferred (variant has deps)
        autoUnion: AutoDeferredUnion,
        // NOT auto-deferred
        normalUnion: NonDeferredUnion,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));

        // Create auto-deferred types
        const autoChild = create(AutoDeferredModel, {
          deps: { $value: api.$score },
        });
        const autoUnion = create(AutoDeferredUnion, {
          deps: { v1: { $score: api.$score } },
        });

        return { autoChild, autoUnion };
      },
    });

    create({ model: ParentModel });

    // Auto-deferred should NOT be in api
    expect(receivedApiKeys).not.toContain('autoChild');
    expect(receivedApiKeys).not.toContain('autoUnion');

    // Non-deferred SHOULD be in api
    expect(receivedApiKeys).toContain('normalChild');
    expect(receivedApiKeys).toContain('normalUnion');
  });

  it('should handle deeply nested auto-deferred models', () => {
    const receivedApiKeys: string[] = [];
    
    // Deep child with deps
    const DeepChild = model({
      deps: {
        $deepValue: define.store(0),
      },
      api: {
        $result: define.store(0),
      },
      impl: ({ deps, api }) => {
        sample({ clock: deps.$deepValue, target: api.$result });
        return {};
      },
    });

    // Middle model containing deep child
    const MiddleModel = model({
      api: {
        deep: DeepChild, // Auto-deferred because DeepChild has required deps
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        // Must create deep child
        const deep = create(DeepChild, {
          deps: { $deepValue: createStore(42) },
        });
        return { deep };
      },
    });

    // Root model
    const RootModel = model({
      api: {
        middle: MiddleModel, // Auto-deferred because MiddleModel's api contains deferred child
      },
      impl: ({ api, create }) => {
        const middle = create(MiddleModel);
        return { middle };
      },
    });

    const instance = create({ model: RootModel });

    // Middle should NOT be in api
    expect(receivedApiKeys).not.toContain('deep');

    // Instance should be fully wired
    expect(instance.middle).toBeDefined();
    expect(instance.middle.deep).toBeDefined();
  });
});
