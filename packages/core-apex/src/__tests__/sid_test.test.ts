import { describe, it, expect } from 'vitest';
import { createStore, createEvent, fork, allSettled } from 'effector';

describe('SID Fork Serialization Test', () => {
  it('should maintain correct states with SIDs', async () => {
    // Create stores with unique SIDs (like we do in LifecycleCtrl)
    const setA = createEvent<boolean>();
    const setB = createEvent<boolean>();
    
    const $a = createStore(true, { 
      name: 'root.u.A.$active',
      sid: 'apex:root#1.u.A#2:$active:2' 
    });
    const $b = createStore(false, { 
      name: 'root.u.B.$active',
      sid: 'apex:root#1.u.B#3:$active:3' 
    });
    
    $a.on(setA, (_, v) => v);
    $b.on(setB, (_, v) => v);
    
    // Initial states: A=true, B=false
    console.log('Before updates:');
    console.log('  $a:', $a.getState());
    console.log('  $b:', $b.getState());
    
    // Now disable A and enable B (like Initial Sweep does)
    await setA(false);
    await setB(true);
    
    console.log('After updates (direct):');
    console.log('  $a:', $a.getState());
    console.log('  $b:', $b.getState());
    
    // Now fork with current values
    const scope = fork({
      values: [
        [$a, $a.getState()],
        [$b, $b.getState()],
      ]
    });
    
    console.log('After fork:');
    console.log('  $a (scoped):', scope.getState($a));
    console.log('  $b (scoped):', scope.getState($b));
    
    // Verify
    expect(scope.getState($a)).toBe(false);
    expect(scope.getState($b)).toBe(true);
  });

  it('should handle multiple model instances with SIDs', async () => {
    // Simulate multiple model instances like the factory does
    const instances: { $active: any, setActive: any }[] = [];
    
    for (let i = 0; i < 3; i++) {
      const setActive = createEvent<boolean>();
      const $active = createStore(i === 0, {  // First one active
        name: `instance${i}.$active`,
        sid: `apex:instance${i}:$active:${i + 1}`,
      });
      $active.on(setActive, (_, v) => v);
      instances.push({ $active, setActive });
    }
    
    // Instance0 starts active, others inactive
    // Now disable instance0 and enable instance2 (like Initial Sweep with initial: 'C')
    await instances[0].setActive(false);
    await instances[2].setActive(true);
    
    console.log('After updates:');
    instances.forEach((inst, i) => {
      console.log(`  Instance${i}:`, inst.$active.getState());
    });
    
    // Fork with current values
    const scope = fork({
      values: instances.map(inst => [inst.$active, inst.$active.getState()])
    });
    
    console.log('After fork:');
    instances.forEach((inst, i) => {
      console.log(`  Instance${i} (scoped):`, scope.getState(inst.$active));
    });
    
    // Verify: Instance0 should be false, Instance2 should be true
    expect(scope.getState(instances[0].$active)).toBe(false);
    expect(scope.getState(instances[1].$active)).toBe(false);
    expect(scope.getState(instances[2].$active)).toBe(true);
  });
});
