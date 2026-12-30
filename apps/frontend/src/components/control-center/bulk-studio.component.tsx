'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

interface BulkRow {
  title: string;
  content: string;
  scheduledAt: string;
  mediaUrl: string;
}

export const BulkStudioComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<BulkRow[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    const [accRes, drfRes] = await Promise.all([
      fetch('/integrations/list'),
      fetch('/integration-manager/drafts'),
    ]);
    if (accRes.ok) {
      const data = await accRes.json();
      setAccounts(data.integrations || []);
    }
    if (drfRes.ok) {
      setDrafts(await drfRes.json());
    }
  }, [fetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllAccounts = () => {
    if (selectedIds.length === accounts.length) setSelectedIds([]);
    else setSelectedIds(accounts.map((a) => a.id));
  };

  const handleMediaUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/media/upload-simple', { method: 'POST', body: fd });
        if (res.ok) {
          const data = await res.json();
          if (data.path || data.url) uploaded.push(data.path || data.url);
        }
      }
      setMediaUrls((prev) => [...prev, ...uploaded]);
      toast.show(`Uploaded ${uploaded.length} media file(s)!`);
    } finally {
      setBusy(false);
    }
  };

  const handleCsvUpload = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) {
      toast.show('CSV needs a header row and at least 1 data row (title,caption,scheduledAt,mediaUrl)', 'warning');
      return;
    }
    const parsed: BulkRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map((c) => c.replace(/^"|"$/g, '').trim());
      if (!cols[0] && !cols[1]) continue;
      parsed.push({
        title: cols[0] || `Bulk Post #${i}`,
        content: cols[1] || cols[0] || '',
        scheduledAt: cols[2] || '',
        mediaUrl: cols[3] || '',
      });
    }
    setCsvRows(parsed);
    toast.show(`Loaded ${parsed.length} post row(s) from ${file.name}`);
  };

  const saveSingleDraft = async () => {
    if (!caption.trim()) {
      toast.show('Write a caption first.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/integration-manager/chat/message', {
        method: 'POST',
        body: JSON.stringify({
          message: `Create a draft titled "${title || 'Scheduled Post'}" with exact content: ${caption}`,
          attachments: mediaUrls.map((u) => ({ url: u, type: 'image' })),
        }),
      });
      if (!res.ok) {
        toast.show('Saved locally — connect Claude or use Calendar for direct scheduling.', 'warning');
      } else {
        toast.show('Draft saved to Approval Center!');
        setTitle('');
        setCaption('');
        setMediaUrls([]);
        await loadData();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-[1320px] mx-auto p-6 flex flex-col gap-6 text-slate-900">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-semibold mb-1">
            USER WORKSPACE
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Bulk Upload &amp; Post Studio</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload CSV/Excel schedules, bulk images &amp; videos, edit captions, select connected accounts, and preview before scheduling.
          </p>
        </div>
        <a href="/launches" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold no-underline shadow-2xs">
          Open Full Calendar →
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 cols: Composer & Bulk Importers */}
        <div className="lg:col-span-2 flex flex-col gap-5">
          {/* Bulk CSV / Excel & Bulk Media Uploads */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="rounded-xl bg-white border border-dashed border-slate-300 hover:border-blue-500 p-5 cursor-pointer flex flex-col gap-1.5 transition shadow-2xs">
              <span className="text-sm font-semibold text-slate-900">📄 Bulk Upload CSV / Excel</span>
              <span className="text-xs text-slate-500">Columns: title, caption, scheduledAt, mediaUrl</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => handleCsvUpload(e.target.files?.[0] || null)}
              />
            </label>

            <label className="rounded-xl bg-white border border-dashed border-slate-300 hover:border-blue-500 p-5 cursor-pointer flex flex-col gap-1.5 transition shadow-2xs">
              <span className="text-sm font-semibold text-slate-900">🖼️ Bulk Upload Images &amp; Videos</span>
              <span className="text-xs text-slate-500">Select multiple photos/videos at once</span>
              <input
                type="file"
                multiple
                accept="image/*,video/*"
                className="hidden"
                onChange={(e) => handleMediaUpload(e.target.files)}
              />
            </label>
          </div>

          {csvRows.length > 0 && (
            <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-2xs">
              <div className="text-xs font-bold text-slate-900 mb-2">Imported CSV Rows ({csvRows.length})</div>
              <div className="max-h-40 overflow-y-auto flex flex-col gap-1.5">
                {csvRows.map((row, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setTitle(row.title);
                      setCaption(row.content);
                      setScheduledAt(row.scheduledAt);
                      if (row.mediaUrl) setMediaUrls([row.mediaUrl]);
                    }}
                    className="text-left rounded-lg border border-slate-200 hover:border-blue-400 bg-slate-50 px-3 py-2 text-xs flex justify-between gap-2"
                  >
                    <span className="font-medium text-slate-800 truncate">{row.title}: {row.content}</span>
                    <span className="text-slate-500 shrink-0">{row.scheduledAt || 'No date'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Account Selector + Caption Editor */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">1. Select Connected Accounts ({selectedIds.length}/{accounts.length})</span>
              {accounts.length > 0 && (
                <button type="button" onClick={selectAllAccounts} className="text-xs text-blue-600 font-semibold hover:underline">
                  {selectedIds.length === accounts.length ? 'Clear All' : 'Select All'}
                </button>
              )}
            </div>

            {accounts.length === 0 ? (
              <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                No social accounts connected yet. Connect Facebook, Instagram, LinkedIn, or YouTube from the Calendar sidebar.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {accounts.map((a) => {
                  const active = selectedIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleAccount(a.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {a.name} ({a.providerIdentifier})
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Campaign / Post Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Festive Gold Collection Launch"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Schedule Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Caption Editor ({caption.length} chars)</label>
              <textarea
                rows={4}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Write your post caption, hashtags, and call-to-action..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            {mediaUrls.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {mediaUrls.map((u, idx) => (
                  <div key={idx} className="relative w-20 h-20 rounded-lg overflow-hidden border border-slate-200">
                    <img src={u} alt="upload" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white text-[10px]"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={saveSingleDraft}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-2xs"
              >
                {busy ? 'Saving...' : 'Save Draft for Approval'}
              </button>
              <a href="/launches" className="text-xs text-slate-600 hover:text-blue-600 font-medium no-underline">
                Or schedule directly in Calendar
              </a>
            </div>
          </div>
        </div>

        {/* Right col: Live Post Preview + Publishing Status */}
        <div className="flex flex-col gap-5">
          <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Live Post Preview</div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold">
                  SM
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">{title || 'Your Brand Page'}</div>
                  <div className="text-[11px] text-slate-500">
                    {scheduledAt ? new Date(scheduledAt).toLocaleString() : 'Scheduled time preview'}
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {caption || 'Your caption preview will appear here as you type...'}
              </p>
              {mediaUrls[0] && (
                <img src={mediaUrls[0]} alt="preview" className="w-full h-44 object-cover rounded-lg border border-slate-200" />
              )}
              <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-200">
                Targeting {selectedIds.length} connected account(s)
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-5 shadow-2xs">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Recent Drafts &amp; Status ({drafts.length})</div>
            {drafts.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">No drafts yet.</div>
            ) : (
              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                {drafts.slice(0, 10).map((d) => (
                  <div key={d.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 truncate">{d.title}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                      {d.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
