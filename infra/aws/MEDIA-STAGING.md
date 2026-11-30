# Staging media on S3 (durable uploads)

Strapi uploads used to sit on the **EC2 disk** (`public/uploads`). That is fine for quick tests, but files can vanish if the instance is replaced.

Wire media to a **dedicated S3 bucket** (not the Angular web bucket — CI `aws s3 sync --delete` would wipe seller photos).

## 1. Create bucket (console)

Region: **eu-north-1**

| Setting | Value |
|---------|--------|
| Bucket name | `oja-media-staging` |
| Block Public Access | turn **off** “Block all” *or* keep blocks and serve only via CloudFront OAC (advanced) |
| Object Ownership | **Bucket owner enforced** (ACLs off) — leave `AWS_ACL` empty in `.env` |
| Bucket policy | allow public `s3:GetObject` on `oja-media-staging/*` (simple staging) |

Example policy (public read — staging only):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadGetObject",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::oja-media-staging/*"
    }
  ]
}
```

IAM user used by Strapi also needs `s3:PutObject`, `s3:DeleteObject`, `s3:GetObject`, `s3:ListBucket` on that bucket.

## 2. CloudFront behavior

Add origin: S3 **REST** endpoint for `oja-media-staging` (or S3 website — REST + OAC preferred later).

| Path pattern | Origin | Notes |
|--------------|--------|--------|
| `/media*` | media bucket | Matches Strapi `AWS_CDN_ROOT_PATH=media` |

**Angular note:** the app build must **not** emit hashed fonts/CSS assets under `/media/`
(default Angular `outputPath.media`). That path is reserved for Strapi uploads on CF.
This repo sets `outputPath.media` to `fonts` in `apps/web/angular.json`.
| `/upload*` | EC2 API | Media Library + content-api upload (POST allowed) |
| `/uploads*` | EC2 API | Legacy local files (GET) |
| `/users-permissions*` | EC2 API | Strapi admin Roles / plugin UI |
| `/admin*` `/api*` | EC2 API | Admin + public API |

**WAF note (staging):** AWS managed WAF on the distribution blocks multipart uploads
(`SizeRestrictions_BODY` → CloudFront HTML 403 “Request blocked”). For staging, either
disable WAF on the distribution, or set `SizeRestrictions_BODY` / `CrossSiteScripting_BODY`
to **Count**. Do not leave upload broken behind WAF defaults.

**Error pages:** Do **not** map 403/404 → `/index.html` on this distribution while API
and admin share the same hostname — that turns API failures into HTML and breaks uploads
(“Failed to parse upload response”). Prefer S3 website error document for the SPA only,
or a separate web distribution.

## 3. EC2 / `.env.staging` on the API

```env
AWS_REGION=eu-north-1
AWS_ACCESS_KEY_ID=…
AWS_SECRET_ACCESS_KEY=…
AWS_BUCKET=oja-media-staging
AWS_CDN_URL=https://d1p5mk52tli6ab.cloudfront.net
AWS_CDN_ROOT_PATH=media
AWS_ACL=
```

Leave `AWS_ACL` empty. Do **not** set `public-read` if Object Ownership is “ACLs disabled”.

Then:

```bash
cd ~/university-vendor-application/apps/api   # or your deploy path
npm ci
npm run build
pm2 restart all
```

Locally, leave `AWS_BUCKET` blank → still uses `public/uploads`.

## 4. Smoke check

1. Strapi Admin → Media Library → **Add assets**
2. File URL should look like:  
   `https://d1p5mk52tli6ab.cloudfront.net/media/….jpg`
3. Open that URL in a private window — image loads
4. Rebuild EC2 later — that image still loads (it’s on S3)

## Notes

- Existing local `/uploads/…` files are **not** moved automatically. Re-upload or sync once if you care about them.
- Hero `/hero/*.jpg` files remain on the **web** S3 bucket (static Angular assets), not Media Library.
- Seller uploads use `POST /api/shops/mine/upload` and land in Media Library under
  **Stalls → {Shop name (id…)}**, with S3 keys under `media/shops/{documentId}/`.
  Generic `POST /api/upload` still goes to **API Uploads** (admin homepage, etc.).
