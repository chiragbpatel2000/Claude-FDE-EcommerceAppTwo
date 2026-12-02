# Black Friday Incident Analysis

Sources: `logs/checkout-service.log`, `logs/inventory-service.log`, `logs/payment-gateway.log`
(each triaged by a separate log-triage agent, then combined).

## Summary

Ten orders carrying stacked discounts of `[20, 5]` were declined by the payment gateway with `amount_mismatch`. Checkout and the payment side compute the total for that discount combination differently, so the amounts differ by exactly one cent. Inventory-service showed slow stock lookups over the same window, but that is a side effect of the traffic surge and not the cause.

## What failed

- 10 orders declined with `amount_mismatch`: ORD-10418, 10420, 10422, 10424, 10426, 10428, 10430, 10432, 10435, 10437.
- Every order with discounts `[20, 5]` failed (10 of 10). None reached "order confirmed".
- Orders with no discount, `[10]` or `[20]` confirmed normally (e.g. ORD-10419, 10423, 10427, 10431, 10433, 10436).
- In the gateway log each rejected charge differs from the expected amount by exactly +/-0.01 (received was above expected in 6 cases, below in 4).

## Timeline (all 2026-07-25, UTC)

| Time | Event |
|---|---|
| 00:05 - 05:32 | Baseline: 17 clean orders, every charge authorized |
| 03:26 | ORD-10417 declined for `insufficient_funds` (ordinary decline, unrelated; logged out of ID sequence) |
| 05:39:50 | Inventory-service logs its first slow stock lookup; order volume jumps from one every 15-40 min to one every 1-1.5 min |
| 05:40:15 | First mismatch: ORD-10418 (checkout 05:40:16) |
| 06:06:48 | Last mismatch: ORD-10437 |
| 06:08 | Logs end; ORD-10438 (no discounts) confirmed. The failures had not stopped. |

## Per-service findings

**checkout-service**: 117 lines, 38 orders. No WARN/FATAL, timeouts or restarts. Failures correlate 100% with discounts `[20, 5]`.

**payment-gateway**: 39 lines. 10 `amount_mismatch` rejections, +/-0.01 each. Expected amounts climb from 38.05 to 93.02 in steps of about 6.1.

**inventory-service**: 14 slow-lookup warnings (700-970 ms) on SKU-1042, 2231, 3390, 1188 and 2077, starting 05:39:50 and never recovering. No errors, and every order was reserved, including the 10 that were later declined.

## Root cause (medium confidence)

Checkout and the payment side compute the stacked-discount total differently, and rounding makes the result differ by one cent. A single discount rounds identically on both sides, so only `[20, 5]` fails.

Confirmed in `discount.js`: checkout's `calculateStackedTotal` rounded to the cent after every discount step, while payment-gateway's integrity check (`calculatePreciseTotal`) applies one combined multiplier and rounds once. On a 50.07 cart with `[20, 5]` that gives 38.06 vs 38.05. (An earlier draft of this report guessed an additive 25% on the payment side; that was wrong.) The logs alone do not show the payment side's calculation; the code does.

Likely trigger: a `[20, 5]` stacking promo that went live around 05:40, or a mixed deploy with two app versions computing totals differently.

The inventory slowness started with the volume spike, stayed below any failure threshold, and is a symptom.

## Caveats and gaps

- The logs are dated July 2026, not Black Friday. This may be a training scenario or the wrong window.
- No log shows the payment side's expected amount, a deploy, or a promo change near 05:40.
- None of the logs carry request or trace IDs. Correlation is by order ID and timestamp only.
- Whether the 10 failed orders were retried or left unpaid is unknown. Inventory shows them as reserved, so stock may be held for orders that never confirmed.

## Recommended next steps

1. Check pricing/promo config and deploy history for 05:30-05:40Z.
2. Pull the payment service's computed totals for the 10 failed orders and compare with checkout's.
3. Release or retry stock reservations for the 10 declined orders.
4. Fix (applied in `discount.js`): `calculateStackedTotal` now delegates to `calculatePreciseTotal`, so checkout rounds once, matching the gateway. Verified identical across subtotals $1.00-$500.00 and six discount combinations. Longer term, have both services import the same function instead of duplicating the logic.
5. Add a regression test for stacked discounts `[20, 5]` and other combinations.
