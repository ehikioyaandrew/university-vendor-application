import type { Core } from '@strapi/strapi';

export async function writeAudit(
  strapi: Core.Strapi,
  input: {
    action: string;
    detail?: string;
    actor?: { email?: string; displayName?: string; username?: string } | null;
    shop?: { documentId?: string; name?: string | null } | null;
  },
) {
  try {
    await strapi.documents('api::audit-log.audit-log').create({
      data: {
        action: input.action,
        detail: input.detail || '',
        actorEmail: input.actor?.email || '',
        actorName: input.actor?.displayName || input.actor?.username || '',
        shopName: input.shop?.name || '',
        ...(input.shop?.documentId ? { shop: input.shop.documentId } : {}),
      },
    });
  } catch (error) {
    strapi.log.warn(`Audit log failed: ${(error as Error)?.message || error}`);
  }
}
