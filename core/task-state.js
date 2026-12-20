/* Persisted task transitions. Platform adapters supply observations, never API credentials. */
async function adsFlowUpdate(m,sender){
    const id=sender.tab.id,run=await getRun(id),f=run?.flow;
    if(sender.frameId!==0||run?.platform!=='zhihuishu-ai'||!run.active||run.id!==m.runId||!f||f.epoch!==m.epoch||f.revision!==m.revision)return {accepted:false,run};
    const info=ADSCatalog.info(sender.url);
    if(!info||!ADSCatalog.same(run.scope,sender.url))return {accepted:false,run};
    const now=Date.now(),log=t=>{run.logs.push(t);run.logs=run.logs.slice(-30);};
    const advance=phase=>{f.phase=phase;f.since=now;f.epoch++;delete run.review;};
    const record=(status,evidence)=>{if(f.task){run.results??={};run.results[f.task.key]={status,label:f.task.label,evidence:String(evidence||'').slice(0,200),at:now};}};
    let accepted=false;
    if(m.event==='TASK'&&['plan','cardDone'].includes(f.phase)){
        const t=m.task;
        if(!t||!['video','document','external','quiz','unknown'].includes(t.kind)||typeof t.key!=='string'||t.key.length>500||typeof t.label!=='string'||t.label.length>250||t.nodeId!==info.nodeId)return {accepted:false,run};
        f.task={key:t.key,label:t.label,kind:t.kind,nodeId:t.nodeId,index:Number.isInteger(t.index)?t.index:-1};
        f.nodeId=info.nodeId;f.homeUrl=info.homeUrl;f.nodeTitle=String(m.nodeTitle||'').slice(0,200);delete f.submitClicked;delete f.confirmations;delete f.nav;delete f.quizSubmitted;
        advance(t.kind==='quiz'?'quizOpening':'opening');log('处理：'+t.label);accepted=true;
    }else if(m.event==='STAGE'){
        const allowed={opening:['media','document','verifying'],quizOpening:['quiz'],questionOpening:['quiz'],media:['verifying'],document:['verifying'],external:['verifying'],waiting:[f.waitPhase]};
        if(allowed[f.phase]?.includes(m.phase)){advance(m.phase);accepted=true;}
    }else if(m.event==='RESOURCE_DONE'&&['opening','media','document','external','verifying'].includes(f.phase)&&!run.external&&typeof m.evidence==='string'&&m.evidence.trim()){
        record('completed',m.evidence);advance('cardDone');log('已核验完成：'+f.task.label);accepted=true;
    }else if(m.event==='QUESTION_NEXT'&&f.phase==='quiz'&&!run.review){
        f.previousQuestion=String(m.fingerprint||'').slice(0,30000);advance('questionOpening');accepted=true;
    }else if(m.event==='READY'&&f.phase==='quiz'&&!run.review){advance('submitting');f.ownerFrame=0;accepted=true;
        // Keep the same epoch for the final answer check in AIRunner.
        f.epoch--;
    }else if(m.event==='SUBMIT'&&f.phase==='submitting'&&!f.submitClicked){f.submitClicked=true;f.since=now;accepted=true;
    }else if(m.event==='CONFIRM'&&['submitting','result'].includes(f.phase)&&f.submitClicked){
        const key=String(m.dialogKey||'');
        if(key&&key.length<250&&!f.confirmations?.[key]&&Object.keys(f.confirmations||{}).length<5){f.confirmations={...f.confirmations,[key]:true};f.phase='result';f.since=now;accepted=true;}
    }else if(m.event==='QUIZ_DONE'&&['quiz','submitting','result'].includes(f.phase)){
        run.attempts??={};run.attempts[info.nodeId]=(run.attempts[info.nodeId]||0)+1;
        f.quizSubmitted=true;advance('returning');log('已确认练习结果，返回知识点核验掌握度');accepted=true;
    }else if(m.event==='NAVIGATE'&&['quizOpening','returning','next'].includes(f.phase)){
        if(!['quiz','home','node'].includes(m.mode))return {accepted:false,run};
        f.nav={mode:m.mode,source:sender.url,at:now};f.since=now;accepted=true;
    }else if(m.event==='RETURNED'&&f.phase==='returning'&&info.kind==='learn'&&info.nodeId===f.nodeId){
        advance('cardDone');delete f.nav;accepted=true;
    }else if(m.event==='QUIZ_VERIFIED'&&['plan','cardDone'].includes(f.phase)){
        const key='quiz:'+info.nodeId;run.results??={};run.results[key]={status:m.passed?'completed':'skipped',label:'知识点练习',evidence:String(m.evidence||'').slice(0,200),at:now};
        if(!m.passed){run.skipped=(run.skipped||0)+1;log('掌握度仍未达目标，已保留记录并继续后续知识点');}accepted=true;
    }else if(m.event==='NEXT_NODE'&&['plan','cardDone'].includes(f.phase)){
        f.nodeId=info.nodeId;f.nodeTitle=String(m.title||'').slice(0,200);f.nextTitle=String(m.nextTitle||'').slice(0,200);f.nextIndex=m.nextIndex;f.homeUrl=info.homeUrl;
        advance('next');delete f.nav;accepted=true;
    }else if(m.event==='NODE_OPENED'&&f.phase==='next'&&info.kind==='learn'&&info.nodeId!==f.nodeId){
        advance('plan');f.nodeId=info.nodeId;f.homeUrl=info.homeUrl;delete f.task;delete f.nav;accepted=true;
    }else if(m.event==='RESET_NODE'&&info.kind==='learn'&&f.nodeId&&f.nodeId!==info.nodeId&&!run.external){
        if(inflight.has(id)){inflight.get(id).abort();inflight.delete(id);}
        advance('plan');f.nodeId=info.nodeId;f.homeUrl=info.homeUrl;delete f.task;delete f.nav;log('知识点已切换，重新识别当前任务');accepted=true;
    }else if(m.event==='WAIT'&&f.phase!=='waiting'){
        f.waitPhase=f.phase;f.phase='waiting';f.waitReason=String(m.reason||'等待页面恢复').slice(0,200);log(f.waitReason);accepted=true;
    }else if(['RECOVER','REVIEW_LOST'].includes(m.event)&&f.phase!=='recovering'&&(!run.review||m.event==='REVIEW_LOST')&&!inflight.has(id)){
        f.recoverFrom=f.phase;f.recoverSkipNode=!!m.skipNode;f.recoverReason=String(m.reason||'页面未识别').slice(0,250);f.recoverUntil=now+(run.pageWaitSeconds??30)*1000;advance('recovering');log('等待继续：'+f.recoverReason);accepted=true;
    }else if(m.event==='RECOVER_ADVANCE'&&f.phase==='recovering'&&now>=f.recoverUntil&&!run.external){
        if(f.recoverSkipNode){run.results??={};run.results['node:'+info.nodeId]={status:'skipped',evidence:f.recoverReason,at:now};}
        else record('skipped',f.recoverReason);
        run.skipped=(run.skipped||0)+1;log('已跳过并保留未完成状态：'+f.recoverReason);
        advance(info.kind==='learn'?'cardDone':'returning');accepted=true;
    }else if(m.event==='FINISH'&&f.phase==='next'){
        run.finished=true;log('已到课程末尾。'+(run.skipped?`有 ${run.skipped} 项未完成或已跳过，请查看日志。`:'所有本次处理项目已核验。'));
        await setRun(id,run);await stop(id);return {accepted:true,run:await getRun(id)};
    }else if(m.event==='PAUSE'){
        log('已停止：'+String(m.reason||'需要检查页面').slice(0,250));await setRun(id,run);await stop(id);return {accepted:true,run:await getRun(id)};
    }
    if(accepted){f.revision++;await setRun(id,run);}
    return {accepted,run};
}
