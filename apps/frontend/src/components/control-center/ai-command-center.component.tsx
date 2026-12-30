'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

const EXAMPLE_PROMPTS = [
  'Show all my connected social accounts and check their health.',
  'Check the status of today\'s scheduled posts.',
  'Create a 7-day jewellery campaign draft for approval.',
  'Show failed n8n workflow executions.',
];

export const AiCommandCenterComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [view, setView] = useState<'chat' | 'approvals'>('chat');
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [input, setInput] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [sending, setSending] = useState(false);

  const loadConversations = useCallback(async () => {
    const res = await fetch('/integration-manager/chat/conversations');
    if (res.ok) setConversations(await res.json());
  }, [fetch]);

  const loadDrafts = useCallback(async () => {
    const res = await fetch('/integration-manager/drafts');
    if (res.ok) setDrafts(await res.json());
  }, [fetch]);

  const openConversation = useCallback(
    async (id: string) => {
      setActiveConvId(id);
      const res = await fetch(`/integration-manager/chat/conversations/${id}`);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    },
    [fetch]
  );

  useEffect(() => {
    loadConversations();
    loadDrafts();
  }, [loadConversations, loadDrafts]);

  const newConversation = () => {
    setActiveConvId(null);
    setMessages([]);
  };

  const sendMessage = async (textOverride?: string) => {
    const msgText = (textOverride ?? input).trim();
    if (!msgText || sending) return;
    setSending(true);

    const attachments = mediaUrl.trim() ? [{ url: mediaUrl.trim(), type: 'media' }] : [];
    setMessages((prev) => [...prev, { id: 'temp_' + Date.now(), role: 'user', content: msgText, attachments, toolCalls: [] }]);
    setInput('');
    setMediaUrl('');

    try {
      const res = await fetch('/integration-manager/chat/message', {
        method: 'POST',
        body: JSON.stringify({ conversationId: activeConvId || undefined, message: msgText, attachments }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Claude request failed');

      setActiveConvId(data.conversationId);
      setMessages((prev) => [...prev, data.message]);
      await loadConversations();
      await loadDrafts();
    } catch (err: any) {
      toast.show(err.message, 'warning');
    } finally {
      setSending(false);
    }
  };

  const approveDraft = async (id: string) => {
    const res = await fetch(`/integration-manager/drafts/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reviewNote: 'Approved in AI Command Center' }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.show(data.message || 'Approval failed', 'warning');
      return;
    }
    toast.show('Draft approved!');
    await loadDrafts();
  };

  const rejectDraft = async (id: string) => {
    await fetch(`/integration-manager/drafts/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reviewNote: 'Needs revision' }),
    });
    toast.show('Draft rejected.');
    await loadDrafts();
  };

  const pendingCount = drafts.filter((d) => d.status === 'pending_approval').length;

  return (
    <div className="flex flex-col h-full w-full p-5 gap-4 text-textColor">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold">AI Command Center</h1>
          <p className="text-xs text-gray-400">
            Control accounts, campaigns, drafts, and n8n status via Claude MCP. All publishing requires human approval.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView('chat')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${view === 'chat' ? 'bg-btnPrimary text-white' : 'border border-tableBorder'}`}
          >
            Claude Chat
          </button>
          <button
            type="button"
            onClick={() => setView('approvals')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${view === 'approvals' ? 'bg-btnPrimary text-white' : 'border border-tableBorder'}`}
          >
            Approval Center {pendingCount > 0 ? `(${pendingCount})` : ''}
          </button>
        </div>
      </div>

      {view === 'chat' ? (
        <div className="flex flex-1 min-h-[540px] gap-4 overflow-hidden">
          {/* Conversation History Sidebar */}
          <div className="w-60 shrink-0 rounded-xl border border-tableBorder bg-newBgColorInner p-3 flex flex-col gap-2 overflow-y-auto">
            <button
              type="button"
              onClick={newConversation}
              className="w-full py-2 px-3 rounded-lg bg-btnPrimary text-white text-xs font-semibold"
            >
              + New Conversation
            </button>
            <div className="flex flex-col gap-1 mt-1">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => openConversation(c.id)}
                  className={`text-left px-2.5 py-2 rounded-lg text-xs truncate ${
                    activeConvId === c.id ? 'bg-boxHover text-white font-medium' : 'text-gray-400 hover:bg-boxHover/50'
                  }`}
                >
                  {c.title}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Area */}
          <div className="flex-1 rounded-xl border border-tableBorder bg-newBgColorInner flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {messages.length === 0 ? (
                <div className="my-auto text-center max-w-lg mx-auto">
                  <div className="text-sm font-semibold mb-2">Ask Claude to manage your social media operations</div>
                  <div className="grid grid-cols-1 gap-2 mt-3">
                    {EXAMPLE_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendMessage(p)}
                        className="text-left text-xs px-3 py-2.5 rounded-lg border border-tableBorder hover:bg-boxHover"
                      >
                        “{p}”
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap ${
                        m.role === 'user' ? 'bg-btnPrimary text-white' : 'bg-newBgColor border border-tableBorder text-textColor'
                      }`}
                    >
                      {m.content}
                      {m.toolCalls?.length > 0 && (
                        <div className="mt-3 pt-2 border-t border-tableBorder flex flex-wrap gap-1.5">
                          {m.toolCalls.map((tc: any, idx: number) => (
                            <span key={idx} className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-500/40 text-[11px] font-mono text-purple-200">
                              MCP: {tc.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Composer */}
            <div className="border-t border-tableBorder p-3 flex flex-col gap-2 bg-newBgColor">
              <input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="Optional image/video attachment URL..."
                className="w-full rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-1.5 text-xs text-textColor"
              />
              <div className="flex gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()}
                  placeholder="Ask Claude to inspect accounts, plan a campaign, or draft posts..."
                  className="flex-1 rounded-lg border border-tableBorder bg-newBgColorInner px-3 py-2 text-sm text-textColor"
                />
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => sendMessage()}
                  className="px-5 py-2 rounded-lg bg-btnPrimary text-white text-sm font-semibold"
                >
                  {sending ? 'Running...' : 'Send'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Human Approval Center */
        <div className="flex flex-col gap-3">
          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-tableBorder p-10 text-center text-sm text-gray-400">
              No AI-prepared drafts yet. Ask Claude in the Chat tab to prepare a campaign or post draft.
            </div>
          ) : (
            drafts.map((d) => (
              <div key={d.id} className="rounded-xl border border-tableBorder bg-newBgColorInner p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="font-semibold text-sm">{d.title}</div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs border border-tableBorder">{d.status}</span>
                </div>
                <p className="text-xs text-gray-300 whitespace-pre-wrap">{d.content}</p>
                <div className="text-[11px] text-gray-400 flex gap-4 flex-wrap">
                  <span>Target Accounts: <strong>{(d.targetIntegrationIds || []).length}</strong></span>
                  <span>Scheduled: <strong>{d.scheduledAt ? new Date(d.scheduledAt).toLocaleString() : 'Not set'}</strong></span>
                  <span>Approval Version: <strong>v{d.approvalVersion}</strong></span>
                </div>
                {(d.status === 'pending_approval' || d.status === 'draft') && (
                  <div className="flex gap-2 mt-1">
                    <button type="button" onClick={() => approveDraft(d.id)} className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                      Approve Post
                    </button>
                    <button type="button" onClick={() => rejectDraft(d.id)} className="px-3.5 py-1.5 rounded-lg border border-red-500/40 text-red-300 text-xs">
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
