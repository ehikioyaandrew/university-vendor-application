# oja-financial-staff

Paystack-only financial staff agent for **Oja** (university vendor marketplace) checkout, splits, fees, and plans.

Lives in `university-vendor-application` — not the iCard monorepo.

## What it does

Trained model (student marketplace):

- **Vendor-full** — vendors get 100% of listed price
- **Oja Fee** — 5% capped at ₦500 (not 10%); Paystack is **not** inside Oja Fee
- Buyer pays cart + Oja Fee; Oja absorbs Paystack from that fee

`quote_checkout` shows charge, vendor payouts, Paystack, and Oja net.

## Run locally

```bash
cd oja-financial-staff
npm install
npx agent-sdk validate --dir .
npx agent-sdk tool call quote_checkout --dir . --input "{\"cart\":[{\"sellerName\":\"Ada\",\"subaccountCode\":\"ACCT_ada\",\"amountKobo\":500000},{\"sellerName\":\"Ben\",\"subaccountCode\":\"ACCT_ben\",\"amountKobo\":300000}],\"ojaCommissionPercent\":10}"
npx agent-sdk login   # once
npx agent-sdk run --dir . --message "Quote checkout for Ada 500000 kobo ACCT_ada and Ben 300000 kobo ACCT_ben at 10% commission"
npx agent-sdk serve --dir . --mode single --dev
```

Playground: http://127.0.0.1:3000/playground

## Env (backend only — not in the agent)

- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_PUBLIC_KEY`
