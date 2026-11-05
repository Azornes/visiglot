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
    } catch (e: any) {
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
    <div className="flex flex-col h-full p-5 gap-4 overflow-hidden">
      {/* Top Banner */}
      <div className="bg-slate-800/80 rounded-xl p-4 border border-slate-700 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <Bot className="w-5 h-5 text-purple-400" />
          <div>
            <h3 className="font-semibold text-slate-100 text-sm">Czat ze Sztuczną Inteligencją (Chat AI)</h3>
            <p className="text-xs text-slate-400">
              Dostawca: <strong className="text-slate-200">{settings.translation.active_provider}</strong>
            </p>
          </div>
        </div>

        <button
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
          className="p-1.5 hover:bg-slate-700 text-slate-400 hover:text-red-400 rounded-lg text-xs flex items-center gap-1 transition"
          title="Wyczyść historię czatu"
        >
          <Trash2 className="w-4 h-4" />
          Wyczyść
        </button>
      </div>

      {/* Suggested Prompts Pill Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <span className="text-slate-500 flex items-center gap-1 shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Szablony:
        </span>
        <button
          onClick={() =>
            setInputText(
              'Wyjaśnij i przetłumacz poziomy chińskiej kultywacji (Qi Condensation, Foundation Establishment, Core Formation, Nascent Soul) na język polski.'
            )
          }
          className="px-3 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-full text-slate-300 transition shrink-0"
        >
          Donghua: Poziomy Kultywacji
        </button>
        <button
          onClick={() =>
            setInputText('Sprawdź poniższe zdanie pod kątem naturalnego brzmienia w języku polskim: ')
          }
          className="px-3 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-full text-slate-300 transition shrink-0"
        >
          Korekta językowa
        </button>
      </div>

      {/* Chat Messages Log */}
      <div className="flex-1 bg-slate-900/80 border border-slate-800 rounded-xl p-4 overflow-y-auto space-y-4 shadow-inner">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-3 max-w-3xl ${
              msg.sender === 'user' ? 'ml-auto flex-row-reverse' : ''
            }`}
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                msg.sender === 'user' ? 'bg-blue-600 text-white' : 'bg-purple-600/80 text-white'
              }`}
            >
              {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>

            <div
              className={`rounded-2xl p-3.5 text-xs leading-relaxed shadow-sm relative group ${
                msg.sender === 'user'
                  ? 'bg-blue-600 text-white rounded-tr-none'
                  : 'bg-slate-800 border border-slate-700 text-slate-100 rounded-tl-none'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1 gap-4">
                <span>{msg.sender === 'user' ? 'Ty' : msg.provider || 'Asystent'}</span>
                <span>{msg.timestamp}</span>
              </div>
              <div className="whitespace-pre-wrap select-text">{msg.content}</div>

              <button
                onClick={() => copyMessage(msg.id, msg.content)}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 hover:bg-black/30 rounded text-slate-400 hover:text-white transition"
                title="Kopiuj"
              >
                {copiedId === msg.id ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Input Box */}
      <div className="bg-slate-800 rounded-xl p-2 border border-slate-700 flex items-center gap-2 shadow-sm">
        <textarea
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Napisz wiadomość... (Enter aby wysłać, Shift+Enter nowa linia)"
          rows={2}
          className="flex-1 bg-transparent resize-none focus:outline-none text-xs text-slate-100 placeholder:text-slate-500 px-2 py-1"
        />

        <button
          onClick={() => handleSend()}
          disabled={!inputText.trim() || isLoading}
          className="p-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl shadow transition"
        >
          {isLoading ? (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};
