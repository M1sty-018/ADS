const {test}=require('node:test'),assert=require('node:assert/strict'),catalog=require('../core/platform-catalog.js'),harness=require('./helpers/background.cjs');
const home='https://ai-smart-course-student-pro.zhihuishu.com/learnPage/42/1/9?catalogActiveTab=personal';
const quiz='https://studentexamcomh5.zhihuishu.com/studentReviewTestOrExam/99/1/1/42/title/1/true?foAiRun=1&point=1&classId=9&pointId=1';
const sender={id:'test-extension',url:home,frameId:0,documentId:'doc1',tab:{id:7}},options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
async function start(h,url=home){await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'mock',apiKey:'test'}},options);return (await h.send({type:'CX_AI_START',continuous:true},{...sender,url})).run;}
const event=(h,r,event,extra={},who=sender)=>h.send({type:'ADS_FLOW_UPDATE',runId:r.id,epoch:r.flow.epoch,revision:r.flow.revision,event,...extra},who);
test('platform identities bind study, mastery and practice to the same course and class',()=>{
    assert(catalog.same(home,quiz));assert(catalog.same(home,home.replace('/42/1/9','/42/2/9')));
    assert(catalog.same(home,'https://ai-smart-course-student-pro.zhihuishu.com/masteryHistory/42/9/1'));
    assert(!catalog.same(home,quiz.replace('classId=9','classId=8')));
    assert(!catalog.info(quiz.replace('foAiRun=1','foAiRun=0')));assert(!catalog.info('https://evil.test/learnPage/42/1/9'));
    assert(!catalog.same('https://mooc1.chaoxing.com/work?courseId=42',home));
});
test('new platform survives reload and its own practice navigation; other courses still stop',async()=>{
    const h=harness();let r=await start(h);assert.equal(r.platform,'zhihuishu-ai');
    assert((await h.send({type:'CX_AI_STATUS'},{...sender,documentId:'doc2'})).run.active);
    await h.updated(7,{url:quiz});assert((await h.send({type:'CX_AI_STATUS'},{...sender,url:quiz,documentId:'doc3'})).run.active);
    await h.updated(7,{url:home.replace('/42/1/9','/43/1/9')});assert.equal(h.session.cx_ai_run_7.active,false);
});
test('task transitions reject stale revisions, require real evidence, and distinguish skip from completion',async()=>{
    const h=harness();let r=await start(h);
    const task={kind:'video',key:'resource:1:0:video',label:'video',nodeId:'1',index:0};
    const old=r;r=(await event(h,r,'TASK',{task})).run;
    assert.equal((await event(h,old,'TASK',{task})).accepted,false);
    assert.equal((await event(h,r,'TASK',{task})).accepted,false);
    r=(await event(h,r,'RECOVER',{reason:'no player'})).run;
    assert.equal((await event(h,r,'RECOVER_ADVANCE')).accepted,false);
    h.session.cx_ai_run_7.flow.recoverUntil=0;r=(await event(h,r,'RECOVER_ADVANCE')).run;
    assert.equal(r.results[task.key].status,'skipped');assert(r.active);assert.equal(r.skipped,1);
});
test('only the newly opened child is closed; the source is restored and completion must be rechecked',async()=>{
    const h=harness();let r=await start(h);
    r=(await event(h,r,'TASK',{task:{kind:'external',key:'resource:1:0:link',label:'link',nodeId:'1',index:0}})).run;
    const armed=await h.send({type:'ADS_EXTERNAL_ARM',runId:r.id,epoch:r.flow.epoch},sender);r=armed.run;assert(armed.accepted);
    assert.equal((await event(h,r,'RESOURCE_DONE')).accepted,false);
    await h.created({id:20,openerTabId:8,url:'https://external.example'});assert.equal(h.session.cx_ai_run_7.external.childId,null);
    await h.created({id:21,openerTabId:7,url:'https://external.example'});await h.created({id:22,openerTabId:7,url:'https://else.example'});
    h.session.cx_ai_run_7.external.deadline=0;await h.alarm('ads-external-7');
    assert.deepEqual(h.calls.closed,[21]);r=h.session.cx_ai_run_7;assert.equal(r.flow.phase,'verifying');assert.equal(r.results,undefined);
    r=(await event(h,r,'RESOURCE_DONE',{evidence:'资源卡片已完成'})).run;assert.equal(r.results['resource:1:0:link'].status,'completed');
});
test('persisted external return survives worker restart; stop cancels deferred navigation',async()=>{
    const h=harness();let r=await start(h);r=(await event(h,r,'TASK',{task:{kind:'external',key:'link',label:'link',nodeId:'1'}})).run;
    await h.send({type:'ADS_EXTERNAL_ARM',runId:r.id,epoch:r.flow.epoch},sender);await h.created({id:21,openerTabId:7});
    const restart=harness({local:h.local,session:h.session});restart.chrome.tabs.get=async()=>({id:7});restart.session.cx_ai_run_7.external.deadline=0;
    await restart.alarm('ads-external-7');assert.equal(restart.calls.updated[0].url,home);assert.deepEqual(restart.calls.closed,[21]);
    await restart.send({type:'CX_AI_STOP'},sender);const count=restart.calls.updated.length;await restart.alarm('ads-external-7');assert.equal(restart.calls.updated.length,count);
});
test('top-frame practice supports confidence review and submission without allowing stale model actions',async()=>{
    const h=harness();let r=await start(h,quiz),who={...sender,url:quiz};
    r=(await event(h,r,'TASK',{task:{kind:'quiz',key:'quiz:1',label:'练习',nodeId:'1'}},who)).run;
    r=(await event(h,r,'STAGE',{phase:'quiz'},who)).run;
    const review=await h.send({type:'CX_AI_REVIEW_REQUEST',runId:r.id,epoch:r.flow.epoch,answers:['B'],confidence:.2,label:'题1'},who);assert(review.accepted);
    assert.equal((await event(h,r,'READY',{},who)).accepted,false);
    await h.send({type:'CX_AI_REVIEW_DECIDE',runId:r.id,epoch:r.flow.epoch,reviewId:review.review.id,choice:'yes'},who);
    await h.send({type:'CX_AI_REVIEW_RESULT',runId:r.id,epoch:r.flow.epoch,reviewId:review.review.id,complete:true},who);
    r=(await event(h,r,'READY',{},who)).run;assert.equal(r.flow.phase,'submitting');
    r=(await event(h,r,'SUBMIT',{},who)).run;r=(await event(h,r,'CONFIRM',{dialogKey:'dialog1'},who)).run;
    assert.equal((await event(h,r,'CONFIRM',{dialogKey:'dialog1'},who)).accepted,false);
    r=(await event(h,r,'CONFIRM',{dialogKey:'dialog2'},who)).run;r=(await event(h,r,'QUIZ_DONE',{},who)).run;
    assert.equal(r.flow.phase,'returning');assert.equal(r.attempts['1'],1);assert(!r.results?.['quiz:1']);
});
test('unknown platform routes retain status access, reject answer actions, and return after persisted timeout',async()=>{
    const h=harness();let r=await start(h),unknown=home.split('/learnPage')[0]+'/new-resource-page?token=SECRET';
    r=(await event(h,r,'TASK',{task:{kind:'video',key:'video',label:'视频',nodeId:'1'}})).run;
    await h.updated(7,{url:unknown});
    const status=await h.send({type:'CX_AI_STATUS'},{...sender,url:unknown,documentId:'new-document'});
    assert(status.ok);assert(status.run.active);assert.equal(status.run.flow.phase,'returnUnknown');assert(status.run.flow.epoch>r.flow.epoch);
    assert.equal((await h.send({type:'CX_AI_ANSWER',runId:r.id,epoch:r.flow.epoch},{...sender,url:unknown})).busy,true);
    assert.equal((await h.send({type:'CX_AI_CONFIG_GET'},{...sender,url:unknown})).ok,false);
    assert.equal((await h.send({type:'CX_AI_STATUS'},{...sender,url:'https://untrusted.example'})).ok,false);
    const restart=harness({local:h.local,session:h.session});restart.chrome.tabs.get=async()=>({id:7,url:unknown});
    await restart.alarm('ads-recovery-7');assert.equal(restart.calls.updated.length,0);
    restart.session.cx_ai_run_7.recovery.deadline=0;await restart.alarm('ads-recovery-7');assert.equal(restart.calls.updated[0].url,home);
    await restart.send({type:'CX_AI_STATUS'},{...sender,documentId:'returned'});
    assert(restart.session.cx_ai_run_7.active);assert.equal(restart.session.cx_ai_run_7.flow.phase,'plan');assert.equal(restart.session.cx_ai_run_7.recovery,undefined);
});
test('repeated route failure skips only the failing task; stop cancels pending return',async()=>{
    const h=harness();let r=await start(h),task={kind:'video',key:'video',label:'视频',nodeId:'1'};
    for(let n=0;n<2;n++){
        r=(await event(h,h.session.cx_ai_run_7,'TASK',{task})).run;
        await h.updated(7,{url:'https://unrelated.example/new'});
        assert(h.session.cx_ai_run_7.active);await h.send({type:'CX_AI_STATUS'},{...sender,documentId:'returned-'+n});
    }
    assert.equal(h.session.cx_ai_run_7.results.video.status,'skipped');assert.equal(h.session.cx_ai_run_7.skipped,1);
    await h.updated(7,{url:'https://unrelated.example/new'});await h.send({type:'CX_AI_STOP'},sender);
    await h.alarm('ads-recovery-7');assert.equal(h.calls.updated.length,0);assert.equal(h.session.cx_ai_run_7.active,false);
});
test('course overview can resume or start with a validated DOM node; cross-course recovery stops',async()=>{
    const h=harness(),overview='https://ai-smart-course-student-pro.zhihuishu.com/singleCourse/knowledgeStudy/42/9';
    assert(catalog.same(home,overview));await start(h);
    const r=await h.send({type:'CX_AI_START',usePreferences:true,nodeId:'1'},{...sender,url:overview});assert(r.ok);assert(r.run.recovery);
    await h.updated(7,{url:home.replace('/42/1/9','/43/1/9')});assert.equal(h.session.cx_ai_run_7.active,false);
    assert.equal((await h.send({type:'CX_AI_START',usePreferences:true,nodeId:'../evil'},{...sender,url:overview})).ok,false);
});
test('platform settings save independently and snapshot speed and return delay at start',async()=>{
    const h=harness();await start(h);
    assert((await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{zhsAutoMaxSpeed:false,zhsUnknownReturnSeconds:5,cxVideoSpeed:1.5}},options)).ok);
    const r=(await h.send({type:'CX_AI_START',usePreferences:true},sender)).run;assert.equal(r.zhsAutoMaxSpeed,false);assert.equal(r.zhsUnknownReturnSeconds,5);assert.equal(h.local.cx_video_speed,1.5);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{minConfidence:.7}},options);
    assert.equal((await h.send({type:'CX_ADS_PREFS_GET'},options)).preferences.zhsAutoMaxSpeed,false);
    for(const preferences of [{zhsUnknownReturnSeconds:2},{zhsAutoMaxSpeed:'true'},{cxVideoSpeed:100}])assert.equal((await h.send({type:'CX_ADS_PREFS_SAVE',preferences},options)).ok,false);
});
test('diagnostics are scoped and redact credentials and URLs without exposing the config',async()=>{
    const h=harness();const r=await start(h);
    await h.send({type:'CX_AI_LOG',runId:r.id,text:'test https://api.example?token=private Bearer abc sk-123456 apiKey=secret'},sender);
    const {diagnostics:d}=await h.send({type:'ADS_DIAGNOSTICS_GET',tabId:8},sender);
    assert.equal(d.platform,'zhihuishu-ai');assert.equal(d.phase,'plan');
    const serialized=JSON.stringify(d);for(const secret of ['https://api.example','Bearer abc','sk-123456','apiKey=secret','"apiKey"'])assert(!serialized.includes(secret));
    assert.equal((await h.send({type:'ADS_DIAGNOSTICS_GET'},{...sender,url:'https://evil.example'})).ok,false);
    assert((await h.send({type:'ADS_DIAGNOSTICS_GET'},{id:sender.id,url:'chrome-extension://test-extension/logs.html?tabId=7'})).ok);
});
