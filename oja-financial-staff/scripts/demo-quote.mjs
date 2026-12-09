const { quoteCheckout } = await import('../bot/lib/checkout-optimizer.ts');

const samples = [
  {
    title: '₦5,000 item',
    cart: [
      {
        sellerName: 'Campus Vendor',
        subaccountCode: 'ACCT_vendor',
        amountKobo: 500_000,
      },
    ],
  },
  {
    title: '₦20,000 item',
    cart: [
      {
        sellerName: 'Campus Vendor',
        subaccountCode: 'ACCT_vendor',
        amountKobo: 2_000_000,
      },
    ],
  },
  {
    title: '₦35,000 item (fee lift)',
    cart: [
      {
        sellerName: 'Campus Vendor',
        subaccountCode: 'ACCT_vendor',
        amountKobo: 3_500_000,
      },
    ],
  },
];

for (const sample of samples) {
  const quote = quoteCheckout({ cart: sample.cart }); // student policy default
  console.log(`\n=== ${sample.title} ===`);
  console.log(quote.display.headline);
  for (const line of quote.display.lines) console.log(`- ${line}`);
}
