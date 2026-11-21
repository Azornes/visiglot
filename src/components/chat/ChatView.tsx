import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Bot,
  Download,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { AppSettings, ChatMessage, GlossaryEntry } from '../../types';
import { api } from '../../api/tauri';
import { CopyButton } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { downloadTextFile } from '../../utils/download';
import type { QuickGlossaryDraft } from '../../utils/glossary';
import {
  appendMessageToThread,
  buildExplainNuancePrompt,
  createChatThread,
  deriveThreadTitleFromMessage,
  formatChatThreadAsMarkdown,
  loadPersistentChatThreads,
  scheduleSavePersistentChatThreads,
  searchChatThreads,
  type ChatThread,
  type ExplainNuanceRequest,
} from '../../utils/chatSessions';
import {
  parseChatMessageSegments,
  resolveChatProvider,
  buildGlossaryEnrichedChatPrompt,
} from './chatHelpers';

interface ChatViewProps {
  settings: AppSettings;
  pendingExplainRequest?: ExplainNuanceRequest | null;
  onConsumeExplainRequest?: () => void;
  onQuickAddGlossary?: (draft: QuickGlossaryDraft) => GlossaryEntry[] | null;
}

interface ChannelMeta {
  id: string;
  name: string;
  provider: string;
  systemHint: string;
  welcome: string;
  welcomeProvider: string;
}

function renderMessageContent(content: string) {
  const segments = parseChatMessageSegments(content);
  if (segments.length <= 1 && segments[0]?.kind === 'text') {
    return <div className="whitespace-pre-wrap select-text content-font leading-relaxed">{content}</div>;
  }

  return (
    <div className="select-text space-y-1.5 leading-relaxed">
      {segments.map((seg, i) => {
        if (seg.kind === 'code-block') {
          return (
            <div key={i} className="my-1.5 rounded-md border border-[var(--border)] overflow-hidden bg-[var(--control-bg)]/80">
              {seg.lang && (
                <div className="px-3 py-1 bg-[var(--card-bg)] text-[10px] font-mono text-[var(--fg-dim)] border-b border-[var(--border)] uppercase select-none">
                  {seg.lang}
                </div>
              )}
              <pre className="p-2.5 overflow-x-auto code-font whitespace-pre leading-normal">
                <code>{seg.code}</code>
              </pre>
            </div>
          );
        }
        if (seg.kind === 'inline-code') {
          return (
            <code
              key={i}
              className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] code-font font-semibold"
            >
              {seg.code}
            </code>
          );
        }
        return (
          <span key={i} className="whitespace-pre-wrap content-font">
            {seg.text}
          </span>
        );
      })}
    </div>
  );
}

