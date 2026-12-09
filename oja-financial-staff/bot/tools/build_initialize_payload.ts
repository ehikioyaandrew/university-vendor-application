import { defineTool } from '@grok/agent-sdk/tools';
import * as z from 'zod/v4';
import { quoteCheckout } from '../lib/checkout-optimizer';

export default defineTool({
  description:
    'Build Paystack transaction/initialize JSON for vendor-full Oja checkout (student fee policy by default). Does not call Paystack.',
  effect: 'read',
  inputSchema: z.object({
    email: z.string().email(),
    cart: z
      .array(
        z.object({
          sellerName: z.string(),
          subaccountCode: z.string(),
          amountKobo: z.number().int().positive(),
        }),
      )
      .min(1),
    feePolicy: z.enum(['student', 'percent', 'flat']).optional(),
    ojaCommissionPercent: z.number().min(0).max(100).optional(),
    ojaFlatFeeKobo: z.number().int().nonnegative().optional(),
    bearerType: z
      .enum(['account', 'all', 'all-proportional', 'subaccount'])
      .optional(),
    reference: z.string().optional(),
    callback_url: z.string().url().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }),
  async execute({
    email,
    cart,
    feePolicy,
    ojaCommissionPercent,
    ojaFlatFeeKobo,
    bearerType,
    reference,
    callback_url,
    metadata,
  }) {
    const quote = quoteCheckout({
      cart,
      feePolicy,
      ojaCommissionPercent,
      ojaFlatFeeKobo,
      bearerType,
      customerEmail: email,
    });

    return {
      endpoint: 'POST https://api.paystack.co/transaction/initialize',
      authHeader: 'Authorization: Bearer {PAYSTACK_SECRET_KEY}',
      payload: {
        email,
        amount: quote.chargeAmountKobo,
        currency: 'NGN' as const,
        split: quote.paystackSplit,
        reference: reference ?? null,
        callback_url: callback_url ?? null,
        metadataJson: metadata ? JSON.stringify(metadata) : null,
      },
      checkoutDisplay: quote.display,
      share: {
        vendors: quote.sellerPayouts.map((s) => ({
          name: s.label,
          amountDisplay: s.amountDisplay,
        })),
        ojaFeeDisplay: quote.ojaFeeDisplay,
        paystackFeeDisplay: quote.paystackFeeDisplay,
        ojaNetDisplay: quote.ojaNetDisplay,
      },
      docs: [
        'https://paystack.com/docs/payments/multi-split-payments/',
        'https://paystack.com/docs/api/transaction/#initialize',
        'https://paystack.com/docs/payments/webhooks/',
      ],
    };
  },
});
