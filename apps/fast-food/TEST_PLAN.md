# Test Plan: Fast-Food Demo App

**Status:** Draft
**Based on:** `PRD.md` (v3.2)
**Goal:** Comprehensive verification of the `@effector-model/core-experimental` implementation.

---

## Suite A: User Flows & Happy Paths

_Focus: End-to-end user journeys and core feature navigation._

### A01. Critical Path: Complete Order Flow

1.  **Start:** User launches the app (Restaurant Selection).
2.  **Select Restaurant:** User clicks on a restaurant card.
3.  **Browse:** User navigates to the "Pizza" category.
4.  **Customize:** User opens a Pizza product, changes Size to "35cm", selects "Thin" dough, adds "Cheese" extra.
5.  **Add to Cart:** User clicks "Add to Cart".
6.  **Verify:** Global Cart Button appears with correct total.
7.  **Checkout:** User opens Cart, reviews item, clicks "Checkout".
8.  **Success:** User sees Success/Congrats screen with the correct Receipt.
9.  **Return:** User clicks "Back to Menu" and lands on the Restaurant Selection screen.

### A02. Navigation & Menu Interaction

1.  **Sticky Header:** User scrolls down the menu; verifies the category tabs stick to the top.
2.  **Scroll Spy:** User scrolls deep into "Drinks"; verifies the "Drinks" tab becomes active automatically.
3.  **Tab Click:** User clicks "Burgers" tab; verifies the page scrolls to the Burgers section.
4.  **Back Navigation:** User navigates Restaurant -> Menu -> Product -> Back; verifies return to Menu (preserving scroll position if possible).

### A03. Multi-Instance Isolation (Factory Pattern)

1.  **Spawn:** User clicks "Add" FAB to create a second app instance side-by-side.
2.  **Diverge:** User selects Restaurant A in Instance 1 and Restaurant B in Instance 2.
3.  **Cart Isolation:** User adds item to Cart in Instance 1.
4.  **Verify:** Verify Cart in Instance 2 remains empty.
5.  **Navigation Isolation:** Navigate to Product Details in Instance 1; Instance 2 remains on Restaurant List.

### A04. Edit Cart Item Flow

1.  **Setup:** Add a product to cart.
2.  **Action:** Open Cart, click "Edit" on the item.
3.  **Modify:** Change configuration (e.g., change size).
4.  **Save:** Click "Save" (or "Done").
5.  **Verify:** User is returned to Cart; Item displays updated configuration and price.

---

## Suite B: Business Logic & Edge Cases

_Focus: Pricing algorithms, constraints, and complex state logic._

### B01. Price Calculation: Pizza

1.  **Base:** Open Pizza (Base Price). Verify displayed price matches Base + Default Size modifier.
2.  **Size:** Change Size. Verify price updates immediately.
3.  **Extras:** Add Extra Ingredient. Verify price increases by ingredient cost.
4.  **Removals:** Remove a Default Ingredient. Verify price **does not** decrease.
5.  **Formula:** Assert `Price = (Base + SizeMod + Extras) * Quantity`.

### B02. Price Calculation: Coffee/Drinks

1.  **Base:** Open Coffee.
2.  **Modifiers:** Add "Syrup" (Addition). Verify price increases.
3.  **Quantity:** Increase quantity to 3. Verify total price is `Unit Price * 3`.

### B03. Soft Delete & Restore Pattern

1.  **Trigger:** In Cart, decrease item quantity from 1 to 0 (or click minus at 1).
2.  **State:** Verify item enters `SoftDeleted` state (grayed out).
3.  **Actions:** Verify "Restore" and "Delete" buttons appear.
4.  **Restore:** Click "Restore". Verify item returns to Active state (Quantity 1).
5.  **Hard Delete:** Soft delete again, then click "Delete". Verify item is removed from list.
6.  **Checkout Guard:** Verify "Checkout" button is hidden or disabled if **all** items are soft-deleted.

