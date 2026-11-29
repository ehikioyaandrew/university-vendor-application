/**
 * Normalize homepage slide media values so Strapi admin sees a consistent
 * single-media array payload even for records written before the fix.
 *
 * Usage:
 *   node scripts/cleanup-homepage-media.cjs
 */
async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  try {
    const slides = await app.documents('api::homepage-slide.homepage-slide').findMany({
      limit: 200,
      sort: { updatedAt: 'desc' },
      populate: { image: true },
    });

    let scanned = 0;
    let fixed = 0;
    let skipped = 0;

    for (const slide of slides) {
      scanned += 1;
      const mediaId = firstMediaId(slide.image);
      if (mediaId == null) {
        skipped += 1;
        continue;
      }

      await app.documents('api::homepage-slide.homepage-slide').update({
        documentId: slide.documentId,
        data: { image: [mediaId] },
      });
      fixed += 1;
      console.log(`fixed ${slide.documentId} -> media ${mediaId}`);
    }

    console.log(`homepage slide media cleanup done: scanned=${scanned} fixed=${fixed} skipped=${skipped}`);
  } finally {
    await app.destroy();
  }
}

function firstMediaId(value) {
  if (value == null || value === '') return null;
  if (Array.isArray(value)) {
    return firstMediaId(value[0]);
  }
  if (typeof value === 'object') {
    return value.id ?? value.documentId ?? null;
  }
  return value;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
