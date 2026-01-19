/**
 * Order Processing Utility
 * Handles order validation, pricing calculation, and status updates
 *
 * Refactored for clarity: extracted single-responsibility functions
 */

// ============================================================================
// Constants
// ============================================================================

const TAX_RATES = {
  US: 0.08,
  CA: 0.13,
  UK: 0.20,
  EU: 0.19,
  DEFAULT: 0.10
};

const REGIONS_THAT_TAX_SHIPPING = ['US', 'CA'];

const DISCOUNT_CODES = {
  SAVE10: { type: 'percentage', value: 10 },
  SAVE20: { type: 'percentage', value: 20 },
  FLAT50: { type: 'fixed', value: 50 },
  FLAT100: { type: 'fixed', value: 100 },
  FREESHIP: { type: 'shipping', value: 0 }
};

const SHIPPING_RATES = {
  standard: { base: 5.99, perItem: 0.50, freeThreshold: 50 },
  express: { base: 12.99, perItem: 1.00, freeThreshold: 100 },
  overnight: { base: 24.99, perItem: 2.00, freeThreshold: null }
};

const LOYALTY_TIER_MULTIPLIERS = {
  gold: 1.5,
  platinum: 2,
  default: 1
};

const CATEGORY_BONUS_RATES = {
  electronics: 0.1,
  clothing: 0.05
};

const WEIGHT_SURCHARGE_THRESHOLD = 10;
const WEIGHT_SURCHARGE_PER_UNIT = 0.5;
const MAX_ITEM_QUANTITY = 100;
const POINTS_PER_DOLLAR = 100;

// ============================================================================
// Validation Functions
// ============================================================================

function validateOrder(order) {
  if (!order) {
    return 'Order is required';
  }
  if (!order.items || order.items.length === 0) {
    return 'Order must have at least one item';
  }
  if (!order.shippingAddress) {
    return 'Shipping address is required';
  }
  const { street, city, country } = order.shippingAddress;
  if (!street || !city || !country) {
    return 'Incomplete shipping address';
  }
  return null;
}

function validateUser(user) {
  if (!user) {
    return 'User is required';
  }
  if (!user.id) {
    return 'User ID is required';
  }
  if (!user.email || !user.email.includes('@')) {
    return 'Valid user email is required';
  }
  return null;
}

function validateItem(item, index) {
  const itemNum = index + 1;
  if (!item.productId) {
    return `Item ${itemNum}: Product ID is required`;
  }
  if (!item.quantity || item.quantity < 1) {
    return `Item ${itemNum}: Quantity must be at least 1`;
  }
  if (item.quantity > MAX_ITEM_QUANTITY) {
    return `Item ${itemNum}: Quantity cannot exceed ${MAX_ITEM_QUANTITY}`;
  }
  return null;
}

// ============================================================================
// Inventory Functions
// ============================================================================

function findInventoryItem(inventory, productId) {
  return inventory.find(inv => inv.productId === productId) || null;
}

function checkInventory(item, index, inventory, allowPartial) {
  const itemNum = index + 1;
  const inventoryItem = findInventoryItem(inventory, item.productId);

  if (!inventoryItem) {
    return { error: `Item ${itemNum}: Product not found in inventory` };
  }

  if (inventoryItem.quantity < item.quantity) {
    if (allowPartial) {
      return {
        warning: `Item ${itemNum}: Only ${inventoryItem.quantity} available, adjusted quantity`,
        adjustedQuantity: inventoryItem.quantity,
        inventoryItem
      };
    }
    return {
      error: `Item ${itemNum}: Insufficient inventory (requested: ${item.quantity}, available: ${inventoryItem.quantity})`
    };
  }

  return { inventoryItem };
}

// ============================================================================
// Discount Functions
// ============================================================================

function applyItemDiscount(baseTotal, discount) {
  if (!discount || !discount.value || discount.value <= 0) {
    return baseTotal;
  }

  if (discount.type === 'percentage' && discount.value <= 100) {
    return baseTotal * (1 - discount.value / 100);
  }

  if (discount.type === 'fixed') {
    return Math.max(0, baseTotal - discount.value);
  }

  return baseTotal;
}

