# Price proxy (Cloudflare Worker)

GitHub Pages only serves static files, so the live prices need this small proxy. It serves the same
`/api/quotes` and `/api/history` endpoints as `server.js`, and only allows browser calls from your Pages site and localhost.

## Deploy (free Cloudflare account)

1. In the Cloudflare dashboard go to **Workers & Pages → Create → Create Worker**, name it `tradepulse-api`, and deploy the default.
2. Click **Edit code**, replace the contents with `src/index.js`, and click **Deploy**.
3. Copy the Worker URL shown (e.g. `https://tradepulse-api.your-name.workers.dev`).

Or with the CLI, from this `worker/` folder: `npx wrangler login` then `npx wrangler deploy`.

## Connect the site

In `js/app.js`, set the `API_BASE` constant near the top:

```js
const API_BASE='https://tradepulse-api.your-name.workers.dev';
```

Commit and push. GitHub Pages republishes in about a minute. Open https://mr-developer-354.github.io/TradePulse/ and check the banner goes away.

## Notes

- To allow another site, set the `ALLOWED_ORIGINS` variable in the Worker settings (comma-separated origins).
- Yahoo Finance's free feed can occasionally rate-limit or block requests from cloud IPs. If prices stop, use `Start.bat` locally.
- The data is the same free Yahoo feed described in the main README. Paper trading only.
