# Epigen46 v2 Research Assistant

Epigen46 is a research assistant web application built with Next.js, TypeScript, Prisma, and SQLite. It includes literature search and screening, paper comparison, research planning, writing tools, and AI-assisted workflows.

## Requirements

- Node.js 20.9 or newer
- npm

## Run locally

1. Copy the example environment file and edit it as needed:

   ```sh
   cp .env.example .env
   ```

   On PowerShell, use `Copy-Item .env.example .env`.

2. Install dependencies, generate Prisma Client, and create the local SQLite schema:

   ```sh
   npm ci
   npx prisma generate
   npm run db:push
   ```

3. Start the development server:

   ```sh
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use another port.

To run a production build locally:

```sh
npm run build
npm start
```

`npm start` applies the Prisma schema to the configured database before starting the server.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Prisma SQLite URL. The example uses `file:./dev.db`; SQLite files are local data and should not be committed. |
| `ADMIN_USERNAME` | No | Username for the initial administrator. Set together with `ADMIN_PASSWORD`. |
| `ADMIN_PASSWORD` | No | Initial administrator password; must be at least 12 characters. |
| `GROQ_API_KEY` | No | Server-side default Groq key for AI workflows. It can also be added in the app. |

Without admin variables, visitors can create regular accounts, but no administrator is bootstrapped. Configure a Groq key to use Groq-backed AI workflows. Store real credentials in your local `.env` or your hosting provider's secret environment settings, never in source control.

## Deploy a demo to Render Free

The repository includes a sanitized demo database at `prisma/render-seed.db`. To deploy without a persistent disk, create a regular Node web service (not a Blueprint) and use:

- Build command: `npm ci && npx prisma generate && npm run build`
- Start command: `npm start`
- `DATABASE_URL`: `file:/opt/render/project/src/prisma/render-seed.db`
- `ADMIN_USERNAME`: a username of your choice
- `ADMIN_PASSWORD`: a strong password of at least 12 characters
- `GROQ_API_KEY`: optional; use a newly rotated key if needed

The start command applies the Prisma schema before launching the server. On Render Free, filesystem changes are ephemeral: data entered into the app can be lost after a restart or redeploy. The checked-in database is only a demo seed; never put real user data, sessions, passwords, or API keys in it. For durable data, use a paid persistent disk or migrate to a supported external database.

Do not upload `.env`, local SQLite databases, build output, or API credentials to GitHub. Only the sanitized demo seed database is intentionally tracked.
