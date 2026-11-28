# Staging CI/CD (GitHub Actions → AWS)

On every push to `main` (and manual **Run workflow**):

1. **Web** — build Angular `staging` → sync `oja-web-staging` → invalidate CloudFront  
2. **API** — SSH to EC2 → `git pull` → `npm ci` / build → `pm2 restart oja-api`

Live URL: https://d1p5mk52tli6ab.cloudfront.net

## 1. IAM deploy user

IAM → Users → Create user `oja-github-deploy` → Attach policy (inline is fine):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "S3WebStaging",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:DeleteObject", "s3:ListBucket", "s3:GetObject"],
      "Resource": [
        "arn:aws:s3:::oja-web-staging",
        "arn:aws:s3:::oja-web-staging/*"
      ]
    },
    {
      "Sid": "CloudFrontInvalidate",
      "Effect": "Allow",
      "Action": ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation", "cloudfront:ListInvalidations"],
      "Resource": "arn:aws:cloudfront::*:distribution/E14A8KPSW2LED"
    }
  ]
}
```

Create **Access key** (CLI) → copy Access key ID + Secret.

## 2. GitHub secrets

Repo → **Settings** → **Secrets and variables** → **Actions** → New repository secret:

| Secret | Value |
|--------|--------|
| `AWS_ACCESS_KEY_ID` | from IAM |
| `AWS_SECRET_ACCESS_KEY` | from IAM |
| `AWS_REGION` | `eu-north-1` |
| `S3_BUCKET_WEB_STAGING` | `oja-web-staging` |
| `CLOUDFRONT_DISTRIBUTION_ID_STAGING` | `E14A8KPSW2LED` |
| `EC2_HOST` | `13.61.214.71` |
| `EC2_USER` | `ec2-user` |
| `EC2_SSH_KEY` | entire `oja-staging.pem` (including `BEGIN` / `END` lines) |
| `EC2_APP_PATH` | `/home/ec2-user/university-vendor-application` |

Confirm `EC2_APP_PATH` with: `pwd` inside the repo on the server.

## 3. EC2 one-time: git can pull

SSH to the box:

```bash
cd ~/university-vendor-application
git remote -v
git status
```

If the GitHub repo is **private**, add a [deploy key](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) (read-only) on the repo, or switch `origin` to HTTPS with a fine-grained PAT stored in the EC2 git credential helper.

```bash
# example: deploy key already on the instance
ssh-keygen -t ed25519 -C "oja-ec2-deploy" -f ~/.ssh/oja_github -N ""
cat ~/.ssh/oja_github.pub
# paste public key in GitHub → Settings → Deploy keys → Allow read
```

`~/.ssh/config`:

```
Host github.com
  IdentityFile ~/.ssh/oja_github
  IdentitiesOnly yes
```

Test: `cd ~/university-vendor-application && git fetch origin main`

Keep `.env` on the server only (never commit). Pipeline does **not** overwrite `.env`.

## 4. Security group (SSH from Actions)

GitHub-hosted runners use changing IPs. For staging, inbound **TCP 22** source `0.0.0.0/0` with **key-only** auth is the simple option (tighten later with SSM).

Your laptop IP can stay as an extra `/32` rule.

## 5. First run

1. Commit + push workflows (and app code) to `main`, **or**  
2. Actions → **Deploy staging** → **Run workflow**

Watch both jobs: **Web → S3 + CloudFront** and **API → EC2**.

## Production

`deploy-production.yml` stays **manual** (`workflow_dispatch`) until a prod bucket/distribution/EC2 exist.
