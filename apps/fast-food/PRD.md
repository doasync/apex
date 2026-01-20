# Product Requirements Document (PRD)

**Project Name:** Fast-Food Demo App (Core Experimental Research)
**Version:** 3.2
**Status:** Implemented (Multi-Instance Refactoring, Performance Optimized, E2E Tested)
**Last Updated:** 2026-01-20

---

## 1. Executive Summary & Technical Motivation

### 1.1. Goal

The primary goal is to re-implement the classic `food-order` demo using the new `@effector-model/core-experimental` API. This project serves as a research ground to demonstrate how the new **Model + Facets** architecture solves complex UI/UX challenges, including multi-instance application states and reliable runtime guardrails.

### 1.2. The Problem (Legacy `food-order`)

The original `food-order` app demonstrated basic list management but struggled with:

1.  **Polymorphism:** Handling different product types (Pizzas, Drinks, Cocktails, Sauces, Coffee) in a single cart required complex conditional logic or unified "mega-types".
2.  **Complex State Transitions:** Implementing "Soft Delete" (where a product stays in the list but changes state/controls) required managing auxiliary state flags and complex view logic.
3.  **Deep Updates:** Modifying a nested property (like an ingredient in a cart product) required traversing the entire store tree (`ordersList -> dishes -> additives`).

### 1.3. The Solution (New `models-research`)

The new architecture addresses these edge cases:

1.  **Union Models:** The Cart can hold a heterogeneous list of domain-specific models (`Pizza | Drink | Coffee | Burger | Twister | Bucket | Snack | Cocktail | Sauce`), each exposing only the relevant capabilities.
2.  **Facets (Composition):** Shared behaviors like `ProductTrait` (Metadata, Cost, Quantity) are encapsulated in reusable Facets, decoupled from the specific domain entity.
3.  **State Machines:** The "Soft Delete" logic is internalized within the `Restore` facet, simplifying the View to just reacting to `$isDeleted`.
4.  **Multi-App Isolation:** Using `@withease/factories` to allow multiple independent instances of the application to run side-by-side with isolated Effector stores.

---

## 2. Architecture Overview

The app is built around the concept of **Composable Domain Models**.

We define a **Product Trait** (Facet) that includes the core business capabilities: `Metadata`, `Cost`, `Quantity`, and `Restore`. Specific domain entities (Pizza, Coffee, etc.) implement this trait and add their own specific facets.

```mermaid
classDiagram
    class AppInstance {
        <<Factory>>
        +appModel
        +cartModel
        +navigation
    }

    class Cart {
        +List~AnyProduct~ items
        +number total
        +checkout()
    }

    class ProductTrait {
        <<Facet>>
        +Metadata (Name, Desc, Image)
        +Cost (Price)
        +Quantity (Amount, Total)
        +Restore (Soft Delete)
    }
    class AnyProduct {
        <<Union>>
        Pizza
        Burger
        Twister
        Drink
        Cocktail
        Coffee
        Bucket
        Snack
        Sauce
    }

    class Pizza {
        +ProductTrait
        +Size
        +Dough
        +Ingredients (Add/Remove)
    }

    class Burger {
        +ProductTrait
        +Ingredients (Add/Remove)
    }

    class Twister {
        +ProductTrait
        +Ingredients (Add/Remove)
    }

    class Drink {
        +ProductTrait
        +Size (Volume)
    }

    class Cocktail {
        +ProductTrait
        +Ingredients (Decorations)
    }

    class Coffee {
        +ProductTrait
        +Size
        +Additions
    }

    class Bucket {
        +ProductTrait
        +Size
    }

    class Snack {
        +ProductTrait
        +Size
    }

    class Sauce {
        +ProductTrait
    }

    AppInstance --> Cart
    Cart --> Pizza
    Cart --> Burger
    Cart --> Twister
    Cart --> Drink
    Cart --> Cocktail
    Cart --> Coffee
    Cart --> Bucket
    Cart --> Snack
    Cart --> Sauce

    Pizza ..|> ProductTrait
    Burger ..|> ProductTrait
    Twister ..|> ProductTrait
    Drink ..|> ProductTrait
    Cocktail ..|> ProductTrait
    Coffee ..|> ProductTrait
    Bucket ..|> ProductTrait
    Snack ..|> ProductTrait
    Sauce ..|> ProductTrait
```

### 2.1 Technical Implementation Details

