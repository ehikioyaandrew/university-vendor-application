import { defineTool } from '@grok/agent-sdk/tools';
import * as z from 'zod/v4';
import { quoteCheckout } from '../lib/checkout-optimizer';
import { formatNgn } from '../lib/paystack-fees';

export default defineTool({
  description:
    'Quote Oja student checkout: vendor-full payouts, Oja Fee (default 5% capped at ₦500), Paystack taken from Oja Fee not the buyer. Returns charge, split, and display lines.',
  effect: 'read',
  inputSchema: z.object({
    cart: z
      .array(
        z.object({
          sellerName: z.string(),
          subaccountCode: z
            .string()
            .describe('Paystack subaccount code, e.g. ACCT_xxx'),
          amountKobo: z
            .number()
            .int()
            .positive()
            .describe('Listed line total in kobo — vendor gets this in full'),
        }),
      )
      .min(1),
    feePolicy: z
      .enum(['student', 'percent', 'flat'])
      .optional()
      .describe(
        'Default student = 5% capped at ₦500. Do not use 10% for students.',
      ),
    ojaCommissionPercent: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Only for feePolicy=percent'),
    ojaFlatFeeKobo: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Only for feePolicy=flat (e.g. 40000 = ₦400)'),
    bearerType: z
      .enum(['account', 'all', 'all-proportional', 'subaccount'])
      .optional(),
    channel: z.enum(['local', 'international']).optional(),
    customerEmail: z.string().email().optional(),
  }),
  async execute(input) {
    const quote = quoteCheckout(input);
    return {
      model: quote.model,
      audience: quote.audience,
      feePolicy: quote.feePolicy,
      chargeAmountKobo: quote.chargeAmountKobo,
      chargeAmountDisplay: quote.chargeAmountDisplay,
      cartSubtotalDisplay: quote.cartSubtotalDisplay,
      ojaFeeDisplay: quote.ojaFeeDisplay,
      ojaFeeLabel: quote.ojaFeeLabel,
      ojaFeeLiftedForPaystack: quote.ojaFeeLiftedForPaystack,
      baseOjaFeeDisplay: formatNgn(quote.baseOjaFeeKobo),
      ojaNetDisplay: quote.ojaNetDisplay,
      paystackFeeDisplay: quote.paystackFeeDisplay,
      split: quote.split,
      paystackSplit: quote.paystackSplit,
      initializeHint: quote.initializeHint,
      display: quote.display,
      recommendation: quote.recommendation,
    };
  },
});
