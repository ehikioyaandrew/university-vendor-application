import { factories } from '@strapi/strapi';
import type { Core } from '@strapi/strapi';
import { autoHandleFeedback, autoPulseIfStale } from '../../../ai/auto';
import { dispatchApprovedTicket } from '../../../ai/crew-dispatch';
import { publicCrew } from '../../../ai/roster';
import { runAiJob } from '../../../ai/run';
import { emitAdminPulse } from '../../../realtime/socket';

async function requireOjaAdmin(strapi: Core.Strapi, ctx: any) {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized('Log in as an Oja admin');
    return null;
  }
  const full = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: { id: user.id },
    populate: ['role'],
  });
  if (full?.role?.type !== 'oja_admin') {
    ctx.forbidden('Oja admin only');
    return null;
  }
  return full;
}

async function ownedShop(strapi: Core.Strapi, user: { id: number }) {
  const shops = await strapi.documents('api::shop.shop').findMany({
    filters: { owner: { id: user.id } },
    limit: 1,
  });
  return shops[0] ?? null;
}

function jobCode() {
  return `AI${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function titleCategory(value: string) {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 40);
}

/** Find a market aisle by name, or create it so Kemi drafts can land on Drinks etc. */
async function ensureCategory(strapi: Core.Strapi, rawName: string) {
  const name = titleCategory(String(rawName || ''));
  if (name.length < 2) return null;
  const slug = slugify(name);
  const listed = await strapi.documents('api::category.category').findMany({ limit: 200 });
  const hit = listed.find(
    (row) => row.name?.toLowerCase() === name.toLowerCase() || row.slug === slug,
  );
  if (hit) return hit;
  try {
    return await strapi.documents('api::category.category').create({
      data: { name, slug },
    });
  } catch {
    const again = await strapi.documents('api::category.category').findMany({
      filters: { slug: { $eq: slug } },
      limit: 1,
    });
    return again[0] ?? null;
  }
}

function ticketCode() {
  return `TKT${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

async function persistTicketFromResult(
  strapi: Core.Strapi,
  result: Awaited<ReturnType<typeof runAiJob>>,
  meta: { reporterName?: string; reporterRole?: string; shopId?: string },
) {
  const out = result.output || {};
  const title = String(out.title || result.title || 'Campus ticket');
  const body = String(out.body || '');
  if (!body) return null;

  const assigned = String(out.assignedAgent || 'tomi');
  const status =
    result.agentId === 'remi' || result.agentId === 'segun'
      ? 'awaiting_approval'
      : result.agentId === 'tomi'
        ? 'triaged'
        : 'open';

  return strapi.documents('api::support-ticket.support-ticket').create({
    data: {
      code: ticketCode(),
      title,
      body,
      audience: (out.audience as any) || 'unknown',
      category: (out.category as any) || 'other',
      area: (out.area as any) || 'other',
      priority: (out.priority as any) || 'medium',
      status: status as any,
      assignedAgent: (['fola', 'tomi', 'remi', 'segun', 'pawpaw'].includes(assigned)
        ? assigned
        : 'tomi') as any,
      proposedFix:
        result.agentId === 'remi' || result.agentId === 'segun'
          ? (result.output as any)
          : undefined,
      reporterName: meta.reporterName || '',
      reporterRole: meta.reporterRole || '',
      ...(meta.shopId ? { shop: meta.shopId } : {}),
    },
  });
}

export default factories.createCoreController('api::ai-job.ai-job', ({ strapi }) => ({
  async crew(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    // Dayo auto pulse if nothing in the last 6 hours
    await autoPulseIfStale(strapi);

    const openEscalations = await strapi.documents('api::ai-job.ai-job').findMany({
      filters: { status: 'escalated' },
      sort: { createdAt: 'desc' },
      limit: 20,
    });
    const recent = await strapi.documents('api::ai-job.ai-job').findMany({
      sort: { createdAt: 'desc' },
      limit: 40,
      populate: { ticket: true },
    });
    const tickets = await strapi.documents('api::support-ticket.support-ticket').findMany({
      sort: { createdAt: 'desc' },
      limit: 60,
      populate: { shop: true },
    });
    const awaiting = tickets.filter((row) => row.status === 'awaiting_approval');
    const praise = tickets.filter((row) => row.category === 'praise');
    // Approved improvements still open (staff working / PR pending).
    const improvements = tickets.filter(
      (row) =>
        (row.category === 'improvement' || row.category === 'idea' || row.category === 'ux') &&
        row.status === 'approved',
    );
    ctx.body = {
      data: {
        boss: 'pawpaw',
        owner: 'human',
        llmEnabled: Boolean(process.env.OPENAI_API_KEY),
        autoMode: true,
        agents: publicCrew(),
        openEscalations,
        recentJobs: recent,
        tickets,
        awaitingApproval: awaiting,
        praise,
        improvements,
      },
    };
  },

  async jobs(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::ai-job.ai-job').findMany({
      sort: { createdAt: 'desc' },
      limit: 50,
      populate: { shop: true, ticket: true },
    });
    ctx.body = { data: rows };
  },

  async tickets(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const rows = await strapi.documents('api::support-ticket.support-ticket').findMany({
      sort: { createdAt: 'desc' },
      limit: 80,
      populate: { shop: true },
    });
    ctx.body = { data: rows };
  },

  async run(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const body = ctx.request.body?.data ?? {};
    const message = String(body.message || '').trim();
    if (!message) return ctx.badRequest('Tell Pawpaw what to do');

    const created = await strapi.documents('api::ai-job.ai-job').create({
      data: {
        code: jobCode(),
        jobType: body.jobType || 'route',
        agentId: 'pawpaw',
        status: 'running',
        title: 'Running…',
        input: message,
        channel: 'admin',
      },
    });

    const result = await runAiJob(strapi, {
      jobType: body.jobType || 'route',
      message,
      agentId: body.agentId,
    });

    let ticket: any = null;
    if (
      result.agentId === 'fola' ||
      result.agentId === 'tomi' ||
      result.agentId === 'remi' ||
      result.agentId === 'segun'
    ) {
      ticket = await persistTicketFromResult(strapi, result, {
        reporterName: 'Admin desk',
        reporterRole: 'admin',
      });
    }

    // If admin asked for a fix on an existing ticket, attach proposal.
    const ticketId = String(body.ticketId || '').trim();
    if (ticketId && (result.agentId === 'remi' || result.agentId === 'segun')) {
      ticket = await strapi.documents('api::support-ticket.support-ticket').update({
        documentId: ticketId,
        data: {
          status: 'awaiting_approval',
          assignedAgent: result.agentId,
          proposedFix: result.output as any,
        },
      });
    }

    const updated = await strapi.documents('api::ai-job.ai-job').update({
      documentId: created.documentId,
      data: {
        agentId: result.agentId,
        status: result.status,
        title: result.title,
        summary: result.summary,
        output: { ...result.output, resolvedBy: result.agentId } as any,
        escalateToOwner: !!result.escalateToOwner,
        escalateReason: result.escalateReason || '',
        ...(ticket?.documentId ? { ticket: ticket.documentId } : {}),
      },
    });

    emitAdminPulse(`ai:${result.agentId || 'run'}`);
    ctx.body = { data: updated, meta: { result, ticket } };
  },

  async submitFeedback(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const body = ctx.request.body?.data ?? {};
    const message = String(body.message || '').trim();
    if (message.length < 8) return ctx.badRequest('Tell us what went wrong (a bit more detail helps).');

    const full = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { id: user.id },
      populate: ['role'],
    });
    const roleType = full?.role?.type || 'authenticated';
    const audienceHint = roleType === 'customer' ? 'student' : 'vendor';
    const shop = roleType === 'customer' ? null : await ownedShop(strapi, user);

    try {
      const handled = await autoHandleFeedback(strapi, {
        message,
        audienceHint,
        reporterName: full?.displayName || full?.username || 'User',
        reporterRole: audienceHint,
        shopId: shop?.documentId,
        channel: audienceHint === 'student' ? 'buyer' : 'seller',
      });

      if (handled.kind !== 'praise' && !handled.ticket?.documentId) {
        return ctx.badRequest('Feedback was classified but no ticket was created. Try again.');
      }

      emitAdminPulse('ticket:awaiting');
      ctx.body = {
        data: {
          ok: true,
          kind: handled.kind,
          ticket: handled.ticket,
          summary: handled.summary,
        },
      };
    } catch (err) {
      strapi.log.error(`submitFeedback failed: ${(err as Error)?.message || err}`);
      return ctx.badRequest((err as Error)?.message || 'Could not log that feedback as a ticket.');
    }
  },

  async decideTicket(ctx) {
    if (!(await requireOjaAdmin(strapi, ctx))) return;
    const id = ctx.params.id;
    const body = ctx.request.body?.data ?? {};
    const decision = String(body.decision || '').toLowerCase();
    if (!['approve', 'reject', 'done'].includes(decision)) {
      return ctx.badRequest('decision is approve, reject, or done');
    }
    const ticket = await strapi.documents('api::support-ticket.support-ticket').findOne({
      documentId: id,
    });
    if (!ticket) return ctx.notFound('Ticket not found');

    const wasAwaiting =
      ticket.status === 'awaiting_approval' || ticket.status === 'fix_proposed' || ticket.status === 'triaged';
    const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'done';
    const updated = await strapi.documents('api::support-ticket.support-ticket').update({
      documentId: id,
      data: {
        status,
        ownerNote: String(body.note || ticket.ownerNote || ''),
      },
    });

    let dispatch: Awaited<ReturnType<typeof dispatchApprovedTicket>> | null = null;
    if (decision === 'approve' && wasAwaiting) {
      dispatch = await dispatchApprovedTicket(strapi, {
        documentId: ticket.documentId,
        code: ticket.code,
        title: ticket.title,
        body: ticket.body,
        area: ticket.area,
        category: ticket.category,
        priority: ticket.priority,
        assignedAgent: ticket.assignedAgent,
        ownerNote: String(body.note || ticket.ownerNote || ''),
        proposedFix: ticket.proposedFix,
      });
    }

    const who =
      dispatch?.agents?.map((a) => (a === 'segun' ? 'Segun' : 'Remi')).join(' + ') || 'Remi/Segun';
    const webhookNote = dispatch?.webhook?.ok
      ? ' Crew webhook fired.'
      : dispatch?.webhook?.skipped
        ? ' Jobs queued (set OJA_CREW_DISPATCH_WEBHOOK_URL to auto-start Cursor).'
        : dispatch
          ? ' Jobs queued; webhook failed — check API logs.'
          : '';

    await strapi.documents('api::ai-job.ai-job').create({
      data: {
        code: jobCode(),
        jobType: 'escalate',
        agentId: 'pawpaw',
        status: decision === 'approve' ? 'done' : decision === 'reject' ? 'failed' : 'done',
        title: `Owner ${decision}d ${ticket.code}`,
        input: `${decision}: ${ticket.title}`,
        summary: `Pawpaw recorded your ${decision} on ${ticket.code}. ${
          decision === 'approve'
            ? `Queued ${who} implement_ticket job(s) — local-build + PR; merge deploys staging.${webhookNote}`
            : decision === 'reject'
              ? 'Ticket rejected — staff must not work it.'
              : 'Ticket closed.'
        }`,
        channel: 'admin',
        escalateToOwner: false,
        ticket: ticket.documentId,
        output: dispatch
          ? ({
              dispatch: {
                agents: dispatch.agents,
                jobs: dispatch.jobs,
                webhook: dispatch.webhook,
              },
            } as any)
          : undefined,
      },
    });

    ctx.body = { data: updated, meta: { dispatch } };
  },

  async draftListing(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const shop = await ownedShop(strapi, user);
    if (!shop) return ctx.badRequest('Open a stall first');
    const body = ctx.request.body?.data ?? {};
    const message = String(body.message || body.notes || '').trim();
    if (message.length < 4) return ctx.badRequest('Describe the item for Kemi');

    const created = await strapi.documents('api::ai-job.ai-job').create({
      data: {
        code: jobCode(),
        jobType: 'listing_draft',
        agentId: 'kemi',
        status: 'running',
        title: 'Kemi drafting…',
        input: message,
        channel: 'seller',
        shop: shop.documentId,
      },
    });

    const result = await runAiJob(strapi, { jobType: 'listing_draft', message });
    const hint = String((result.output as { categoryHint?: string })?.categoryHint || '').trim();
    const category = hint ? await ensureCategory(strapi, hint) : null;
    const draft = {
      ...(result.output as Record<string, unknown>),
      categoryHint: category?.name || hint || 'Food',
      categoryId: category?.documentId || null,
    };
    const summary = result.summary;

    const updated = await strapi.documents('api::ai-job.ai-job').update({
      documentId: created.documentId,
      data: {
        agentId: result.agentId,
        status: result.status,
        title: result.title,
        summary,
        output: draft as any,
      },
    });

    ctx.body = { data: updated, meta: { draft, summary } };
  },

  /** Public campus desk (Ask Bode) — web widget, not WhatsApp send. */
  async askBode(ctx) {
    const message = String(ctx.request.body?.message || ctx.request.body?.data?.message || '').trim();
    if (message.length < 2) return ctx.badRequest('Ask Bode a short question.');
    if (message.length > 1200) return ctx.badRequest('Keep questions under 1200 characters.');

    const created = await strapi.documents('api::ai-job.ai-job').create({
      data: {
        code: jobCode(),
        jobType: 'whatsapp_reply',
        agentId: 'bode',
        status: 'queued',
        title: 'Ask Bode (web)',
        input: message,
        channel: 'buyer',
      },
    });

    const result = await runAiJob(strapi, {
      jobType: 'whatsapp_reply',
      message,
      agentId: 'bode',
    });

    await strapi.documents('api::ai-job.ai-job').update({
      documentId: created.documentId,
      data: {
        agentId: result.agentId || 'bode',
        status: result.status,
        title: result.title || 'Ask Bode',
        summary: result.summary,
        output: (result.output || {}) as any,
      },
    });

    const out = (result.output || {}) as { reply?: string; handoff?: string | null };
    const reply =
      String(out.reply || '').trim() ||
      // Never surface internal "Pawpaw assigned…" job summaries to the campus desk UI.
      (/assigned|drafted a reply|may hand/i.test(String(result.summary || ''))
        ? ''
        : String(result.summary || '').trim()) ||
      'How far? I’m Bode — ask me about pickup, fees, delivery, or stall plans.';

    ctx.body = {
      data: {
        reply,
        handoff: out.handoff || null,
        jobId: created.documentId,
        agent: 'bode',
      },
    };
  },
}));
