/* Privacy-safe local question-answer memory bank (no course URLs or raw user info stored). */
const ANSWER_CACHE_KEY = 'ads_answer_cache';
const ANSWER_CACHE_LIMIT = 300;
const ANSWER_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function normalizeForHash(text) {
    return String(text || '')
        .normalize('NFKC')
        .replace(/^(?:\s*(?:[\d一二三四五六七八九十]+[.、．)\]】]|[(（【\[][单多判]选题?[)）】\]]))+\s*/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function hashQuestionKey(q) {
    if (!q || q.image) return '';
    const stem = normalizeForHash(q.title);
    if (!stem) return '';
    const opts = (q.options || []).map(o => `${o.id}:${normalizeForHash(o.text)}`).join('|');
    const raw = `${q.type}::${stem}::${opts}`;
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < raw.length; i++) {
        const c = raw.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = Math.imul(h2 ^ (c + i), 2246822519);
    }
    return 'qa_' + (h1 >>> 0).toString(36) + '_' + (h2 >>> 0).toString(36);
}

async function loadAnswerCache() {
    const raw = (await chrome.storage.local.get(ANSWER_CACHE_KEY))[ANSWER_CACHE_KEY];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const now = Date.now(), out = {};
    for (const [k, v] of Object.entries(raw)) {
        if (v && Array.isArray(v.answers) && v.answers.length && now - (v.at || 0) < ANSWER_CACHE_TTL_MS) {
            out[k] = v;
        }
    }
    return out;
}

async function lookupCachedAnswer(q, minConfidence = 0.8) {
    const key = hashQuestionKey(q);
    if (!key) return null;
    const cache = await loadAnswerCache();
    const hit = cache[key];
    if (!hit) return null;
    const validIds = new Set((q.options || []).map(o => o.id));
    if (!hit.answers.every(a => validIds.has(a))) return null;
    if (q.type !== 'multiple' && hit.answers.length !== 1) return null;
    if (typeof hit.confidence !== 'number' || hit.confidence < Math.max(0.85, minConfidence)) return null;
    return {
        answers: hit.answers,
        confidence: hit.confidence,
        explanation: (hit.explanation ? hit.explanation + ' ' : '') + '[本地题库记忆命中]'
    };
}

async function saveCachedAnswer(q, answer, minConfidence = 0.8) {
    const key = hashQuestionKey(q);
    if (!key || !answer?.answers?.length) return;
    if (typeof answer.confidence !== 'number' || answer.confidence < Math.max(0.85, minConfidence)) return;
    const cache = await loadAnswerCache();
    cache[key] = {
        answers: answer.answers,
        confidence: answer.confidence,
        explanation: String(answer.explanation || '').slice(0, 400),
        at: Date.now()
    };
    const trimmed = Object.entries(cache)
        .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
        .slice(0, ANSWER_CACHE_LIMIT);
    await chrome.storage.local.set({ [ANSWER_CACHE_KEY]: Object.fromEntries(trimmed) });
}

async function answerCacheStats() {
    const cache = await loadAnswerCache();
    return { count: Object.keys(cache).length };
}

async function clearAnswerCache() {
    await chrome.storage.local.remove(ANSWER_CACHE_KEY);
    return { count: 0 };
}