### B04. Multi-Restaurant Cart Logic

1.  **Setup:** Add Item X from Restaurant A. Navigate back. Select Restaurant B. Add Item Y.
2.  **View:** Open Global Cart. Verify both Restaurant A (Item X) and Restaurant B (Item Y) are listed.
3.  **Context:** Click "Go to Cart" for Restaurant A.
4.  **Verify:** Cart screen shows only Item X.
5.  **Checkout:** Checkout Restaurant A.
6.  **Persistence:** Verify Item Y (Restaurant B) remains in Global Cart/State.

### B05. Validation & Error Handling

1.  **Missing Data:** Mock product data with missing `sizes` for a Pizza.
2.  **Behavior:** Verify UI displays error chip/fallback instead of crashing.
3.  **Mandatory Fields:** Verify logic handles missing `defaultSize` gracefully (if applicable, or fails safely).

---

## Suite C: UI & Visual Specifications

_Focus: CSS states, visibility, and layout fidelity._

### C01. Global Cart Button Visibility

1.  **Empty:** Ensure Global Cart Button is **hidden** when cart is empty.
2.  **Active:** Add item. Ensure Button slides in/appears fixed at bottom.
3.  **Zero Price:** (Edge case) If a product could be free, does it appear? (Assume >0 required).

### C02. Visual States of Ingredients

1.  **Customization Screen:** Open "Ingredients" (Configurator).
2.  **Extras:** Select an extra. Verify visual selection state (Border/Checkmark/Liquid Glass effect).
3.  **Defaults:** Click to remove a default ingredient. Verify text becomes **strikethrough** (crossed out).

### C03. Soft Delete Styling

1.  **Action:** Soft delete an item in cart.
2.  **Verify:** Assert CSS `opacity` is ~0.5.
3.  **Verify:** Assert CSS `filter` contains `grayscale`.

### C04. Success Screen Receipt

1.  **Visuals:** Verify "Receipt" card has dashed separator lines.
2.  **Typography:** Verify "TOTAL" row is bold.
3.  **Layout:** Verify the list is scrollable if many items are added.

### C05. Empty States

1.  **Cart:** Open Cart with no items. Verify "Empty Cart" icon and text are vertically centered.

---

## Suite D: Data Integrity & State Management

_Focus: Persistence, snapshots, and model isolation._

### D01. Configuration Persistence (Draft vs. Cart)

1.  **Scenario:** User customizes a Pizza (Size L, Extra Cheese) but does **not** add to cart.
2.  **Navigate:** User goes back to Menu, then re-opens the **same** Pizza.
3.  **Expectation:** Configuration resets to default (Draft is transient per session or resets on entry - verify PRD behavior: PRD implies new draft on entry).
4.  **Scenario:** User Adds to Cart. Opens "Edit".
5.  **Expectation:** Configuration matches the Cart Item (Size L, Extra Cheese), **not** the default.

### D02. Receipt Snapshot Integrity

1.  **Action:** Complete checkout.
2.  **Snapshot:** Verify Success Screen shows the ordered items.
3.  **Mutate:** Navigate back to Menu (Cart is now empty).
4.  **Verify:** Success Screen (if reachable via history/state) still shows the _original_ receipt, unaffected by the empty cart.

### D03. Browser Navigation & History

1.  **Flow:** Menu -> Product -> Ingredients.
2.  **Action:** Click Browser Back button.
3.  **Expectation:** User returns to **Product** screen (not Menu).
4.  **Action:** Click Browser Back again.
5.  **Expectation:** User returns to **Menu** (preserving category scroll position).

### D04. Data Type Safety (Runtime)

1.  **Input:** Pass invalid data type to a `useLens` hook (if possible in e2e via component props injection or unit test).
2.  **Expectation:** Verify console.error is thrown (as per PRD "Zero-Tolerance Runtime Errors").
