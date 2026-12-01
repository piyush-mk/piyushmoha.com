# piyushmoha.com

Source for Piyush Mohapatra's portfolio at https://piyushmoha.com. Static Astro site served by a Cloudflare Worker.
`www-redirect/` is a second Worker that sends piyush-mptra.com, www.piyush-mptra.com and www.piyushmoha.com to piyushmoha.com.

## Run it

```bash
fnm use            # Node 24, from .node-version
npm ci
npm run dev        # http://localhost:4321
npm run build      # static site in dist/, plus a hashed CSP written into dist/_headers
npm run preview    # production build behind the Worker, via wrangler dev
docker compose up --build   # same build from a read-only nginx container on :8080
```

## Where things live

- `src/content/profile.ts`: every fact shown on the site. Edit content here only.
- `src/components/`: one file per section. `src/scripts/`: contour terrain, kinetic type, the agent desk, ⌘K palette, tracking.
- `worker/index.ts`: serves `dist/` and the cookieless analytics endpoint `POST /api/e`.
- `scripts/csp.mjs`: hashes every inline script and style after the build so the CSP never needs `unsafe-inline`.

## Deploy

Every push to `main` deploys from GitHub Actions (`.github/workflows/ci.yml`) once build, secret scan and container scan pass.
It ships the site Worker and the `www-redirect/` Worker. Needs the `production` environment secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the repository variable `DEPLOY_ENABLED=true`.
Manual deploy: `npm run deploy`. `.gitlab-ci.yml` is a dormant mirror of the same pipeline; see [docs/DEPLOY.md](docs/DEPLOY.md).

## Analytics

Cloudflare Web Analytics (cookieless) for page views, plus first-party events written to Workers Analytics Engine:
views, sections, active time, clicks, Core Web Vitals and errors. `npm run stats` (or `npm run stats -- 30`) writes a private report
to `stats.html`; it needs `CF_STATS_TOKEN=...` in `.env.stats`, a token with Account Analytics: Read (add Zone > Analytics: Read for the crawler and raw request tables).
Tag links you share with `?ref=name` to see them under Campaigns.
No cookies, nothing stored on the device, no cross-site identifiers. IP address, network provider and approximate location are kept
with each event until Analytics Engine deletes it (three months), as the About page says. Visitors with Do Not Track or Global Privacy Control send nothing.

## Search

`src/content/schema.ts` holds the structured data; bump `UPDATED` there when content changes. `/llms.txt`, `/sitemap.xml` and `/about` are
generated from `profile.ts`. Keep the `google-site-verification` and `msvalidate.01` tags
in `Base.astro`; Search Console and Bing Webmaster need them to stay verified.
Each deploy pings IndexNow (`scripts/indexnow.mjs`).

The deploy token `github-actions-piyush-mptra` expires on 25 October 2027.
