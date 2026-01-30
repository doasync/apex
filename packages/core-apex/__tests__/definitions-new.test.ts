import { describe, it, expect } from 'vitest';
import { define } from '../src/definitions';
import { model } from '../src/model';
import { create } from '../src/factory';
import { is, fork } from 'effector';

describe('New Definition Types', () => {
  describe('storeWritable', () => {
    it('should create correct definition', () => {
      const def = define.storeWritable(10);
      expect(def).toEqual({
        kind: 'storeWritable',
        direction: 'bi',
        default: 10,
      });
    });

    it('should be resolved to StoreWritable', () => {
      const M = model({
        api: {
          $s: define.storeWritable(0),
        },
      });
      const inst = create(M);
      expect(is.store(inst.$s)).toBe(true);
      expect(is.targetable(inst.$s)).toBe(true);
    });
  });

  describe('eventCallable', () => {
    it('should create correct definition', () => {
      const def = define.eventCallable<number>();
      expect(def).toEqual({
        kind: 'eventCallable',
        direction: 'out',
        _payload: undefined,
      });
    });

    it('should be resolved to EventCallable', () => {
      const M = model({
        api: {
          ev: define.eventCallable<number>(),
        },
      });
      const inst = create(M);
      expect(is.event(inst.ev)).toBe(true);
      expect(is.targetable(inst.ev)).toBe(true);
    });
  });

  describe('effectCallable', () => {
    it('should create correct definition', () => {
      const def = define.effectCallable<string, number>();
      expect(def).toEqual({
        kind: 'effectCallable',
        direction: 'out',
        _p: undefined,
        _d: undefined,
        _f: undefined,
      });
    });

    it('should be resolved to Effect', () => {
      const M = model({
        api: {
          fx: define.effectCallable<string, number>(),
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
      expect(define.optional(define.storeWritable(0)).optional).toBe(true);
    });
  });
});
