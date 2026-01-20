# Pending Data-TestIDs

This list defines the standardized `data-testid` attributes required to support the Test Traceability Matrix. These IDs should be implemented in the codebase to ensure robust, resilient E2E testing.

## 1. App Shell & Navigation

| Element                | Recommended TestID                  | Context              |
| :--------------------- | :---------------------------------- | :------------------- |
| Add Instance FAB       | `shell-add-instance-button`         | Dashboard            |
| App Instance Container | `shell-instance-container-${index}` | Dashboard            |
| Global Cart Button     | `menu-global-cart-button`           | Menu (Sticky Footer) |

## 2. Restaurant Selection

| Element         | Recommended TestID                     | Context         |
| :-------------- | :------------------------------------- | :-------------- |
| Restaurant Card | `restaurant-list-item-${restaurantId}` | Restaurant List |

## 3. Menu Screen

| Element                 | Recommended TestID                   | Context       |
| :---------------------- | :----------------------------------- | :------------ |
| Category Tab            | `menu-category-tab-${categoryId}`    | Sticky Header |
| Category Section Header | `menu-category-header-${categoryId}` | Product List  |
| Product Card            | `menu-product-card-${productId}`     | Product List  |
| Product Price Chip      | `menu-product-price-${productId}`    | Product Card  |

## 4. Product Detail Screen

| Element                | Recommended TestID                 | Context       |
| :--------------------- | :--------------------------------- | :------------ |
| Close Button           | `product-detail-close`             | Modal Header  |
| Product Image          | `product-detail-image`             | Hero          |
| Ingredients Toggle FAB | `product-detail-ingredients-fab`   | Hero Overlay  |
| Size Option            | `selector-size-option-${sizeId}`   | Configurator  |
| Dough Option           | `selector-dough-option-${doughId}` | Configurator  |
| Add to Cart Button     | `product-detail-add-button`        | Sticky Footer |

## 5. Ingredients Customization

| Element                 | Recommended TestID                         | Context       |
| :---------------------- | :----------------------------------------- | :------------ |
| Extra Ingredient Card   | `ingredients-extra-item-${ingredientId}`   | Extras Grid   |
| Default Ingredient Chip | `ingredients-default-item-${ingredientId}` | Defaults List |
| Done Button             | `ingredients-done-button`                  | Footer        |

## 6. Cart Screen

| Element               | Recommended TestID              | Context           |
| :-------------------- | :------------------------------ | :---------------- |
| Cart Screen Container | `cart-screen`                   | Page              |
| Cart Item Container   | `cart-item-${itemId}`           | List              |
| Edit Item Button      | `cart-item-edit-${itemId}`      | Item Actions      |
| Quantity Increment    | `cart-item-increment-${itemId}` | Item Actions      |
| Quantity Decrement    | `cart-item-decrement-${itemId}` | Item Actions      |
| Restore Button        | `cart-item-restore-${itemId}`   | Soft Delete State |
| Hard Delete Button    | `cart-item-delete-${itemId}`    | Soft Delete State |
| Checkout Button       | `cart-checkout-button`          | Footer            |

## 7. Success/Receipt Screen

| Element                | Recommended TestID    | Context       |
| :--------------------- | :-------------------- | :------------ |
| Success Message        | `success-message`     | Header        |
| Receipt List Container | `receipt-list`        | Order Summary |
| Receipt Total Price    | `receipt-total-price` | Order Summary |
| Back to Menu Button    | `success-back-button` | Footer        |
