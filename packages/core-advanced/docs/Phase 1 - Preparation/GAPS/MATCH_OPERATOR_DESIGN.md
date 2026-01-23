# Match Operator Design for Gap 3 in Harvard Unification Plan

**Status:** Design Document  
**Date:** 2026-01-22  
**Author:** Architect Mode  
**Related:** Harvard Unification Plan - Phase 5, Gap 3, PAPER.md Section 7.2

---

## Executive Summary

This document designs a `match` operator for the new `props/units` API that enables type-safe polymorphic dispatch without imperative switch statements. This operator fully replaces manual `sample` chains and legacy variant dispatch logic.

---

## 1. Problem Analysis: Manual Sample Chains

### 1.1 Migrated State (New API - Manual Sample Chains)

When migrating to the new `props/units/impl` API without `variant` field, developers often resort to manual `sample` chains:

```typescript
export const appModel = model({
  props: {
    $screen: define.store<ScreenName>('restaurants'),
    $params: define.store<AppParams>({}),
  },
  impl: ({ scope }) => {
    const updateState = createEvent<{ screen: ScreenName; params: any }>();

    sample({
      clock: selectRestaurant,
      fn: (id) => ({ screen: 'menu' as const, params: { restaurantId: id } }),
      target: updateState,
    });
    // ... repetitive sample chains
  },
});
```

---

## 2. Proposed Match API Design

### 2.1 Design Goals

1. **Eliminate Manual Sample Chains**: Replace repetitive `sample` calls with declarative case matching.
2. **Type-Safe Polymorphic Dispatch**: Each case handler receives a narrowed type based on discriminator.
3. **Harvard Architecture Integration**: Work exclusively with the flat memory array and Accessor pattern.
4. **Lifecycle Management**: Proper cleanup of subscriptions to prevent memory leaks.
5. **Replacement Strategy**: Transition fully from legacy routing to declarative `match` operator.

### 2.2 Core Concept

The `match` operator acts as a **reactive switch** that:

1. **Subscribes to a discriminator source** (store or event).
2. **Routes to appropriate case handler** based on current value.
3. **Provides narrowed scope** to each handler.
4. **Manages lifecycle** of case subscriptions.

---

## 3. Type Signature Design

### 3.1 Match Configuration

```typescript
export interface MatchConfig<Source, Cases extends Record<string, CaseHandler<any, any>>> {
  /**
   * The discriminator source - can be:
   * - Store<T>: Match on store's current value
   * - Event<T>: Match on event payload
   * - Store<string | null>: Match on value (for variant tags)
   */
  source: Source;

  /**
   * Case handlers keyed by variant name or value
   */
  cases: Cases;
}

export type CaseHandler<NarrowedScope, Trigger extends Event<unknown> = Event<unknown>> = (narrowedScope: NarrowedScope, trigger: Trigger) => void | (() => void);
```

### 3.2 Source Types

```typescript
/**
 * Type union of valid match sources
 */
export type MatchSource<T =
  | Store<T>                    // Match on store value
  | Event<T>                   // Match on event payload
  | Store<string | null>;          // Match on variant tag (string discriminator)

/**
 * Extract the payload type from a source
 */
export type MatchPayload<S> =
  S extends Store<infer T> ? T :
  S extends Event<infer T> ? T :
  S extends Store<string | null> ? string :
  never;
```

---

## 4. Implementation Strategy

### 4.1 Subscription Management

The new `match` implementation focuses on leak prevention and precise dispatch:

```typescript
export function match<Source, Cases extends Record<string, CaseHandler<any, any>>>(config: MatchConfig<Source, Cases>): MatchResult<Cases> {
  // Implementation details...
}
```

### 4.2 Migration Path

#### Phase 1: Implementation

1. Implement new `match` function with type-based dispatch.
2. Provide migration guide from manual `sample` chains.

#### Phase 2: Migration

1. Transition all app models to use the new `match` API.
2. Remove legacy `InternalSource` pattern.
3. Update PAPER.md examples.

---

## 5. Summary

The `match` operator is a core component of the new reactive architecture. It provides:

1. **Type Safety**: Narrowed types for case handlers.
2. **Clean Architecture**: Centralized routing logic.
3. **Performance**: Optimized dispatch via reactive units.
4. **Full Replacement**: Supplanting legacy imperative routing and Proxy-based dispatch.
