export default {
  routes: [
    {
      method: 'GET',
      path: '/shops/homepage',
      handler: 'shop.homepage',
      config: { auth: false },
    },
    {
      method: 'GET',
      path: '/shops/incoming',
      handler: 'shop.incoming',
      config: { auth: false },
    },
    {
      method: 'GET',
      path: '/shops/plans',
      handler: 'shop.plans',
      config: { auth: false },
    },
    {
      method: 'GET',
      path: '/shops/mine',
      handler: 'shop.mine',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/subscription/pay',
      handler: 'shop.paySubscription',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/subscription/verify',
      handler: 'shop.verifySubscription',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/squad',
      handler: 'shop.syncSquad',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/paystack',
      handler: 'shop.syncPaystack',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/go-live',
      handler: 'shop.goLive',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/reset-setup',
      handler: 'shop.resetSetup',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/shops/mine/notifications',
      handler: 'shop.notifications',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/notifications/read',
      handler: 'shop.markNotificationsRead',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/upload',
      handler: 'shop.uploadMedia',
      config: { auth: {} },
    },
  ],
};
