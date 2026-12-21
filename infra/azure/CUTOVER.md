# AWS → Azure cutover (staging)

Do [SETUP.md](./SETUP.md) first. AWS stays up until step 7, so rollback is "flip DNS back".

## 0. Dry run (no downtime)

1. Deploy to Azure with **Deploy staging (Azure)**.
2. Restore a copy of the data (steps 2–4) into Azure and open the Static Web App default
   URL (`*.azurestaticapps.net`). Add that URL to `CORS_ORIGIN` on the API while testing.
3. Check: login (student, stall, ops), market browse, product images, stall upload,
   cart → Paystack **test** checkout, order status updates (Socket.IO), Strapi admin.

## 1. Freeze

Announce a short maintenance window. Stop writes on AWS:

```bash
ssh ec2-user@13.61.214.71 'pm2 stop oja-api'
```

## 2. Database

From the EC2 box (it can already reach RDS). Temporarily allow `13.61.214.71` in the
Azure Postgres firewall.

```bash
pg_dump -Fc --no-owner --no-acl \
  -h oja-stagging.cvec4u4ss758.eu-north-1.rds.amazonaws.com -U oja -d oja -f oja.dump

pg_restore --no-owner --no-acl --clean --if-exists \
  -h oja-pg-staging.postgres.database.azure.com -U ojaadmin -d oja oja.dump
```

Remove the EC2 firewall rule afterwards.

## 3. Media

S3 keys already look like `media/shops/{id}/{hash}.jpg`; Blob keeps the same keys.

```bash
aws s3 sync s3://oja-media-staging ./media-export
az storage blob upload-batch --account-name ojamediastaging -d oja-media -s ./media-export
az storage blob list --account-name ojamediastaging -c oja-media --prefix media/ --num-results 5 -o table
```

Legacy files on the EC2 disk (`apps/api/public/uploads`), if any:

```bash
scp -r ec2-user@13.61.214.71:/home/ec2-user/university-vendor-application/apps/api/public/uploads ./uploads-export
az storage blob upload-batch --account-name ojamediastaging -d oja-media -s ./uploads-export --destination-path uploads
```

## 4. Rewrite media URLs in the database

Run from `apps/api` with the Azure `DATABASE_*` and `AZURE_STORAGE_*` values in an env file.
Dry run first; it prints every table/column it would touch.

```bash
OLD_MEDIA_BASES=https://staging.ojaoncampus.com,https://d1p5mk52tli6ab.cloudfront.net \
  node scripts/azure-rewrite-media-urls.cjs --env-file=.env.azure-staging --include-local-uploads

# then
OLD_MEDIA_BASES=https://staging.ojaoncampus.com,https://d1p5mk52tli6ab.cloudfront.net \
  node scripts/azure-rewrite-media-urls.cjs --env-file=.env.azure-staging --include-local-uploads --apply
```

## 5. Switch the repo (one PR)

- `apps/web/src/environments/environment.staging.ts` → `apiUrl: 'https://api-staging.ojaoncampus.com'`;
  remove the temporary `azure-staging` Angular configuration and its environment file.
- `deploy-staging-azure.yml` → build `--configuration=staging`, add the `push: branches: [main]` trigger.
- `deploy-staging.yml` (AWS) → delete, or reduce to `workflow_dispatch` until AWS is shut down.

## 6. DNS and third parties

| Where | Change to |
|-------|-----------|
| DNS `staging` | CNAME → Static Web App host; add the custom domain on the Static Web App |
| API `CORS_ORIGIN` | `https://staging.ojaoncampus.com` (drop the test URL) |
| Paystack dashboard webhook | `https://api-staging.ojaoncampus.com/api/payments/paystack/webhook` |
| WhatsApp (Meta) webhook | `https://api-staging.ojaoncampus.com/api/whatsapp/webhook` |
| Google OAuth redirect | `https://api-staging.ojaoncampus.com/api/connect/google/callback` |
| Facebook Login redirect | `https://api-staging.ojaoncampus.com/api/connect/facebook/callback` |
| `OJA_CREW_DISPATCH_WEBHOOK_URL` / Automations | any URL that pointed at the CloudFront host |

Smoke-test the checklist from step 0 on `https://staging.ojaoncampus.com`.

## 7. Move DNS off Route 53

`ojaoncampus.com` DNS lives in a Route 53 hosted zone, so it must move before AWS is closed.

1. Export every record: `aws route53 list-resource-record-sets --hosted-zone-id <zone id> > dns-backup.json`
   (TXT for Brevo and Zoho, MX and DKIM for Zoho, Brevo DKIM/DMARC, `staging`, `api-staging`, …).
2. Create an **Azure DNS** zone `ojaoncampus.com` in the `oja-staging` resource group (or use Namecheap
   BasicDNS) and recreate every record. Skip the Route 53 NS/SOA records.
3. Check a few records against the new nameservers, e.g.
   `nslookup -type=MX ojaoncampus.com <new nameserver>`.
4. Namecheap → Domain List → `ojaoncampus.com` → Nameservers → Custom DNS → the Azure DNS nameservers.
5. Keep the Route 53 zone for 48 hours while caches expire, then delete it.

## 8. Decommission AWS (after ~7 quiet days)

Take a final RDS snapshot and keep the `oja.dump` file, then delete in this order:
CloudFront `E14A8KPSW2LED` → EC2 + Elastic IP `13.61.214.71` → RDS `oja-stagging` →
S3 `oja-web-staging` / `oja-media-staging` → ECR `eja-api` → IAM deploy users. Remove the old
AWS secrets from GitHub. Delete the Route 53 hosted zone only after step 7 has settled.

## Rollback

Before step 8: point the `staging` CNAME back to CloudFront, `pm2 start oja-api` on EC2,
and revert the webhook URLs. Anything written on Azure after the cutover would need re-entry.
