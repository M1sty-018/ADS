const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http');
const {webcrypto}=require('node:crypto');
// Uses the bundled Playwright if no local install is available; never the user's Chrome profile.
let playwright;try{playwright=require('playwright');}catch{playwright=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const root=path.join(__dirname,'..'),fixture=require('./flow-fixture.cjs');
test('real browser: AI submission, confirmation, next chapter, video end, next quiz; guarded failure paths', {timeout:650000},async t=>{
    let dispatch,updated,queue;let local={},session={},metrics={},scenario='normal';const opened=[];
    const area=data=>({get:async keys=>Object.fromEntries((keys==null?Object.keys(data):Array.isArray(keys)?keys:[keys]).filter(k=>k in data).map(k=>[k,structuredClone(data[k])])),set:async x=>Object.assign(data,structuredClone(x)),remove:async k=>{delete data[k];},setAccessLevel:async()=>{}});
    const chrome={runtime:{id:'test-extension',getURL:p=>'chrome-extension://test-extension/'+p,openOptionsPage:async()=>opened.push('options.html'),onMessage:{addListener:f=>dispatch=f}},storage:{local:area(local),session:area(session)},permissions:{contains:async()=>true},tabs:{create:async args=>opened.push(args.url),update:async()=>{},sendMessage:async()=>{},onRemoved:{addListener(){}},onUpdated:{addListener:f=>updated=f}}};
    const ctx=vm.createContext({chrome,URL,AbortController,setTimeout,clearTimeout,crypto:webcrypto,fetch});
    ctx.importScripts=p=>vm.runInContext(fs.readFileSync(path.join(root,p),'utf8'),ctx);ctx.importScripts('background.js');
    const send=(message,sender)=>new Promise(r=>dispatch(message,sender,r));
    const server=http.createServer(async(req,res)=>{
        try{
            const u=new URL(req.url,'http://localhost');
            if(u.pathname==='/utility-bridge'){
                let data='';for await(const c of req)data+=c;const {message,pageType}=JSON.parse(data);
                const result=await send(message,{id:'test-extension',url:'chrome-extension://test-extension/'+(pageType==='options'?'options.html':'logs.html?tabId=7')});
                res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result));
            }
            if(u.pathname==='/bridge'){
                let data='';for await(const c of req)data+=c;const {message,frame,chapter,documentId}=JSON.parse(data);
                const url=`https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=42&clazzid=9&chapterId=${chapter}`;
                let result;
                if(message.type==='TEST_NAV'){updated(7,{status:'loading',url:url.replace('chapterId='+chapter,'chapterId='+message.nextChapter)});await vm.runInContext('stateQueue',ctx);result={ok:true};}
                else if(message.type==='TEST_FRAME_LOADING'){updated(7,{status:'loading'});await vm.runInContext('stateQueue',ctx);result={ok:true};}
                else result=await send(message,{id:'test-extension',url,tab:{id:7},frameId:frame,documentId});
                res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result));
            }
            if(u.pathname==='/metric'){const name=u.searchParams.get('name');metrics[name]=(metrics[name]||0)+1;return res.end('ok');}
            if(u.pathname==='/v1/chat/completions'){
                let data='';for await(const c of req)data+=c;metrics.api=(metrics.api||0)+1;
                if(data.includes('image_url'))metrics.vision=(metrics.vision||0)+1;
                if(scenario==='video-popup-stop')await new Promise(resolve=>setTimeout(resolve,6000));
                if(scenario==='api-empty'||scenario==='video-popup-empty'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({choices:[{message:{content:''}}]}));}
                res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({answers:data.includes('multiple')?['A','B']:['B'],confidence:scenario.startsWith('low')||scenario==='video-popup-low'?0.2:0.99,explanation:'模拟答案'})}}]}));
            }
            if(u.pathname==='/flow'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fixture(u));}
            if(u.pathname==='/test-report'){let data='';for await(const c of req)data+=c;fs.writeFileSync(path.join(__dirname,'browser-test-report.json'),data);return res.end('ok');}
            const file=path.resolve(root,'.'+u.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
            res.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');res.end(fs.readFileSync(file));
        }catch(e){res.writeHead(500);res.end(e.message);}
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
    const browser=await playwright.chromium.launch({channel:'chrome',headless:true});
    t.after(async()=>{await browser.close();await new Promise(r=>server.close(r));});
    const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    chrome.tabs.sendMessage=async(id,message,options)=>{
        if(message.type!=='CX_AI_VALIDATE_SUBMISSION')return;
        assert.equal(options.frameId,30);
        const quiz=page.frames().find(f=>new URL(f.url()).searchParams.get('kind')==='quiz');
        if(!quiz)return {ready:false};
        return quiz.evaluate(m=>{let result;listeners.forEach(f=>f(m,{},r=>result=r));return result;},message);
    };
    const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
    await send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:origin+'/v1',apiKey:'local-test-only',model:'mock',vision:true}},options);
    async function start(name,chapter=1,prefs={}){await send({type:'CX_ADS_PREFS_SAVE',preferences:{autoSelect:true,continuous:true,autoCollapseSeconds:0,pageWaitSeconds:5,lowConfidenceSeconds:name.includes('timeout')?5:30,lowConfidenceDefault:name==='low-timeout-no'?'no':'yes',...prefs}},options);scenario=name;metrics={};delete session.cx_ai_run_7;await page.goto(origin+'/flow?scenario='+name+'&chapter='+chapter);await page.locator('#cx-ai-start').click();await wait(()=>!!session.cx_ai_run_7,5000);}
    async function wait(fn,timeout=60000){const until=Date.now()+timeout;while(Date.now()<until){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw new Error('Timeout: '+JSON.stringify({metrics,run:session.cx_ai_run_7,errors}));}
    const caseTest=(name,fn)=>t.test(name,{skip:!!process.env.CX_FLOW_ONLY&&!process.env.CX_FLOW_ONLY.split('|').some(part=>name.includes(part))},fn);
    await caseTest('two quizzes with full top-page navigation and a video between them',async()=>{
        await start('normal');assert.equal(await page.locator('#btn-load,#btn-run,#col-select,#file-upload').count(),0);
        await wait(()=>metrics.confirm===2&&session.cx_ai_run_7?.active===false,80000);
        assert.deepEqual(metrics,{api:2,submit:2,confirm:2,next:1,play:1});
        assert(session.cx_ai_run_7.logs.some(x=>x.includes('末尾')));assert.equal(errors.length,0,errors.join('\n'));
        await page.screenshot({path:path.join(__dirname,'flow-preview.png'),fullPage:true});
    });
    await caseTest('low confidence: explicit yes continues without restarting or calling the API again',async()=>{
        await start('low');await page.locator('#cx-review-yes').waitFor({state:'visible'});
        assert(session.cx_ai_run_7.active);assert.equal(metrics.submit,undefined);assert.equal(metrics.api,1);
        await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'ads-low-confidence.png')});
        await page.locator('#cx-review-yes').click();await wait(()=>!session.cx_ai_run_7.active);
        assert.equal(metrics.submit,1);assert.equal(metrics.confirm,1);assert.equal(metrics.api,1);
    });
    await caseTest('low confidence: timeout yes adopts the answer and finishes the part',async()=>{
        await start('low-timeout-yes');await wait(()=>!session.cx_ai_run_7?.active&&metrics.submit===1);
        assert.equal(metrics.api,1);assert.equal(metrics.confirm,1);assert(session.cx_ai_run_7.logs.some(x=>x.includes('默认选择“是”')));
    });
    await caseTest('low confidence: explicit no waits for a complete manual selection',async()=>{
        await start('low');await page.locator('#cx-review-no').waitFor({state:'visible'});await page.locator('#cx-review-no').click();
        await page.locator('#cx-review-done').waitFor({state:'visible'});await page.locator('#cx-review-done').click();
        await wait(()=>session.cx_ai_run_7.review?.notice?.includes('尚未检测'));
        assert(session.cx_ai_run_7.active);assert.equal(metrics.submit,undefined);
        const quiz=page.frames().find(f=>new URL(f.url()).searchParams.get('kind')==='quiz');await quiz.locator('[data="A"]').click();
        await page.locator('#cx-review-done').click();await wait(()=>!session.cx_ai_run_7.active);
        assert.equal(metrics.api,1);assert.equal(metrics.submit,1);assert(session.cx_ai_run_7.logs.some(x=>x.includes('已采用人工选择 A')));
    });
    await caseTest('low confidence: timeout no waits in place and resumes after manual confirmation',async()=>{
        await start('low-timeout-no');await wait(()=>session.cx_ai_run_7.review?.decision==='manual');
        assert(session.cx_ai_run_7.active);assert.equal(metrics.submit,undefined);
        const quiz=page.frames().find(f=>new URL(f.url()).searchParams.get('kind')==='quiz');await quiz.locator('[data="B"]').click();
        await page.locator('#cx-review-done').click();await wait(()=>!session.cx_ai_run_7.active);
        assert.equal(metrics.api,1);assert.equal(metrics.submit,1);assert(session.cx_ai_run_7.logs.some(x=>x.includes('默认选择“否”')));
    });
    await caseTest('low confidence: stop cancels the pending timeout and ignores late approval',async()=>{
        await start('low-timeout-yes');await wait(()=>!!session.cx_ai_run_7.review);const old=structuredClone(session.cx_ai_run_7);
        await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
        await new Promise(r=>setTimeout(r,6000));assert.equal(metrics.submit,undefined);assert.equal(session.cx_ai_run_7.active,false);
        const result=await send({type:'CX_AI_REVIEW_DECIDE',runId:old.id,epoch:old.flow.epoch,reviewId:old.review.id,choice:'yes'},{id:'test-extension',url:old.scope,tab:{id:7},frameId:0});assert.equal(result.accepted,false);
    });
    await caseTest('captcha is never confirmed; recovery leaves the blocked page without ending the run',async()=>{
        await start('captcha');await wait(()=>session.cx_ai_run_7.flow.phase==='recovering');assert(session.cx_ai_run_7.active);
        await wait(()=>metrics.next===1&&metrics.play===1);assert.equal(metrics.submit,1);assert.equal(metrics.confirm,undefined);assert.equal(metrics['captcha-confirm'],undefined);assert.equal(session.cx_ai_run_7.skipped,1);
        await page.locator('#cx-ai-stop').click();
    });
    await caseTest('confirmation without a result does not navigate; stop cancels the flow',async()=>{
        await start('no-result');await wait(()=>metrics.confirm===1);await new Promise(r=>setTimeout(r,2300));
        assert.equal(session.cx_ai_run_7.flow.phase,'result');assert.equal(metrics.next,undefined);assert.equal(metrics.confirm,1);
        await page.locator('#cx-ai-stop').click();await wait(()=>session.cx_ai_run_7.active===false);
        await new Promise(r=>setTimeout(r,1600));assert.equal(metrics.next,undefined);
    });
    await caseTest('stop during video ignores a late ended event and does not open the quiz',async()=>{
        await start('stop-video',2);await wait(()=>metrics.play===1);
        assert.equal(await page.locator('#cx-ai-start').isDisabled(),true);assert.equal(await page.locator('#cx-ai-stop').isEnabled(),true);
        await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'controls-running.png')});
        await page.locator('#cx-ai-stop').click();await wait(()=>session.cx_ai_run_7.active===false);
        await new Promise(r=>setTimeout(r,7000));assert.equal(metrics.api,undefined);assert.equal(metrics.submit,undefined);
        assert.equal(await page.locator('#dct1').getAttribute('class'),'active');
        assert.equal(await page.locator('#cx-ai-start').isEnabled(),true);assert.equal(await page.locator('#cx-ai-stop').isDisabled(),true);
        await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'controls-idle.png')});
    });
    await caseTest('top-level workPop confirmation validates the quiz frame and submits once',async()=>{
        await start('top-confirm');await wait(()=>session.cx_ai_run_7?.active===false);
        assert.equal(metrics.api,1);assert.equal(metrics.submit,1);assert.equal(metrics['top-confirm'],1);assert.equal(metrics.confirm,undefined);
        assert(session.cx_ai_run_7.logs.some(x=>x.includes('页面已显示测验完成')));
    });
    await caseTest('second popup after inline confirmation is handled at the top level',async()=>{
        await start('double-confirm');await wait(()=>session.cx_ai_run_7?.active===false);
        assert.equal(metrics.submit,1);assert.equal(metrics.confirm,1);assert.equal(metrics['top-confirm'],1);
        assert(session.cx_ai_run_7.logs.some(x=>x.includes('末尾')));
    });
    await caseTest('traditional Chinese: both confirmation dialogs submit once and finish',async()=>{
        await start('double-confirm-traditional');await wait(()=>session.cx_ai_run_7?.finished);
        assert.equal(metrics.submit,1);assert.equal(metrics.confirm,1);assert.equal(metrics['top-confirm'],1);assert.equal(session.cx_ai_run_7.skipped,undefined);
    });
    await caseTest('traditional Chinese: unfinished-question warning is not accepted',async()=>{
        await start('unsafe-popup-traditional');await wait(()=>session.cx_ai_run_7?.finished);
        assert.equal(metrics.submit,1);assert.equal(metrics['top-confirm'],undefined);assert.equal(metrics.confirm,undefined);
    });
    await caseTest('vision disabled holds the encoded question and saving vision resumes without restarting',async()=>{
        await send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:origin+'/v1',model:'mock',vision:false}},options);
        await start('vision-disabled',2);await wait(()=>!!session.cx_ai_run_7?.inputRequired);
        const runId=session.cx_ai_run_7.id,epoch=session.cx_ai_run_7.flow.epoch;
        session.cx_ai_run_7.flow.since=Date.now()-400000;
        await page.waitForTimeout(6000);assert.equal(metrics.api,undefined);assert.equal(metrics.submit,undefined);assert.equal(metrics.next,undefined);
        assert(session.cx_ai_run_7.active);assert.equal(session.cx_ai_run_7.flow.phase,'quiz');assert.equal(session.cx_ai_run_7.logs.filter(l=>l.startsWith('等待视觉配置')).length,1);
        assert.equal(await page.locator('#cx-ai-stage').textContent(),'等待开启视觉输入');
        const saved=await send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:origin+'/v1',model:'mock',vision:true}},options);
        assert.equal(saved.resumed,1);assert.equal(session.cx_ai_run_7.id,runId);assert.equal(session.cx_ai_run_7.flow.epoch,epoch);
        await wait(()=>session.cx_ai_run_7.finished);assert.equal(metrics.vision,1);assert.equal(metrics.api,1);assert.equal(metrics.confirm,1);assert.equal(session.cx_ai_run_7.skipped,undefined);
    });
    await caseTest('starting on a completed review skips old question HTML without API or human-review pause',async()=>{
        await start('completed-start');await wait(()=>metrics.next===1&&metrics.play===1);
        assert.equal(metrics.api,undefined);assert.equal(metrics.submit,undefined);
        assert(session.cx_ai_run_7.logs.some(x=>x.includes('本测验已完成，直接继续下一步')));
        await page.locator('#cx-ai-stop').click();await wait(()=>session.cx_ai_run_7.active===false);
    });
    await caseTest('a top popup about unfinished questions is not automatically confirmed',async()=>{
        await start('unsafe-popup');await wait(()=>session.cx_ai_run_7?.active===false);
        assert.equal(metrics.submit,1);assert.equal(metrics['top-confirm'],undefined);assert.equal(metrics.next,undefined);
    });
    await caseTest('ADS navigation, settings, dedicated live logs and animated border',async()=>{
        await start('no-result');await wait(()=>metrics.confirm===1);
        assert.deepEqual(await page.locator('#cx-tabs button').allTextContents(),['ADS','刷课工具']);
        assert.equal(await page.locator('#cx-ai-status,#cx-ai-auto,#cx-ai-continuous,#tab-scrape').count(),0);
        assert.equal(await page.locator('.cx-log-line').count(),2);assert.notEqual(await page.locator('#cx-log-previous').evaluate(el=>getComputedStyle(el).filter),'none');
        assert((await page.locator('#cx-ai-start').boundingBox()).y<(await page.locator('#cx-ai-settings').boundingBox()).y);
        assert.equal(await page.locator('#cx-dashboard').getAttribute('data-ads-running'),'true');
        const edge=()=>page.locator('#cx-dashboard').evaluate(el=>getComputedStyle(el,'::after').animationName);
        assert.equal(await edge(),'cx-edge-flow');
        await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await edge(),'none');await page.emulateMedia({reducedMotion:'no-preference'});
        const capture=async name=>{await page.waitForTimeout(800);const b=await page.locator('#cx-dashboard').boundingBox();await page.screenshot({path:path.join(__dirname,name),clip:{x:b.x-9,y:Math.max(0,b.y-9),width:b.width+18,height:b.height+18}});};
        await capture('ads-running.png');
        const expanded=await page.locator('#cx-dashboard').boundingBox();
        await page.locator('#btn-collapse').click();await page.locator('#cx-compact-status').waitFor({state:'visible'});
        await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.resizing==='false');
        const compact=await page.locator('#cx-dashboard').boundingBox(),brand=await page.locator('.cx-brand').boundingBox();
        assert(compact.width<expanded.width&&compact.height<expanded.height);assert(Math.abs(brand.x+brand.width/2-compact.x-compact.width/2)<1);
        assert.equal(await page.locator('#cx-compact-stage').innerText(),await page.locator('#cx-ai-stage').textContent());assert(session.cx_ai_run_7.active);
        await capture('ads-collapsed.png');
        for(const selector of ['#btn-collapse','.cx-dashboard-footer'])assert.equal(await page.locator(selector).isVisible(),false);
        await page.locator('#cx-compact-stage').click();await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.resizing==='false');assert.equal((await page.locator('#cx-dashboard').boundingBox()).width,expanded.width);
        await page.locator('#tab-learn').click();await page.locator('#panel-scrape').waitFor({state:'visible'});assert(session.cx_ai_run_7.active);
        await capture('ads-tools.png');await page.locator('#tab-answer').click();
        await page.locator('#cx-ai-settings').click();await wait(()=>opened.includes('options.html'));assert(session.cx_ai_run_7.active);
        async function utility(type){const p=await browser.newPage();await p.addInitScript(pageType=>{window.chrome={runtime:{sendMessage:message=>fetch('/utility-bridge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,pageType})}).then(r=>r.json())},permissions:{request:async()=>true}};},type);await p.goto(origin+'/'+type+'.html'+(type==='logs'?'?tabId=7':''));return p;}
        const settingsPage=await utility('options');assert.equal(await settingsPage.locator('h1').innerText(),'AI Driven Studying');
        settingsPage.on('pageerror',e=>errors.push(e.message));
        await settingsPage.waitForFunction(()=>document.querySelector('#status').textContent.includes('已保存密钥'));
        assert.equal(await settingsPage.locator('#tab-api').getAttribute('aria-selected'),'true');
        assert.equal(await settingsPage.locator('#thinking').isVisible(),false);assert.equal(await settingsPage.locator('#prompt').isVisible(),false);
        assert.deepEqual(await settingsPage.locator('input:visible,select:visible,textarea:visible').evaluateAll(els=>els.map(el=>el.id)),['preset','apiKey','vision']);
        await settingsPage.screenshot({path:path.join(__dirname,'ads-settings.png'),fullPage:true});
        await settingsPage.locator('#apiAdvanced summary').click();assert(await settingsPage.locator('#thinking').isVisible());assert(await settingsPage.locator('#prompt').isVisible());
        assert.equal(await settingsPage.locator('#minConfidence').isVisible(),false);
        await settingsPage.screenshot({path:path.join(__dirname,'ads-advanced.png'),fullPage:true});
        await settingsPage.locator('#tab-confidence').click();
        await settingsPage.locator('#minConfidence').fill('0.75');await settingsPage.locator('#lowConfidenceSeconds').fill('45');await settingsPage.locator('#lowConfidenceDefault').selectOption('no');
        await settingsPage.locator('#saveConfidence').click();await wait(()=>local.cx_ads_preferences?.minConfidence===0.75);
        assert(session.cx_ai_run_7.active);assert.equal(session.cx_ai_run_7.minConfidence,0.8);assert.equal(local.cx_ai_private_config.apiKey,'local-test-only');
        await settingsPage.screenshot({path:path.join(__dirname,'ads-confidence.png'),fullPage:true});
        await settingsPage.locator('#tab-run').click();
        assert.deepEqual(await settingsPage.locator('#autoCollapseSeconds option').allTextContents(),['不折叠','5 秒','20 秒','1 分钟','3 分钟','5 分钟']);
        await settingsPage.locator('#autoCollapseSeconds').selectOption('20');await settingsPage.locator('#pageWaitSeconds').selectOption('30');
        await settingsPage.locator('#adsAutoSelect').uncheck();await settingsPage.locator('#savePreferences').click();
        await wait(()=>local.cx_ads_preferences?.autoSelect===false);assert.equal(local.cx_ads_preferences.continuous,false);assert(session.cx_ai_run_7.active);
        assert.equal(local.cx_ads_preferences.minConfidence,0.75);assert.equal(local.cx_ads_preferences.lowConfidenceDefault,'no');
        assert.equal(local.cx_ads_preferences.autoCollapseSeconds,20);assert.equal(local.cx_ads_preferences.pageWaitSeconds,30);
        await settingsPage.screenshot({path:path.join(__dirname,'ads-run-settings.png'),fullPage:true});
        await settingsPage.reload();await settingsPage.locator('#tab-confidence').click();await settingsPage.waitForFunction(()=>document.querySelector('#minConfidence').value==='0.75');
        assert.equal(await settingsPage.locator('#lowConfidenceSeconds').inputValue(),'45');assert.equal(await settingsPage.locator('#lowConfidenceDefault').inputValue(),'no');
        await page.locator('#cx-ai-logs').click();await wait(()=>opened.some(x=>x.endsWith('logs.html?tabId=7')));
        const logsPage=await utility('logs');await logsPage.locator('#entries li').first().waitFor();
        await send({type:'CX_AI_LOG',runId:session.cx_ai_run_7.id,text:'动态日志验证 <script>文本</script>'},{id:'test-extension',url:session.cx_ai_run_7.scope,frameId:0,tab:{id:7}});
        await logsPage.getByText('动态日志验证 <script>文本</script>',{exact:true}).waitFor();assert.equal(await logsPage.locator('#entries script').count(),0);
        await logsPage.screenshot({path:path.join(__dirname,'ads-logs.png'),fullPage:true});
        await page.locator('#cx-ai-stop').click();await wait(()=>session.cx_ai_run_7.active===false);await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.adsRunning==='false');await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#cx-dashboard'),'::after').opacity)===0);await capture('ads-idle.png');
        await page.locator('#btn-collapse').click();await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.resizing==='false');assert.equal(await page.locator('#cx-compact-stage').innerText(),'已停止');
        await page.locator('#cx-dashboard').press('Enter');await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.resizing==='false');
        await page.locator('#cx-ai-start').click();await wait(()=>session.cx_ai_run_7.active===true);assert(!session.cx_ai_run_7.continuous&&!session.cx_ai_run_7.autoSelect);
        assert.equal(session.cx_ai_run_7.minConfidence,0.75);assert.equal(session.cx_ai_run_7.lowConfidenceDefault,'no');
        await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
        await settingsPage.locator('#tab-api').click();await settingsPage.locator('#preset').selectOption('deepseek');await settingsPage.locator('#preset').selectOption('custom');
        assert(await settingsPage.locator('#baseUrl').isVisible());
        await settingsPage.locator('#baseUrl').fill(origin+'/v1');await settingsPage.locator('#model').fill('mock');await settingsPage.locator('#vision').check();
        await settingsPage.locator('#save').click();await settingsPage.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已保存。'));
        assert.equal(local.cx_ai_private_config.apiKey,'local-test-only');assert.equal(local.cx_ads_preferences.minConfidence,0.75);
        await settingsPage.locator('#prompt').fill('本机测试');await settingsPage.locator('#chat').click();await settingsPage.waitForFunction(()=>document.querySelector('#reply').textContent.includes('模拟答案'));
        await settingsPage.locator('#tab-run').click();
        await settingsPage.locator('#adsContinuous').check();await settingsPage.locator('#savePreferences').click();await wait(()=>local.cx_ads_preferences?.continuous===true);
        await page.locator('#tab-learn').click();await page.locator('#btn-scrape-toggle').click();await wait(()=>local.cx_scraping_run===true);assert(local.cx_is_scraping);assert(!local.cx_learn_run);
        await page.locator('#btn-scrape-toggle').click();await wait(()=>local.cx_scraping_run===false);
        await settingsPage.close();await logsPage.close();assert.equal(errors.length,0,errors.join('\n'));
    });
    await caseTest('collapse motion, hover preview, manual rearming, never-collapse and timer cancellation',async()=>{
        await start('no-result',1,{autoCollapseSeconds:5});
        const compact=()=>page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.collapsed==='true'&&document.querySelector('#cx-dashboard').dataset.resizing==='false');
        const expanded=()=>page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.collapsed==='false'&&document.querySelector('#cx-dashboard').dataset.resizing==='false');
        await compact();assert(await page.locator('#cx-expand-hint').isVisible());
        const hint=await page.locator('#cx-expand-hint').evaluate(el=>({opacity:Number(getComputedStyle(el).opacity),align:getComputedStyle(el).textAlign}));assert(hint.opacity>0&&hint.opacity<1);assert.equal(hint.align,'center');
        await page.mouse.move(20,650);const box=await page.locator('#cx-dashboard').boundingBox();
        await page.mouse.move(box.x+box.width/2,box.y+30);await expanded();
        await page.waitForTimeout(5500);assert.equal(await page.locator('#cx-dashboard').getAttribute('data-collapsed'),'false');
        await page.mouse.move(20,650);await compact();
        await page.locator('#cx-dashboard').press('Enter');await expanded();await compact();
        // A click inside a hover preview keeps it open until the configured delay.
        await page.mouse.move(box.x+box.width/2,box.y+30);await expanded();
        await page.locator('#cx-ai-stage').click();await page.mouse.move(20,650);await page.waitForTimeout(700);
        assert.equal(await page.locator('#cx-dashboard').getAttribute('data-collapsed'),'false');await compact();
        await page.locator('#cx-dashboard').press('Enter');await expanded();await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
        await page.mouse.move(20,650);await page.waitForTimeout(5500);assert.equal(await page.locator('#cx-dashboard').getAttribute('data-collapsed'),'false');
        const motion=await page.evaluate(()=>{
            const root=document.querySelector('#cx-dashboard'),brand=root.querySelector('.cx-brand'),stage=root.querySelector('#cx-ai-stage');
            const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
            const before={brand:rect(brand),stage:rect(stage)};UI.toggleCollapse(root);
            const freeze=ms=>{for(const el of [root,UI.collapseMotion.brand,UI.collapseMotion.stage])for(const a of el.getAnimations()){a.pause();a.currentTime=ms;}};
            freeze(0);const first={brand:rect(UI.collapseMotion.brand),stage:rect(UI.collapseMotion.stage)};
            freeze(220);const mid={brand:rect(UI.collapseMotion.brand),stage:rect(UI.collapseMotion.stage)};
            UI.toggleCollapse(root);freeze(0);const reversed={brand:rect(UI.collapseMotion.brand),stage:rect(UI.collapseMotion.stage)};
            UI.collapseMotion.finish();return {before,first,mid,reversed,spacing:getComputedStyle(brand).letterSpacing,clones:root.querySelectorAll('.cx-morph-brand,.cx-morph-status').length};
        });
        for(const key of ['brand','stage']){assert(Math.abs(motion.before[key].x-motion.first[key].x)<2,JSON.stringify(motion));assert(Math.abs(motion.before[key].y-motion.first[key].y)<2,JSON.stringify(motion));assert(Math.abs(motion.mid[key].x-motion.reversed[key].x)<2,JSON.stringify(motion));assert(Math.abs(motion.mid[key].y-motion.reversed[key].y)<2,JSON.stringify(motion));}
        assert(Math.abs(motion.mid.brand.x-motion.first.brand.x)>5);assert.equal(motion.clones,0);assert(parseFloat(motion.spacing)<1);
        await start('no-result',1,{autoCollapseSeconds:0});await page.waitForTimeout(6500);assert.notEqual(await page.locator('#cx-dashboard').getAttribute('data-collapsed'),'true');
        await page.locator('#cx-ai-stop').click();assert.equal(errors.length,0,errors.join('\n'));
    });
    await caseTest('optional video and no-quiz pages continue without playback, API or manual restart',async()=>{
        await start('empty-tasks');await wait(()=>session.cx_ai_run_7?.finished===true);
        assert.equal(metrics.play,undefined);assert.equal(metrics.api,undefined);assert.equal(metrics.submit,undefined);assert.equal(session.cx_ai_run_7.skipped,undefined);
    });
    await caseTest('unknown card waits then opens the next quiz; late media cannot resume the skipped card',async()=>{
        await start('unknown-card');await wait(()=>session.cx_ai_run_7.flow.phase==='recovering');assert(session.cx_ai_run_7.active);
        await wait(()=>session.cx_ai_run_7.finished===true);assert.equal(metrics.play,undefined);assert.equal(metrics.api,1);assert.equal(metrics.confirm,1);assert.equal(session.cx_ai_run_7.skipped,1);
    });
    await caseTest('empty API response stops automation without selecting, submitting or changing chapter',async()=>{
        await start('api-empty');await wait(()=>session.cx_ai_run_7.active===false);
        assert.equal(metrics.api,1);assert.equal(metrics.submit,undefined);assert.equal(metrics.next,undefined);assert(session.cx_ai_run_7.logs.some(x=>x.includes('API 未能返回有效答案')));
    });
    await caseTest('one start completes three full parts through delayed nested frames, loading notifications and replacement result frames',async()=>{
        await start('full-course');await wait(()=>metrics.submit===3&&session.cx_ai_run_7?.active===false,110000);
        assert.deepEqual(metrics,{play:3,api:3,submit:3,confirm:3,next:2});
        assert(session.cx_ai_run_7.logs.some(x=>x.includes('末尾')));assert.equal(errors.length,0,errors.join('\n'));
    });
    await caseTest('question parsing and answer runner checks',async()=>{
        await page.goto(origin+'/tests/fixtures/quiz.html');
        await page.waitForFunction(()=>document.querySelector('#summary')?.textContent.includes('项浏览器测试通过'));
        const text=await page.locator('#summary').innerText();assert.equal(text,'18/18 项浏览器测试通过');
    });
    await caseTest('video popup: single/multiple/judge submit once, continue playback, then chapter quiz',async()=>{
        await start('video-popup',2);await wait(()=>session.cx_ai_run_7?.finished,85000);
        assert.equal(metrics.popup,3);assert.equal(metrics.popupSubmit,3);assert.equal(metrics.popupContinue,3);assert.equal(metrics.play,4);
        assert.equal(metrics.api,4);assert.equal(metrics.submit,1);assert.equal(metrics.confirm,1);assert.equal(session.cx_ai_run_7.skipped,undefined);
    });
    await caseTest('traditional Chinese: video popup submits and confirms continue before the chapter quiz',async()=>{
        await start('video-popup-traditional',2);await wait(()=>session.cx_ai_run_7?.finished,85000);
        assert.equal(metrics.popup,3);assert.equal(metrics.popupSubmit,3);assert.equal(metrics.popupContinue,3);assert.equal(metrics.play,4);
        assert.equal(metrics.api,4);assert.equal(metrics.confirm,1);assert.equal(session.cx_ai_run_7.skipped,undefined);
    });
    await caseTest('video popup: low confidence stays in media and resumes after timeout approval',async()=>{
        await start('video-popup-low',2,{lowConfidenceSeconds:5});await wait(()=>!!session.cx_ai_run_7?.review);
        assert.equal(session.cx_ai_run_7.flow.phase,'media');assert.equal(metrics.popupSubmit,undefined);assert.equal(metrics.play,1);
        await wait(()=>metrics.popupContinue===1);assert(session.cx_ai_run_7.active);assert(session.cx_ai_run_7.logs.some(s=>s.includes('默认选择')));
        await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
    });
    await caseTest('video popup: rejected answer waits for manual adjustment without repeated submission',async()=>{
        await start('video-popup-wrong',2);await wait(()=>session.cx_ai_run_7?.review?.decision==='manual');
        await page.waitForTimeout(2500);assert.equal(metrics.popupSubmit,1);assert.equal(metrics.play,1);assert(session.cx_ai_run_7.active);
        await page.locator('#cx-review-done').click();await wait(()=>metrics.popupContinue===1);assert.equal(metrics.popupSubmit,2);assert.equal(metrics.api,1);
        await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
    });
    await caseTest('video popup: stop ignores late API result and API-empty stops without clicking',async()=>{
        await start('video-popup-stop',2);await wait(()=>metrics.api===1);await page.locator('#cx-ai-stop').click();await wait(()=>!session.cx_ai_run_7.active);
        await page.waitForTimeout(6500);assert.equal(metrics.popupSubmit,undefined);assert.equal(metrics.play,1);assert.equal(metrics.submit,undefined);
        await start('video-popup-empty',2);await wait(()=>session.cx_ai_run_7?.active===false);
        assert.equal(metrics.popupSubmit,undefined);assert.equal(metrics.play,1);assert(session.cx_ai_run_7.logs.some(x=>x.includes('API 未能返回有效答案')));
    });
});
