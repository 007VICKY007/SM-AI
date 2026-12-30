'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

export const OwnerControlComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [ovRes, uRes] = await Promise.all([
        fetch('/owner-control/overview'),
        fetch('/owner-control/users'),
      ]);
      if (ovRes.status === 403 || uRes.status === 403) {
        setForbidden(true);
        return;
      }
      if (ovRes.ok) setOverview(await ovRes.json());
      if (uRes.ok) setUsers(await uRes.json());
    } finally {
      setLoading(false);
    }
  }, [fetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const changeRole = async (userId: string, role: string) => {
    const res = await fetch(`/owner-control/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.show(data.message || 'Could not update role', 'warning');
      return;
    }
    toast.show(`Role updated to ${role}`);
    loadAll();
  };

  const toggleActive = async (userId: string, activated: boolean) => {
    const res = await fetch(`/owner-control/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ activated }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.show(data.message || 'Could not update status', 'warning');
      return;
    }
    toast.show(activated ? 'User activated' : 'User deactivated');
    loadAll();
  };

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Loading Owner Master Control...</div>;
  }

  if (forbidden) {
    return (
      <div className="p-8 max-w-lg mx-auto my-12 rounded-2xl bg-white border border-red-200 shadow-sm text-center">
        <div className="text-lg font-bold text-slate-900">Owner Access Required</div>
        <p className="text-xs text-slate-500 mt-2">
          Only the platform OWNER can access Master Control, user role management, and system health.
        </p>
      </div>
    );
  }

  const kpis = overview?.kpis || {};
  const health = overview?.platformHealth || {};

  const statusPill = (st: string) => {
    const ok = ['healthy', 'configured', 'connected'].includes(st);
    return ok
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'bg-amber-50 text-amber-700 border border-amber-200';
  };

  return (
    <div className="w-full max-w-[1360px] mx-auto p-6 flex flex-col gap-6 text-slate-900">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold mb-1">
            OWNER MASTER CONTROL
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Platform Command &amp; Governance</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time overview of all users, workspaces, social accounts, publishing queue, MCP, and platform health.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href="/settings?tab=integrations" className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 no-underline">
            Integrations &amp; MCP
          </a>
          <button type="button" onClick={loadAll} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-2xs">
            Refresh Metrics
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {[
          { label: 'Total Users', val: kpis.totalUsers ?? 0, accent: 'text-slate-900' },
          { label: 'Active Workspaces', val: kpis.activeWorkspaces ?? 0, accent: 'text-blue-600' },
          { label: 'Connected Accounts', val: kpis.connectedAccounts ?? 0, accent: 'text-indigo-600' },
          { label: 'Scheduled Posts', val: kpis.scheduledPosts ?? 0, accent: 'text-amber-600' },
          { label: 'Published Posts', val: kpis.publishedPosts ?? 0, accent: 'text-emerald-600' },
          { label: 'Failed Posts', val: kpis.failedPosts ?? 0, accent: 'text-red-600' },
        ].map((k) => (
          <div key={k.label} className="rounded-xl bg-white border border-slate-200 p-4 shadow-2xs">
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className={`text-2xl font-extrabold mt-1 ${k.accent}`}>{k.val}</div>
          </div>
        ))}
      </div>

      {/* Platform Health Grid */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
        <h2 className="text-sm font-bold text-slate-900 mb-3">Platform &amp; Automation Health</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { name: 'PostgreSQL DB', status: health.database || 'healthy' },
            { name: 'Claude AI API', status: health.claudeAi || 'disconnected' },
            { name: 'Remote Claude MCP', status: health.remoteMcp || 'unconfigured' },
            { name: 'Meta Business OAuth', status: health.facebookBusiness || 'unconfigured' },
            { name: 'n8n Automation', status: health.n8nCloud || 'disconnected' },
          ].map((h) => (
            <div key={h.name} className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">{h.name}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${statusPill(h.status)}`}>
                {h.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* User & Role Management */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-900">User &amp; Role Management ({users.length})</h2>
          <span className="text-xs text-slate-500">Roles: OWNER (full control), ADMIN (workspace), USER (bulk &amp; calendar)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">User</th>
                <th className="py-2.5 px-3 font-semibold">Workspace</th>
                <th className="py-2.5 px-3 font-semibold">Role</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold">Joined</th>
                <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 hover:bg-slate-50/60">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900">{u.name}</div>
                    <div className="text-[11px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">{u.workspaceName}</td>
                  <td className="py-2.5 px-3">
                    <select
                      value={u.role}
                      onChange={(e) => changeRole(u.id, e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="USER">USER</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${u.activated ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                      {u.activated ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-500">{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleActive(u.id, !u.activated)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-100"
                    >
                      {u.activated ? 'Disable' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Publishing Queue + Recent Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Publishing Queue ({(overview?.publishingQueue || []).length})</h2>
          {(overview?.publishingQueue || []).length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">No queued or failed posts right now.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {overview.publishingQueue.map((p: any) => (
                <div key={p.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs flex justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{p.content || '(Media post)'}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {p.integration?.name || 'Channel'} · {new Date(p.publishDate).toLocaleString()}
                    </div>
                  </div>
                  <span className={`self-start px-2 py-0.5 rounded-full text-[10px] font-semibold ${p.state === 'ERROR' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
                    {p.state}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Recent Security &amp; Audit Activity</h2>
          {(overview?.recentActivities || []).length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">No audit entries recorded yet.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {overview.recentActivities.map((a: any) => (
                <div key={a.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                  <div>
                    <span className="font-mono font-semibold text-blue-700">{a.action}</span>
                    <span className="text-slate-500 ml-2">({a.actorType})</span>
                  </div>
                  <span className="text-[11px] text-slate-400">{new Date(a.createdAt).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
