export default {
  routes: [
    {
      method: 'GET',
      path: '/shops/mine/wallet',
      handler: 'wallet-entry.mine',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/wallet/withdraw',
      handler: 'wallet-entry.requestWithdraw',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/wallet/release-held',
      handler: 'wallet-entry.releaseHeld',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/wallet/plan-reserve',
      handler: 'wallet-entry.setPlanReserve',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/wallet/pay-plan',
      handler: 'wallet-entry.payPlanFromWallet',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/admin/wallet/payouts',
      handler: 'wallet-entry.adminPending',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/admin/wallet/payouts/:id/settle',
      handler: 'wallet-entry.adminSettle',
      config: { auth: {} },
    },
  ],
};
