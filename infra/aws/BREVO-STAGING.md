# Staging email and SMS with Brevo

Order notices use Brevo when `BREVO_API_KEY` is set on the staging API.

## Brevo account

1. Create a Brevo account and wait for sending approval.
2. Add and authenticate `ojaoncampus.com`. The DNS records go in Route 53.
3. Verify the sender address used as `BREVO_FROM_EMAIL`, for example `noreply@ojaoncampus.com`.
4. Create an API key under SMTP & API.
5. For password reset and other Strapi mail, copy the SMTP login and SMTP key from the SMTP tab.
6. Register an SMS sender ID for Nigeria. Use letters only, 3 to 11 characters. `OjaCampus` matches the default.
7. Buy SMS credits before order texts can send. Email on the free plan allows 300 sends a day after approval.

## API environment

Add these to the staging API environment, then restart `oja-api`:

```env
BREVO_API_KEY=paste-api-key
BREVO_FROM_EMAIL=noreply@ojaoncampus.com
BREVO_FROM_NAME=Oja
BREVO_REPLY_TO=noreply@ojaoncampus.com
BREVO_SMS_SENDER=OjaCampus
BREVO_SMTP_LOGIN=paste-smtp-login
BREVO_SMTP_KEY=paste-smtp-key
```

## What sends

- Paid order: email and SMS to the stall and the buyer. The buyer message includes the pickup code when one exists.
- Accepted, preparing, ready, collected, and cancelled: email and SMS to the buyer.
- Problem reported: email and SMS to the stall.
- Problem resolved or refunded: email and SMS to the buyer.

SMS goes only to Nigerian mobile numbers saved on the account. A missing phone skips the text and still sends email when an address exists.
