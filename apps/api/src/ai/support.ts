import { agentForJob, type AgentId } from './roster';

export type JobResult = {
  agentId: AgentId;
  status: 'done' | 'needs_confirm' | 'escalated' | 'failed';
  title: string;
  summary: string;
  output: Record<string, unknown>;
  escalateToOwner?: boolean;
  escalateReason?: string;
};

export type TicketArea = 'frontend' | 'backend' | 'both' | 'product' | 'other';
export type TicketCategory =
  | 'bug'
  | 'improvement'
  | 'praise'
  | 'ux'
  | 'payment'
  | 'stall'
  | 'study'
  | 'idea'
  | 'other';
export type TicketPriority = 'low' | 'medium' | 'high';
export type TicketAudience = 'vendor' | 'student' | 'admin' | 'unknown';

export function classifyFeedback(message: string, audienceHint?: string) {
  const t = message.toLowerCase();
  let audience: TicketAudience = 'unknown';
  if (audienceHint === 'vendor' || audienceHint === 'seller' || /vendor|seller|stall owner|my stall/.test(t)) {
    audience = 'vendor';
  } else if (audienceHint === 'student' || audienceHint === 'buyer' || /student|buyer|i ordered|my order/.test(t)) {
    audience = 'student';
  } else if (/admin|owner|platform/.test(t)) {
    audience = 'admin';
  }

  const praise =
    /love|great|awesome|amazing|thank|thanks|good job|well done|nice|excellent|smooth|fast pickup|best stall|keep it up|👏|🔥|❤/.test(
      t,
    ) && !/but |however|except|broken|bug|not work|can't|cannot|fail|issue|problem/.test(t);

  let category: TicketCategory = 'other';
  if (praise) category = 'praise';
  else if (/bug|broken|crash|error|fail|not work|doesn't work|does not work|can't|cannot|stuck|blank|500|404/.test(t)) {
    category = 'bug';
  } else if (/improve|improvement|better if|please add|can you add|would be nice|enhance|slow|confus|hard to|wishlist/.test(t)) {
    category = 'improvement';
  } else if (/idea|feature|wish|should|add a|new feature/.test(t)) category = 'idea';
  else if (/ui|ux|design|button|layout|screen|mobile/.test(t)) category = 'ux';
  else if (/pay|squad|transfer|cash|refund|owing/.test(t)) category = 'payment';
  else if (/stall|shop|item|stock|listing/.test(t)) category = 'stall';
  else if (/study|exam|cbt|assignment|tutor/.test(t)) category = 'study';

  // Map soft UX to improvement for routing (still keep ux label when clearly UI-only wording without "improve")
  if (category === 'ux' && /confus|hard to|slow|unclear/.test(t)) category = 'improvement';

  let area: TicketArea = 'other';
  if (category === 'praise') area = 'product';
  else if (/api|strapi|backend|server|database|endpoint|500|401/.test(t)) area = 'backend';
  else if (/angular|ui|page|button|css|frontend|screen|mobile|layout/.test(t)) area = 'frontend';
  else if (category === 'bug' && /pay|order|stock|login|auth|cart|checkout/.test(t)) area = 'both';
  else if (category === 'bug') area = 'frontend';
  else if (category === 'improvement' || category === 'idea') area = 'product';
  else if (category === 'payment' || category === 'stall') area = 'both';

  let priority: TicketPriority = 'medium';
  if (category === 'praise') priority = 'low';
  else if (/urgent|asap|lost money|cannot sell|cannot buy|blocked|money/.test(t) || category === 'payment') {
    priority = 'high';
  } else if (category === 'bug') priority = 'high';
  else if (category === 'improvement' || category === 'idea' || category === 'ux') priority = 'low';

  const title =
    message
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 72) || 'Campus feedback';

  return {
    audience,
    category,
    area,
    priority,
    title,
    kind: category === 'praise' ? 'praise' : category === 'bug' ? 'bug' : 'improvement',
  };
}

export function feedbackIntake(message: string, audienceHint?: string): JobResult {
  const agent = agentForJob('feedback_intake');
  const triage = classifyFeedback(message, audienceHint);
  const next =
    triage.category === 'praise'
      ? 'none'
      : triage.category === 'bug'
        ? 'ticket_and_fix'
        : 'ticket_only';

  return {
    agentId: agent.id,
    status: 'done',
    title:
      triage.category === 'praise'
        ? 'Praise logged'
        : triage.category === 'bug'
          ? 'Bug triaged'
          : 'Improvement triaged',
    summary:
      triage.category === 'praise'
        ? `${agent.name} logged praise from ${triage.audience}. No engineering ticket.`
        : `${agent.name} logged ${triage.priority} ${triage.category} (${triage.area}) from ${triage.audience}. Auto-routing to Tomi.`,
    output: {
      ...triage,
      body: message.trim(),
      next,
      assignedAgent:
        triage.category === 'praise'
          ? 'fola'
          : triage.area === 'frontend'
            ? 'remi'
            : triage.area === 'backend'
              ? 'segun'
              : 'tomi',
    },
  };
}

