const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');const {webcrypto}=require('node:crypto');
function harness(fetchImpl){
    const local={},session={};let dispatch,updated,level,permissions=true;
    const area=data=>({get:async keys=>Object.fromEntries((keys==null?Object.keys(data):Array.isArray(keys)?keys:[keys]).filter(k=>k in data).map(k=>[k,structuredClone(data[k])])),set:async values=>Object.assign(data,structuredClone(values)),remove:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])delete data[k];},setAccessLevel:async value=>{level=value.accessLevel;}});
    const chrome={runtime:{id:'test-extension',getURL:p=>'chrome-extension://test-extension/'+p,openOptionsPage:async()=>{},onMessage:{addListener:cb=>dispatch=cb}},storage:{local:area(local),session:area(session)},permissions:{contains:async()=>permissions},tabs:{sendMessage:async()=>{},onRemoved:{addListener(){}},onUpdated:{addListener:cb=>updated=cb}}};
    const context=vm.createContext({chrome,URL,AbortController,setTimeout,clearTimeout,crypto:webcrypto,fetch:fetchImpl||(async()=>Response.json({choices:[{message:{content:'{"answers":["A"],"confidence":0.9}'}}]}))});
    context.importScripts=file=>vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../background.js'),'utf8'),context);
    return {chrome,local,session,updated:(id,change)=>{updated(id,change);return vm.runInContext('stateQueue',context);},get level(){return level;},set permissions(v){permissions=v;},send:(m,sender)=>new Promise(resolve=>dispatch(m,sender,resolve))};
}
const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
const course={id:'test-extension',url:'https://mooc1.chaoxing.com/work',tab:{id:7},frameId:0,documentId:'top-doc-1'};
const frame={...course,frameId:4,documentId:'quiz-doc-1'};
const config={baseUrl:'https://api.deepseek.com',model:'deepseek-flash',apiKey:'TEST_SECRET'};
const question={title:'Q',type:'single',options:[{id:'A',text:'甲'},{id:'B',text:'乙'}]};
test('collapse presets persist independently, reject arbitrary durations, and snapshot on start',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    assert.equal((await h.send({type:'CX_ADS_PREFS_GET'},options)).preferences.autoCollapseSeconds,60);
    for(const seconds of [0,5,20,60,180,300])assert((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoCollapseSeconds:seconds}},options)).ok);
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoCollapseSeconds:17}},options)).ok,false);
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{pageWaitSeconds:0}},options)).ok,false);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoCollapseSeconds:5,pageWaitSeconds:20}},options);
    const {run}=await h.send({type:'CX_AI_START',usePreferences:true},course);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoCollapseSeconds:0,pageWaitSeconds:30}},options);
    assert.equal(run.autoCollapseSeconds,5);assert.equal(run.pageWaitSeconds,20);
    assert.equal((await h.send({type:'CX_AI_STATUS'},course)).run.autoCollapseSeconds,5);
});
test('recoverable pages wait, invalidate stale actions, advance only from top, and stop cancels recovery',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    let {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    const event=async(event,sender=course,extra={})=>{const r=await h.send({type:'CX_FLOW_UPDATE',event,runId:run.id,epoch:run.flow.epoch,revision:run.flow.revision,...extra},sender);if(r.run)run=r.run;return r;};
    await event('PLAN',course,{patch:{phase:'opening',cards:[{key:'a'}],index:0}});await event('PLAN',course,{patch:{phase:'quiz'}});
    const oldEpoch=run.flow.epoch;await event('RECOVER',frame,{reason:'空页面'});
    assert(run.active);assert.equal(run.flow.phase,'recovering');assert(run.flow.epoch>oldEpoch);
    assert.equal((await h.send({type:'CX_FLOW_UPDATE',event:'READY',runId:run.id,epoch:oldEpoch},frame)).accepted,false);
    assert.equal((await event('RECOVER_ADVANCE')).accepted,false);
    h.session.cx_ai_run_7.flow.recoverUntil=Date.now()-1;
    assert.equal((await event('RECOVER_ADVANCE',frame)).accepted,false);
    assert((await event('RECOVER_ADVANCE')).accepted);assert.equal(run.flow.phase,'cardDone');assert.equal(run.skipped,1);
    await event('PLAN',course,{patch:{phase:'next'}});await event('RECOVER',course,{reason:'下一节加载失败'});
    h.session.cx_ai_run_7.flow.recoverUntil=Date.now()-1;await event('RECOVER_ADVANCE');assert.equal(run.flow.phase,'next');assert.equal(run.flow.nextClicked,undefined);
    await event('RECOVER',course,{reason:'仍未加载'});await h.send({type:'CX_AI_STOP'},course);
    h.session.cx_ai_run_7.flow.recoverUntil=Date.now()-1;assert.equal((await event('RECOVER_ADVANCE')).accepted,false);assert.equal(run.active,false);
});
test('recovery does not interrupt an API request or a pending human decision; API failure stops the run',async()=>{
    let rejectFetch,announce;const started=new Promise(r=>announce=r);
    const h=harness(()=>new Promise((resolve,reject)=>{rejectFetch=reject;announce();}));await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    let {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    const event=(event,extra={})=>h.send({type:'CX_FLOW_UPDATE',event,runId:run.id,epoch:run.flow.epoch,revision:run.flow.revision,...extra},course);
    run=(await event('PLAN',{patch:{phase:'opening'}})).run;run=(await event('PLAN',{patch:{phase:'quiz'}})).run;
    const pending=h.send({type:'CX_AI_ANSWER',runId:run.id,epoch:run.flow.epoch,question},frame);await started;
    assert.equal((await event('RECOVER',{reason:'慢响应'})).accepted,false);
    rejectFetch(new Error('local mock connection failed'));assert.equal((await pending).ok,false);
    assert.equal(h.session.cx_ai_run_7.active,false);assert(h.session.cx_ai_run_7.logs.some(x=>x.includes('API 未能返回有效答案')));
    run=(await h.send({type:'CX_AI_START',continuous:true},course)).run;run=(await event('PLAN',{patch:{phase:'opening'}})).run;run=(await event('PLAN',{patch:{phase:'quiz'}})).run;
    await h.send({type:'CX_AI_REVIEW_REQUEST',runId:run.id,epoch:run.flow.epoch,answers:['A'],confidence:.2,label:'题1'},frame);
    assert.equal((await event('RECOVER',{reason:'仍在等待'})).accepted,false);assert(h.session.cx_ai_run_7.active);
});
test('config is restricted to extension settings and hidden from legacy storage reads',async()=>{
    const h=harness();assert((await h.send({type:'CX_AI_CONFIG_SAVE',config},options)).ok);
    assert.equal(h.level,'TRUSTED_CONTEXTS');
    assert.equal((await h.send({type:'CX_AI_CONFIG_GET'},course)).ok,false);
    const publicState=await h.send({type:'CX_STATE_GET'},course);assert(!JSON.stringify(publicState).includes('TEST_SECRET'));
    assert.equal((await h.send({type:'CX_STATE_SET',data:{cx_ai_private_config:{apiKey:'attacker'}}},course)).ok,false);
    assert.equal((await h.send({type:'CX_AI_CONFIG_GET'},options)).config.apiKey,'');
    assert.equal((await h.send({type:'CX_AI_CONFIG_SAVE',config:{...config,apiKey:'',baseUrl:'https://other.test'}},options)).ok,false);
    assert.equal((await h.send({type:'CX_AI_CHAT',prompt:'x'},course)).ok,false);
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...course,url:'https://evil.test'})).ok,false);
});
test('tab-scoped runs validate permissions, frames, stale IDs and stop',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    assert.equal((await h.send({type:'CX_AI_START'},frame)).ok,false);
    h.permissions=false;assert.equal((await h.send({type:'CX_AI_START'},course)).ok,false);h.permissions=true;
    const {run}=await h.send({type:'CX_AI_START'},course);assert(run.active);
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...course,tab:{id:8}})).run,undefined);
    assert.equal((await h.send({type:'CX_AI_ANSWER',runId:'old',question},frame)).ok,false);
    const answer=await h.send({type:'CX_AI_ANSWER',runId:run.id,question},frame);assert(answer.ok);assert.equal(answer.answer.answers[0],'A');
    await h.send({type:'CX_AI_STOP'},course);assert.equal((await h.send({type:'CX_AI_STATUS'},frame)).run.active,false);
    assert.equal((await h.send({type:'CX_AI_ANSWER',runId:run.id,question},frame)).ok,false);
});
test('in-flight requests abort on stop, and parallel frames do not duplicate requests',async()=>{
    let started;const running=new Promise(r=>started=r);
    const h=harness(async(url,{signal})=>new Promise((resolve,reject)=>{started();signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')));}));
    await h.send({type:'CX_AI_CONFIG_SAVE',config},options);const {run}=await h.send({type:'CX_AI_START'},course);
    const first=h.send({type:'CX_AI_ANSWER',runId:run.id,question},frame);await running;
    assert((await h.send({type:'CX_AI_ANSWER',runId:run.id,question},{...frame,frameId:5})).busy);
    await h.send({type:'CX_AI_STOP'},course);const result=await first;assert.equal(result.ok,false);assert.match(result.error,/停止/);
});
test('continuous submission has a single owner and single confirmation, and rejects stale epochs',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    let {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    const event=async(event,sender=course,patch)=>h.send({type:'CX_FLOW_UPDATE',event,runId:run.id,epoch:run.flow.epoch,revision:run.flow.revision,patch},sender);
    assert.equal((await event('PLAN',frame,{phase:'opening'})).accepted,false);
    run=(await event('PLAN',course,{phase:'opening'})).run;
    run=(await event('PLAN',course,{phase:'quiz'})).run;
    assert.equal((await h.send({type:'CX_AI_ANSWER',runId:run.id,epoch:0,question},frame)).ok,false);
    run=(await event('READY',frame)).run;
    assert.equal((await event('SUBMIT',{...frame,frameId:5})).accepted,false);
    assert.equal((await event('CONFIRM',frame)).accepted,false);
    assert.equal((await event('SUBMIT',frame)).accepted,true);
    assert.equal((await event('SUBMIT',frame)).accepted,false);
    assert.equal((await event('CONFIRM',frame)).accepted,true);
    assert.equal((await event('CONFIRM',frame)).accepted,false);
    assert.equal((await event('SUCCESS',{...frame,frameId:5})).accepted,false);
    run=(await event('SUCCESS',frame)).run;assert.equal(run.flow.phase,'cardDone');
    const epoch=run.flow.epoch;run=(await event('PLAN',course,{phase:'opening'})).run;
    assert.equal((await h.send({type:'CX_FLOW_UPDATE',event:'PAUSE',runId:run.id,epoch},frame)).accepted,false);
    await h.send({type:'CX_AI_STOP'},course);assert.equal((await event('PLAN',course,{phase:'quiz'})).accepted,false);
});
test('only expected next-chapter navigation preserves a continuous run',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const top={...course,url:'https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=42&clazzid=9&chapterId=1'};
    let {run}=await h.send({type:'CX_AI_START',continuous:true},top);
    await h.updated(7,{status:'loading'});assert.equal((await h.send({type:'CX_AI_STATUS'},top)).run.active,true);
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...top,documentId:'refreshed-top'})).run.active,false);
    run=(await h.send({type:'CX_AI_START',continuous:true},top)).run;
    h.session.cx_ai_run_7.flow={phase:'next',epoch:3,revision:2,nextClicked:true,since:Date.now()};
    await h.updated(7,{status:'loading',url:top.url.replace('chapterId=1','chapterId=2')});
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...top,url:top.url.replace('chapterId=1','chapterId=2'),documentId:'next-top'})).run.active,true);
    h.session.cx_ai_run_7.flow={phase:'recovering',recoverFrom:'next',epoch:4,revision:3,navigationRequestedAt:Date.now()-90000,since:Date.now()};
    await h.updated(7,{status:'loading',url:top.url.replace('chapterId=1','chapterId=3')});
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...top,url:top.url.replace('chapterId=1','chapterId=3'),documentId:'delayed-next-top'})).run.active,true);
    await h.updated(7,{url:top.url.replace('courseId=42','courseId=88')});
    assert.equal((await h.send({type:'CX_AI_STATUS'},top)).run.active,false);
});
test('top confirmation requires fresh validation from the owner; a second dialog is claimed only once',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    h.session.cx_ai_run_7.flow={phase:'submitting',epoch:2,revision:2,ownerFrame:4,submitClicked:true,since:Date.now()};
    const confirm=(dialogKey,sender=course)=>h.send({type:'CX_FLOW_UPDATE',event:'CONFIRM',runId:run.id,epoch:2,dialogKey},sender);
    assert.equal((await confirm('workpop:top')).accepted,false);
    h.chrome.tabs.sendMessage=async(id,message,options)=>{assert.equal(options.frameId,4);assert.equal(message.type,'CX_AI_VALIDATE_SUBMISSION');return {ready:true};};
    assert.equal((await confirm('workpop:top',{...frame,frameId:5})).accepted,false);
    assert.equal((await confirm('inline',frame)).accepted,true);
    assert.equal((await confirm('workpop:top')).accepted,true);
    assert.equal((await confirm('workpop:top')).accepted,false);
    assert.equal((await confirm('inline',frame)).accepted,false);
});
test('completed review pages advance from quiz without entering submission',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    h.session.cx_ai_run_7.flow={phase:'quiz',epoch:2,revision:2,since:Date.now()};
    const done=()=>h.send({type:'CX_FLOW_UPDATE',event:'ALREADY_DONE',runId:run.id,epoch:2},frame);
    assert.equal((await done()).run.flow.phase,'cardDone');assert.equal((await done()).accepted,false);
    assert.equal(h.session.cx_ai_run_7.flow.submitClicked,undefined);
});
test('card and result loading do not stop automation; a recreated review frame completes the current epoch',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    for(const phase of ['opening','quiz','submitting','result']){
        h.session.cx_ai_run_7.flow={phase,epoch:4,revision:6,ownerFrame:4,submitClicked:true,since:Date.now()};
        await h.updated(7,{status:'loading'});assert.equal((await h.send({type:'CX_AI_STATUS'},frame)).run.active,true);
    }
    const finish=epoch=>h.send({type:'CX_FLOW_UPDATE',event:'ALREADY_DONE',runId:run.id,epoch},{...frame,frameId:9,documentId:'new-review'});
    assert.equal((await finish(3)).accepted,false);assert.equal((await finish(4)).run.flow.phase,'cardDone');
});

