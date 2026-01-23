import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, sample } from 'effector';
import { define } from '../../define';
import { model, override } from '../../model';
import { create } from '../../instance';

describe('Model Suite: Advanced Features (Harvard & Thermodynamics)', () => {
  describe('Harvard Architecture: Flat Memory & Accessors', () => {
    it('should verify that instance has memory array and baseOffset', () => {
      const Simple = model({
        props: { $a: define.store(1) },
        impl: () => ({})
      });
      const instance = create(Simple) as any;
      
      // Accessing internal properties (based on model.ts analyzeModel)
      expect(instance.memory).toBeDefined();
      expect(Array.isArray(instance.memory)).toBe(true);
      expect(instance.baseOffset).toBe(0);
    });

    it('should maintain state in flat memory when switching variants (Concatenation Strategy)', () => {
       const PersistentModel = model({
         props: { $toggle: define.store('a') },
         variants: {
           v: { source: p => p.$toggle, cases: { a: 'a', b: 'b' } }
         },
         impl: {
           v: {
             a: () => ({ $stateA: define.store(1) }),
             b: () => ({ $stateB: define.store(2) })
           }
         } as any
       });

       const instance = create(PersistentModel);
       expect(instance.activeVariant.getState()).toBe('a');
       instance.a.$stateA.setState(100);

       instance.$toggle.setState('b');
       expect(instance.activeVariant.getState()).toBe('b');
       
       instance.$toggle.setState('a');
       // In Concatenation Strategy, state should be preserved if not explicitly reset
       expect(instance.a.$stateA.getState()).toBe(100);
    });
  });

  describe('Thermodynamics: Requirement Fulfillment', () => {
    it('should fulfill requirements through overrides (Dependency Injection)', () => {
      const AuthTrait = {
        $user: define.store<string | null>(null),
        login: define.event<string>()
      };

      const ProfileModel = model({
        props: AuthTrait,
        impl: ({ scope }) => {
          const $isLoggedIn = scope.$user.map(u => !!u);
          return { $isLoggedIn };
        }
      });

      // Simulation of a concrete implementation via override
      const $mockUser = createStore('Kilo');
      const instance = create(ProfileModel, {
        $user: $mockUser
      });

      expect(instance.$isLoggedIn.getState()).toBe(true);
      expect(instance.$user).toBe($mockUser);
    });
  });

  describe('Path Utilities & Overrides', () => {
    it('should support deep overrides via path strings', () => {
      const Nested = model({
        units: {
          inner: model({
            props: { $val: define.store(0) },
            impl: () => ({})
          })
        },
        impl: () => ({})
      });

      // Using the override helper from model.ts
      const flatOverrides = {
        'inner.$val': createStore(42)
      };
      
      const instance = create(Nested, override(flatOverrides));
      expect(instance.inner.$val.getState()).toBe(42);
    });
  });
});
