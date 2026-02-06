
import { createStore, createNode, withRegion, fork, allSettled, sample, clearNode, createEvent } from 'effector';
import { describe, it, expect } from 'vitest';

describe('Effector Scope & Connection Persistence', () => {

  it('preserves connections when region node is NOT cleared', async () => {
    //1. Setup shared source
    const $ext = createStore(0);

    // 2. Setup "local" scope node (LifecycleCtrl.scope)
    const localNode = createNode();

    // 3. Setup local store
    const $local = createStore(0);

    // 4. Simulate impl: Create connection inside region
    let implRan = false;
    withRegion(localNode, () => {
      console.log('Wiring connection inside region');
      sample({ clock: $ext, target: $local });
      implRan = true;
    });

    expect(implRan).toBe(true);

    // 5. Create Fork
    const scope = fork();

    // 6. Update shared source
    const updateExt = createEvent<number>();
    sample({ clock: updateExt, target: $ext });
    await allSettled(updateExt, { scope, params: 200 });

    // 7. Check local store
    const val = scope.getState($local);
    console.log('Local store value:', val);
    
    expect(val).toBe(200);
  });

  it('store.on within withRegion - RESPECTS region scope', async () => {
    /**
     * CRITICAL DISCOVERY: This test reveals that store.on() DOES
     * respect region scope! When clearNode() is called on the region
     * where .on() was invoked, the connection IS cleaned up.
     * 
     * This contradicts to the assumption that store.on() creates
     * unscoped connections that leak after clearNode().
     */

    const $source = createStore(0);
    const $target = createStore(0);
    const regionNode = createNode();

    // Inside withRegion, execute $target.on($source, reducer)
    let connectionCreated = false;
    withRegion(regionNode, () => {
      $target.on($source, (state, value) => value);
      connectionCreated = true;
    });

    expect(connectionCreated).toBe(true);

    // Create a fork scope
    const scope = fork();
    const updateSource = createEvent<number>();
    sample({ clock: updateSource, target: $source });

    // Update $source BEFORE clearing the region
    await allSettled(updateSource, { scope, params: 100 });

    // Verify $target updated (connection works)
    let targetValue = scope.getState($target);
    console.log('[Before clearNode] Target value:', targetValue);
    expect(targetValue).toBe(100);

    // Clear the region using clearNode
    console.log('[Clearing region node...]');
    clearNode(regionNode);

    // Update $source AFTER clearing the region
    await allSettled(updateSource, { scope, params: 200 });

    // Verify if $target still updates
    targetValue = scope.getState($target);
    console.log('[After clearNode] Target value:', targetValue);

    // RESULT: targetValue === 100 means store.on RESPECTS region scope
    // targetValue === 200 would mean store.on LEAKS
    expect(targetValue).toBe(100); // Connection was cleaned up!
  });

  it('sample within withRegion - region scope cleanup behavior', async () => {
    /**
     * Compare with sample() which DOES respect region scope.
     * This test verifies that clearNode correctly removes sample connections.
     */

    const $source = createStore(0);
    const $target = createStore(0);
    const regionNode = createNode();

    // Inside withRegion, execute sample
    let connectionCreated = false;
    withRegion(regionNode, () => {
      sample({ clock: $source, target: $target });
      connectionCreated = true;
    });

    expect(connectionCreated).toBe(true);

    // Create a fork scope
    const scope = fork();
    const updateSource = createEvent<number>();
    sample({ clock: updateSource, target: $source });

    // Update $source BEFORE clearing the region
    await allSettled(updateSource, { scope, params: 100 });

    // Verify $target updated
    let targetValue = scope.getState($target);
    console.log('[sample - Before clearNode] Target value:', targetValue);
    expect(targetValue).toBe(100);

    // Clear the region
    console.log('[sample - Clearing region node...]');
    clearNode(regionNode);

    // Update $source AFTER clearing the region
    await allSettled(updateSource, { scope, params: 200 });

    // Verify if $target still updates
    targetValue = scope.getState($target);
    console.log('[sample - After clearNode] Target value:', targetValue);

    // sample() RESPECTS region scope, so connection should be cleared
    expect(targetValue).toBe(100);
  });

  it('sample() is correct approach for region-scoped connections', async () => {
    /**
     * This test demonstrates that sample() is the correct approach
     * for creating region-scoped connections.
     */

    const $source = createStore(0);
    const $target = createStore(0);
    const regionNode = createNode();

    // Use sample() for region-scoped behavior
    let connectionCreated = false;
    withRegion(regionNode, () => {
      sample({ clock: $source, target: $target });
      connectionCreated = true;
    });

    expect(connectionCreated).toBe(true);

    // Create a fork scope
    const scope = fork();
    const updateSource = createEvent<number>();
    sample({ clock: updateSource, target: $source });

    // Update $source BEFORE clearing the region
    await allSettled(updateSource, { scope, params: 100 });
    expect(scope.getState($target)).toBe(100);

    // Clear the region
    clearNode(regionNode);

    // Update $source AFTER clearing the region
    await allSettled(updateSource, { scope, params: 200 });

    // Verify $target was NOT updated (connection was cleaned up)
    expect(scope.getState($target)).toBe(100);
  });

  it('store.on pattern - CONFIRMS region-scoped behavior', async () => {
    /**
     * This test confirms that store.on() creates connections
     * that are cleaned up by clearNode() when called on
     * the region where .on() was invoked.
     */

    const $source = createStore(0);
    const $target = createStore(0);
    const regionNode = createNode();

    // Create connection using store.on
    withRegion(regionNode, () => {
      $target.on($source, (state, value) => value);
    });

    const scope = fork();
    const updateSource = createEvent<number>();
    sample({ clock: updateSource, target: $source });

    // First update
    await allSettled(updateSource, { scope, params: 100 });
    expect(scope.getState($target)).toBe(100);

    // Clear region
    clearNode(regionNode);

    // Second update - connection is cleaned up, doesn't leak
    await allSettled(updateSource, { scope, params: 200 });
    
    // The target does NOT update because store.on() respects region scope
    expect(scope.getState($target)).toBe(100);

    console.log('[DISCOVERY] store.on() connection WAS cleaned up by clearNode - it DOES respect region scope!');
  });

  it('demonstrates sharedScope solution for persistent connections', async () => {
    /**
     * This test shows how to create persistent connections that:
     * 1. Survive across region enable/disable cycles
     * 2. Can still be cleaned up when entire model is destroyed
     * 
     * Solution: Create sample connections in a separate sharedScope
     */

    const $source = createStore(0);
    const $target = createStore(0);
    const localNode = createNode();
    const sharedScope = createNode();

    // Create connection using sample in sharedScope
    withRegion(localNode, () => {
      // Create sample in sharedScope for persistent behavior
      withRegion(sharedScope, () => {
        sample({ clock: $source, target: $target });
      });
    });

    const scope = fork();
    const updateSource = createEvent<number>();
    sample({ clock: updateSource, target: $source });

    // First update
    await allSettled(updateSource, { scope, params: 100 });
    expect(scope.getState($target)).toBe(100);

    // Clear local scope
    clearNode(localNode);

    // Update again - connection persists because of sharedScope sample
    await allSettled(updateSource, { scope, params: 200 });
    expect(scope.getState($target)).toBe(200);

    // Now clear sharedScope
    clearNode(sharedScope);

    // Update again - connection is broken
    await allSettled(updateSource, { scope, params: 300 });
    expect(scope.getState($target)).toBe(200); // Still 200, not updated to 300

    console.log('[SOLUTION] sharedScope provides control over persistent connections');
  });
});
