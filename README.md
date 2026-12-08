<p align="center">
    <img src="./public/banner.png" alt="RateShield Banner" width="760" />
</p>

# RateShield — Distributed API Gateway, Redis Lua Rate Limiter & Async Usage Metering

A high-throughput API gateway and usage metering engine built with **Node.js, Fastify, TypeScript, Upstash Redis (Lua scripts), Neon PostgreSQL (Prisma), k6, and Docker**. RateShield authenticates Stripe-style `rs_live_` API keys via a Redis read-through cache, enforces strict **atomic Redis Sorted-Set (`ZSET`) sliding-window rate limits**, emits RFC-compliant `X-RateLimit-*` and `Retry-After` headers, and asynchronously batch-flushes usage metrics to PostgreSQL without blocking the hot request path.

- **Live Interactive API Docs (Swagger):** https://rateshield-be.onrender.com/docs
- **Live Health Check (Postgres + Redis):** https://rateshield-be.onrender.com/health

*(Hosted on Render's free tier — the first request after inactivity may take ~30–50 seconds to cold-start.)*

---

## Architecture

```mermaid
flowchart LR
  Client[API Client] -->|x-api-key| Gateway[Fastify Gateway PreHandler]
  Gateway -->|1. Read-Through Cache| RedisAuth[(Upstash Redis Auth Cache)]
  RedisAuth -.->|Cache Miss / Revoke| PG[(Neon PostgreSQL)]
  Gateway -->|2. Atomic Lua ZSET Script| RedisRL[(Upstash Redis Sliding Window)]
  RedisRL -->|Allowed + X-RateLimit-*| Upstream[Protected /v1/* Routes]
  RedisRL -->|Limit Exceeded| TooMany[429 Too Many Requests + Retry-After]
  Upstream -->|onResponse Hook| Buffer[In-Memory Usage Buffer]
  TooMany -->|onResponse Hook| Buffer
  Buffer -->|Batch createMany every 10s / 100 events| PG
```

---

## Core Engineering Highlights

- **Atomic Redis Lua Sliding-Window Limiter:** Executes `ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, and `PEXPIRE` inside a single atomic Redis Lua script using `${timestampMs}:${uuid}` members—eliminating boundary-burst spikes and concurrent race conditions in one network round-trip.
- **Sub-Millisecond Read-Through Auth Cache:** Stores only SHA-256 hashes (`keyHash`) of `rs_live_` keys in PostgreSQL, caches active plan metadata in Redis for 5 minutes, and immediately evicts keys on revocation (`PATCH /api/clients/:id/revoke`).
- **Non-Blocking Async Usage Metering:** Buffers `200` and `429` telemetry events in memory and batch-flushes to PostgreSQL (`prisma.usageMetric.createMany`) every 10 seconds (or 100 events) plus on `SIGINT`/`SIGTERM` shutdown.
- **Standard Rate-Limit Headers:** Returns `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` on gateway responses.
- **Load-Tested & Containerized:** Includes a `k6` load-test suite (`benchmarks/load-test.js`), `node:test` unit tests, GitHub Actions CI, and a multi-stage Alpine `Dockerfile` running `prisma migrate deploy` on boot.

---

## API Endpoints

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Live PostgreSQL (`SELECT 1`) and Redis (`PING`) health check |
| `GET` | `/api/plans` | Admin | List rate-limit tiers (`FREE`, `PRO`, `ENTERPRISE`, custom) |
| `POST` | `/api/plans` | Admin | Create a custom rate-limit plan |
| `POST` | `/api/clients` | Admin | Provision a client & generate a `rs_live_` API key |
| `GET` | `/api/clients` | Admin | List clients with masked key prefixes |
| `PATCH` | `/api/clients/:clientId/revoke` | Admin | Revoke key & immediately evict from Redis cache |
| `GET` | `/v1/ping` | `x-api-key` | Rate-limited lightweight gateway endpoint |
| `GET` | `/v1/orders` | `x-api-key` | Sample protected downstream resource |
| `GET` | `/api/usage/summary` | Admin | Global traffic, 429 block rate %, and average latency |
| `GET` | `/api/clients/:clientId/usage` | Admin | Per-client request counts and recent telemetry |

---

## How to Test Live (Zero Setup via Swagger UI)

Open **https://rateshield-be.onrender.com/docs** and run this quick walkthrough:

### 1. Provision a Free-Tier Client (10 req / 60s)
Call **`POST /api/clients`** with:
```json
{
  "name": "Demo Gateway Client",
  "planCode": "FREE"
}
```
Copy the returned **`apiKey`** (`rs_live_...`) and **`id`** (`clientId`).

### 2. Trigger the Atomic Redis Sliding-Window Limiter
1. Click **Authorize** (top right of Swagger UI), paste your `rs_live_...` key, and click **Authorize**.
2. Call **`GET /v1/ping`** 11 times:
   - **Requests 1–10:** return `200 OK` with `x-ratelimit-remaining` counting down `9 → 0`.
   - **Request 11:** returns **`429 Too Many Requests`** with `Retry-After` seconds.

### 3. Inspect Async PostgreSQL Usage Analytics
Call **`GET /api/clients/{clientId}/usage`** (or **`GET /api/usage/summary`**) to view `totalRequests`, `allowedRequests`, `blockedRequests`, `blockRatePercent`, and `avgGatewayLatencyMs`.

---

## Local Setup, Tests & k6 Load Benchmark

```bash
git clone https://github.com/Harshil185/rateshield-be.git
cd rateshield-be
npm install
cp .env.example .env
# Add Neon DATABASE_URL and Upstash REDIS_URL in .env

npx prisma migrate dev
npm test
npm run dev
```

### Run the k6 Load Benchmark
```bash
# Create an ENTERPRISE client (300 req/60s) via POST /api/clients, then:
API_KEY=rs_live_your_key k6 run benchmarks/load-test.js
```

### Run with Docker
```bash
docker build -t rateshield-be .
docker run -p 4003:4003 --env-file .env rateshield-be
```
