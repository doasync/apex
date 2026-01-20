# E2E Test Suite Generation Protocol: The "Total Verification" Strategy

**Objective:** Generate an exhaustive, all-encompassing Playwright E2E test suite for `@/apps/fast-food` that programmatically validates every requirement, user flow, and edge case specified in the `PRD.md` document.

**Philosophy:** Treat every statement in the PRD as an executable contract. The goal is 100% test coverage _of the PRD's specified behavior_. The test suite is the living, breathing proof that the codebase fulfills its documented promises.

---

## Phase 0: Master Orchestration Strategy (READ FIRST)

**CRITICAL INSTRUCTION:** Do not simply write one large test file. You are the Chief Testing Architect. You must first decompose the PRD into a granular test plan and then orchestrate the generation of each component.

**Procedure:**

1.  **Discovery (The PRD Scan):**
    - Thoroughly read and parse the entire `PRD.md` document.
    - Identify every distinct user flow, screen specification, business rule, constraint, and edge case described. These are your raw materials for the test plan.

2.  **Backlog Creation (The All-Encompassing Test Plan):**
    - Construct a massive, granular array of discrete test case generation tasks, mapping each task directly to a section of the PRD.

3.  **Delegation to Sub-Orchestrators:**
    - Group the backlog tasks into logical test suites (e.g., "Suite A: Product Customization", "Suite B: Cart & Checkout Logic").
    - Assign these bundles to **Sub-Orchestrators**.
    - _Instruction to Sub-Orchestrator:_ "You are responsible for generating the Playwright tests for this suite. For each item in your backlog, spawn a 'Coder' agent with the specific PRD context and the 'Execution Instructions' below."

4.  **Final Deliverables:**
    - The primary output is the completed set of Playwright `.spec.ts` files.
    - A critical secondary output is the **"Missing `data-testid` Report"**, a consolidated list of all UI elements that required a `data-testid` for testing but did not have one.

---

## Phase 1: PRD Decomposition (The Test Case Mine)

**Goal:** Systematically convert the declarative PRD into a series of imperative test scenarios. Every functional statement must be challenged with a test.

**Procedure:**
For each section of the PRD, generate a corresponding set of test case descriptions for the backlog.

### A. User Flows & Happy Paths

- **Action:** Convert the "Core User Flow" and "Screen Specifications" directly into linear test scripts.
- **Example Task:** A test must click a restaurant, scroll the menu, verify the sticky header, click a Pizza, configure its size and dough, add it to the cart, verify the global cart button price, open the cart, and proceed to checkout.

### B. Business Logic & Edge Cases

- **Action:** For every constraint listed, create a test that specifically tries to violate it or confirm its enforcement.
- **Example Task (Price Logic):** Create a test that adds a Pizza, adds extra ingredients, then removes default ingredients, and asserts that the final price is `(Base + Extras) * Quantity`, and _not_ `(Base + Extras - Defaults) * Quantity`.
- **Example Task (Soft Delete):** Create a test that reduces quantity to 1, clicks '-', verifies opacity and button changes, clicks 'Restore', verifies the item is back to normal, then clicks '-' again, and finally clicks the permanent 'Delete' button.

### C. UI & Visual Specifications

- **Action:** Create tests that assert the presence, state, and appearance of key UI elements under specific conditions.
- **Example Task:** After adding an item to the cart, a test must verify the global cart button is visible. After clearing the cart, the test must verify the button is no longer present.
- **Example Task:** In the cart, a test must verify that for a soft-deleted item, the CSS `opacity` is `0.5` and the `filter` includes `grayscale(1)`.

### D. Data Integrity & State Management

- **Action:** Create tests that verify data persistence and correct state transitions across screens.
- **Example Task (Configuration Persistence):** Create a test that adds a Pizza with specific extra ingredients to the cart, navigates away, then clicks "Edit" on that cart item. It must assert that the Product Detail screen initializes with the _exact same extra ingredients_ selected, not the product defaults.
- **Example Task (Receipt Snapshot):** Create a a test that checks out, and on the Success screen, asserts that the displayed receipt contains the correct items. Then, it navigates back to the menu (which should show an empty cart) and asserts the receipt on the success screen _still_ shows the correct items (proving it's a snapshot).

---

## Execution Instructions for the Coder Agent

1.  **Tooling:** Use **Playwright** with **TypeScript**. All generated files must be saved with a `.spec.ts` extension.
2.  **Modularity & Reusability (DRY):**
    - Create reusable helper functions for common actions (e.g., `login(page)`, `addProductToCart(page, productName)`, `clearCart(page)`).
    - Store these helpers in a dedicated `tests/support` directory.
3.  **Selectors (MANDATORY PROTOCOL):**
    - **CRITICAL: All element locators MUST use `data-testid` attributes.** This is a non-negotiable rule to ensure tests are decoupled from UI implementation (text, style, HTML structure).
    - **The only allowed selector is:** `page.getByTestId('your-descriptive-id')`.
    - **FORBIDDEN:** The use of selectors based on text content (`getByText`), ARIA roles (`getByRole`), CSS classes, IDs, or XPath is strictly forbidden.
    - **"Missing `data-testid`" Workflow:**
      1.  When you identify an element that needs to be targeted for a test step (e.g., the "Checkout" button), and it does not have a `data-testid`, **DO NOT** use a fallback selector.
      2.  Instead, you must **add an entry to a running list** that will become the "Missing `data-testid` Report". The format should be: `- [Human-readable element name]: [suggested-testid-value]`
      3.  _Example Entry:_ `- Checkout button on cart screen: cart-checkout-button`
      4.  In the test script, leave a commented-out placeholder for the step.
      5.  _Example Placeholder:_ `// await page.getByTestId('cart-checkout-button').click(); // Blocked: data-testid missing`

4.  **Assertions:**
    - **Every test MUST end with an assertion.** A test without an `expect()` is not a test.
    - Assertions must be explicit and directly verify the requirement from the PRD. Use `expect(locator).toBeVisible()`, `expect(locator).toHaveText()`, `expect(page).toHaveURL()`, etc.
5.  **Data & Environment Management:**
    - **State Reset:** Use `beforeEach` hooks to ensure the application is in a known clean state before every test run (e.g., clear `localStorage`, navigate to the base URL).
    - **Idempotency:** If a test creates data (e.g., a new user account), it should ideally use an API call in a `afterEach` hook to clean up that data, ensuring the test can be run repeatedly without side effects.
6.  **Clarity:** Test descriptions (`it('should do X when Y occurs')`) must be clear and reference the PRD requirement they validate.
