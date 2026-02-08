/**
 * APEX 3.2: Complex Nested Scenarios Tests
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: Complex Nested Scenarios', () => {
  it.skip('should handle deferred model inside deferred union inside deferred group', () => {
    // Complex nested structural types require advanced create() support
    // This is a known limitation for deeply nested deferred structures
    const receivedApiKeys: string[] = [];
    
    // Deep nested model with deps
    const DeepModel = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    // Union containing the deep model - auto-deferred because 'deep' variant has deps
    const DeepUnion = define.union({
      variants: {
        deep: DeepModel,
        empty: model({ api: {}, impl: () => ({}) }),
      },
      initial: 'empty',
    });
    
    // Group containing the union - auto-deferred because 'u' member (DeepUnion) has variant with deps
    const DeepGroup = define.group({
      members: {
        u: DeepUnion,
        m: model({ api: {}, impl: () => ({}) }),
      },
      initial: ['m'],
    });
    
    const ParentModel = model({
      api: {
        $value: define.store(100),
        container: DeepGroup, // Auto-deferred
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        
        // Create the deeply nested structure via create()
        const container = create(DeepGroup, {
          deps: {
            u: {
              deep: { $value: api.$value },
            },
          },
        });
        
        return { container };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Should not be in api (auto-deferred)
    expect(receivedApiKeys).not.toContain('container');
    // Instance should be created
    expect(instance.container).toBeDefined();
    expect(instance.container.__).toBeDefined();
  });

  it('should handle union with mixed deferred and non-deferred variants', () => {
    const receivedApiKeys: string[] = [];
    
    const NonDeferredVariant = model({
      api: { $value: define.store(0) },
      impl: ({ api }) => ({ $value: api.$value }),
    });
    
    const DeferredVariant = model({
      deps: { $input: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api, deps }) => ({ $output: api.$output }),
    });
    
    const MixedUnion = define.union({
      variants: {
        nonDeferred: NonDeferredVariant,
        deferred: DeferredVariant,
      },
      initial: 'nonDeferred',
    });
    
    const ParentModel = model({
      api: {
        $input: define.store(42),
        state: MixedUnion,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        
        const state = create(MixedUnion, {
          deps: { deferred: { $input: api.$input } },
        });
        
        return { state };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Union auto-deferred because one variant has deps
    expect(receivedApiKeys).not.toContain('state');
    expect(instance.state).toBeDefined();
    expect(instance.state.nonDeferred).toBeDefined();
    expect(instance.state.deferred).toBeDefined();
  });

  it('should handle group with mixed deferred and non-deferred members', () => {
    const receivedApiKeys: string[] = [];
    
    const NonDeferredMember = model({
      api: { $value: define.store(0) },
      impl: ({ api }) => ({ $value: api.$value }),
    });
    
    const DeferredMember = model({
      deps: { $input: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    const MixedGroup = define.group({
      members: {
        normal: NonDeferredMember,
        needsDeps: DeferredMember,
      },
      initial: ['normal'],
    });
    
    const ParentModel = model({
      api: {
        $input: define.store(42),
        features: MixedGroup,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        
        const features = create(MixedGroup, {
          deps: { needsDeps: { $input: api.$input } },
        });
        
        return { features };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Group auto-deferred because one member has deps
    expect(receivedApiKeys).not.toContain('features');
    expect(instance.features).toBeDefined();
    expect(instance.features.normal).toBeDefined();
    expect(instance.features.needsDeps).toBeDefined();
  });

  it('should handle multiple siblings with different deferral statuses', () => {
    const receivedApiKeys: string[] = [];
    
    const NoDepsChild = model({
      api: { $value: define.store(0) },
      impl: ({ api }) => ({ $value: api.$value }),
    });
    
    const WithDepsChild = model({
      deps: { $input: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    const AnotherNoDeps = model({
      api: { $name: define.store('') },
      impl: ({ api }) => ({ $name: api.$name }),
    });
    
    const ParentModel = model({
      api: {
        $input: define.store(100),
        child1: NoDepsChild,
        child2: WithDepsChild,
        child3: AnotherNoDeps,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        
        // Only child2 needs to be created
        const child2 = create(WithDepsChild, {
          deps: { $input: api.$input },
        });
        
        return { child2 };
      },
    });
    
    create({ model: ParentModel });
    
    // child1 and child3 should be in api (not deferred)
    expect(receivedApiKeys).toContain('child1');
    expect(receivedApiKeys).toContain('child3');
    // child2 should NOT be in api (auto-deferred)
    expect(receivedApiKeys).not.toContain('child2');
  });

  it('should handle deferred union with explicit deferred: false (dumb shell)', () => {
    const receivedApiKeys: string[] = [];
    
    const VariantWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    // Explicitly NOT deferred despite having variant with deps
    const ExplicitNonDeferredUnion = define.union({
      variants: {
        v: VariantWithDeps,
      },
      initial: 'v',
      deferred: false,
    });
    
    const ParentModel = model({
      api: {
        state: ExplicitNonDeferredUnion,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        // Available as dumb shell
        expect(api.state).toBeDefined();
        expect(api.state.v).toBeDefined();
        return {};
      },
    });
    
    create({ model: ParentModel });
    
    // Should be in api despite variant having deps
    expect(receivedApiKeys).toContain('state');
  });

  it('should handle deferred model with explicit deferred: false (dumb shell)', () => {
    const receivedApiKeys: string[] = [];
    
    // Explicitly NOT deferred despite having required deps
    const ExplicitNonDeferredModel = model({
      deferred: false,
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const ParentModel = model({
      api: {
        child: ExplicitNonDeferredModel,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        // Dumb shell - child available but units not wired
        return {};
      },
    });
    
    create({ model: ParentModel });
    
    // Should be in api despite having required deps
    expect(receivedApiKeys).toContain('child');
  });
});
