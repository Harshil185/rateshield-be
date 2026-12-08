import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const allowedReqs = new Counter('gateway_allowed_200');
const blockedReqs = new Counter('gateway_blocked_429');

export const options = {
  vus: 20,
  duration: '20s',
  thresholds: {
    http_req_duration: ['p(95)<200'], // 95% of requests under 200ms locally
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4003';
const API_KEY = __ENV.API_KEY;

export default function () {
  const res = http.get(`${BASE_URL}/v1/ping`, {
    headers: { 'x-api-key': API_KEY },
  });

  if (res.status === 200) allowedReqs.add(1);
  if (res.status === 429) blockedReqs.add(1);

  check(res, {
    'status is 200 or 429': (r) => r.status === 200 || r.status === 429,
    'has X-RateLimit-Limit header': (r) => r.headers['X-Ratelimit-Limit'] !== undefined,
  });
}