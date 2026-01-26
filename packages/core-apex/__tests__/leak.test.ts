import { describe, it, expect } from 'vitest';
import { fork, allSettled, createEvent, sample } from 'effector';
import {
  model,
  define,
  create,
  unsafeZombieAccess,
} from '../index';
import { INSTANCES, type InstancesCache } from '../src/lifecycle';
import { detectLeak } from './utils/leak-detector';
import { getSubscriberCount } from './utils/leak-utils';

describe('core-apex Memory Leak Suite', () => {
  // Phase A: Naive Creation and Collection
  it('Phase A: should garbage collect simple model instances', async () => {
    const SimpleModel = model({
      props: {
        $value: define.store(0)
      }
    });

    await detectLeak(
      () => create(SimpleModel),
      (instance) => {
        expect(instance.$value).toBeDefined();
      },
      () => {}
    );
  });

  // Phase B: Feature Accessor Cache Retention
  it('Phase B: should garbage collect parent and child feature instances', async () => {
    const Child = model({ props: { $childValue: define.store(0) }});
    const Parent = model({ features: { child: Child } });

    await detectLeak(
      () => create(Parent),
      (instance: any) => {
        // Access feature to populate cache
        const child = instance.child;
        expect(child.$childValue).toBeDefined();
      },
      () => {}
    );
  });

  // Phase C: Mode Switching Memory
  it('Phase C: should garbage collect old mode instances after switching', async () => {
    const ModeA = model({ props: { $data: define.store('A') }});
    const ModeB = model({ props: { $data: define.store('B') }});
    const Switcher = model({
      props: { $mode: define.store('A') },
      modes: {
        group: {
          source: (s: any) => s.$mode,
          cases: { A: ModeA, B: ModeB }
        }
      }
    } as any);

    await detectLeak(
      () => create(Switcher),
      async (instance: any) => {
        const scope = fork();
        
        // Access Mode A
        expect(instance.group.A.$data).toBeDefined();
        
        // Switch to Mode B
        await allSettled(instance.$mode, { scope, params: 'B' });
        
        // Access Mode B
        expect(instance.group.B.$data).toBeDefined();

        // Switch back to Mode A
        await allSettled(instance.$mode, { scope, params: 'A' });
      },
      () => {}
    );
  });

  // Phase D: Recursive Models
  it('Phase D: should garbage collect deep hierarchies', async () => {
    const Leaf = model({ props: { $value: define.store(0) }});
    const Branch = model({ features: { leaf: Leaf } } as any);
    const Root = model({ features: { branch: Branch } } as any);

    const instance: any = create(Root);
    
    expect(instance.branch).toBeDefined();
    expect(instance.branch.leaf).toBeDefined();
    expect(instance.branch.leaf.$value).toBeDefined();

    await detectLeak(
      () => create(Root),
      (inst: any) => {
        expect(inst.branch.leaf.$value).toBeDefined();
      },
      () => {}
    );
  });

  // Phase E: Subscription Retention
  it('Phase E: should garbage collect instances with subscriptions', async () => {
    const M = model({ 
      props: { $value: define.store(0) },
      impl: (scope: any) => {
        const ev = createEvent();
        sample({
          clock: ev,
          source: scope.$value,
          target: scope.$value,
        });
      }
    });

    await detectLeak(
      () => create(M),
      (instance: any) => {
        const unwatch = instance.$value.watch(() => {});
        unwatch();
      },
      () => {}
    );
  });

  // Phase F: INSTANCES Cache Direct Check
  it('Phase F: should verify that INSTANCES cache accumulates entries (Concern #1 & #3)', async () => {
    const ModeA = model({ props: { $a: define.store(0) } });
    const ModeB = model({ props: { $b: define.store(0) } });
    const Switcher = model({
        props: { $mode: define.store('A') },
        modes: {
            group: {
                source: (s: any) => s.$mode,
                cases: { A: ModeA, B: ModeB }
            }
        }
    } as any);

    const instance: any = create(Switcher);
    const scope = fork();
    const cache = instance.memory[INSTANCES] as InstancesCache;

    // 1. Initial Access to Mode A
    expect(instance.group.A).toBeDefined();
    const sizeAfterA = cache.size;
    expect(sizeAfterA).toBeGreaterThan(0);

    // 2. Switch to Mode B
    await allSettled(instance.$mode, { scope, params: 'B' });
    
    // After switching, the cache size stays same (A purged, B added during walkLogic)
    // Switcher itself and potentially other roots remain
    // We expect 1 entry (for B), but different from A
    expect(cache.has(2)).toBe(true);
    expect(cache.has(1)).toBe(false); // A was purged
    expect(cache.size).toBe(sizeAfterA);
    
    // 3. Switch back to Mode A
    await allSettled(instance.$mode, { scope, params: 'A' });
    // Mode B purged, A added during walkLogic
    expect(cache.has(1)).toBe(true);
    expect(cache.has(2)).toBe(false); // B was purged
    expect(cache.size).toBe(sizeAfterA);
    
    // Re-access A
    expect(instance.group.A).toBeDefined();
    expect(cache.size).toBe(sizeAfterA);
  });
});
