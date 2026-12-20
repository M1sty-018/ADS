/* Runtime AI page recognition with route+structure caching and abort safety. */
const FALLBACK_CACHE_KEY = 'ads_ai_fallback_cache';
const FALLBACK_CACHE_LIMIT = 80;
const FALLBACK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function loadFallbackCache() {
    const raw = (await chrome.storage.local.get(FALLBACK_CACHE_KEY))[FALLBACK_CACHE_KEY];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const now = Date.now(), pruned = {};
    for (const [k, v] of Object.entries(raw)) {
        if (v && typeof v === 'object' && v.plan && now - (v.at || 0) < FALLBACK_CACHE_TTL_MS) {
            pruned[k] = v;
        }
    }
    return pruned;
}

async function saveFallbackCacheEntry(key, plan) {
    if (!key || !plan || plan.pageType === 'unknown' || plan.pageType === 'popup' || plan.confidence < 0.7) return;
    const cache = await loadFallbackCache();
    cache[key] = { plan, at: Date.now() };
    const entries = Object.entries(cache).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, FALLBACK_CACHE_LIMIT);
    await chrome.storage.local.set({ [FALLBACK_CACHE_KEY]: Object.fromEntries(entries) });
}

async function fallbackCacheStats() {
    const cache = await loadFallbackCache();
    return { count: Object.keys(cache).length };
}

async function clearFallbackCache() {
    await chrome.storage.local.remove(FALLBACK_CACHE_KEY);
    return { count: 0 };
}

function validateFallbackSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') throw new Error('页面语义摘要无效');
    if (typeof snapshot.summary !== 'string' || !snapshot.summary.trim() || snapshot.summary.length > 24000) {
        throw new Error('页面语义摘要为空或过大');
    }
    if (!Array.isArray(snapshot.ids) || snapshot.ids.length === 0 || snapshot.ids.length > 200) {
        throw new Error('页面可识别元素清单无效');
    }
    const ids = snapshot.ids.filter(id => typeof id === 'string' && /^e\d{1,4}$/.test(id));
    if (!ids.length) throw new Error('页面元素编号无效');
    const structureHash = typeof snapshot.structureHash === 'string' ? snapshot.structureHash.slice(0, 120) : '';
    return { summary: snapshot.summary, ids, structureHash };
}

async function analyzeFallbackPage(m, sender) {
    const id = sender.tab.id;
    const snapshot = validateFallbackSnapshot(m.snapshot);
    const cacheKey = snapshot.structureHash ? ADSAIFallbackSchema.routeKey(sender.url) + '::' + snapshot.structureHash : '';

    const admission = await serial(async () => {
        const run = await getRun(id);
        if (!run?.active || run.id !== m.runId) throw new Error('任务已停止');
        if (run.aiFallback === false) throw new Error('AI 兜底识别未开启');
        if (sender.frameId !== 0) throw new Error('AI 兜底识别仅限顶层页面触发');
        if (run.flow && m.epoch !== undefined && run.flow.epoch !== m.epoch) return { stale: true };
        if (inflight.has(id) || run.review) return { busy: true };

        if (cacheKey && !m.skipCache) {
            const cache = await loadFallbackCache();
            const hit = cache[cacheKey];
            if (hit?.plan) {
                try {
                    const validated = ADSAIFallbackSchema.validatePlan(hit.plan, snapshot.ids);
                    if (validated.pageType !== 'unknown') {
                        run.logs.push(`AI 兜底（缓存命中）：识别为 ${validated.pageType}${validated.reason ? ' · ' + validated.reason : ''}`);
                        run.logs = run.logs.slice(-30);
                        await setRun(id, run);
                        return { cached: true, plan: validated };
                    }
                } catch {}
            }
        }

        const controller = new AbortController();
        inflight.set(id, controller);
        return { controller };
    });

    if (admission.stale) return { accepted: false, stale: true };
    if (admission.busy) return { busy: true };
    if (admission.cached) return { cached: true, plan: admission.plan };

    const controller = admission.controller;
    try {
        const c = await loadConfig();
        await permission(c);
        const userPayload = JSON.stringify({
            intent: String(m.intent || 'classify').slice(0, 40),
            elements: snapshot.summary
        });
        const raw = await AICore.completion(
            c,
            [
                { role: 'system', content: ADSAIFallbackSchema.PROMPT },
                { role: 'user', content: userPayload }
            ],
            { signal: controller.signal, structured: true }
        );
        const current = await getRun(id);
        if (!current?.active || current.id !== m.runId) throw new Error('任务已停止');
        if (current.flow && m.epoch !== undefined && current.flow.epoch !== m.epoch) return { accepted: false, stale: true };

        const plan = ADSAIFallbackSchema.validatePlan(raw, snapshot.ids);
        await serial(async () => {
            const run = await getRun(id);
            if (!run?.active || run.id !== m.runId) return;
            const pct = Math.round(plan.confidence * 100);
            run.logs.push(`AI 兜底识别：${plan.pageType}（置信度 ${pct}%）${plan.reason ? ' · ' + plan.reason : ''}`);
            run.logs = run.logs.slice(-30);
            await setRun(id, run);
        });
        if (cacheKey) await saveFallbackCacheEntry(cacheKey, plan);
        return { cached: false, plan };
    } finally {
        if (inflight.get(id) === controller) inflight.delete(id);
    }
}
