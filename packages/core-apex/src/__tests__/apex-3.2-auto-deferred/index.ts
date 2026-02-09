/**
 * APEX 3.2 Auto-Deferred Test Suite
 *
 * Aggregated test entry point for APEX 3.2 Auto-Deferred functionality.
 * Import this file to run all APEX 3.2 tests.
 */

// Test fixtures (imported by test files)
export * from './fixtures';

// Individual test modules
import './model-auto-deferred.test';
import './union-auto-deferred.test';
import './group-auto-deferred.test';
import './mixed-scenarios.test';
import './edge-cases.test';
import './complex-nested.test';
import './create-factory.test';
import './type-safety.test';
import './additional-edge-cases.test';
import './type-safety-verification.test';
