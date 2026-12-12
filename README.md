# GFAMOUS MINERAL MARKET

GFAMOUS MINERAL MARKET is a Tanzania-focused digital marketplace that connects mineral buyers and sellers. It supports mineral listings, photos, weights, asking prices, locations, seller contact details, moderation, reports, and independent-inspection requests.

## Product structure

- **Frontend:** React + Vite single-page application.
- **Backend:** Express + TypeScript API.
- **Database:** MongoDB Atlas.
- **Media:** signed Cloudinary uploads.
- **Pi integration:** Pi SDK authentication in the frontend and Pi Platform API token verification in the backend.

## Important trust and transaction rules

- A listing being approved by GFAMOUS moderation does **not** mean the seller, mineral ownership, mineral quality, assay, licence, or legal origin has been independently verified.
- Seller profiles are labelled **not verified by GFAMOUS** unless a documented verification process has been completed. Do not describe a seller or mineral as verified based only on a Pi username or an approved listing.
- Buyers and sellers must independently complete all required legal, licensing, assay, ownership, and delivery checks before any transaction.
- The current marketplace listing flow displays asking prices and seller contact details. It does not currently provide an end-to-end in-app mineral purchase, escrow, seller payout, refund, or dispute-resolution service. Do not collect Pi for mineral purchases until those flows and their operational controls have been implemented and tested.
- Pi authentication is used to identify the signed-in Pi account. Authentication is not proof of mineral-trading authority or seller identity.

## Local development

Install dependencies in `frontend` and `backend`, configure the required environment variables, then run each service using its package scripts.

## Production checks

Before release, verify:
1. Pi Browser authentication from a real Pi Browser session.
2. Backend health and MongoDB connectivity.
3. Listing submission, moderator approval/rejection, reporting, and inspection-request flows.
4. Cloudinary signed uploads and image restrictions.
5. Seller-verification evidence and review procedures.
6. Any proposed Pi payment, refund, and dispute flow in Pi Developer Sandbox before enabling real payments.

## API

The backend exposes `/health`, `/user`, `/mineral-listings`, and `/payments` routes. Payment endpoints are not a complete mineral-purchase workflow; treat them as inactive for customer purchases until server-side payment verification, order ownership, fulfilment, refunds, and dispute handling are completed.
