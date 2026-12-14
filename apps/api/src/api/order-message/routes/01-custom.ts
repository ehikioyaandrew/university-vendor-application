export default {
  routes: [
    {
      method: 'GET',
      path: '/orders/:id/messages',
      handler: 'order-message.listForOrder',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/orders/:id/messages',
      handler: 'order-message.postForOrder',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/stall/messages',
      handler: 'order-message.stallInbox',
      config: { auth: {} },
    },
  ],
};
