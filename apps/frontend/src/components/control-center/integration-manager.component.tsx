'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface ToolPerm {
  id: string;
  toolName: string;
  description?: string;
  category: string;
  enabled: boolean;
  requiresApproval: boolean;
}

interface ConnectionItem {
  id: string;
  provider: string;
  name: string;
  status: string;
  config: Record<string, any>;
  hasCredentials: boolean;
  lastCheckedAt?: string;
  lastError?: string;
  toolPermissions: ToolPerm[];
}

export const IntegrationManagerComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<any>(null);

  // Claude form state
  const [claudeKey, setClaudeKey] = useState('');
  const [claudeModel, setClaudeModel] = useState('claude-sonnet-4-20250514');
  const [remoteMcpUrl, setRemoteMcpUrl] = useState('');
  const [remoteMcpToken, setRemoteMcpToken] = useState('');
  const [claudeBusy, setClaudeBusy] = useState(false);

  // n8n form state
  const [n8nBaseUrl, setN8nBaseUrl] = useState('');
  const [n8nMcpUrl, setN8nMcpUrl] = useState('');
  const [n8nApiKey, setN8nApiKey] = useState('');
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState('');
  const [n8nOauthClientId, setN8nOauthClientId] = useState('');
  const [n8nOauthAuthUrl, setN8nOauthAuthUrl] = useState('');
  const [n8nOauthTokenUrl, setN8nOauthTokenUrl] = useState('');
  const [n8nWorkflows, setN8nWorkflows] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [n8nBusy, setN8nBusy] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/integration-manager/overview');
      if (!res.ok) return;
      const data = await res.json();
      setOverview(data);

      const claude = (data.connections || []).find((c: ConnectionItem) => c.provider === 'claude_api');
      if (claude) {
        setClaudeModel(claude.config?.model || 'claude-sonnet-4-20250514');
        setRemoteMcpUrl(claude.config?.remoteMcpUrl || '');
      }
      const n8n = (data.connections || []).find((c: ConnectionItem) => c.provider === 'n8n_mcp');
      if (n8n) {
        setN8nBaseUrl(n8n.config?.baseUrl || '');
        setN8nMcpUrl(n8n.config?.mcpEndpointUrl || '');
        setN8nWebhookUrl(n8n.config?.approvalWebhookUrl || '');
        setN8nOauthClientId(n8n.config?.oauthClientId || '');
        setN8nOauthAuthUrl(n8n.config?.oauthAuthUrl || '');
        setN8nOauthTokenUrl(n8n.config?.oauthTokenUrl || '');
      }
    } finally {
      setLoading(false);
    }
  }, [fetch]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const claudeConn: ConnectionItem | undefined = overview?.connections?.find((c: ConnectionItem) => c.provider === 'claude_api');
  const n8nConn: ConnectionItem | undefined = overview?.connections?.find((c: ConnectionItem) => c.provider === 'n8n_mcp');
  const postizApi = overview?.postizApi;
  const facebookPages = (postizApi?.accounts || []).filter((a: any) => a.providerIdentifier === 'facebook');
  const [fbBusy, setFbBusy] = useState(false);

  const connectFacebook = async (refreshId?: string) => {
    setFbBusy(true);
    try {
      const qs = refreshId ? `?refresh=${encodeURIComponent(refreshId)}` : '';
      const res = await fetch(`/integrations/social/facebook${qs}`);
      const data = await res.json();
      if (!res.ok || data.err || !data.url) {
        throw new Error(
          data.message ||
            'Facebook OAuth is not configured yet. Add FACEBOOK_APP_ID and FACEBOOK_APP_SECRET to backend .env and restart the backend.'
        );
      }
      window.location.href = data.url;
    } catch (e: any) {
      toast.show(e.message, 'warning');
      setFbBusy(false);
    }
  };

  const badgeClass = (status?: string) => {
    if (status === 'connected') return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
    if (status === 'expired' || status === 'error') return 'bg-red-500/20 text-red-300 border border-red-500/40';
    return 'bg-zinc-700/40 text-zinc-300 border border-zinc-600/40';
  };

  const saveClaude = async () => {
    setClaudeBusy(true);
    try {
      const res = await fetch('/integration-manager/claude/configure', {
        method: 'POST',
        body: JSON.stringify({ apiKey: claudeKey || undefined, model: claudeModel, remoteMcpUrl, remoteMcpToken: remoteMcpToken || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to save Claude settings');
      setClaudeKey('');
      setRemoteMcpToken('');
      toast.show(data.connected ? 'Claude AI connected and verified!' : `Saved, but test failed: ${data.error || data.status}`);
      await loadOverview();
    } catch (e: any) {
      toast.show(e.message, 'warning');
    } finally {
      setClaudeBusy(false);
    }
  };

  const testClaude = async () => {
    setClaudeBusy(true);
    try {
      const res = await fetch('/integration-manager/claude/test', { method: 'POST' });
      const data = await res.json();
      toast.show(data.connected ? 'Claude API connectivity verified!' : `Claude test failed: ${data.error || data.status}`, data.connected ? 'success' : 'warning');
      await loadOverview();
    } finally {
      setClaudeBusy(false);
    }
  };

  const saveN8n = async () => {
    setN8nBusy(true);
    try {
      const res = await fetch('/integration-manager/n8n/configure', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl: n8nBaseUrl,
          mcpEndpointUrl: n8nMcpUrl,
          apiKey: n8nApiKey || undefined,
          approvalWebhookUrl: n8nWebhookUrl,
          oauthClientId: n8nOauthClientId,
          oauthAuthUrl: n8nOauthAuthUrl,
          oauthTokenUrl: n8nOauthTokenUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to save n8n settings');
      setN8nApiKey('');
      if (data.workflows) setN8nWorkflows(data.workflows);
      toast.show(data.connected ? `n8n Cloud connected (${(data.workflows || []).length} workflows discovered)!` : 'n8n configuration saved.');
      await loadOverview();
    } catch (e: any) {
      toast.show(e.message, 'warning');
    } finally {
      setN8nBusy(false);
    }
  };

  const startN8nOAuth = async () => {
    setN8nBusy(true);
    try {
      const res = await fetch('/integration-manager/n8n/oauth/start', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'OAuth start failed');
      window.location.href = data.authorizationUrl;
    } catch (e: any) {
      toast.show(e.message, 'warning');
      setN8nBusy(false);
    }
  };

  const testN8n = async () => {
    setN8nBusy(true);
    try {
      const res = await fetch('/integration-manager/n8n/test', { method: 'POST' });
      const data = await res.json();
      if (data.workflows) setN8nWorkflows(data.workflows);
      toast.show(data.connected ? `n8n connected (${(data.workflows || []).length} workflows)!` : `n8n check failed: ${(data.errors || []).join('; ')}`, data.connected ? 'success' : 'warning');
      await loadOverview();
    } finally {
      setN8nBusy(false);
    }
  };

  const disconnect = async (provider: string) => {
    await fetch(`/integration-manager/${provider}`, { method: 'DELETE' });
    toast.show(`Disconnected ${provider}`);
    await loadOverview();
  };

  const toggleTool = async (permId: string, enabled: boolean) => {
    const res = await fetch(`/integration-manager/tools/${permId}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.show(d.message || 'Blocked by security policy', 'warning');
      return;
    }
    await loadOverview();
  };

  if (loading) {
    return <div className="p-4 text-sm text-gray-400">Loading Integration Manager...</div>;
  }

  return (
    <div className="flex flex-col gap-6 mb-8">
      <div>
        <h2 className="text-xl font-semibold text-textColor">Integration Manager</h2>
        <p className="text-xs text-gray-400 mt-1">
          Connect Claude AI (Anthropic API + MCP), n8n Cloud Automation, Facebook Pages, and verify Publishing Engine connectivity. All secrets are encrypted at rest on the backend.
        </p>
      </div>

      {/* Card A: Claude AI */}
      <div className="rounded-xl border border-tableBorder bg-newBgColor p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-textColor">Claude AI (Anthropic API &amp; MCP)</h3>
            <p className="text-xs text-gray-400">Powers the AI Command Center with strictly permissioned read/draft/approval tools.</p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${badgeClass(claudeConn?.status)}`}>
            {claudeConn?.status || 'disconnected'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Anthropic API Key</label>
            <input
              type="password"
              value={claudeKey}
              onChange={(e) => setClaudeKey(e.target.value)}
              placeholder={claudeConn?.hasCredentials ? 'Saved (enter new key to rotate)' : 'sk-ant-...'}
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Claude Model</label>
            <select
              value={claudeModel}
              onChange={(e) => setClaudeModel(e.target.value)}
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            >
              <option value="claude-sonnet-5-6">claude-sonnet-5-6 (Recommended)</option>
              <option value="claude-opus-5-6">claude-opus-5-6</option>
              <option value="claude-haiku-5-5">claude-haiku-5-5 (Fast)</option>
              <option value="claude-sonnet-5-5">claude-sonnet-5-5</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Remote MCP Server URL (Optional)</label>
            <input
              type="url"
              value={remoteMcpUrl}
              onChange={(e) => setRemoteMcpUrl(e.target.value)}
              placeholder="http://127.0.0.1:4010/mcp"
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Remote MCP Bearer Token (Optional)</label>
            <input
              type="password"
              value={remoteMcpToken}
              onChange={(e) => setRemoteMcpToken(e.target.value)}
              placeholder="Leave blank if unchanged"
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
        </div>

        {claudeConn?.lastError && (
          <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{claudeConn.lastError}</div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" disabled={claudeBusy} onClick={saveClaude} className="px-4 py-2 rounded-lg bg-btnPrimary text-white text-xs font-semibold">
            {claudeBusy ? 'Connecting...' : 'Save & Test Claude'}
          </button>
          {claudeConn && (
            <>
              <button type="button" disabled={claudeBusy} onClick={testClaude} className="px-3 py-2 rounded-lg border border-tableBorder text-xs text-textColor">
                Test Connection
              </button>
              <button type="button" disabled={claudeBusy} onClick={() => disconnect('claude_api')} className="px-3 py-2 rounded-lg border border-red-500/40 text-xs text-red-300">
                Disconnect
              </button>
            </>
          )}
        </div>

        {/* MCP Tool Permission Toggles */}
        {claudeConn?.toolPermissions && claudeConn.toolPermissions.length > 0 && (
          <div className="pt-3 border-t border-tableBorder">
            <div className="text-xs font-semibold text-textColor mb-2">MCP Tool Permissions (Claude cannot approve or directly publish)</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {claudeConn.toolPermissions.map((tp) => (
                <label key={tp.id} className="flex items-center justify-between gap-2 rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs cursor-pointer">
                  <div>
                    <span className="font-mono font-medium text-textColor">{tp.toolName}</span>
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-zinc-700/60 text-[10px] text-gray-300">{tp.category}</span>
                    {tp.description && <div className="text-[11px] text-gray-400 mt-0.5">{tp.description}</div>}
                  </div>
                  <input
                    type="checkbox"
                    checked={tp.enabled}
                    onChange={(e) => toggleTool(tp.id, e.target.checked)}
                    className="h-4 w-4 accent-purple-600"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Card B: n8n Cloud & MCP */}
      <div className="rounded-xl border border-tableBorder bg-newBgColor p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-textColor">n8n Cloud &amp; MCP Automation</h3>
            <p className="text-xs text-gray-400">Supports n8n Cloud API Key, MCP Bearer Endpoint, and Browser OAuth 2.0 + PKCE.</p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${badgeClass(n8nConn?.status)}`}>
            {n8nConn?.status || 'disconnected'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">n8n Cloud Base URL</label>
            <input
              type="url"
              value={n8nBaseUrl}
              onChange={(e) => setN8nBaseUrl(e.target.value)}
              placeholder="https://your-workspace.app.n8n.cloud"
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">n8n API Key (Settings → n8n API)</label>
            <input
              type="password"
              value={n8nApiKey}
              onChange={(e) => setN8nApiKey(e.target.value)}
              placeholder={n8nConn?.hasCredentials ? 'Saved (leave blank to keep)' : 'n8n API key'}
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">n8n MCP Endpoint URL (Optional)</label>
            <input
              type="url"
              value={n8nMcpUrl}
              onChange={(e) => setN8nMcpUrl(e.target.value)}
              placeholder="https://your-workspace.app.n8n.cloud/mcp/..."
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Approval Trigger Webhook URL (Optional)</label>
            <input
              type="url"
              value={n8nWebhookUrl}
              onChange={(e) => setN8nWebhookUrl(e.target.value)}
              placeholder="https://your-workspace.app.n8n.cloud/webhook/post-approved"
              className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
            />
          </div>
        </div>

        <details className="text-xs text-gray-400">
          <summary className="cursor-pointer font-medium text-gray-300">Advanced: Browser OAuth 2.0 + PKCE Configuration</summary>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2">
            <input
              value={n8nOauthClientId}
              onChange={(e) => setN8nOauthClientId(e.target.value)}
              placeholder="OAuth Client ID"
              className="rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs text-textColor"
            />
            <input
              value={n8nOauthAuthUrl}
              onChange={(e) => setN8nOauthAuthUrl(e.target.value)}
              placeholder="OAuth Authorization URL (optional if discoverable)"
              className="rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs text-textColor"
            />
            <input
              value={n8nOauthTokenUrl}
              onChange={(e) => setN8nOauthTokenUrl(e.target.value)}
              placeholder="OAuth Token URL (optional if discoverable)"
              className="rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs text-textColor"
            />
          </div>
        </details>

        {n8nConn?.lastError && (
          <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{n8nConn.lastError}</div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" disabled={n8nBusy} onClick={saveN8n} className="px-4 py-2 rounded-lg bg-btnPrimary text-white text-xs font-semibold">
            {n8nBusy ? 'Connecting...' : 'Save & Connect n8n'}
          </button>
          <button type="button" disabled={n8nBusy} onClick={startN8nOAuth} className="px-3 py-2 rounded-lg border border-purple-500/50 text-xs text-purple-300">
            Connect via Browser OAuth (PKCE)
          </button>
          {n8nConn && (
            <>
              <button type="button" disabled={n8nBusy} onClick={testN8n} className="px-3 py-2 rounded-lg border border-tableBorder text-xs text-textColor">
                Test &amp; Discover Workflows
              </button>
              <button type="button" disabled={n8nBusy} onClick={() => disconnect('n8n_mcp')} className="px-3 py-2 rounded-lg border border-red-500/40 text-xs text-red-300">
                Revoke &amp; Disconnect
              </button>
            </>
          )}
        </div>

        {n8nWorkflows.length > 0 && (
          <div className="pt-3 border-t border-tableBorder">
            <div className="text-xs font-semibold text-textColor mb-2">Discovered n8n Workflows ({n8nWorkflows.length})</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {n8nWorkflows.map((w) => (
                <div key={w.id} className="flex items-center justify-between rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium text-textColor">{w.name}</div>
                    <div className="text-[11px] font-mono text-gray-400">ID: {w.id}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${w.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-300'}`}>
                    {w.active ? 'Active' : 'Inactive'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Card C: Meta / Facebook Pages (Bhima Rate Card) */}
      <div className="rounded-xl border border-tableBorder bg-newBgColor p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-base font-semibold text-textColor">Facebook Pages (Meta Login for Business)</h3>
            <p className="text-xs text-gray-400">
              Connect multiple company Facebook Pages independently using Facebook Login for Business and the built-in publishing engine.
            </p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${badgeClass(facebookPages.length > 0 ? 'connected' : 'disconnected')}`}>
            {facebookPages.length > 0 ? `${facebookPages.length} Page(s) Connected` : 'No Pages Connected'}
          </span>
        </div>

        <div className="text-xs text-gray-400 bg-newBgColorInner border border-tableBorder rounded-lg p-3 flex flex-col gap-1">
          <div>
            <strong className="text-gray-200">OAuth Callback URI:</strong>{' '}
            <code className="text-purple-300">{typeof window !== 'undefined' ? `${window.location.origin}/integrations/social/facebook` : '/integrations/social/facebook'}</code>
          </div>
          <div>
            <strong className="text-gray-200">Requested Scopes:</strong>{' '}
            <code className="text-gray-300">pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_metadata</code>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={fbBusy}
            onClick={() => connectFacebook()}
            className="px-4 py-2 rounded-lg bg-[#1877F2] hover:bg-[#166fe5] text-white text-xs font-semibold"
          >
            {fbBusy ? 'Redirecting to Meta...' : 'Connect Facebook'}
          </button>
          <a
            href="/launches"
            className="px-3 py-2 rounded-lg border border-tableBorder text-xs text-textColor no-underline"
          >
            Open Calendar &amp; Test Publish
          </a>
        </div>

        {facebookPages.length > 0 && (
          <div className="pt-3 border-t border-tableBorder flex flex-col gap-2">
            <div className="text-xs font-semibold text-textColor">Connected Facebook Pages</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {facebookPages.map((pg: any) => (
                <div key={pg.id} className="flex items-center justify-between rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-xs">
                  <div>
                    <div className="font-medium text-textColor">{pg.name}</div>
                    <div className="text-[11px] font-mono text-gray-400">ID: {pg.id}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] ${pg.refreshNeeded ? 'bg-red-500/20 text-red-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                      {pg.refreshNeeded ? 'Reconnect Needed' : 'Active'}
                    </span>
                    {pg.refreshNeeded && (
                      <button
                        type="button"
                        onClick={() => connectFacebook(pg.id)}
                        className="px-2 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px]"
                      >
                        Reconnect
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Card D: SocialAI Publishing Engine API */}
      <div className="rounded-xl border border-tableBorder bg-newBgColor p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-textColor">SocialAI Publishing Engine API</h3>
            <p className="text-xs text-gray-400">Automatically uses your organization session, connected social channels, and Temporal scheduler.</p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${badgeClass(postizApi?.status)}`}>
            {postizApi?.status || 'connected'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg border border-tableBorder bg-newBgColorInner p-3">
            <div className="text-lg font-bold text-textColor">{postizApi?.totalSocialAccounts ?? 0}</div>
            <div className="text-[11px] text-gray-400">Connected Channels</div>
          </div>
          <div className="rounded-lg border border-tableBorder bg-newBgColorInner p-3">
            <div className="text-lg font-bold text-emerald-400">{postizApi?.healthyAccounts ?? 0}</div>
            <div className="text-[11px] text-gray-400">Healthy Channels</div>
          </div>
          <div className="rounded-lg border border-tableBorder bg-newBgColorInner p-3">
            <div className="text-lg font-bold text-red-400">{postizApi?.disconnectedAccounts ?? 0}</div>
            <div className="text-[11px] text-gray-400">Need Reconnect</div>
          </div>
        </div>
      </div>

      {/* Recent Connection Activity & Audit Logs */}
      {overview?.activityLogs?.length > 0 && (
        <div className="rounded-xl border border-tableBorder bg-newBgColor p-5">
          <h3 className="text-sm font-semibold text-textColor mb-3">Recent Integration &amp; Security Activity</h3>
          <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            {overview.activityLogs.slice(0, 15).map((log: any) => (
              <div key={log.id} className="flex items-center justify-between text-xs border-b border-tableBorder/50 pb-1.5">
                <div>
                  <span className="font-mono text-purple-300">{log.action}</span>
                  <span className="text-gray-400 ml-2">({log.actorType})</span>
                </div>
                <span className="text-[11px] text-gray-500">{new Date(log.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