- **Factory Pattern:** The entire application logic is wrapped in `createFactory` from `@withease/factories` to support multi-app instantiation. All core models (`App`, `Cart`) are now factory-based.
- **Context Injection:** App instances are provided via `AppProvider` (React Context) to the view layer. Components use the `useApp()` hook to access isolated model instances, events, and stores.
- **Optimized Computations:** Price calculations and state derivations use standard Effector `combine` and `map` on raw stores where possible, avoiding unnecessary `.getState()` calls in reactive chains for better performance.
- **Runtime Guardrails:**
  - `useLens` hook includes development-only checks to prevent passing non-Lens objects.
  - Test suite interceptors fail tests on `console.error` or `console.warn` to catch React Hook violations.

### 2.2. Data Dictionary (Section 2B Audit)

All product models share a base structure via the `ProductTrait` facet, supplemented by product-specific fields.

#### 2.2.1. Base Product Fields (`ProductTrait`)

**Static Data (JSON):**

- `name`: Product name.
- `description`: Marketing description.
- `composition`: Technical list of ingredients.
- `nutritionalInfo`: Object containing `calories` (kcal) and `weight` (g).
- `basePrice`: The starting price (includes `defaultSize` configuration).
- `image`: _(Dynamic)_ URL is generated at runtime via `picsum.photos` using the product name as a seed to ensure visual consistency without bloating static data.

**Runtime State (Model):**

- `price`: The final calculated price: $(\text{Base} + \sum \text{Modifiers}) \times \text{Quantity}$.
- `quantity`: Number of items in cart (default 1).
- `isDeleted`: Soft-delete flag for the Restore pattern.
- `instances`: Ordered items are snapshotted to `$instances` for persistence on congrats screen.

#### 2.2.2. Product-Specific Fields & Facets

- **Pizza**:
  - `sizes`: Array of `SizeOption` (id, label, price).
  - `doughs`: Array of dough options (id, label).
  - `extraIngredients`: Array of `IngredientOption` (id, name, price).
  - `defaultIngredients`: Array of removable defaults (id, name).
- **Burger / Twister**:
  - `extraIngredients`: Array of `IngredientOption`.
  - `defaultIngredients`: Array of removable defaults.
- **Coffee**:
  - `sizes`: Array of `SizeOption`.
  - `additions`: Array of `IngredientOption`.
- **Cocktail**:
  - `decorations`: Array of `IngredientOption`.
- **Drink / Bucket / Snack**:
  - `sizes`: Array of `SizeOption`.
- **Sauce**:
  - No additional facets.

### 2.3. Domain Logic & Constraints (Section 2A/2C Audit)

- **Price Calculation**:
  - Prices are strictly additive: $\text{Price} = (\text{Base} + \sum \text{Modifiers}) \times \text{Quantity}$.
  - **Base Price Definition**: The `basePrice` in static data corresponds to the price of the product with its `defaultSize` (where Size Modifier = 0).
  - **Pizza**: Base + Size Modifier + Extras. Pizza price calculation must immediately account for `basePrice` + `defaultSize` modifier upon initialization. (Note: Dough selection does not affect price).
  - **Coffee**: Base + Size Modifier + Additions.
  - **Drink/Bucket/Snack**: Base + Size Modifier.
  - **Burger/Twister/Cocktail**: Base + Extras/Decorations.
- **Validation Rules (Data-Driven)**:
  - **Mandatory Selection**: Products with `sizes` (Pizza, Coffee, Drink, Bucket, Snack) MUST have a `defaultSize` key in their JSON definition.
  - **Dough Selection**: Pizza MUST have a `defaultDough` key in its JSON definition.
    - **Ingredient Integrity**: `defaultIngredients` are purely descriptive for "removal" logic; they never contain a `price` field, ensuring removal never reduces the total cost.
    - **Error Handling**: The UI handles missing JSON data (sizes/doughs) by displaying red error chips instead of crashing.

  ***

## 3. User Personas & Flow

**User:** A hungry customer wanting to customize and order food quickly via mobile.

**Core User Flow:**

1.  **Multi-Instance Entry:** Launch multiple virtual "phones" within the same browser tab.
2.  **Select Restaurant:** Choose a context (Restaurant A vs B).
3.  **Browse Menu:** Scroll through categories with sticky navigation.
4.  **Customize Product:** Select size, dough, and modify ingredients.
5.  **Add to Cart:** Confirm configuration.
6.  **Manage Cart:** Adjust quantities, soft-delete items, or restore them.
7.  **Checkout:** Submit order.

