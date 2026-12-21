# GFAMOUS MINERAL MARKET

GFAMOUS MINERAL MARKET is a Tanzania-focused marketplace connecting mineral buyers and sellers through approved listings and in-app chat.

## Architecture

- **Frontend:** React 19 + TypeScript + Vite, deployed to GitHub Pages.
- **Backend:** Express + TypeScript, containerized for Render.
- **Database:** MongoDB.
- **Images:** signed Cloudinary uploads to the fixed `gfamous/mineral-listings` folder.
- **Pi identity:** Pi SDK authentication, verified server-side with the Pi Platform API.

## Current product behaviour

- Sellers submit mineral descriptions, locations, weight, asking prices and up to five optional gallery photos. Image URLs cannot be entered manually.
- Listings remain pending until moderator review. Approval is not proof of mineral ownership, assay, purity, licensing or legal origin.
- Buyer–seller requests and messages stay inside GFAMOUS. Seller phone numbers and WhatsApp contacts are not required or displayed.
- Seller verification is a moderator-controlled status and must be backed by an actual identity-check process.
- Buyers can request independent inspection, but a request does not mean that an agent has been assigned or verified.
- Payment receipts are issued only after the Pi Platform API confirms transaction verification and developer completion.
- **Pi checkout is deliberately disabled.** A normal `Pi.createPayment()` is User-to-App and transfers Pi to the app wallet, not directly to the mineral seller. GFAMOUS does not yet have an implemented and verified seller-payout, escrow, refund or dispute process. Do not accept Pi for mineral orders until settlement and operational controls are implemented and tested.

## Local development

Install dependencies separately in `frontend` and `backend`. Configure the backend environment before starting it.

Required backend configuration:

- `MONGODB_URI`
- `SESSION_SECRET` (use a long, random secret)
- `PI_API_KEY`
- `PLATFORM_API_URL` (normally `https://api.minepi.com`)
- `FRONTEND_URL`
- `ADMIN_PI_USERNAME` (Pi username allowed to administer the marketplace)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

Optional configuration:

- `PI_GCV_USD` (indicative community GCV reference; defaults to 314159)
- `TOTP_ENCRYPTION_KEY` (64-character hex key; if omitted, a key is derived from `SESSION_SECRET`)

Never commit environment secrets or expose the Pi Server API key, Cloudinary API secret, or TOTP encryption key to the frontend.

## CI and release checks

GitHub Actions builds the frontend and backend and deploys the frontend to GitHub Pages. Render backend deployment is a separate service deployment and must be verified independently.

Before enabling customer payments, test Pi Browser authentication, MongoDB persistence, listing moderation, Cloudinary uploads, in-app chat, server-side Pi verification, seller payout, refunds, dispute handling and two-party handover confirmation in Pi Sandbox/Testnet.

## Trust and safety

GFAMOUS is a marketplace tool, not a mineral assay laboratory, legal authority, escrow provider or guarantor of user transactions. Buyers and sellers must independently verify mineral identity, weight, quality, ownership, permits and lawful origin before any handover.
