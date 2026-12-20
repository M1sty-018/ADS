/* Semantic DOM indexer & universal non-native option/video executor for runtime AI fallback. */
(function (root) {
    'use strict';

    const OPTION_CLASS_RE = /\b(option|choice|answer|radio|checkbox|select-item|quiz-opt|item-opt)\b/i;
    const SELECTED_CLASS_RE = /\b(active|selected|checked|is-checked|is-selected|is-active|ant-radio-wrapper-checked|ant-checkbox-wrapper-checked|el-radio--checked|on)\b/i;
    const BUTTON_CLASS_RE = /\b(btn|button|submit|confirm|next|continue|play|close|ok)\b/i;
    const QUESTION_TEXT_RE = /(单选|多选|判断|第\s*\d+\s*题|[?？])/;
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH', 'HEAD', 'META', 'LINK']);

    function isVisible(el) {
        if (!el || el.nodeType !== 1 || !el.isConnected) return false;
        if (el.closest('#cx-dashboard,.cx-ai-result,[hidden],[aria-hidden="true"]')) return false;
        const win = el.ownerDocument?.defaultView || window;
        const style = win.getComputedStyle(el);
        if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        return el.getClientRects().length > 0;
    }

    function cleanText(text) {
        if (typeof ADSExperimentalDOM !== 'undefined' && ADSExperimentalDOM.clean) {
            return ADSExperimentalDOM.clean(text);
        }
        return String(text || '')
            .replace(/https?:\/\/[^\s<>"']+/g, '[链接]')
            .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
            .replace(/\b(?:\d[ -]?){11,19}\b/g, '[号码]')
            .replace(/\b(?:sk-[\w-]+|Bearer\s+\S+|(?:token|password|api[_-]?key)\s*[:=]\s*\S+)/gi, '[凭据]')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function isDangerousElement(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.matches('input[type=password],input[type=email],input[type=tel],input[type=file]')) return true;
        if (el.closest('header,nav,footer')) return true;
        const text = cleanText(el.textContent || el.value || el.getAttribute('aria-label') || '');
        if (ADSAIFallbackSchema.DANGEROUS_TEXT.test(text)) return true;
        if (el.matches('a[href]')) {
            try {
                const href = el.getAttribute('href') || '';
                if (/^javascript:/i.test(href)) {
                    if (!/^javascript:(?:void\(0\);?|;)?$/i.test(href.trim())) return true;
                } else {
                    const u = new URL(href, el.ownerDocument.location.href);
                    if (u.origin !== el.ownerDocument.location.origin) return true;
                }
            } catch {
                return true;
            }
        }
        return false;
    }

    function collectDocuments(rootDoc = document) {
        const docs = [rootDoc];
        const frames = rootDoc.querySelectorAll('iframe');
        for (const frame of frames) {
            try {
                if (frame.contentDocument && frame.contentDocument.body) {
                    docs.push(frame.contentDocument);
                }
            } catch {
                // Cross-origin iframe: cannot read directly from top frame.
            }
        }
        return docs;
    }

    function isCandidate(el) {
        if (SKIP_TAGS.has(el.tagName)) return false;
        if (!isVisible(el) || isDangerousElement(el)) return false;
        const tag = el.tagName.toLowerCase();
        if (tag === 'video') return true;
        if (tag === 'button' || tag === 'a' || tag === 'label') return true;
        if (tag === 'input' && ['radio', 'checkbox', 'button', 'submit'].includes((el.type || '').toLowerCase())) return true;
        const role = (el.getAttribute('role') || '').toLowerCase();
        if (['button', 'radio', 'checkbox', 'option', 'tab'].includes(role)) return true;
        if (/^h[1-4]$/.test(tag)) return true;
        const cls = typeof el.className === 'string' ? el.className : '';
        if (OPTION_CLASS_RE.test(cls) || BUTTON_CLASS_RE.test(cls)) return true;
        if (el.hasAttribute('onclick')) return true;
        if ((tag === 'li' || tag === 'div' || tag === 'p' || tag === 'span') && el.children.length <= 4) {
            const txt = cleanText(el.textContent);
            if (txt.length >= 1 && txt.length <= 240) {
                if (QUESTION_TEXT_RE.test(txt)) return true;
                if (/^[A-Z][\.\、\s]/.test(txt)) return true;
            }
        }
        return false;
    }

    function simpleHash(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(36);
    }

    const ADSSemanticDOM = {
        indexPage(rootDoc = document) {
            const registry = new Map();
            const entries = [];
            const skeleton = [];
            const docs = collectDocuments(rootDoc);
            let counter = 0;

            for (let docIdx = 0; docIdx < docs.length; docIdx++) {
                const doc = docs[docIdx];
                const body = doc.body;
                if (!body) continue;
                const all = body.querySelectorAll('*');
                for (const el of all) {
                    if (counter >= 120) break;
                    if (!isCandidate(el)) continue;
                    const id = 'e' + (++counter);
                    registry.set(id, el);
                    const tag = el.tagName.toLowerCase();
                    const role = el.getAttribute('role') || '';
                    const cls = (typeof el.className === 'string' ? el.className : '')
                        .split(/\s+/)
                        .filter(s => /^[a-zA-Z_-][\w-]{0,40}$/.test(s) && !/token|secret|password/i.test(s))
                        .slice(0, 4)
                        .join(' ');
                    const meta = {};
                    if (docIdx > 0) meta.frame = docIdx;
                    if (tag === 'video') {
                        meta.paused = !!el.paused;
                        meta.ended = !!el.ended;
                        meta.hasMedia = !!(el.currentSrc || el.getAttribute('src') || el.querySelector('source'));
                    } else if (tag === 'input') {
                        meta.type = el.type;
                        meta.checked = !!el.checked;
                    }
                    if (el.closest('[role=dialog],[role=alertdialog],dialog,.modal,.dialog')) {
                        meta.inDialog = true;
                    }
                    const rawText = tag === 'input'
                        ? (el.labels?.[0]?.textContent || el.closest('label')?.textContent || el.value || '')
                        : el.textContent;
                    const text = cleanText(rawText).slice(0, 140);
                    const item = { id, tag };
                    if (role) item.role = role;
                    if (cls) item.cls = cls;
                    if (text) item.text = text;
                    if (Object.keys(meta).length) item.meta = meta;
                    entries.push(item);
                    skeleton.push(`${tag}:${role}:${cls}:${docIdx}`);
                }
            }

            const ids = entries.map(item => item.id);
            const summary = JSON.stringify(entries).slice(0, 22000);
            const structureHash = simpleHash(skeleton.join('|'));
            return { registry, entries, ids, summary, structureHash };
        },

        isSafeAction(el, kind) {
            if (!el || !el.isConnected || !isVisible(el)) return false;
            if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
            if (isDangerousElement(el)) return false;
            if (kind === 'video') return el.tagName === 'VIDEO';
            return true;
        },

        isOptionSelected(option) {
            const marker = option.marker || option.row;
            if (!marker) return false;
            if (marker.matches?.('input[type=radio],input[type=checkbox]')) return !!marker.checked;
            const nested = marker.querySelector?.('input[type=radio],input[type=checkbox]');
            if (nested) return !!nested.checked;
            if (marker.getAttribute?.('aria-checked') === 'true' || marker.getAttribute?.('aria-selected') === 'true') return true;
            if (marker.dataset?.selected === 'true' || marker.dataset?.checked === 'true') return true;
            const cls = typeof marker.className === 'string' ? marker.className : '';
            if (SELECTED_CLASS_RE.test(cls)) return true;
            if (marker.dataset?.adsPicked === 'true') return true;
            return false;
        },

        buildQuestions(plan, registry) {
            if (!plan?.questions?.length || !registry) return [];
            const out = [];
            for (const qPlan of plan.questions) {
                const titleEl = registry.get(qPlan.titleId);
                const containerEl = registry.get(qPlan.containerId) || titleEl?.parentElement || titleEl;
                if (!titleEl || !titleEl.isConnected || !containerEl || !containerEl.isConnected) continue;
                const optEls = qPlan.optionIds.map(id => registry.get(id)).filter(el => el && el.isConnected && isVisible(el));
                if (optEls.length < 2) continue;

                const title = cleanText(titleEl.textContent);
                if (!title) continue;

                const options = optEls.map((el, i) => {
                    const input = el.matches('input[type=radio],input[type=checkbox]')
                        ? el
                        : el.querySelector('input[type=radio],input[type=checkbox]');
                    const label = input
                        ? ([...(input.labels || [])].find(l => containerEl.contains(l)) || input.closest('label') || el)
                        : el;
                    const text = cleanText(label.textContent || el.textContent);
                    return {
                        id: String.fromCharCode(65 + i),
                        value: String.fromCharCode(65 + i),
                        row: input || el,
                        marker: input || el,
                        textEl: label,
                        text
                    };
                });

                const allCheckbox = options.every(o => o.marker?.matches?.('input[type=checkbox]'));
                const allRadio = options.every(o => o.marker?.matches?.('input[type=radio]'));
                const type = allCheckbox ? 'multiple' : allRadio ? (qPlan.type === 'judge' ? 'judge' : 'single') : (qPlan.type || 'single');
                const visual = typeof ADSQuestionTools !== 'undefined'
                    ? ADSQuestionTools.visualNeeds([titleEl, ...options.map(o => o.textEl)])
                    : { encrypted: false, needsImage: false };

                out.push({
                    el: containerEl,
                    titleEl,
                    title,
                    type,
                    options,
                    ...visual,
                    fallback: true,
                    fingerprint: JSON.stringify([title, type, options.map(o => [o.id, o.text])])
                });
            }
            return out;
        }
    };

    root.ADSSemanticDOM = ADSSemanticDOM;
    if (typeof module !== 'undefined') module.exports = ADSSemanticDOM;
})(globalThis);
