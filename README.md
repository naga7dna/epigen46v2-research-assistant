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

## Deploy to Render

This repository includes a Render Blueprint in [`render.yaml`](./render.yaml). It configures a Node web service and mounts a persistent disk at `/var/data`; SQLite is configured at `/var/data/custom.db`.

1. Push this repository to GitHub and create a new Blueprint on Render using the repository.
2. Use a paid Render web service plan that supports persistent disks. The application stores user accounts, sessions, API keys, and research data in SQLite; an ephemeral filesystem can lose this data when the service restarts or redeploys.
3. Before the first service start, add `ADMIN_USERNAME` and a strong `ADMIN_PASSWORD` in the Render service's environment settings. Add `GROQ_API_KEY` there if you want to configure a server-side Groq key.
4. Deploy. The start command synchronizes the Prisma schema and then starts the standalone Next.js server.

Do not upload `.env`, SQLite database files, build output, or API credentials to GitHub. The provided `.gitignore` excludes local environment files and databases.
