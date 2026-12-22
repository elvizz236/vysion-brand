# VYSION Store

The storefront is hosted as static pages on Vercel. Vercel serverless functions provide the store API; Supabase stores products, settings, inventory, and orders; PayPal handles checkout and payment capture. No long-running Node server is required.

## Set up the backend

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. In Supabase Authentication, create the owner account using an email address you control. Public sign-up is not needed.
4. In the PayPal Developer Dashboard, create an app. Start with a sandbox app and use its client ID and secret.
5. Add these environment variables to the Vercel project (Production and Preview as appropriate):

   | Variable | Value |
   | --- | --- |
   | `SUPABASE_URL` | Supabase project URL |
   | `SUPABASE_ANON_KEY` | Supabase publishable/anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key; server-side only |
   | `ADMIN_EMAILS` | Comma-separated exact email addresses allowed into `/admin` |
   | `PAYPAL_CLIENT_ID` | PayPal app client ID |
   | `PAYPAL_CLIENT_SECRET` | PayPal app secret; server-side only |
   | `PAYPAL_ENV` | `sandbox` while testing, then `live` |
   | `PAYPAL_WEBHOOK_ID` | Webhook ID from the PayPal app |
   | `SITE_URL` | Canonical site origin, for example `https://vysion-brand.vercel.app` |
   | `STORE_ALLOWED_COUNTRIES` | Comma-separated two-letter shipping country codes, for example `US` |

   Never put a PayPal app secret or Supabase service-role key in browser code or commit them to GitHub. Set `ADMIN_EMAILS` to the same email used by the Supabase owner account.

6. In PayPal, add a webhook endpoint at `https://YOUR-DOMAIN/api/paypal/webhook` for:
   - `CHECKOUT.ORDER.APPROVED`
   - `CHECKOUT.ORDER.VOIDED`
   - `PAYMENT.CAPTURE.COMPLETED`

   Copy the webhook ID into `PAYPAL_WEBHOOK_ID`. Configure a separate live app and live webhook before accepting real payments.

## Restore the existing catalog and storefront settings

The previous local SQLite data and uploaded images are ignored by Git and are not present in the Vercel deployment. To copy the eight existing products, saved storefront settings, and local uploaded images into Supabase, run this once from the project folder in PowerShell after creating the schema:

```powershell
npm.cmd install
$env:SUPABASE_URL = "your Supabase project URL"
$env:SUPABASE_SERVICE_ROLE_KEY = "your service-role key"
npm.cmd run import:legacy
```

The importer reads `data/vysion.sqlite` without modifying it and uploads local `public/uploads` images into the public `store-assets` bucket. Keep the service-role key private and remove it from the PowerShell session when finished with `Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY`.

The imported `shippingFee` setting is managed in the admin dashboard. Confirm it and set the allowed shipping countries before enabling checkout.

## Use the store

- Storefront: `/`
- Collection: `/shop`
- Admin: `/admin`
- Product management: create, edit, archive, and manage stock and sizes.
- Brand & footer: upload hero images, drag and zoom the crop with previews, use a full-screen shop hero, and configure social links.
- Checkout: a shopper selects a size and continues to PayPal. Payment is captured by the server after approval; orders appear in the admin dashboard.

Inventory is held for up to three hours while PayPal checkout is pending, then released when PayPal reports a void or the next store API request cleans up expired reservations. The store currently uses USD and does not calculate sales tax. Confirm shipping, tax, refund, privacy, and fulfillment policies before switching the PayPal app to live mode.

## Validate locally

```powershell
npm.cmd test
```
