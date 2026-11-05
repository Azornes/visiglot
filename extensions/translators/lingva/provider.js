export default {
    async translate(text, fromLang, toLang, context) {
        if (!text || !text.trim()) {
            return "";
        }

        const from = (!fromLang || fromLang === "auto") ? "auto" : fromLang.toLowerCase();
        const to = (!toLang) ? "pl" : toLang.toLowerCase();

        const url = `https://lingva.ml/api/v1/${encodeURIComponent(from)}/${encodeURIComponent(to)}/${encodeURIComponent(text)}`;
        const res = await context.fetch(url, {
            headers: {
                "Accept": "application/json"
            }
        });

        if (!res.ok) {
            throw new Error(`Lingva HTTP ${res.status}: ${res.body}`);
        }

        const json = res.json();
        if (json && json.translation) {
            return json.translation;
        }

        throw new Error("Lingva nie zwróciło pola translation");
    }
};
