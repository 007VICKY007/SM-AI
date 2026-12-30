import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const envText = fs.readFileSync(path.resolve('D:/Postiz App/postiz-app/.env'), 'utf8');
const tokenMatch = envText.match(/^MCP_AUTH_TOKEN="?([^"\r\n]+)"?/m);
assert.ok(tokenMatch, 'MCP_AUTH_TOKEN must be set in .env');
const token = tokenMatch[1].trim();

const MCP_URL = process.env.MCP_TEST_URL || 'http://localhost:4007/mcp';

async function rpc(method, params = {}, withAuth = true) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (withAuth) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  const dataLine = text.split(/\r?\n/).find((l) => l.startsWith('data: '));
  let json = null;
  try {
    json = JSON.parse(dataLine ? dataLine.slice(6) : text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

// 1. Unauthenticated request must be rejected with 401
const unauth = await rpc('tools/list', {}, false);
assert.equal(unauth.status, 401, `Expected 401 without Bearer token, got ${unauth.status}`);
console.log('PASS [1/6] Unauthenticated /mcp rejected with HTTP 401');

// 2. Authenticated tools/list must expose exact 7 tools (no publish/approve)
const list = await rpc('tools/list');
assert.equal(list.status, 200);
const names = list.json.result.tools.map((t) => t.name).sort();
const expected = [
  'create_post_draft',
  'get_account_status',
  'get_analytics',
  'get_scheduled_posts',
  'get_workflow_executions',
  'list_social_accounts',
  'submit_post_for_approval',
];
assert.deepEqual(names, expected, `Unexpected tool list: ${names.join(', ')}`);
console.log('PASS [2/6] Exact 7 MCP tools exposed (no direct publish/approve):', names.join(', '));

// 3. Call all read-only tools live
for (const tool of ['list_social_accounts', 'get_account_status', 'get_scheduled_posts', 'get_workflow_executions', 'get_analytics']) {
  const res = await rpc('tools/call', { name: tool, arguments: {} });
  assert.equal(res.status, 200);
  assert.ok(!res.json.result.isError, `${tool} returned error: ${JSON.stringify(res.json.result)}`);
  const text = res.json.result.content[0].text;
  assert.ok(!text.includes('sk-ant-') && !text.includes('b6884887'), `${tool} leaked a secret!`);
}
console.log('PASS [3/6] All 5 read-only tools executed live with zero secret leakage');

// 4. Create draft
const draftRes = await rpc('tools/call', {
  name: 'create_post_draft',
  arguments: { title: 'MCP E2E Smoke Draft', content: 'Testing SMCC-AI Remote MCP draft creation.' },
});
assert.equal(draftRes.status, 200);
const draftData = JSON.parse(draftRes.json.result.content[0].text);
const draftId = draftData.draft.id;
assert.equal(draftData.draft.status, 'draft');
console.log('PASS [4/6] create_post_draft created draft:', draftId);

// 5. Submit without confirmation must fail
const unconf = await rpc('tools/call', {
  name: 'submit_post_for_approval',
  arguments: { draftId, confirmed: false },
});
assert.equal(unconf.json.result.isError, true, 'Unconfirmed submit_post_for_approval must be rejected');
console.log('PASS [5/6] Unconfirmed submit_post_for_approval blocked');

// 6. Submit with confirmation succeeds -> pending_approval (still NOT published)
const conf = await rpc('tools/call', {
  name: 'submit_post_for_approval',
  arguments: { draftId, confirmed: true, note: 'MCP E2E verified' },
});
const confData = JSON.parse(conf.json.result.content[0].text);
assert.equal(confData.submitted, true);
assert.equal(confData.draft.status, 'pending_approval');
console.log('PASS [6/6] Confirmed submit_post_for_approval moved draft to pending_approval');
console.log('ALL_REMOTE_MCP_TESTS_PASSED');
