/* Route recovery belongs to the worker: unknown destinations may have no content script. */
const recoveryTimers=new Map();
const recoveryAlarm=id=>'ads-recovery-'+id;
function scheduleRecovery(id,deadline){
    clearTimeout(recoveryTimers.get(id));
    recoveryTimers.set(id,setTimeout(()=>serial(()=>finishRecovery(id)),Math.max(0,deadline-Date.now())+50));
    chrome.alarms?.create(recoveryAlarm(id),{when:deadline});
}
async function cancelRecovery(id,run){
    clearTimeout(recoveryTimers.get(id));recoveryTimers.delete(id);await chrome.alarms?.clear(recoveryAlarm(id));
    if(run)delete run.recovery;
}
async function beginRecovery(id,run,url){
    if(run.recovery||run.external||!run.flow)return;
    const target=run.flow.homeUrl||ADSCatalog.info(run.scope)?.homeUrl;
    if(!target||!ADSCatalog.same(run.scope,target))return;
    const f=run.flow,seconds=run.zhsUnknownReturnSeconds??20;
    run.recovery={target,deadline:Date.now()+seconds*1000,fromKind:ADSCatalog.info(url)?.kind||'unknown',previousPhase:f.phase};
    run.pageKind=run.recovery.fromKind;
    inflight.get(id)?.abort();delete run.review;
    f.phase='returnUnknown';f.epoch++;f.revision++;f.since=Date.now();
    run.logs.push(`遇到${run.recovery.fromKind==='overview'?'课程目录':'未适配页面'}，等待 ${seconds} 秒后返回课程继续`);run.logs=run.logs.slice(-30);
    await setRun(id,run);scheduleRecovery(id,run.recovery.deadline);
    try{await chrome.tabs.sendMessage(id,{type:'CX_AI_CANCEL_LOCAL'});}catch{}
}
async function resumeRecovered(id,run,url){
    const f=run.flow,task=f.task;
    // A repeatedly failing resource is skipped, never reported as completed.
    if(task){
        run.routeFailures??={};const count=run.routeFailures[task.key]=(run.routeFailures[task.key]||0)+1;
        if(count>=2&&!run.results?.[task.key]){
            run.results??={};run.results[task.key]={status:'skipped',label:task.label,evidence:'两次进入未适配页面，返回后继续其他任务',at:Date.now()};
            run.skipped=(run.skipped||0)+1;run.logs.push('重复跳转的任务已保留未完成状态并跳过：'+task.label);
        }
    }
    await cancelRecovery(id,run);
    f.phase='plan';f.epoch++;f.revision++;f.since=Date.now();
    for(const key of ['task','nav','submitClicked','confirmations','quizSubmitted'])delete f[key];
    delete run.review;run.scope=url;run.pageKind=ADSCatalog.info(url)?.kind||'unknown';
    run.logs.push('已返回课程，重新核验进度并继续');run.logs=run.logs.slice(-30);await setRun(id,run);
}
async function observeStudyPage(id,run,url){
    if(!run.active||run.external)return;
    const info=ADSCatalog.info(url);
    if(info&&!ADSCatalog.same(run.scope,url)){
        run.logs.push('已停止：已切换到另一课程');await setRun(id,run);await stop(id);return;
    }
    if(!info||info.kind==='overview'){await beginRecovery(id,run,url);return;}
    if(run.recovery){await resumeRecovered(id,run,url);return;}
    run.scope=url;run.pageKind=info.kind;
    if(info.kind==='learn'&&run.flow&&!run.flow.homeUrl)run.flow.homeUrl=info.homeUrl;
    await setRun(id,run);
}
async function finishRecovery(id){
    const run=await getRun(id),recovery=run?.recovery;
    if(!run?.active||!recovery)return;
    if(Date.now()<recovery.deadline){scheduleRecovery(id,recovery.deadline);return;}
    let tab;try{tab=await chrome.tabs.get(id);}catch{await stop(id);return;}
    const info=ADSCatalog.info(tab.url);
    if(info&&ADSCatalog.same(run.scope,tab.url)&&info.kind!=='overview'){await resumeRecovered(id,run,tab.url);return;}
    if(info&&!ADSCatalog.same(run.scope,tab.url)){await observeStudyPage(id,run,tab.url);return;}
    try{
        await chrome.tabs.update(id,{url:recovery.target});
        // Keep the checkpoint until a real page observation confirms the return.
        recovery.deadline=Date.now()+15000;await setRun(id,run);scheduleRecovery(id,recovery.deadline);
    }catch{
        recovery.deadline=Date.now()+30000;run.logs.push('暂未能返回课程，30 秒后重试');run.logs=run.logs.slice(-30);
        await setRun(id,run);scheduleRecovery(id,recovery.deadline);
    }
}
chrome.alarms?.onAlarm.addListener(alarm=>{
    if(/^ads-recovery-\d+$/.test(alarm.name))serial(()=>finishRecovery(Number(alarm.name.slice(13))));
});