---

## 4. Screen Specifications

### 4.-1. Screen: Dashboard (Shell)

- **Multi-App Container:** A horizontal/vertical flex container allowing side-by-side comparison of different app states.
- **Add Button:** FAB at the bottom-right to spawn new independent app instances.

### 4.0. Screen: Restaurant Selection (Entry)

- **Header:** "Выберите ресторан" (Select Restaurant)
- **List:** Cards with Image, Name, Address, Rating, and Time.
- **Visuals:** High-quality imagery (via `picsum.photos`). Parallax-style hover effects.
- **Action:** Clicking a card navigates to the **Menu List**.
- **Data Note:** Each restaurant has its own isolated set of Products and Categories.

### 4.1. Screen: Menu List (Home)

- **Sticky Navigation:**
  - Unified header container combining the "Menu" title, Restaurant Name dropdown, and Category Tabs.
  - **Category Switching:** Tabs use `scrollTo` logic with precise offset calculation to account for combined sticky header height.
  - **Header Layout:**
    - Left: "Меню" title + Back button (←).
    - Center: Restaurant Name (Clickable Dropdown).
    - Right: Empty spacer for alignment.
  - **Scroll-spy:** Active tab updates automatically as user scrolls. Logic accounts for the combined sticky header height to prevent obscuring content.
- **Product List:**
  - Grouped by Category.
  - **Card:**
    - **Visual:** High-resolution square image.
    - **Info:** Name, static description (default ingredients).
      - **Price:** Left-aligned "от [Min Price] ₽" chip.
    - **Global Cart Action:**
      - **Position:** Fixed at the bottom-center of the screen.
      - **Visual:** Main Button showing total price. Only appears when `totalPrice > 0`.
      - **Action:** Opens **Cart Screen** (if one restaurant) or **Global Cart Screen** (if multiple).

### 4.2. Screen: Product Detail (Configurator)

- **Navigation:** Translucent Close button (Top Left).
- **Visuals:**
  - Edge-to-edge Product Image (Top).
  - **"Состав" (Ingredients) FAB:** Secondary floating button over the image (Bottom Right). Changes label to "Настроить состав" if customizable ingredients are present.
- **Controls:**
  - **Selectors:** Dynamic based on Product Type.
    - _Pizza:_ Size ("25", "30", "35" cm), Dough ("Traditional", "Thin").
    - _Coffee:_ Size ("S", "M", "L"), Additions (Sugar, Syrups, Milk, Cinnamon).
    - _Cocktail:_ Decorations (Cream, Toppings, Marshmallow, etc.).
    - _Bucket / Snack:_ Sizes (S, M, L) or Count (6, 9, 25, etc.).
    - _Burger / Twister:_ Extra Ingredients (Bacon, Cheese, Jalapeno).
    - _Drink:_ Volume (0.3, 0.4, 0.5, 0.8 L).
- **Primary Action (Sticky Footer):**
  - **Button:** Main Button showing "+ [Total Price] ₽" or "Готово" if editing.
  - **Logic:** Adds configured item to Cart -> Returns to Menu.

### 4.3. Screen: Ingredients Customization ("Состав")

- **Navigation:** Close button (Top Left).
- **Header:** Product Name + Current Config.
- **Section 1: "Добавить по вкусу" (Extras)**
  - **Layout:** Grid of **Liquid Glass Cards**.
  - **Visuals:** `backdrop-blur-md`, static border layout (no layout shift/wiggle), SVG Checkmark.
  - **Interaction:** Toggle (Select/Deselect). Adds to price.
- **Section 2: "Убрать ингредиенты" (Defaults)**
  - **Layout:** Wrapped list of chips.
  - **Item:** Name + "X" SVG icon.
  - **Interaction:** Toggle.
    - _Default:_ Normal text.
    - _Removed:_ Strikethrough text (Crossed out).
- **Section 3: Product Metadata**
  - **Content:** Nutritional info (Energy, Weight), Description.
- **Footer:** Main Button with "Готово" or total price.

### 4.4. Screen: Cart ("Корзина")