test('ADS preferences are restricted to settings, apply on next start and leave the current run alone',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',usePreferences:true},course);assert(run.continuous&&run.autoSelect);
    const preferences={autoSelect:false,continuous:false};
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences},course)).ok,false);
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{...preferences,continuous:true}},options)).ok,false);
    assert((await h.send({type:'CX_ADS_PREFS_SAVE',preferences},options)).ok);
    const current=(await h.send({type:'CX_AI_STATUS'},course)).run;assert(current.active&&current.continuous);
    const next=(await h.send({type:'CX_AI_START',usePreferences:true},course)).run;assert(!next.continuous&&!next.autoSelect);
});
test('log pages are scoped to their source tab and expose neither settings nor navigation URLs',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',continuous:true},course);
    await h.send({type:'CX_AI_LOG',runId:run.id,text:'测试记录'},course);
    const logSender={id:'test-extension',url:'chrome-extension://test-extension/logs.html?tabId=7'};
    const response=await h.send({type:'CX_ADS_LOGS_GET',tabId:8},logSender);
    assert.equal(response.session.logs[0],'测试记录');assert(!JSON.stringify(response).includes('TEST_SECRET'));assert.equal(response.session.scope,undefined);
    assert.equal((await h.send({type:'CX_AI_CONFIG_GET'},logSender)).ok,false);
    assert.equal((await h.send({type:'CX_ADS_LOGS_GET'},course)).ok,false);
    assert.equal((await h.send({type:'CX_ADS_LOGS_GET'},{...logSender,url:logSender.url.replace('=7','=8')})).session,null);
    assert.equal((await h.send({type:'CX_ADS_LOGS_GET'},{...logSender,url:logSender.url.replace('=7','=no')})).ok,false);
    let opened;h.chrome.tabs.create=async args=>opened=args;
    assert((await h.send({type:'CX_AI_LOGS_OPEN'},course)).ok);assert.equal(opened.url,logSender.url);assert.equal(opened.openerTabId,7);
    assert.equal((await h.send({type:'CX_AI_LOGS_OPEN'},frame)).ok,false);
});

