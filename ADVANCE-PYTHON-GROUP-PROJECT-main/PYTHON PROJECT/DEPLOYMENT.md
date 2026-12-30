# Deploying SPOT LMS

SPOT LMS is a multi-service application. It is not just a static HTML site: it needs a Next.js web service, an Express API, PostgreSQL, and a persistent upload-storage solution. Socket.IO also requires a long-running backend service.

## Suggested host: Render

For a student practical/demo, Render is a straightforward option because it can host the Next.js frontend and Express backend as separate web services and provide managed PostgreSQL. Keep the frontend and backend in the same region where possible.

Official guide: https://render.com/docs/multi-service-architecture

### 1. Put the project on GitHub

Push the project to a private GitHub repository first. The application folder is `PYTHON PROJECT/` in the supplied archive. Do not commit `.env` files, passwords, JWT secrets, database dumps, or uploaded student documents.

### 2. Create a PostgreSQL database

In Render, create a PostgreSQL database. Copy its **internal** connection string for the backend service when the backend is hosted in the same Render region.

### 3. Deploy the backend

Create a Render Web Service using the backend directory as its root directory:

- Root directory: `PYTHON PROJECT/backend` (adjust if you moved the contents of this folder to the repository root)
- Runtime: Node
- Build command: `npm install && npx prisma generate && npm run build`
- Start command: `npm run start`

Set these environment variables on the backend service:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | Use Render's assigned port; the app reads `PORT` |
| `DATABASE_URL` | Render PostgreSQL internal connection string |
| `CORS_ORIGIN` | Exact public frontend URL, e.g. `https://spot-lms-web.onrender.com` |
| `TRUST_PROXY` | `true` |
| `JWT_ACCESS_SECRET` | Long, random secret (at least 32 characters) |
| `JWT_REFRESH_SECRET` | A different long, random secret (at least 32 characters) |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `lax` when frontend and API are on the same site; use `none` only for cross-site HTTPS hosting |
| `STORAGE_DRIVER` | Prefer `cloudinary` or `s3` for persistent uploads |

Add the Cloudinary or S3 credentials if you choose that storage provider. The default local upload folder is not suitable for production unless you attach and configure persistent disk storage. Do not store student uploads on an ephemeral filesystem.

### 4. Initialise the database schema and demo data

The supplied project currently has a Prisma schema and seed script, but no committed Prisma migration directory. For the first demo database, run these commands once from the backend service shell:

```bash
npx prisma db push
npx tsx prisma/seed.ts
```

`db push` creates/updates tables from the current schema. For a longer-lived production system, create and commit Prisma migrations and use `prisma migrate deploy` for future releases instead of relying on `db push`.

The seed script creates demo accounts. Change all seeded passwords before exposing the site publicly, and do not publish the demo credentials.

### 5. Deploy the frontend

Create a second Render Web Service:

- Root directory: `PYTHON PROJECT/frontend` (adjust if the repository layout differs)
- Runtime: Node
- Build command: `npm install && npm run build`
- Start command: `npm run start`

Set these environment variables on the frontend service **before its build** because Next.js embeds `NEXT_PUBLIC_` values into browser code at build time:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://YOUR-BACKEND.onrender.com/api/v1` |
| `NEXT_PUBLIC_SOCKET_URL` | `https://YOUR-BACKEND.onrender.com` |

After deployment, set the backend's `CORS_ORIGIN` to the exact frontend URL and redeploy the backend if you changed it.

### 6. Optional Python moderation service

The Detoxify service is optional. If you want its ML toxicity check online, deploy `detoxify-service` as a separate Python web service and set `DETOXIFY_SERVICE_URL` on the backend to its internal service URL. The built-in TypeScript moderation rules work independently of this optional service.

### 7. Final deployment checks

- Open `https://YOUR-BACKEND.onrender.com/health` and confirm the database is connected.
- Open the frontend URL and confirm all three portal choices are visible.
- Test Student, Teacher and Admin sign-in separately.
- Test that a Student cannot open `/teacher` or `/admin`, including by typing the URL directly.
- Test that unauthenticated visitors are sent to the login screen when opening a dashboard URL.
- Test classroom chat and Socket.IO connectivity.
- Test file uploads and confirm they survive a service restart.
- Test video/audio with the actual devices and networks planned for the demonstration.

## Important notes

- The three portal choices are public; the dashboards and their APIs are protected by authentication and role checks.
- A browser has one active SPOT LMS account at a time. Signing in to another portal replaces the active browser credentials, but does not revoke the previous server-side session. To use two roles simultaneously, use separate browser profiles or an incognito window.
- Public teacher registration remains an application that requires administrator approval. Administrator accounts must be provisioned securely; there is no public administrator registration.
- Student self-registration is not included in the current backend. Student accounts should be created/enrolled through the institution's approved process rather than allowing anyone to invent a roll number.
- The standalone `preview.html` is a visual preview only. Do not host it as the secured application; deploy the Next.js frontend and Express backend.
- The included Docker Compose setup is useful for local testing. For an internet deployment, replace all development secrets and local URLs with production values.
