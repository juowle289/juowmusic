// HTTP smoke + light load test for the public surface.
//   k6 run loadtest/k6-smoke.js -e BASE_URL=https://<your-PREVIEW-deployment>.vercel.app
// Start small (the defaults), run it against a Preview deployment you own, and read your
// hosting provider's fair-use / load-testing policy before raising the numbers.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  stages: [
    { duration: '30s', target: 10 }, // ramp up
    { duration: '1m', target: 10 }, // steady
    { duration: '15s', target: 0 }, // ramp down
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'], // < 1 % errors
    'http_req_duration{kind:page}': ['p(95)<800'],
    'http_req_duration{kind:api}': ['p(95)<400'],
  },
};

export default function () {
  const page = http.get(`${BASE}/`, { tags: { kind: 'page' } });
  check(page, { 'home 200': (r) => r.status === 200 });

  const time = http.get(`${BASE}/api/time`, { tags: { kind: 'api' } });
  check(time, { 'time 200': (r) => r.status === 200, 'time has t': (r) => typeof r.json('t') === 'number' });

  const sitemap = http.get(`${BASE}/sitemap.xml`, { tags: { kind: 'api' } });
  check(sitemap, { 'sitemap 200': (r) => r.status === 200 });

  sleep(1);
}
