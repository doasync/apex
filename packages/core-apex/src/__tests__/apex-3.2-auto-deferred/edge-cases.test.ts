/**
 * APEX 3.2: Edge Cases Tests
 */

import { describe, it, expect } from 'vitest';
import { model } from '../../model';
import { define } from '../../definitions';
import { create } from '../../factory';

describe('APEX 3.2: Edge Cases', () => {
  it('should handle empty deps object (no required deps)', () => {
    const receivedApiKeys: string[] = [];
    const EmptyDepsModel = model({
      deps: {}, // Empty deps object
      api: {
        $value: define.store(0),
      },
      impl: ({ api }) => {
        return {};
      },
    });

    const ParentModel = model({
      api: {
        child: EmptyDepsModel,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        return {};
      },
    });

    create({ model: ParentModel });

    // Should NOT be deferred (no required deps)
    expect(receivedApiKeys).toContain('child');
  });

  it('should handle model with all optional deps', () => {
    const receivedApiKeys: string[] = [];
    const AllOptionalDepsModel = model({
      deps: {
        $a: define.store({ default: 0, optional: true }),
        $b: define.store({ default: '', optional: true }),
      },
      api: {
        $value: define.store(0),
      },
      impl: ({ api }) => {
        return {};
      },
    });

    const ParentModel = model({
      api: {
        child: AllOptionalDepsModel,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        return {};
      },
    });

    create({ model: ParentModel });

    // Should NOT be deferred (all deps are optional)
    expect(receivedApiKeys).toContain('child');
  });

  it('should handle model with mix of optional and required deps', () => {
    const receivedApiKeys: string[] = [];
    const MixedDepsModel = model({
      deps: {
        $required: define.store(0), // Required
        $optional: define.store({ default: '', optional: true }), // Optional
      },
      api: {
        $value: define.store(0),
      },
      impl: ({ api, deps }) => {
        return {};
      },
    });

    const ParentModel = model({
      api: {
        child: MixedDepsModel,
      },
      impl: ({ api }) => {
        receivedApiKeys.push(...Object.keys(api));
        return {};
      },
    });

    create({ model: ParentModel });

    // Should be deferred (has at least one required dep)
    expect(receivedApiKeys).not.toContain('child');
  });
});
