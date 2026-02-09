import { describe, it, expect } from 'vitest';
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import { allSettled, fork, createStore } from 'effector';
import { UNREACHABLE, unsafeZombieAccess } from '../lifecycle';

describe('Apex 3.0 Debug V3', () => {
  const Consumer = model({
    deps: {
      $ext: define.store(0),
    },
    api: {
      $local: define.store(0),
    },
    impl: ({ deps, api }) => {
      api.$local.on(deps.$ext, (_, v) => v);
    },
  });

  it('should clear connections when variant is disabled after Initial Sweep', async () => {
    const SharedModel = model({
      api: {
        u: define.union('A', { A: Consumer, B: Consumer }),
      },
    });

    const $ext = createStore(100);
    // instance3 with initial: 'B' means A gets enabled during sweep then disabled
    const instance3 = create({
      model: SharedModel,
      sharedDeps: { $ext },
      initial: 'B',
    });

    // Collect current states for fork (needed because Initial Sweep updates stores)
    const scope = fork({
      values: [
        [instance3.u.A.__.$active, instance3.u.A.__.$active.getState()],
        [instance3.u.B.__.$active, instance3.u.B.__.$active.getState()],
      ]
    });
    
    await allSettled($ext, { scope, params: 200 });

    unsafeZombieAccess(() => {
      // Check A's active status
      const isActiveA = scope.getState(instance3.u.A.__.$active);
      const storeA = instance3.u.A.__.$active;
      console.log("instance3.u.A ctrl ID:", (instance3.u.A as any).ctrl.id);
      console.log("instance3.u.A $active SID:", (storeA as any).sid);
      console.log("instance3.u.A $active ID:", (storeA as any).id);
      console.log("instance3.u.A isActive:", isActiveA);
      
      // Check B's store info
      const storeB = instance3.u.B.__.$active;
      console.log("instance3.u.B ctrl ID:", (instance3.u.B as any).ctrl.id);
      console.log("instance3.u.B $active SID:", (storeB as any).sid);
      console.log("instance3.u.B $active ID:", (storeB as any).id);
      
      // A was enabled during Initial Sweep to run its impl, then disabled
      // The connection created during impl should have been cleared
      // So A.$local should be UNREACHABLE, not 0 or 200
      const valA = scope.getState(instance3.u.A.$local);
      console.log("instance3.u.A.$local value:", String(valA));
      console.log("instance3.u.A.$local raw value:", scope.getState((instance3.u.A.$local as any)[Symbol.for('apex.rawUnit')]));
      
      // B should be active and have the sharedDep value
      const isActiveB = scope.getState(instance3.u.B.__.$active);
      console.log("instance3.u.B isActive:", isActiveB);
      const valB = scope.getState(instance3.u.B.$local);
      console.log("instance3.u.B.$local value:", String(valB));
      
      expect(isActiveA).toBe(false);
      expect(valA).toBe(UNREACHABLE);
      expect(isActiveB).toBe(true);
      expect(valB).toBe(200);
    });
  });
});
