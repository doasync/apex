import { model } from '../model';
import { define } from '../definitions';
import { redefine } from '../redefine';
import { create } from '../factory';
import { createStore } from 'effector';
import { describe, test, expect } from 'vitest';

describe('redefine() v2.0 compatibility', () => {
  test('redefine() supports basic v2.0 api overrides', () => {
    const BaseModel = model({
      api: {
        $value: define.store(10),
        increment: define.action<void>(),
      },
    });

    const RedefinedModel = redefine(BaseModel, {
      $value: define.store(20),
    });

    const instance = create(RedefinedModel);
    expect(instance.$value.getState()).toBe(20);
  });

  test('redefine() preserves features from base model', () => {
    const FeatureModel = model({
      api: { $data: define.store('feature') },
    });

    const BaseModel = model({
      api: { $base: define.store('base') },
      api: {
        feat: FeatureModel,
      },
    });

    const RedefinedModel = redefine(BaseModel, {
      $base: define.store('redefined'),
    });

    const instance = create(RedefinedModel);
    expect(instance.$base.getState()).toBe('redefined');
    expect(instance.feat.$data.getState()).toBe('feature');
  });

  test('BaseModel modes work correctly', () => {
    const ModeAModel = model({ api: { $type: define.store('A') } });
    const ModeBModel = model({ api: { $type: define.store('B') } });

    const BaseModel = model({
      api: {
        $val: define.store(0),

        state: define.union(null, { a: ModeAModel, b: ModeBModel }),
      },
    });

    const instance = create(BaseModel);
    expect(instance.$val.getState()).toBe(0);

    // Check mode group controller exists
    expect(instance.state.__).toBeDefined();
    expect(instance.state.__.$current.getState()).toBe(null);

    // Activate mode A
    instance.state.__.setMode('a');
    expect(instance.state.a.$type.getState()).toBe('A');
  });

  test('redefine() preserves modes from base model', () => {
    const ModeAModel = model({ api: { $type: define.store('A') } });
    const ModeBModel = model({ api: { $type: define.store('B') } });

    const BaseModel = model({
      api: {
        $val: define.store(0),

        state: define.union(null, { a: ModeAModel, b: ModeBModel }),
      },
    });

    const RedefinedModel = redefine(BaseModel, {
      $val: define.store(1),
    });

    const instance = create(RedefinedModel);
    expect(instance.$val.getState()).toBe(1);

    // Check mode group controller exists
    expect(instance.state.__).toBeDefined();
    expect(instance.state.__.$current.getState()).toBe(null);

    // Activate mode A
    instance.state.__.setMode('a');
    expect(instance.state.a.$type.getState()).toBe('A');
  });

  test('redefine() prevents adding new props', () => {
    const BaseModel = model({
      api: { $a: define.store(1) },
    });

    expect(() =>
      redefine(BaseModel, {
        $b: define.store(2),
      }),
    ).toThrow(/REDEFINE ERROR/);
  });

  test('redefine() works with model that has deps', () => {
    const DependentModel = model({
      deps: { external: define.store<string>('default') },
      api: { $value: define.store('test') },
    });

    const RedefinedModel = redefine(DependentModel, {
      $value: define.store('redefined'),
    });

    const instance = create(RedefinedModel, {
      deps: { external: createStore('provided') },
    });
    expect(instance.$value.getState()).toBe('redefined');
  });
});
