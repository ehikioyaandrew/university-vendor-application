import type { Core } from '@strapi/strapi';
import { emitAdminPulse } from '../realtime/socket';
import { runAiJob } from './run';
import type { JobResult } from './support';

function jobCode() {
  return `AI${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
}

function ticketCode() {
  return `TKT${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

function developerAssignee(area: string) {
  if (area === 'backend') return 'segun' as const;
  if (area === 'both') return 'remi' as const;
  return 'remi' as const;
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
    fallbackBody?: string;
  },
) {
  const out = result.output || {};
  const body = String(out.body || meta.fallbackBody || '').trim();
  if (!body) {
    strapi.log.warn('createTicketFromResult skipped: empty body');
    return null;
  }
  const assigned = String(out.assignedAgent || 'tomi');
  const category = String(out.category || 'other');
  const area = String(out.area || 'frontend');
  try {
    return await strapi.documents('api::support-ticket.support-ticket').create({
      data: {
        code: ticketCode(),
        title: String(out.title || result.title || 'Campus ticket').slice(0, 120),
        body,
        audience: (out.audience as any) || 'unknown',
        category: (category as any) || 'other',
        area: (area as any) || 'frontend',
        priority: (out.priority as any) || 'medium',
        status: (meta.status as any) || 'awaiting_approval',
        assignedAgent: (['fola', 'tomi', 'remi', 'segun', 'pawpaw', 'none'].includes(assigned)
          ? assigned
          : 'remi') as any,
        proposedFix: out.proposedFix as any,
        reporterName: meta.reporterName || '',
        reporterRole: meta.reporterRole || '',
        ...(meta.shopId ? { shop: meta.shopId } : {}),
      },
    });
  } catch (err) {
    strapi.log.error(`createTicketFromResult failed: ${(err as Error)?.message || err}`);
    throw err;
  }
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
      fallbackBody: message,
    });
    emitAdminPulse('ticket:praise');
    return {
      kind: 'praise' as const,
      triage,
      ticket: praiseTicket,
      summary: `Fola logged praise. No fix ticket — Dayo can surface it in pulse.`,
    };
  }

  const ticketPlan = await runAiJob(strapi, { jobType: 'open_ticket', message });
  // Keep Fola's category if Tomi re-classified weakly. Always keep the raw message as body.
  const area = String(triage.output?.area || ticketPlan.output?.area || 'frontend');
  const assignee = developerAssignee(area);
  ticketPlan.output = {
    ...ticketPlan.output,
    category: triage.output?.category || ticketPlan.output?.category || 'improvement',
    priority: triage.output?.priority || ticketPlan.output?.priority || 'medium',
    audience: triage.output?.audience || ticketPlan.output?.audience || 'unknown',
    area,
    title: String(triage.output?.title || ticketPlan.output?.title || message).slice(0, 72),
    body: message,
    assignedAgent: assignee,
    alsoAssign: area === 'both' ? 'segun' : null,
    requiresOwnerApproval: true,
  };

  // Every non-praise item is a developer ticket. Owner must approve before Remi/Segun work.
  const ticket = await createTicketFromResult(strapi, ticketPlan, {
    reporterName: input.reporterName,
    reporterRole: input.reporterRole,
    shopId: input.shopId,
    status: 'awaiting_approval',
    fallbackBody: message,
  });

  if (!ticket?.documentId) {
    throw new Error('Could not create the support ticket — try again.');
  }

  await logAiJob(strapi, {
    jobType: 'open_ticket',
    result: {
      ...ticketPlan,
      summary: `Ticket ${ticket.code} opened for ${assignee} — awaiting owner approval.`,
    },
    message,
    channel: input.channel || 'system',
    shopId: input.shopId,
    ticketId: ticket.documentId,
  });

  emitAdminPulse('ticket:awaiting');

  const who = assignee === 'segun' ? 'Segun' : area === 'both' ? 'Remi + Segun' : 'Remi';
  const kindLabel = category === 'bug' ? 'bug' : 'improvement';
  return {
    kind: category === 'bug' ? ('bug' as const) : ('improvement' as const),
    triage,
    ticket,
    proposal: null,
    summary: `Fola + Tomi opened ${ticket.code} (${kindLabel}) for ${who}. Awaiting your approval — staff do not work until you approve.`,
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

/** Close Dayo’s escalated “pending stall” jobs after approve / Paystack auto-live. */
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
  result.summary = `Dayo: “${input.shopName}” is pending. Cash stays in the Oja queue; Paystack plan payment can auto-approve.`;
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
  input: { shopId: string; shopName: string; how: 'oja' | 'paystack' },
) {
  const howLabel = input.how === 'paystack' ? 'Paystack payment (auto)' : 'Oja admin';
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
  // Ada re-curates the landing shelf when a stall goes live.
  try {
    await autoHomepageIfStale(strapi, true);
  } catch {
    /* non-blocking */
  }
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

const HOMEPAGE_TTL_MS = 6 * 60 * 60 * 1000;

/** Ada re-checks live stalls + student reviews when the homepage shelf is stale. */
export async function autoHomepageIfStale(strapi: Core.Strapi, force = false) {
  if (!force) {
    const since = new Date(Date.now() - HOMEPAGE_TTL_MS).toISOString();
    const recent = await strapi.documents('api::ai-job.ai-job').findMany({
      filters: {
        jobType: { $eq: 'homepage_curate' },
        status: { $eq: 'done' },
        createdAt: { $gte: since },
      } as Record<string, unknown>,
      sort: 'createdAt:desc',
      limit: 1,
    });
    if (recent.length) return recent[0];
  }

  const result = await runAiJob(strapi, {
    jobType: 'homepage_curate',
    message: 'Curate landing stalls and student reviews',
  });
  return logAiJob(strapi, {
    jobType: 'homepage_curate',
    result,
    message: 'Curate landing stalls and student reviews',
    channel: 'system',
  });
}

export async function resolveHomepageShelf(strapi: Core.Strapi) {
  const job = await autoHomepageIfStale(strapi);
  const output = (job?.output || {}) as {
    stallIds?: string[];
    center?: boolean;
    reviews?: Array<{
      documentId: string;
      stars: number;
      comment: string;
      shopId: string;
      shopName: string;
      campus?: string;
      author?: string;
    }>;
    curatedAt?: string;
    agent?: string;
  };

  const stallIds = Array.isArray(output.stallIds) ? output.stallIds.slice(0, 4) : [];
  let stalls: Record<string, unknown>[] = [];
  if (stallIds.length) {
    const found = await strapi.documents('api::shop.shop').findMany({
      filters: { documentId: { $in: stallIds } },
      populate: { university: true, cover: true, products: { populate: ['image'] } },
      limit: 4,
    });
    const byId = new Map(found.map((row) => [row.documentId, row]));
    stalls = stallIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .filter((shop) => shop && (shop.status === 'live' || !shop.status))
      .map((shop) => ({
        documentId: shop!.documentId,
        name: shop!.name,
        spot: shop!.spot,
        opensAt: shop!.opensAt,
        cover: shop!.cover,
        university: shop!.university
          ? {
              documentId: shop!.university.documentId,
              name: shop!.university.name,
              slug: shop!.university.slug,
              location: (shop!.university as { location?: string | null }).location ?? null,
              latitude: (shop!.university as { latitude?: number | null }).latitude ?? null,
              longitude: (shop!.university as { longitude?: number | null }).longitude ?? null,
            }
          : null,
        productCount: Array.isArray(shop!.products) ? shop!.products.length : 0,
      }));
  }

  // If curated IDs went stale (suspended), fall back to a fresh pass once.
  if (stallIds.length && !stalls.length) {
    const refreshed = await autoHomepageIfStale(strapi, true);
    return resolveHomepageFromJob(strapi, refreshed);
  }

  const reviews = Array.isArray(output.reviews) ? output.reviews.slice(0, 6) : [];
  return {
    stalls,
    center: stalls.length === 1,
    reviews,
    curatedAt: output.curatedAt || job?.createdAt || null,
    agent: output.agent || 'Ada',
    summary: job?.summary || '',
  };
}

async function resolveHomepageFromJob(strapi: Core.Strapi, job: any) {
  const output = (job?.output || {}) as {
    stallIds?: string[];
    reviews?: Array<Record<string, unknown>>;
    curatedAt?: string;
    agent?: string;
  };
  const stallIds = Array.isArray(output.stallIds) ? output.stallIds.slice(0, 4) : [];
  const found = stallIds.length
    ? await strapi.documents('api::shop.shop').findMany({
        filters: { documentId: { $in: stallIds } },
        populate: { university: true, cover: true, products: true },
        limit: 4,
      })
    : [];
  const byId = new Map(found.map((row) => [row.documentId, row]));
  const stalls = stallIds
    .map((id) => byId.get(id))
    .filter((shop) => shop && (shop.status === 'live' || !shop.status))
    .map((shop) => ({
      documentId: shop!.documentId,
      name: shop!.name,
      spot: shop!.spot,
      opensAt: shop!.opensAt,
      cover: shop!.cover,
      university: shop!.university
        ? {
            documentId: shop!.university.documentId,
            name: shop!.university.name,
            slug: shop!.university.slug,
            location: (shop!.university as { location?: string | null }).location ?? null,
            latitude: (shop!.university as { latitude?: number | null }).latitude ?? null,
            longitude: (shop!.university as { longitude?: number | null }).longitude ?? null,
          }
        : null,
      productCount: Array.isArray(shop!.products) ? shop!.products.length : 0,
    }));
  return {
    stalls,
    center: stalls.length === 1,
    reviews: Array.isArray(output.reviews) ? output.reviews.slice(0, 6) : [],
    curatedAt: output.curatedAt || job?.createdAt || null,
    agent: output.agent || 'Ada',
    summary: job?.summary || '',
  };
}
