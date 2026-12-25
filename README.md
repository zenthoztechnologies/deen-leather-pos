# Deen Leather POS

Point of sale for the Deen Leather shops: tills, owner portal, stock, purchasing, customer credit and reports.
It keeps working without internet and syncs when the connection is back.

- **App**: React + Vite, in `src/`
- **Server**: one Cloudflare Worker, in `worker/`, which also serves the app
- **Database**: Cloudflare D1, tables in `migrations/`
- **Google Cloud Storage**: product photos and a nightly backup (1:00 am Sri Lanka time)
- **Print helper**: `print-helper/`, for Windows printers; the app offers `public/downloads/DeenLeatherPrintHelper.zip`

## Run it on your computer

```
npm install
copy .dev.vars.example .dev.vars
npm run build
npm run dev:api
```

Open http://localhost:8787. The setup code is the one in `.dev.vars`. While changing screens, also run
`npm run dev` and use http://localhost:5173, which updates as you edit.

`npm run check` checks types and `npm test` tests the server.

## Put it online

1. The D1 database already exists and its id is in `wrangler.jsonc`. For a new account, run
   `npx wrangler d1 create deen-leather-pos --location apac` and change `account_id` and `database_id` there.
2. Set up Google storage (below) and put the bucket name in `GCS_BUCKET` in `wrangler.jsonc`.
3. Set the secrets: `npx wrangler secret put SETUP_CODE` (a long random text you choose), then the same for
   `GCP_CLIENT_EMAIL` and `GCP_PRIVATE_KEY`.
4. `npm run deploy`
5. Open the site, create the owner account with the setup code, then add the tills in Settings > Staff Accounts.

If Cloudflare builds from GitHub, use build command `npm run build` and deploy command
`npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.

## Google storage

1. In Google Cloud, create a bucket in `us-central1`, `us-east1` or `us-west1` (the regions with a free allowance),
   Standard class, with public access prevention on.
2. Create a service account. On that bucket only, give it the role **Storage Object User**.
3. Create a JSON key for it. `client_email` is `GCP_CLIENT_EMAIL` and `private_key` is `GCP_PRIVATE_KEY`.
   Then delete the file; never commit it.

Backups are in `backups/epoch-N/`: `snapshot.json` is the starting data and the `changes-*.json` files are every change
after it, in order. D1 can also be put back to any moment of the last 7 days with `npx wrangler d1 time-travel`.

## Sign-in

- Passwords never leave the browser. It derives a key from the password and the server stores only a salted hash of that key.
- A device that has signed in online can sign in offline for 30 days.
- Turning off an account or changing its password signs it out everywhere, as soon as the device is online.
- Anyone who can open a till's browser tools can read the shop data saved on that device, so protect the Windows login too.
