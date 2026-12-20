const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let pw;
try { pw = require('playwright'); } catch {
    pw = require(path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
}
const root = path.join(__dirname, '..');
const harness = require('./helpers/background.cjs');

test('zero-rule experimental website: AI fallback dismisses popup, muted-autoplays video, and answers non-native div quiz', { timeout: 90000 }, async t => {
    let fallbackCalls = 0, answerCalls = 0, registered = [];
    const metrics = { dismissed: 0, playRejected: 0, mutedPlay: 0, next: 0, picked: '', submit: 0, confirm: 0 };

    const h = harness({
        realTimers: true,
        fetchImpl: async (_url, req) => {
            const body = JSON.parse(req.body);
            const sys = body.messages[0].content;
            if (sys.includes('运行时页面识别器')) {
                fallbackCalls++;
                const payload = JSON.parse(body.messages[1].content);
                const items = JSON.parse(payload.elements);
                const findByText = re => items.find(i => re.test(i.text || ''))?.id || '';
                const dismissId = findByText(/我知道了/);
                if (dismissId) {
                    return Response.json({ choices: [{ message: { content: JSON.stringify({ pageType: 'popup', confidence: 0.96, reason: '学习须知弹窗', dismissId }) } }] });
                }
                const video = items.find(i => i.tag === 'video');
                const nextId = findByText(/下一节/);
                if (video) {
                    return Response.json({ choices: [{ message: { content: JSON.stringify({ pageType: 'video', confidence: 0.95, reason: '主视频播放页', videoId: video.id, nextId }) } }] });
                }
                const title = items.find(i => /下列哪项是地球的卫星/.test(i.text || ''));
                const opts = items.filter(i => /^[AB]\./.test(i.text || '')).map(i => i.id);
                const submitId = findByText(/^提交答案$/);
                const confirmId = findByText(/^确定$/);
                if (title && opts.length >= 2) {
                    return Response.json({
                        choices: [{
                            message: {
                                content: JSON.stringify({
                                    pageType: 'quiz',
                                    confidence: 0.94,
                                    reason: '自定义 div 单选题',
                                    questions: [{ containerId: title.id, titleId: title.id, type: 'single', optionIds: opts }],
                                    submitId,
                                    confirmId
                                })
                            }
                        }]
                    });
                }
                return Response.json({ choices: [{ message: { content: JSON.stringify({ pageType: 'unknown', confidence: 0.2, reason: '未识别' }) } }] });
            }
            answerCalls++;
            return Response.json({ choices: [{ message: { content: '{"answers":["B"],"confidence":0.99,"explanation":"月球"}' } }] });
        }
    });

    h.chrome.scripting = {
        getRegisteredContentScripts: async () => registered,
        unregisterContentScripts: async () => registered = [],
        registerContentScripts: async list => registered.push(...list)
    };
    const options = { id: 'test-extension', url: 'chrome-extension://test-extension/options.html' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', apiKey: 'LOCAL_TEST', model: 'deepseek-flash' } }, options);
    await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { autoCollapseSeconds: 0, aiFallback: true } }, options);
    // Add site WITHOUT any saved rules!
    await h.send({ type: 'ADS_SITE_ADD', url: 'https://zero-rule.example', name: '零规则测试站' }, options);
    assert.equal(registered.length, 1);

    const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
    t.after(() => browser.close());
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await context.exposeBinding('metric', (_source, key, val) => {
        if (typeof metrics[key] === 'number') metrics[key]++;
        else metrics[key] = val;
    });
    await context.exposeBinding('sendADS', ({ page: p }, message, docId) => h.send(message, {
        id: 'test-extension', url: p.url(), frameId: 0, documentId: docId, tab: { id: 7 }
    }));
    await context.addInitScript(() => {
        window.listeners = [];
        window.docId = crypto.randomUUID();
        window.chrome = {
            runtime: {
                id: 'test-extension',
                onMessage: { addListener: f => listeners.push(f) },
                sendMessage: m => window.sendADS(m, docId)
            }
        };
    });
    h.chrome.tabs.get = async () => ({ id: 7, url: page.url() });

    await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/ads/')) {
            const file = path.join(root, url.pathname.replace(/^\/ads\//, ''));
            return route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(file) });
        }
        const html = `<!doctype html><meta charset="utf-8">
        <link rel="stylesheet" href="/ads/ai-controls.css"><link rel="stylesheet" href="/ads/theme.css">
        <style>body{font:16px sans-serif;padding:24px} video{width:420px;height:220px} .choice{padding:8px;border:1px solid #ccc;margin:6px 0;cursor:pointer} .choice.selected{background:#dbeafe;border-color:#2563eb}</style>
        <div id="notice-modal" role="dialog"><p>学习须知：请完整观看视频</p><button id="dismiss">我知道了</button></div>
        <main id="stage"><h1>第 1 节：行星与卫星</h1><video></video><button id="next-btn">下一节</button></main>
        <script>
        document.getElementById('dismiss').onclick = () => { metric('dismissed'); document.getElementById('notice-modal').remove(); };
        const video = document.querySelector('video');
        let ended = false, paused = true, muted = false;
        Object.defineProperties(video, {
            ended: { get: () => ended },
            paused: { get: () => paused },
            muted: { get: () => muted, set: v => { muted = !!v; } }
        });
        video.play = () => {
            if (!muted) { metric('playRejected'); return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError')); }
            paused = false; metric('mutedPlay');
            setTimeout(() => { ended = true; paused = true; }, 1200);
            return Promise.resolve();
        };
        video.pause = () => { paused = true; };
        document.getElementById('next-btn').onclick = () => {
            metric('next');
            document.getElementById('stage').innerHTML =
                '<div class="custom-quiz"><h2 class="q-stem">【单选题】下列哪项是地球的卫星？</h2>' +
                '<div class="choice" data-val="A">A. 火星</div>' +
                '<div class="choice" data-val="B">B. 月球</div></div>' +
                '<button id="submit-btn">提交答案</button>';
            for (const el of document.querySelectorAll('.choice')) {
                el.onclick = () => {
                    document.querySelectorAll('.choice').forEach(x => x.classList.remove('selected'));
                    el.classList.add('selected');
                    metric('picked', el.dataset.val);
                };
            }
            document.getElementById('submit-btn').onclick = () => {
                metric('submit');
                document.getElementById('stage').innerHTML = '<p id="done-msg">提交成功，本节已完成</p>';
            };
        };
        </script>` + registered[0].js.map(f => '<script src="/ads/' + f + '"></script>').join('');
        return route.fulfill({ contentType: 'text/html', body: html });
    });

    await page.goto('https://zero-rule.example/lesson/1');
    await page.locator('#cx-ai-start').waitFor({ state: 'visible' });
    await page.locator('#cx-ai-start').click();
    try {
        await page.locator('#done-msg').waitFor({ timeout: 20000 });
    } catch (e) {
        const errText = await page.locator('#cx-ai-error').textContent().catch(() => '');
        const stageText = await page.locator('#cx-ai-stage').textContent().catch(() => '');
        throw new Error(`${e.message}\nmetrics=${JSON.stringify(metrics)}\nfallbackCalls=${fallbackCalls} answerCalls=${answerCalls}\nstage=${stageText} err=${errText}\nrun=${JSON.stringify(h.session.cx_ai_run_7)}`);
    }

    assert.equal(metrics.dismissed, 1);
    assert.equal(metrics.playRejected, 1);
    assert.equal(metrics.mutedPlay, 1);
    assert.equal(metrics.next, 1);
    assert.equal(metrics.picked, 'B');
    assert.equal(metrics.submit, 1);
    assert.equal(answerCalls, 1);
    assert(fallbackCalls >= 3);
    assert.deepEqual(errors, []);
});
