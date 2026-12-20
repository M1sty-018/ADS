/* Shared selection validation and question-only image rendering. */
const ADSQuestionTools = {
    // Normalize platform controls only; never rewrite question text sent to the model.
    uiText(value) {
        const from='確認單選題斷視頻測驗業務檔課無須請達線碼機顯頁對誤錯繼續學習觀後時間態閱為暫與還嗎開啟圖複雜',
            to='确认单选题断视频测验业务档课无须请达线码机显页对误错继续学习观后时间态阅为暂与还吗开启图复杂';
        return String(value||'').normalize('NFKC').replace(/./gu,c=>{const i=from.indexOf(c);return i<0?c:to[i];}).replace(/\s+/g,' ').trim();
    },
    visualNeeds(sections) {
        const roots=sections.filter(Boolean),visual='img,svg,canvas,math,mjx-container';
        const encrypted=roots.some(root=>[root,...root.querySelectorAll('*')].some(el=>
            el.textContent.trim()&&root.ownerDocument.defaultView.getComputedStyle(el).fontFamily.includes('font-cxsecret')));
        return {encrypted,needsImage:encrypted||roots.some(el=>el.matches(visual)||el.querySelector(visual))};
    },
    selection(q) { return q.options.filter(o=>this.selected(o)).map(o=>o.id).join(','); },
    async apply(q, answer, originalSelection, stillActive = () => true) {
        const fresh = this.read(q.el);
        if (!q.el.isConnected || !fresh || fresh.fingerprint !== q.fingerprint) throw new Error('题目已经变化，答案未应用');
        if (this.selection(fresh) !== originalSelection) throw new Error('选项已被手动修改，答案未覆盖');
        if (!answer.answers.length || answer.answers.some(id=>!fresh.options.some(o=>o.id===id))) throw new Error('答案无法完整映射到选项');
        if (fresh.type !== 'multiple' && answer.answers.length !== 1) throw new Error('答案数量不匹配');
        if (fresh.options.some(o=>o.row.matches('[disabled], [aria-disabled="true"]') || o.marker?.disabled)) throw new Error('题目不可编辑');
        const optionIds = fresh.options.map(o => o.id);
        for (const id of optionIds) {
            if (!stillActive()) throw new Error('任务已停止');
            let current = this.read(q.el);
            if (!q.el.isConnected || !current || current.fingerprint !== q.fingerprint) throw new Error('题目已经变化，答案未应用');
            const o = current.options.find(item => item.id === id);
            if (!o) continue;
            const wanted = answer.answers.includes(o.id);
            const needClick = (current.type === 'multiple' && wanted !== this.selected(o)) || (current.type !== 'multiple' && wanted && !this.selected(o));
            if (!needClick) continue;
            o.row.click();
            if (current.type === 'multiple') {
                await new Promise(resolve => setTimeout(resolve, 80));
                if (!stillActive()) throw new Error('任务已停止');
                current = this.read(q.el);
                const after = current?.options.find(item => item.id === id);
                if (after && this.selected(after) !== wanted) {
                    const fallbackTarget = after.marker && after.marker !== after.row ? after.marker : after.row;
                    fallbackTarget.click();
                    await new Promise(resolve => setTimeout(resolve, 80));
                }
            }
        }
        await new Promise(resolve=>setTimeout(resolve,120));
        if (!stillActive()) throw new Error('任务已停止');
        const verified = this.read(q.el) || fresh;
        const actual = verified.options.filter(o=>this.selected(o)).map(o=>o.id).sort();
        if (JSON.stringify(actual) !== JSON.stringify([...answer.answers].sort())) throw new Error('页面未确认选中状态，请人工核对');
        return true;
    },
    async image(q) {
        // Render actual glyphs with the site's loaded font. No page URL, cookies or surrounding content.
        const doc = q.el.ownerDocument, win = doc.defaultView;
        const sections = [{label:'题目',el:q.titleEl}, ...q.options.map(o=>({label:o.id,el:o.textEl}))];
        const runs = [];
        for (const section of sections) {
            runs.push({text:section.label + '：',font:'bold 24px sans-serif',newline:true});
            const walk = node => {
                if (node.nodeType === 3) {
                    const text = node.textContent.replace(/\s+/g,' ');
                    if (text.trim()) runs.push({text,font:`24px ${win.getComputedStyle(node.parentElement).fontFamily}`});
                } else if (node.nodeType === 1) {
                    if (node.matches('script,style,.cx-ai-result')) return;
                    if (node.matches('svg,canvas,math,mjx-container')) throw new Error('本题含复杂公式/图形，暂需人工处理');
                    if (node.matches('img')) { runs.push({image:node}); return; }
                    if (node.tagName === 'BR') runs.push({newline:true});
                    for (const child of node.childNodes) walk(child);
                }
            };
            walk(section.el); runs.push({newline:true});
        }
        for (const run of runs.filter(r=>r.text)) {
            const loaded = await doc.fonts.load(run.font, run.text);
            if (run.font.includes('font-cxsecret') && !loaded.length) throw new Error('未能加载题目自定义字体，请刷新页面后重试');
            if (!doc.fonts.check(run.font,run.text)) throw new Error('题目字体尚未加载，请稍后重试');
        }
        const canvas = doc.createElement('canvas'); canvas.width = 1100; canvas.height = 8192;
        const ctx = canvas.getContext('2d'); ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle='#111';ctx.textBaseline='top'; let x=32,y=28;
        for (const run of runs) {
            if (run.newline) {if (x!==32) y+=38;x=32;}
            if (run.image) {
                const img=run.image;
                if (!img.complete || !img.naturalWidth) throw new Error('题目图片尚未加载');
                if (x!==32) y+=38;
                const w=Math.min(img.naturalWidth,1000),h=img.naturalHeight*w/img.naturalWidth;
                if (y+h>8100) throw new Error('题目图片过高');
                ctx.drawImage(img,32,y,w,h);y+=h+16;x=32;
            }
            if (run.text) {
                ctx.font=run.font;
                for (const ch of run.text) {
                    const w=ctx.measureText(ch).width;
                    if(x+w>1068){x=32;y+=38;}
                    if(y>8100)throw new Error('题目过长，无法完整生成图片');
                    ctx.fillText(ch,x,y);x+=w;
                }
            }
        }
        const out=doc.createElement('canvas');out.width=1100;out.height=Math.ceil(y+70);
        out.getContext('2d').drawImage(canvas,0,0);
        try { return out.toDataURL('image/png'); } catch { throw new Error('题目包含无法安全读取的跨域图片，请人工处理'); }
    }
};
