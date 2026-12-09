import { defineTool } from '@grok/agent-sdk/tools';
import * as z from 'zod/v4';
import { estimateLocalFeeKobo, formatNgn } from '../lib/paystack-fees';

export default defineTool({
  description:
    'Recommend an Oja SaaS / membership Paystack Plan shape (amount, interval) and expected Paystack fee per renewal.',
  effect: 'read',
  inputSchema: z.object({
    monthlyPriceNgn: z.number().positive(),
    name: z.string().optional(),
    preferDirectDebit: z.boolean().optional(),
  }),
  async execute({ monthlyPriceNgn, name, preferDirectDebit = true }) {
    const amountKobo = Math.round(monthlyPriceNgn * 100);
    const fee = estimateLocalFeeKobo(amountKobo);
    const planName = name?.trim() || 'Oja Seller Plan';

    return {
      planCreateBody: {
        name: planName,
        interval: 'monthly',
        amount: amountKobo,
        currency: 'NGN',
      },
      expectedFeePerCharge: {
        feeKobo: fee.feeKobo,
        feeDisplay: formatNgn(fee.feeKobo),
        netToOjaDisplay: formatNgn(fee.netKobo),
      },
      guidance: [
        preferDirectDebit
          ? 'Prefer Paystack Direct Debit (NG) for recurring plans alongside cards.'
          : 'Card-only subscriptions are fine; note Paystack does not retry failed subscription charges.',
        'Create the Plan via API/dashboard, then pass plan code on transaction/initialize or Subscriptions API.',
        'Deliver plan value after successful charge.success webhook — do not trust browser callback alone.',
        'Docs: https://paystack.com/docs/payments/subscriptions/ and https://paystack.com/docs/payments/direct-debit/',
      ],
    };
  },
});
