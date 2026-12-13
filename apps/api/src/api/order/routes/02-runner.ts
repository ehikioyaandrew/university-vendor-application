export default {
  routes: [
    {
      method: 'GET',
      path: '/delivery/jobs',
      handler: 'order.deliveryJobs',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/delivery/mine',
      handler: 'order.deliveryMine',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/delivery/wallet',
      handler: 'order.deliveryWallet',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/delivery/wallet/withdraw',
      handler: 'order.deliveryWithdraw',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/runner/claim',
      handler: 'order.claimDelivery',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/runner/handoff',
      handler: 'order.handoffToRunner',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/dropoff/confirm',
      handler: 'order.confirmDropoff',
      config: { auth: {} },
    },
  ],
};
