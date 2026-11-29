/**
 * Translation resilience utilities:
 * 1. RollingContextBuffer — keeps recent dialogue turns for LLM pronoun/gender/tone consistency
 *    in games & visual novels.
 * 2. ProviderFailoverChain — ordered automatic fallback across translation providers with
 *    circuit-breaker cooldowns so quota/rate-limit/reCAPTCHA errors never interrupt live sessions.
 */

export interface ContextDialogueTurn {
  source: string;
  translated: string;
  sourceLang: string;
  targetLang: string;
  timestamp: number;
}

const CONTEXT_ENABLED_KEY = 'visiglot_rolling_context_enabled_v1';
const FAILOVER_LIST_KEY = 'visiglot_fallback_providers_v1';
const DEFAULT_MAX_TURNS = 5;

export function isLlmTranslatorProvider(provider: string): boolean {
  const lower = (provider || '').trim().toLowerCase();
  return (
    lower.includes('llm') ||
    lower.includes('openai') ||
    lower.includes('gpt') ||
    lower.includes('claude') ||
    lower.includes('gemini') ||
    lower.includes('ollama') ||
    lower.includes('openrouter') ||
    lower.includes('deepseek') ||
    lower.includes('hy_mt') ||
    lower.includes('hy-mt') ||
    lower.includes('hunyuan')
  );
}

export class RollingContextBuffer {
  private turns: ContextDialogueTurn[] = [];
  private readonly maxTurns: number;

  constructor(maxTurns = DEFAULT_MAX_TURNS) {
    this.maxTurns = Math.max(1, maxTurns);
  }

  push(turn: Omit<ContextDialogueTurn, 'timestamp'> & { timestamp?: number }): void {
    const source = turn.source.trim();
    const translated = turn.translated.trim();
    if (!source || !translated) return;

    // Avoid duplicating identical consecutive turns
    const last = this.turns[this.turns.length - 1];
    if (last && last.source === source && last.translated === translated) {
      return;
    }

    this.turns.push({
      source,
      translated,
      sourceLang: turn.sourceLang,
      targetLang: turn.targetLang,
      timestamp: turn.timestamp ?? Date.now(),
    });

    if (this.turns.length > this.maxTurns) {
      this.turns.splice(0, this.turns.length - this.maxTurns);
    }
  }

  getRecent(sourceLang?: string, targetLang?: string, limit = this.maxTurns): ContextDialogueTurn[] {
    const src = (sourceLang || '').trim().toLowerCase();
    const tgt = (targetLang || '').trim().toLowerCase();
    const filtered = this.turns.filter((t) => {
      if (src && src !== 'auto' && t.sourceLang.toLowerCase() !== 'auto' && t.sourceLang.toLowerCase() !== src) {
        return false;
      }
      if (tgt && t.targetLang.toLowerCase() !== tgt) {
        return false;
      }
      return true;
    });
    return filtered.slice(-Math.max(1, limit));
  }

  size(): number {
    return this.turns.length;
  }

  clear(): void {
    this.turns = [];
  }

  /**
   * Formats recent dialogue turns as a concise context block for LLM translators.
   */
  buildPromptBlock(sourceLang?: string, targetLang?: string, limit = 4): string {
    const recent = this.getRecent(sourceLang, targetLang, limit);
    if (recent.length === 0) return '';
    const lines = recent.map((t, idx) => {
      const s = t.source.replace(/\s+/g, ' ').slice(0, 180);
      const tr = t.translated.replace(/\s+/g, ' ').slice(0, 180);
      return `${idx + 1}. "${s}" => "${tr}"`;
    });
    return `Previous dialogue context (maintain speaker gender, tone, and terminology):\n${lines.join('\n')}`;
  }
}

export const rollingContextBuffer = new RollingContextBuffer(DEFAULT_MAX_TURNS);

export function loadRollingContextEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(CONTEXT_ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveRollingContextEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CONTEXT_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function loadFallbackProviders(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return ['GoogleFree'];
  }
  try {
    const raw = window.localStorage.getItem(FAILOVER_LIST_KEY);
    if (!raw) return ['GoogleFree'];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ['GoogleFree'];
    const clean = parsed.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    return clean.length > 0 ? clean : ['GoogleFree'];
  } catch {
    return ['GoogleFree'];
  }
}

