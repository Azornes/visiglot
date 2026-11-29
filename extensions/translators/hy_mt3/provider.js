const LANGUAGE_NAMES = {
    auto: "auto-detected source language",
    pl: "Polish",
    polish: "Polish",
    polski: "Polish",
    en: "English",
    "en-us": "English",
    "en-gb": "English",
    english: "English",
    zh: "Simplified Chinese",
    "zh-cn": "Simplified Chinese",
    "zh-hans": "Simplified Chinese",
    "zh-tw": "Traditional Chinese",
    "zh-hk": "Traditional Chinese",
    "zh-hant": "Traditional Chinese",
    chinese: "Simplified Chinese",
    ja: "Japanese",
    jp: "Japanese",
    japanese: "Japanese",
    ko: "Korean",
    kr: "Korean",
    korean: "Korean",
    de: "German",
    german: "German",
    fr: "French",
    french: "French",
    es: "Spanish",
    spanish: "Spanish",
    it: "Italian",
    italian: "Italian",
    ru: "Russian",
    russian: "Russian",
    uk: "Ukrainian",
    ukrainian: "Ukrainian",
    pt: "Portuguese",
    "pt-br": "Portuguese",
    "pt-pt": "Portuguese",
    portuguese: "Portuguese",
    cs: "Czech",
    czech: "Czech",
    nl: "Dutch",
    dutch: "Dutch",
    tr: "Turkish",
    turkish: "Turkish",
    sv: "Swedish",
    swedish: "Swedish",
    ar: "Arabic",
    arabic: "Arabic",
    hi: "Hindi",
    hindi: "Hindi",
};

function resolveLanguageName(code, fallback) {
    const raw = String(code || "").trim();
    if (!raw) return fallback;
    const key = raw.toLowerCase();
    return LANGUAGE_NAMES[key] || raw;
}

function parseNumber(val, fallback, minVal, maxVal) {
    if (val === undefined || val === null || val === "") return fallback;
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(maxVal, Math.max(minVal, parsed));
}

function buildChatEndpoint(rawUrl) {
    const base = String(rawUrl || "").trim().replace(/\/+$/, "") || "http://localhost:11434/v1";
    if (base.endsWith("/chat/completions")) {
        return base;
    }
    return `${base}/chat/completions`;
}

function filterGlossaryForText(entries, sourceText, fromLang, toLang) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const reqSrc = String(fromLang || "").trim().toLowerCase();
    const reqTgt = String(toLang || "").trim().toLowerCase();
    const lowerText = sourceText.toLowerCase();

    return entries.filter((entry) => {
        if (!entry || entry.enabled === false) return false;
        const src = String(entry.source || "").trim();
        const tgt = String(entry.target || "").trim();
        if (!src || !tgt) return false;

        const entrySrc = String(entry.source_lang || "").trim().toLowerCase();
        const entryTgt = String(entry.target_lang || "").trim().toLowerCase();
        if (entrySrc && reqSrc && reqSrc !== "auto" && entrySrc !== reqSrc) return false;
        if (entryTgt && reqTgt && entryTgt !== reqTgt) return false;

        if (entry.is_regex) {
            try {
                const re = new RegExp(src, entry.case_sensitive ? "" : "i");
                return re.test(sourceText);
            } catch {
                return false;
            }
        }
        return entry.case_sensitive ? sourceText.includes(src) : lowerText.includes(src.toLowerCase());
    });
}

