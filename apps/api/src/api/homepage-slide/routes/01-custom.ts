export default {
  routes: [
    {
      method: 'GET',
      path: '/homepage/slides',
      handler: 'homepage-slide.publicList',
      config: { auth: false },
    },
  ],
};