test('low-confidence review keeps the run active, prevents premature submission, and honors timeout choices',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    for(const choice of ['yes','no']){
        await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoSelect:true,continuous:true,lowConfidenceSeconds:5,lowConfidenceDefault:choice}},options);
        const {run}=await h.send({type:'CX_AI_START',usePreferences:true},course);
        h.session.cx_ai_run_7.flow={phase:'quiz',epoch:2,revision:1,since:Date.now()};
        const r=await h.send({type:'CX_AI_REVIEW_REQUEST',runId:run.id,epoch:2,label:'题 1',answers:['B'],confidence:0.2},frame);assert(r.accepted);
        const base={runId:run.id,epoch:2,reviewId:r.review.id};
        assert.equal((await h.send({type:'CX_FLOW_UPDATE',event:'READY',...base},frame)).accepted,false);
        assert.equal((await h.send({type:'CX_AI_REVIEW_DECIDE',choice:'yes',...base},frame)).accepted,false);
        h.session.cx_ai_run_7.review.deadline=Date.now()-1;
        let current=(await h.send({type:'CX_AI_STATUS'},course)).run;assert(current.active);assert.equal(current.review.decision,choice==='yes'?'accept':'manual');
        if(choice==='no')assert((await h.send({type:'CX_AI_REVIEW_DECIDE',choice:'manualDone',...base},course)).accepted);
        assert.equal((await h.send({type:'CX_AI_REVIEW_RESULT',complete:true,...base},{...frame,frameId:8})).accepted,false);
        assert((await h.send({type:'CX_AI_REVIEW_RESULT',complete:true,...base},frame)).accepted);
        current=(await h.send({type:'CX_AI_STATUS'},course)).run;assert(current.active);assert.equal(current.review,undefined);
        assert((await h.send({type:'CX_FLOW_UPDATE',event:'READY',...base},frame)).accepted);
    }
});
test('empty suggestions require manual selection; stopped and stale review decisions cannot resume a task',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config},options);
    const {run}=await h.send({type:'CX_AI_START',continuous:true},course);h.session.cx_ai_run_7.flow={phase:'quiz',epoch:2,revision:1,since:Date.now()};
    const review=await h.send({type:'CX_AI_REVIEW_REQUEST',runId:run.id,epoch:2,label:'题 1',answers:[],confidence:0},frame);
    assert.equal(review.review.decision,'manual');
    const choose={type:'CX_AI_REVIEW_DECIDE',runId:run.id,epoch:2,reviewId:review.review.id,choice:'yes'};
    assert.equal((await h.send(choose,course)).accepted,false);
    assert.equal((await h.send({...choose,choice:'manualDone',epoch:1},course)).accepted,false);
    await h.send({type:'CX_AI_STOP'},course);h.session.cx_ai_run_7.review.deadline=Date.now()-1;
    assert.equal((await h.send({...choose,choice:'manualDone'},course)).accepted,false);
    assert.equal((await h.send({type:'CX_AI_STATUS'},course)).run.active,false);
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoSelect:true,continuous:true,lowConfidenceSeconds:0}},options)).ok,false);
});

