# Accounting System Analysis

## Overview

This document provides a comprehensive analysis of the order processing and accounting system implemented in `src/utils/orderProcessor.js`. The system handles the complete order-to-cash workflow including pricing, taxation, discounts, shipping, and loyalty programs.

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           ORDER PROCESSING FLOW                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐              │
│  │  Order   │───▶│  User    │───▶│  Item    │───▶│ Inventory│              │
│  │Validation│    │Validation│    │Validation│    │  Check   │              │
│  └──────────┘    └──────────┘    └──────────┘    └──────────┘              │
│                                                        │                    │
│                                                        ▼                    │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │                     PRICING CALCULATION PIPELINE                      │  │
│  │                                                                       │  │
│  │   Subtotal ──▶ Item Discounts ──▶ Order Discount ──▶ Points Redeem   │  │
│  │                                                              │        │  │
│  │                                                              ▼        │  │
│  │   Final Total ◀── Tax ◀── Shipping ◀── Discounted Subtotal          │  │
│  │                                                                       │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                        │                    │
│                                                        ▼                    │
│                                            ┌──────────────────┐            │
│                                            │ Loyalty Points   │            │
│                                            │ Calculation      │            │
│                                            └──────────────────┘            │
│                                                        │                    │
│                                                        ▼                    │
│                                            ┌──────────────────┐            │
│                                            │  Final Order     │            │
│                                            │  Generation      │            │
│                                            └──────────────────┘            │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## How Accounting Works

### 1. Tax Calculation System

**Location:** `calculateTax()` (lines 235-245)

**Current Implementation:**
- Uses country-based flat tax rates stored in `TAX_RATES` constant
- Supports 5 regions: US (8%), CA (13%), UK (20%), EU (19%), DEFAULT (10%)
- Shipping is taxable only in US and CA regions
- Tax is applied AFTER discounts and point redemptions

**Formula:**
```
taxableAmount = discountedSubtotal + (isShippingTaxable ? shippingCost : 0)
taxAmount = taxableAmount × taxRate
```

**Current Tax Rates:**
| Region | Rate | Notes |
|--------|------|-------|
| US | 8% | Shipping taxable |
| CA | 13% | HST, Shipping taxable |
| UK | 20% | VAT |
| EU | 19% | Generic EU rate |
| DEFAULT | 10% | Fallback |

---

### 2. Discount System

**Location:** `applyItemDiscount()` and `applyOrderDiscount()` (lines 136-197)

**Two-Tier Discount Structure:**

#### Item-Level Discounts
- Applied per-item before subtotal calculation
- Supports: `percentage` (up to 100%) and `fixed` amount
- Cannot result in negative item total

#### Order-Level Discounts
- Applied to entire order subtotal
- Predefined codes with validation
- Three types: percentage, fixed, shipping

**Available Discount Codes:**
| Code | Type | Value | Requirement |
|------|------|-------|-------------|
| SAVE10 | Percentage | 10% | None |
| SAVE20 | Percentage | 20% | None |
| FLAT50 | Fixed | $50 | Min $50 purchase |
| FLAT100 | Fixed | $100 | Min $100 purchase |
| FREESHIP | Shipping | Free | None |

---

### 3. Shipping Calculation

**Location:** `calculateShippingCost()` (lines 203-229)

**Pricing Model:**
```
shippingCost = baseCost + (perItemCost × totalItems) + weightSurcharge
```

**Weight Surcharge:**
- Threshold: 10 units total weight
- Rate: $0.50 per unit over threshold

**Shipping Methods:**
| Method | Base | Per Item | Free Threshold |
|--------|------|----------|----------------|
| Standard | $5.99 | $0.50 | $50+ subtotal |
| Express | $12.99 | $1.00 | $100+ subtotal |
| Overnight | $24.99 | $2.00 | Never free |

---

### 4. Loyalty Points System

**Location:** `calculateLoyaltyPoints()` and `calculatePointsRedemption()` (lines 251-292)

**Points Earning:**
```
basePoints = floor(discountedSubtotal × tierMultiplier)
categoryBonus = sum(itemTotal × categoryBonusRate)
totalPoints = basePoints + categoryBonus
```

**Tier Multipliers:**
| Tier | Multiplier |
|------|------------|
| Default | 1.0x |
| Gold | 1.5x |
| Platinum | 2.0x |

**Category Bonuses:**
| Category | Bonus Rate |
|----------|------------|
| Electronics | 10% |
| Clothing | 5% |

**Points Redemption:**
- Exchange rate: 100 points = $1.00
- Can redeem all points or specific amount
- Cannot reduce subtotal below $0

---

### 5. Order Totaling

**Final Total Calculation:**
```
subtotal = sum(item.price × item.quantity)
discountedSubtotal = subtotal - itemDiscounts - orderDiscount - pointsRedemption
shippingCost = calculateShipping(...)
taxAmount = calculateTax(country, discountedSubtotal, shippingCost)
finalTotal = discountedSubtotal + shippingCost + taxAmount
```

**Currency Handling:**
- All amounts rounded to 2 decimal places (cents)
- Uses `roundCurrency()` function: `Math.round(amount * 100) / 100`

---

## Data Models

### Order Input
```javascript
{
  items: [
    { productId, quantity, discount? }
  ],
  discountCode: string | null,
  shippingMethod: 'standard' | 'express' | 'overnight',
  shippingAddress: { street, city, country },
  redeemPoints: boolean | number
}
```

### User Input
```javascript
{
  id: string,
  email: string,
  loyaltyMember: boolean,
  loyaltyTier: 'gold' | 'platinum' | null,
  loyaltyPoints: number
}
```

### Processed Order Output
```javascript
{
  id: 'ORD-timestamp-random',
  userId, userEmail,
  items: [...processedItems],
  pricing: {
    subtotal, discount, discountAmount,
    discountedSubtotal, shipping: { method, cost },
    tax: { rate, amount }, pointsRedemption, total
  },
  shippingAddress,
  loyaltyPointsEarned,
  status: 'pending',
  createdAt: ISO8601
}
```

---

## Current Limitations & Technical Debt

1. **Hardcoded Configuration** - All rates/codes are embedded in source code
2. **No State/Province Tax** - Only country-level taxation
3. **Single Currency** - No multi-currency support
4. **No Tax Exemptions** - No handling for tax-exempt customers/products
5. **Limited Discount Rules** - No combinable discounts, time-based promos, or tiered discounts
6. **No Audit Trail** - No logging of calculation steps
7. **Synchronous Only** - No async support for external service integration
8. **No Unit Tests** - Functions exported but no test coverage
9. **No Persistence** - Pure calculation, no database integration
10. **Simple Inventory** - No warehouse/location-based inventory

---

## File Summary

| Component | Lines | Purpose |
|-----------|-------|---------|
| Constants | 12-50 | Configuration values |
| Validation | 56-98 | Input validation |
| Inventory | 104-130 | Stock management |
| Discounts | 136-197 | Discount application |
| Shipping | 203-229 | Shipping calculation |
| Tax | 235-245 | Tax calculation |
| Loyalty | 251-292 | Points system |
| Utilities | 298-306 | Helper functions |
| Item Processing | 312-376 | Item-level processing |
| Main Entry | 382-478 | Order orchestration |
| Exports | 484-507 | Module interface |

---

*Generated: Analysis of `/src/utils/orderProcessor.js` (507 lines)*
