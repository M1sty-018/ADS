// pagination.js - 安全精准翻页（排除 ADS 自身面板，防止误点面板内步骤文字）

const Pagination = {
    isValidTarget: (el) => {
        if (!el || el.offsetParent === null) return false;
        if (el.closest('#cx-dashboard, #cx-modal, .cx-ai-result')) return false;
        if (el.disabled || el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true') return false;
        return true;
    },
    next: () => {
        const selectors = [
            '#prevNextFocusNext',
            '.jb_btn.jb_btn_92.fs14.next',
            'a#next',
            '.prev_next.next',
            '.nodeItem.r',
            '.nextChapter'
        ];

        for (const sel of selectors) {
            const btn = document.querySelector(sel);
            if (Pagination.isValidTarget(btn)) {
                btn.click();
                return true;
            }
        }

        const candidates = document.querySelectorAll('a, button, span[ role="button" ], div[onclick], span[onclick], a span');
        for (const el of candidates) {
            if (!Pagination.isValidTarget(el)) continue;
            const text = (el.innerText || '').trim();
            if (text === '下一章' || text === '下一节' || text === '下一页' || text === 'Next' || (text.includes('下一章') && text.length < 10)) {
                el.click();
                return true;
            }
        }

        // Also check plain clickable elements excluding ADS UI
        for (const el of document.querySelectorAll('a, span, div, li, button')) {
            if (!Pagination.isValidTarget(el) || el.children.length > 2) continue;
            const text = (el.innerText || '').trim();
            if (text === '下一章' || text === '下一节' || text === '下一页') {
                el.click();
                return true;
            }
        }

        try {
            if (window.self !== window.top && window.parent && window.parent.document) {
                const parentBtn = window.parent.document.querySelector('#prevNextFocusNext');
                if (parentBtn && !parentBtn.classList.contains('disabled')) {
                    parentBtn.click();
                    return true;
                }
            }
        } catch {}

        return false;
    }
};
