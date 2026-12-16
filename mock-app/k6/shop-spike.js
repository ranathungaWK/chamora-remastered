// k6 load test for ShopLab. Upload it in Chamora under Load tests and run it
// from there: the k6 worker runs it inside the platform network.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.TARGET || 'http://shop-storefront:8000';

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 30 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<800'],
  },
};

export default function () {
  const list = http.get(`${BASE}/api/products`);
  check(list, { 'catalog 200': (r) => r.status === 200 });
  if (Math.random() < 0.4) {
    const buy = http.post(`${BASE}/api/checkout`, JSON.stringify({ product_id: 1 + Math.floor(Math.random() * 6), quantity: 1 }), {
      headers: { 'content-type': 'application/json' },
    });
    check(buy, { 'checkout 200': (r) => r.status === 200 });
  }
  sleep(1);
}
