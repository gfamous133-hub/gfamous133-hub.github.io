# GFAMOUS MINERAL MARKET — Backend

Express + TypeScript API for Pi account verification, mineral listings, moderation, in-app buyer–seller chat, presence, inspection requests, reports and payment-receipt records.

## Requirements

- Node.js 22 LTS
- Yarn Classic 1.22.22 (or npm for the build command)
- MongoDB database
- Pi Developer Portal Server API key
- Cloudinary account for seller-uploaded photos

## Environment

Set these variables in your local environment or hosting provider. Do not commit secrets.

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string (required) |
| `SESSION_SECRET` | Long, random Express session secret (required) |
| `PI_API_KEY` | Pi Platform Server API key (required for Pi API calls) |
| `PLATFORM_API_URL` | Pi Platform API base URL, normally `https://api.minepi.com` |
| `FRONTEND_URL` | Allowed frontend origin |
| `ADMIN_PI_USERNAME` | Pi username granted marketplace admin role |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary signing secret |
| `PI_GCV_USD` | Indicative community GCV used for display-price conversion |
| `TOTP_ENCRYPTION_KEY` | Optional 32-byte hex key for authenticator secrets; otherwise derived from session secret |

## Install and run

```bash
yarn install --frozen-lockfile
yarn build
yarn start
```

The server listens on `PORT` (default 8000) and connects to MongoDB before accepting requests.

## Important payment limitation

Marketplace checkout is deliberately disabled until a verified seller-settlement/payout process, refunds and dispute handling are implemented. A standard Pi SDK User-to-App payment pays the app wallet; it does not automatically pay the seller. Existing server-side payment recovery and receipt code must not be interpreted as seller payout or escrow.

## Operational notes

- Keep Pi and Cloudinary secrets only in server-side environment variables.
- The backend uses secure, HTTP-only session cookies and an explicit CORS allowlist.
- The Render process configuration uses a single forked worker for the free instance.
- The `/health` endpoint confirms that the API process started; check Render logs and the database connection when investigating production issues.
