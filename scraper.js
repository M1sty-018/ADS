// scraper.js - 数据采集与多格式安全导出核心（Excel / Word / Markdown / JSON）

const Scraper = {
    escapeHtml: (str) => String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),

    downloadBlob: (blob, fullName) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fullName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    },

    run: (memory) => {
        const rawData = Scraper.parsePage();
        if (rawData.length === 0) return;

        const oldData = memory[KEYS.SCRAPE_DATA] || [];
        const existingTitles = new Set(oldData.map(item => item[0]));
        const finalData = [...oldData];
        let newDataCount = 0;

        rawData.forEach(newItem => {
            if (!existingTitles.has(newItem[0])) {
                finalData.push(newItem);
                existingTitles.add(newItem[0]);
                newDataCount++;
            }
        });

        if (newDataCount > 0) {
            State.set({ [KEYS.SCRAPE_DATA]: finalData });
            Utils.flashBorder('#FF9800');
            if (window.top && window.top.updateScrapeCount) {
                window.top.updateScrapeCount(finalData.length);
            }
        }
    },

    parsePage: () => {
        const list = [];
        const items = QuestionAdapter.list();

        items.forEach(parsed => {
            if (!parsed || !parsed.el) return;
            const q = parsed.el;
            let title = parsed.title || '';
            const t1 = q.querySelector('.fontLabel');
            const t2 = q.querySelector('h3.mark_name');
            const t3 = q.querySelector('.Zy_TItle .clearfix');
            if (t1) title = t1.innerText;
            else if (t2) title = t2.innerText;
            else if (t3) title = t3.innerText;
            title = title.replace(/\s+/g, ' ').trim();
            if (!title) return;

            const opts = (parsed.options || []).map(option => option.text || '');
            while (opts.length < 5) opts.push('');

            let ans = '';
            const ansEl = q.querySelector('.myAnswerBx .answerCon, .myAnswer .answerCon');
            if (ansEl) {
                ans = ansEl.innerText.replace('我的答案：', '').replace(/正确答案[:：]/, '').trim();
            } else if (typeof QuestionAdapter.selection === 'function') {
                ans = QuestionAdapter.selection(parsed) || '';
            }

            let status = '待定';
            if (q.querySelector('.marking_dui') || q.innerText.includes('✅')) status = '正确';
            else if (q.querySelector('.marking_cuo') || q.innerText.includes('❌')) status = '错误';
            else if (ans) status = '已作答';

            // Preserve legacy 8-column layout [title, A..E, ans, status] + optional extra options at index 8
            const row = [title, ...opts.slice(0, 5), ans, status];
            if (opts.length > 5) row.push(opts.slice(5));
            list.push(row);
        });
        return list;
    },

    unpackRow: (row) => {
        const title = String(row[0] || '');
        const baseOpts = row.slice(1, 6).map(s => String(s || ''));
        const extraOpts = Array.isArray(row[8]) ? row[8].map(s => String(s || '')) : [];
        const allOpts = [...baseOpts, ...extraOpts];
        while (allOpts.length && !allOpts.at(-1)) allOpts.pop();
        return {
            title,
            options: allOpts.map((text, idx) => ({ id: String.fromCharCode(65 + idx), text })),
            answer: String(row[6] || ''),
            status: String(row[7] || '待定')
        };
    },

    saveFile: (format, filename, onResult) => {
        State.get(memory => {
            const data = memory[KEYS.SCRAPE_DATA] || [];
            if (data.length === 0) {
                if (onResult) onResult(false, '题库为空，请先抓取题目');
                else alert('数据为空！请先抓取题目。');
                return;
            }
            const safeName = String(filename || 'ADS题库').replace(/[\\/:*?"<>|]/g, '_').trim() || 'ADS题库';
            let ok = false;
            if (format === 'excel') ok = Scraper.toExcel(data, safeName);
            else if (format === 'word') ok = Scraper.toWord(data, safeName);
            else if (format === 'markdown') ok = Scraper.toMarkdown(data, safeName);
            else if (format === 'json') ok = Scraper.toJson(data, safeName);
            if (onResult) onResult(ok, ok ? `已导出 ${data.length} 题` : '导出失败');
        });
    },

    toExcel: (data, filename) => {
        try {
            const unpacked = data.map(Scraper.unpackRow);
            const maxOpts = Math.max(5, ...unpacked.map(q => q.options.length));
            const optHeaders = Array.from({ length: maxOpts }, (_, i) => `选项${String.fromCharCode(65 + i)}`);
            const header = ['题目', ...optHeaders, '我的答案', '批阅状态'];
            const rows = unpacked.map(q => {
                const cells = Array.from({ length: maxOpts }, (_, i) => q.options[i]?.text || '');
                return [q.title, ...cells, q.answer, q.status];
            });
            const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
            XLSX.writeFile(wb, `${filename}.xlsx`);
            return true;
        } catch {
            return false;
        }
    },

    toWord: (data, filename) => {
        try {
            const esc = Scraper.escapeHtml;
            let html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset='utf-8'><title>${esc(filename)}</title></head><body style="font-family:'Microsoft YaHei',sans-serif;line-height:1.7">`;
            html += `<h1>${esc(filename)}</h1>`;
            data.map(Scraper.unpackRow).forEach((q, i) => {
                html += `<p><b>${i + 1}. ${esc(q.title)}</b></p><ul>`;
                q.options.forEach(o => {
                    if (o.text) html += `<li>${esc(o.id)}. ${esc(o.text)}</li>`;
                });
                html += `</ul><p style="color:#b42318;margin-bottom:18px;">【答案】${esc(q.answer || '未知')}（${esc(q.status)}）</p>`;
            });
            html += '</body></html>';
            Scraper.downloadBlob(new Blob([html], { type: 'application/msword;charset=utf-8' }), `${filename}.doc`);
            return true;
        } catch {
            return false;
        }
    },

    toMarkdown: (data, filename) => {
        try {
            const lines = [`# ${filename}`, ''];
            data.map(Scraper.unpackRow).forEach((q, i) => {
                lines.push(`### ${i + 1}. ${q.title}`);
                q.options.forEach(o => {
                    if (o.text) lines.push(`- **${o.id}.** ${o.text}`);
                });
                lines.push('', `> **答案**：${q.answer || '未知'} · *${q.status}*`, '');
            });
            Scraper.downloadBlob(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }), `${filename}.md`);
            return true;
        } catch {
            return false;
        }
    },

    toJson: (data, filename) => {
        try {
            const payload = {
                exportedAt: new Date().toISOString(),
                count: data.length,
                questions: data.map((row, idx) => ({ index: idx + 1, ...Scraper.unpackRow(row) }))
            };
            Scraper.downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), `${filename}.json`);
            return true;
        } catch {
            return false;
        }
    }
};
