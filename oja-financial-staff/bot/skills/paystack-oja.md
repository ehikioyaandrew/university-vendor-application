# Paystack for Oja (student marketplace)

## Locked product decisions

- **Vendor-full:** vendors receive 100% of listed prices via subaccount flat shares.
- **Oja Fee:** platform commission only — never merge Paystack into this label.
- **Buyer:** pays cart + Oja Fee only.
- **Paystack:** paid from Oja Fee (`bearer_type=account`).
- **Students:** default `feePolicy=student` → **5% capped at ₦500**. Reject default 10% for campus buyers (₦22k on ₦20k was too much).
- **Oja net floor:** fee auto-lifts so Oja keeps ≥ **₦100** after Paystack (never ₦0). Seen on ~₦35k carts where Paystack &gt; ₦500 cap.

## Checkout procedure

1. Call `quote_checkout` (omit feePolicy to use student).
2. Show buyer charge, Oja Fee, vendor full amounts, Paystack from Oja, Oja net.
3. One `transaction/initialize` with dynamic flat `split`.
4. Fulfill on `charge.success` webhook only.

## Fee policies

| Policy              | When                                             |
| ------------------- | ------------------------------------------------ |
| `student` (default) | Campus buyers — 5% cap ₦500                      |
| `flat`              | Tiny carts — e.g. ₦400 flat (`ojaFlatFeeKobo`)   |
| `percent`           | Explicit override only — not the student default |

## Paystack NG local

- 1.5% + ₦100 (₦100 waived under ₦2,500; cap ₦2,000)

## Docs

- https://paystack.com/docs/payments/multi-split-payments/
- https://paystack.com/docs/payments/webhooks/
- https://paystack.com/pricing
