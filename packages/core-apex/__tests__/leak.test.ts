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
        await allSettled(instance.group.__.setMode, { scope, params: 'B' });

        // Access Mode B
        expect(instance.group.B).toBeDefined();

        // Switch back to Mode A
        await allSettled(instance.group.__.setMode, { scope, params: 'A' });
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

    // 1. Initial Access to Mode A
    await allSettled(instance.group.A.__.enable, { scope });
    expect(instance.group.A).toBeDefined();
    const sizeAfterA = cache.size;
    expect(sizeAfterA).toBeGreaterThan(0);

    // 2. Switch to Mode B
    await allSettled(instance.group.__.setMode, { scope, params: 'B' });

    // Access B to populate cache
    expect(instance.group.B).toBeDefined();

    // After switching, the cache size stays same (A purged, B added)
    // We expect B's offset to be in cache, and A's to be gone
    // Offset calculation:
    // Switcher base: 1. No props.
    // Group start: 1.
    // A start: 1. Size 2.
    // B start: 3.
    expect(cache.has(3)).toBe(true);
    expect(cache.has(1)).toBe(false); // A was purged
    expect(cache.size).toBe(sizeAfterA);

    // 3. Switch back to Mode A
    await allSettled(instance.group.__.setMode, { scope, params: 'A' });
    expect(instance.group.A).toBeDefined();
    // Mode B purged, A added
    expect(cache.has(1)).toBe(true);
    expect(cache.has(3)).toBe(false); // B was purged
    expect(cache.size).toBe(sizeAfterA);

    // Re-access A
    expect(instance.group.A).toBeDefined();
    expect(cache.size).toBe(sizeAfterA);
  });
});
