const { test } = require('node:test');
const assert = require('node:assert/strict');
const harness = require('./helpers/background.cjs');
const schema = require('../core/ai-fallback-schema.js');

const options = { id: 'test-extension', url: 'chrome-extension://test-extension/options.html' };

test('fallback schema normalizes routes and strictly validates element IDs', () => {
    assert.equal(schema.routeKey('https://mooc.example.com/study/unit/939611.mooc?tab=1#top'), 'https://mooc.example.com/study/unit/*.mooc');
    assert.equal(schema.routeKey('https://course.example.com/lesson/123/item/abcdef1234'), 'https://course.example.com/lesson/*/item/*');

    const valid = schema.validatePlan(
        '```json\n{"pageType":"quiz","confidence":0.94,"reason":"发现单选题","questions":[{"containerId":"e1","titleId":"e2","type":"single","optionIds":["e3","e4","e999"]}],"submitId":"e5"}\n```',
        ['e1', 'e2', 'e3', 'e4', 'e5']
    );
    assert.equal(valid.pageType, 'quiz');
    assert.equal(valid.questions.length, 1);
    assert.deepEqual(valid.questions[0].optionIds, ['e3', 'e4']);
    assert.equal(valid.submitId, 'e5');

    // Fabricated videoId must downgrade pageType to unknown.
    const fabricated = schema.validatePlan(
        { pageType: 'video', confidence: 0.9, videoId: 'e99' },
        ['e1', 'e2']
    );
    assert.equal(fabricated.pageType, 'unknown');
    assert.equal(fabricated.videoId, '');

    assert.throws(() => schema.validatePlan('not-json', ['e1']));
});

test('zero-rule experimental site can start with aiFallback enabled and blocks when disabled', async () => {
    const site = { id: 's1', origin: 'https://new-mooc.example', name: '新平台', rules: null };
    const h = harness({ local: { ads_experimental_sites: [site] } });
    const sender = { id: 'test-extension', url: 'https://new-mooc.example/course/101', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' };

    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'TEST_KEY' } }, options);

    // Default aiFallback is true -> zero-rule experimental site can start.
    const started = await h.send({ type: 'CX_AI_START', usePreferences: true }, sender);
    assert.equal(started.ok, true);
    assert.equal(started.run.aiFallback, true);
    await h.send({ type: 'CX_AI_STOP' }, sender);

    // Disable aiFallback -> requires manual lab rules.
    await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { aiFallback: false } }, options);
    const blocked = await h.send({ type: 'CX_AI_START', usePreferences: true }, sender);
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /实验适配/);
});

test('runtime AI fallback analyzes once, caches by route+structure, and supports cache clear', async () => {
    let apiCalls = 0;
    const site = { id: 's1', origin: 'https://new-mooc.example', name: '新平台', rules: null };
    const h = harness({
        local: { ads_experimental_sites: [site] },
        fetchImpl: async () => {
            apiCalls++;
            return Response.json({
                choices: [{
                    message: {
                        content: JSON.stringify({
                            pageType: 'video',
                            confidence: 0.95,
                            reason: '主区域视频',
                            videoId: 'e1',
                            nextId: 'e2'
                        })
                    }
                }]
            });
        }
    });
    const sender1 = { id: 'test-extension', url: 'https://new-mooc.example/unit/101.mooc', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' };
    const sender2 = { id: 'test-extension', url: 'https://new-mooc.example/unit/102.mooc', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' };

    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'TEST_KEY' } }, options);
    const { run } = await h.send({ type: 'CX_AI_START', usePreferences: true }, sender1);

    const snapshot = {
        summary: JSON.stringify([{ id: 'e1', tag: 'video' }, { id: 'e2', tag: 'button', text: '下一节' }]),
        ids: ['e1', 'e2'],
        structureHash: 'hash_video_v1'
    };

    const first = await h.send({ type: 'ADS_AI_FALLBACK_ANALYZE', runId: run.id, epoch: run.flow.epoch, snapshot }, sender1);
    assert.equal(first.ok, true);
    assert.equal(first.cached, false);
    assert.equal(first.plan.pageType, 'video');
    assert.equal(apiCalls, 1);

    // Different numeric unit ID with same structureHash -> cache hit, 0 extra API calls!
    const second = await h.send({ type: 'ADS_AI_FALLBACK_ANALYZE', runId: run.id, epoch: run.flow.epoch, snapshot }, sender2);
    assert.equal(second.ok, true);
    assert.equal(second.cached, true);
    assert.equal(second.plan.videoId, 'e1');
    assert.equal(apiCalls, 1);

    const stats = await h.send({ type: 'ADS_FALLBACK_CACHE_GET' }, options);
    assert.equal(stats.cache.count, 1);

    const cleared = await h.send({ type: 'ADS_FALLBACK_CACHE_CLEAR' }, options);
    assert.equal(cleared.cache.count, 0);
});

