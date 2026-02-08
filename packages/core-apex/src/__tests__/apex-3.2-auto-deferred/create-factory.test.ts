/**
 * APEX 3.2: create() Factory Integration Tests
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: create() Factory Integration', () => {
  it('should provide create() function in impl context for deferred models', () => {
    let receivedCreate: unknown;
    
    const ChildWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const ParentModel = model({
      api: {
        child: ChildWithDeps,
      },
      impl: ({ create }) => {
        receivedCreate = create;
        return {};
      },
    });
    
    create({ model: ParentModel });
    
    expect(receivedCreate).toBeDefined();
    expect(typeof receivedCreate).toBe('function');
  });

  it('should allow creating multiple instances via create()', () => {
    const ChildWithDeps = model({
      deps: { $value: define.store(0) },
      api: { $result: define.store(0) },
      impl: ({ api }) => ({ $result: api.$result }),
    });
    
    const ParentModel = model({
      api: {
        $v1: define.store(10),
        $v2: define.store(20),
        child1: ChildWithDeps,
        child2: ChildWithDeps,
      },
      impl: ({ api, create }) => {
        const child1 = create(ChildWithDeps, {
          deps: { $value: api.$v1 },
        });
        const child2 = create(ChildWithDeps, {
          deps: { $value: api.$v2 },
        });
        return { child1, child2 };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(instance.child1).toBeDefined();
    expect(instance.child2).toBeDefined();
    expect(instance.child1).not.toBe(instance.child2);
  });

  it('should handle creating union via create() with variant-specific deps', () => {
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
    
    const MyUnion = define.union({
      variants: { a: VariantA, b: VariantB },
      initial: 'a',
    });
    
    const ParentModel = model({
      api: {
        $num: define.store(42),
        $str: define.store('hello'),
        state: MyUnion,
      },
      impl: ({ api, create }) => {
        const state = create(MyUnion, {
          deps: {
            a: { $inputA: api.$num },
            b: { $inputB: api.$str },
          },
        });
        return { state };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(instance.state).toBeDefined();
    expect(instance.state.a).toBeDefined();
    expect(instance.state.b).toBeDefined();
  });

  it('should handle creating group via create() with member-specific deps', () => {
    const MemberX = model({
      deps: { $inputX: define.store(0) },
      api: { $output: define.store(0) },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    const MemberY = model({
      deps: { $inputY: define.store('') },
      api: { $output: define.store('') },
      impl: ({ api }) => ({ $output: api.$output }),
    });
    
    const MyGroup = define.group({
      members: { x: MemberX, y: MemberY },
      initial: ['x'],
    });
    
    const ParentModel = model({
      api: {
        $num: define.store(100),
        $str: define.store('test'),
        features: MyGroup,
      },
      impl: ({ api, create }) => {
        const features = create(MyGroup, {
          deps: {
            x: { $inputX: api.$num },
            y: { $inputY: api.$str },
          },
        });
        return { features };
      },
    });
    
    const instance = create({ model: ParentModel });
    
    expect(instance.features).toBeDefined();
    expect(instance.features.x).toBeDefined();
    expect(instance.features.y).toBeDefined();
  });
});
