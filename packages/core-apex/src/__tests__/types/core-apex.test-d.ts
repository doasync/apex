/**
 * Apex v2.0 Static Type Tests
 *
 * This file contains type-level tests that validate the Apex v2.0 Type System
 * according to Section 7.1 of DEFINE_SYSTEM_TEST_PLAN.md.
 */

import { type UnitDefinition } from '../../definitions';
import {
  ResolveUnitV2,
  ResolveShapeV2,
  Materialize,
  MaterializeOne,
  MaterializeDeps,
  Generic,
  ApplyReplacement,
  SetupContext,
  ExtractType,
  ExtractTypes,
} from '../../types';
import { BuiltInLeaf } from '../../mapper';
import type { Store, Event, Effect, StoreWritable, EventCallable } from 'effector';

// ============================================================================
// SECTION 1: Dual-Interface Resolution (Ownership Partition)
// ============================================================================

// 1.1 External Consumer View (Store -> Store)
type StoreDef = UnitDefinition<string> & { kind: 'store'; direction: 'in' };
type PublicStoreType = ResolveUnitV2<StoreDef, 'public'>;
type Assert_PublicStoreIsStore = PublicStoreType extends Store<string> ? true : false;
const _1_1: Assert_PublicStoreIsStore = true;

// 1.2 Internal Owner View (Store -> StoreWritable)
type SetupStoreType = ResolveUnitV2<StoreDef, 'setup'>;
type Assert_SetupStoreIsWritable = SetupStoreType extends StoreWritable<string> ? true : false;
const _1_2: Assert_SetupStoreIsWritable = true;

// 1.3 Identity Consistency (Action -> EventCallable in both)
type ActionDef = UnitDefinition<number> & { kind: 'action'; direction: 'bi' };
type PublicActionType = ResolveUnitV2<ActionDef, 'public'>;
type SetupActionType = ResolveUnitV2<ActionDef, 'setup'>;
type Assert_PublicActionIsCallable = PublicActionType extends EventCallable<number> ? true : false;
type Assert_SetupActionIsCallable = SetupActionType extends EventCallable<number> ? true : false;
const _1_3_a: Assert_PublicActionIsCallable = true;
const _1_3_b: Assert_SetupActionIsCallable = true;

// 1.4 Immutability Enforcement (Event -> Event listener vs EventCallable)
type EventDef = UnitDefinition<void> & { kind: 'event'; direction: 'in' };
type PublicEventType = ResolveUnitV2<EventDef, 'public'>;
type SetupEventType = ResolveUnitV2<EventDef, 'setup'>;
type Assert_PublicEventIsReadOnly = PublicEventType extends EventCallable<void> ? false : true;
type Assert_SetupEventIsCallable = SetupEventType extends EventCallable<void> ? true : false;
const _1_4_a: Assert_PublicEventIsReadOnly = true;
const _1_4_b: Assert_SetupEventIsCallable = true;

// ============================================================================
// SECTION 2: Model-as-Type & Nominal Typing
// ============================================================================

// 2.1 Contract Satisfaction
type LoggerApi = {
  logs: UnitDefinition<string[]> & { kind: 'store'; direction: 'in' };
  addLog: UnitDefinition<string> & { kind: 'event'; direction: 'in' };
};

// Materialize as it would appear in public/setup
type PublicLogger = ResolveShapeV2<LoggerApi, 'public'>;
type SetupLogger = ResolveShapeV2<LoggerApi, 'setup'>;

type Assert_PublicLogsReadOnly =
  PublicLogger['logs'] extends StoreWritable<string[]> ? false : true;
type Assert_SetupLogsWritable = SetupLogger['logs'] extends StoreWritable<string[]> ? true : false;
const _2_1_a: Assert_PublicLogsReadOnly = true;
const _2_1_b: Assert_SetupLogsWritable = true;

// 2.2 MaterializeOne
type MatStore = MaterializeOne<
  UnitDefinition<number> & { kind: 'store'; direction: 'in' },
  'public'
>;
type Assert_MatStore = MatStore extends Store<number> ? true : false;
const _2_2: Assert_MatStore = true;

// ============================================================================
// SECTION 3: Generic Type Engine (H-HKT)
// ============================================================================

// 3.1 Recursive Substitution
type User = { id: number; name: string };
type GenericConfig = {
  api: {
    $item: UnitDefinition<Generic<'T'>> & { kind: 'store'; direction: 'in' };
    $list: UnitDefinition<Generic<'T'>[]> & { kind: 'store'; direction: 'in' };
  };
};

type ResolvedConfig = ApplyReplacement<GenericConfig, { T: User }>;
type Assert_ResolvedItem =
  ResolvedConfig['api']['$item'] extends UnitDefinition<User> ? true : false;
type Assert_ResolvedList =
  ResolvedConfig['api']['$list'] extends UnitDefinition<User[]> ? true : false;
const _3_1_a: Assert_ResolvedItem = true;
const _3_1_b: Assert_ResolvedList = true;

// 3.2 Opaque Mapping (Leaf preservation)
type LeafConfig = {
  date: UnitDefinition<Date> & { kind: 'store'; direction: 'in' };
};
type ResolvedLeaf = ApplyReplacement<LeafConfig, { T: string }>;
type Assert_DatePreserved = ResolvedLeaf['date'] extends UnitDefinition<Date> ? true : false;
const _3_2: Assert_DatePreserved = true;

// 3.3 Multiple Generics
type MultiConfig = {
  $pair: UnitDefinition<[Generic<'A'>, Generic<'B'>]> & { kind: 'store'; direction: 'in' };
};
type ResolvedMulti = ApplyReplacement<MultiConfig, { A: number; B: boolean }>;
type Assert_MultiResolved =
  ResolvedMulti['$pair'] extends UnitDefinition<[number, boolean]> ? true : false;
const _3_3: Assert_MultiResolved = true;

// ============================================================================
// SECTION 4: Inference & Materialization
// ============================================================================

// 4.1 Recursive Materialization (Deep nesting)
type DeepApi = {
  level1: {
    level2: {
      $val: UnitDefinition<number> & { kind: 'store'; direction: 'in' };
    };
  };
};
type MatDeep = ResolveShapeV2<DeepApi, 'public'>;
type Assert_DeepMat = MatDeep['level1']['level2']['$val'] extends Store<number> ? true : false;
const _4_1: Assert_DeepMat = true;

// 4.2 Setup Inference
type MockProps = {
  $v: UnitDefinition<number> & { kind: 'store'; direction: 'in' };
};
type MockDeps = {
  log: UnitDefinition<string> & { kind: 'event'; direction: 'in' };
};

// Test SetupContext behavior
type MockContext = SetupContext<MockProps, MockDeps, {}, {}>;
type Assert_ContextApiWritable =
  MockContext['api']['$v'] extends StoreWritable<number> ? true : false;
type Assert_ContextDepsCallable =
  MockContext['deps']['log'] extends EventCallable<string> ? true : false;
const _4_2_a: Assert_ContextApiWritable = true;
const _4_2_b: Assert_ContextDepsCallable = true;

// ============================================================================
// SECTION 5: Internal Mechanics
// ============================================================================

// 5.1 ExtractType
type T1 = ExtractType<UnitDefinition<string> & { kind: 'store' }>;
type Assert_T1 = T1 extends string ? true : false;
const _5_1: Assert_T1 = true;

// 5.2 BuiltInLeaf sanity check
type IsDateLeaf = Date extends BuiltInLeaf ? true : false;
const _5_2: IsDateLeaf = true;