test('runtime AI fallback aborts cleanly on stop and rejects stale epochs', async () => {
    let started;
    const inflightStarted = new Promise(resolve => started = resolve);
    const site = { id: 's1', origin: 'https://new-mooc.example', name: '新平台', rules: null };
    const h = harness({
        local: { ads_experimental_sites: [site] },
        fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
            started();
            signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        })
    });
    const sender = { id: 'test-extension', url: 'https://new-mooc.example/unit/101', tab: { id: 7 }, frameId: 0, documentId: 'doc-1' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'TEST_KEY' } }, options);
    const { run } = await h.send({ type: 'CX_AI_START', usePreferences: true }, sender);

    const snapshot = { summary: '[{"id":"e1","tag":"video"}]', ids: ['e1'], structureHash: 'h1' };

    const stale = await h.send({ type: 'ADS_AI_FALLBACK_ANALYZE', runId: run.id, epoch: 99, snapshot }, sender);
    assert.equal(stale.stale, true);

    const pending = h.send({ type: 'ADS_AI_FALLBACK_ANALYZE', runId: run.id, epoch: run.flow.epoch, snapshot }, sender);
    await inflightStarted;
    await h.send({ type: 'CX_AI_STOP' }, sender);
    const aborted = await pending;
    assert.equal(aborted.ok, false);
    assert.match(aborted.error, /停止/);
});

test('zhihuishu auto max speed defaults to false (1x safe default) and can be opted in', async () => {
    const h = harness();
    const initial = await h.send({ type: 'CX_ADS_PREFS_GET' }, options);
    assert.equal(initial.preferences.zhsAutoMaxSpeed, false);
    const saved = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { zhsAutoMaxSpeed: true } }, options);
    assert.equal(saved.preferences.zhsAutoMaxSpeed, true);
});

test('multi-select apply clicks sequentially with settle delay so async state frameworks keep all ABCD choices', async () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const code = fs.readFileSync(path.join(__dirname, '../core/questions.js'), 'utf8');
    const ctx = vm.createContext({ setTimeout });
    const tools = vm.runInContext(code + '\n;ADSQuestionTools;', ctx);

    // Simulate a framework (like Vue/ElementUI) where rapid synchronous clicks within 20ms overwrite previous selections.
    const state = { selected: new Set(), lastClickAt: 0 };
    const makeOption = id => ({
        id,
        row: {
            isConnected: true,
            matches: () => false,
            click() {
                const now = Date.now();
                if (now - state.lastClickAt < 25) state.selected.clear(); // synchronous race!
                state.lastClickAt = now;
                if (state.selected.has(id)) state.selected.delete(id);
                else state.selected.add(id);
            }
        },
        marker: { disabled: false }
    });
    const el = { isConnected: true };
    const adapter = Object.create(tools);
    adapter.read = () => ({
        el,
        type: 'multiple',
        fingerprint: 'fp-abcd',
        options: ['A', 'B', 'C', 'D'].map(makeOption)
    });
    adapter.selected = o => state.selected.has(o.id);

    const q = adapter.read(el);
    await adapter.apply(q, { answers: ['A', 'B', 'C', 'D'] }, '');
    assert.deepEqual([...state.selected].sort(), ['A', 'B', 'C', 'D']);
});

