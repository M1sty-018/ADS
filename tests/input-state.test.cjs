const {test}=require('node:test'),assert=require('node:assert/strict'),harness=require('./helpers/background.cjs');
const top={id:'test-extension',url:'https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=42&clazzid=9',frameId:0,documentId:'top',tab:{id:7}},
    frame={...top,frameId:30,documentId:'quiz'},options={id:top.id,url:'chrome-extension://test-extension/options.html'};
async function setup(targetPhase='quiz'){const h=harness();await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'mock',apiKey:'LOCAL_TEST',vision:false}},options);
    let r=(await h.send({type:'CX_AI_START',continuous:true},top)).run;
    for(const phase of ['opening',targetPhase])r=(await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch:r.flow.epoch,revision:r.flow.revision,event:'PLAN',patch:{phase}},top)).run;
    return {h,r,m:{type:'ADS_INPUT_REQUIRED',runId:r.id,epoch:r.flow.epoch,reason:'font'}};
}
test('vision hold is deduplicated, prevents skipping, and saving the same API resumes the existing question',async()=>{
    const {h,r,m}=await setup();assert.equal((await h.send(m,top)).accepted,false);
    assert.equal((await h.send({...m,epoch:0},frame)).accepted,false);assert((await h.send(m,frame)).accepted);await h.send(m,frame);
    assert.equal(h.session.cx_ai_run_7.logs.length,1);
    for(const event of ['READY','RECOVER','SKIP'])assert.equal((await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch:r.flow.epoch,event},frame)).accepted,false);
    const saved=await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'vision',vision:true}},options);assert.equal(saved.resumed,1);
    const run=h.session.cx_ai_run_7;assert(run.active);assert.equal(run.id,r.id);assert.equal(run.flow.epoch,r.flow.epoch);assert.equal(run.inputRequired,undefined);
    assert.equal(h.local.cx_ai_private_config.apiKey,'LOCAL_TEST');
});
test('stop is final; changing endpoint cannot silently resume a vision-blocked run',async()=>{
    let {h,m}=await setup();await h.send(m,frame);await h.send({type:'CX_AI_STOP'},top);
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',vision:true}},options);assert.equal(h.session.cx_ai_run_7.active,false);
    ({h,m}=await setup());await h.send(m,frame);await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://different.test',apiKey:'DIFFERENT_TEST',vision:true}},options);
    assert.equal(h.session.cx_ai_run_7.active,false);
});
test('missing question frames expire the vision hold and diagnostics expose only the reason',async()=>{
    const {h,m}=await setup();await h.send(m,frame);
    let d=(await h.send({type:'ADS_DIAGNOSTICS_GET'},top)).diagnostics;assert.equal(d.awaitingInput,'font');assert(!JSON.stringify(d).includes('LOCAL_TEST'));
    h.session.cx_ai_run_7.inputRequired.lastSeen=Date.now()-31000;
    const r=(await h.send({type:'CX_AI_STATUS'},top)).run;assert(r.active);assert.equal(r.inputRequired,undefined);assert.equal(r.flow.phase,'quiz');
});
test('video question vision wait belongs to its owner and resumes without changing the media epoch',async()=>{
    const {h,r,m}=await setup('media');
    const opened=await h.send({type:'ADS_VIDEO_QUIZ_UPDATE',event:'OPEN',runId:r.id,epoch:r.flow.epoch,fingerprint:'encoded-popup'},frame);
    const videoQuizId=opened.run.videoQuiz.id,request={...m,videoQuizId};
    assert.equal((await h.send(request,{...frame,frameId:31})).accepted,false);assert((await h.send(request,frame)).accepted);
    assert.equal(h.session.cx_ai_run_7.flow.phase,'media');
    const saved=await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',vision:true}},options);assert.equal(saved.resumed,1);
    assert.equal(h.session.cx_ai_run_7.videoQuiz.id,videoQuizId);assert.equal(h.session.cx_ai_run_7.flow.epoch,r.flow.epoch);assert(h.session.cx_ai_run_7.active);
});
