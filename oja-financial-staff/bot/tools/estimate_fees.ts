import { defineTool } from '@grok/agent-sdk/tools';
import * as z from 'zod/v4';
import {
  estimateFeeKobo,
  formatNgn,
  grossUpForLocalNet,
} from '../lib/paystack-fees';

export default defineTool({
  description:
    'Estimate Paystack Nigeria fees for an amount (kobo), or gross-up so net settlement matches a desired amount.',
  effect: 'read',
  inputSchema: z.object({
    amountKobo: z.number().int().nonnegative(),
    channel: z.enum(['local', 'international']).optional(),
    mode: z
      .enum(['fee_on_amount', 'gross_up_for_net'])
      .optional()
      .describe(
        'fee_on_amount = fee if you charge amountKobo; gross_up_for_net = charge needed so net ≈ amountKobo',
      ),
  }),
  async execute({ amountKobo, channel = 'local', mode = 'fee_on_amount' }) {
    const breakdown =
      mode === 'gross_up_for_net' && channel === 'local'
        ? grossUpForLocalNet(amountKobo)
        : estimateFeeKobo(amountKobo, channel);
    return {
      ...breakdown,
      amountDisplay: formatNgn(breakdown.amountKobo),
      feeDisplay: formatNgn(breakdown.feeKobo),
      netDisplay: formatNgn(breakdown.netKobo),
      notes: [
        'NG local: 1.5% + ₦100; ₦100 waived under ₦2,500; fee capped at ₦2,000.',
        'Prefer one charge over many under-₦2,500 charges — better for Oja and Paystack.',
      ],
    };
  },
});
