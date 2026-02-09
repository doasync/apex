/**
 * APEX 3.2 Auto-Deferred Test Fixtures
 *
 * Shared test fixtures used across the test suite.
 */

import { createStore, sample } from 'effector';
import { model } from '../../model';
import { define } from '../../definitions';

export const createModelWithRequiredDeps = () =>
  model({
    deps: {
      $value: define.store(0), // Required dependency
    },
    api: {
      $data: define.store(''),
      setData: define.action<string>(),
    },
    impl: ({ deps, api }) => {
      sample({
        clock: deps.$value,
        fn: (v) => `value: ${v}`,
        target: api.$data,
      });
      return {};
    },
  });

export const createModelWithOptionalDeps = () =>
  model({
    deps: {
      $value: define.store({ default: 0, optional: true }), // Optional dependency
    },
    api: {
      $data: define.store(''),
    },
    impl: ({ deps, api }) => {
      return {};
    },
  });

export const createModelWithoutDeps = () =>
  model({
    api: {
      $count: define.store(0),
      increment: define.action<void>(),
    },
    impl: ({ api }) => {
      api.$count.on(api.increment, (n) => n + 1);
      return {};
    },
  });

export const createVariantWithDeps = () =>
  model({
    deps: {
      $score: define.store(0), // Required dep
    },
    api: {
      $result: define.store(0),
    },
    impl: ({ deps, api }) => {
      sample({ clock: deps.$score, target: api.$result });
      return {};
    },
  });

export const createVariantWithoutDeps = () =>
  model({
    api: {
      $status: define.store('idle'),
    },
    impl: ({ api }) => {
      return {};
    },
  });
