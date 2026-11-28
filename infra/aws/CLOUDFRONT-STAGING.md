# Staging HTTPS via CloudFront (no domain purchase)

One distribution serves **Angular (S3)** and **Strapi (EC2)** under the free URL:

`https://dXXXXXXXX.cloudfront.net`

AWS issues the certificate on `*.cloudfront.net` automatically. Activate credits cover CloudFront usage; you do **not** buy a domain for this.

Region: **eu-north-1** (Stockholm). Create the distribution in that region’s console context (CloudFront itself is global, but pick Stockholm origins).

## Origins (exact values)

| Origin name | Origin domain | Protocol | Port | Notes |
|-------------|---------------|----------|------|--------|
| `oja-web-s3` | `oja-web-staging.s3-website.eu-north-1.amazonaws.com` | HTTP only | 80 | **Custom** origin (S3 website endpoint — not “S3” OAC) |
| `oja-api-ec2` | `13.61.214.71` | HTTP only | **1337** | Elastic IP of staging API |

## Behaviors (create in this order — more specific paths first)

| Precedence | Path pattern | Origin | Viewer | Cache |
|------------|--------------|--------|--------|--------|
| 0 | `/api*` | `oja-api-ec2` | Redirect HTTP→HTTPS | **CachingDisabled** + origin request **AllViewer** |
| 1 | `/admin*` | `oja-api-ec2` | Redirect HTTP→HTTPS | **CachingDisabled** + **AllViewer** |
| 2 | `/uploads*` | `oja-api-ec2` | Redirect HTTP→HTTPS | CachingDisabled (or CachingOptimized if you prefer) |
| Default | Default `(*)` | `oja-web-s3` | Redirect HTTP→HTTPS | CachingOptimized |

### Default behavior — SPA fallback

Under **Error pages** (or Custom error responses):

| HTTP error | Response page | Response code | TTL |
|------------|---------------|---------------|-----|
| 403 | `/index.html` | 200 | 0 or 10 |
| 404 | `/index.html` | 200 | 0 or 10 |

## Fast path (AWS CLI) — preferred

AWS CLI is installed on this machine. From the repo root, after credentials work:

```powershell
aws sts get-caller-identity
.\infra\aws\create-cloudfront-staging.ps1
```

Config file: `infra/aws/cloudfront-staging-distribution.json`  
Sign in options: `aws configure` (access key) or `aws login` / `aws configure sso`.

## Console clicks (if you prefer the UI)

1. AWS Console → **CloudFront** → **Create distribution**.
2. **Origin**
   - Origin domain: `oja-web-staging.s3-website.eu-north-1.amazonaws.com`
   - Name: `oja-web-s3`
   - Protocol: **HTTP only**
3. **Default cache behavior**
   - Viewer protocol policy: **Redirect HTTP to HTTPS**
   - Allowed methods: GET, HEAD, OPTIONS (enough for static)
   - Cache policy: **CachingOptimized**
4. **Settings**
   - Price class: **Use only North America and Europe** (cheaper) or All
   - Alternate domain (CNAME): leave **empty**
   - Custom SSL certificate: leave **default** (CloudFront certificate)
   - Default root object: `index.html`
5. Create distribution. Wait until status is **Enabled** (5–15 min). Copy **Distribution domain name** (`d….cloudfront.net`) and **Distribution ID**.
6. **Origins** tab → **Create origin**
   - Origin domain: `13.61.214.71`
   - Protocol: HTTP only, **HTTP port 1337**
   - Name: `oja-api-ec2`
7. **Behaviors** tab → **Create behavior** for `/api*`, `/admin*`, `/uploads*` as in the table above (origin `oja-api-ec2`, no caching).
8. **Error pages** → add 403 and 404 → `/index.html` / 200.

## Live staging distribution

| | |
|--|--|
| Domain | `https://d1p5mk52tli6ab.cloudfront.net` |
| ID | `E14A8KPSW2LED` |
| Name | `oja-web-staging` |

Behaviors must use **`/api*`**, **`/admin*`**, **`/uploads*`** (plural — not `/upload/*`).

GitHub secret: `CLOUDFRONT_DISTRIBUTION_ID_STAGING=E14A8KPSW2LED`

## After you have `d….cloudfront.net`

Tell the agent the domain (and distribution ID). Then:

1. Angular `environment.staging.ts` → `apiUrl: 'https://d….cloudfront.net'`
2. Rebuild web + sync to S3; invalidate CloudFront `/*`
3. On EC2 `.env` (and local `apps/api/.env.staging`):

```env
CORS_ORIGIN=https://d….cloudfront.net,http://oja-web-staging.s3-website.eu-north-1.amazonaws.com
PUBLIC_URL=https://d….cloudfront.net
WEB_URL=https://d….cloudfront.net
```

4. `pm2 restart` Strapi on EC2.

## Smoke checks

- `https://d….cloudfront.net` → Oja web (padlock)
- `https://d….cloudfront.net/api/universities` → JSON
- `https://d….cloudfront.net/admin` → Strapi admin

Old links still work until you stop using them:

- `http://oja-web-staging.s3-website.eu-north-1.amazonaws.com`
- `http://13.61.214.71:1337`

## GitHub secret (later CI)

`CLOUDFRONT_DISTRIBUTION_ID_STAGING` = the distribution ID from step 5.
