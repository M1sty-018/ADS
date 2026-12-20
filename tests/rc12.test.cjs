const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),harness=require('./helpers/background.cjs');
const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'},top={...options,url:'https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=42&clazzid=9',tab:{id:7},frameId:0,documentId:'top'};
test('runtime checkpoints are idempotent, stop freezes, restart restores totals and long silence is bounded',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'test',apiKey:'TEST'}},options);
    const r=(await h.send({type:'CX_AI_START'},top)).run;const data=h.local.ads_runtime_stats,start=data.active[7].at;
    h.context.testRun=r;h.context.testTime=start+45000;
    await vm.runInContext('runtimePulse(7,testRun,{now:testTime,force:true})',h.context);
    await vm.runInContext('runtimePulse(7,testRun,{now:testTime,force:true})',h.context);assert.equal(h.local.ads_runtime_stats.totalMs,45000);
    h.context.testTime+=600000;await vm.runInContext('runtimePulse(7,testRun,{now:testTime,end:true})',h.context);assert.equal(h.local.ads_runtime_stats.totalMs,135000);
    const restored=harness({local:h.local});const stats=(await restored.send({type:'ADS_STATS_GET'},options)).runtime;assert.equal(stats.totalMs,135000);assert.equal(stats.sessionMs,0);
});
test('manual platform choice rejects mismatch and cannot change an active run; theme saves independently',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config:{apiKey:'TEST'}},options);
    await h.send({type:'ADS_PLATFORM_SELECT',choice:'zhihuishu-ai'},top);assert.equal((await h.send({type:'CX_AI_START'},top)).ok,false);
    await h.send({type:'ADS_PLATFORM_SELECT',choice:'chaoxing'},top);const run=(await h.send({type:'CX_AI_START'},top)).run;assert.equal(run.platform,'chaoxing');
    assert.equal((await h.send({type:'ADS_PLATFORM_SELECT',choice:'auto'},top)).ok,false);
    assert((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:'dark'}},options)).ok);assert(h.session.cx_ai_run_7.active);assert.equal((await h.send({type:'CX_AI_STATUS'},top)).settings.theme,'dark');
});
test('experimental site registration is origin scoped, removable, and requires explicit permission',async()=>{
    const h=harness();let registered=[],allowed=true;
    h.chrome.scripting={getRegisteredContentScripts:async()=>registered,unregisterContentScripts:async()=>registered=[],registerContentScripts:async items=>registered.push(...items)};
    h.chrome.permissions.contains=async()=>allowed;
    assert((await h.send({type:'ADS_SITE_ADD',url:'https://course.example/lesson?token=private'},options)).ok);
    assert.equal(registered[0].matches[0],'https://course.example/*');assert.equal(registered[0].allFrames,false);
    const site=h.local.ads_experimental_sites[0];assert.equal(site.origin,'https://course.example');assert(!JSON.stringify(site).includes('private'));
    const sender={...top,url:'https://course.example/lesson'};assert((await h.send({type:'CX_AI_STATUS'},sender)).ok);
    assert.equal((await h.send({type:'CX_AI_START'},sender)).ok,false);
    allowed=false;assert.equal((await h.send({type:'ADS_SITE_ADD',url:'https://other.example'},options)).ok,false);allowed=true;
    await h.send({type:'ADS_SITE_REMOVE',id:site.id},options);assert.equal(registered.length,0);assert.equal((await h.send({type:'CX_AI_STATUS'},sender)).ok,false);
});
test('experimental schema rejects code and malformed plans',()=>{
    const schema=require('../core/experimental-schema.js');for(const input of [{},{selectors:{video:'video; alert(1)'}},{selectors:{video:'video',script:'evil'}}])assert.throws(()=>schema.plan(input));
    assert.equal(schema.plan({name:'Test',selectors:{video:'video'}}).selectors.video,'video');
});
test('optional scripting permission being absent does not block built-in platforms',async()=>{
    const h=harness();let called=false;h.chrome.scripting={getRegisteredContentScripts:async()=>{called=true;throw new Error('permission denied');}};
    h.chrome.permissions.contains=async request=>!request.permissions?.includes('scripting');
    assert((await h.send({type:'CX_AI_STATUS'},top)).ok);assert.equal(called,false);
});
test('analyzing a quiz page preserves the previously approved video and navigation selectors',()=>{
    const schema=require('../core/experimental-schema.js');const video=schema.plan({selectors:{video:'.player video',next:'.next'}});
    const combined=schema.merge(video,{selectors:{question:'.question',title:'.title',options:'input[type=radio]',submit:'.submit'}});
    assert.equal(combined.selectors.video,'.player video');assert.equal(combined.selectors.next,'.next');assert.equal(combined.selectors.question,'.question');
});
test('experimental own full-page next and submission keep the run; unrelated navigation stops',async()=>{
    const site={id:'test-site',origin:'https://course.example',name:'Test',rules:{selectors:{video:'video'}}},h=harness({local:{ads_experimental_sites:[site]}});
    const sender={...top,url:'https://course.example/video'};
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{apiKey:'TEST'}},options);await h.send({type:'CX_AI_START',continuous:true},sender);
    h.session.cx_ai_run_7.flow={phase:'next',epoch:2,revision:2,since:Date.now(),nextClicked:true};
    await h.updated(7,{url:'https://course.example/quiz'});assert(h.session.cx_ai_run_7.active);assert.equal(h.session.cx_ai_run_7.flow.phase,'plan');
    h.session.cx_ai_run_7.flow={phase:'result',epoch:3,revision:3,since:Date.now(),submitClicked:true};
    await h.updated(7,{url:'https://course.example/result'});const r=(await h.send({type:'CX_AI_STATUS'},{...sender,url:'https://course.example/result',documentId:'new-result'})).run;assert(r.active);assert.equal(r.flow.phase,'result');
    await h.updated(7,{url:'https://elsewhere.example/'});assert.equal(h.session.cx_ai_run_7.active,false);
});
test('Guangzhou preset is available to existing authorized sites without AI rules, and is origin scoped',async()=>{
    const site={id:'gzhu',origin:'https://mooc.gzhu.edu.cn',name:'广州大学',rules:null},h=harness({local:{ads_experimental_sites:[site]}});
    const sender={...top,url:site.origin+'/study/unit/939611.mooc'};
    const s=await h.send({type:'CX_AI_STATUS'},sender);assert(s.ok);assert.equal(s.settings.experimental.preset,'gzhu');assert.equal(s.settings.experimental.rules.selectors.video,'#mediaplayer video');
    const schema=require('../core/experimental-schema.js');assert.equal(schema.preset('https://mooc.gzhu.edu.cn.evil.example',null),null);
    h.chrome.permissions.contains=async()=>false;assert.equal((await h.send({type:'CX_AI_STATUS'},sender)).ok,false);
});
test('pre-start client failures are logged, deduplicated, redacted and available in diagnostics',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config:{apiKey:'PRIVATE_TEST_KEY'}},options);
    for(let i=0;i<2;i++)assert((await h.send({type:'ADS_CLIENT_ERROR',message:'启动失败 PRIVATE_TEST_KEY https://private.example?token=secret'},top)).ok);
    const logsSender={...options,url:'chrome-extension://test-extension/logs.html?tabId=7'};
    const logs=await h.send({type:'CX_ADS_LOGS_GET'},logsSender),diag=await h.send({type:'ADS_DIAGNOSTICS_GET'},logsSender);
    assert.equal(logs.session,null);assert.equal(logs.clientErrors.length,1);assert(!JSON.stringify(logs).includes('PRIVATE_TEST_KEY'));assert(!JSON.stringify(logs).includes('private.example'));assert.equal(diag.diagnostics.clientErrors.length,1);
    assert.equal((await h.send({type:'ADS_CLIENT_ERROR',message:'not allowed'},options)).ok,false);
});