export function saveFallbackProviders(providers: readonly string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const unique = Array.from(new Set(providers.map((p) => p.trim()).filter(Boolean)));
    window.localStorage.setItem(FAILOVER_LIST_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage errors
  }
}

export interface FailoverAttempt {
  provider: string;
  ok: boolean;
  error?: string;
  skippedByCircuitBreaker?: boolean;
}

export interface FailoverResult {
  text: string;
  providerUsed: string;
  fellBackFrom: string | null;
  attempts: FailoverAttempt[];
}

export interface CircuitBreakerState {
  consecutiveFailures: number;
  cooldownUntilMs: number;
}

const DEFAULT_BASE_COOLDOWN_MS = 15_000;
const DEFAULT_MAX_COOLDOWN_MS = 120_000;

export class ProviderFailoverChain {
  private readonly breakers = new Map<string, CircuitBreakerState>();
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;

  constructor(options: { baseCooldownMs?: number; maxCooldownMs?: number } = {}) {
    this.baseCooldownMs = options.baseCooldownMs ?? DEFAULT_BASE_COOLDOWN_MS;
    this.maxCooldownMs = options.maxCooldownMs ?? DEFAULT_MAX_COOLDOWN_MS;
  }

  isCoolingDown(provider: string, nowMs = Date.now()): boolean {
    const state = this.breakers.get(provider);
    if (!state) return false;
    return nowMs < state.cooldownUntilMs;
  }

  recordFailure(provider: string, nowMs = Date.now()): void {
    const prev = this.breakers.get(provider);
    const failures = (prev?.consecutiveFailures ?? 0) + 1;
    const multiplier = Math.min(8, 1 << Math.min(3, failures - 1));
    const cooldown = Math.min(this.maxCooldownMs, this.baseCooldownMs * multiplier);
    this.breakers.set(provider, {
      consecutiveFailures: failures,
      cooldownUntilMs: nowMs + cooldown,
    });
  }

  recordSuccess(provider: string): void {
    this.breakers.delete(provider);
  }

  reset(): void {
    this.breakers.clear();
  }

  /**
   * Executes translation across `primaryProvider` followed by ordered `fallbackProviders`.
   * Providers in circuit-breaker cooldown are skipped unless all candidates are cooling down
   * (in which case the primary is retried so the user never hits a dead-end).
   */
  async execute(params: {
    primaryProvider: string;
    fallbackProviders?: readonly string[];
    translateFn: (provider: string) => Promise<string>;
    nowMs?: number;
  }): Promise<FailoverResult> {
    const now = params.nowMs ?? Date.now();
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const p of [params.primaryProvider, ...(params.fallbackProviders ?? [])]) {
      const clean = p.trim();
      if (!clean || clean === 'Disabled' || seen.has(clean)) continue;
      seen.add(clean);
      ordered.push(clean);
    }

    if (ordered.length === 0) {
      throw new Error('No translation provider available for failover execution.');
    }

    const attempts: FailoverAttempt[] = [];
    const activeCandidates = ordered.filter((p) => !this.isCoolingDown(p, now));
    const runList = activeCandidates.length > 0 ? activeCandidates : [ordered[0]];

    for (const p of ordered) {
      if (!runList.includes(p)) {
        attempts.push({ provider: p, ok: false, skippedByCircuitBreaker: true });
      }
    }

    let lastError: unknown = null;
    for (const provider of runList) {
      try {
        const text = await params.translateFn(provider);
        if (!text || !text.trim()) {
          throw new Error(`Provider ${provider} returned an empty translation`);
        }
        this.recordSuccess(provider);
        attempts.push({ provider, ok: true });
        return {
          text,
          providerUsed: provider,
          fellBackFrom: provider !== params.primaryProvider ? params.primaryProvider : null,
          attempts,
        };
      } catch (err) {
        lastError = err;
        this.recordFailure(provider, now);
        attempts.push({
          provider,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError || 'All translation providers failed'));
  }
}

export const providerFailoverChain = new ProviderFailoverChain();
