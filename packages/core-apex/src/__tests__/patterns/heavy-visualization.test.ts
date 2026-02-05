import { describe, it, expect, vi } from 'vitest';
import { model, define, create, UNREACHABLE } from '../../../index';
import { createStore, sample } from 'effector';

describe('Heavy Visualization Pattern (7.5.3)', () => {
  it('Verify Lazy Construction: logic is only created on enable', async () => {
    const setupSpy = vi.fn();
    
    // 1. Define Heavy Model
    const HeavyChartModel = model({
      api: {
        $data: define.store([]),
        render: define.action<void>(),
      },
      setup: ({ api }) => {
        setupSpy();
        
        // Simulate "Heavy" logic by creating many nodes
        for (let i = 0; i < 10; i++) {
           const $s = createStore(i);
           sample({
               clock: api.render,
               source: $s,
               target: createStore(0)
           });
        }
      },
    });

    // 2. Test: Lazy Construction
    // Calling create with isActive: false should NOT trigger setup
    const chart = create(HeavyChartModel, { isActive: false });
    
    expect(setupSpy).not.toHaveBeenCalled();
    expect(chart.__.$active.getState()).toBe(false);

    // 3. Test: On-Demand activation
    chart.__.enable();
    
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(chart.__.$active.getState()).toBe(true);

    // 4. Test: Cleanup (Evaporation)
    chart.__.disable();
    expect(chart.__.$active.getState()).toBe(false);
    
    // In v2.0, setup should run again if re-enabled
    chart.__.enable();
    expect(setupSpy).toHaveBeenCalledTimes(2);
  });

  it('Verify Memory Efficiency: nodes are cleared on disable', async () => {
      // While we can't easily measure physical JS memory, we can verify 
      // that children created inside setup are disabled when parent is disabled.
      
      const ChildModel = model({
          api: {
              $internal: define.store(0),
          },
          setup: ({ api }) => {
              return { $internal: api.$internal };
          }
      });

      const ParentModel = model({
          setup: () => {
              const child = create(ChildModel);
              return { child };
          }
      });

      // 1. Creation (Enabled by default)
      const parent = create(ParentModel);

      expect(parent.__.$active.getState()).toBe(true);
      expect(parent.child.__.$active.getState()).toBe(true);
      expect(parent.child.$internal.getState()).toBe(0);

      // 2. Disable parent
      parent.__.disable();

      expect(parent.__.$active.getState()).toBe(false);
      expect(parent.child.__.$active.getState()).toBe(false); // Cascading teardown!
      
      // 3. Verify units enter High-Z (UNREACHABLE)
      expect(parent.child.$internal.getState()).toBe(UNREACHABLE);
  });
});
