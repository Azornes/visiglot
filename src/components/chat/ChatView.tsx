import { useState } from 'react';
import { Send, Bot, User, Trash2, Copy, Check, Sparkles } from 'lucide-react';
import type { AppSettings, ChatMessage } from '../../types';
import { api } from '../../api/tauri';

interface ChatViewProps {
  settings: AppSettings;
}

export const ChatView = ({ settings }: ChatViewProps) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: '1',
      sender: 'assistant',
      content:
        'Witaj! Jestem zintegrowanym asystentem AI. Możesz ze mną rozmawiać, zadawać pytania dotyczące tłumaczeń, terminologii kultywacji (Donghua) lub formatowania napisów.',
      timestamp: new Date().toLocaleTimeString(),
      provider: 'Assistant',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSend = async (customPrompt?: string) => {
    const textToSend = customPrompt || inputText;
    if (!textToSend.trim() || isLoading) return;

    const userMsg: ChatMessage = {
      id: Math.random().toString(),
      sender: 'user',
      content: textToSend,
      timestamp: new Date().toLocaleTimeString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);

    try {
      const response = await api.translateText(
        textToSend,
        'auto',
        settings.translation.target_language,
        settings.translation.active_provider === 'Disabled'
          ? 'GoogleFree'
          : settings.translation.active_provider
      );

      const botMsg: ChatMessage = {
        id: Math.random().toString(),
        sender: 'assistant',
        content: response,
        timestamp: new Date().toLocaleTimeString(),
        provider: settings.translation.active_provider,
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (e: unknown) {
      const errorMsg: ChatMessage = {
        id: Math.random().toString(),
        sender: 'assistant',
        content: `Wystąpił błąd podczas komunikacji z modelem: ${e}`,
        timestamp: new Date().toLocaleTimeString(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const copyMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-full p-6 gap-4 overflow-hidden">
      {/* Top Banner (Agent Monitor Style) */}
      <div className="settings-card">
        <div className="settings-card-header">
          <div className="settings-card-title">
            <Bot size={18} color="var(--accent)" />
            <h3>Asystent Językowy & Terminologia (Chat AI)</h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="settings-badge active">
              {settings.translation.active_provider}
            </span>
            <button
              type="button"
              onClick={() =>
                setMessages([
                  {
                    id: '1',
                    sender: 'assistant',
                    content: 'Historia czatu została wyczyszczona.',
                    timestamp: new Date().toLocaleTimeString(),
                  },
                ])
              }
              className="btn-secondary"
              style={{ padding: '4px 10px', fontSize: '11.5px' }}
              title="Wyczyść historię czatu"
            >
              <Trash2 size={13} />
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
      <div className="flex-1 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 overflow-y-auto space-y-4 shadow-inner">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-3 max-w-3xl ${
              msg.sender === 'user' ? 'ml-auto flex-row-reverse' : ''
            }`}
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-white font-bold text-xs ${
                msg.sender === 'user'
                  ? 'bg-[var(--accent)] shadow-md'
                  : 'bg-[var(--control-bg)] border border-[var(--border-strong)] text-[var(--fg-heading)]'
              }`}
            >
              {msg.sender === 'user' ? <User size={15} /> : <Bot size={15} color="var(--accent)" />}
            </div>

            <div
              className={`rounded-2xl p-3.5 text-xs leading-relaxed shadow-sm relative group border ${
                msg.sender === 'user'
                  ? 'bg-[var(--accent)] text-white border-transparent rounded-tr-none'
                  : 'bg-[var(--bg)] border-[var(--border)] text-[var(--fg)] rounded-tl-none'
              }`}
            >
              <div className={`flex items-center justify-between text-[10.5px] mb-1.5 gap-4 ${
                msg.sender === 'user' ? 'text-white/80' : 'text-[var(--fg-dim)]'
              }`}>
                <span className="font-semibold">{msg.sender === 'user' ? 'Ty' : msg.provider || 'Asystent'}</span>
                <span>{msg.timestamp}</span>
              </div>
              <div className="whitespace-pre-wrap select-text font-sans">{msg.content}</div>

              <button
                type="button"
                onClick={() => copyMessage(msg.id, msg.content)}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 hover:bg-black/30 rounded text-slate-300 hover:text-white transition"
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
      <div className="settings-card" style={{ padding: '10px 14px' }}>
        <div className="flex items-center gap-3">
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Napisz wiadomość do asystenta... (Wciśnij Enter aby wysłać, Shift+Enter dla nowej linii)"
            rows={2}
            className="flex-1 bg-transparent resize-none border-none outline-none text-xs text-[var(--fg)] placeholder:text-[var(--fg-dim)] leading-relaxed"
          />

          <button
            type="button"
            onClick={() => handleSend()}
            disabled={!inputText.trim() || isLoading}
            className="btn-primary"
            style={{ padding: '10px 16px' }}
          >
            {isLoading ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Send size={15} />
            )}
            <span>Wyślij</span>
          </button>
        </div>
      </div>
    </div>
  );
};
