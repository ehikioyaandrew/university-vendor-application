export default {
  routes: [
    {
      method: 'POST',
      path: '/campus-requests',
      handler: 'campus-request.submit',
      config: { auth: false },
    },
  ],
};
