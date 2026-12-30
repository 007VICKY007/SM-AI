'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useToaster } from '@gitroom/react/toaster/toaster';

const EXAMPLE_PROMPTS = [
  'Show all my connected social accounts and check their health.',
  "Check the status of today's scheduled posts.",
  'Create a 7-day jewellery campaign draft for approval.',
  'Show failed n8n workflow executions.',
];

const CLAUDE_MODELS = [
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
];

// Inline markdown parser: **bold**, *italic*, `code`
function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-mono text-[12px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic text-slate-700">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

// Clean rich Markdown renderer for headings, tables, lists, code blocks, paragraphs
const RichMarkdown: React.FC<{ content: string; typing?: boolean }> = ({ content, typing }) => {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre
          key={key++}
          className="my-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 overflow-x-auto text-xs font-mono text-slate-800 leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3.5 py-2.5 font-semibold text-slate-800">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                  {r.map((cell, ci) => (
                    <td key={ci} className="px-3.5 py-2 text-slate-700">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-base font-bold text-slate-900 mt-3 mb-1.5'
          : level === 2
          ? 'text-sm font-bold text-slate-900 mt-3 mb-1'
          : 'text-sm font-semibold text-blue-700 mt-2.5 mb-1';
      blocks.push(
        <div key={key++} className={cls}>
          {renderInline(headingMatch[2])}
        </div>
      );
      i++;
      continue;
    }

    // Bullet list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="my-2 space-y-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
              <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="my-2 space-y-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
              <span className="text-xs font-semibold text-blue-600 mt-[2px] min-w-[18px]">{idx + 1}.</span>
              <span>{renderInline(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={key++} className="my-1.5 text-[13.5px] leading-relaxed text-slate-700">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return (
    <div className="space-y-0.5">
      {blocks}
      {typing && (
        <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-purple-400 animate-pulse rounded-sm" />
      )}
    </div>
  );
};

// Smooth letter-by-letter animated assistant message
const AnimatedAssistantContent: React.FC<{ content: string; animate: boolean }> = ({ content, animate }) => {
  const [shownLen, setShownLen] = useState(animate ? 0 : content.length);

  useEffect(() => {
    if (!animate) {
      setShownLen(content.length);
      return;
    }
    setShownLen(0);
    let pos = 0;
    const step = Math.max(2, Math.ceil(content.length / 90));
    const timer = window.setInterval(() => {
      pos = Math.min(content.length, pos + step);
      setShownLen(pos);
      if (pos >= content.length) {
        window.clearInterval(timer);
      }
    }, 16);
    return () => window.clearInterval(timer);
  }, [content, animate]);

  return <RichMarkdown content={content.slice(0, shownLen)} typing={animate && shownLen < content.length} />;
};

export const AiCommandCenterComponent: React.FC = () => {
  const fetch = useFetch();
  const toast = useToaster();

  const [view, setView] = useState<'chat' | 'approvals'>('chat');
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);

  // Composer state
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Array<{ url: string; type: string; name: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);

  // + Menu & Popover / Modal state
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [connectorsOpen, setConnectorsOpen] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaItems, setMediaItems] = useState<any[]>([]);

  // Live overview / connector state
  const [overview, setOverview] = useState<any>(null);
  const [selectedModel, setSelectedModel] = useState('claude-sonnet-4-20250514');
  const [claudeKey, setClaudeKey] = useState('');
  const [remoteMcpUrl, setRemoteMcpUrl] = useState('');
  const [n8nBaseUrl, setN8nBaseUrl] = useState('');
  const [n8nApiKey, setN8nApiKey] = useState('');
  const [connectorBusy, setConnectorBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const [animatedMsgId, setAnimatedMsgId] = useState<string | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const loadOverview = useCallback(async () => {
    const res = await fetch('/integration-manager/overview');
    if (res.ok) {
      const data = await res.json();
      setOverview(data);
      const claude = (data.connections || []).find((c: any) => c.provider === 'claude_api');
      if (claude?.config?.model) setSelectedModel(claude.config.model);
      if (claude?.config?.remoteMcpUrl) setRemoteMcpUrl(claude.config.remoteMcpUrl);
      const n8n = (data.connections || []).find((c: any) => c.provider === 'n8n_mcp');
      if (n8n?.config?.baseUrl) setN8nBaseUrl(n8n.config.baseUrl);
    }
  }, [fetch]);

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
    loadOverview();
    loadConversations();
    loadDrafts();
  }, [loadOverview, loadConversations, loadDrafts]);

  // Ctrl+U shortcut for file upload + click-outside to close + menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        fileInputRef.current?.click();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  const claudeConn = overview?.connections?.find((c: any) => c.provider === 'claude_api');
  const n8nConn = overview?.connections?.find((c: any) => c.provider === 'n8n_mcp');
  const disconnectedCount = (claudeConn?.status === 'connected' ? 0 : 1) + (n8nConn?.status === 'connected' ? 0 : 1);

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setPlusMenuOpen(false);
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/media/upload-simple', { method: 'POST', body: fd });
        if (!res.ok) throw new Error(`Upload failed for ${file.name}`);
        const data = await res.json();
        const url = data.path || data.url;
        if (url) {
          setAttachments((prev) => [
            ...prev,
            { url, type: file.type.startsWith('video') ? 'video' : 'image', name: file.name },
          ]);
        }
      }
      toast.show('Media uploaded and attached!');
    } catch (err: any) {
      toast.show(err.message || 'Upload failed', 'warning');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openMediaLibrary = async () => {
    setPlusMenuOpen(false);
    setMediaPickerOpen(true);
    const res = await fetch('/media?page=1');
    if (res.ok) {
      const data = await res.json();
      setMediaItems(data.results || data || []);
    }
  };

  const startVoiceInput = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.show('Voice input is not supported in this browser.', 'warning');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  const saveClaudeConnector = async () => {
    setConnectorBusy(true);
    try {
      const res = await fetch('/integration-manager/claude/configure', {
        method: 'POST',
        body: JSON.stringify({ apiKey: claudeKey || undefined, model: selectedModel, remoteMcpUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to connect Claude');
      setClaudeKey('');
      toast.show(data.connected ? 'Claude AI connected!' : `Saved, test status: ${data.error || data.status}`);
      await loadOverview();
    } catch (e: any) {
      toast.show(e.message, 'warning');
    } finally {
      setConnectorBusy(false);
    }
  };

  const saveN8nConnector = async () => {
    setConnectorBusy(true);
    try {
      const res = await fetch('/integration-manager/n8n/configure', {
        method: 'POST',
        body: JSON.stringify({ baseUrl: n8nBaseUrl, apiKey: n8nApiKey || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to connect n8n');
      setN8nApiKey('');
      toast.show(data.connected ? `n8n Cloud connected (${(data.workflows || []).length} workflows)!` : 'n8n settings saved');
      await loadOverview();
    } catch (e: any) {
      toast.show(e.message, 'warning');
    } finally {
      setConnectorBusy(false);
    }
  };

  const toggleMcpTool = async (permId: string, enabled: boolean) => {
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

  const newConversation = () => {
    setActiveConvId(null);
    setMessages([]);
  };

  const sendMessage = async (textOverride?: string) => {
    const msgText = (textOverride ?? input).trim();
    if (!msgText || sending) return;
    setSending(true);

    const currentAttachments = [...attachments];
    setMessages((prev) => [
      ...prev,
      { id: 'temp_' + Date.now(), role: 'user', content: msgText, attachments: currentAttachments, toolCalls: [] },
    ]);
    setInput('');
    setAttachments([]);

    try {
      const res = await fetch('/integration-manager/chat/message', {
        method: 'POST',
        body: JSON.stringify({ conversationId: activeConvId || undefined, message: msgText, attachments: currentAttachments }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Claude request failed');

      setActiveConvId(data.conversationId);
      setAnimatedMsgId(data.message?.id || null);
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
      body: JSON.stringify({ reviewNote: 'Approved in SMCC-AI Command Center' }),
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
    <div className="flex flex-col h-full w-full p-5 gap-4 text-textColor relative">
      {/* Hidden native file input for Upload (Ctrl+U) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFileUpload(e.target.files)}
      />

      {/* Top Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold">SMCC-AI Command Center</h1>
          <p className="text-xs text-gray-400">
            Control social accounts, campaigns, drafts, and n8n workflows with Claude MCP. All publishing requires human approval.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setConnectorsOpen(true)}
            className="px-3 py-2 rounded-lg border border-tableBorder text-xs flex items-center gap-2 hover:bg-boxHover"
          >
            <span>Connectors</span>
            {disconnectedCount > 0 ? (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">
                ⚠ {disconnectedCount}
              </span>
            ) : (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </button>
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

          {/* Chat Area + Sleek Rounded Composer */}
          <div className="flex-1 rounded-xl border border-tableBorder bg-newBgColorInner flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
              {messages.length === 0 ? (
                <div className="my-auto text-center max-w-lg mx-auto">
                  <div className="text-base font-semibold mb-2">How can I help you today?</div>
                  <div className="grid grid-cols-1 gap-2 mt-3">
                    {EXAMPLE_PROMPTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => sendMessage(p)}
                        className="text-left text-xs px-3.5 py-2.5 rounded-xl border border-tableBorder hover:bg-boxHover transition"
                      >
                        “{p}”
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col transition-all duration-300 ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      {m.role === 'user' ? (
                        <div className="max-w-[78%] rounded-2xl rounded-br-sm px-4 py-3 text-sm whitespace-pre-wrap bg-blue-600 text-white shadow-sm">
                          {m.content}
                          {m.attachments?.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {m.attachments.map((att: any, idx: number) => (
                                <span key={idx} className="px-2 py-0.5 rounded-md bg-white/20 text-[11px]">
                                  📎 {att.name || att.url}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="max-w-[88%] rounded-2xl rounded-tl-sm px-5 py-4 bg-white border border-slate-200 text-slate-800 shadow-sm">
                          <div className="flex items-center justify-between gap-3 mb-2.5 pb-2 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-extrabold text-white"
                                style={{ background: 'linear-gradient(135deg,#1d4ed8,#2563eb)' }}
                              >
                                AI
                              </span>
                              <span className="text-xs font-semibold text-slate-900">SMCC-AI</span>
                              <span className="text-[11px] text-slate-500">· {selectedModel}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(m.content || '');
                                toast.show('Response copied!');
                              }}
                              className="text-[11px] text-slate-500 hover:text-slate-900 px-2 py-0.5 rounded-md hover:bg-slate-100 transition"
                            >
                              Copy
                            </button>
                          </div>

                          <AnimatedAssistantContent
                            content={m.content || ''}
                            animate={animatedMsgId === m.id}
                          />

                          {m.toolCalls?.length > 0 && (
                            <div className="mt-3.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">Tools used:</span>
                              {m.toolCalls.map((tc: any, idx: number) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-mono text-blue-700"
                                >
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  {tc.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                  {sending && (
                    <div className="flex items-start">
                      <div className="rounded-2xl rounded-tl-sm px-5 py-4 bg-white border border-blue-200 shadow-sm flex items-center gap-3">
                        <div className="flex gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-blue-600 animate-bounce" style={{ animationDelay: '0ms' }} />
                          <span className="w-2 h-2 rounded-full bg-sky-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                          <span className="w-2 h-2 rounded-full bg-blue-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                        <span className="text-xs text-blue-700 animate-pulse font-medium">
                          SMCC-AI is thinking &amp; running MCP tools...
                        </span>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </>
              )}
            </div>

            {/* Modern Rounded Composer Box (with + button popover, model selector, voice & send) */}
            <div className="p-4 pt-2">
              <div className="max-w-4xl mx-auto relative">
                {/* Attachment Chips */}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2">
                    {attachments.map((att, i) => (
                      <div
                        key={i}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#242429] border border-[#3a3a44] text-xs text-gray-200"
                      >
                        <span>{att.type === 'video' ? '🎬' : '🖼️'}</span>
                        <span className="max-w-[180px] truncate">{att.name}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-gray-400 hover:text-white ml-1"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* + Floating Popover Menu */}
                {plusMenuOpen && (
                  <div
                    ref={menuRef}
                    className="absolute bottom-[calc(100%+10px)] left-0 w-64 rounded-2xl bg-white border border-slate-200 shadow-xl p-1.5 z-50 text-sm text-slate-800"
                  >
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 transition text-left"
                    >
                      <span className="flex items-center gap-3">
                        <span className="text-base text-blue-600">↑</span>
                        <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                      </span>
                      <span className="text-xs text-slate-400">Ctrl+U</span>
                    </button>

                    <button
                      type="button"
                      onClick={openMediaLibrary}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 transition text-left"
                    >
                      <span className="flex items-center gap-3">
                        <span className="text-base text-blue-600">@</span>
                        <span>Media &amp; assets</span>
                      </span>
                    </button>

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => {
                        setPlusMenuOpen(false);
                        setConnectorsOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 transition text-left"
                    >
                      <span className="flex items-center gap-3">
                        <span className="text-base">🔌</span>
                        <span>Connectors &amp; MCP</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {disconnectedCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-xs">
                            ⚠ {disconnectedCount}
                          </span>
                        ) : (
                          <span className="text-emerald-600 text-xs font-bold">✓</span>
                        )}
                        <span className="text-slate-400">›</span>
                      </span>
                    </button>

                    <a
                      href="/settings?tab=integrations"
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 transition text-left text-slate-800 no-underline"
                    >
                      <span className="flex items-center gap-3">
                        <span className="text-base">⚙️</span>
                        <span>Integration Settings</span>
                      </span>
                      <span className="text-slate-400">›</span>
                    </a>
                  </div>
                )}

                {/* Rounded Light Composer Card */}
                <div className="rounded-[22px] bg-white border border-slate-200 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 transition px-4 pt-3.5 pb-2.5 shadow-sm">
                  <textarea
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                    placeholder="How can I help you today?"
                    className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none resize-none leading-relaxed"
                  />

                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center gap-2">
                      {/* + Button */}
                      <button
                        type="button"
                        onClick={() => setPlusMenuOpen((v) => !v)}
                        title="Upload, Media, Claude & n8n Connectors"
                        className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-xl text-slate-700 transition"
                      >
                        +
                      </button>

                      {/* Inline Model Selector Pill */}
                      <select
                        value={selectedModel}
                        onChange={(e) => setSelectedModel(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-full px-3 py-1 text-xs text-slate-700 outline-none cursor-pointer"
                      >
                        {CLAUDE_MODELS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>

                      {/* Quick Claude Status Indicator */}
                      <button
                        type="button"
                        onClick={() => setConnectorsOpen(true)}
                        className={`px-2.5 py-1 rounded-full text-[11px] border font-medium ${
                          claudeConn?.status === 'connected'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-amber-50 border-amber-200 text-amber-700'
                        }`}
                      >
                        {claudeConn?.status === 'connected' ? '● Claude Connected' : '⚠ Connect Claude'}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Voice Mic Button */}
                      <button
                        type="button"
                        onClick={startVoiceInput}
                        title="Voice input"
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                          listening ? 'bg-red-100 text-red-600' : 'hover:bg-slate-100 text-slate-500'
                        }`}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                          <line x1="12" y1="19" x2="12" y2="23" />
                        </svg>
                      </button>

                      {/* Send Button */}
                      <button
                        type="button"
                        disabled={sending || (!input.trim() && attachments.length === 0)}
                        onClick={() => sendMessage()}
                        title="Send message"
                        className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center transition shadow-sm"
                      >
                        {sending ? (
                          <span className="text-xs">…</span>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                            <line x1="12" y1="19" x2="12" y2="5" />
                            <polyline points="5 12 12 5 19 12" />
                          </svg>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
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

      {/* Inline Connectors, Model & MCP Tools Modal (Light Mode) */}
      {connectorsOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 flex flex-col gap-5 shadow-2xl text-slate-900">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Connectors, Models &amp; MCP Tools</h2>
                <p className="text-xs text-slate-500">Connect Claude AI, n8n Cloud, and manage MCP tool permissions without leaving AI Center.</p>
              </div>
              <button type="button" onClick={() => setConnectorsOpen(false)} className="text-slate-400 hover:text-slate-900 text-lg px-2">
                ✕
              </button>
            </div>

            {/* Claude AI Connector */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Claude AI (Anthropic API)</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${claudeConn?.status === 'connected' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-200 text-slate-700'}`}>
                  {claudeConn?.status || 'disconnected'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  value={claudeKey}
                  onChange={(e) => setClaudeKey(e.target.value)}
                  placeholder={claudeConn?.hasCredentials ? 'API key saved (paste new to update)' : 'Anthropic API Key (sk-ant-...)'}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {CLAUDE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label} ({m.id})</option>
                  ))}
                </select>
              </div>
              <input
                type="url"
                value={remoteMcpUrl}
                onChange={(e) => setRemoteMcpUrl(e.target.value)}
                placeholder="Optional Remote MCP Server URL"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <button type="button" disabled={connectorBusy} onClick={saveClaudeConnector} className="self-start px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
                {connectorBusy ? 'Connecting...' : 'Save & Connect Claude'}
              </button>
            </div>

            {/* n8n Cloud Connector */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">n8n Cloud &amp; MCP</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${n8nConn?.status === 'connected' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-200 text-slate-700'}`}>
                  {n8nConn?.status || 'disconnected'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <input
                  type="url"
                  value={n8nBaseUrl}
                  onChange={(e) => setN8nBaseUrl(e.target.value)}
                  placeholder="https://your-workspace.app.n8n.cloud"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
                <input
                  type="password"
                  value={n8nApiKey}
                  onChange={(e) => setN8nApiKey(e.target.value)}
                  placeholder={n8nConn?.hasCredentials ? 'API key saved (paste new to update)' : 'n8n Cloud API Key'}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>
              <button type="button" disabled={connectorBusy} onClick={saveN8nConnector} className="self-start px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
                {connectorBusy ? 'Connecting...' : 'Save & Connect n8n'}
              </button>
            </div>

            {/* MCP Tool Permissions */}
            {claudeConn?.toolPermissions?.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-900">Enabled MCP Tools</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {claudeConn.toolPermissions.map((tp: any) => (
                    <label key={tp.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 cursor-pointer">
                      <span className="font-mono">{tp.toolName}</span>
                      <input
                        type="checkbox"
                        checked={tp.enabled}
                        onChange={(e) => toggleMcpTool(tp.id, e.target.checked)}
                        className="h-4 w-4 accent-blue-600"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Media Library Picker Modal */}
      {mediaPickerOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[75vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 p-5 flex flex-col gap-4 shadow-2xl text-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Attach from Media Library</h2>
              <button type="button" onClick={() => setMediaPickerOpen(false)} className="text-slate-400 hover:text-slate-900">
                ✕
              </button>
            </div>
            {mediaItems.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No media uploaded yet. Use + → Upload (Ctrl+U) to upload images or videos.</div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {mediaItems.map((m: any) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setAttachments((prev) => [...prev, { url: m.path, type: 'image', name: m.name || 'media' }]);
                      setMediaPickerOpen(false);
                    }}
                    className="rounded-lg border border-slate-200 overflow-hidden hover:border-blue-500 text-left bg-slate-50"
                  >
                    <img src={m.path} alt={m.name || 'media'} className="w-full h-24 object-cover" />
                    <div className="p-1.5 text-[11px] truncate text-slate-700">{m.name || 'Media'}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
