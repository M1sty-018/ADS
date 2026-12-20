const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const harness=require('./helpers/background.cjs'),root=path.join(__dirname,'..');
const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
async function setup(t,{origin,rules,fixture}){
    const site={id:'regression-site',origin,name:'Regression',rules},h=harness({realTimers:true,local:{ads_experimental_sites:[site],cx_ads_preferences:{theme:'dark',autoCollapseSeconds:0}}});
    let registered=[],opened=[],settingsOpened=0;
    h.chrome.scripting={getRegisteredContentScripts:async()=>registered,unregisterContentScripts:async()=>registered=[],registerContentScripts:async list=>registered.push(...list)};
    h.chrome.runtime.openOptionsPage=async()=>settingsOpened++;
    h.chrome.tabs.create=async args=>{opened.push(args);return {id:8};};
    await h.send({type:'CX_ADS_PREFS_GET'},options);
    const browser=await pw.chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());const context=await browser.newContext(),page=await context.newPage(),errors=[],metrics={};
    page.on('pageerror',e=>errors.push(e.message));
    await context.exposeBinding('metric',(_source,key)=>metrics[key]=(metrics[key]||0)+1);
    await context.exposeBinding('navigateLesson',async(_source,id)=>{metrics.next=(metrics.next||0)+1;await h.updated(7,{url:origin+'/study/unit/'+id+'.mooc'});});
    await context.exposeBinding('sendADS',({page:p},m,docId)=>h.send(m,p.url().startsWith('https://extension.test/')?{id:'test-extension',url:p.url().replace('https://extension.test','chrome-extension://test-extension')}:{id:'test-extension',url:p.url(),frameId:0,documentId:docId,tab:{id:7}}));
    await context.addInitScript(()=>{window.listeners=[];window.docId=crypto.randomUUID();window.chrome={runtime:{id:'test-extension',onMessage:{addListener:f=>listeners.push(f)},sendMessage:m=>window.sendADS(m,docId)}};});
    h.chrome.tabs.get=async()=>({id:7,url:page.url()});
    h.chrome.tabs.sendMessage=async(id,m)=>page.evaluate(message=>{let result;for(const f of listeners)f(message,{id:'test-extension'},r=>result=r);return result;},m);
    await context.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.hostname==='extension.test'||u.pathname.startsWith('/ads/')){const f=path.join(root,u.pathname.replace(/^\/ads\//,'').replace(/^\//,''));return route.fulfill({contentType:f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(f)});}
        const html='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/ads/ai-controls.css"><link rel="stylesheet" href="/ads/theme.css"><style>body{background:#fff;font:16px sans-serif}video{width:600px;height:300px}main{max-width:650px}</style>'+fixture(u)+registered[0].js.map(f=>'<script src="/ads/'+f+'"></script>').join('');
        return route.fulfill({contentType:'text/html',body:html});
    });
    return {h,context,page,errors,metrics,opened,settingsOpened:()=>settingsOpened};
}
test('saved rules with no run: failed start cannot lock logs/settings, and themes survive adapter errors',{timeout:60000},async t=>{
    const {h,context,page,errors,opened,settingsOpened}=await setup(t,{origin:'https://course.example',rules:{name:'Test',selectors:{video:'video'}},fixture:()=>'<main><h1>课程</h1><video></video></main>'});
    await page.goto('https://course.example/lesson');await page.locator('#cx-ai-start').waitFor();
    await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.theme==='dark');
    assert.equal(await page.locator('#cx-ai-error').isVisible(),false);
    // Previously this exact state crashed on run.notice before the message was sent.
    await page.locator('#cx-ai-start').click();await page.locator('#cx-ai-error').waitFor();
    assert.match(await page.locator('#cx-ai-error').textContent(),/API|密钥|Key/i);
    await page.waitForFunction(()=>AIRunner.uiPending===null&&!document.querySelector('#cx-ai-start').disabled);
    await page.locator('#cx-ai-logs').click();assert.equal(opened.length,1);assert.match(opened[0].url,/logs\.html\?tabId=7$/);
    await page.locator('#cx-ai-settings').click();assert.equal(settingsOpened(),1);
    const logs=await context.newPage();await logs.goto('https://extension.test/logs.html?tabId=7');await logs.locator('#entries li').waitFor();assert.match(await logs.locator('#entries').textContent(),/API|密钥|Key/i);await logs.close();
    // Utility buttons do not share the start/stop pending lock.
    await page.evaluate(()=>AIRunner.uiPending='starting');await page.locator('#cx-ai-logs').click();assert.equal(opened.length,2);await page.evaluate(()=>AIRunner.uiPending=null);
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{apiKey:'LOCAL_TEST'}},options);
    await page.evaluate(()=>CourseFlow.stage=()=>{throw new Error('模拟状态显示异常');});
    await page.locator('#cx-ai-start').click();await page.waitForFunction(()=>document.querySelector('#cx-ai-controls').dataset.state==='running');
    await page.locator('#cx-ai-settings').click();assert.equal(settingsOpened(),2);
    // Model work may keep AIRunner.tick busy; the independent control poll still updates themes.
    await page.evaluate(()=>AIRunner.busy=true);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:'light'}},options);await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.theme==='light');
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:'dark'}},options);await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.theme==='dark');
    await page.locator('#cx-ai-stop').click();await page.waitForFunction(()=>document.querySelector('#cx-ai-stop').disabled&&AIRunner.uiPending===null);
    assert.equal(h.session.cx_ai_run_7.active,false);assert.deepEqual(errors,[]);
});
test('Guangzhou JWPlayer: preset, stable preview, native playback and catalogue navigation across chapters',{timeout:60000},async t=>{
    const {h,page,errors,metrics}=await setup(t,{origin:'https://mooc.gzhu.edu.cn',rules:null,fixture:u=>{
        const id=u.pathname.match(/(\d+)\.mooc$/)[1];
        return `<div class="inner-header">PRIVATE_ACCOUNT</div><main><h1>广州大学 MOOC 测试课程</h1><ul><li class="sup-item"><a class="nav-text">第四章</a><ul class="sub-nav">${['939611','939612'].map(n=>'<li><a class="sub-nav-text '+(id===n?'current':'')+'" unitid="'+n+'" href="javascript:void(0)">课程 '+n+'</a></li>').join('')}</ul></li><li class="sup-item"><a class="nav-text">第五章</a><ul class="sub-nav" style="display:${id==='939576'?'block':'none'}"><li><a class="sub-nav-text ${id==='939576'?'current':''}" unitid="939576" href="javascript:void(0)">下一章第一节</a></li></ul></li></ul><div id="mediaplayer" class="jwplayer"><span class="jwmain"><span class="jwvideo"><video></video></span><span class="jwcontrols"><span id="elapsed">00:00</span></span></span></div></main><script>
        const video=document.querySelector('video');let ended=false,paused=true;Object.defineProperties(video,{ended:{get:()=>ended},paused:{get:()=>paused}});video.play=()=>{paused=false;metric('play');${id==='939576'?'':'setTimeout(()=>{ended=true;paused=true;},2500);'}return Promise.resolve();};video.pause=()=>paused=true;
        for(const a of document.querySelectorAll('.sub-nav-text'))a.onclick=async()=>{await navigateLesson(a.getAttribute('unitid'));location.href='/study/unit/'+a.getAttribute('unitid')+'.mooc';};
        </script>`;
    }});
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{apiKey:'LOCAL_TEST'}},options);
    await page.goto('https://mooc.gzhu.edu.cn/study/unit/939611.mooc');await page.locator('#cx-ai-start').waitFor();
    const snapshot=await page.evaluate(()=>ADSExperimentalDOM.capture().html);assert(snapshot.includes('<video'));assert(!snapshot.includes('PRIVATE_ACCOUNT'));assert(!snapshot.includes('00:00'));
    await page.evaluate(()=>document.querySelector('#elapsed').textContent='00:15');assert.equal(await page.evaluate(()=>ADSExperimentalDOM.capture().html),snapshot);
    assert.equal(await page.evaluate(()=>ADSGzhu.next().getAttribute('unitid')),'939612');
    // Ambiguous current unit must not trigger catalogue navigation.
    await page.evaluate(()=>document.querySelector('[unitid="939612"]').classList.add('current'));assert.equal(await page.evaluate(()=>ADSGzhu.next()),null);await page.evaluate(()=>document.querySelector('[unitid="939612"]').classList.remove('current'));
    await page.locator('#cx-ai-start').click();
    await page.waitForURL('**/939576.mooc',{timeout:45000});await page.waitForFunction(()=>document.querySelector('#cx-ai-stage')?.textContent==='正在播放视频'&&!document.querySelector('video').paused);
    assert.equal(metrics.next,2);assert.equal(metrics.play,3);assert(h.session.cx_ai_run_7.active);assert.equal(h.session.cx_ai_run_7.flow.phase,'media');
    await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'ads-gzhu-hotfix.png')});
    await page.locator('#cx-ai-stop').click();await page.waitForFunction(()=>document.querySelector('video').paused&&document.querySelector('#cx-ai-stop').disabled);
    assert.deepEqual(errors,[]);
});
