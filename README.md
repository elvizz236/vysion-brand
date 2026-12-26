# VYSION Store

The storefront is hosted as static pages on Vercel. Vercel serverless functions provide the store API; Supabase stores products, settings, inventory, and orders; Paystack handles hosted checkout, server-side verification, and signed webhooks. New payments are charged in NGN.

## Set up the backend

1. Create a Supabase project.
2. For a new database, run [`supabase/schema.sql`](./supabase/schema.sql). For the existing database, run [`supabase/migrations/20261226_paystack_ngn.sql`](./supabase/migrations/20261226_paystack_ngn.sql) once in the Supabase SQL Editor.
3. In Supabase Authentication, create the owner account using an email address you control. Public sign-up is not needed.
4. In the Paystack Dashboard, use your test secret key while testing, then switch to your live secret key when ready.
5. Add these environment variables to Vercel (Production and Preview as appropriate):

   | Variable | Value |
   | --- | --- |
   | `SUPABASE_URL` | Supabase project URL |
   | `SUPABASE_ANON_KEY` | Supabase publishable/anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key; server-side only |
   | `ADMIN_EMAILS` | Comma-separated exact email addresses allowed into `/admin` |
   | `PAYSTACK_SECRET_KEY` | Paystack secret key (`sk_test_...` for testing, `sk_live_...` for live); server-side only |
   | `PAYSTACK_WEBHOOK_SECRET` | Paystack webhook signing secret (`whsec_...`) |
   | `SITE_URL` | Canonical HTTPS site origin, for example `https://your-domain.com` |

   Never put the Paystack secret key, webhook signing secret, or Supabase service-role key in browser code or commit them to GitHub. Keep all secrets in Vercel environment variables.

6. In Paystack Dashboard, add the webhook URL `https://YOUR-DOMAIN/api/paystack/webhook` and subscribe to `charge.success`. Generate a webhook signing secret and add it as `PAYSTACK_WEBHOOK_SECRET`. Keep `PAYSTACK_SECRET_KEY` configured for transaction initialization and verification.

## Important existing-catalog migration

The previous live store recorded product prices and shipping fees in USD cents. The migration deliberately marks existing products as USD and clears the old shipping fee. It does not guess an exchange rate or silently convert prices.

After running the migration:
- Open `/admin`, edit every existing product, enter its intended new price in NGN, and save it. A product still marked USD cannot be checked out.
- Set a new shipping fee in NGN under Brand & footer and save the settings.
- Check product stock, sizes, and prices before taking live orders.

Order amounts are stored in the existing `*_cents` columns as the smallest currency unit: kobo for NGN. Existing USD orders remain historical records.

## Restore the existing catalog and storefront settings

The previous local SQLite data and uploaded images are ignored by Git and are not present in the Vercel deployment. To copy the eight existing products, saved storefront settings, and local uploaded images into Supabase, run this once from the project folder in PowerShell after creating the schema:

```powershell
npm.cmd install
$env:SUPABASE_URL = "your Supabase project URL"
$env:SUPABASE_SERVICE_ROLE_KEY = "your service-role key"
npm.cmd run import:legacy
```

The importer reads `data/vysion.sqlite` without modifying it and uploads local `public/uploads` images into the public `store-assets` bucket. Keep the service-role key private and remove it from the PowerShell session when finished with `Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY`.

## Use the store

- Storefront: `/`
- Collection: `/shop`
- Admin: `/admin`
- Product management: create, edit, archive, and manage stock and sizes.
- Brand & footer: upload hero images, drag and zoom the crop with previews, use a full-screen shop hero, configure social links, and set NGN shipping.
- Checkout: shoppers enter delivery details and select a size, then are redirected to Paystack hosted checkout. The server verifies the returned reference and signed `charge.success` webhooks before marking an order paid.

Inventory is held for up to three hours while checkout is pending, then released by a later store API request if payment is not confirmed. The store does not calculate sales tax. Confirm shipping, tax, refund, privacy, and fulfilment policies before accepting live payments.

## Validate locally

```powershell
npm.cmd test
```
