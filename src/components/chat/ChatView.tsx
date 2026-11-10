import { useState } from 'react';
import { Send, Bot, User, Trash2, Copy, Check, Sparkles, MessageSquare } from 'lucide-react';
import type { AppSettings, ChatMessage } from '../../types';
import { api } from '../../api/tauri';
import { useClipboard } from '../../hooks/useClipboard';

interface ChatViewProps {
  settings: AppSettings;
}

interface ChatBotChannel {
  id: string;
  name: string;
  provider: string;
  systemHint: string;
  messages: ChatMessage[];
}

function renderMessageContent(content: string) {
  if (!content.includes('`')) {
    return <div className="whitespace-pre-wrap select-text content-font leading-relaxed">{content}</div>;
  }

  const parts = content.split(/(```[\s\S]*?```)/g);
  return (
    <div className="select-text space-y-1.5 leading-relaxed">
      {parts.map((part, i) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const inner = part.slice(3, -3);
          const firstLineBreak = inner.indexOf('\n');
          let code = inner;
          let lang = '';
          if (firstLineBreak !== -1) {
            lang = inner.slice(0, firstLineBreak).trim();
            code = inner.slice(firstLineBreak + 1);
          }
          return (
            <div key={i} className="my-1.5 rounded-md border border-[var(--border)] overflow-hidden bg-[var(--control-bg)]/80">
              {lang && (
                <div className="px-3 py-1 bg-[var(--card-bg)] text-[10px] font-mono text-[var(--fg-dim)] border-b border-[var(--border)] uppercase select-none">
                  {lang}
                </div>
              )}
              <pre className="p-2.5 overflow-x-auto code-font whitespace-pre leading-normal">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const inlineParts = part.split(/(`[^`\n]+`)/g);
        return (
          <span key={i} className="whitespace-pre-wrap content-font">
            {inlineParts.map((inline, j) => {
              if (inline.startsWith('`') && inline.endsWith('`') && inline.length > 2) {
                return (
                  <code
                    key={j}
                    className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] code-font font-semibold"
                  >
                    {inline.slice(1, -1)}
                  </code>
                );
              }
              return inline;
            })}
          </span>
        );
      })}
    </div>
  );
}

export const ChatView = ({ settings }: ChatViewProps) => {
  const [channels, setChannels] = useState<ChatBotChannel[]>([
    {
      id: 'chatgpt',
      name: 'ChatGPT / OpenAI',
      provider: 'CustomLLM',
      systemHint: 'Asystent ogólny oparty na modelach OpenAI (GPT-4o / GPT-4o-mini)',
      messages: [
        {
          id: '1',
          sender: 'assistant',
          content: 'Witaj! Jestem asystentem ChatGPT. Jak mogę Ci dzisiaj pomóc w tłumaczeniu lub analizie tekstu?',
          timestamp: new Date().toLocaleTimeString(),
          provider: 'ChatGPT',
        },
      ],
    },
    {
      id: 'grok',
      name: 'Grok AI',
      provider: 'Grok',
      systemHint: 'Model Grok zoptymalizowany pod kątem precyzyjnych tłumaczeń i elastycznego stylu',
      messages: [
        {
          id: '2',
          sender: 'assistant',
          content: 'Cześć! Tu Grok. Chętnie pomogę w przetłumaczeniu idiomów, dialogów i slangowych wyrażeń.',
          timestamp: new Date().toLocaleTimeString(),
          provider: 'Grok',
        },
      ],
    },
    {
      id: 'donghua',
      name: 'Ekspert Donghua (Xianxia/Wuxia)',
      provider: 'CustomLLM',
      systemHint: 'Specjalista od terminologii kultywacji (Dantian, Nascent Soul, Qi, techniki taoistyczne)',
      messages: [
        {
          id: '3',
          sender: 'assistant',
          content: 'Pozdrowienia, Kultywatorze! Pomogę w doborze spójnych polskich nazw dla sfer kultywacji, artefaktów i technik w chińskich animacjach Donghua.',
          timestamp: new Date().toLocaleTimeString(),
          provider: 'Donghua Expert',
        },
      ],
    },
    {
      id: 'ollama',
      name: 'Lokalne LLM (Ollama)',
      provider: 'CustomLLM',
      systemHint: 'Prywatny lokalny model uruchomiony przez Ollama lub LM Studio (localhost:11434)',
      messages: [
        {
          id: '4',
          sender: 'assistant',
          content: 'Witaj! Połączono z profilem lokalnego LLM. Twoje zapytania są przetwarzane offline.',
          timestamp: new Date().toLocaleTimeString(),
          provider: 'Local LLM',
        },
      ],
    },
  ]);

  const [activeChannelId, setActiveChannelId] = useState<string>('chatgpt');
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { copy: copyToClipboard, copiedId } = useClipboard();

  const activeChannel = channels.find((c) => c.id === activeChannelId) || channels[0];

  const handleSend = async (customPrompt?: string) => {
    const textToSend = customPrompt || inputText;
    if (!textToSend.trim() || isLoading) return;

    const userMsg: ChatMessage = {
      id: Math.random().toString(),
      sender: 'user',
      content: textToSend,
      timestamp: new Date().toLocaleTimeString(),
    };

    // Append to current channel
    setChannels((prev) =>
      prev.map((ch) =>
        ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, userMsg] } : ch
      )
    );
    setInputText('');
    setIsLoading(true);

    try {
      const response = await api.translateText(
        textToSend,
        'chat',
        settings.translation.target_language,
        activeChannel.provider === 'CustomLLM' && settings.translation.active_provider !== 'CustomLLM'
          ? 'CustomLLM'
          : activeChannel.provider
      );

      const botMsg: ChatMessage = {
        id: Math.random().toString(),
        sender: 'assistant',
        content: response,
        timestamp: new Date().toLocaleTimeString(),
        provider: activeChannel.name,
      };

      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, botMsg] } : ch
        )
      );
    } catch (e: unknown) {
      const errorMsg: ChatMessage = {
        id: Math.random().toString(),
        sender: 'assistant',
        content: `Wystąpił błąd podczas komunikacji z modelem: ${e}`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannel.id ? { ...ch, messages: [...ch.messages, errorMsg] } : ch
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearChannel = () => {
    setChannels((prev) =>
      prev.map((ch) =>
        ch.id === activeChannel.id
          ? {
              ...ch,
              messages: [
                {
                  id: Math.random().toString(),
                  sender: 'assistant',
                  content: `Historia wątku ${ch.name} została wyczyszczona.`,
                  timestamp: new Date().toLocaleTimeString(),
                },
              ],
            }
          : ch
      )
    );
  };

  const copyMessage = (id: string, text: string) => {
    copyToClipboard(text, id);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Top Bot Selection Tabs (Chrome Style) */}
      <div className="chrome-tabs-wrapper">
        <div className="chrome-tabs-bar">
          {channels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setActiveChannelId(ch.id)}
              className={`chrome-tab ${activeChannelId === ch.id ? 'active' : ''}`}
              title={ch.systemHint}
            >
              <MessageSquare size={14} className="chrome-tab-icon" />
              <span className="chrome-tab-label">{ch.name}</span>
              {ch.messages.length > 0 && (
                <span className="chrome-tab-badge">{ch.messages.length}</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pb-2">
          <span className="settings-badge active text-[10.5px]">
            {activeChannel.provider}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-hidden p-3 gap-2.5 flex flex-col">

      {/* Channel Header Banner */}
      <div className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <Bot size={15} color="var(--accent)" />
            <h3>{activeChannel.name}</h3>
            <span className="text-xs text-[var(--fg-dim)] hidden sm:inline">
              — {activeChannel.systemHint}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="settings-badge active">
              {activeChannel.provider}
            </span>
            <button
              type="button"
              onClick={handleClearChannel}
              className="btn-secondary"
              style={{ padding: '3px 8px', fontSize: '11px' }}
              title="Wyczyść historię tej karty"
            >
              <Trash2 size={12} />
              <span>Wyczyść</span>
            </button>
          </div>
        </div>
      </div>

      {/* Suggested Prompts / Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <span className="text-xs text-[var(--fg-dim)] flex items-center gap-1 shrink-0 font-medium">
          <Sparkles size={13} color="var(--accent)" /> Szablony:
        </span>
        <button
          type="button"
          onClick={() =>
            setInputText(
              'Wyjaśnij i przetłumacz poziomy chińskiej kultywacji (Qi Condensation, Foundation Establishment, Core Formation, Nascent Soul) na język polski.'
            )
          }
          className="filter-chip"
        >
          Donghua: Poziomy Kultywacji
        </button>
        <button
          type="button"
          onClick={() =>
            setInputText('Sprawdź poniższe zdanie pod kątem naturalnego brzmienia w języku polskim: ')
          }
          className="filter-chip"
        >
          Korekta językowa dialogów
        </button>
        <button
          type="button"
          onClick={() =>
            setInputText('Przetłumacz i sformatuj ten fragment dialogu do pliku napisów ASS zachowując znaczniki: ')
          }
          className="filter-chip"
        >
          Formatowanie tagów ASS
        </button>
      </div>

      {/* Chat Messages Stream */}
      <div className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded-lg p-3 overflow-y-auto space-y-2.5 shadow-inner">
        {activeChannel.messages.map((msg) => (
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
                  {msg.sender === 'user' ? 'Ty' : msg.provider || activeChannel.name}
                </span>
                <span>{msg.timestamp}</span>
              </div>
              {renderMessageContent(msg.content)}

              <button
                type="button"
                onClick={() => copyMessage(msg.id, msg.content)}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] transition cursor-pointer"
                title="Kopiuj treść"
              >
                {copiedId === msg.id ? (
                  <Check size={13} color="var(--c-new)" />
                ) : (
                  <Copy size={13} />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Message Input Box */}
      <div className="settings-card" style={{ padding: '8px 12px' }}>
        <div className="flex items-center gap-2.5">
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={`Napisz wiadomość do ${activeChannel.name}... (Wciśnij Enter aby wysłać, Shift+Enter dla nowej linii)`}
            rows={2}
            className="flex-1 bg-transparent resize-none border-none outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed"
          />

          <button
            type="button"
            onClick={() => handleSend()}
            disabled={!inputText.trim() || isLoading}
            className="btn-primary"
            style={{ padding: '8px 14px' }}
          >
            {isLoading ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Send size={14} />
            )}
            <span>Wyślij</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
