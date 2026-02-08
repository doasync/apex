/**
 * APEX 3.2: Model Auto-Deferred Tests
 */

import { describe, it, expect } from 'vitest';
import { createStore } from 'effector';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';
import {
  createModelWithRequiredDeps,
  createModelWithOptionalDeps,
  createModelWithoutDeps,
} from './fixtures';

describe('APEX 3.2: Model Auto-Deferred', () => {
  describe('Model with required deps is auto-deferred', () => {
    it('should NOT include model with required deps in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const ChildWithDeps = createModelWithRequiredDeps();
      const $score = createStore(100);

      const ParentModel = model({
        api: {
          $score: define.store(100),
          child: ChildWithDeps, // Auto-deferred because ChildWithDeps has required deps
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          // Create the child with deps
          const child = create(ChildWithDeps, {
            deps: { $value: $score },
          });
          return { child };
        },
      });

      create({ model: ParentModel });

      // Child should NOT be in api (auto-deferred)
      expect(receivedApiKeys).not.toContain('child');
      // Regular stores SHOULD be in api
      expect(receivedApiKeys).toContain('$score');
    });

    it('should require create() + return for model with required deps', () => {
      const ChildWithDeps = createModelWithRequiredDeps();
      const $score = createStore(42);
      let createdChild: unknown;

      const ParentModel = model({
        api: {
          $score: define.store(42),
          child: ChildWithDeps,
        },
        impl: ({ create }) => {
          // Must create the child with deps
          createdChild = create(ChildWithDeps, {
            deps: { $value: $score },
          });
          // Must return it to satisfy the api contract
          return { child: createdChild };
        },
      });

      const instance = create({ model: ParentModel });

      // The child should be available on the instance
      expect(instance.child).toBeDefined();
      expect(instance.child.$data).toBeDefined();
    });

    it('should create child with deps via create factory', () => {
      const ChildWithDeps = createModelWithRequiredDeps();
      const $score = createStore(100);
      
      const ParentModel = model({
        api: {
          $score: define.store(100),
          child: ChildWithDeps,
        },
        impl: ({ create }) => {
          const child = create(ChildWithDeps, {
            deps: { $value: $score },
          });
          return { child };
        },
      });

      const instance = create({ model: ParentModel });

      // Child should be created and accessible
      expect(instance.child).toBeDefined();
      expect(instance.child.$data).toBeDefined();
      expect(instance.child.__).toBeDefined();
      expect(instance.child.__.$active).toBeDefined();
    });
  });

  describe('Model with only optional deps is NOT auto-deferred', () => {
    it('should include model with only optional deps in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const ChildWithOptionalDeps = createModelWithOptionalDeps();

      const ParentModel = model({
        api: {
          child: ChildWithOptionalDeps, // NOT auto-deferred (only optional deps)
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: ParentModel });

      // Child SHOULD be in api (not deferred)
      expect(receivedApiKeys).toContain('child');
    });

    it('should auto-create model with optional deps', () => {
      const ChildWithOptionalDeps = createModelWithOptionalDeps();

      const ParentModel = model({
        api: {
          $name: define.store('test'),
          child: ChildWithOptionalDeps,
        },
        impl: ({ api }) => {
          // Child is auto-created and available
          return {};
        },
      });

      const instance = create({ model: ParentModel });
      // Verify child is available on the instance after creation
      expect(instance.child).toBeDefined();
      expect(instance.child.$data).toBeDefined();
    });
  });

  describe('Model without deps is NOT auto-deferred', () => {
    it('should include model without deps in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const ChildNoDeps = createModelWithoutDeps();

      const ParentModel = model({
        api: {
          child: ChildNoDeps,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: ParentModel });

      // Child SHOULD be in api (not deferred)
      expect(receivedApiKeys).toContain('child');
    });
  });

  describe('Explicit deferred flag overrides auto-detection', () => {
    it('should defer model with explicit deferred: true even without deps', () => {
      const receivedApiKeys: string[] = [];
      const ExplicitDeferredModel = model({
        deferred: true, // Explicitly deferred
        api: {
          $value: define.store(0),
        },
        impl: ({ api }) => {
          return {};
        },
      });

      const ParentModel = model({
        api: {
          child: ExplicitDeferredModel,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: ParentModel });

      // Child should NOT be in api (explicitly deferred)
      expect(receivedApiKeys).not.toContain('child');
    });

    it('should NOT defer model with explicit deferred: false even with deps', () => {
      const receivedApiKeys: string[] = [];
      const ExplicitNonDeferredModel = model({
        deferred: false, // Explicitly NOT deferred
        deps: {
          $value: define.store(0), // Has required dep
        },
        api: {
          $data: define.store(''),
        },
        impl: ({ api, deps }) => {
          return {};
        },
      });

      const ParentModel = model({
        api: {
          child: ExplicitNonDeferredModel,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          // Child should be available but is "dumb shell" (units exist, impl not fully wired)
          return {};
        },
      });

      create({ model: ParentModel });

      // Child SHOULD be in api (explicitly not deferred)
      expect(receivedApiKeys).toContain('child');
    });
  });
});
