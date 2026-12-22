# VYSION Store

A framework-free storefront: semantic HTML, responsive CSS and browser JavaScript, backed by a small Node.js server and SQLite. Product images supplied for this project are stored in `public/images/`.

## Run locally

1. Install Node.js 22.5 or newer.
2. Copy `.env.example` to `.env`. Set a private `SESSION_SECRET` to at least 32 random characters and set `ADMIN_PASSWORD`. The downloadable project excludes `.env`; create your own before starting the server.
3. Add PayPal sandbox client credentials to `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET`.
4. Run `npm install`, then `npm run dev`.
5. Open `http://localhost:3000`. To open the private dashboard, use the regular Account sign-in form with the configured admin email and password.

Keep `.env` private and change the admin password before deployment.

## Store management

The dashboard supports catalog editing, custom product categories and multi-image upload, logo and entry-screen image settings, shipping price, order status and analytics from recorded storefront events. The initial catalog contains editable product copy, suggested USD prices and starter stock counts; confirm these with the brand before accepting live orders.

SQLite data is stored in `data/vysion.sqlite`; uploaded images are stored in `public/uploads/`. Back up both locations. Deploy to a Node.js host with a persistent writable disk and keep a single app instance unless you migrate storage/database to shared services. This local-disk setup is not suitable for ephemeral/serverless hosting.

## PayPal and production

PayPal is sandbox-first. Create a PayPal developer sandbox app and add its client ID and secret to the server-only `.env`. Set `PAYPAL_ENV=sandbox` and `BASE_URL` to the public HTTPS address when testing through a deployed sandbox. For real payments, add live app credentials and deliberately change `PAYPAL_ENV=live` only after a successful sandbox purchase. Never put PayPal secrets in `public/` or browser code.

Use HTTPS in production, a unique secret `SESSION_SECRET`, a strong admin password, persistent backups and a host that supports Node.js 22.5+. The app sets secure, HTTP-only session cookies when `NODE_ENV=production`. Refunds must be completed in PayPal; changing an order to cancelled in the dashboard only changes the store status.