- **Header:** Back Button (Left), Trash Icon (Right) for Clear All.
- **Multi-Restaurant Support:** Cart displays items grouped by restaurant. Supports restaurant-specific checkout which clears items for the checked-out restaurant while preserving items from other restaurants.
- **Empty State:** Centered vertically (1/3 height) with icon (🕸️) and text ("Ваша корзина пуста.").
- **List:**
  - **Item Card:**
    - **Info:** Name, Config, Modifications.
    - **Price:** Total for this line item.
    - **Edit Button:** "Изменить" (Change) -> Opens **Product Detail**.
      - **Quantity Controls:** [ - ] [ Count ] [ + ]. Buttons are disabled during the `isCheckout` (success) state.
    - **Footer:** "Оформить за [Total] ₽" (Checkout) button. Hidden if the cart only contains soft-deleted items.

### 4.5. Screen: Checkout / Success (Congrats)

- **Flow:**
  1.  User clicks "Checkout" in Cart.
  2.  **Processing:** Cart items for the active restaurant are snapshotted to a separate **Receipt Model** and removed from the active **Cart**.
  3.  **Success State:**
      - **Visuals:** Large Congrats Emoji/Illustration (e.g., 🎉).
      - **Message:** "Заказ оформлен!" (Order placed!).
      - **Order Summary Card:**
        - **Visuals:** Modern receipt-style card with white background, shadow, and dashed separators. Parent container uses `bg-gray-50`.
        - **Content:** "ЧЕК" header with date.
        - **List:** Scrollable list of items (using `ReceiptItem`). Supports polymorphic rendering via `Match` component.
        - **Footer:** "ИТОГО" row with bold price in rubles.
      - **Action:** Main button "В меню" (Return to Restaurants screen).

### 4.6. Screen: Global Cart

- **Purpose:** Provide a bird's-eye view of all active carts across different restaurants.
- **Header:** "Корзина" (Cart) with Back button (←) returning to **Restaurants Selection**.
- **Content:**
  - **Stats Card:** Displays total price and total number of items across all restaurants.
  - **Restaurant List:** Cards for each restaurant containing items.
    - **Visual:** Restaurant name, item count, and subtotal.
    - **Action:** Clicking a card opens the restaurant-specific **Cart Screen**.

---

## 5. Detailed Business Logic & Edge Cases

### 5.1. Price Calculation Algorithm

The price is dynamic and depends on the specific item type:
$$ \text{Price} = (\text{Base} + \text{SizeMod} + \text{DoughMod} + \sum \text{Extras} + \sum \text{Additions} + \sum \text{Decorations}) \times \text{Quantity} $$

- **Constraint:** Removing default ingredients (Section 2) does _not_ decrease the price.
- **Constraint:** Changing Size/Dough updates the Base Price immediately.
- **Constraint:** Multiple app instances must NOT share cart state or navigation history.
- **Multi-Restaurant Cart Isolation**: The cart shows carts from multiple restaurants, but Checkout button ("Перейти") redirects to a corresponding cart.

### 5.2. Soft Delete & Restoration (The "Restore" Facet)

This is a critical UX pattern to prevent accidental data loss.

1.  **Trigger:** User clicks "Minus" when Quantity is 1.
2.  **State Transition:** Item enters `SoftDeleted` state.
3.  **UI Updates:**
    - Item Opacity: Soft-deleted items must show `opacity-50` and `grayscale`.
    - Secondary Button: "Удалить" (Hard Delete).
    - Restoration Button: "Вернуть" (Restore).
4.  **Restoration:** Clicking "Restore" -> Item returns to `Active` state (Quantity 1, Normal Opacity, resets quantity/state).
5.  **Hard Delete:** Clicking "Delete" -> Item is removed from the list permanently.
6.  **Guards**: Soft-deleted items ignore `increment`/`decrement` events. The `restore` event resets the `$isDeleted` flag and ensures quantity is at least 1.

### 5.3. Configuration Persistence

- **Editing Flow**: When editing a cart item, the system tracks `returnTo` state. Saving changes updates the existing item in-place (via `editId`) and redirects back to the cart.
- **Draft Pattern**: All product configurations (new or edit) are handled via a singleton `draft` instance within the `draftModel`. Committing the draft (Add to Cart) transfers its state to the main `cartModel`.

- **Initialization**: When clicking "Edit" in Cart, the Product Detail screen must initialize with the _specific_ configuration of that cart item, not the default values.
- **Saving:** Clicking "Save" in Product Detail updates the _existing_ cart item (mutation), rather than adding a new one.
- **Cross-Screen Navigation**: Cart state must survive navigation between different screens within the app instance.

