import type { Core } from '@strapi/strapi';

export type WaChatMessage = {
  id: string;
  direction: 'inbound' | 'outbound';
  body: string;
  at: string;
  status?: string;
  contactName?: string;
  waMessageId?: string;
  source: 'bode' | 'ops';
};

export type WaChatThread = {
  waFrom: string;
  contactName: string;
  preview: string;
  lastAt: string;
  messageCount: number;
  failed: boolean;
};

type JobRow = {
  documentId: string;
  jobType?: string;
  status?: string;
  input?: string;
  createdAt?: string;
  output?: {
    reply?: string;
    waFrom?: string;
    waMessageId?: string;
    waOutMessageId?: string;
    contactName?: string;
    manual?: boolean;
  } | null;
};

function digits(value: string) {
  return String(value || '').replace(/\D/g, '');
}

/** Pull the customer line out of Bode's "From Name (wa):\n…" prompt. */
export function inboundBodyFromInput(input: string): string {
  const raw = String(input || '');
  const idx = raw.indexOf(':\n');
  if (idx >= 0) return raw.slice(idx + 2).trim();
  return raw.trim();
}

function asJob(row: unknown): JobRow {
  return row as JobRow;
}

export async function loadWhatsAppJobs(strapi: Core.Strapi, limit = 400) {
  const rows = await strapi.documents('api::ai-job.ai-job').findMany({
    filters: {
      channel: 'whatsapp',
      jobType: { $in: ['whatsapp_reply', 'whatsapp_ops_reply'] },
    },
    sort: 'createdAt:desc',
    limit,
  });
  return (rows || []).map(asJob);
}

export function buildThreads(jobs: JobRow[]): WaChatThread[] {
  const byPhone = new Map<
    string,
    {
      waFrom: string;
      contactName: string;
      preview: string;
      lastAt: string;
      messageCount: number;
      failed: boolean;
    }
  >();

  for (const job of jobs) {
    const waFrom = digits(String(job.output?.waFrom || ''));
    if (!waFrom) continue;

    const inbound = inboundBodyFromInput(String(job.input || ''));
    const reply = String(job.output?.reply || '').trim();
    const at = String(job.createdAt || '');
    const name = String(job.output?.contactName || '').trim();
    const preview = reply || inbound || '(no text)';
    const turns = (inbound ? 1 : 0) + (reply ? 1 : job.jobType === 'whatsapp_ops_reply' ? 0 : 0) || 1;

    const existing = byPhone.get(waFrom);
    if (!existing) {
      byPhone.set(waFrom, {
        waFrom,
        contactName: name,
        preview,
        lastAt: at,
        messageCount: turns,
        failed: job.status === 'failed',
      });
      continue;
    }

    existing.messageCount += turns;
    if (name && !existing.contactName) existing.contactName = name;
    if (job.status === 'failed') existing.failed = true;
    // jobs are newest-first; first win keeps lastAt/preview
  }

  return [...byPhone.values()].sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
}

export function buildMessages(jobs: JobRow[], waFrom: string): WaChatMessage[] {
  const phone = digits(waFrom);
  const messages: WaChatMessage[] = [];

  for (const job of jobs) {
    const from = digits(String(job.output?.waFrom || ''));
    if (!from || from !== phone) continue;

    const at = String(job.createdAt || new Date().toISOString());
    const contactName = String(job.output?.contactName || '').trim() || undefined;
    const inbound = inboundBodyFromInput(String(job.input || ''));
    const reply = String(job.output?.reply || '').trim();
    const isOps = job.jobType === 'whatsapp_ops_reply' || !!job.output?.manual;

    if (!isOps && inbound) {
      messages.push({
        id: `${job.documentId}-in`,
        direction: 'inbound',
        body: inbound,
        at,
        status: job.status,
        contactName,
        waMessageId: job.output?.waMessageId,
        source: 'bode',
      });
    }

    if (reply) {
      messages.push({
        id: `${job.documentId}-out`,
        direction: 'outbound',
        body: reply,
        at,
        status: job.status,
        contactName,
        waMessageId: job.output?.waOutMessageId,
        source: isOps ? 'ops' : 'bode',
      });
    } else if (job.status === 'failed' && !isOps) {
      messages.push({
        id: `${job.documentId}-fail`,
        direction: 'outbound',
        body: 'Reply failed — check AI jobs / WhatsApp credentials.',
        at,
        status: 'failed',
        contactName,
        source: 'bode',
      });
    }
  }

  return messages.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
