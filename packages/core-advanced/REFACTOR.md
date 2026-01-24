# Refactoring & Finalization Plan: Apex Core

## 1. Overview
This plan details the steps to audit, finalize, and verify the extraction of the `apex` architecture logic into `packages/core-apex`. The goal is to ensure a robust, well-documented, and fully tested core package, validating the move from the monolithic `apex-models.ts` file.

## 2. Core Package Finalization
*   **Objective**: Ensure `packages/core-apex` is a complete, self-contained package with a clear API and correct logic.

### Tasks
- [ ] **Public API Entry Point**
    -   Create `packages/core-apex/index.ts`.
    -   Export all necessary modules: `model`, `definitions`, `factory`, `lifecycle`, `types`, `paths`, `redefine`.
- [ ] **Logic Fix: Static Mode Sources**
    -   Address the logic gap in `packages/core-apex/src/factory.ts`.
    -   Ensure that if a mode group source returns a static value (not a Store), the corresponding mode case is still activated during initialization.
- [ ] **Documentation & Clean Code**
    -   Add comprehensive JSDoc to key exports (`model`, `create`, `GeneratedAccessor`).
    -   Ensure strict TypeScript compliance.

## 3. Test Suite Refactoring
*   **Objective**: Upgrade `packages/core-advanced/apex-models.test.ts` to verify the extracted architecture against complex integration scenarios.

### Tasks
- [ ] **Import Updates**
    -   Update imports in `apex-models.test.ts` to point to `../core-apex` (or the new `index.ts`).
- [ ] **Scenario Migration: ApexMonster**
    -   Port the "Apex Monster" scenario from `packages/core-advanced/apex-models.ts`.
    -   Verify Deep Fractal Integration, Modes, and Result inference.
- [ ] **Scenario Migration: BoeingPilot**
    -   Port the "Boeing Pilot" scenario from `packages/core-advanced/apex-models.ts`.
    -   Verify `features`, `redefine`, `override`, and complex factory usage.
- [ ] **Static Source Test**
    -   Add a specific test case to verify the fix for static mode sources.

## 4. Validation
- [ ] Run static analysis (type checking).
- [ ] Run the refactored test suite to ensure all 20+ scenarios pass.
- [ ] Manual review of file structure and imports.

## 5. Deliverables
-   `packages/core-apex` fully finalized.
-   `packages/core-advanced/apex-models.test.ts` covering all original and extracted logic.
