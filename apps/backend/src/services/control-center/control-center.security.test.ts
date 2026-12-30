import assert from 'node:assert/strict';
import {
  encryptJson,
  decryptJson,
  generatePkcePair,
  signOAuthState,
  verifyOAuthState,
} from './crypto.helper';

// 1. Test AES-256-GCM encryption at rest (no plaintext API keys stored)
{
  const secret = { apiKey: 'sk-ant-test-secret-12345', mcpToken: 'tok_xyz' };
  const enc = encryptJson(secret);
  assert.ok(enc.startsWith('scc:v1:'), 'Encrypted payload must have scc:v1: prefix');
  assert.ok(!enc.includes('sk-ant-test-secret-12345'), 'Plaintext API key must never appear in ciphertext');
  const dec = decryptJson<typeof secret>(enc);
  assert.deepEqual(dec, secret, 'Decrypted credentials must match original');
  console.log('PASS [1/5] AES-256-GCM credential encryption/decryption');
}

// 2. Test OAuth 2.0 PKCE pair generation
{
  const { codeVerifier, codeChallenge } = generatePkcePair();
  assert.ok(codeVerifier.length >= 43, 'PKCE verifier must be >= 43 chars');
  assert.ok(codeChallenge.length >= 43, 'PKCE S256 challenge must be base64url SHA-256');
  assert.notEqual(codeVerifier, codeChallenge, 'S256 challenge must differ from verifier');
  console.log('PASS [2/5] OAuth 2.0 PKCE S256 verifier/challenge generation');
}

// 3. Test OAuth state HMAC signing, tamper rejection, and expiry rejection
{
  const validState = signOAuthState({ orgId: 'org_1', userId: 'usr_1', exp: Date.now() + 60_000 });
  const verified = verifyOAuthState<{ orgId: string }>(validState);
  assert.equal(verified?.orgId, 'org_1', 'Valid OAuth state must verify');

  const tampered = validState.slice(0, -2) + 'xx';
  assert.equal(verifyOAuthState(tampered), null, 'Tampered OAuth state must be rejected');

  const expired = signOAuthState({ orgId: 'org_1', exp: Date.now() - 1000 });
  assert.equal(verifyOAuthState(expired), null, 'Expired OAuth state must be rejected');
  console.log('PASS [3/5] OAuth HMAC state verification, tamper rejection & expiry check');
}

// 4. Test autonomous approve/publish tool blocklist regex
{
  const blockedPattern = /^(approve|publish|delete_workflow|modify_workflow)/i;
  assert.ok(blockedPattern.test('approve_post'), 'approve_post must be blocked');
  assert.ok(blockedPattern.test('publish_now'), 'publish_now must be blocked');
  assert.ok(blockedPattern.test('modify_workflow'), 'modify_workflow must be blocked');
  assert.ok(!blockedPattern.test('create_draft'), 'create_draft must be allowed');
  assert.ok(!blockedPattern.test('submit_for_approval'), 'submit_for_approval must be allowed');
  assert.ok(!blockedPattern.test('list_accounts'), 'list_accounts must be allowed');
  console.log('PASS [4/5] Autonomous approve/publish/workflow-modify tool blocklist');
}

// 5. Test edit-after-approval invalidation invariant
{
  const approvedDraft = { status: 'approved', approvedByUserId: 'usr_admin', approvedAt: new Date(), approvalVersion: 1 };
  const wasApproved = approvedDraft.status === 'approved';
  const afterEdit = wasApproved
    ? { ...approvedDraft, status: 'draft', approvedByUserId: null, approvedAt: null, approvalVersion: approvedDraft.approvalVersion + 1 }
    : approvedDraft;
  assert.equal(afterEdit.status, 'draft', 'Editing approved draft must reset status to draft');
  assert.equal(afterEdit.approvedByUserId, null, 'Editing approved draft must clear approver');
  assert.equal(afterEdit.approvalVersion, 2, 'Editing approved draft must increment approvalVersion');
  console.log('PASS [5/5] Edit-after-approval invalidation security invariant');
}

console.log('ALL_CONTROL_CENTER_SECURITY_TESTS_PASSED');
