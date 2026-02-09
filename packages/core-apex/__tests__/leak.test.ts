import { describe, it, expect } from 'vitest';
import { fork, allSettled, createEvent, sample } from 'effector';
import { model, define, create, unsafeZombieAccess } from '../index';
import { INSTANCES, type InstancesCache } from '../src/lifecycle';
import { detectLeak } from './utils/leak-detector';
import { getSubscriberCount } from './utils/leak-utils';

describe('core-apex Memory Leak Suite', () => {
  // Phase A: Naive Creation and Collection
  it('Phase A: should garbage collect simple model instances', async () => {
    const SimpleModel = model({
      api: {
        $value: define.store(0),
      },
    });

    await detectLeak(
      () => create(SimpleModel),
      (instance) => {
        expect(instance.$value).toBeDefined();
      },
      () => {},
    );
  });

  // Phase B: Feature Accessor Cache Retention
  it('Phase B: should garbage collect parent and child feature instances', async () => {
    const Child = model({ api: { $childValue: define.store(0) } });
    const Parent = model({ api: { child: Child } });

    await detectLeak(
      () => create(Parent),
      (instance: any) => {
        // Access feature to populate cache
        const child = instance.child;
        expect(child.$childValue).toBeDefined();
      },
      () => {},
    );
  });

  // Phase C: Mode Switching Memory
  it('Phase C: should garbage collect old mode instances after switching', async () => {
    const ModeA = model({ api: { $data: define.store('A') } });
    const ModeB = model({ api: { $data: define.store('B') } });
    const Switcher = model({
      api: {
        group: define.union('A', { A: ModeA, B: ModeB }),
      },
    });

    await detectLeak(
      () => create(Switcher),
      async (instance: any) => {
        const scope = fork();

        // Access Mode A
        expect(instance.group.A).toBeDefined();

        // Switch to Mode B
        await allSettled(instance.group.__.set, { scope, params: 'B' });

        // Access Mode B
        expect(instance.group.B).toBeDefined();

        // Switch back to Mode A
        await allSettled(instance.group.__.set, { scope, params: 'A' });
      },
      () => {},
    );
  });

  // Phase D: Recursive Models
  it('Phase D: should garbage collect deep hierarchies', async () => {
    const Leaf = model({ api: { $value: define.store(0) } });
    const Branch = model({ api: { leaf: Leaf } });
    const Root = model({ api: { branch: Branch } });

    const instance: any = create(Root);

    unsafeZombieAccess(() => {
      expect(instance.branch).toBeDefined();
      expect(instance.branch.leaf).toBeDefined();
      expect(instance.branch.leaf.$value).toBeDefined();
    });

    await detectLeak(
      () => create(Root),
      (inst: any) => {
        unsafeZombieAccess(() => {
          expect(inst.branch.leaf.$value).toBeDefined();
        });
      },
      () => {},
    );
  });

  // Phase E: Subscription Retention
  it('Phase E: should garbage collect instances with subscriptions', async () => {
    const M = model({
      api: { $value: define.store(0) },
      impl: (scope: any) => {
        const ev = createEvent();
        sample({
          clock: ev,
          source: scope.$value,
          target: scope.$value,
        });
      },
    });

    await detectLeak(
      () => create(M),
      (instance: any) => {
        const unwatch = instance.$value.watch(() => {});
        unwatch();
      },
      () => {},
    );
  });

  // Phase F: INSTANCES Cache Direct Check
  it('Phase F: should verify that INSTANCES cache accumulates entries (Concern #1 & #3)', async () => {
    const ModeA = model({ api: { $a: define.store(0) } });
    const ModeB = model({ api: { $b: define.store(0) } });
    const Switcher = model({
      api: {
        group: define.union(null, { A: ModeA, B: ModeB }),
      },
    });

    const instance: any = create(Switcher);
    const scope = fork();
    const cache = instance.memory[INSTANCES] as InstancesCache;

    // Get the actual offsets from the instance
    // Root is at offset 0, variants are at their computed offsets
    // ModeA offset = root offset + ModeA's offset within union
    // ModeB offset = root offset + ModeB's offset within union
    const offsetA = instance.group.A.baseOffset;
    const offsetB = instance.group.B.baseOffset;

    // 1. Initial Access to Mode A
    await allSettled(instance.group.A.__.enable, { scope });
    expect(instance.group.A).toBeDefined();
    expect(cache.has(offsetA)).toBe(true); // A's offset should be cached

    // 2. Switch to Mode B
    await allSettled(instance.group.__.set, { scope, params: 'B' });

    // Access B to populate cache
    expect(instance.group.B).toBeDefined();

    // After switching:
    // - A's offset should be purged (variant was disabled)
    // - B's offset should be cached (variant is active)
    expect(cache.has(offsetB)).toBe(true);
    expect(cache.has(offsetA)).toBe(false); // A was purged

    // 3. Switch back to Mode A
    await allSettled(instance.group.__.set, { scope, params: 'A' });
    expect(instance.group.A).toBeDefined();
    
    // After switching back:
    // - B's offset should be purged
    // - A's offset should be re-cached
    expect(cache.has(offsetA)).toBe(true);
    expect(cache.has(offsetB)).toBe(false); // B was purged
  });
});
