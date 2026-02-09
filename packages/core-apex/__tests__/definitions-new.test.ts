import { describe, it, expect } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { is, fork } from 'effector';

describe('New Definition Types', () => {
  describe('store', () => {
    it('should create correct definition', () => {
      const def = define.store(10);
      expect(def).toEqual({
        kind: 'store',
        direction: 'in',
        default: 10,
      });
    });

    it('should be resolved to Store', () => {
      const M = model({
        api: {
          $s: define.store(0),
        },
      });
      const inst = create(M);
      expect(is.store(inst.$s)).toBe(true);
      // Stores in public API are now read-only in v2.0
      expect(is.targetable(inst.$s)).toBe(false);
    });
  });

  describe('action', () => {
    it('should create correct definition', () => {
      const def = define.action<number>();
      expect(def).toEqual({
        kind: 'action',
        direction: 'bi',
      });
    });

    it('should be resolved to Action (EventCallable)', () => {
      const M = model({
        api: {
          ev: define.action<number>(),
        },
      });
      const inst = create(M);
      expect(is.event(inst.ev)).toBe(true);
      expect(is.targetable(inst.ev)).toBe(true);
    });
  });

  describe('effect', () => {
    it('should create correct definition', () => {
      const def = define.effect<string, number>();
      expect(def).toEqual({
        kind: 'effect',
        direction: 'bi',
      });
    });

    it('should be resolved to Effect', () => {
      const M = model({
        api: {
          fx: define.effect<string, number>(),
        },
      });
      const inst = create(M);
      expect(is.effect(inst.fx)).toBe(true);
    });
  });

  describe('.optional() builder', () => {
    it('should mark definition as optional', () => {
      const def = define.optional(define.store(10));
      expect(def.optional).toBe(true);
      expect(def.kind).toBe('store');
    });

    it('should work with various definitions', () => {
      expect(define.optional(define.event()).optional).toBe(true);
      expect(define.optional(define.effect()).optional).toBe(true);
      expect(define.optional(define.store(0)).optional).toBe(true);
    });
  });
});
