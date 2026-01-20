# PRD Update Protocol: The "Continuous Refinement" Strategy

**Objective:** Systematically synchronize @/apps/fast-food/PRD.md with the current codebase through a rigorous, file-by-file forensic audit.

**Philosophy:** Treat the PRD as a living wiki. Do not wait for a "complete" picture. Analyze a file, identify a discrepancy, and **immediately** apply an atomic edit to the PRD.

---

## Phase 0: Master Orchestration Strategy (READ FIRST)

**CRITICAL INSTRUCTION:** Do not simply assign "Phase 1" to one agent and "Phase 2" to another. You are the Chief Architect. You must pre-calculate the workload and manage the granularity.

**Procedure:**

1.  **Discovery (The Scan):**
    - Run the "Detect Baseline" and "Survey the Gap" commands from Phase 1 immediately to identify exactly how many commits and changed files exist.
    - List all directories relevant to Phase 2 to gauge the file count.

2.  **Backlog Creation (The All-Enveloping To-Do List):**
    - Construct a massive, granular array of tasks.
    - _Phase 1 Items:_ Specific commit hashes + filenames to analyze (e.g., `[ "Analyze Commit 7b3f1: Auth.ts", "Analyze Commit 7b3f1: Login.tsx" ]`).
    - _Phase 2 Items:_ Specific file paths to audit (e.g., `[ "Audit apps/fast-food/prisma/schema.prisma", "Audit apps/fast-food/config/constants.ts" ]`).

3.  **Delegation to Sub-Orchestrators:**
    - Group these tasks into logical bundles (e.g., "Batch A: Recent Auth Commits" or "Batch B: Data Layer Audit").
    - Assign these bundles to **Sub-Orchestrators**.
    - _Instruction to Sub-Orchestrator:_ "You are responsible for this batch of files. Spawn 'Coder/Editor' agents to read the code, find discrepancies, and perform atomic PRD edits for each item in your list."

---

## Phase 1: Chronological Forensics (The Timeline Audit)

**Goal:** Capture the evolution of requirements by analyzing the "Gap" between the documentation's last update and the code's current state.

**Procedure:**

1.  **Detect Baseline:**
    - Identify the timestamp of the last modification to the PRD file.
    - _Example command:_ `git log -1 --format=%cd -- apps/fast-food/PRD.md` (or your specific file path).

2.  **Survey the Gap:**
    - List all commits made _after_ that timestamp.
    - For each commit, retrieve **only the list of changed filenames** (metadata only, no code diffs yet).
    - _Example command:_ `git log --since="<LAST_PRD_UPDATE>" --name-only --format="COMMIT: %h - %s" -- apps/fast-food`

3.  **Iterative Deep Dive:**
    - Loop through each commit found in Step 2.
    - For every **source code file** modified in that commit:
      1.  **Fetch the Diff:** Retrieve the actual code changes for _only_ that file in that specific commit.
          - _Example command:_ `git show <commit_hash> -- <filename>`
      2.  **Analyze Logic:** Determine if the code change implies a new feature, a constraint change, or a revealed edge case.
      3.  **Atomic Edit:** Immediately update the PRD file with the finding before moving to the next file.

---

## Phase 2: The Deep Code Audit (File-by-File)

**Goal:** Exhaustive verification of the current codebase against the PRD. Treat every file as a source of truth that must be reflected in the documentation.

**Procedure:**
For each section below, iterate through the relevant files. **Do not batch your findings.** As soon as you spot a logic rule in the code that is missing from the PRD, update the PRD immediately before reading the next line of code.

### A. Configuration & Environment (The Constraints)

- **Identify Hard Limits:** Look for `const MAX_RETRIES`, `TIMEOUT_MS`, or `UPLOAD_LIMIT`.
- **Identify Feature Flags:** Look for booleans like `ENABLE_BETA_FEATURES`.
- **Atomic Action:** If a hardcoded limit exists in the config but not the PRD, add it to the "System Constraints" section.

### B. Data Layer (The Schema of Truth)

- **Validate Fields:** Check database columns for `nullable`, `default`, or `unique` constraints.
- **Validate APIs:** Look at API request DTOs. If a field is marked "required" in code but "optional" in the PRD, correct the PRD.
- **Atomic Action:** Update the "Data Dictionary" or "API Specification" immediately upon finding a mismatch in field requirements.

### C. Domain Models (The Business Logic)

- **Extract Logic rules:** Hunt for `if`, `else`, and `switch` statements. These are your business rules.
  - _Example:_ `if (cart.total < 10) throw Error(...)` → PRD: "Cart must be at least $10."
- **Find Edge Cases:** Look for `try/catch` blocks. What specific errors are handled?
- **Atomic Action:** Translate every conditional check into a plain-English requirement in the "Functional Requirements" section.

### D. View Layer (The User Experience)

- **UI Constraints:** Look for HTML attributes like `<input maxLength="50">` or `<button disabled={isLoading}>`.
- **Access Control:** Look for conditional rendering like `{user.isAdmin && <DeleteButton />}`.
- **Atomic Action:** Update the "User Interface" or "Permissions" section to reflect exactly _when_ elements are visible or interactive.

### E. Quality Assurance (The Executable Specs)

Analyze tests:

- **Reverse Engineer Specs:** Test names are often better requirements than the PRD itself.
  - _Code:_ `it('should calculate tax only for CA residents')`
  - _PRD Update:_ Check if the "Tax Logic" section explicitly mentions CA residency. If not, add it.
- **Atomic Action:** Treat every passing test case as a confirmed requirement.

---

## Execution Instructions for the Editor (The Sub-Agent)

1.  **Read** a specific file from the list assigned by your Sub-Orchestrator.
2.  **Identify** a fact that differs from or is missing in `PRD.md`.
3.  **Switch** to `PRD.md`.
4.  **Edit** the specific sentence/section.
5.  **Save**.
6.  **Repeat**.