test('separate confidence and run settings preserve legacy thresholds, API secrets and active-run decisions',async()=>{
    const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config:{...config,minConfidence:0.65}},options);
    assert.equal((await h.send({type:'CX_ADS_PREFS_GET'},options)).preferences.minConfidence,0.65);
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{...config,apiKey:''}},options);
    assert.equal((await h.send({type:'CX_ADS_PREFS_GET'},options)).preferences.minConfidence,0.65);
    const {run}=await h.send({type:'CX_AI_START'},course);assert.equal(run.minConfidence,0.65);
    const changes=await Promise.all([
        h.send({type:'CX_ADS_PREFS_SAVE',preferences:{autoSelect:false,continuous:false}},options),
        h.send({type:'CX_ADS_PREFS_SAVE',preferences:{minConfidence:0.9,lowConfidenceSeconds:45,lowConfidenceDefault:'no'}},options)
    ]);assert(changes.every(r=>r.ok));
    const p=(await h.send({type:'CX_ADS_PREFS_GET'},options)).preferences;
    assert.equal(p.autoSelect,false);assert.equal(p.continuous,false);assert.equal(p.minConfidence,0.9);assert.equal(p.lowConfidenceSeconds,45);assert.equal(p.lowConfidenceDefault,'no');
    assert.equal(h.local.cx_ai_private_config.apiKey,'TEST_SECRET');
    const current=await h.send({type:'CX_AI_STATUS'},course);assert(current.run.active);assert.equal(current.settings.minConfidence,0.65);
    const result=await h.send({type:'CX_AI_ANSWER',runId:run.id,question},frame);assert.equal(result.minConfidence,0.65);
    for(const value of [-0.1,1.1,null,'',Infinity])assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{minConfidence:value}},options)).ok,false);
    assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{apiKey:'bad'}},options)).ok,false);
    const next=(await h.send({type:'CX_AI_START',usePreferences:true},course)).run;
    assert.equal(next.minConfidence,0.9);assert.equal(next.lowConfidenceSeconds,45);assert.equal(next.lowConfidenceDefault,'no');assert(!next.autoSelect&&!next.continuous);
});
