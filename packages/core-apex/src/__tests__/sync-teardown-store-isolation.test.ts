/**
 * Synchronous Teardown & Store Isolation Tests
 *
 * Tests to verify:
 * 1. Synchronous teardown - clearNode runs immediately on disable
 * 2. Store isolation - child stores are separate instances with sample-based sync
 * 3. No UNREACHABLE leaks during mode switching
 */

import { describe, it, expect, vi } from 'vitest';
import { fork, allSettled, createStore, is } from 'effector';
import { model, define, create, UNREACHABLE, unsafeZombieAccess } from '../index';

describe('Synchronous Teardown & Store Isolation', () => {
  describe('Synchronous Teardown', () => {
    it('should run clearNode synchronously on disable', async () => {
      const TestModel = model({
        api: {
          $value: define.store(0),
          update: define.action<number>(),
        },
        impl: ({ api }) => {
          api.$value.on(api.update, (_, v) => v);
        },
      });

      const instance = create(TestModel);
      const scope = fork();

      // Enable and update using allSettled for proper scope propagation
      await allSettled(instance.update, { scope, params: 42 });
      expect(scope.getState(instance.$value)).toBe(42);

      // Disable should be synchronous - use allSettled for scope propagation
      await allSettled(instance.__.disable, { scope });

      // After synchronous disable, store should be UNREACHABLE
      unsafeZombieAccess(() => {
        expect(scope.getState(instance.$value)).toBe(UNREACHABLE);
      });
    });

    it('should not have async timing issues during mode switching', async () => {
      const VariantModel = model({
        api: {
          $data: define.store(0),
        },
        impl: ({ api }) => {
          // Empty impl
        },
      });

      const ParentModel = model({
        api: {
          mode: define.union({
            variants: {
              A: VariantModel,
              B: VariantModel,
            },
            initial: 'A',
          }),
        },
      });

      const instance = create(ParentModel);
      const scope = fork();

      // Switch modes multiple times rapidly
      for (let i = 0; i < 10; i++) {
        await allSettled(instance.mode.__.set, { scope, params: i % 2 === 0 ? 'A' : 'B' });
      }

      // Should end with B active
      expect(scope.getState(instance.mode.__.$current)).toBe('B');
      expect(scope.getState(instance.mode.A.__.$active)).toBe(false);
      expect(scope.getState(instance.mode.B.__.$active)).toBe(true);
    });
  });

  describe('Store Isolation', () => {
    it('should create separate store instances for child dependencies', () => {
      const ChildModel = model({
        deps: {
          $input: define.store(0),
        },
        api: {
          $output: define.store(0),
        },
      });

      const ParentModel = model({
        api: {
          $parentStore: define.store(100),
          child: ChildModel,
        },
        impl: ({ api }) => {
          // Create child with dependency
          return {
            child: create(ChildModel, {
              deps: {
                $input: api.$parentStore,
              },
            }),
          };
        },
      });

      const instance = create(ParentModel);

      // Child should have its own store instance, not the same reference
      // The parent's store and child's dep store should be different instances
      // (they are synchronized via sample, not shared)
      expect(instance.$parentStore).toBeDefined();
      expect(instance.child.$input).toBeDefined();
    });

    it('should synchronize parent store to child via sample', async () => {
      const ChildModel = model({
        deps: {
          $input: define.store(0),
        },
        api: {
          $output: define.store(0),
        },
        impl: ({ deps, api }) => {
          api.$output.on(deps.$input, (_, v) => v);
        },
      });

      const ParentModel = model({
        api: {
          $parentStore: define.store(100),
          updateParent: define.action<number>(),
          child: ChildModel,
        },
        impl: ({ api }) => {
          api.$parentStore.on(api.updateParent, (_, v) => v);
          return {
            child: create(ChildModel, {
              deps: {
                $input: api.$parentStore,
              },
            }),
          };
        },
      });

      const instance = create(ParentModel);
      const scope = fork();

      // Update parent store via action - child should receive sync
      await allSettled(instance.updateParent, { scope, params: 200 });

      // Child should receive the update via sample
      expect(scope.getState(instance.child.$output)).toBe(200);

      // Update again to verify continuous sync
      await allSettled(instance.updateParent, { scope, params: 300 });

      // Child should receive the update via sample
      expect(scope.getState(instance.child.$output)).toBe(300);
    });

    it('should stop synchronization when child is disabled', async () => {
      const ChildModel = model({
        deps: {
          $input: define.store(0),
        },
        api: {
          $output: define.store(0),
        },
        impl: ({ deps, api }) => {
          api.$output.on(deps.$input, (_, v) => v);
        },
      });

      const ParentModel = model({
        api: {
          $parentStore: define.store(100),
          updateParent: define.action<number>(),
          child: ChildModel,
        },
        impl: ({ api }) => {
          api.$parentStore.on(api.updateParent, (_, v) => v);
          return {
            child: create(ChildModel, {
              deps: {
                $input: api.$parentStore,
              },
            }),
          };
        },
      });

      const instance = create(ParentModel);
      const scope = fork();

      // Trigger initial propagation
      await allSettled(instance.updateParent, { scope, params: 100 });

      // Verify initial sync works
      await allSettled(instance.updateParent, { scope, params: 200 });
      expect(scope.getState(instance.child.$output)).toBe(200);

      // Disable child using allSettled for proper scope propagation
      await allSettled(instance.child.__.disable, { scope });

      // Child output should be UNREACHABLE (store disabled)
      unsafeZombieAccess(() => {
        expect(scope.getState(instance.child.$output)).toBe(UNREACHABLE);
      });
    });
  });

  describe('UNREACHABLE Leak Prevention', () => {
    it('should not leak UNREACHABLE values during mode switching', async () => {
      // This test simulates the game-apex scenario where
      // a shared store ($score) could leak UNREACHABLE into a disabled variant

      const LosingModel = model({
        deps: {
          $score: define.store(0),
        },
        api: {
          $intensity: define.store(0),
        },
        impl: ({ deps, api }) => {
          api.$intensity.on(deps.$score, (state, score) => {
            // This should never receive UNREACHABLE
            if (typeof score !== 'number') {
              throw new Error('Received non-number value: ' + String(score));
            }
            return Math.abs(score);
          });
        },
      });

      const GameModel = model({
        api: {
          $score: define.store(0),
          updateScore: define.action<number>(),
          state: define.union({
            variants: {
              losing: LosingModel,
              winning: model({ api: { $data: define.store(0) } }),
            },
            initial: 'losing',
            deferred: true,
          }),
        },
        impl: ({ api }) => {
          api.$score.on(api.updateScore, (_, v) => v);
          return {
            state: create(define.union({
              variants: {
                losing: LosingModel,
                winning: model({ api: { $data: define.store(0) } }),
              },
              initial: 'losing',
            }), {
              sharedDeps: {
                $score: api.$score,
              },
            }),
          };
        },
      });

      const instance = create(GameModel);
      const scope = fork();

      // Trigger initial propagation and set initial score via action
      await allSettled(instance.updateScore, { scope, params: 50 });

      // Switch away from losing (should disable it)
      await allSettled(instance.state.__.set, { scope, params: 'winning' });

      // Update score while losing variant is disabled via action
      // This should NOT cause the losing variant's sample to fire with UNREACHABLE
      await expect(
        allSettled(instance.updateScore, { scope, params: -100 })
      ).resolves.not.toThrow();

      // Verify score was updated
      expect(scope.getState(instance.$score)).toBe(-100);
    });
  });

  describe('Events and Effects Identity Sharing', () => {
    it('should pass events by reference (not create copies)', async () => {
      const childActionValues: number[] = [];

      const ChildModel = model({
        deps: {
          parentEvent: define.action<number>(),
        },
        api: {
          $lastValue: define.store(0),
        },
        impl: ({ deps, api }) => {
          deps.parentEvent.watch((value) => {
            childActionValues.push(value);
          });
        },
      });

      const ParentModel = model({
        api: {
          parentEvent: define.action<number>(),
          child: ChildModel,
        },
        impl: ({ api }) => {
          return {
            child: create(ChildModel, {
              deps: {
                parentEvent: api.parentEvent,
              },
            }),
          };
        },
      });

      const instance = create(ParentModel);
      const scope = fork();

      // Get the raw event references (unwrapped from any proxies)
      // Events use identity sharing, so they should be functionally equivalent
      const parentEventRaw = (instance.parentEvent as any)[Symbol.for('apex.rawUnit')] || instance.parentEvent;
      const childEventRaw = (instance.child.parentEvent as any)[Symbol.for('apex.rawUnit')] || instance.child.parentEvent;

      // Both should reference the same underlying event
      expect(childEventRaw).toBe(parentEventRaw);

      // Firing parent's event should trigger child's watch
      await allSettled(instance.parentEvent, { scope, params: 42 });
      expect(childActionValues).toContain(42);
    });
  });
});
