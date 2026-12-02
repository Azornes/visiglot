import type { ChatMessage } from '../types/index.ts';
import {
  createPersistentCollection,
  filterBySearchTokens,
  generateStableId,
} from './persistentStore.ts';

export interface ChatThread {
  id: string;
  title: string;
  channelId: string;
  provider: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface ExplainNuanceRequest {
  id: string;
  sourceText: string;
  translatedText?: string;
  sourceLang?: string;
  targetLang?: string;
  origin: 'ocr' | 'history' | 'subtitles';
}

const CHAT_THREADS_LS_KEY = 'visiglot_chat_threads_v1';
const CHAT_IDB_DB_NAME = 'visiglot_chat_db_v1';
const CHAT_IDB_STORE = 'threads';
const CHAT_IDB_KEY = 'all_threads';
export const MAX_PERSISTENT_CHAT_THREADS = 120;

const chatThreadsCollection = createPersistentCollection<ChatThread>({
  dbName: CHAT_IDB_DB_NAME,
  dbVersion: 1,
  storeName: CHAT_IDB_STORE,
  idbKey: CHAT_IDB_KEY,
  legacyLsKeys: [CHAT_THREADS_LS_KEY],
  mirrorLsKey: CHAT_THREADS_LS_KEY,
  mirrorLimit: 30,
  maxItems: MAX_PERSISTENT_CHAT_THREADS,
  debounceMs: 150,
});

export function deriveThreadTitleFromMessage(text: string, fallback: string = 'New conversation'): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  return clean.length > 48 ? `${clean.slice(0, 47).trimEnd()}…` : clean;
}

export function createChatThread(params: {
  title?: string;
  channelId: string;
  provider: string;
  initialMessages?: ChatMessage[];
}): ChatThread {
  const now = Date.now();
  return {
    id: generateStableId('chat'),
    title: params.title?.trim() || 'New conversation',
    channelId: params.channelId,
    provider: params.provider,
    createdAt: now,
    updatedAt: now,
    messages: params.initialMessages ? [...params.initialMessages] : [],
  };
}

export function appendMessageToThread(
  threads: readonly ChatThread[],
  threadId: string,
  message: ChatMessage,
  autoRenameFromFirstUserMsg: boolean = true
): ChatThread[] {
  const now = Date.now();
  return threads.map((thread) => {
    if (thread.id !== threadId) return thread;
    const hadUserMsg = thread.messages.some((m) => m.sender === 'user');
    const nextTitle =
      autoRenameFromFirstUserMsg && !hadUserMsg && message.sender === 'user'
        ? deriveThreadTitleFromMessage(message.content, thread.title)
        : thread.title;
    return {
      ...thread,
      title: nextTitle,
      updatedAt: now,
      messages: [...thread.messages, message],
    };
  });
}

export function searchChatThreads(threads: readonly ChatThread[], query: string): ChatThread[] {
  return filterBySearchTokens(threads, query, (thread) =>
    [
      thread.title,
      thread.channelId,
      thread.provider,
      ...thread.messages.map((m) => m.content),
    ].join(' ')
  );
}

/**
 * Builds a structured translation-analysis prompt for grammar, idioms, register, and 3 alternatives.
 */
export function buildExplainNuancePrompt(req: ExplainNuanceRequest): string {
  const src = req.sourceText.trim();
  const tgt = (req.translatedText || '').trim();
  const langPair =
    req.sourceLang || req.targetLang
      ? `${req.sourceLang || 'auto'} -> ${req.targetLang || 'target'}`
      : 'auto';

  const lines = [
    `Analyze this ${req.origin.toUpperCase()} translation (${langPair}):`,
    `Original: """${src}"""`,
  ];
  if (tgt) {
    lines.push(`Current translation: """${tgt}"""`);
  }
  lines.push(
    '',
    'Please provide:',
    '1. Grammar & key vocabulary breakdown (highlight idioms, slang, or cultural nuances).',
    '2. Tone / register check (formal, casual, archaic, combat/UI, etc.).',
    '3. Three alternative translations (literal, natural, and stylized/concise).'
  );
  return lines.join('\n');
}

export function formatChatThreadAsMarkdown(thread: ChatThread): string {
  const lines: string[] = [
    `# ${thread.title}`,
    '',
    `- Channel: **${thread.channelId}** (\`${thread.provider}\`)`,
    `- Updated: ${new Date(thread.updatedAt).toISOString()}`,
    '',
    '---',
    '',
  ];
  for (const msg of thread.messages) {
    const role = msg.sender === 'user' ? 'User' : msg.provider || 'Assistant';
    lines.push(`### ${role} (${msg.timestamp})`);
    lines.push('');
    lines.push(msg.content);
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export async function loadPersistentChatThreads(): Promise<ChatThread[]> {
  return (await chatThreadsCollection.load()) ?? [];
}

export function scheduleSavePersistentChatThreads(threads: readonly ChatThread[]): void {
  chatThreadsCollection.scheduleSave(threads);
}
