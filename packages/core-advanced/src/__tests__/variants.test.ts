import { describe, it, expect } from 'vitest';
import { define } from '../define';
import { model } from '../model';
import { create } from '../instance';

describe('Model Variants (Multiverse Architecture)', () => {
  
  // 1. Basic Variant Support
  it('should allocate all variant cases statically', () => {
    const CaseModel = model({
      props: { $value: define.store(0) },
      impl: () => ({})
    });

    const Root = model({
      variants: {
        mode: {
          source: () => define.store('a'),
          cases: {
            a: CaseModel,
            b: CaseModel,
          }
        }
      }
    });

    const instance = create(Root);

    // Verify both cases exist simultaneously
    expect(instance.variants.mode.a).toBeDefined();
    expect(instance.variants.mode.b).toBeDefined();
    
    // Verify isolation
    instance.variants.mode.a.$value.setState(1);
    instance.variants.mode.b.$value.setState(2);

    expect(instance.variants.mode.a.$value.getState()).toBe(1);
    expect(instance.variants.mode.b.$value.getState()).toBe(2);
  });

  // 2. Nested Units inside Variants
  it('should support units inside variant cases', () => {
    const SubUnit = model({
      props: { $status: define.store('idle') }
    });

    const CaseWithUnit = model({
      units: {
        sub: SubUnit
      }
    });

    const Root = model({
      variants: {
        status: {
          source: () => define.store('off'),
          cases: {
            off: model({}),
            on: CaseWithUnit
          }
        }
      }
    });

    const instance = create(Root);

    console.log('CaseWithUnit accessor proto:', Object.getOwnPropertyNames((CaseWithUnit as any).$descriptor.AccessorClass.prototype));
    console.log('on instance proto:', Object.getOwnPropertyNames(Object.getPrototypeOf(instance.variants.status.on)));
    console.log('instance.variants.status.on:', !!instance.variants.status.on);
    console.log('instance.variants.status.on.sub:', !!(instance.variants.status.on as any).sub);

    expect(instance.variants.status.on.sub.$status).toBeDefined();
    expect(instance.variants.status.on.sub.$status.getState()).toBe('idle');
  });

  // 3. Overrides for Variants
  it('should support overriding variant props', () => {
    const CaseModel = model({
      props: { $tag: define.store('default') }
    });

    const Root = model({
      variants: {
        v: {
          source: () => define.store('x'),
          cases: { x: CaseModel, y: CaseModel }
        }
      }
    });

    const instance = create(Root, {
      variants: {
        v: {
          x: { $tag: 'custom-x' },
          y: { $tag: 'custom-y' }
        }
      }
    });

    expect(instance.variants.v.x.$tag.getState()).toBe('custom-x');
    expect(instance.variants.v.y.$tag.getState()).toBe('custom-y');
  });

  // 4. Variant Getters Cache (Reference Equality)
  it('should maintain reference equality for variant instances', () => {
    const Root = model({
      variants: {
        g: {
          source: () => define.store('c'),
          cases: { c: model({}) }
        }
      }
    });

    const instance = create(Root);
    const v1 = instance.variants.g.c;
    const v2 = instance.variants.g.c;

    expect(v1).toBe(v2);
  });

  // 5. Shared Memory (Harvard Architecture)
  it('should allocate variants in the same flat memory array', () => {
    // This is more of an internal check, but we can verify totalSize
    const M1 = model({ props: { a: define.store(1) } }); // size 1
    const Root = model({
      props: { root: define.store(0) }, // size 1
      variants: {
        v: {
          source: () => define.store('a'),
          cases: {
            a: M1, // size 1
            b: M1, // size 1
          }
        }
      }
    });

    expect(Root.$descriptor.totalSize).toBe(3); // root(1) + v.a(1) + v.b(1)
  });

  // 6. Deep Nesting
  it('should support deeply nested variants', () => {
    const Leaf = model({ props: { $val: define.store(42) } });
    const Mid = model({
      variants: {
        inner: {
          source: () => define.store('leaf'),
          cases: { leaf: Leaf }
        }
      }
    });
    const Root = model({
      variants: {
        outer: {
          source: () => define.store('mid'),
          cases: { mid: Mid }
        }
      }
    });

    const instance = create(Root);
    expect(instance.variants.outer.mid.variants.inner.leaf.$val.getState()).toBe(42);
  });

  // 7. TypeScript Type Inference
  it('should have correct TypeScript types for variants', () => {
    const M = model({
      props: { $p: define.store(1) },
      impl: ({ scope }) => ({
        $derived: scope.$p.map(v => v * 2)
      })
    });

    const Root = model({
      variants: {
        grp: {
          source: () => define.store('k'),
          cases: { k: M }
        }
      }
    });

    const instance = create(Root);
    
    const val: number = instance.variants.grp.k.$p.getState();
    const derived: number = instance.variants.grp.k.$derived.getState();
    
    expect(val).toBe(1);
    expect(derived).toBe(2);
  });
});
