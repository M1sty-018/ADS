/* Only a newly created child with the armed source tab can be closed. */
const externalTimers=new Map();
const externalAlarm=id=>'ads-external-'+id;
async function armExternal(m,sender){
    const id=sender.tab.id,run=await getRun(id),f=run?.flow;
    if(sender.frameId!==0||run?.platform!=='zhihuishu-ai'||!run.active||run.id!==m.runId||f?.epoch!==m.epoch||f.phase!=='opening'||f.task?.kind!=='external'||run.external)return {accepted:false};
    run.external={runId:run.id,epoch:f.epoch,source:sender.url,armedAt:Date.now(),deadline:Date.now()+10000,childId:null};
    f.phase='external';f.since=Date.now();f.revision++;await setRun(id,run);
    // A short foreground timer plus a persisted alarm survives worker suspension.
    chrome.alarms?.create(externalAlarm(id),{when:Date.now()+30000});
    clearTimeout(externalTimers.get(id));externalTimers.set(id,setTimeout(()=>serial(()=>finishExternal(id)),10000));
    return {accepted:true,run};
}
async function finishExternal(id){
    const run=await getRun(id),x=run?.external;
    if(!run?.active||!x||x.runId!==run.id)return;
    if(Date.now()<x.deadline)return;
    if(Number.isInteger(x.childId)){try{await chrome.tabs.remove(x.childId);}catch{}}
    try{
        const tab=await chrome.tabs.get(id);
        // Without external host permission Chrome omits url. Restore only the armed tab.
        if(!tab.url||!ADSCatalog.same(x.source,tab.url))await chrome.tabs.update(id,{url:x.source,active:true});
        else await chrome.tabs.update(id,{active:true});
    }catch{await stop(id);return;}
    delete run.external;run.flow.phase='verifying';run.flow.since=Date.now();run.flow.revision++;
    run.logs.push(x.childId!=null?'已关闭本次外链页面，返回核验资源完成状态':'已返回课程，核验资源完成状态');run.logs=run.logs.slice(-30);
    await setRun(id,run);await chrome.alarms?.clear(externalAlarm(id));clearTimeout(externalTimers.get(id));externalTimers.delete(id);
}
async function cancelExternal(id,run){
    clearTimeout(externalTimers.get(id));externalTimers.delete(id);await chrome.alarms?.clear(externalAlarm(id));
    if(Number.isInteger(run?.external?.childId)){try{await chrome.tabs.remove(run.external.childId);}catch{}}
    if(run)delete run.external;
}
chrome.tabs.onCreated?.addListener(tab=>serial(async()=>{
    if(!Number.isInteger(tab.openerTabId))return;
    const run=await getRun(tab.openerTabId),x=run?.external;
    if(!run?.active||!x||x.childId!==null||Date.now()-x.armedAt>10000||tab.id===tab.openerTabId)return;
    if(tab.url&&!/^https?:|^about:blank$/.test(tab.url))return;
    x.childId=tab.id;x.deadline=Date.now()+1000;await setRun(tab.openerTabId,run);
    clearTimeout(externalTimers.get(tab.openerTabId));externalTimers.set(tab.openerTabId,setTimeout(()=>serial(()=>finishExternal(tab.openerTabId)),1100));
}));
chrome.alarms?.onAlarm.addListener(alarm=>{
    if(/^ads-external-\d+$/.test(alarm.name))serial(()=>finishExternal(Number(alarm.name.slice(13))));
});
