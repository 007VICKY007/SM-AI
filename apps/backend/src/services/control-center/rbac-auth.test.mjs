import assert from 'node:assert/strict';

const BASE = process.env.SMCC_TEST_BASE || 'http://localhost:4007';

async function api(path, { method = 'GET', body = null, token = null } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers['auth'] = token;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, headers: res.headers, data };
}

// 1. Protected Owner endpoint rejects unauthenticated requests
const unauth = await api('/api/owner-control/overview');
assert.equal(unauth.status, 401, `Expected 401 unauthenticated, got ${unauth.status}`);
console.log('PASS [1/7] Unauthenticated /api/owner-control/overview -> HTTP 401');

// 2. Invalid password login rejected
const badLogin = await api('/api/auth/login', {
  method: 'POST',
  body: { email: 'admin@vpveyora.local', password: 'WrongPassword123!', provider: 'LOCAL' },
});
assert.ok(badLogin.status >= 400, `Expected 4xx on bad password, got ${badLogin.status}`);
console.log('PASS [2/7] Invalid password rejected with HTTP ' + badLogin.status);

// 3. Real OWNER login succeeds and returns JWT
const ownerLogin = await api('/api/auth/login', {
  method: 'POST',
  body: { email: 'admin@vpveyora.local', password: process.env.OWNER_TEST_PW || 'SmccOwner@2026!', provider: 'LOCAL' },
});
assert.equal(ownerLogin.status, 200, `Expected 200 on owner login, got ${ownerLogin.status}`);
const ownerToken = ownerLogin.headers.get('auth');
assert.ok(ownerToken && ownerToken.length > 40, 'Owner login must return JWT in auth header');
console.log('PASS [3/7] Real OWNER login succeeded (JWT issued)');

// 4. OWNER accesses /me-role, /overview, /users, and Facebook OAuth
const meRole = await api('/api/owner-control/me-role', { token: ownerToken });
assert.equal(meRole.status, 200);
assert.equal(meRole.data.role, 'OWNER');

const ov = await api('/api/owner-control/overview', { token: ownerToken });
assert.equal(ov.status, 200);
assert.ok(ov.data.kpis.totalUsers >= 1);

const fb = await api('/api/integrations/social/facebook', { token: ownerToken });
assert.equal(fb.status, 200);
assert.ok(fb.data.url.includes('config_id=1193593889811904'));
console.log('PASS [4/7] OWNER Master Control, role check, and Facebook Business OAuth verified');

// 5. Register a real standard USER account and demote to USER role
const testEmail = `user_${Date.now()}@smcc-test.local`;
const reg = await api('/api/auth/register', {
  method: 'POST',
  body: { email: testEmail, password: 'TestUser@2026!', company: 'Test User Org', provider: 'LOCAL', providerToken: '' },
});
assert.equal(reg.status, 200, `User registration failed: ${reg.status} ${JSON.stringify(reg.data)}`);
const userToken = reg.headers.get('auth');
assert.ok(userToken, 'Registered user must receive JWT');

const allUsers = await api('/api/owner-control/users', { token: ownerToken });
const createdUser = allUsers.data.find((u) => u.email === testEmail);
assert.ok(createdUser, 'Newly registered user must appear in Owner user list');

const demote = await api(`/api/owner-control/users/${createdUser.id}/role`, {
  method: 'PATCH',
  token: ownerToken,
  body: { role: 'USER' },
});
assert.equal(demote.status, 200);
console.log('PASS [5/7] Real user registration & OWNER role assignment to USER succeeded');

// 6. Standard USER is blocked (403 Forbidden) from Owner Master Control
const userMe = await api('/api/owner-control/me-role', { token: userToken });
assert.equal(userMe.status, 200);
assert.equal(userMe.data.role, 'USER');

const userBlocked = await api('/api/owner-control/overview', { token: userToken });
assert.equal(userBlocked.status, 403, `Expected 403 for USER on /owner-control/overview, got ${userBlocked.status}`);
console.log('PASS [6/7] USER role blocked from Owner Master Control with HTTP 403');

// 7. Light-mode frontend routes render HTTP 200
for (const pagePath of ['/auth/login', '/owner-control', '/bulk-studio', '/ai-command-center']) {
  const res = await fetch(`${BASE}${pagePath}`);
  assert.equal(res.status, 200, `${pagePath} returned HTTP ${res.status}`);
}
console.log('PASS [7/7] All light-mode frontend routes (/auth/login, /owner-control, /bulk-studio, /ai-command-center) returned HTTP 200');
console.log('TEST_USER_EMAIL=' + testEmail);
console.log('ALL_RBAC_AUTH_TESTS_PASSED');