function applyOrderDiscount(discountCode, subtotal) {
  if (!discountCode) {
    return { discountAmount: 0, appliedDiscount: null, warning: null };
  }

  const discount = DISCOUNT_CODES[discountCode.toUpperCase()];

  if (!discount) {
    return {
      discountAmount: 0,
      appliedDiscount: null,
      warning: `Invalid discount code: ${discountCode}`
    };
  }

  if (discount.type === 'percentage') {
    const amount = subtotal * (discount.value / 100);
    return {
      discountAmount: amount,
      appliedDiscount: { code: discountCode, type: 'percentage', value: discount.value, amount }
    };
  }

  if (discount.type === 'fixed') {
    if (discount.value > subtotal) {
      return {
        discountAmount: 0,
        appliedDiscount: null,
        warning: `Discount code ${discountCode} requires minimum purchase of $${discount.value}`
      };
    }
    return {
      discountAmount: discount.value,
      appliedDiscount: { code: discountCode, type: 'fixed', value: discount.value, amount: discount.value }
    };
  }

  if (discount.type === 'shipping') {
    return {
      discountAmount: 0,
      appliedDiscount: { code: discountCode, type: 'shipping', value: 'free' }
    };
  }

  return { discountAmount: 0, appliedDiscount: null };
}

// ============================================================================
// Shipping Functions
// ============================================================================

function calculateShippingCost(shippingMethod, totalItems, totalWeight, discountedSubtotal, hasFreeShipping) {
  if (hasFreeShipping) {
    return { cost: 0, method: shippingMethod, warning: null };
  }

  let rate = SHIPPING_RATES[shippingMethod];
  let warning = null;

  if (!rate) {
    rate = SHIPPING_RATES.standard;
    warning = 'Invalid shipping method, defaulting to standard';
  }

  // Check if order qualifies for free shipping
  if (rate.freeThreshold && discountedSubtotal >= rate.freeThreshold) {
    return { cost: 0, method: shippingMethod, warning };
  }

  let cost = rate.base + (rate.perItem * totalItems);

  // Add weight surcharge for heavy orders
  if (totalWeight > WEIGHT_SURCHARGE_THRESHOLD) {
    cost += (totalWeight - WEIGHT_SURCHARGE_THRESHOLD) * WEIGHT_SURCHARGE_PER_UNIT;
  }

  return { cost, method: shippingMethod, warning };
}

// ============================================================================
// Tax Functions
// ============================================================================

function calculateTax(country, discountedSubtotal, shippingCost) {
  const normalizedCountry = country.toUpperCase();
  const taxRate = TAX_RATES[normalizedCountry] || TAX_RATES.DEFAULT;

  let taxableAmount = discountedSubtotal;
  if (REGIONS_THAT_TAX_SHIPPING.includes(normalizedCountry)) {
    taxableAmount += shippingCost;
  }

  return { rate: taxRate, amount: taxableAmount * taxRate };
}

// ============================================================================
// Loyalty Functions
// ============================================================================

function calculateLoyaltyPoints(user, discountedSubtotal, processedItems) {
  if (!user.loyaltyMember) {
    return 0;
  }

  const tierMultiplier = LOYALTY_TIER_MULTIPLIERS[user.loyaltyTier] || LOYALTY_TIER_MULTIPLIERS.default;
  let points = Math.floor(discountedSubtotal * tierMultiplier);

  // Add category bonus points
  const categoryBonus = processedItems.reduce((bonus, item) => {
    const bonusRate = CATEGORY_BONUS_RATES[item.category] || 0;
    return bonus + Math.floor(item.itemTotal * bonusRate);
  }, 0);

  return points + categoryBonus;
}

function calculatePointsRedemption(order, user, discountedSubtotal) {
  if (!order.redeemPoints || !user.loyaltyPoints || user.loyaltyPoints <= 0) {
    return { redemptionAmount: 0, newSubtotal: discountedSubtotal };
  }

  const maxRedemptionPoints = Math.min(
    user.loyaltyPoints,
    Math.floor(discountedSubtotal * POINTS_PER_DOLLAR)
  );

  const pointsToRedeem = order.redeemPoints === true
    ? maxRedemptionPoints
    : Math.min(order.redeemPoints, maxRedemptionPoints);

  let redemptionAmount = pointsToRedeem / POINTS_PER_DOLLAR;
  let newSubtotal = discountedSubtotal - redemptionAmount;

  // Ensure subtotal doesn't go negative
  if (newSubtotal < 0) {
    redemptionAmount += newSubtotal;
    newSubtotal = 0;
  }

  return { redemptionAmount, newSubtotal };
}

// ============================================================================
// Utility Functions
// ============================================================================

function roundCurrency(amount) {
  return Math.round(amount * 100) / 100;
}

function generateOrderId() {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substr(2, 9).toUpperCase();
  return `ORD-${timestamp}-${random}`;
}

// ============================================================================
// Item Processing
// ============================================================================

