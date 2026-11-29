import type { Core } from '@strapi/strapi';
import { runAiJob } from './run';
import type { JobResult } from './support';

function jobCode() {
  return `AI${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
}

function ticketCode() {
  return `TKT${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export async function logAiJob(
  strapi: Core.Strapi,
  input: {
    jobType: string;
    result: JobResult;
    message: string;
    channel?: 'admin' | 'seller' | 'buyer' | 'whatsapp' | 'system';
    shopId?: string;
    ticketId?: string;
  },
) {
  return strapi.documents('api::ai-job.ai-job').create({
    data: {
      code: jobCode(),
      jobType: input.jobType as any,
      agentId: input.result.agentId,
      status: input.result.status,
      title: input.result.title,
      input: input.message,
      summary: input.result.summary,
      output: input.result.output as any,
      escalateToOwner: !!input.result.escalateToOwner,
      escalateReason: input.result.escalateReason || '',
      channel: input.channel || 'system',
      ...(input.shopId ? { shop: input.shopId } : {}),
      ...(input.ticketId ? { ticket: input.ticketId } : {}),
    },
  });
}

export async function createTicketFromResult(
  strapi: Core.Strapi,
  result: JobResult,
  meta: {
    reporterName?: string;
    reporterRole?: string;
    shopId?: string;
    status?: string;
  },
) {
  const out = result.output || {};
  const body = String(out.body || '');
  if (!body) return null;
  const assigned = String(out.assignedAgent || 'tomi');
  return strapi.documents('api::support-ticket.support-ticket').create({
    data: {
      code: ticketCode(),
      title: String(out.title || result.title || 'Campus ticket'),
      body,
      audience: (out.audience as any) || 'unknown',
      category: (out.category as any) || 'other',
      area: (out.area as any) || 'other',
      priority: (out.priority as any) || 'medium',
      status: (meta.status as any) || 'triaged',
      assignedAgent: (['fola', 'tomi', 'remi', 'segun', 'pawpaw', 'none'].includes(assigned)
        ? assigned
        : 'tomi') as any,
      proposedFix: out.proposedFix as any,
      reporterName: meta.reporterName || '',
      reporterRole: meta.reporterRole || '',
      ...(meta.shopId ? { shop: meta.shopId } : {}),
    },
  });
}

/** Full automatic feedback pipeline: Fola → Tomi → Remi/Segun when needed. */
export async function autoHandleFeedback(
  strapi: Core.Strapi,
  input: {
    message: string;
    audienceHint?: string;
    reporterName?: string;
    reporterRole?: string;
    shopId?: string;
    channel?: 'seller' | 'buyer' | 'admin' | 'system';
  },
) {
  const message = input.message.trim();
  const triage = await runAiJob(strapi, {
    jobType: 'feedback_intake',
    message,
    agentId: 'fola',
  });
  // Force audience hint into output if classifier missed it.
  if (input.audienceHint && triage.output) {
    if (input.audienceHint === 'vendor' || input.audienceHint === 'student') {
      triage.output.audience = input.audienceHint;
    }
  }

  await logAiJob(strapi, {
    jobType: 'feedback_intake',
    result: triage,
    message,
    channel: input.channel || 'system',
    shopId: input.shopId,
  });

  const category = String(triage.output?.category || 'other');

  // Praise: log insight ticket as done — no engineering.
  if (category === 'praise') {
    const praiseTicket = await createTicketFromResult(strapi, triage, {
      reporterName: input.reporterName,
      reporterRole: input.reporterRole,
      shopId: input.shopId,
      status: 'done',
    });
    return {
      kind: 'praise' as const,
      triage,
      ticket: praiseTicket,
      summary: `Fola logged praise. No fix ticket — Dayo can surface it in pulse.`,
    };
  }

  const ticketPlan = await runAiJob(strapi, { jobType: 'open_ticket', message });
  // Keep Fola's category if Tomi re-classified weakly
  ticketPlan.output = {
    ...ticketPlan.output,
    category: triage.output?.category || ticketPlan.output?.category,
    priority: triage.output?.priority || ticketPlan.output?.priority,
    audience: triage.output?.audience || ticketPlan.output?.audience,
    area: triage.output?.area || ticketPlan.output?.area,
    title: triage.output?.title || ticketPlan.output?.title,
    body: message,
  };

  await logAiJob(strapi, {
    jobType: 'open_ticket',
    result: ticketPlan,
    message,
    channel: input.channel || 'system',
    shopId: input.shopId,
  });

  let status = 'triaged';
  let proposal: JobResult | null = null;

  if (category === 'bug') {
    const area = String(ticketPlan.output?.area || 'frontend');
    const jobType = area === 'backend' ? 'propose_backend_fix' : 'propose_frontend_fix';
    proposal = await runAiJob(strapi, { jobType, message });
    status = 'awaiting_approval';
    ticketPlan.output = {
      ...ticketPlan.output,
      assignedAgent: proposal.agentId,
      proposedFix: proposal.output,
    };
  } else if (category === 'improvement' || category === 'idea' || category === 'ux') {
    status = 'triaged';
    ticketPlan.output = {
      ...ticketPlan.output,
      assignedAgent: 'tomi',
    };
  }

  const ticket = await createTicketFromResult(strapi, ticketPlan, {
    reporterName: input.reporterName,
    reporterRole: input.reporterRole,
    shopId: input.shopId,
    status,
  });

  if (proposal && ticket?.documentId) {
    await strapi.documents('api::support-ticket.support-ticket').update({
      documentId: ticket.documentId,
      data: {
        status: 'awaiting_approval',
        assignedAgent: proposal.agentId as any,
        proposedFix: proposal.output as any,
      },
    });
    await logAiJob(strapi, {
      jobType: proposal.agentId === 'segun' ? 'propose_backend_fix' : 'propose_frontend_fix',
      result: proposal,
      message,
      channel: input.channel || 'system',
      shopId: input.shopId,
      ticketId: ticket.documentId,
    });
  }

  return {
    kind: category === 'bug' ? ('bug' as const) : ('improvement' as const),
    triage,
    ticket,
    proposal,
    summary:
      category === 'bug'
        ? `Fola + Tomi logged a bug. ${proposal?.agentId === 'segun' ? 'Segun' : 'Remi'} proposed a fix — awaiting your approval.`
        : `Fola + Tomi logged an improvement ticket (${category}). No auto-fix — review when ready.`,
  };
}

export async function autoOrderDeskJob(
  strapi: Core.Strapi,
  input: { shopId: string; buyerName: string; amount: number; code?: string; quantity?: number },
) {
  const message = `New campus order ${input.code || ''} from ${input.buyerName} · ₦${input.amount} · ${input.quantity || 1} item(s). Move placed → accepted when ready.`;
  const result = await runAiJob(strapi, { jobType: 'order_status', message });
  result.agentId = 'nneka';
  result.title = 'New order on desk';
  result.summary = `Nneka: new order from ${input.buyerName} · ₦${Number(input.amount).toLocaleString('en-NG')}. Seller should accept on Orders.`;
  result.output = {
    ...result.output,
    shopId: input.shopId,
    code: input.code,
    auto: true,
  };
  await logAiJob(strapi, {
    jobType: 'order_status',
    result,
    message,
    channel: 'system',
    shopId: input.shopId,
  });
  return result;
}

function isPendingStallEscalation(job: { title?: string | null; escalateReason?: string | null }) {
  const title = String(job.title || '');
  const reason = String(job.escalateReason || '');
  return /pending stall/i.test(title) || /waiting for approval/i.test(reason) || /cash paid/i.test(reason);
}

/** Close Dayo’s escalated “pending stall” jobs after approve / Squad auto-live. */
export async function resolvePendingStallJobs(
  strapi: Core.Strapi,
  input: { shopId: string; summary: string },
) {
  const jobs = await strapi.documents('api::ai-job.ai-job').findMany({
    filters: {
      shop: { documentId: input.shopId },
      status: 'escalated',
    },
    limit: 30,
  });
  for (const job of jobs) {
    if (!isPendingStallEscalation(job)) continue;
    await strapi.documents('api::ai-job.ai-job').update({
      documentId: job.documentId,
      data: {
        status: 'done',
        escalateToOwner: false,
        escalateReason: '',
        summary: input.summary,
      },
    });
  }
}

export async function autoPendingStallJob(
  strapi: Core.Strapi,
  input: { shopId: string; shopName: string },
) {
  const message = `New stall pending approval: ${input.shopName}`;
  const result = await runAiJob(strapi, { jobType: 'pulse_digest', message });
  result.agentId = 'dayo';
  result.title = 'Pending stall';
  result.summary = `Dayo: “${input.shopName}” is pending. Cash stays in the Oja queue; Squad payment can auto-approve.`;
  result.status = 'escalated';
  result.escalateToOwner = true;
  result.escalateReason = `${input.shopName} waiting for approval`;
  await logAiJob(strapi, {
    jobType: 'pulse_digest',
    result,
    message,
    channel: 'system',
    shopId: input.shopId,
  });
  return result;
}

/** Cash plan paid — still needs human approve; refresh the open escalation. */
export async function markPendingStallCashPaid(
  strapi: Core.Strapi,
  input: { shopId: string; shopName: string },
) {
  const jobs = await strapi.documents('api::ai-job.ai-job').findMany({
    filters: {
      shop: { documentId: input.shopId },
      status: 'escalated',
    },
    limit: 30,
  });
  let touched = 0;
  for (const job of jobs) {
    if (!isPendingStallEscalation(job)) continue;
    await strapi.documents('api::ai-job.ai-job').update({
      documentId: job.documentId,
      data: {
        title: 'Pending stall · cash paid',
        summary: `Dayo: “${input.shopName}” paid cash. Approve live when ready.`,
        escalateReason: `${input.shopName} cash paid — waiting for Oja approval`,
        escalateToOwner: true,
      },
    });
    touched += 1;
  }
  if (touched) return;

  const result: JobResult = {
    agentId: 'dayo',
    title: 'Pending stall · cash paid',
    status: 'escalated',
    summary: `Dayo: “${input.shopName}” paid cash. Approve live when ready.`,
    output: { shopId: input.shopId, auto: true, cashPaid: true },
    escalateToOwner: true,
    escalateReason: `${input.shopName} cash paid — waiting for Oja approval`,
  };
  await logAiJob(strapi, {
    jobType: 'pulse_digest',
    result,
    message: `Cash paid, awaiting approval: ${input.shopName}`,
    channel: 'system',
    shopId: input.shopId,
  });
}

export async function autoApprovedStallJob(
  strapi: Core.Strapi,
  input: { shopId: string; shopName: string; how: 'oja' | 'squad' },
) {
  const howLabel = input.how === 'squad' ? 'Squad payment (auto)' : 'Oja admin';
  const message = `Stall approved: ${input.shopName} via ${howLabel}`;
  const result: JobResult = {
    agentId: 'dayo',
    title: 'Stall approved',
    status: 'done',
    summary: `Dayo: “${input.shopName}” is live (${howLabel}).`,
    output: { shopId: input.shopId, how: input.how, auto: true },
    escalateToOwner: false,
  };
  await resolvePendingStallJobs(strapi, {
    shopId: input.shopId,
    summary: `Resolved — ${input.shopName} approved (${howLabel}).`,
  });
  await logAiJob(strapi, {
    jobType: 'pulse_digest',
    result,
    message,
    channel: 'system',
    shopId: input.shopId,
  });
  return result;
}

export async function autoLowStockJob(
  strapi: Core.Strapi,
  input: { shopId: string; productName: string; stock: number; lowStockAt: number },
) {
  const message = `Low stock: ${input.productName} has ${input.stock} left (alert at ${input.lowStockAt}).`;
  const result = await runAiJob(strapi, { jobType: 'listing_draft', message });
  result.agentId = 'kemi';
  result.title = 'Low stock alert';
  result.status = 'done';
  result.summary = `Kemi: “${input.productName}” is low (${input.stock}). Restock on Items.`;
  result.output = { ...result.output, auto: true, stock: input.stock };
  await logAiJob(strapi, {
    jobType: 'listing_draft',
    result,
    message,
    channel: 'system',
    shopId: input.shopId,
  });
  return result;
}

export async function autoPulseIfStale(strapi: Core.Strapi) {
  const since = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const recent = await strapi.documents('api::ai-job.ai-job').findMany({
    filters: {
      jobType: 'pulse_digest',
      createdAt: { $gte: since },
    },
    limit: 1,
  });
  if (recent.length) return null;
  const result = await runAiJob(strapi, { jobType: 'pulse_digest', message: 'Campus pulse today' });
  await logAiJob(strapi, {
    jobType: 'pulse_digest',
    result,
    message: 'Campus pulse today',
    channel: 'system',
  });
  return result;
}
