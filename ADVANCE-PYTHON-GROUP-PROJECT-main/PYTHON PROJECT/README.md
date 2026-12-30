# SPOT LMS — Production Learning Management System (v3.0)

Full-stack, role-based, privacy-transparent Learning Management System built on:

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Shadcn-style accessible primitives, Zustand, Recharts, Socket.IO Client, native WebRTC
- **Backend:** Node.js 20, Express 4, TypeScript, Prisma ORM, PostgreSQL 16, Socket.IO, Zod, JWT + Refresh Token Rotation, bcrypt, Helmet, Rate Limiting, Multer (magic-byte validation)
- **Moderation:** Fast built-in TypeScript rules (profanity/leetspeak, spam bursts, repeated messages, excessive caps) + optional Python **Detoxify** ML sidecar microservice (`detoxify-service/`)
- **Storage:** Pluggable adapter (`local` validated disk default, `s3` S3-compatible, or `cloudinary`) with virus-scan webhook hook
- **Deployment:** Docker Compose (`postgres`, `backend`, `frontend`, and optional `ml` profile for Detoxify)

> The original FastAPI + vanilla JS prototype remains untouched in `/Users/kishansaha/PYTHON/`.

---

## Quick Start (Docker — Recommended)

```bash
cd /Users/kishansaha/PYTHON/lms
cp .env.example .env
# Edit .env and replace JWT secrets + database password

# Start PostgreSQL + Backend + Frontend
docker compose up --build -d

# Optional: include the Python Detoxify ML moderation sidecar
docker compose --profile ml up --build -d
```

Then seed the initial database:

```bash
docker compose exec backend npx prisma db push
docker compose exec backend npx tsx prisma/seed.ts
```

Open:
- Frontend: `http://localhost:3000`
- Backend Health: `http://localhost:4000/health`

---

## Local Development (Without Docker)

### Prerequisites
- Node.js >= 20 & npm >= 10
- PostgreSQL 16 (running locally)

On macOS with Homebrew:
```bash
brew install node@20 postgresql@16
brew services start postgresql@16
```

### Setup
```bash
cd /Users/kishansaha/PYTHON/lms
cp .env.example .env
npm install
npm run db:generate
npm run db:migrate
npm run db:seed

# Run backend & frontend in separate terminals
npm run dev:backend
npm run dev:frontend
```

---

## Seeded Demo Credentials

| Role | Credentials | Notes |
| --- | --- | --- |
| **Administrator** | `admin@spotlms.edu` / `Admin@12345` | Full Admin Portal access |
| **Approved Teacher** | `sharma@spotlms.edu` / `Teacher@12345` | Host Command Center & live `ROOM-101` |
| **Pending Teacher** | `pending.teacher@spotlms.edu` / `Teacher@12345` | Blocked until approved by Admin |
| **Student** | Roll: `UNI-2025-001` • Email: `aarav@student.spotlms.edu` • Pass: `Student@12345` | Strictly isolated Student Portal |
