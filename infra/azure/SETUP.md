# Oja on Azure — one-time setup (staging)

Azure replaces the AWS staging stack. Account and billing belong to **PAVLAB TECHNOLOGIES LTD**.
Cutover steps (data, DNS, webhooks) are in [CUTOVER.md](./CUTOVER.md).

## Target shape

| Piece | AWS today | Azure |
|-------|-----------|-------|
| Web (Angular) | S3 `oja-web-staging` + CloudFront | **Static Web Apps** (Free) — `staging.ojaoncampus.com` |
| API (Strapi) | EC2 `13.61.214.71` + pm2 | **App Service for Linux**, Node 22, plan B1 (scale to B2 if memory is tight) — `api-staging.ojaoncampus.com` |
| Database | RDS Postgres `oja-stagging` | **Azure Database for PostgreSQL – Flexible Server**, Burstable B1ms |
| Media | S3 `oja-media-staging` (`media/…` keys) | **Blob Storage** container `oja-media`, same `media/…` keys |
| Email / SMS | Brevo (SES unused) | Brevo — no change |
| CI/CD | `deploy-staging.yml` (S3 sync + SSH) | `deploy-staging-azure.yml` (Static Web Apps + zip deploy, GitHub OIDC) |

Web and API move to **separate hosts** (Static Web Apps cannot proxy `/api*` on the Free plan).
The Angular app already calls `environment.apiUrl` for API, media, and Socket.IO, and auth uses
the JWT in storage (`jwtManagement: legacy-support`), so cross-origin works with `CORS_ORIGIN`.

## 1. Account (company, not personal)

1. Sign up at [azure.microsoft.com](https://azure.microsoft.com) with a **work account on the company
   Entra tenant** (e.g. `admin@ojaoncampus.com`), not Gmail/Outlook.com.
2. Billing profile: **PAVLAB TECHNOLOGIES LTD**, CAC address, company card.
3. Turn on MFA. Create a second admin user so the company is never locked out by one login.
4. Apply for **Microsoft for Startups** credits with the same account.
5. Create a **budget alert** (Cost Management → Budgets), e.g. ₦/$ monthly cap with email alerts.

## 2. Resources (Azure CLI)

Region: `northeurope` (closest well-supported region to Nigeria for these services;
`uksouth` is a fine alternative — keep everything in one region).

```bash
az login
az account set --subscription "<subscription id>"

RG=oja-staging
LOC=northeurope
az group create -n $RG -l $LOC

# Postgres — match the RDS major version (check with: SELECT version(); on RDS)
az postgres flexible-server create -g $RG -n oja-pg-staging -l $LOC \
  --tier Burstable --sku-name Standard_B1ms --storage-size 32 \
  --version 16 --admin-user ojaadmin --admin-password '<strong password>' \
  --public-access 0.0.0.0   # "allow Azure services"; add your IP / EC2 IP for the migration only
az postgres flexible-server db create -g $RG -s oja-pg-staging -d oja

# Media storage — public read on blobs only (no container listing)
az storage account create -g $RG -n ojamediastaging -l $LOC --sku Standard_LRS \
  --kind StorageV2 --allow-blob-public-access true --min-tls-version TLS1_2
az storage container create --account-name ojamediastaging -n oja-media --public-access blob

# API
az appservice plan create -g $RG -n oja-plan-staging --is-linux --sku B1
az webapp create -g $RG -p oja-plan-staging -n oja-api-staging --runtime "NODE:22-lts"
az webapp config set -g $RG -n oja-api-staging \
  --startup-file "npm run start" --web-sockets-enabled true --always-on true
az webapp update -g $RG -n oja-api-staging --https-only true

# Web
az staticwebapp create -g $RG -n oja-web-staging -l westeurope --sku Free
```

Static Web Apps has a limited region list; its content is served globally anyway.

## 3. API settings

Set every key from `apps/api/.env.azure-staging.example` as an App Service app setting
(Portal → oja-api-staging → Settings → Environment variables), plus:

| Setting | Value |
|---------|-------|
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false` (CI uploads a built zip with `node_modules`) |
| `AZURE_STORAGE_CONNECTION_STRING` | Storage account → Access keys → connection string |

Do **not** set `PORT` — App Service provides it.

Health check: Portal → oja-api-staging → Monitoring → Health check → path `/api/universities`.

## 4. GitHub OIDC (no long-lived Azure keys in GitHub)

```bash
APP_ID=$(az ad app create --display-name oja-github-deploy --query appId -o tsv)
az ad sp create --id $APP_ID
az ad app federated-credential create --id $APP_ID --parameters '{
  "name": "github-staging",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:ehikioyaandrew/university-vendor-application:environment:staging",
  "audiences": ["api://AzureADTokenExchange"]
}'
az role assignment create --assignee $APP_ID --role "Website Contributor" \
  --scope $(az webapp show -g oja-staging -n oja-api-staging --query id -o tsv)
```

GitHub → Settings → Environments → `staging`:

| Kind | Name | Value |
|------|------|-------|
| Secret | `AZURE_CLIENT_ID` | `$APP_ID` |
| Secret | `AZURE_TENANT_ID` | `az account show --query tenantId -o tsv` |
| Secret | `AZURE_SUBSCRIPTION_ID` | `az account show --query id -o tsv` |
| Secret | `AZURE_STATIC_WEB_APPS_API_TOKEN_STAGING` | `az staticwebapp secrets list -n oja-web-staging --query properties.apiKey -o tsv` |
| Variable | `AZURE_WEBAPP_NAME_STAGING` | `oja-api-staging` |
| Variable | `AZURE_API_URL_STAGING` | `https://api-staging.ojaoncampus.com` (or the `*.azurewebsites.net` URL until DNS is set) |

Then run **Actions → Deploy staging (Azure) → Run workflow**.

## 5. Domains

DNS for `ojaoncampus.com` is hosted in **AWS Route 53** today (Namecheap nameservers point to
`ns-…awsdns…`). Add the records below in Route 53 until the DNS move in [CUTOVER.md](./CUTOVER.md).

| Host | Record | Points to |
|------|--------|-----------|
| `api-staging` | CNAME | `oja-api-staging.azurewebsites.net` |
| `asuid.api-staging` | TXT | App Service → Custom domains → domain verification ID |
| `staging` | CNAME | Static Web App default host (`*.azurestaticapps.net`) — **only at cutover** |

Add each custom domain in the portal and enable the free managed certificate.
`api-staging` can be added any time; `staging` moves from CloudFront only during [CUTOVER.md](./CUTOVER.md).

## Rough monthly cost (before credits)

App Service B1 + Postgres B1ms + 32 GB storage + Blob LRS + Static Web Apps Free ≈ **US$30–40**.
