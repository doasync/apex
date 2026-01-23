import {
  createStore,
  sample,
  is,
  Store,
  EventCallable,
  Scope,
  allSettled,
  fork,
} from 'effector';
import { Model, model, ModelInstance } from './model';
import { define } from './define';

// ============================================================================
// 1. match() Operator (Lifecycle Management)
// ============================================================================

export type MatchCases<T, S> = {
  [K in T & string]?: (scope: S) => void | (() => void);
};

export function match<T, S>(config: {
  source: Store<T>;
  cases: MatchCases<T, S>;
  scope: S;
}): void {
  let currentCleanup: void | (() => void) = undefined;

  sample({
    clock: config.source,
    fn: (value) => value,
  }).watch((value) => {
    // 1. Cleanup previous case
    if (currentCleanup) {
      currentCleanup();
      currentCleanup = undefined;
    }

    // 2. Run new case
    const handler = config.cases[String(value) as keyof typeof config.cases];
    if (handler) {
      currentCleanup = handler(config.scope);
    }
  });
}

// ============================================================================
// 2. union() Model (Polymorphism)
// ============================================================================

export function union<
  Source extends Store<string | null>,
  Cases extends Record<string, Model<any, any, any>>,
>(config: {
  source: Source;
  cases: Cases;
  defaultCase?: keyof Cases & string;
}): Model<any, any, any> {
  const defaultCase = config.defaultCase || (Object.keys(config.cases)[0] as string);

  return model({
    props: {
      $case: define.store(defaultCase),
    },
    units: config.cases,
    impl: ({ scope }) => {
      // Internal logic to sync $case with source
      sample({
        clock: config.source,
        filter: (v): v is string => !!v && v in config.cases,
        target: (scope as any).$case,
      });

      // Implement lifecycle for each case using match
      match({
        source: (scope as any).$case,
        cases: Object.keys(config.cases).reduce((acc, key) => {
          acc[key] = (s: any) => {
             // Here we could trigger a 'mount' event on the sub-model if we wanted
             // For now, we just acknowledge the active case
          };
          return acc;
        }, {} as any),
        scope,
      });

      return {
        // The union instance itself can expose a common API or just the tag
        get activeCase() { return (scope as any).$case.getState(); }
      };
    },
  });
}
