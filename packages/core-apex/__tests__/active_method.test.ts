/**
 * Tests for the Model.active() helper method
 * Demonstrates all three feature definition styles:
 * 1. Static: Model - Just the Model Instance. Always on.
 * 2. Dynamic Manual: Model.active(false/true) - Manual dynamic control API.
 * 3. Dynamic Reactive: Model.active($store) - Dynamic Read-only State.
 */

import { describe, it, expect } from 'vitest';
import { createStore, Store } from 'effector';
import { model, define } from '../index';

// Test Models
const InternalLogic = model({
  props: { $active: define.store(true) },
});

const Logger = model({
  props: { $messages: define.store<string[]>([]) },
});

const Analytics = model({
  props: { $events: define.store<number>(0) },
});

describe('Model.active() helper method', () => {
  describe('Static Feature (Always On)', () => {
    it('should return the model itself when called without arguments', () => {
      const featureDef = InternalLogic.active();

      // Static feature should be model itself
      expect(featureDef).toBe(InternalLogic);
      expect(featureDef).toHaveProperty('_config');
      expect(featureDef).toHaveProperty('$descriptor');
    });

    it('should allow static features in model configuration', () => {
      const GameModel = model({
        features: {
          brain: InternalLogic, // Static feature (no .active() call needed)
        },
      });

      expect(GameModel).toHaveProperty('_config');
      expect(GameModel._config.features?.brain).toBe(InternalLogic);
    });

    it('should also work with explicit .active() call without arguments', () => {
      const GameModel = model({
        features: {
          brain: InternalLogic.active(), // Explicit static feature
        },
      });

      // When .active() is called without args, it returns model itself
      expect(GameModel._config.features?.brain).toBe(InternalLogic);
    });
  });

  describe('Dynamic Manual Feature', () => {
    it('should return a dynamic feature definition with boolean argument', () => {
      const featureDef = Logger.active(false);

      expect(featureDef).toEqual({
        __type: 'dynamic',
        model: Logger,
        initial: false,
      });
    });

    it('should support true as initial state', () => {
      const featureDef = Logger.active(true);

      expect(featureDef).toEqual({
        __type: 'dynamic',
        model: Logger,
        initial: true,
      });
    });

    it('should allow dynamic manual features in model configuration', () => {
      const GameModel = model({
        features: {
          logger: Logger.active(false), // Initially off
        },
      });

      const loggerDef = GameModel._config.features?.logger;
      expect(loggerDef).toEqual({
        __type: 'dynamic',
        model: Logger,
        initial: false,
      });
    });
  });

  describe('Dynamic Reactive Feature', () => {
    it('should return a reactive feature definition with Store argument', () => {
      const $analyticsEnabled = createStore(false);
      const featureDef = Analytics.active($analyticsEnabled);

      expect(featureDef).toEqual({
        __type: 'reactive',
        model: Analytics,
        $control: $analyticsEnabled,
      });
    });

    it('should allow dynamic reactive features in model configuration', () => {
      const $analyticsEnabled = createStore(true);
      const GameModel = model({
        features: {
          analytics: Analytics.active($analyticsEnabled),
        },
      });

      const analyticsDef = GameModel._config.features?.analytics;
      expect(analyticsDef).toEqual({
        __type: 'reactive',
        model: Analytics,
        $control: $analyticsEnabled,
      });
    });
  });

  describe('Combined Usage', () => {
    it('should support mixing all three feature definition styles', () => {
      const $analyticsEnabled = createStore(false);

      const GameModel = model({
        features: {
          // Static Feature (Always On)
          brain: InternalLogic,
          // Dynamic Manual Feature (Initially Off)
          logger: Logger.active(false),
          // Reactive Feature (Controlled externally)
          analytics: Analytics.active($analyticsEnabled),
        },
      });

      // Verify static feature
      expect(GameModel._config.features?.brain).toBe(InternalLogic);

      // Verify dynamic manual feature
      const loggerDef = GameModel._config.features?.logger;
      expect(loggerDef).toEqual({
        __type: 'dynamic',
        model: Logger,
        initial: false,
      });

      // Verify reactive feature
      const analyticsDef = GameModel._config.features?.analytics;
      expect(analyticsDef).toEqual({
        __type: 'reactive',
        model: Analytics,
        $control: $analyticsEnabled,
      });
    });
  });

  describe('Type Safety', () => {
    it('should maintain type safety for static features', () => {
      const featureDef = InternalLogic.active();

      // Should have model properties
      expect(featureDef._config).toBeDefined();
      expect(featureDef.$descriptor).toBeDefined();
    });

    it('should maintain type safety for dynamic features', () => {
      const featureDef = Logger.active(true);

      // Should have dynamic feature properties
      expect(typeof featureDef).toBe('object');
      if (featureDef && typeof featureDef === 'object' && '__type' in featureDef) {
        expect(featureDef.__type).toBe('dynamic');
        expect(featureDef.initial).toBeTypeOf('boolean');
        expect(featureDef.model).toBe(Logger);
      }
    });

    it('should maintain type safety for reactive features', () => {
      const $enabled = createStore(true);
      const featureDef = Analytics.active($enabled);

      // Should have reactive feature properties
      expect(typeof featureDef).toBe('object');
      if (featureDef && typeof featureDef === 'object' && '__type' in featureDef) {
        expect(featureDef.__type).toBe('reactive');
        expect(featureDef.$control).toBe($enabled);
        expect(featureDef.model).toBe(Analytics);
      }
    });
  });
});

