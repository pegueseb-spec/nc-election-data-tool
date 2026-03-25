const APP_URL = process.env.APP_URL || 'http://localhost:3000';

const expect = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const fetchProxy = async (targetUrl) => {
  const url = `${APP_URL}/api/proxy-ncsbe?url=${encodeURIComponent(targetUrl)}`;
  return fetch(url);
};

const run = async () => {
  console.log(`Running smoke test against ${APP_URL}`);

  const historyTarget = 'https://dl.ncsbe.gov/ENRS/2024_11_05/history_stats_20241105.zip';
  const voterTarget = 'https://dl.ncsbe.gov/ENRS/2024_11_05/voter_stats_20241105.zip';

  const historyFirst = await fetchProxy(historyTarget);
  expect(historyFirst.status === 200, `Expected history status 200, got ${historyFirst.status}`);
  const firstCache = (historyFirst.headers.get('x-proxy-cache') || '').toUpperCase();
  expect(['MISS', 'HIT', 'HIT-INFLIGHT'].includes(firstCache), `Expected first history cache status MISS/HIT/HIT-INFLIGHT, got ${firstCache || 'EMPTY'}`);

  const historySecond = await fetchProxy(historyTarget);
  expect(historySecond.status === 200, `Expected history status 200 on second call, got ${historySecond.status}`);
  const secondCache = (historySecond.headers.get('x-proxy-cache') || '').toUpperCase();
  expect(['HIT', 'HIT-INFLIGHT'].includes(secondCache), `Expected second history cache status HIT/HIT-INFLIGHT, got ${secondCache || 'EMPTY'}`);

  const voter = await fetchProxy(voterTarget);
  expect(voter.status === 200, `Expected voter status 200, got ${voter.status}`);

  const blocked = await fetchProxy('https://example.com/not-allowed.zip');
  expect(blocked.status === 400, `Expected blocked status 400, got ${blocked.status}`);

  console.log('Smoke test passed: proxy caching, allowlist, and core endpoints are healthy.');
};

run().catch((error) => {
  console.error('Smoke test failed:', error.message);
  process.exit(1);
});
