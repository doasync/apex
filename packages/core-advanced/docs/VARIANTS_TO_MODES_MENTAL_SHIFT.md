# ⚠️ Mental Model Shift: `variants` are actually "Modes"

If you are debugging or writing tests for `variants`, you need to drop the idea of "Sum Types" or "Multiverse branches." In this architecture, they are technically **Lifecycle Modes**.

Here is the correct mental model to use for testing:

## 1. Memory is Static, Logic is Dynamic

In the Harvard Architecture (flat array), the memory slots for **ALL** variants are allocated immediately upon creation. They always physically exist.

- **Wrong:** "Variant A doesn't exist when Variant B is active."
- **Right:** "Variant A's memory exists, but its **logic is dead** and its **state is dormant**."

## 2. The "Mode" Lifecycle

Think of `variants` like **Modes** in an editor (e.g., _EditMode_ vs. _ViewMode_).

- **On Enter (Activate):** The logic "mounts." `sample` calls for this specific mode become active.
- **On Leave (Deactivate):**
  1.  **Logic Unmounts:** Subscriptions are severed. Events triggering logic inside this mode stop working.
  2.  **State Resets:** This is critical. All stores within that mode are effectively reset to their `default` values.

## 3. How to Design Your Tests

Since this is a **Lifecycle/Reset** mechanism, your tests should target these specific behaviors:

- **Test the "Reset on Re-entry":**
  - _Action:_ Activate Mode A -> Change state in A -> Switch to Mode B -> Switch back to Mode A.
  - _Expectation:_ Mode A should be back to its **default state**, not the changed state. It does not "remember" the previous session.
- **Test the "Zombie Logic":**
  - _Action:_ Activate Mode A -> Switch to Mode B -> Fire an Event belonging to Mode A.
  - _Expectation:_ **Nothing should happen.** The logic for Mode A should be completely detached. If Mode A responds while Mode B is active, that is a bug (memory leak or zombie subscription).
- **Test the "Ghost Memory":**
  - _Action:_ While in Mode B, inspect the memory slots of Mode A (via the accessor).
  - _Expectation:_ The slots are physically there (not undefined), but they should hold default/empty values.
