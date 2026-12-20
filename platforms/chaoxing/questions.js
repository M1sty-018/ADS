/* DOM adapter shared by the original scraper and the API runner. */
const ChaoxingQuestions = {
    selector: '.singleQuesId, .questionLi, .TiMu',
    text(el) { return (el?.textContent || '').replace(/\s+/g,' ').trim(); },
    list(doc = document) {
        const video=ChaoxingVideoQuiz.list(doc);if(video.length)return video;
        return [...doc.querySelectorAll(this.selector)].filter(el => !el.parentElement?.closest(this.selector))
            .map(el => this.read(el)).filter(Boolean);
    },
    read(el) {
        if(el.matches('.ans-videoquiz'))return ChaoxingVideoQuiz.read(el);
        const titleEl = el.querySelector('.fontLabel, h3.mark_name, .Zy_TItle .clearfix');
        if (!titleEl) return null;
        const title = this.text(titleEl);
        const typeCode = el.querySelector('[qtype]')?.getAttribute('qtype') ?? (el.matches('.TiMu') ? el : el.querySelector('.TiMu'))?.getAttribute('data');
        const hint=ADSQuestionTools.uiText(title);
        const typeLabel=ADSQuestionTools.uiText(el.querySelector('.colorShallow,.newZy_TItle,.typeName')?.textContent||hint.slice(0,20));
        let rows = [...el.querySelectorAll('.answerBg')];
        if (!rows.length) rows = [...el.querySelectorAll('.Zy_ulTop > li, li[role="radio"], li[role="checkbox"]')];
        rows = [...new Set(rows)];
        const options = rows.map((row,index) => {
            const marker = row.querySelector('.num_option, .num_option_dx, input[type="radio"], input[type="checkbox"]');
            const value = marker?.getAttribute('data') || marker?.value || '';
            const visibleLabel = this.text(marker).replace(/[.、]/g,'');
            const id = /^[A-Z]$/.test(value) ? value : /^[A-Z]$/.test(visibleLabel) ? visibleLabel : String.fromCharCode(65 + index);
            const textEl = row.querySelector('.answer_p, a.after, .after') || row;
            let text = this.text(textEl);
            if (textEl === row) text = text.replace(/^[A-Z][.、\s]*/, '');
            return {id, text, value, row, marker, textEl};
        });
        const hasCheckbox = options.length > 0 && options.some(o => o.marker?.type === 'checkbox' || o.marker?.classList.contains('num_option_dx') || o.row.matches('[role="checkbox"]'));
        const allRadio = options.length > 0 && options.every(o => o.marker?.type === 'radio' || o.row.matches('[role="radio"]'));
        let type = typeCode === '1' || hasCheckbox ? 'multiple'
            : typeCode === '3' ? 'judge'
            : typeCode === '0' ? 'single'
            : allRadio ? (/判断/.test(typeLabel) ? 'judge' : 'single')
            : /多选/.test(typeLabel) ? 'multiple'
            : /判断/.test(typeLabel) ? 'judge'
            : /单选/.test(typeLabel) ? 'single'
            : 'unsupported';
        const visual=ADSQuestionTools.visualNeeds([titleEl,...options.map(o=>o.textEl)]);
        return {el,titleEl,title,type,options,...visual,
            fingerprint: JSON.stringify([title,type,options.map(o=>[o.id,o.text,o.value]),[...el.querySelectorAll('img')].map(i=>i.getAttribute('src'))])};
    },
    selected(option) {
        return !!(option.marker?.checked || option.marker?.classList.contains('check_answer') || option.marker?.classList.contains('check_answer_dx') || option.row.getAttribute('aria-checked') === 'true');
    },
};
Object.setPrototypeOf(ChaoxingQuestions,ADSQuestionTools);
