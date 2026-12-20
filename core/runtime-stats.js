/* Checkpointed active-tab time, including API/review waits; never a course-credit claim. */
const RUNTIME_KEY='ads_runtime_stats';
const runtimeDay=ms=>{const d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function runtimeDelta(entry,now){return Math.max(0,Math.min(90000,now-entry.at));}
function runtimeAddDays(days,from,ms){
    while(ms>0){const d=new Date(from);d.setHours(24,0,0,0);const n=Math.min(ms,d.getTime()-from);days[runtimeDay(from)]=(days[runtimeDay(from)]||0)+n;from+=n;ms-=n;}
}
async function runtimeData(){return (await chrome.storage.local.get(RUNTIME_KEY))[RUNTIME_KEY]||{totalMs:0,days:{},platforms:{},active:{}};}
async function runtimePulse(id,run,{end=false,force=false,now=Date.now()}={}){
    if(!run?.id)return;const data=await runtimeData();let entry=data.active[id];
    if(!entry||entry.runId!==run.id){if(!run.active||end)return;entry={runId:run.id,at:now,elapsedMs:0,platform:run.platform};data.active[id]=entry;force=true;}
    if(!force&&!end&&now-entry.at<15000)return;
    const ms=runtimeDelta(entry,now);data.totalMs+=ms;runtimeAddDays(data.days,entry.at,ms);
    data.platforms[entry.platform]=(data.platforms[entry.platform]||0)+ms;entry.elapsedMs+=ms;entry.at=now;
    run.elapsedMs=entry.elapsedMs;
    if(end)delete data.active[id];
    const keys=Object.keys(data.days).sort();for(const key of keys.slice(0,-90))delete data.days[key];
    await chrome.storage.local.set({[RUNTIME_KEY]:data});
}
async function runtimeView(id,run,now=Date.now()){
    const data=await runtimeData(),days={...data.days};let extra=0;
    for(const entry of Object.values(data.active)){const ms=runtimeDelta(entry,now);extra+=ms;runtimeAddDays(days,entry.at,ms);}
    const entry=data.active[id],current=entry&&entry.runId===run?.id?entry.elapsedMs+runtimeDelta(entry,now):run?.elapsedMs||0;
    return {sessionMs:current,todayMs:days[runtimeDay(now)]||0,totalMs:data.totalMs+extra,platforms:data.platforms};
}
// A previous browser session must not keep adding time after a restart.
async function runtimeReconcile(){const data=await runtimeData(),sessions=await chrome.storage.session.get(null);let changed=false;
    for(const [id,entry] of Object.entries(data.active))if(!sessions[runKey(id)]?.active||sessions[runKey(id)].id!==entry.runId){delete data.active[id];changed=true;}
    if(changed)await chrome.storage.local.set({[RUNTIME_KEY]:data});
}
