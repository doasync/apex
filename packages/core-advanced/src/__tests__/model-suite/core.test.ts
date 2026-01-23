import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, createEffect, sample, fork, allSettled } from 'effector';
import { define } from '../../define';
import { model } from '../../model';
import { create } from '../../instance';

describe('Model Suite: Core Functionality', () => {
  describe('Basic Model Creation', () => {
    it('should create a model with props and verify initial state', () => {
      const SimpleModel = model({
        props: {
          $count: define.store(0),
          name: define.val('Kilo'),
        },
        impl: () => ({}),
      });

      const instance = create(SimpleModel);

      expect(instance.$count.getState()).toBe(0);
      expect(instance.name).toBe('Kilo');
    });

    it('should handle events and effects in props', () => {
      const trigger = vi.fn();
      const effect = vi.fn();

      const ActionModel = model({
        props: {
          hit: define.event<void>(),
          runFx: define.effect<void, void>(),
        },
        impl: ({ scope }) => {
          scope.hit.watch(trigger);
          scope.runFx.watch(effect);
        },
      });

      const instance = create(ActionModel);
      instance.hit();
      instance.runFx();

      expect(trigger).toHaveBeenCalled();
      expect(effect).toHaveBeenCalled();
    });
  });

  describe('Implementation & Logic (Harvard Architecture)', () => {
    it('should wire internal logic via sample', () => {
      const CalcModel = model({
        props: {
          $base: define.store(10),
          inc: define.event<number>(),
        },
        impl: ({ scope }) => {
          sample({
            clock: scope.inc,
            source: scope.$base,
            fn: (base, inc) => base + inc,
            target: scope.$base,
          });

          return {
            $doubled: scope.$base.map((v) => v * 2),
          };
        },
      });

      const instance = create(CalcModel);
      expect(instance.$base.getState()).toBe(10);
      expect(instance.$doubled.getState()).toBe(20);

      instance.inc(5);
      expect(instance.$base.getState()).toBe(15);
      expect(instance.$doubled.getState()).toBe(30);
    });

    it('should protect against result key collisions with props', () => {
      const CollisionModel = model({
        props: {
          $data: define.store(1),
        },
        impl: () => ({
          $data: createStore(2),
        }),
      } as any);

      expect(() => create(CollisionModel)).toThrow(/Collision: Result key '\$data' overwrites Scope/);
    });
  });

  describe('Nesting & Composition', () => {
    const ChildModel = model({
      props: { $val: define.store(1) },
      impl: ({ scope }) => ({
        $plusOne: scope.$val.map(v => v + 1)
      })
    });

    const ParentModel = model({
      units: {
        child: ChildModel,
      },
      impl: ({ scope }) => ({
        $total: scope.child.$plusOne.map(v => v * 10)
      })
    });

    it('should resolve nested units and their derived states', () => {
      const instance = create(ParentModel);
      
      expect(instance.child.$val.getState()).toBe(1);
      expect(instance.child.$plusOne.getState()).toBe(2);
      expect(instance.$total.getState()).toBe(20);

      const $custom = createStore(5);
      const instance2 = create(ParentModel, {
        child: {
          $val: $custom
        }
      });

      expect(instance2.child.$val.getState()).toBe(5);
      expect(instance2.$total.getState()).toBe(60);
    });
  });
});
