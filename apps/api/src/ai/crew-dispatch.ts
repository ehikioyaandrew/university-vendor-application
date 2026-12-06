import type { Core } from '@strapi/strapi';
import { emitAdminPulse } from '../realtime/socket';

type TicketRow = {
  documentId: string;
  code?: string | null;
  title?: string | null;
  body?: string | null;
  area?: string | null;
  category?: string | null;
  priority?: string | null;
  assignedAgent?: string | null;
  ownerNote?: string | null;
  proposedFix?: unknown;
};

function jobCode() {
  return `AI${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
}

/** Who should implement after owner approve. */
export function agentsForApprovedTicket(ticket: TicketRow): Array<'remi' | 'segun'> {
  const area = String(ticket.area || '').toLowerCase();
  const assigned = String(ticket.assignedAgent || '').toLowerCase();
  if (area === 'both') return ['remi', 'segun'];
  if (area === 'backend' || assigned === 'segun') return ['segun'];
  if (area === 'frontend' || assigned === 'remi') return ['remi'];
  if (assigned === 'segun') return ['segun'];
  return ['remi'];
}

function buildJobInput(ticket: TicketRow, agentId: 'remi' | 'segun') {
  const who = agentId === 'segun' ? 'Segun' : 'Remi';
  const build = agentId === 'segun' ? 'npm run crew:build:api' : 'npm run crew:build:web';
  return [
    `${who}: implement approved ticket ${ticket.code}.`,
    `Title: ${ticket.title || ''}`,
    `Area: ${ticket.area || 'other'} · Category: ${ticket.category || 'other'}`,
    ticket.ownerNote ? `Owner note: ${ticket.ownerNote}` : '',
    '',
    String(ticket.body || '').trim(),
    '',
    'Ship protocol: branch from main → implement → local build must pass → open GitHub PR.',
    `Build: ${build}`,
    'Do not push to main. Merge still waits for the human owner.',
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .trim();
}

async function postCrewWebhook(strapi: Core.Strapi, payload: Record<string, unknown>) {
  const url = String(process.env.OJA_CREW_DISPATCH_WEBHOOK_URL || '').trim();
  if (!url) {
    strapi.log.info('crew-dispatch: OJA_CREW_DISPATCH_WEBHOOK_URL unset — jobs queued only');
    return { ok: false as const, skipped: true as const };
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  const secret = String(process.env.OJA_CREW_DISPATCH_SECRET || '').trim();
  if (secret) headers.authorization = `Bearer ${secret}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      strapi.log.warn(`crew-dispatch webhook ${res.status}: ${text.slice(0, 240)}`);
      return { ok: false as const, skipped: false as const, status: res.status };
    }
    return { ok: true as const, skipped: false as const, status: res.status };
  } catch (err) {
    strapi.log.warn(`crew-dispatch webhook failed: ${(err as Error)?.message || err}`);
    return { ok: false as const, skipped: false as const };
  }
}

/**
 * After owner approve: queue Remi/Segun implement_ticket jobs and POST the crew webhook
 * (Cursor Automation / Cloud Agent) when OJA_CREW_DISPATCH_WEBHOOK_URL is set.
 */
export async function dispatchApprovedTicket(strapi: Core.Strapi, ticket: TicketRow) {
  const agents = agentsForApprovedTicket(ticket);
  const jobs: Array<Record<string, unknown>> = [];

  for (const agentId of agents) {
    const created = await strapi.documents('api::ai-job.ai-job').create({
      data: {
        code: jobCode(),
        jobType: 'implement_ticket',
        agentId,
        status: 'queued',
        title: `Implement ${ticket.code}`,
        input: buildJobInput(ticket, agentId),
        summary: `Queued for ${agentId === 'segun' ? 'Segun' : 'Remi'} after owner approve — local-build + PR.`,
        output: {
          event: 'ticket.approved',
          ticketCode: ticket.code,
          ticketId: ticket.documentId,
          area: ticket.area || 'other',
          category: ticket.category || 'other',
          priority: ticket.priority || 'medium',
          assignedAgent: agentId,
          ownerNote: ticket.ownerNote || '',
          proposedFix: (ticket.proposedFix ?? null) as any,
          buildCommand: agentId === 'segun' ? 'npm run crew:build:api' : 'npm run crew:build:web',
          protocol: [
            'branch from main',
            'implement the ticket',
            'local build must pass',
            'open GitHub PR',
            'wait for owner merge (merge deploys staging)',
          ],
        } as any,
        channel: 'system',
        escalateToOwner: false,
        ticket: ticket.documentId,
      },
    });
    jobs.push({
      documentId: created.documentId,
      code: created.code,
      agentId,
      status: created.status,
      jobType: 'implement_ticket',
    });
  }

  const payload = {
    event: 'ticket.approved',
    ticket: {
      documentId: ticket.documentId,
      code: ticket.code,
      title: ticket.title,
      body: ticket.body,
      area: ticket.area || 'other',
      category: ticket.category || 'other',
      priority: ticket.priority || 'medium',
      assignedAgent: ticket.assignedAgent || agents[0],
      agents,
      ownerNote: ticket.ownerNote || '',
      proposedFix: ticket.proposedFix ?? null,
    },
    jobs,
    instructions:
      'Act as Remi (FE) and/or Segun (BE). Implement the approved ticket on a branch from main, run the matching crew build, open a GitHub PR. Do not merge. Do not push to main.',
  };

  const webhook = await postCrewWebhook(strapi, payload);
  emitAdminPulse(`crew:dispatch:${ticket.code}`);

  return { agents, jobs, webhook };
}
