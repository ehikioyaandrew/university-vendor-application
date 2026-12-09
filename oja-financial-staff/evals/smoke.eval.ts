import { defineEval } from '@grok/agent-sdk/evals';

export default defineEval({
  tags: ['smoke'],
  description:
    'Uses quote_checkout for a ₦20k student cart and vendor-full / capped Oja Fee.',
  async test(t) {
    await t.send(
      [
        'Student checkout: one item ₦20,000 (2000000 kobo), vendor ACCT_vendor.',
        'Use our trained model. How much does the buyer pay, and how is it shared with vendor, Paystack, and Oja?',
      ].join('\n'),
    );
    t.succeeded();
    t.calledTool('quote_checkout');
  },
});
