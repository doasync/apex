import { describe, it, expect } from 'vitest';
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import { fork, createStore } from 'effector';
import { UNREACHABLE, unsafeZombieAccess } from '../lifecycle';

describe('Debug State', () => {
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

  it('should have correct initial active states', async () => {
    const SharedModel = model({
      api: {
        u: define.union('A', { A: Consumer, B: Consumer }),
      },
    });

    const $ext = createStore(100);
    const instance = create({
      model: SharedModel,
      sharedDeps: { $ext },
      initial: 'B',
    });

    // Check states BEFORE forking
    console.log("\n=== BEFORE FORK ===");
    console.log("A.$active (direct):", instance.u.A.__.$active.getState());
    console.log("B.$active (direct):", instance.u.B.__.$active.getState());
    console.log("$current (direct):", instance.u.__.$current.getState());
    
    // Check store IDs
    const aStore = instance.u.A.__.$active as any;
    const bStore = instance.u.B.__.$active as any;
    console.log("A.$active id:", aStore.id, "sid:", aStore.sid);
    console.log("B.$active id:", bStore.id, "sid:", bStore.sid);

    // Now fork
    const scope = fork();
    
    console.log("\n=== AFTER FORK ===");
    console.log("A.$active (scoped):", scope.getState(instance.u.A.__.$active));
    console.log("B.$active (scoped):", scope.getState(instance.u.B.__.$active));
    console.log("$current (scoped):", scope.getState(instance.u.__.$current));
    
    // Direct access again
    console.log("\n=== DIRECT AGAIN ===");
    console.log("A.$active (direct):", instance.u.A.__.$active.getState());
    console.log("B.$active (direct):", instance.u.B.__.$active.getState());

    unsafeZombieAccess(() => {
      console.log("\n=== UNSAFE ZOMBIE ACCESS ===");
      console.log("A.$local value:", scope.getState(instance.u.A.$local));
      console.log("B.$local value:", scope.getState(instance.u.B.$local));
      
      expect(scope.getState(instance.u.A.__.$active)).toBe(false);
      expect(scope.getState(instance.u.B.__.$active)).toBe(true);
    });
  });
});
