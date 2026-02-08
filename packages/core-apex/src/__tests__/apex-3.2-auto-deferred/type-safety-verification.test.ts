/**
 * APEX 3.2: Type Safety Verification Tests
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: Type Safety Verification', () => {
  it('should maintain correct accessor structure for deferred models', () => {
    const ChildWithDeps = model({
      deps: { $value: define.store(0) },
      api: {
        $data: define.store(''),
        update: define.action<string>(),
      },
      impl: ({ api }) => ({
        $data: api.$data,
        update: api.update,
      }),
    });
    
    const ParentModel = model({
      api: {
        $source: define.store(100),
        child: ChildWithDeps,
      },
      impl: ({ api, create }) => {
        const child = create(ChildWithDeps, {
          deps: { $value: api.$source },
        });
        
        // Just return - can't access child stores while impl is running
        return { child };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    // After creation, verify full structure
    expect(instance.child).toBeDefined();
    expect(instance.child.$data).toBeDefined();
    expect(typeof instance.child.$data.getState).toBe('function');
    expect(instance.child.update).toBeDefined();
    expect(instance.child.__).toBeDefined();
    expect(instance.child.__.$active).toBeDefined();
  });

  it('should maintain correct accessor structure for deferred unions', () => {
    const VariantA = model({
      api: { $value: define.store('a') },
      impl: ({ api }) => ({ $value: api.$value }),
    });
    
    const VariantB = model({
      deps: { $input: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const MyUnion = define.union({
      variants: { a: VariantA, b: VariantB },
      initial: 'a',
    });
    
    const ParentModel = model({
      api: {
        $num: define.store(42),
        state: MyUnion,
      },
      impl: ({ api, create }) => {
        const state = create(MyUnion, {
          deps: { b: { $input: api.$num } },
        });
        
        // Verify union has correct structure
        expect(state.__).toBeDefined();
        expect(state.__.$current).toBeDefined();
        expect(state.__.set).toBeDefined();
        expect(state.a).toBeDefined();
        expect(state.a.$value).toBeDefined();
        expect(state.b).toBeDefined();
        expect(state.b.$result).toBeDefined();
        expect(state.a.__).toBeDefined();
        expect(state.a.__.$active).toBeDefined();
        
        return { state };
      },
    });
    
    create({ model: ParentModel });
  });

  it('should maintain correct accessor structure for deferred groups', () => {
    const MemberA = model({
      deps: { $cfg: define.store(0) },
      api: { $data: define.store(0) },
      impl: ({ api }) => ({ $data: api.$data }),
    });
    
    const MemberB = model({
      api: { $flag: define.store(false) },
      impl: ({ api }) => ({ $flag: api.$flag }),
    });
    
    const MyGroup = define.group({
      members: { a: MemberA, b: MemberB },
      initial: ['b'],
    });
    
    const ParentModel = model({
      api: {
        $config: define.store(100),
        features: MyGroup,
      },
      impl: ({ api, create }) => {
        const features = create(MyGroup, {
          deps: { a: { $cfg: api.$config } },
        });
        
        // Verify group has correct structure
        expect(features.__).toBeDefined();
        expect(features.__.$current).toBeDefined();
        expect(features.a).toBeDefined();
        expect(features.a.$data).toBeDefined();
        expect(features.b).toBeDefined();
        expect(features.b.$flag).toBeDefined();
        
        return { features };
      },
    });
    
    create({ model: ParentModel });
  });
});