function buildHyMt3UserPrompt(text, fromLang, toLang, cfg) {
    const targetName = resolveLanguageName(toLang, "Polish");
    const sourceNorm = String(fromLang || "").trim().toLowerCase();
    const sourceHint =
        !sourceNorm || sourceNorm === "auto"
            ? ""
            : ` from ${resolveLanguageName(fromLang, fromLang)}`;

    const constraints = [];
    const customPrompt = String(cfg.system_prompt || cfg.custom_prompt || "").trim();
    const looksNumberedSubtitleBatch = /^\s*1\.\s+/m.test(text);

    if (customPrompt) {
        constraints.push(`Additional instructions:\n${customPrompt}`);
    } else if (looksNumberedSubtitleBatch) {
        constraints.push(
            "Preserve numbered subtitle lines (e.g. 1., 2., 3.) and line count exactly without merging or skipping lines."
        );
    }

    if (/\{\\[^}]+\}|\{[A-Za-z0-9_]+\}|%[sd]/.test(text)) {
        constraints.push(
            "Preserve all formatting tags (such as {\\an8}, {\\i1}, XML/HTML tags) and variable placeholders ({var}, %s, %d) unchanged."
        );
    }

    const relevantGlossary = filterGlossaryForText(cfg.glossary_entries, text, fromLang, toLang);
    if (relevantGlossary.length > 0) {
        const glossaryLines = relevantGlossary.slice(0, 32).map((e) => {
            const note = e.notes && String(e.notes).trim() ? ` (${String(e.notes).trim()})` : "";
            return `- "${e.source}" => "${e.target}"${note}`;
        });
        constraints.push(
            `Use the following terminology consistently:\n${glossaryLines.join("\n")}`
        );
    }

    const header = `Translate the following text${sourceHint} into ${targetName}, noting that you should only output the translated result without any additional explanation:`;
    if (constraints.length === 0) {
        return `${header}\n\n${text}`;
    }

    return `${header}\n\nConstraints:\n${constraints.join("\n")}\n\n${text}`;
}

function cleanModelOutput(raw) {
    let out = String(raw || "").trim();
    out = out.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    const fenced = out.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (fenced) {
        out = fenced[1].trim();
    }
    return out;
}

export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const cfg = (context && context.config) || {};
        const endpoint = buildChatEndpoint(cfg.api_url || (context && context.apiUrl));
        const model = String(cfg.model || (context && context.model) || "hy-mt3:1.8b").trim() || "hy-mt3:1.8b";
        const apiKey = String(cfg.api_key || cfg.apiKey || (context && context.apiKey) || "").trim();

        const temperature = parseNumber(cfg.temperature, 0.7, 0.0, 2.0);
        const topP = parseNumber(cfg.top_p, 0.6, 0.01, 1.0);
        const topK = Math.round(parseNumber(cfg.top_k, 20, 1, 200));
        const repetitionPenalty = parseNumber(cfg.repetition_penalty, 1.05, 0.8, 2.0);
        const maxTokens = Math.round(parseNumber(cfg.max_tokens, 2048, 64, 8192));

        const userPrompt = buildHyMt3UserPrompt(text, fromLang, toLang, cfg);

        const headers = {
            "Content-Type": "application/json",
        };
        if (apiKey) {
            headers["Authorization"] = apiKey.toLowerCase().startsWith("bearer ")
                ? apiKey
                : `Bearer ${apiKey}`;
        }

        const payload = {
            model,
            // Hy-MT3 does not use a default system prompt; all directives belong in the user turn.
            messages: [
                {
                    role: "user",
                    content: userPrompt,
                },
            ],
            temperature,
            top_p: topP,
            top_k: topK,
            repetition_penalty: repetitionPenalty,
            max_tokens: maxTokens,
            stream: false,
        };

        let res;
        try {
            res = await context.fetch(endpoint, {
                method: "POST",
                headers,
                body: JSON.stringify(payload),
                timeout: 45,
            });
        } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            throw new Error(
                `Nie udało się połączyć z serwerem Hy-MT3 (${endpoint}): ${msg}. Uruchom Ollama / llama-server z modelem '${model}'.`
            );
        }

        if (!res.ok) {
            const snippet = String(res.body || "").slice(0, 180);
            throw new Error(`Hy-MT3 HTTP ${res.status} (${model}): ${snippet}`);
        }

        const json = res.json();
        const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
        const content = choice && choice.message ? choice.message.content : "";
        const cleaned = cleanModelOutput(content);

        if (!cleaned) {
            throw new Error(`Pusta odpowiedź z modelu Hy-MT3 (${model})`);
        }

        return cleaned;
    },
};
