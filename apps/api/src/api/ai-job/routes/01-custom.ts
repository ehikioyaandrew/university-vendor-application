export default {
  routes: [
    {
      method: 'GET',
      path: '/admin/ai/crew',
      handler: 'ai-job.crew',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/admin/ai/jobs',
      handler: 'ai-job.jobs',
      config: { auth: {} },
    },
    {
      method: 'GET',
      path: '/admin/ai/tickets',
      handler: 'ai-job.tickets',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/admin/ai/run',
      handler: 'ai-job.run',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/admin/ai/tickets/:id/decide',
      handler: 'ai-job.decideTicket',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/shops/mine/ai/listing-draft',
      handler: 'ai-job.draftListing',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/ai/feedback',
      handler: 'ai-job.submitFeedback',
      config: { auth: {} },
    },
    {
      method: 'POST',
      path: '/bode/ask',
      handler: 'ai-job.askBode',
      config: { auth: false },
    },
  ],
};