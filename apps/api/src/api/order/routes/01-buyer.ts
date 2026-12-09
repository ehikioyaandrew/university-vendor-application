export default {
  routes: [
    {
      method: 'POST',
      path: '/orders/place',
      handler: 'order.place',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/orders/history',
      handler: 'order.history',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/orders/summary',
      handler: 'order.summary',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/cart',
      handler: 'order.cart',
      config: { auth: {} },
    },
    {
      method: 'PUT',
      path: '/cart/items',
      handler: 'order.cartUpsert',
      config: { auth: {} },
    },
    {
      method: 'DELETE',
      path: '/cart/items/:id',
      handler: 'order.cartRemove',
      config: { auth: {} },
    },
    {
      method: 'DELETE',
      path: '/cart',
      handler: 'order.cartClear',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/cart/checkout',
      handler: 'order.checkout',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/pay/paystack',
      handler: 'order.payWithPaystack',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/verify/paystack',
      handler: 'order.verifyPaystack',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/payments/paystack/webhook',
      handler: 'order.paystackWebhook',
      config: { auth: false },
    },
  ],
};
