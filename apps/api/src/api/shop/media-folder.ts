/**
 * Media Library folders per stall: Home → Stalls → {Shop name (id…)}
 * Used so cover/product/receipt uploads stay grouped in Strapi admin.
 */

const STALLS_ROOT = 'Stalls';
const FOLDER_UID = 'plugin::upload.folder';

type ShopLike = {
  documentId: string;
  name?: string | null;
};

function shopFolderName(shop: ShopLike) {
  const label = String(shop.name || 'Stall')
    .trim()
    .replace(/[\\/]/g, '-')
    .slice(0, 56);
  const tag = shop.documentId.slice(0, 8);
  return `${label || 'Stall'} (${tag})`;
}

async function findChildFolder(strapi: any, name: string, parentId: number | null) {
  return strapi.db.query(FOLDER_UID).findOne({
    where: {
      name,
      ...(parentId == null ? { parent: { $null: true } } : { parent: parentId }),
    },
  });
}

export async function ensureStallsRootFolder(strapi: any) {
  const folderService = strapi.plugin('upload').service('folder');
  const existing = await findChildFolder(strapi, STALLS_ROOT, null);
  if (existing) return existing;
  return folderService.create({ name: STALLS_ROOT, parent: null });
}

/** Ensure (and return) the Media Library folder for this stall. */
export async function ensureShopMediaFolder(strapi: any, shop: ShopLike) {
  const folderService = strapi.plugin('upload').service('folder');
  const root = await ensureStallsRootFolder(strapi);
  const name = shopFolderName(shop);
  const existing = await findChildFolder(strapi, name, root.id);
  if (existing) return existing;

  // Older folder may still use a previous shop name — match by documentId tag.
  const siblings = await strapi.db.query(FOLDER_UID).findMany({
    where: { parent: root.id },
    limit: 500,
  });
  const tag = `(${shop.documentId.slice(0, 8)})`;
  const byTag = siblings.find((row: { name?: string }) => String(row.name || '').endsWith(tag));
  if (byTag) {
    if (byTag.name !== name) {
      return strapi.db.query(FOLDER_UID).update({
        where: { id: byTag.id },
        data: { name },
      });
    }
    return byTag;
  }

  return folderService.create({ name, parent: root.id });
}

/** S3 key prefix under AWS_CDN_ROOT_PATH (e.g. media/shops/{id}/…). */
export function shopMediaPath(shop: ShopLike) {
  return `shops/${shop.documentId}`;
}