test('AICore extracts prose-wrapped JSON, allows 60s timeout, and auto-downgrades unsupported json_object on HTTP 400', async () => {
    const core = require('../ai-core.js');
    const q = { title: '测试', type: 'single', options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }] };
    const parsed = core.parseAnswer('好的，经过分析答案如下：\n{"answers":["B"],"confidence":0.93,"explanation":"解析"}\n希望有帮助！', q);
    assert.deepEqual(parsed.answers, ['B']);
    assert.equal(core.config({ timeout: 45, model: 'deepseek-chat' }).timeout, 45);

    let calls = 0, formats = [];
    const cfg = core.config({ baseUrl: 'https://api.test/v1', model: 'custom-model', apiKey: 'KEY', jsonMode: true });
    const content = await core.completion(cfg, core.messages(q), {
        structured: true,
        fetchImpl: async (_url, req) => {
            calls++;
            const body = JSON.parse(req.body);
            formats.push(body.response_format);
            if (calls === 1) return new Response('json_object unsupported', { status: 400 });
            return Response.json({ choices: [{ message: { content: '{"answers":["A"],"confidence":0.95}' } }] });
        }
    });
    assert.equal(calls, 2);
    assert.deepEqual(formats, [{ type: 'json_object' }, undefined]);
    assert.deepEqual(core.parseAnswer(content, q).answers, ['A']);
});

test('local answer memory bank caches high-confidence answers and hits without extra API calls', async () => {
    let apiCalls = 0;
    const h = harness({
        fetchImpl: async () => {
            apiCalls++;
            return Response.json({ choices: [{ message: { content: '{"answers":["B"],"confidence":0.96,"explanation":"确定"}' } }] });
        }
    });
    const course = { id: 'test-extension', url: 'https://mooc1.chaoxing.com/work', tab: { id: 7 }, frameId: 0, documentId: 'top-1' };
    const frame = { ...course, frameId: 3, documentId: 'frame-1' };
    const q = { title: '1. 【单选题】地球的自转周期约为？', type: 'single', options: [{ id: 'A', text: '12小时' }, { id: 'B', text: '24小时' }] };

    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'KEY' } }, options);
    await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { answerCache: true, continuous: false } }, options);
    const { run } = await h.send({ type: 'CX_AI_START', usePreferences: true }, course);

    const first = await h.send({ type: 'CX_AI_ANSWER', runId: run.id, question: q }, frame);
    assert.equal(first.ok, true);
    assert.equal(first.cached, undefined);
    assert.equal(apiCalls, 1);

    // Same question with slightly different numbering prefix -> cache hit, 0 new API calls!
    const qVariant = { ...q, title: '2. 地球的自转周期约为？' };
    const second = await h.send({ type: 'CX_AI_ANSWER', runId: run.id, question: qVariant }, frame);
    assert.equal(second.ok, true);
    assert.equal(second.cached, true);
    assert.deepEqual(second.answer.answers, ['B']);
    assert.equal(apiCalls, 1);

    const stats = await h.send({ type: 'ADS_ANSWER_CACHE_GET' }, options);
    assert.equal(stats.cache.count, 1);
    await h.send({ type: 'ADS_ANSWER_CACHE_CLEAR' }, options);
    assert.equal((await h.send({ type: 'ADS_ANSWER_CACHE_GET' }, options)).cache.count, 0);
});

test('Chaoxing DISCOVER upgrades unknown card phase to quiz or media dynamically', async () => {
    const h = harness();
    const course = { id: 'test-extension', url: 'https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=1&clazzid=2', tab: { id: 7 }, frameId: 0, documentId: 'top-1' };
    const frame = { ...course, frameId: 2, documentId: 'sub-1' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'KEY' } }, options);
    let { run } = await h.send({ type: 'CX_AI_START', continuous: true }, course);
    run = (await h.send({ type: 'CX_FLOW_UPDATE', event: 'PLAN', runId: run.id, epoch: run.flow.epoch, revision: run.flow.revision, patch: { phase: 'opening', cards: [{ key: 'c1' }], index: 0 } }, course)).run;
    run = (await h.send({ type: 'CX_FLOW_UPDATE', event: 'PLAN', runId: run.id, epoch: run.flow.epoch, revision: run.flow.revision, patch: { phase: 'unknown' } }, course)).run;
    assert.equal(run.flow.phase, 'unknown');

    const discovered = await h.send({ type: 'CX_FLOW_UPDATE', event: 'DISCOVER', phase: 'quiz', runId: run.id, epoch: run.flow.epoch }, frame);
    assert.equal(discovered.accepted, true);
    assert.equal(discovered.run.flow.phase, 'quiz');
});

