'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

export const WorkflowMonitorComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [executions, setExecutions] = useState<any[]>([]);
  const [filter, setFilter] = useState<'all' | 'running' | 'succeeded' | 'failed'>('all');
  const [n8nConn, setN8nConn] = useState<any>(null);
  const [n8nWorkflows, setN8nWorkflows] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [showConnect, setShowConnect] = useState(false);

  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const [exRes, ovRes] = await Promise.all([
      fetch('/integration-manager/workflows/executions?limit=50'),
      fetch('/integration-manager/overview'),
    ]);
    if (exRes.ok) setExecutions(await exRes.json());
    if (ovRes.ok) {
      const ov = await ovRes.json();
      const conn = (ov.connections || []).find((c: any) => c.provider === 'n8n_mcp');
      setN8nConn(conn || null);
      if (conn) {
        setBaseUrl((prev) => prev || conn.config?.baseUrl || '');
        setWebhookUrl((prev) => prev || conn.config?.approvalWebhookUrl || '');
      }
      if (!conn || conn.status !== 'connected') {
        setShowConnect(true);
      }
    }
  }, [fetch]);

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 5000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const connectN8n = async () => {
    setBusy(true);
    try {
      const res = await fetch('/integration-manager/n8n/configure', {
        method: 'POST',
        body: JSON.stringify({
          baseUrl,
          apiKey: apiKey || undefined,
          approvalWebhookUrl: webhookUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Connection failed');
      setApiKey('');
      if (data.workflows) setN8nWorkflows(data.workflows);
      toast.show(
        data.connected
          ? `n8n Cloud connected (${(data.workflows || []).length} workflows)!`
          : 'Saved, but n8n test did not connect yet.'
      );
      if (data.connected) setShowConnect(false);
      await loadAll();
    } catch (err: any) {
      toast.show(err.message, 'warning');
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const [testRes, syncRes] = await Promise.all([
        fetch('/integration-manager/n8n/test', { method: 'POST' }),
        fetch('/integration-manager/workflows/sync', { method: 'POST' }),
      ]);
      if (testRes.ok) {
        const td = await testRes.json();
        if (td.workflows) setN8nWorkflows(td.workflows);
      }
      const sd = await syncRes.json();
      if (!syncRes.ok) throw new Error(sd.message || sd.error || 'Sync failed');
      toast.show(`Synced ${sd.syncedCount} execution(s) from n8n Cloud`);
      await loadAll();
    } catch (err: any) {
      toast.show(err.message, 'warning');
    } finally {
      setBusy(false);
    }
  };

  const simulateRun = async () => {
    const res = await fetch('/integration-manager/workflows/simulate', { method: 'POST' });
    if (res.ok) {
      toast.show('Simulated 30-page n8n workflow execution!');
      await loadAll();
    }
  };

  const retry = async (executionId: string) => {
    const res = await fetch(`/integration-manager/workflows/executions/${encodeURIComponent(executionId)}/retry`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) {
      toast.show(data.message || 'Retry not permitted', 'warning');
      return;
    }
    toast.show(`Retry queued for execution ${executionId}`);
    loadAll();
  };

  const filtered = executions.filter((e) => (filter === 'all' ? true : e.status === filter));
  const runningCount = executions.filter((e) => e.status === 'running' || e.status === 'retrying').length;
  const okCount = executions.filter((e) => e.status === 'succeeded').length;
  const failCount = executions.filter((e) => e.status === 'failed').length;

  return (
    <div className="flex flex-col gap-5 p-6 text-textColor w-full max-w-[1300px]">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold">n8n Workflow Monitor</h1>
          <p className="text-xs text-gray-400">
            Connect n8n Cloud and watch every workflow execution, node step, and error live inside SocialAI Control Center.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setShowConnect((v) => !v)} className="px-3 py-2 rounded-lg border border-tableBorder text-xs">
            {showConnect ? 'Hide n8n Setup' : 'Configure n8n Cloud'}
          </button>
          <button type="button" disabled={busy} onClick={syncNow} className="px-3 py-2 rounded-lg border border-purple-500/50 text-purple-300 text-xs">
            Sync n8n Cloud
          </button>
          <button type="button" onClick={simulateRun} className="px-3 py-2 rounded-lg border border-tableBorder text-xs">
            + Test Live Run
          </button>
          <button type="button" onClick={loadAll} className="px-4 py-2 rounded-lg bg-btnPrimary text-white text-xs font-semibold">
            Refresh
          </button>
        </div>
      </div>

      {/* Inline n8n Cloud Connection Card */}
      {showConnect && (
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Connect n8n Cloud Workspace</span>
            <span className={`px-2.5 py-0.5 rounded-full text-xs ${n8nConn?.status === 'connected' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-gray-300'}`}>
              {n8nConn?.status || 'not connected'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://your-workspace.app.n8n.cloud"
              className="rounded-lg border border-tableBorder bg-newBgColor px-3 py-2 text-xs text-textColor"
            />
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={n8nConn?.hasCredentials ? 'API key saved (leave blank to keep)' : 'n8n Cloud API Key'}
              className="rounded-lg border border-tableBorder bg-newBgColor px-3 py-2 text-xs text-textColor"
            />
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="Approval Webhook URL (optional)"
              className="rounded-lg border border-tableBorder bg-newBgColor px-3 py-2 text-xs text-textColor"
            />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={connectN8n} className="px-4 py-2 rounded-lg bg-btnPrimary text-white text-xs font-semibold">
              {busy ? 'Connecting...' : 'Save & Connect n8n Cloud'}
            </button>
          </div>
        </div>
      )}

      {/* Discovered n8n Workflows */}
      {n8nWorkflows.length > 0 && (
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4">
          <div className="text-xs font-semibold mb-2">Connected n8n Cloud Workflows ({n8nWorkflows.length})</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {n8nWorkflows.map((w) => (
              <div key={w.id} className="flex items-center justify-between rounded-lg border border-tableBorder bg-newBgColor px-3 py-2 text-xs">
                <div>
                  <div className="font-medium">{w.name}</div>
                  <div className="text-[10px] font-mono text-gray-400">ID: {w.id}</div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] ${w.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-gray-300'}`}>
                  {w.active ? 'Active' : 'Inactive'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4">
          <div className="text-xs text-gray-400">Total Runs</div>
          <div className="text-2xl font-bold mt-1">{executions.length}</div>
        </div>
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4">
          <div className="text-xs text-gray-400">Running Now</div>
          <div className="text-2xl font-bold text-blue-400 mt-1">{runningCount}</div>
        </div>
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4">
          <div className="text-xs text-gray-400">Succeeded</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{okCount}</div>
        </div>
        <div className="rounded-xl border border-tableBorder bg-newBgColorInner p-4">
          <div className="text-xs text-gray-400">Failed</div>
          <div className="text-2xl font-bold text-red-400 mt-1">{failCount}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        {(['all', 'running', 'succeeded', 'failed'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs capitalize ${filter === f ? 'bg-btnPrimary text-white' : 'border border-tableBorder text-gray-300'}`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Executions List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-tableBorder p-10 text-center text-sm text-gray-400">
          No n8n workflow executions yet. Connect n8n Cloud above or click <strong>+ Test Live Run</strong> to preview a live execution.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((ex) => (
            <div key={ex.id} className="rounded-xl border border-tableBorder bg-newBgColorInner p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{ex.workflowName}</span>
                  <span className="font-mono text-xs text-gray-400">{ex.executionId}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] border border-tableBorder">{ex.status}</span>
                </div>
                {ex.retryable && ex.status === 'failed' && (
                  <button type="button" onClick={() => retry(ex.executionId)} className="px-3 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs">
                    Retry Execution
                  </button>
                )}
              </div>
              <div className="text-xs text-gray-400 flex gap-4 flex-wrap">
                <span>Started: {new Date(ex.startedAt).toLocaleString()}</span>
                <span>Completed: {ex.finishedAt ? new Date(ex.finishedAt).toLocaleString() : 'In progress'}</span>
                <span>Succeeded Ops: <strong className="text-emerald-400">{ex.succeededCount}</strong></span>
                <span>Failed Ops: <strong className="text-red-400">{ex.failedCount}</strong></span>
              </div>
              {ex.nodes?.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-tableBorder">
                  {ex.nodes.map((n: any, i: number) => (
                    <span key={i} className="px-2.5 py-1 rounded-lg text-xs border border-tableBorder bg-newBgColor">
                      {n.status === 'succeeded' ? '✓' : n.status === 'failed' ? '✕' : '⟳'} {n.name}
                    </span>
                  ))}
                </div>
              )}
              {ex.errorMessage && (
                <div className="text-xs font-mono text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
                  {ex.errorMessage}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
