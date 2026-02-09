import { describe, it, expect } from 'vitest';
import { createStore, createNode, withRegion, clearNode, fork, allSettled, combine } from 'effector';

describe('withRegion with combine test', () => {
  it('should work with combined stores', async () => {
    const $ext = createStore(100);
    const $raw = createStore(0);
    const $isActive = createStore(true);
    
    // Create a guarded store like guardStore does
    const $guarded = combine($raw, $isActive, (val, active) => {
      return active ? val : Symbol('unreachable');
    });
    
    // Create a region
    const region = createNode();
    
    // Create connection using the RAW store (like impl does)
    withRegion(region, () => {
      $raw.on($ext, (_, v) => v);
    });
    
    // Test in scope
    const scope = fork();
    
    // Before update
    console.log('Before update - raw:', scope.getState($raw), 'guarded:', scope.getState($guarded));
    expect(scope.getState($raw)).toBe(0);
    
    // Update
    await allSettled($ext, { scope, params: 200 });
    
    // After update
    console.log('After update - raw:', scope.getState($raw), 'guarded:', scope.getState($guarded));
    expect(scope.getState($raw)).toBe(200);
    expect(scope.getState($guarded)).toBe(200);
    
    // Disable
    await allSettled($isActive, { scope, params: false });
    console.log('After disable - raw:', scope.getState($raw), 'guarded:', typeof scope.getState($guarded));
    
    // Clear region
    clearNode(region);
    
    // Update again - should NOT update raw
    await allSettled($ext, { scope, params: 300 });
    
    // After clear
    console.log('After clear - raw:', scope.getState($raw), 'guarded:', typeof scope.getState($guarded));
    expect(scope.getState($raw)).toBe(200); // Should still be 200
  });
});