export function openTicketPlan(message: string, audienceHint?: string): JobResult {
  const agent = agentForJob('open_ticket');
  const triage = classifyFeedback(message, audienceHint);
  const assignee =
    triage.area === 'frontend' ? 'remi' : triage.area === 'backend' ? 'segun' : triage.area === 'both' ? 'remi' : 'tomi';
  return {
    agentId: agent.id,
    status: 'needs_confirm',
    title: triage.category === 'bug' ? 'Bug ticket opened' : 'Improvement ticket opened',
    summary:
      triage.category === 'bug'
        ? `${agent.name} opened a ${triage.area} bug ticket. Remi/Segun will auto-propose a fix for owner approval.`
        : `${agent.name} opened an improvement ticket (${triage.category}). No auto-code fix — owner reviews the backlog.`,
    output: {
      ...triage,
      body: message.trim(),
      acceptance:
        triage.category === 'bug'
          ? [
              'Reproduce',
              'Smallest safe fix',
              'Owner approves',
              'Staff local-build + PR',
              'Merge deploys staging',
            ]
          : ['Review suggestion', 'Prioritize with campus goals', 'Owner decides if/when to build'],
      assignedAgent: assignee,
      alsoAssign: triage.area === 'both' ? 'segun' : null,
    },
  };
}

export function proposeFrontendFix(message: string): JobResult {
  const agent = agentForJob('propose_frontend_fix');
  return {
    agentId: agent.id,
    status: 'needs_confirm',
    title: 'Frontend fix proposed',
    summary: `${agent.name} prepared a UI plan. After you approve: lock Doop if needed, local build, open PR — merge deploys staging.`,
    output: {
      area: 'frontend',
      plan: [
        'Locate the Angular page/component described in the ticket',
        'Adjust template/SCSS for the reported UX/bug',
        'Keep PrimeNG + Doop locked A patterns consistent',
        'Manual test on mobile + desktop',
      ],
      shipProtocol: [
        'Lock Doop FE frames when design is best (ready_for_dev)',
        'Branch from main — never push straight to main',
        'Local build must pass: npm run crew:build:web',
        'Open GitHub PR for owner merge',
        'Merge to main → staging deploy (already automatic)',
      ],
      likelyFiles: ['apps/web/src/app/pages/**', 'apps/web/src/app/ui/**', 'apps/web/src/app/shell/**'],
      testSteps: [
        'Reproduce issue',
        'npm run crew:build:web',
        'Open PR',
        'Owner merges → confirm staging',
      ],
      requiresOwnerApproval: true,
      requiresLocalBuild: true,
      opensPullRequest: true,
      mergeDeploysStaging: true,
    },
    escalateToOwner: true,
    escalateReason: `Remi frontend proposal ready for approval: ${message.slice(0, 120)}`,
  };
}

export function proposeBackendFix(message: string): JobResult {
  const agent = agentForJob('propose_backend_fix');
  return {
    agentId: agent.id,
    status: 'needs_confirm',
    title: 'Backend fix proposed',
    summary: `${agent.name} prepared an API plan. After you approve: local build, open PR — merge deploys staging.`,
    output: {
      area: 'backend',
      plan: [
        'Locate Strapi controller/route for the failing behavior',
        'Add validation or correct status/filter logic',
        'Avoid destructive data changes without backup',
        'Hit the endpoint with a tokened request to verify',
      ],
      shipProtocol: [
        'Branch from main — never push straight to main',
        'Local build must pass: npm run crew:build:api',
        'Open GitHub PR for owner merge',
        'Merge to main → staging deploy (already automatic)',
      ],
      likelyFiles: ['apps/api/src/api/**/controllers/**', 'apps/api/src/api/**/routes/**'],
      testSteps: [
        'Reproduce via API',
        'npm run crew:build:api',
        'Open PR',
        'Owner merges → confirm staging',
      ],
      requiresOwnerApproval: true,
      requiresLocalBuild: true,
      opensPullRequest: true,
      mergeDeploysStaging: true,
    },
    escalateToOwner: true,
    escalateReason: `Segun backend proposal ready for approval: ${message.slice(0, 120)}`,
  };
}
