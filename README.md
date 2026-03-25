<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/bf88d161-bdbd-4e67-9c16-54c6df15c6ab

## Run Locally

**Prerequisites:** Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Verification

After starting the app locally, run the checks below from this project directory.

1. Type-check the project:
   `npm run lint`
2. Build for production:
   `npm run build`
3. Run runtime smoke checks (requires local app running):
   `npm run smoke`

Expected outcomes:

- `npm run lint` exits with code 0.
- `npm run build` exits with code 0 and produces `dist/` output.
- `npm run smoke` reports:
  `Smoke test passed: proxy caching, allowlist, and core endpoints are healthy.`

What `npm run smoke` validates:

- NCSBE 2024 history endpoint is reachable via local proxy (HTTP 200).
- NCSBE 2024 voter endpoint is reachable via local proxy (HTTP 200).
- Proxy cache behavior returns cache headers (`MISS`/`HIT`) for repeated requests.
- Non-allowlisted proxy targets are blocked (HTTP 400).

## Troubleshooting

### Port already in use

Symptom:

- Startup shows `EADDRINUSE` or a port conflict.

Resolution:

- The server automatically tries the next available port (3001, 3002, ...).
- Open the exact URL printed in terminal (`Server running on http://localhost:<port>`).

### Smoke test fails with connection error

Symptom:

- `npm run smoke` cannot connect to `http://localhost:3000`.

Resolution:

- Start the app first with `npm run dev`.
- If running on a non-default port, set `APP_URL` for the smoke test.

Bash/Zsh:

```bash
APP_URL=http://localhost:3001 npm run smoke
```

Windows PowerShell:

```powershell
$env:APP_URL='http://localhost:3001'; npm run smoke
```

### Data fetch or proxy errors

Symptom:

- UI shows `Data Fetching Error`.

Resolution:

- Re-run `npm run smoke` to isolate whether the proxy path is healthy.
- Confirm network access to `https://dl.ncsbe.gov`.
- Ensure the proxy URL remains allowlisted NCSBE host only (other hosts are intentionally blocked with 400).

### Environment key confusion

Symptom:

- Unsure whether `GEMINI_API_KEY` is required for this analyzer flow.

Resolution:

- Current turnout/proxy smoke checks do not depend on Gemini calls.
- Keep `.env.local` in place for AI Studio parity and future features.