### 5.4 Navigation Logic

- **Scroll Spy:** Handles variable section heights. Active tab switches when the section header reaches the bottom of the sticky navigation bar.
- **State-Based Routing:** Navigation is managed via a central `$params` store containing:
  - `restaurantId`: Current active restaurant.
  - `returnToRestaurantId`: Restaurant to return to from the cart.
  - `mode`: View mode for products (`preview` | `ingredients`).
  - `draftId`: Identifier for the product draft being configured.
  - `editId`: ID of the cart item being edited.
  - `returnTo`: Return destination screen name after completing an action.
- **Flows:**
  - Restaurants -> Menu -> Product -> Menu.
  - Menu -> Product -> Cart -> Menu.
  - Cart -> Checkout -> Success (Congrats) -> Restaurants.
  - Global Cart -> Cart/Product.

### 5.5. Receipt Snapshot Logic

To ensure the integrity of the order history, the checkout process involves a snapshot mechanism:

1.  **Trigger:** User confirms checkout.
2.  **Snapshot:** Ordered items are snapshotted to a separate `$instances` store to remain viewable on the success screen after the cart is cleared.
3.  **Isolation:** This decoupling ensures that subsequent changes to the Cart (or clearing it) do not affect the displayed Receipt on the Success screen.
4.  **Display:** The Receipt view consumes data solely from the `Receipt` model, not the active `Cart`.

## 5.6. Runtime Validation & Reliability

- **Strict Type Safety:** Facet stores (e.g., `$options` in `sizeFacet` and `doughFacet`) use explicit domain types (e.g., `SizeOption[]`) instead of `any[]` to ensure build-time correctness and reliable rendering.
- **Unit Safety:** Lenses and Effector Stores are strictly differentiated. `useLens` handles the conversion of Lenses to Stores with optional fallbacks.
- **Developer Experience:**
  - `useLens` emits console errors in non-production environments when receiving non-Lens/non-Store objects.
  - `select()` source must be a Lens; otherwise, it throws a runtime error.
  - Model definitions use clean signatures (e.g., removing unused `input` or `facets` parameters) to minimize boilerplate and improve readability.
- **CI/CD Health Checks:**
  - **Linting:** Automated `eslint` enforcement including `no-explicit-any` overrides for critical helper functions.
  - **Size Limits:** Enforced bundle size constraints to maintain performance.
- **UI Reliability:**
  - **Smoke Testing:** Automated verification that the application loads without console errors or unhandled exceptions.
  - **E2E Testing:** Critical paths (Selection -> Customize -> Add to Cart -> Checkout -> Receipt) are verified using Playwright, including console error interception during test execution.
- **Strict Hook Rules:** Components must be extracted when mapping over models to avoid hook violations.
- **Test Coverage:** Critical paths are covered by smoke tests and Playwright E2E tests, including cross-restaurant cart behavior.
- **Zero-Tolerance Runtime Errors**: Tests and E2E runs fail immediately on any `console.error` or `console.warn`.
- **Performance Benchmarks**:
  - **Hydration**: Application must support a 1s hydration buffer before interaction.
  - **Performance**: E2E tests enforce a 15s timeout for state propagation (though immediate response is expected).

### 5.7. Performance Optimization: Reactive Chains

- **Direct Store Access:** Price calculations in models (e.g., `pizzaModel`) avoid using `.getState()` on input stores inside `combine` functions. Instead, they operate directly on store values within the reactive chain to ensure efficient updates and prevent unnecessary re-computations or stale state issues.
- **Polymorphic Data Handling:** Model logic robustly handles both Array and Object formats for input configuration (like sizes or extra ingredients) to ensure compatibility with various data sources.

---

## 6. Visual Guidelines

- **Frame:** Fixed `472px` x `900px` device simulation.
  - **Border:** Customizable color (Default: `#9f9d9c`) and thickness (`8px`).
  - **Shadow:** Realistic `shadow-2xl`.
- **Primary Color:** Orange (`#ff6900`) - default, can be overridden by restaurant theme. (Note: `MainButton` uses `#70a423` as internal fallback).
- **Background:** Unified White (`#ffffff`) across all screens.
- **Typography:** Clean, sans-serif (Inter/System), bold headers.
- **Icons:** High-quality SVGs (Heroicons style).
- **Images:** High-resolution, consistent seeding via `picsum.photos`.
