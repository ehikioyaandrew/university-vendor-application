# Oja on AWS (staging + production)

## Why AWS (not Azure) for Oja

- **SES** for transactional email (receipts, resets) is the cleanest fit.
- **S3 + CloudFront** for Angular, **App Runner** (or ECS) for Strapi, **RDS Postgres** for data.
- Same pattern scales to other Node/SaaS projects later.
- Use **Azure** only if you already have Microsoft for Startups / Education credits ready and prefer that account — stack still works, but this repo’s pipelines target AWS.

## Free credits to claim

1. [AWS Free Tier](https://aws.amazon.com/free/) — always-on basics while learning.
2. [AWS Activate](https://aws.amazon.com/activate/) — startup credits (apply with Oja pitch + website).
3. If you have a student email: also check Azure for Students; keep AWS as the deploy target for this repo unless you switch later.

Region for this account (AWS free plan lock): **`eu-north-1` (Stockholm)**.  
Do not use Ireland until you upgrade — other commercial regions are blocked.

ECR repo created: **`eja-api`**  
URI example: `ACCOUNT_ID.dkr.ecr.eu-north-1.amazonaws.com/eja-api`

## Target shape

| Piece | Staging | Production |
|-------|---------|------------|
| Web | S3 + CloudFront | S3 + CloudFront |
| API | App Runner (Docker from ECR) | App Runner (separate service) |
| DB | RDS Postgres (small) | RDS Postgres |
| Email | SES sandbox → verified recipients | SES production access + domain |
| CI/CD | GitHub Actions → staging on `main` | Manual workflow + environment approval |

## One-time AWS setup

1. Create AWS account; enable MFA on root; create an IAM admin user (not root for day-to-day).
2. Create ECR repos: `oja-api`, `oja-web` (web optional if you only sync static to S3).
3. Create RDS Postgres: `oja-staging`, later `oja-prod` (private subnet when ready).
4. Create App Runner service from `oja-api` image; inject env from Secrets Manager / App Runner config (copy from `apps/api/.env.staging.example`).
5. Create S3 buckets + CloudFront for staging/prod web; set Angular `environment.*.ts` `apiUrl` to the App Runner URLs.
6. SES: verify domain (or email), create SMTP credentials, set `SMTP_*` on the API. Request production access before real campus mail.
7. Whitelist Squad webhook IP on the API security group / WAF when you go live: `18.133.63.109`.

## GitHub secrets

Repo → Settings → Secrets and variables → Actions:

- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (deploy IAM user: ECR push, S3 sync, CloudFront invalidate)
- `AWS_REGION`
- `ECR_REPOSITORY_API` (e.g. `oja-api`)
- `S3_BUCKET_WEB_STAGING` / `S3_BUCKET_WEB_PRODUCTION`
- `CLOUDFRONT_DISTRIBUTION_ID_STAGING` / `CLOUDFRONT_DISTRIBUTION_ID_PRODUCTION`

Create GitHub Environments **`staging`** and **`production`** (require reviewers on production).

## Local Docker smoke test

```bash
# copy apps/api/.env.staging.example → apps/api/.env.staging and point DB at local compose postgres
docker compose -f docker-compose.aws.yml up --build
```

Web: `http://localhost:8080` · API: `http://localhost:1337`

## Staging HTTPS (live)

- Web + API (HTTPS): https://d1p5mk52tli6ab.cloudfront.net  
- Distribution ID: `E14A8KPSW2LED`  
- Details: [CLOUDFRONT-STAGING.md](./CLOUDFRONT-STAGING.md)

## Automatic deploy (CI/CD)

Push to `main` → GitHub Actions deploys web (S3/CloudFront) + API (EC2/pm2).

**Setup:** [PIPELINE.md](./PIPELINE.md)

## Domains (when ready — optional branding)

- `staging.oja.…` → CloudFront staging  
- `oja.…` → CloudFront prod  
- `api-staging.oja.…` / `api.oja.…` → API  
Point Squad webhook at `https://api.oja.…/api/payments/squad/webhook`
