# Leather House POS

Point of sale for Leather House and its two shops, Deen Leather and Liberty Rexine: tills, warehouse and admin portals, stock, purchasing, customer credit and reports.
It keeps working without internet and syncs when the connection is back.

- **App**: React + Vite, in `src/`
- **Server**: one Cloudflare Worker, in `worker/`, which also serves the app
- **Database**: Cloudflare D1, tables in `migrations/`
- **Google Drive**: bills, reports, photos, uploads and backups; the nightly one runs at 1:00 am Sri Lanka time
- **Print helper**: `print-helper/`, for Windows printers; the app offers `public/downloads/DeenLeatherPrintHelper.zip`

## Run it on your computer

```
npm install
copy .dev.vars.example .dev.vars
npm run build
npm run dev:api
```

Open http://localhost:8787. While changing screens, also run
`npm run dev` and use http://localhost:5173, which updates as you edit.

`npm run check` checks types and `npm test` tests the server.

## Put it online

1. The D1 database already exists and its id is in `wrangler.jsonc`. For a new account, run
   `npx wrangler d1 create deen-leather-pos --location apac` and change `account_id` and `database_id` there.
2. Connect Google Drive (below).
3. `npm run deploy`
4. Open the site straight away and choose the starting password: the first visitor sets it.

If Cloudflare builds from GitHub, use build command `npm run build` and deploy command
`npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.

## Google Drive

Free (15 GB, shared with the account's Gmail) and needs no card. Use the shop's own Google account throughout.

1. In console.cloud.google.com, in the project **Leather House POS**, enable the **Google Drive API**.
2. OAuth consent screen: app name `Leather House POS`, audience **External**. Then Audience > **Publish app**; without this the
   connection stops after 7 days.
3. Clients > Create client > **Web application**, with the redirect address `https://developers.google.com/oauthplayground`.
4. In developers.google.com/oauthplayground, open the settings, tick **Use your own OAuth credentials** and paste the client ID and
   secret. As scope type `https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send` (only files this app makes, and sending email), then **Authorize APIs**, sign
   in, and **Exchange authorization code for tokens**.
5. In Cloudflare, Workers & Pages > deen-leather-pos > Settings > Variables and Secrets, add as type **Secret**:
   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`.

The admin's **Drive** tab shows these files and can add, rename, move and delete them. Folders marked System are made by the
app. Every settled bill is saved by itself as a document: under `Customer bills` for a saved customer, otherwise under
`Invoices` by month. Exported reports go to `Reports`. Files added directly in Google Drive do not show in the tab, since the
app only reaches what it made.

**Invoices & Quotes** makes invoices from a sale or by hand, and quotations that can become invoices. A new invoice is also
recorded as an unpaid sale unless that is switched off. Each one can be saved as an A4 PDF, printed on A4 or on the receipt
roll, and have payment slips added to it; the PDF is saved in Drive by itself. The letterhead and the numbers of each shop
are set under Settings. PDFs are made in the browser (`src/lib/pdf.ts`).

The server emails the owner through the shop's Gmail (`worker/email.ts`): the monthly report on the 1st and stock alerts, both at
8:00 am. Turn them on or off, change the address and send a test under Settings. This needs the Gmail API enabled in Google Cloud and a
`GOOGLE_REFRESH_TOKEN` made with both scopes, `drive.file` and `gmail.send`.

The search also answers questions. Cloudflare Workers AI only turns the question into filters (`worker/ask.ts`); the app looks up
and adds up its own records (`src/lib/ask.ts`), so nothing but the question leaves the system.

Besides the nightly backup, a complete copy is saved in `Full backups` every Monday and Thursday morning. The newest 3 are
kept; older ones go to Drive's bin once a newer copy is complete. In each, `start.json` plus the `changes-*.json` files in
order are all the shop data.

Files go to **Leather House POS** in that Drive. The folders can be renamed or moved. In `Backups`, `set-N-start.json` is the
starting data and the `set-N-changes-*.json` files are every change after it, in order. D1 can also be put back to any moment of the last 7 days with `npx wrangler d1 time-travel`.

## Sign-in

- The front page has four logins (`src/data/shops.ts`): Deen Leather, Liberty Rexine, Warehouse and Admin. The first visit sets one
  starting password for all four. The admin changes each one in Settings > Logins & Passwords.
- The tax pages are at `/super`, which the front page does not link to. The super admin's password is chosen there on the first
  visit (the admin password allows it once) and only changed there. Tax figures are the recorded sales and expenses.
- `/super` can also hide sales totals on a shop's tills. They are left out, never replaced by another figure, and staff count the
  drawer without seeing what it should hold. The admin portal always shows the true totals.
- The warehouse login counts its stock, sends it to the shops and receives deliveries ordered for it. It shows no costs.
- A shop's or the warehouse's password is asked once per device; after that its box opens with one click, also without internet.
  Changing the shop's password locks all its devices, for example when one is lost.
- The admin can sign in without internet for 30 days on a device that has signed in online.
- Passwords never leave the browser. It derives a key from the password and the server stores only a salted hash of that key.
- Forgot the super admin password: `npx wrangler d1 execute DB --remote --command "DELETE FROM users WHERE username = 'super'"`, then
  open `/super` and choose a new one.
- Forgot the admin password: `npx wrangler d1 execute DB --remote --command "DELETE FROM sessions; DELETE FROM users"`, then open
  the site at once and choose a new starting password. Shop data is not touched.
- Anyone who can open a till's browser tools can read the shop data saved on that device, so protect the Windows login too.
