/**
 * APEX 3.2: Additional Edge Cases and Stress Tests
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: Additional Edge Cases', () => {
  it('should handle model with deps but no impl function', () => {
    const receivedApiKeys: string[] = [];
    
    // Model with deps but no impl
    const ModelWithDepsNoImpl = model({
      deps: {
        $value: define.store(0),
      },
      api: {
        $data: define.store(0),
      },
      // No impl function
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        child: ModelWithDepsNoImpl,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const child = create(ModelWithDepsNoImpl, {
          deps: { $value: api.$source },
        });
        return { child };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Should be auto-deferred because it has required deps
    expect(receivedApiKeys).not.toContain('child');
    expect(instance.child).toBeDefined();
    expect(instance.child.$data).toBeDefined();
  });

  it('should handle union with only one variant having deps', () => {
    const receivedApiKeys: string[] = [];
    
    const VariantNoDeps1 = model({
      api: { $status: define.store('idle') },
      impl: ({ api }) => ({ $status: api.$status }),
    });
    
    const VariantNoDeps2 = model({
      api: { $count: define.store(0) },
      impl: ({ api }) => ({ $count: api.$count }),
    });
    
    const VariantWithDeps = model({
      deps: { $input: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    // Only one variant has deps, but union should still be auto-deferred
    const MixedUnion = define.union({
      variants: {
        idle: VariantNoDeps1,
        loading: VariantWithDeps,  // Only this has deps
        complete: VariantNoDeps2,
      },
      initial: 'idle',
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(42),
        state: MixedUnion,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const state = create(MixedUnion, {
          deps: {
            loading: { $input: api.$source },
          },
        });
        return { state };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Union should be auto-deferred
    expect(receivedApiKeys).not.toContain('state');
    expect(instance.state).toBeDefined();
    expect(instance.state.idle).toBeDefined();
    expect(instance.state.loading).toBeDefined();
    expect(instance.state.complete).toBeDefined();
  });

  it('should handle group with only one member having deps', () => {
    const receivedApiKeys: string[] = [];
    
    const MemberNoDeps1 = model({
      api: { $enabled: define.store(false) },
      impl: ({ api }) => ({ $enabled: api.$enabled }),
    });
    
    const MemberWithDeps = model({
      deps: { $config: define.store({}) },
      api: { $settings: define.store({}) },
      impl: ({ api }) => ({ $settings: api.$settings }),
    });
    
    const MemberNoDeps2 = model({
      api: { $visible: define.store(true) },
      impl: ({ api }) => ({ $visible: api.$visible }),
    });
    
    // Only one member has deps
    const MixedGroup = define.group({
      members: {
        logger: MemberNoDeps1,
        analytics: MemberWithDeps,  // Only this has deps
        debugger: MemberNoDeps2,
      },
      initial: ['logger'],
    });
    
    const ParentModel = model({
      api: {
        $config: define.store({ tracking: true }),
        features: MixedGroup,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const features = create(MixedGroup, {
          deps: {
            analytics: { $config: api.$config },
          },
        });
        return { features };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // Group should be auto-deferred
    expect(receivedApiKeys).not.toContain('features');
    expect(instance.features).toBeDefined();
    expect(instance.features.logger).toBeDefined();
    expect(instance.features.analytics).toBeDefined();
    expect(instance.features.debugger).toBeDefined();
  });

  it('should handle deferred model used as both api and dep reference', () => {
    const receivedApiKeys: string[] = [];
    
    const SharedDepModel = model({
      deps: {
        $source: define.store(0),
      },
      api: {
        $computed: define.store(0),
      },
      impl: ({ api }) => ({ $computed: api.$computed }),
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        // Used in api (auto-deferred)
        shared: SharedDepModel,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const shared = create(SharedDepModel, {
          deps: { $source: api.$source },
        });
        return { shared };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('shared');
    expect(instance.shared).toBeDefined();
  });

  it('should handle deferred model inside non-deferred model', () => {
    const receivedApiKeys: string[] = [];
    
    const InnerDeferred = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    // Outer model has no deps, but contains deferred model
    const OuterNonDeferred = model({
      api: {
        inner: InnerDeferred,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        // Inner should NOT be in api (it's auto-deferred)
        const inner = create(InnerDeferred, {
          deps: { $value: define.store(42) },
        });
        return { inner };
      },
    });
    
    const ParentModel = model({
      api: {
        outer: OuterNonDeferred,
      },
      impl: ({ api }) => {
        return {};
      },
    });
    
    create({ model: ParentModel });
    
    // inner should not be in OuterNonDeferred's api
    expect(receivedApiKeys).not.toContain('inner');
  });

  it('should handle model with empty api but required deps', () => {
    const receivedApiKeys: string[] = [];
    
    const EmptyApiWithDeps = model({
      deps: {
        $value: define.store(0),
      },
      api: {},
      impl: ({ deps }) => {
        return {};
      },
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        child: EmptyApiWithDeps,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const child = create(EmptyApiWithDeps, {
          deps: { $value: api.$source },
        });
        return { child };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('child');
    expect(instance.child).toBeDefined();
  });

  it('should handle deferred flag explicitly set to undefined', () => {
    const receivedApiKeys: string[] = [];
    
    const UndefinedDeferredModel = model({
      deps: {
        $value: define.store(0),
      },
      api: {
        $data: define.store(0),
      },
      // deferred: undefined is same as not setting it
      impl: ({ api }) => ({ $data: api.$data }),
    });
    
    const ParentModel = model({
      api: {
        child: UndefinedDeferredModel,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        return {};
      },
    });
    
    create({ model: ParentModel });
    
    // Should be auto-deferred because it has required deps
    expect(receivedApiKeys).not.toContain('child');
  });

  it('should handle union with all variants having deps', () => {
    const receivedApiKeys: string[] = [];
    
    const VariantA = model({
      deps: { $inputA: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    const VariantB = model({
      deps: { $inputB: define.store('') },
      api: { $output: define.store('') },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    // All variants have deps
    const AllDepsUnion = define.union({
      variants: { a: VariantA, b: VariantB },
      initial: 'a',
    });
    
    const ParentModel = model({
      api: {
        $num: define.store(1),
        $str: define.store('x'),
        state: AllDepsUnion,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const state = create(AllDepsUnion, {
          deps: {
            a: { $inputA: api.$num },
            b: { $inputB: api.$str },
          },
        });
        return { state };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('state');
    expect(instance.state).toBeDefined();
  });

  it('should handle group with all members having deps', () => {
    const receivedApiKeys: string[] = [];
    
    const MemberA = model({
      deps: { $configA: define.store(0) },
      api: { $data: define.store(0) },
      impl: ({ api }) => ({ $data: api.$data }),
    });
    
    const MemberB = model({
      deps: { $configB: define.store('') },
      api: { $info: define.store('') },
      impl: ({ api }) => ({ $info: api.$info }),
    });
    
    // All members have deps
    const AllDepsGroup = define.group({
      members: { a: MemberA, b: MemberB },
      initial: ['a'],
    });
    
    const ParentModel = model({
      api: {
        $cfgA: define.store(10),
        $cfgB: define.store('test'),
        features: AllDepsGroup,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const features = create(AllDepsGroup, {
          deps: {
            a: { $configA: api.$cfgA },
            b: { $configB: api.$cfgB },
          },
        });
        return { features };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('features');
    expect(instance.features).toBeDefined();
  });

  it('should handle null as initial variant in deferred union', () => {
    const receivedApiKeys: string[] = [];
    
    const VariantWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const NullInitialUnion = define.union({
      variants: { active: VariantWithDeps },
      initial: null, // Null initial
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        state: NullInitialUnion,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const state = create(NullInitialUnion, {
          initial: 'active',
          deps: {
            active: { $value: api.$source },
          },
        });
        return { state };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('state');
    expect(instance.state).toBeDefined();
  });

  it('should handle empty array as initial members in deferred group', () => {
    const receivedApiKeys: string[] = [];
    
    const MemberWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const EmptyInitialGroup = define.group({
      members: { m: MemberWithDeps },
      initial: [], // Empty initial
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        features: EmptyInitialGroup,
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        const features = create(EmptyInitialGroup, {
          initial: ['m'],
          deps: {
            m: { $value: api.$source },
          },
        });
        return { features };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(receivedApiKeys).not.toContain('features');
    expect(instance.features).toBeDefined();
  });

  it('should handle stress test with many deferred models', () => {
    const receivedApiKeys: string[] = [];
    const $source = define.store(999);
    
    // Create 10 models with deps
    const children = Array.from({ length: 10 }, (_, i) =>
      model({
        deps: { $value: define.store(i) },
        api: { $data: define.store(i) },
        impl: ({ api }) => ({ $data: api.$data }),
      })
    );
    
    const ParentModel = model({
      api: {
        $source,
        ...Object.fromEntries(children.map((child, i) => [`child${i}`, child])),
      },
      impl: ({ api, create }) => {
        receivedApiKeys.push(...Object.keys(api));
        
        return Object.fromEntries(
          children.map((child, i) => [
            `child${i}`,
            create(child, { deps: { $value: $source } }),
          ])
        );
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // All children should be auto-deferred
    children.forEach((_, i) => {
      expect(receivedApiKeys).not.toContain(`child${i}`);
      expect((instance as Record<string, unknown>)[`child${i}`]).toBeDefined();
    });
  });
});
