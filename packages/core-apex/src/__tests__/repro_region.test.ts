import { describe, it, expect } from 'vitest';
import { model } from '../model';
import { define } from '../definitions';
import { create } from '../factory';
import { allSettled, fork, createStore, createNode, withRegion, clearNode } from 'effector';
import { UNREACHABLE, unsafeZombieAccess } from '../lifecycle';

describe('withRegion reproduction', () => {
  it('should clear connections created inside withRegion', async () => {
    const $ext = createStore(100);
    const $local = createStore(0);

    // Create a region
    const region = createNode();

    // Create connection inside region
    withRegion(region, () => {
      $local.on($ext, (_, v) => v);
    });

    // Verify connection works
    const scope = fork();
    await allSettled($ext, { scope, params: 200 });
    expect(scope.getState($local)).toBe(200);

    // Clear the region
    clearNode(region);

    // Create new scope and verify connection is gone
    const scope2 = fork();
    await allSettled($ext, { scope: scope2, params: 300 });

    // $local should be 0 (initial value) in the new scope because:
    // 1. New scopes reset stores to their initial values
    // 2. The connection was cleared, so $local won't update to 300
    expect(scope2.getState($local)).toBe(0);
  });
});