export const ChatView = memo(({
  settings,
  pendingExplainRequest,
  onConsumeExplainRequest,
  onQuickAddGlossary,
}: ChatViewProps) => {
  const { t } = useTranslation();

  const channelMetas = useMemo<ChannelMeta[]>(
    () => [
      {
        id: 'chatgpt',
        name: 'ChatGPT / OpenAI',
        provider: 'CustomLLM',
        systemHint: t('chat.chatGptHint'),
        welcome: t('chat.chatGptWelcome'),
        welcomeProvider: 'ChatGPT',
      },
      {
        id: 'grok',
        name: 'Grok AI',
        provider: 'Grok',
        systemHint: t('chat.grokHint'),
        welcome: t('chat.grokWelcome'),
        welcomeProvider: 'Grok',
      },
      {
        id: 'donghua',
        name: t('chat.channelDonghua'),
        provider: 'CustomLLM',
        systemHint: t('chat.donghuaHint'),
        welcome: t('chat.donghuaWelcome'),
        welcomeProvider: 'Donghua Expert',
      },
      {
        id: 'ollama',
        name: t('chat.channelOllama'),
        provider: 'CustomLLM',
        systemHint: t('chat.ollamaHint'),
        welcome: t('chat.ollamaWelcome'),
        welcomeProvider: 'Local LLM',
      },
    ],
    [t]
  );

  const buildDefaultThreads = useCallback((): ChatThread[] => {
    return channelMetas.map((meta) =>
      createChatThread({
        title: meta.name,
        channelId: meta.id,
        provider: meta.provider,
        initialMessages: [
          {
            id: `welcome-${meta.id}`,
            sender: 'assistant',
            content: meta.welcome,
            timestamp: new Date().toLocaleTimeString(),
            provider: meta.welcomeProvider,
          },
        ],
      })
    );
  }, [channelMetas]);

  const [threads, setThreads] = useState<ChatThread[]>(() => buildDefaultThreads());
  const [activeChannelId, setActiveChannelId] = useState<string>('chatgpt');
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0]?.id || '');
  const [threadSearch, setThreadSearch] = useState('');
  const [showSidebar, setShowSidebar] = useState(true);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Quick "+ Glossary" popover inside chat
  const [glossaryDraftMsgId, setGlossaryDraftMsgId] = useState<string | null>(null);
  const [glossarySource, setGlossarySource] = useState('');
  const [glossaryTarget, setGlossaryTarget] = useState('');

  const lastExplainIdRef = useRef<string | null>(null);

  // Hydrate persistent IndexedDB threads on mount
  useEffect(() => {
    let cancelled = false;
    void loadPersistentChatThreads().then((loaded) => {
      if (cancelled || loaded.length === 0) return;
      setThreads(loaded);
      setActiveThreadId(loaded[0].id);
      setActiveChannelId(loaded[0].channelId || 'chatgpt');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistThreads = useCallback((next: ChatThread[]) => {
    scheduleSavePersistentChatThreads(next);
  }, []);

  const activeThread = useMemo(
    () => threads.find((th) => th.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );

  const activeChannel = useMemo(
    () =>
      channelMetas.find((c) => c.id === (activeThread?.channelId || activeChannelId)) ||
      channelMetas[0],
    [channelMetas, activeThread?.channelId, activeChannelId]
  );

  const filteredThreads = useMemo(
    () => searchChatThreads(threads, threadSearch),
    [threads, threadSearch]
  );

  const channelMessageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const th of threads) {
      counts[th.channelId] = (counts[th.channelId] || 0) + th.messages.length;
    }
    return counts;
  }, [threads]);

  const handleSelectChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    const existing = threads.find((th) => th.channelId === channelId);
    if (existing) {
      setActiveThreadId(existing.id);
      return;
    }
    const meta = channelMetas.find((c) => c.id === channelId) || channelMetas[0];
    const fresh = createChatThread({
      title: meta.name,
      channelId: meta.id,
      provider: meta.provider,
      initialMessages: [
        {
          id: `welcome-${Date.now()}`,
          sender: 'assistant',
          content: meta.welcome,
          timestamp: new Date().toLocaleTimeString(),
          provider: meta.welcomeProvider,
        },
      ],
    });
    setThreads((prev) => {
      const next = [fresh, ...prev];
      persistThreads(next);
      return next;
    });
    setActiveThreadId(fresh.id);
  };

  const handleCreateNewThread = useCallback(
    (channelIdOverride?: string, titleOverride?: string): ChatThread => {
      const targetChannelId = channelIdOverride || activeChannel.id;
      const meta = channelMetas.find((c) => c.id === targetChannelId) || channelMetas[0];
      const fresh = createChatThread({
        title: titleOverride || t('chat.newThreadDefaultTitle'),
        channelId: meta.id,
        provider: meta.provider,
        initialMessages: [
          {
            id: `welcome-${Date.now()}`,
            sender: 'assistant',
            content: meta.welcome,
            timestamp: new Date().toLocaleTimeString(),
            provider: meta.welcomeProvider,
          },
        ],
      });
      setThreads((prev) => {
        const next = [fresh, ...prev];
        persistThreads(next);
        return next;
      });
      setActiveChannelId(meta.id);
      setActiveThreadId(fresh.id);
      return fresh;
    },
    [activeChannel.id, channelMetas, persistThreads, t]
  );

  const handleDeleteThread = (threadId: string) => {
    setThreads((prev) => {
      const remaining = prev.filter((th) => th.id !== threadId);
      if (remaining.length === 0) {
        const fallback = buildDefaultThreads();
        persistThreads(fallback);
        setActiveThreadId(fallback[0].id);
        setActiveChannelId(fallback[0].channelId);
        return fallback;
      }
      persistThreads(remaining);
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0].id);
        setActiveChannelId(remaining[0].channelId);
      }
      return remaining;
    });
  };

  const handleSend = useCallback(
    async (customPrompt?: string, explicitThread?: ChatThread, preserveTitle = false) => {
      const textToSend = customPrompt ?? inputText;
      const targetThread = explicitThread || activeThread;
      if (!textToSend.trim() || isLoading || !targetThread) return;

      const targetMeta =
        channelMetas.find((c) => c.id === targetThread.channelId) || channelMetas[0];

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'user',
        content: textToSend,
        timestamp: new Date().toLocaleTimeString(),
      };

      setThreads((prev) => {
        const next = appendMessageToThread(prev, targetThread.id, userMsg, !preserveTitle);
        persistThreads(next);
        return next;
      });
      if (!customPrompt) setInputText('');
      setIsLoading(true);

      try {
        const enrichedPrompt = buildGlossaryEnrichedChatPrompt(
          textToSend,
          settings.translation.glossary_enabled,
          settings.translation.glossary_entries,
          settings.translation.source_language,
          settings.translation.target_language
        );
        const response = await api.translateText(
          enrichedPrompt,
          'chat',
          settings.translation.target_language,
          resolveChatProvider(targetMeta.provider, settings.translation.active_provider)
        );

        const botMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: 'assistant',
          content: response,
          timestamp: new Date().toLocaleTimeString(),
          provider: targetMeta.name,
        };

        setThreads((prev) => {
          const next = appendMessageToThread(prev, targetThread.id, botMsg, false);
          persistThreads(next);
          return next;
        });
      } catch (e: unknown) {
        const errorMsg: ChatMessage = {
          id: `e-${Date.now()}`,
          sender: 'assistant',
          content: t('chat.errorCommunication', { error: String(e) }),
          timestamp: new Date().toLocaleTimeString(),
        };
        setThreads((prev) => {
          const next = appendMessageToThread(prev, targetThread.id, errorMsg, false);
          persistThreads(next);
          return next;
        });
      } finally {
        setIsLoading(false);
      }
    },
    [
      activeThread,
      channelMetas,
      inputText,
      isLoading,
      persistThreads,
      settings.translation.active_provider,
      settings.translation.glossary_enabled,
      settings.translation.glossary_entries,
      settings.translation.source_language,
      settings.translation.target_language,
      t,
    ]
  );

  // Consume incoming contextual "Explain in AI" requests from OCR / History / Subtitles
  useEffect(() => {
    if (!pendingExplainRequest) return;
    if (lastExplainIdRef.current === pendingExplainRequest.id) return;
    lastExplainIdRef.current = pendingExplainRequest.id;

    const prompt = buildExplainNuancePrompt(pendingExplainRequest);
    const threadTitle = deriveThreadTitleFromMessage(
      pendingExplainRequest.sourceText,
      t('chat.explainThreadTitle')
    );
    const created = handleCreateNewThread('chatgpt', threadTitle);
    onConsumeExplainRequest?.();
    void handleSend(prompt, created, true);
  }, [pendingExplainRequest, handleCreateNewThread, handleSend, onConsumeExplainRequest, t]);

  const handleClearThread = () => {
    if (!activeThread) return;
    setThreads((prev) => {
      const next = prev.map((th) =>
        th.id === activeThread.id
          ? {
              ...th,
              updatedAt: Date.now(),
              messages: [
                {
                  id: `clr-${Date.now()}`,
                  sender: 'assistant' as const,
                  content: t('chat.clearedHistory', { name: activeChannel.name }),
                  timestamp: new Date().toLocaleTimeString(),
                },
              ],
            }
          : th
      );
      persistThreads(next);
      return next;
    });
  };

  const handleExportThreadMarkdown = () => {
    if (!activeThread) return;
    const md = formatChatThreadAsMarkdown(activeThread);
    const safeSlug = activeThread.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    downloadTextFile(md, `visiglot-chat-${safeSlug || 'thread'}.md`, 'text/markdown');
  };

  const handleSaveGlossaryFromChat = () => {
    if (!onQuickAddGlossary || !glossarySource.trim() || !glossaryTarget.trim()) return;
    onQuickAddGlossary({
      source: glossarySource.trim(),
      target: glossaryTarget.trim(),
    });
    setGlossaryDraftMsgId(null);
    setGlossarySource('');
    setGlossaryTarget('');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Top Bot Selection Tabs (Chrome Style) */}
      <div className="chrome-tabs-wrapper">
        <div className="chrome-tabs-bar">
          {channelMetas.map((ch) => (
            <button
              key={ch.id}
              type="button"
              data-testid={`chat-channel-tab-${ch.id}`}
              onClick={() => handleSelectChannel(ch.id)}
              className={`chrome-tab ${activeChannel.id === ch.id ? 'active' : ''}`}
              title={ch.systemHint}
            >
              <MessageSquare size={14} className="chrome-tab-icon" />
              <span className="chrome-tab-label">{ch.name}</span>
              {(channelMessageCounts[ch.id] || 0) > 0 && (
                <span className="chrome-tab-badge">{channelMessageCounts[ch.id]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-2">
          <button
            type="button"
            onClick={() => setShowSidebar((prev) => !prev)}
            className="p-1.5 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
            title={t('chat.toggleThreadsSidebar')}
          >
            {showSidebar ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
          </button>
          <span className="settings-badge active text-[10.5px]">
            {activeChannel.provider}
          </span>
        </div>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Persistent Thread Sidebar */}
        {showSidebar && (
          <aside
            data-testid="chat-threads-sidebar"
            className="w-56 shrink-0 border-r border-[var(--border)] bg-[var(--panel)]/50 flex flex-col p-2.5 gap-2 overflow-hidden"
          >
            <button
              type="button"
              data-testid="chat-new-thread-btn"
              onClick={() => handleCreateNewThread()}
              className="btn-primary !py-1.5 !px-2.5 text-xs flex items-center justify-center gap-1.5 w-full cursor-pointer"
            >
              <Plus size={13} />
              <span>{t('chat.newThreadBtn')}</span>
            </button>

            <div className="relative">
              <Search
                size={12}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none"
              />
              <input
                type="text"
                data-testid="chat-thread-search"
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder={t('chat.searchThreadsPlaceholder')}
                className="w-full pl-7 pr-6 py-1 text-[11px] rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
              />
              {threadSearch && (
                <button
                  type="button"
                  onClick={() => setThreadSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
              {filteredThreads.map((th) => {
                const isSelected = th.id === activeThread?.id;
                return (
                  <div
                    key={th.id}
                    onClick={() => {
                      setActiveThreadId(th.id);
                      setActiveChannelId(th.channelId);
                    }}
                    className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md text-xs cursor-pointer transition-colors border ${
                      isSelected
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)]/40 text-[var(--fg-heading)] font-medium'
                        : 'border-transparent hover:bg-[var(--panel-hover)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px]">{th.title}</div>
                      <div className="text-[9.5px] opacity-65 truncate">
                        {th.messages.length} msg · {th.channelId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteThread(th.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer shrink-0"
                      title={t('common.delete')}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Active Conversation Pane */}
        <div className="flex-1 overflow-hidden p-3 gap-2.5 flex flex-col min-w-0">
          {/* Channel Header Banner */}
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title min-w-0">
                <Bot size={15} color="var(--accent)" className="shrink-0" />
                <h3 className="truncate">{activeThread?.title || activeChannel.name}</h3>
                <span className="text-xs text-[var(--fg-dim)] hidden md:inline truncate">
                  — {activeChannel.systemHint}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="chat-export-md-btn"
                  onClick={handleExportThreadMarkdown}
                  className="btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '11px' }}
                  title={t('chat.exportMarkdownTooltip')}
                >
                  <Download size={12} />
                  <span>MD</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearThread}
                  className="btn-secondary"
                  style={{ padding: '3px 8px', fontSize: '11px' }}
                  title={t('chat.clearTooltip')}
                >
                  <Trash2 size={12} />
                  <span>{t('chat.clear')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Suggested Prompts / Filter Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <span className="text-xs text-[var(--fg-dim)] flex items-center gap-1 shrink-0 font-medium">
              <Sparkles size={13} color="var(--accent)" /> {t('chat.templates')}
            </span>
            <button
              type="button"
              data-testid="chat-template-donghua"
              onClick={() => setInputText(t('chat.templateDonghuaPrompt'))}
              className="filter-chip"
            >
              {t('chat.templateDonghua')}
            </button>
            <button
              type="button"
              onClick={() => setInputText(t('chat.templateGrammarPrompt'))}
              className="filter-chip"
            >
              {t('chat.templateGrammar')}
            </button>
            <button
              type="button"
              onClick={() => setInputText(t('chat.templateAssTagsPrompt'))}
              className="filter-chip"
            >
              {t('chat.templateAssTags')}
            </button>
          </div>

          {/* Chat Messages Stream */}
          <div
            data-testid="chat-messages-list"
            className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3 overflow-y-auto space-y-2.5 shadow-inner"
          >
            {(activeThread?.messages || []).map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 max-w-3xl ${
                  msg.sender === 'user' ? 'ml-auto flex-row-reverse' : ''
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white font-bold text-xs ${
                    msg.sender === 'user'
                      ? 'bg-[var(--accent)] shadow-md'
                      : 'bg-[var(--control-bg)] border border-[var(--border-strong)] text-[var(--fg-heading)]'
                  }`}
                >
                  {msg.sender === 'user' ? <User size={13} /> : <Bot size={13} color="var(--accent)" />}
                </div>

                <div
                  className={`rounded-xl p-2.5 text-xs leading-relaxed shadow-sm relative group border ${
                    msg.sender === 'user'
                      ? 'bg-[var(--accent)] text-white border-transparent rounded-tr-none'
                      : 'bg-[var(--panel)] border-[var(--border)] text-[var(--fg)] rounded-tl-none'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between text-[10.5px] mb-1.5 gap-4 ${
                      msg.sender === 'user' ? 'text-white/80' : 'text-[var(--fg-dim)]'
                    }`}
                  >
                    <span className="font-semibold">
                      {msg.sender === 'user' ? t('chat.senderYou') : msg.provider || activeChannel.name}
                    </span>
                    <span>{msg.timestamp}</span>
                  </div>
                  {renderMessageContent(msg.content)}

                  <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 flex items-center gap-1 transition">
                    {msg.sender === 'assistant' && onQuickAddGlossary && (
                      <button
                        type="button"
                        onClick={() => {
                          setGlossaryDraftMsgId(glossaryDraftMsgId === msg.id ? null : msg.id);
                          setGlossarySource('');
                          setGlossaryTarget('');
                        }}
                        className="p-1 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--accent)] cursor-pointer"
                        title={t('chat.addGlossaryFromMsgTooltip')}
                      >
                        <BookMarked size={12} />
                      </button>
                    )}
                    <CopyButton
                      text={msg.content}
                      size={13}
                      copiedIconClassName="text-[var(--c-new)]"
                      className="p-1 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                      title={t('common.copy')}
                    />
                  </div>

                  {glossaryDraftMsgId === msg.id && (
                    <div className="mt-2 pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={glossarySource}
                        onChange={(e) => setGlossarySource(e.target.value)}
                        placeholder={t('quickGlossary.sourcePlaceholder')}
                        className="flex-1 min-w-[110px] px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        type="text"
                        value={glossaryTarget}
                        onChange={(e) => setGlossaryTarget(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveGlossaryFromChat();
                        }}
                        placeholder={t('quickGlossary.targetPlaceholder')}
                        className="flex-1 min-w-[110px] px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={handleSaveGlossaryFromChat}
                        disabled={!glossarySource.trim() || !glossaryTarget.trim()}
                        className="px-2 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer disabled:opacity-40"
                      >
                        {t('common.save')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Message Input Box */}
          <div className="settings-card" style={{ padding: '8px 12px' }}>
            <div className="flex items-center gap-2.5">
              <textarea
                data-testid="chat-input"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={t('chat.inputPlaceholder', { channel: activeChannel.name })}
                rows={2}
                className="flex-1 bg-transparent resize-none border-none outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed"
              />

              <button
                type="button"
                data-testid="chat-send-btn"
                onClick={() => void handleSend()}
                disabled={!inputText.trim() || isLoading}
                className="btn-primary"
                style={{ padding: '8px 14px' }}
              >
                {isLoading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                <span>{t('chat.send')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