test('zhihuishu optional module setting defaults to false, rejects invalid values, and snapshots on start', async () => {
    const h = harness();
    const initial = await h.send({ type: 'CX_ADS_PREFS_GET' }, options);
    assert.equal(initial.preferences.zhsIncludeOptionalModules, false);

    const invalid = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { zhsIncludeOptionalModules: 'yes' } }, options);
    assert.equal(invalid.ok, false);

    const zhsUrl = 'https://ai-smart-course-student-pro.zhihuishu.com/learnPage/42/1/9?catalogActiveTab=personal';
    const zhsSender = { id: 'test-extension', url: zhsUrl, tab: { id: 7 }, frameId: 0, documentId: 'zhs-1' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'KEY' } }, options);

    const defaultRun = (await h.send({ type: 'CX_AI_START', usePreferences: true }, zhsSender)).run;
    assert.equal(defaultRun.zhsIncludeOptionalModules, false);

    const saved = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { zhsIncludeOptionalModules: true } }, options);
    assert.equal(saved.ok, true);
    assert.equal(saved.preferences.zhsIncludeOptionalModules, true);

    const optInRun = (await h.send({ type: 'CX_AI_START', usePreferences: true }, zhsSender)).run;
    assert.equal(optInRun.zhsIncludeOptionalModules, true);
});

test('ZhihuishuFlow.isOptionalNode distinguishes optional modules/progress from required nodes', () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const code = fs.readFileSync(path.join(__dirname, '../platforms/zhihuishu/flow.js'), 'utf8');
    const ctx = vm.createContext({ ADSCatalog: {}, document: {}, location: { href: '' }, Date, setTimeout });
    const flow = vm.runInContext(code + '\n;ZhihuishuFlow;', ctx);

    const makeEl = ({ matches = false, progress = '', title = '', headerText = '' } = {}) => {
        const parent = headerText ? {
            classList: { contains: c => c === 'el-collapse-item' },
            querySelector: sel => sel.includes('el-collapse-item__header') ? { innerText: headerText, textContent: headerText } : null,
            parentElement: null
        } : null;
        return {
            matches: () => matches,
            querySelector: sel => {
                if (sel === '.collapse-info-progress') return progress ? { innerText: progress, textContent: progress } : null;
                if (sel === '.section-item-collapse-title') return title ? { innerText: title, textContent: title } : null;
                return null;
            },
            parentElement: parent
        };
    };

    assert.equal(flow.isOptionalNode(makeEl({ matches: true })), true);
    assert.equal(flow.isOptionalNode(makeEl({ progress: '选学 0/2' })), true);
    assert.equal(flow.isOptionalNode(makeEl({ title: '【选学模块】拓展阅读' })), true);
    assert.equal(flow.isOptionalNode(makeEl({ headerText: '第三章 选修单元' })), true);

    assert.equal(flow.isOptionalNode(makeEl({ progress: '必学 0/2', headerText: '第一章 基础内容' })), false);
    assert.equal(flow.isOptionalNode(makeEl({ progress: '必学 1/2 选学 0/1' })), false);
    assert.equal(flow.isOptionalNode(makeEl({ headerText: '必学与选学混合模块' })), false);
});

test('zhihuishu video speed setting defaults to 0 (keep platform default), validates allowed values, and snapshots on start', async () => {
    const h = harness();
    const initial = await h.send({ type: 'CX_ADS_PREFS_GET' }, options);
    assert.equal(initial.preferences.zhsVideoSpeed, 0);

    const invalid = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { zhsVideoSpeed: 3 } }, options);
    assert.equal(invalid.ok, false);

    const saved = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { zhsVideoSpeed: 1.5 } }, options);
    assert.equal(saved.ok, true);
    assert.equal(saved.preferences.zhsVideoSpeed, 1.5);

    const zhsUrl = 'https://ai-smart-course-student-pro.zhihuishu.com/learnPage/42/1/9?catalogActiveTab=personal';
    const zhsSender = { id: 'test-extension', url: zhsUrl, tab: { id: 7 }, frameId: 0, documentId: 'zhs-1' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'KEY' } }, options);
    const run = (await h.send({ type: 'CX_AI_START', usePreferences: true }, zhsSender)).run;
    assert.equal(run.zhsVideoSpeed, 1.5);
});

