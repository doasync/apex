
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import { allSettled, fork, createStore } from 'effector';
import { unsafeZombieAccess, UNREACHABLE } from '../lifecycle';
import { describe, it, expect } from 'vitest';

describe('Factory Wiring Repro (Detailed)', () => {

    const Consumer = model({
      deps: {
        $ext: define.store(0),
      },
      api: {
        $local: define.store(0),
      },
      impl: ({ deps, api }) => {
        console.log('[TestImpl] Consumer impl running');
        console.log(`[TestImpl] deps.$ext id: ${(deps.$ext as any).graphite.id}`);
        console.log(`[TestImpl] api.$local id: ${(api.$local as any).graphite.id}`);
        
        api.$local.on(deps.$ext, (_, v) => {
            console.log(`[TestImpl] UPDATING $local with ${v}`);
            return v;
        });
      },
    });

    it('should connect sharedDeps correctly', async () => {
      const SharedModel = model({
        api: {
          u: define.union('A', { A: Consumer, B: Consumer }),
        },
      });

      const $ext = createStore(100);
      ($ext as any).shortName = '$ext_GLOBAL';
      console.log(`[Test] Global $ext id: ${($ext as any).graphite.id}`);
      
      const instance1 = create({
        model: SharedModel,
        sharedDeps: { $ext },
      });

      const scope = fork();
      
      console.log('[Test] Triggering update...');
      await allSettled($ext, { scope, params: 200 });

      unsafeZombieAccess(() => {
        const localA = instance1.u.A.$local;
        // Accessing the RAW unit to check if it updated
        const rawLocalA = (localA as any)[Symbol.for('apex.rawUnit')];
        
        const valA_Scoped = scope.getState(rawLocalA);
        const valA_Direct = rawLocalA.getState(); // Might be 0 if not connected in global scope, but fork should have it
        
        console.log(`[Test] Scope state for rawLocalA: ${valA_Scoped}`);
        
        expect(valA_Scoped).toBe(200);
      });
    });

});