function processOrderItem(item, index, inventory, allowPartial) {
  const validationError = validateItem(item, index);
  if (validationError) {
    return { error: validationError };
  }

  let processedItem = { ...item };
  let warning = null;

  if (inventory) {
    const inventoryCheck = checkInventory(item, index, inventory, allowPartial);

    if (inventoryCheck.error) {
      return { error: inventoryCheck.error };
    }

    if (inventoryCheck.warning) {
      warning = inventoryCheck.warning;
      processedItem.quantity = inventoryCheck.adjustedQuantity;
      processedItem.adjustedQuantity = true;
    }

    const { inventoryItem } = inventoryCheck;
    processedItem.price = inventoryItem.price;
    processedItem.weight = inventoryItem.weight || 0;
    processedItem.name = inventoryItem.name;
  } else if (!item.price) {
    return { error: `Item ${index + 1}: Price is required when inventory is not provided` };
  }

  const baseTotal = processedItem.price * processedItem.quantity;
  const itemTotal = applyItemDiscount(baseTotal, item.discount);

  return {
    item: {
      ...processedItem,
      itemTotal
    },
    warning
  };
}

function processAllItems(items, inventory, allowPartial) {
  const results = { processedItems: [], errors: [], warnings: [], totals: { subtotal: 0, items: 0, weight: 0 } };

  items.forEach((item, index) => {
    const result = processOrderItem(item, index, inventory, allowPartial);

    if (result.error) {
      results.errors.push(result.error);
      return;
    }

    if (result.warning) {
      results.warnings.push(result.warning);
    }

    results.processedItems.push(result.item);
    results.totals.subtotal += result.item.itemTotal;
    results.totals.items += result.item.quantity;
    results.totals.weight += (result.item.weight || 0) * result.item.quantity;
  });

  return results;
}

// ============================================================================
// Main Entry Point
// ============================================================================

function processOrder(order, user, inventory, options = {}) {
  const result = { success: false, errors: [], warnings: [], order: null };

  // Validate inputs
  const orderError = validateOrder(order);
  if (orderError) {
    result.errors.push(orderError);
    return result;
  }

  const userError = validateUser(user);
  if (userError) {
    result.errors.push(userError);
    return result;
  }

  // Process items
  const itemResults = processAllItems(order.items, inventory, options.allowPartial);
  result.errors.push(...itemResults.errors);
  result.warnings.push(...itemResults.warnings);

  if (result.errors.length > 0) {
    return result;
  }

  const { processedItems, totals } = itemResults;

  // Apply order discount
  const discountResult = applyOrderDiscount(order.discountCode, totals.subtotal);
  if (discountResult.warning) {
    result.warnings.push(discountResult.warning);
  }

  let discountedSubtotal = totals.subtotal - discountResult.discountAmount;

  // Calculate shipping
  const hasFreeShipping = discountResult.appliedDiscount?.type === 'shipping';
  const shippingMethod = order.shippingMethod || 'standard';
  const shippingResult = calculateShippingCost(
    shippingMethod,
    totals.items,
    totals.weight,
    discountedSubtotal,
    hasFreeShipping
  );
  if (shippingResult.warning) {
    result.warnings.push(shippingResult.warning);
  }

  // Apply points redemption
  const redemptionResult = calculatePointsRedemption(order, user, discountedSubtotal);
  discountedSubtotal = redemptionResult.newSubtotal;

  // Calculate tax
  const taxResult = calculateTax(
    order.shippingAddress.country,
    discountedSubtotal,
    shippingResult.cost
  );

  // Calculate loyalty points earned
  const loyaltyPointsEarned = calculateLoyaltyPoints(user, discountedSubtotal, processedItems);

  // Calculate final total
  const total = discountedSubtotal + shippingResult.cost + taxResult.amount;

  // Build final order
  result.success = true;
  result.order = {
    id: generateOrderId(),
    userId: user.id,
    userEmail: user.email,
    items: processedItems,
    pricing: {
      subtotal: roundCurrency(totals.subtotal),
      discount: discountResult.appliedDiscount,
      discountAmount: roundCurrency(discountResult.discountAmount),
      discountedSubtotal: roundCurrency(discountedSubtotal),
      shipping: {
        method: shippingMethod,
        cost: roundCurrency(shippingResult.cost)
      },
      tax: {
        rate: taxResult.rate,
        amount: roundCurrency(taxResult.amount)
      },
      pointsRedemption: roundCurrency(redemptionResult.redemptionAmount),
      total: roundCurrency(total)
    },
    shippingAddress: order.shippingAddress,
    loyaltyPointsEarned,
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  return result;
}

// ============================================================================
// Exports
// ============================================================================

module.exports = {
  // Main function
  processOrder,

  // Constants (for testing/configuration)
  TAX_RATES,
  DISCOUNT_CODES,
  SHIPPING_RATES,

  // Individual functions (for unit testing)
  validateOrder,
  validateUser,
  validateItem,
  applyItemDiscount,
  applyOrderDiscount,
  calculateShippingCost,
  calculateTax,
  calculateLoyaltyPoints,
  calculatePointsRedemption,
  processOrderItem,
  processAllItems,
  roundCurrency,
  generateOrderId
};
