/**
 * APEX 3.2: Group Auto-Deferred Tests
 */

import { describe, it, expect } from 'vitest';
import { define } from '../../definitions';
import { model } from '../../model';
import { create } from '../../factory';
import { createVariantWithDeps, createVariantWithoutDeps } from './fixtures';

describe('APEX 3.2: Group Auto-Deferred', () => {
  describe('Group with member having required deps is auto-deferred', () => {
    it('should NOT include group with member deps in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const MemberWithDeps = createVariantWithDeps();
      const MemberNoDeps = createVariantWithoutDeps();

      const MyGroup = define.group({
        members: {
          withDeps: MemberWithDeps, // Has required deps
          noDeps: MemberNoDeps,     // No deps
        },
        initial: ['noDeps'],
        // Auto-deferred because 'withDeps' member has deps
      });

      const ParentModel = model({
        api: {
          $score: define.store(100),
          features: MyGroup,
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          // Create the group with deps
          const features = create(MyGroup, {
            deps: {
              withDeps: { $score: api.$score },
              noDeps: {},
            },
          });
          return { features };
        },
      });

      create({ model: ParentModel });

      // Group should NOT be in api (auto-deferred)
      expect(receivedApiKeys).not.toContain('features');
    });
  });

  describe('Group with all members having no deps is NOT auto-deferred', () => {
    it('should include group with no-deps members in impl api parameter', () => {
      const receivedApiKeys: string[] = [];
      const Member1 = createVariantWithoutDeps();
      const Member2 = createVariantWithoutDeps();

      const MyGroup = define.group({
        members: {
          m1: Member1,
          m2: Member2,
        },
        initial: ['m1'],
      });

      const ParentModel = model({
        api: {
          features: MyGroup, // NOT auto-deferred (no member has required deps)
        },
        impl: ({ api }) => {
          receivedApiKeys.push(...Object.keys(api));
          return {};
        },
      });

      create({ model: ParentModel });

      // Group SHOULD be in api (not deferred)
      expect(receivedApiKeys).toContain('features');
    });
  });
});
