/* A video question interrupts playback without changing the parent media epoch/token. */
function videoAnswerContext(run,m,sender){
    const q=run?.videoQuiz;
    return run?.platform==='chaoxing'&&run.flow?.phase==='media'&&q?.phase==='answering'&&q.id===m.videoQuizId&&q.epoch===m.epoch&&q.frameId===sender.frameId&&q.documentId===(sender.documentId||null);
}
function answerContext(run,m,sender){
    if(run.platform==='experimental')return sender.frameId===0&&new URL(sender.url).origin===new URL(run.scope).origin&&(!run.topDocumentId||run.topDocumentId===sender.documentId)&&(!run.continuous||run.flow?.phase==='quiz'&&run.flow.epoch===m.epoch);
    return !run.continuous||run.flow?.epoch===m.epoch&&(m.videoQuizId?videoAnswerContext(run,m,sender):run.flow?.phase==='quiz'&&!run.videoQuiz);
}
async function videoQuizUpdate(m,sender){
    const id=sender.tab.id,run=await getRun(id),f=run?.flow,q=run?.videoQuiz;
    if(!run?.active||run.platform!=='chaoxing'||!run.continuous||run.id!==m.runId||f?.epoch!==m.epoch||f.phase!=='media'||sender.frameId===0)return {accepted:false,run};
    const log=text=>{run.logs.push(text);run.logs=run.logs.slice(-30);};
    if(m.event==='OPEN'){
        if(typeof m.fingerprint!=='string'||!m.fingerprint||m.fingerprint.length>30000)return {accepted:false,run};
        if(q&&q.frameId!==sender.frameId)return {accepted:false,run};
        if(q?.fingerprint===m.fingerprint&&q.documentId===(sender.documentId||null))return {accepted:true,run};
        inflight.get(id)?.abort();delete run.review;
        run.videoQuiz={id:crypto.randomUUID(),frameId:sender.frameId,documentId:sender.documentId||null,epoch:f.epoch,fingerprint:m.fingerprint,phase:'answering',since:Date.now(),lastSeen:Date.now()};
        log('检测到视频内弹题，暂停播放并调用 AI');
    }else{
        if(!q||q.id!==m.videoQuizId||q.frameId!==sender.frameId||q.documentId!==(sender.documentId||null))return {accepted:false,run};
        if(m.event==='SEEN'){q.lastSeen=Date.now();
        }else if(m.event==='SUBMIT'&&q.phase==='answering'&&!run.review&&!inflight.has(id)){
            q.phase='submitted';q.since=Date.now();log('视频弹题已选择，提交并等待播放器确认');
        }else if(m.event==='CONTINUE'&&q.phase==='submitted'&&!q.continueClicked){q.continueClicked=true;
        }else if(m.event==='MANUAL'&&q.phase==='submitted'){
            q.phase='answering';q.since=Date.now();delete q.continueClicked;
            run.review={id:crypto.randomUUID(),frameId:sender.frameId,videoQuizId:q.id,label:'视频弹题',answers:[],confidence:0,decision:'manual',deadline:0,defaultChoice:'no',notice:'播放器尚未接受答案，请在弹题内调整选择，再点击“已选好，继续”。'};
            log('视频弹题未通过，保持任务并等待手动调整');
        }else if(m.event==='CLOSE'){
            inflight.get(id)?.abort();delete run.videoQuiz;delete run.review;f.since=Date.now();log('视频弹题已关闭，继续播放当前视频');
        }else return {accepted:false,run};
    }
    await setRun(id,run);return {accepted:true,run};
}