test('experimental video speed setting defaults to 1x, validates allowed values, and snapshots on start', async () => {
    const site = { id: 'exp-1', origin: 'https://course.example', name: '实验站', rules: { name: '实验站', selectors: { video: 'video' } } };
    const h = harness({ local: { ads_experimental_sites: [site] } });
    const initial = await h.send({ type: 'CX_ADS_PREFS_GET' }, options);
    assert.equal(initial.preferences.expVideoSpeed, 1);

    const invalid = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { expVideoSpeed: 4 } }, options);
    assert.equal(invalid.ok, false);

    const saved = await h.send({ type: 'CX_ADS_PREFS_SAVE', preferences: { expVideoSpeed: 1.5 } }, options);
    assert.equal(saved.ok, true);
    assert.equal(saved.preferences.expVideoSpeed, 1.5);

    const expSender = { id: 'test-extension', url: 'https://course.example/lesson/1', tab: { id: 7 }, frameId: 0, documentId: 'exp-1' };
    await h.send({ type: 'CX_AI_CONFIG_SAVE', config: { baseUrl: 'https://api.test', model: 'deepseek-flash', apiKey: 'KEY' } }, options);
    const run = (await h.send({ type: 'CX_AI_START', usePreferences: true }, expSender)).run;
    assert.equal(run.expVideoSpeed, 1.5);
});

test('ZhihuishuFlow.selectMaxSpeed keeps default on 0, forces 1x when selected, picks exact target, and falls back safely', async () => {
    const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
    const code = fs.readFileSync(path.join(__dirname, '../platforms/zhihuishu/flow.js'), 'utf8');
    const ctx = vm.createContext({ ADSCatalog: {}, document: {}, location: { href: '' }, Date, setTimeout });
    const flow = vm.runInContext(code + '\n;ZhihuishuFlow;', ctx);
    const logs = [];
    flow.stillActive = async () => true;
    flow.log = async (_run, msg) => logs.push(msg);

    const makeVideo = (rates, initialRate = 1) => {
        const video = { playbackRate: initialRate };
        const tabs = rates.map(rate => ({
            isConnected: true,
            clicked: 0,
            innerText: `X ${rate}`,
            textContent: `X ${rate}`,
            getAttribute: name => name === 'rate' ? String(rate) : null,
            matches: () => false,
            click() { this.clicked++; video.playbackRate = rate; }
        }));
        video.closest = () => ({ querySelectorAll: sel => sel === '.speedBox .speedTab' ? tabs : [] });
        return { video, tabs };
    };

    // 0 (keep platform default): does not click any speed tab even if player is at 1.5x
    const v0 = makeVideo([1, 1.25, 1.5], 1.5);
    await flow.selectMaxSpeed({ zhsAutoMaxSpeed: false, zhsVideoSpeed: 0 }, v0.video);
    assert.equal(v0.video.playbackRate, 1.5);
    assert.equal(v0.tabs.reduce((sum, t) => sum + t.clicked, 0), 0);

    // 1x explicit: actively switches a remembered 1.5x back down to 1x
    const v1 = makeVideo([1, 1.25, 1.5], 1.5);
    await flow.selectMaxSpeed({ zhsAutoMaxSpeed: false, zhsVideoSpeed: 1 }, v1.video);
    assert.equal(v1.video.playbackRate, 1);
    assert.equal(v1.tabs[0].clicked, 1);

    // 1.25x: clicks exact 1.25 tab
    const v2 = makeVideo([1, 1.25, 1.5]);
    await flow.selectMaxSpeed({ zhsAutoMaxSpeed: false, zhsVideoSpeed: 1.25 }, v2.video);
    assert.equal(v2.video.playbackRate, 1.25);
    assert.equal(v2.tabs[1].clicked, 1);

    // 2x when player only offers up to 1.5x: falls back to 1.5x
    const v3 = makeVideo([1, 1.25, 1.5]);
    await flow.selectMaxSpeed({ zhsAutoMaxSpeed: false, zhsVideoSpeed: 2 }, v3.video);
    assert.equal(v3.video.playbackRate, 1.5);
    assert.equal(v3.tabs[2].clicked, 1);
});
