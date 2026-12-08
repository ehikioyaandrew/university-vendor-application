# Oja

Campus marketplace for students and stall sellers: browse what’s open, order for pickup, and run a stall with Squad payouts.

Monorepo for the **Angular** web app and **Strapi** API.

## Live environments

| | URL |
|---|---|
| Staging web | https://staging.ojaoncampus.com |
| Staging API / admin | https://api-staging.ojaoncampus.com/admin |
| Production web | https://ojaoncampus.com |
| Production API / admin | https://api.ojaoncampus.com/admin |

Staging deploys automatically on merge to `main` (when `apps/web`, `apps/api`, or related paths change). Production deploy is **manual** only: GitHub Actions → **Deploy production**.

## Stack

- **Web:** Angular 19, PrimeNG  
- **API:** Strapi 5, PostgreSQL  
- **Infra:** AWS (EC2, RDS, S3, CloudFront, SES, Route 53) — see `infra/aws/`

## Repo layout

```
apps/web     Angular front end
apps/api     Strapi back end
infra/aws    Staging/production AWS notes (CloudFront, SES, pipeline, …)
.github      CI + deploy workflows
```

## Local development

### Prerequisites

- Node.js 22+
- Docker (for Postgres)

### 1. Database

```bash
npm run db
```

Starts Postgres on `localhost:5432` (`oja` / `oja` / database `oja`).

### 2. API env

```bash
cp apps/api/.env.example apps/api/.env
# Set DATABASE_* and any SMTP / AWS keys you need
```

### 3. Install & run

```bash
npm --prefix apps/api ci
npm --prefix apps/web ci
npm run dev
```

- Web: http://localhost:4200  
- API: http://localhost:1337  
- Strapi admin: http://localhost:1337/admin  

By default, local web can point at the staging API (`apps/web/src/environments/environment.ts`). Point `apiUrl` at `http://127.0.0.1:1337` when testing API changes locally.

### Useful scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | API + web together |
| `npm run crew:build:web` | Staging Angular build (before FE PRs) |
| `npm run crew:build:api` | Strapi build (before BE PRs) |
| `npm run crew:prepr` | Both builds |

## Deploys & PRs

1. Branch from `main`  
2. Local build before opening a PR (`crew:build:web` / `crew:build:api` / `crew:prepr` as appropriate)  
3. Open a GitHub PR → merge after review  
4. Merge to `main` triggers **staging** deploy  
5. **Production** only via manual workflow after secrets are set  

Ops notes: `infra/aws/PIPELINE.md`, `infra/aws/CLOUDFRONT-STAGING.md`, `infra/aws/EMAIL-STAGING.md`, `infra/aws/PRODUCTION.md`.

## Doors

- **Student** — browse stalls, cart, checkout  
- **Seller** — stall dashboard, listings, orders (login is phone-based; password reset prefers email when `contactEmail` is set, SMS fallback if Squad SMS is on)  
- **Ops** — campus admin at `/ops` (separate from Strapi `/admin`)

## License

Private repository. All rights reserved.
