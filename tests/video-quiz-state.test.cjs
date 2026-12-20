const {test}=require('node:test'),assert=require('node:assert/strict'),harness=require('./helpers/background.cjs');
const top={id:'test-extension',url:'https://mooc1.chaoxing.com/mycourse/studentstudy?courseId=42&clazzid=9',frameId:0,documentId:'top',tab:{id:7}};
const cards={...top,frameId:10,documentId:'cards',url:'https://mooc1.chaoxing.com/mooc-ans/knowledge/cards'};
const video={...top,frameId:20,documentId:'video',url:'https://mooc1.chaoxing.com/ananas/modules/video/index.html'};
const options={id:top.id,url:'chrome-extension://test-extension/options.html'};
async function setup(fetchImpl){const h=harness({fetchImpl});await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',model:'mock',apiKey:'LOCAL_TEST'}},options);let r=(await h.send({type:'CX_AI_START',continuous:true},top)).run;
    for(const phase of ['opening','media'])r=(await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch:r.flow.epoch,revision:r.flow.revision,event:'PLAN',patch:{phase,cards:[{key:'video'}],index:0}},top)).run;
    r=(await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch:r.flow.epoch,event:'MEDIA_CLAIM'},cards)).run;return {h,r};}
const update=(h,r,event,extra={},sender=video)=>h.send({type:'ADS_VIDEO_QUIZ_UPDATE',runId:r.id,epoch:r.flow.epoch,videoQuizId:r.videoQuiz?.id,event,...extra},sender);
test('video interruption preserves media token; only owning frame can answer/submit/close',async()=>{
    let {h,r}=await setup();const epoch=r.flow.epoch;
    assert.equal((await update(h,r,'OPEN',{fingerprint:'Q'},top)).accepted,false);
    r=(await update(h,r,'OPEN',{fingerprint:'Q'})).run;const id=r.videoQuiz.id;assert.equal(r.flow.epoch,epoch);assert.equal(r.flow.ownerFrame,10);
    assert.equal((await update(h,r,'OPEN',{fingerprint:'Q'})).run.videoQuiz.id,id);
    assert.equal((await update(h,r,'SUBMIT',{},cards)).accepted,false);
    assert.equal((await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch,event:'MEDIA_DONE'},cards)).accepted,false);
    const m={type:'CX_AI_ANSWER',runId:r.id,epoch,videoQuizId:id,question:{title:'Q',type:'single',options:[{id:'A',text:'a'},{id:'B',text:'b'}]}};
    assert.equal((await h.send(m,cards)).ok,false);assert.equal((await h.send({...m,videoQuizId:'stale'},video)).ok,false);assert((await h.send(m,video)).answer);
    r=(await update(h,r,'SUBMIT')).run;assert.equal((await update(h,r,'SUBMIT')).accepted,false);
    assert.equal((await update(h,r,'CONTINUE')).accepted,true);assert.equal((await update(h,r,'CONTINUE')).accepted,false);
    r=(await update(h,r,'CLOSE')).run;assert.equal(r.flow.phase,'media');assert.equal(r.flow.epoch,epoch);assert.equal(r.videoQuiz,undefined);
    assert.equal((await h.send({type:'CX_FLOW_UPDATE',runId:r.id,epoch,event:'MEDIA_DONE'},cards)).accepted,true);
});
test('video confidence review and rejected submissions retain the current media task',async()=>{
    let {h,r}=await setup();r=(await update(h,r,'OPEN',{fingerprint:'Q'})).run;
    const review=await h.send({type:'CX_AI_REVIEW_REQUEST',runId:r.id,epoch:r.flow.epoch,videoQuizId:r.videoQuiz.id,answers:['B'],confidence:.2},video);assert(review.accepted);
    assert.equal((await update(h,r,'SUBMIT')).accepted,false);
    await h.send({type:'CX_AI_REVIEW_DECIDE',runId:r.id,epoch:r.flow.epoch,reviewId:review.review.id,choice:'yes'},top);
    assert((await h.send({type:'CX_AI_REVIEW_RESULT',runId:r.id,epoch:r.flow.epoch,videoQuizId:r.videoQuiz.id,reviewId:review.review.id,complete:true},video)).accepted);
    r=(await update(h,r,'SUBMIT')).run;r=(await update(h,r,'MANUAL')).run;
    assert.equal(r.review.decision,'manual');assert.equal(r.flow.phase,'media');assert(r.active);
    await h.send({type:'CX_AI_STOP'},top);assert.equal((await update(h,r,'CLOSE')).accepted,false);
});
test('replacing the popup invalidates old model responses without stopping playback task',async()=>{
    let entered,release;const started=new Promise(r=>entered=r);
    let {h,r}=await setup(async()=>{entered();await new Promise(r=>release=r);return Response.json({choices:[{message:{content:'{"answers":["B"],"confidence":1}'}}]});});
    r=(await update(h,r,'OPEN',{fingerprint:'Q1'})).run;const original=r.videoQuiz.id;
    const pending=h.send({type:'CX_AI_ANSWER',runId:r.id,epoch:r.flow.epoch,videoQuizId:original,question:{title:'Q1',type:'single',options:[{id:'A',text:'a'},{id:'B',text:'b'}]}},video);
    await started;r=(await update(h,r,'OPEN',{fingerprint:'Q2'})).run;assert.notEqual(r.videoQuiz.id,original);release();assert.equal((await pending).ok,false);assert(h.session.cx_ai_run_7.active);
    assert.equal((await update(h,r,'SUBMIT',{videoQuizId:original})).accepted,false);
});
test('a removed video frame expires without ending the media task; replacement frame can claim its popup',async()=>{
    let {h,r}=await setup();r=(await update(h,r,'OPEN',{fingerprint:'Q'})).run;
    h.session.cx_ai_run_7.videoQuiz.lastSeen=Date.now()-91000;
    r=(await h.send({type:'CX_AI_STATUS'},top)).run;assert.equal(r.videoQuiz,undefined);assert(r.active);assert.equal(r.flow.phase,'media');
    const next={...video,frameId:21,documentId:'replacement'};
    r=(await update(h,r,'OPEN',{fingerprint:'Q' },next)).run;assert.equal(r.videoQuiz.frameId,21);
    assert.equal((await update(h,r,'SEEN',{},video)).accepted,false);assert.equal((await update(h,r,'SEEN',{},next)).accepted,true);
});
