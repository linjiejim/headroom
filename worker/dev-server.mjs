/**
 * Zero-dependency local account service (Node 22+): the same handleRequest as the Cloudflare Worker, backed by
 * Node's built-in SQLite (node:sqlite) with the D1 migrations in worker/migrations/. Data persists in
 * .worker.sqlite at the repo root. No Cloudflare account needed.
 *
 * Optional env vars:
 *   PORT=8787                (Shardwork's `npm run dev:worker` passes 8797, so Ohmwork's can run beside it)
 *   DB_FILE=/path/to/local.sqlite
 *   APPS='{"shardwork":{"name":"Shardwork","origins":["http://localhost:5283"]}}'   # site registry (JSON)
 */
import http from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createSqliteD1 } from "./sqlite-d1.mjs"
import { handleRequest } from "./src/app.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dbFile = process.env.DB_FILE || path.resolve(__dirname, "../.worker.sqlite")
const port = Number(process.env.PORT || 8787)

const { db: DB, close: closeDb } = createSqliteD1(dbFile)

const env = {
  DB,
  APPS: process.env.APPS || {
    shardwork: { name: "Shardwork", origins: ["http://localhost:5283", "http://127.0.0.1:5283"] },
  },
}

const server = http.createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined
    // keep the host the browser used: the account center compares form Origins against it
    const fullUrl = new URL(req.url || "/", `http://${req.headers.host || `127.0.0.1:${port}`}`)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) v.forEach((item) => headers.append(k, item))
      else if (v !== undefined) headers.set(k, v)
    }
    const request = new Request(fullUrl, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    })

    const response = await handleRequest(request, env)
    res.statusCode = response.status
    const cookies = response.headers.getSetCookie()
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== "set-cookie") res.setHeader(key, value)
    })
    if (cookies.length > 0) res.setHeader("Set-Cookie", cookies)
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (err) {
    console.error("[account]", err)
    res.statusCode = 500
    res.setHeader("Content-Type", "application/json")
    res.end(JSON.stringify({ error: "Internal Server Error" }))
  }
})

server.listen(port, "127.0.0.1", () => {
  console.log(`[account] listening on http://127.0.0.1:${port} (sqlite: ${dbFile})`)
})

process.on("SIGTERM", () => {
  server.close(() => {
    closeDb()
    process.exit(0)
  })
})
