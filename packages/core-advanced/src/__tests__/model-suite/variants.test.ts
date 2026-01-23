import { describe, it, expect, vi } from 'vitest';
import { createStore, createEvent, sample } from 'effector';
import { define } from '../../define';
import { model } from '../../model';
import { create } from '../../instance';

describe('Model Suite: Variants & Polymorphism', () => {
  describe('Basic Variants', () => {
    const TrafficLight = model({
      props: {
        $color: define.store('red'),
      },
      variants: {
        mode: {
          source: (p) => p.$color,
          cases: {
            red: (v) => v === 'red',
            green: (v) => v === 'green',
            yellow: (v) => v === 'yellow',
          },
        },
      },
      impl: {
        mode: {
          red: () => ({ $stop: define.store(true) }),
          green: () => ({ $go: define.store(true) }),
        } as any,
      },
    });

    it('should switch variants based on source store', () => {
      const instance = create(TrafficLight);

      expect(instance.activeVariant.getState()).toBe('red');
      expect(instance.red).toBeDefined();
      expect(instance.red.$stop.getState()).toBe(true);
      expect(instance.green).toBeUndefined(); // Accessor for inactive variant might be undefined or just not hold logic

      // Change source
      const $color = instance.$color;
      $color.setState('green');
      expect(instance.activeVariant.getState()).toBe('green');
      expect(instance.green).toBeDefined();
      expect(instance.green.$go.getState()).toBe(true);
    });
  });

  describe('Orthogonal Variants (Statecharts)', () => {
    const Device = model({
      props: {
        $power: define.store('off'),
        $connection: define.store('disconnected'),
      },
      variants: {
        power: {
          source: (p) => p.$power,
          cases: {
            on: 'on',
            off: 'off',
          },
        },
        connectivity: {
          source: (p) => p.$connection,
          cases: {
            online: 'online',
            offline: 'offline',
          },
        },
      },
      impl: {
        power: {
          on: () => ({ $led: define.store('bright') }),
        },
        connectivity: {
          online: () => ({ $signal: define.store(100) }),
        },
      } as any,
    });

    it('should manage multiple independent axes of state', () => {
      const instance = create(Device);
      
      expect(instance.power.activeVariant.getState()).toBe('off');
      expect(instance.connectivity.activeVariant.getState()).toBe('offline');

      instance.$power.setState('on');
      expect(instance.power.activeVariant.getState()).toBe('on');
      expect(instance.on.$led.getState()).toBe('bright');
      expect(instance.connectivity.activeVariant.getState()).toBe('offline');

      instance.$connection.setState('online');
      expect(instance.connectivity.activeVariant.getState()).toBe('online');
      expect(instance.online.$signal.getState()).toBe(100);
      expect(instance.on.$led.getState()).toBe('bright');
    });
  });
});
