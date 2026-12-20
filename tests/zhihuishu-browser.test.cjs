const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const harness=require('./helpers/background.cjs'),fixture=require('./zhihuishu-fixture.cjs'),root=path.join(__dirname,'..');
test('智慧树浏览器：资源、跨域逐题练习、双确认、返回及连续知识点',{timeout:300000},async t=>{
    const browser=await pw.chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
    const caseTest=(name,fn)=>t.test(name,{skip:!!process.env.ADS_ZHS_ONLY&&!process.env.ADS_ZHS_ONLY.split('|').some(part=>name.includes(part))},fn);
    async function setup(scenario,start=fixture.home){
        const metrics={},errors=[],context=await browser.newContext(),tabs=new Map();let scenarioActive=true;
        const metric=name=>metrics[name]=(metrics[name]||0)+1;
        const h=harness({realTimers:true,fetchImpl:async(_url,req)=>{
            metric('api');const body=JSON.parse(req.body),multiple=JSON.stringify(body.messages).includes('multiple');
            return Response.json({choices:[{message:{content:scenario==='api-empty'?'':JSON.stringify({answers:multiple?['A','B']:['B'],confidence:scenario==='low'?.2:.99,explanation:'本地模拟'})}}]});
        }});
        const page=await context.newPage();tabs.set(7,page);
        h.chrome.tabs.get=async id=>({id,url:tabs.get(id)?.url()});
        h.chrome.tabs.update=async(id,change)=>{if(change.url)await tabs.get(id).goto(change.url);};
        h.chrome.tabs.remove=async id=>{metric('closedChild');await tabs.get(id)?.close();};
        h.chrome.tabs.sendMessage=async(id,message)=>{if(!tabs.get(id)?.isClosed())await tabs.get(id).evaluate(m=>{for(const fn of listeners)fn(m,{},()=>{});},message).catch(()=>{});};
        await context.exposeBinding('adsMetric',(_source,name)=>metric(name));
        await context.exposeBinding('adsCompleted',async()=>{
            // The next real navigation returns to the study origin; platform completion is simulated there.
            await context.addInitScript(()=>{if(location.hostname==='ai-smart-course-student-pro.zhihuishu.com')sessionStorage.setItem('score','100');});
        });
        await context.exposeBinding('adsTestSend',async({page:p},m,documentId)=>h.send(m,{id:'test-extension',url:p.url(),frameId:0,tab:{id:7},documentId}));
        await context.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if(url.pathname.startsWith('/extension/')){
                const file=path.resolve(root,url.pathname.slice(11));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
                return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(file)});
            }
            if(url.hostname==='external.example')return route.fulfill({contentType:'text/html',body:'<title>外链测试资源</title>已打开'});
            return route.fulfill({contentType:'text/html',body:fixture.html(url.href,scenario)});
        });
        page.on('pageerror',e=>errors.push(e.message));page.on('framenavigated',f=>{if(f===page.mainFrame()&&scenarioActive)h.updated(7,{url:f.url()});});
        page.on('popup',async child=>{tabs.set(8,child);await h.created({id:8,openerTabId:7,url:child.url()});});
        const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
        await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'mock',apiKey:'local-test-only'}},options);
        await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{pageWaitSeconds:5,zhsUnknownReturnSeconds:5,autoCollapseSeconds:0,lowConfidenceSeconds:5,zhsAutoMaxSpeed:scenario==='stop-video'}},options);
        await page.goto(start);
        const wait=async(fn,timeout=85000)=>{const until=Date.now()+timeout;while(Date.now()<until){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw new Error(JSON.stringify({metrics,run:h.session.cx_ai_run_7,errors}));};
        const cleanup=async()=>{scenarioActive=false;await h.send({type:'CX_AI_STOP'},{id:'test-extension',url:fixture.home,frameId:0,tab:{id:7}});await context.close();};
        return {h,page,context,tabs,metrics,errors,wait,cleanup};
    }
    await caseTest('两个知识点：外链关闭后返回、视频结束、三种题型保存、两次确认、资源核验',async()=>{
        const s=await setup('normal');try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>s.h.session.cx_ai_run_7?.finished);
            assert.equal(s.metrics.external,1);assert.equal(s.metrics.closedChild,1);assert.equal(s.metrics.play,1);assert.equal(s.metrics.document,2);
            assert.equal(s.metrics['speed-1.5'],undefined);assert.equal(s.metrics['speed-1.25'],undefined);
            assert.equal(s.metrics.api,3);assert.equal(s.metrics.submit,1);assert.equal(s.metrics.confirm,2);assert.equal(s.metrics.nextNode,1);
            assert.equal(s.h.session.cx_ai_run_7.skipped,undefined);assert.equal(s.errors.length,0,s.errors.join('\n'));
            assert.equal(s.h.session.cx_ai_run_7.results['quiz:1'].status,'completed');
            await s.page.screenshot({path:path.join(__dirname,'ads-rc11-zhs.png')});
        }finally{await s.cleanup();}
    });
    await caseTest('当前题 DOM 复用、勾选状态与陈旧答案保护',async()=>{
        const s=await setup('normal',fixture.quiz);try{
            const first=await s.page.evaluate(()=>QuestionAdapter.list()[0].type);assert.equal(first,'single');
            const result=await s.page.evaluate(async()=>{const q=QuestionAdapter.list()[0];q.options[0].row.click();try{await QuestionAdapter.apply(q,{answers:['B']},'');return 'incorrect';}catch(e){return e.message;}});assert.match(result,/手动修改/);
            await s.page.locator('.next-topic').click();await s.page.waitForFunction(()=>QuestionAdapter.list()[0].type==='multiple');
            assert.equal(await s.page.evaluate(async()=>{const q=QuestionAdapter.list()[0];await QuestionAdapter.apply(q,{answers:['A','B']},'');return QuestionAdapter.selection(q);}), 'A,B');
        }finally{await s.cleanup();}
    });
    await caseTest('低置信度在顶层确认，超时继续；刷新答题页后仍可继续',async()=>{
        const s=await setup('low',fixture.quiz);try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>!!s.h.session.cx_ai_run_7?.review);
            assert.equal(s.metrics.submit,undefined);await s.wait(()=>s.metrics.questionNext>=1);
            await s.page.reload();await s.wait(()=>s.metrics.confirm===2,100000);
            assert(s.h.session.cx_ai_run_7.active);assert(s.h.session.cx_ai_run_7.logs.some(x=>x.includes('默认选择')));
        }finally{await s.cleanup();}
    });
    await caseTest('API 空回复停止，不选择或提交',async()=>{
        const s=await setup('api-empty',fixture.quiz);try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>s.h.session.cx_ai_run_7?.active===false);
            assert.equal(s.metrics.api,1);assert.equal(s.metrics.submit,undefined);assert(s.h.session.cx_ai_run_7.logs.some(x=>x.includes('API 未能返回')));
        }finally{await s.cleanup();}
    });
    await caseTest('外链尚未确认完成时保留未完成状态，等待后跳过并继续',async()=>{
        const s=await setup('unconfirmed');try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>s.metrics.closedChild===1);
            assert.equal(s.h.session.cx_ai_run_7.flow.phase,'verifying');assert.equal(s.h.session.cx_ai_run_7.results,undefined);
            s.h.session.cx_ai_run_7.flow.since=Date.now()-21000;
            await s.wait(()=>s.h.session.cx_ai_run_7.skipped===1);
            assert(s.h.session.cx_ai_run_7.active);assert.equal(s.h.session.cx_ai_run_7.results['resource:1:0:外链资源'].status,'skipped');
        }finally{await s.cleanup();}
    });
    await caseTest('陌生外站无脚本时仍返回课程；平台陌生路由可读取状态',async()=>{
        const s=await setup('normal');try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>s.h.session.cx_ai_run_7?.active);
            await s.page.goto('https://external.example/unknown');await s.wait(()=>!!s.h.session.cx_ai_run_7?.recovery);
            assert(s.h.session.cx_ai_run_7.active);await s.wait(()=>s.page.url()===fixture.home&&!s.h.session.cx_ai_run_7.recovery,15000);
            await s.page.goto(fixture.study+'/unexpected-page');await s.wait(()=>!!s.h.session.cx_ai_run_7.recovery);
            await s.page.waitForFunction(()=>document.querySelector('#cx-ai-stage')?.textContent.includes('等待返回课程'));
            assert.equal(await s.page.locator('#cx-ai-error').isVisible(),false);
            await s.page.locator('#cx-ai-stop').click();await s.wait(()=>!s.h.session.cx_ai_run_7.active);
            assert.equal(s.h.session.cx_ai_run_7.recovery,undefined);
        }finally{await s.cleanup();}
    });
    await caseTest('最高倍速可关闭，平台重置后重新选择，菜单缺失时保持原速',async()=>{
        const s=await setup('stop-video');try{
            await s.page.locator('#cx-ai-start').click();await s.wait(()=>s.metrics['speed-1.5']===1);
            await s.page.evaluate(()=>document.querySelector('video').playbackRate=1);
            await s.wait(()=>s.metrics['speed-1.5']===2);
            s.h.session.cx_ai_run_7.zhsAutoMaxSpeed=false;
            await s.page.evaluate(()=>document.querySelector('video').playbackRate=1.25);
            await s.page.waitForTimeout(3500);assert.equal(await s.page.locator('video').evaluate(v=>v.playbackRate),1.25);
            await s.page.evaluate(()=>document.querySelector('.speedBox').remove());s.h.session.cx_ai_run_7.zhsAutoMaxSpeed=true;
            await s.page.waitForTimeout(1500);assert.equal(await s.page.locator('video').evaluate(v=>v.playbackRate),1.25);
        }finally{await s.cleanup();}
    });
});
