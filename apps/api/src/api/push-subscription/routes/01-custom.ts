export default {
  routes: [
    {
      method: 'GET',
      path: '/push/public-key',
      handler: 'push-subscription.publicKey',
      config: { auth: false },
    },
    {
      method: 'POST',
      path: '/push/subscribe',
      handler: 'push-subscription.subscribe',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/push/unsubscribe',
      handler: 'push-subscription.unsubscribe',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/push/test',
      handler: 'push-subscription.test',
      config: { auth: {} },
    },
  ],
};
