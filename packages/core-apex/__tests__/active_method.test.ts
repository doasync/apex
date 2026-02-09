/**
 * Tests for feature lifecycle control via define.group()
 *
 * NOTE: The old Model.active() method was intentionally removed from the Apex API.
 * This file has been migrated to test the replacement API using define.group().
 *
 * Migration Guide:
 * - OLD: Model.active() - returned model itself for static features
 * - OLD: Model.active(false/true) - returned dynamic feature definition
 * - OLD: Model.active($store) - returned reactive feature definition
 *
 * - NEW: Use define.group() for all feature lifecycle control
 * - NEW: Static features are just models included directly in api
 * - NEW: Dynamic features use define.group(['featureName'], { ... })
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { createStore } from 'effector';
import { model, define, create } from '../index';

// Test Models - defined at top level to be accessible in all describe blocks
const InternalLogic = model({
  api: { $active: define.store(true) },
});

const Logger = model({
  api: { $messages: define.store<string[]>([]) },
});

const Analytics = model({
  api: { $events: define.store<number>(0) },
});

describe('Feature Lifecycle Control via define.group()', () => {
  describe('Static Features (Always On)', () => {
    it('should support static features via direct model inclusion', () => {
      const GameModel = model({
        api: {
          brain: InternalLogic, // Static feature - always on
        },
      });

      expect(GameModel).toHaveProperty('_config');
      // In the new API, models in api are static features
      expect(GameModel._config.api).toBeDefined();
    });

    it('should instantiate static features directly via create()', () => {
      const instance = create({ model: InternalLogic });

      expect(instance).toBeDefined();
      expect(instance.$active).toBeDefined();
      expect(instance.__).toBeDefined();
    });

    it('should have static features active by default after creation', () => {
      const instance = create({ model: InternalLogic });

      // Static features are active immediately after creation
      expect(instance.__.$active?.getState()).toBe(true);
    });
  });

  describe('Dynamic Features via define.group()', () => {
    it('should create a group with all features initially active (using shorthand)', () => {
      // When you want all features active, pass an empty array or use shorthand with all member names
      const Features = define.group(['logger', 'analytics'], {
        logger: Logger,
        analytics: Analytics,
      });

      expect(Features).toBeDefined();
      expect(Features.kind).toBe('group');
      expect(Features.members).toHaveProperty('logger');
      expect(Features.members).toHaveProperty('analytics');
      expect(Features.initial).toEqual(['logger', 'analytics']);
    });

    it('should create a group with specific initial active members', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      expect(Features).toBeDefined();
      expect(Features.kind).toBe('group');
      expect(Features.initial).toEqual(['logger']);
      expect(Features.members.logger).toBe(Logger);
      expect(Features.members.analytics).toBe(Analytics);
    });

    it('should create a group with no initially active members', () => {
      const Features = define.group(null, {
        logger: Logger,
        analytics: Analytics,
      });

      expect(Features).toBeDefined();
      expect(Features.kind).toBe('group');
      expect(Features.initial).toBeNull();
    });
  });

  describe('Group Integration in Models', () => {
    it('should include groups in model api', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      const GameModel = model({
        api: {
          features: Features,
        },
      });

      expect(GameModel).toHaveProperty('_config');
      expect(GameModel._config.api).toBeDefined();
    });

    it('should support groups with initial state in create()', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      // Create group instance with specific initial active members
      const featuresInstance = create({
        model: Features,
      });

      expect(featuresInstance).toBeDefined();
      expect(featuresInstance.logger).toBeDefined();
      expect(featuresInstance.analytics).toBeDefined();
      expect(featuresInstance.__).toBeDefined();
    });
  });

  describe('Combined Usage: Static and Dynamic Features', () => {
    it('should support mixing static models and groups in api', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      const GameModel = model({
        api: {
          // Static feature (Always On)
          brain: InternalLogic,
          // Dynamic features via group
          features: Features,
        },
      });

      expect(GameModel._config.api).toBeDefined();
    });

    it('should create complete game model with static and dynamic features', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      const GameModel = model({
        api: {
          $score: define.store(0),
          brain: InternalLogic,
          features: Features,
        },
      });

      const game = create({ model: GameModel });

      expect(game).toBeDefined();
      expect(game.$score).toBeDefined();
      expect(game.brain).toBeDefined();
      expect(game.features).toBeDefined();
      expect(game.features.logger).toBeDefined();
      expect(game.features.analytics).toBeDefined();
    });
  });

  describe('Group Lifecycle Management', () => {
    it('should provide lifecycle controls on group instance', () => {
      const Features = define.group(['logger', 'analytics'], {
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Group should have __ with collection controls
      expect(instance.__).toBeDefined();
      expect(instance.__.$current).toBeDefined();
      expect(instance.__.enable).toBeDefined();
      expect(instance.__.disable).toBeDefined();
    });

    it('should track active members via $current store', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Check initial state - should have logger active
      const current = instance.__.$current.getState();
      expect(current).toContain('logger');
      expect(current).not.toContain('analytics');
    });

    it('should support enabling additional members', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Enable analytics
      instance.__.enable('analytics');

      const current = instance.__.$current.getState();
      expect(current).toContain('logger');
      expect(current).toContain('analytics');
    });

    it('should support disabling members', () => {
      const Features = define.group(['logger', 'analytics'], {
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Disable logger
      instance.__.disable('logger');

      const current = instance.__.$current.getState();
      expect(current).not.toContain('logger');
      expect(current).toContain('analytics');
    });
  });

  describe('Type Safety', () => {
    it('should maintain type safety for static models', () => {
      const instance = create({ model: InternalLogic });

      // Should have model properties
      expect(instance.$active).toBeDefined();
      // _config is on the model blueprint, not the instance
      expect(instance.__).toBeDefined();
    });

    it('should maintain type safety for group definitions', () => {
      const Features = define.group(['logger'], {
        logger: Logger,
        analytics: Analytics,
      });

      expect(Features.kind).toBe('group');
      expect(Features.members.logger).toBe(Logger);
      expect(Features.members.analytics).toBe(Analytics);
    });

    it('should maintain type safety for group instances', () => {
      const Features = define.group(['logger', 'analytics'], {
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Group instance should have members
      expect(instance.logger).toBeDefined();
      expect(instance.analytics).toBeDefined();

      // Member instances should have their api
      expect(instance.logger.$messages).toBeDefined();
      expect(instance.analytics.$events).toBeDefined();
    });

    it('should throw zombie access when accessing inactive members', () => {
      const Features = define.group(['logger'], {
        // Only logger active initially
        logger: Logger,
        analytics: Analytics,
      });

      const instance = create({ model: Features });

      // Analytics is not active - accessing it should throw
      expect(() => {
        instance.analytics.$events;
      }).toThrow(/ZOMBIE ACCESS/);
    });
  });
});

describe('Obsolete .active() API (REMOVED)', () => {
  it('should NOT have .active() method on models (intentionally removed)', () => {
    // The .active() method was intentionally removed from the Apex API
    // Use define.group() instead for feature lifecycle control
    expect('active' in InternalLogic).toBe(false);
    expect(typeof (InternalLogic as any).active).toBe('undefined');
  });

  it('should throw when trying to call .active() on models', () => {
    // Verify the old API is truly gone
    expect(() => {
      // @ts-expect-error - Testing that active() doesn't exist
      (InternalLogic as any).active();
    }).toThrow();
  });
});

describe('Migration Examples', () => {
  it('demonstrates migrating from Model.active() to define.group()', () => {
    // OLD API (REMOVED):
    // const featureDef = InternalLogic.active();
    // const GameModel = model({
    //   api: { logger: Logger.active(false) }
    // });

    // NEW API:
    const Features = define.group(null, {
      // null = no features initially active
      logger: Logger,
      analytics: Analytics,
    });

    const GameModel = model({
      api: {
        features: Features,
      },
    });

    const game = create({ model: GameModel });

    // Initially no features active
    expect(game.features.__.$current.getState().size).toBe(0);

    // Enable features as needed
    game.features.__.enable('logger');
    expect(game.features.__.$current.getState()).toContain('logger');
  });

  it('demonstrates reactive feature control with external store', () => {
    // For reactive control (old Model.active($store)), use external logic:
    const $analyticsEnabled = createStore(false);

    const Features = define.group(null, {
      logger: Logger,
      analytics: Analytics,
    });

    const GameModel = model({
      api: {
        $analyticsEnabled,
        features: Features,
      },
      impl: ({ api }) => {
        // React to store changes to control feature activation
        // This replaces the old reactive Model.active($store) pattern
        return {};
      },
    });

    const game = create({ model: GameModel });

    // Enable analytics based on store
    expect(game.features.__.$current.getState().size).toBe(0);

    // In real implementation, you'd use sample to wire store to enable/disable
  });
});