describe('Integration with Model Factory', () => {
  it('should work with create() factory (when implemented)', () => {
    // This test verifies that the implementation is ready for integration
    // with the model factory. The actual create() function would need
    // to handle the FeatureDefinition types correctly.

    const $analyticsEnabled = createStore(false);
    const GameModel = model({
      features: {
        brain: InternalLogic,
        logger: Logger.active(false),
        analytics: Analytics.active($analyticsEnabled),
      },
    });

    // Verify the model structure is correct for factory integration
    expect(GameModel._config.features).toBeDefined();
    expect(Object.keys(GameModel._config.features || {})).toEqual(['brain', 'logger', 'analytics']);
  });

  it('should maintain compatibility with existing model features', () => {
    // Verify that implementation doesn't break existing code
    const TestModel = model({
      props: { $count: define.store(0) },
      features: {
        feature1: InternalLogic, // Static feature
      },
    });

    expect(TestModel._config.features?.feature1).toBe(InternalLogic);
    expect(TestModel.$descriptor.totalSize).toBe(2);
  });
});

/**
 * Example usage demonstrating all three feature definition styles
 * as specified in API_REDESIGN_PROPOSAL.md
 */
describe('Example Usage from API Proposal', () => {
  it('should match the example from proposal', () => {
    // Example models
    const Brain = model({ props: { $activity: define.store(0) } });
    const LoggerFeature = model({ props: { $logs: define.store<string[]>([]) } });
    const AnalyticsFeature = model({ props: { $events: define.store(0) } });

    // External control store for analytics
    const $analyticsEnabled = createStore(false);

    // GameModel as shown in the proposal
    const GameModel = model({
      features: {
        // Static Feature (Always On)
        brain: Brain,
        // Dynamic Feature (Initially Off)
        logger: LoggerFeature.active(false),
        // Reactive Feature (Controlled externally)
        analytics: AnalyticsFeature.active($analyticsEnabled),
      },
    });

    // Verify the structure
    const features = GameModel._config.features;
    expect(features.brain).toBe(Brain);
    expect(features.logger).toEqual({ __type: 'dynamic', model: LoggerFeature, initial: false });
    expect(features.analytics).toEqual({
      __type: 'reactive',
      model: AnalyticsFeature,
      $control: $analyticsEnabled,
    });
  });
});
