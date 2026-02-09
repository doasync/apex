import { describe, it, expect } from 'vitest';
import { createStore, createNode, withRegion, clearNode, fork, allSettled } from 'effector';

describe('withRegion isolated test', () => {
  it('should work', async () => {
    const $ext = createStore(100);
    const $local = createStore(0);
    
    // Create a region
    const region = createNode();
    
    // Create connection inside region
    withRegion(region, () => {
      $local.on($ext, (_, v) => v);
    });
    
    // Test in scope
    const scope = fork();
    
    // Before update
    console.log('Before update:', scope.getState($local));
    expect(scope.getState($local)).toBe(0);
    
    // Update
    await allSettled($ext, { scope, params: 200 });
    
    // After update
    console.log('After update:', scope.getState($local));
    expect(scope.getState($local)).toBe(200);
    
    // Clear region
    clearNode(region);
    
    // Update again
    await allSettled($ext, { scope, params: 300 });
    
    // After clear - should NOT update
    console.log('After clear:', scope.getState($local));
    // The value should still be 200, not 300
    expect(scope.getState($local)).toBe(200);
  });
});
