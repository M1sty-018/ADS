/* Explicit fields only: no config, raw model responses, course URL, cookies or account IDs. */
async function cleanLogs(logs){
    const secret=(await loadConfig()).apiKey;
    return (logs||[]).slice(-30).map(line=>{
        let text=String(line);if(secret)text=text.split(secret).join('[密钥已隐藏]');
        return text.replace(/https?:\/\/[^\s<>"']+/g,'[链接已隐藏]').replace(/\bBearer\s+\S+/gi,'Bearer [已隐藏]').replace(/\b(?:sk-[\w-]+|(?:api[_-]?key|token|password)\s*[:=]\s*\S+)/gi,'[凭据已隐藏]');
    });
}
async function diagnostics(id){
    const run=await getRun(id),f=run?.flow;
    return {schemaVersion:1,version:chrome.runtime.getManifest?.().version||'5.8.0',displayVersion:'RC1.3.0',capturedAt:new Date().toISOString(),
        active:!!run?.active,platform:run?.platform||null,pageKind:run?.pageKind||ADSCatalog.info(run?.scope)?.kind||null,
        phase:f?.phase||null,epoch:f?.epoch??null,startedAt:run?.started||null,taskKind:f?.task?.kind||null,
        pendingApi:inflight.has(id),awaitingReview:!!run?.review,externalReturnPending:!!run?.external,
        awaitingInput:run?.inputRequired?.reason||null,
        videoQuiz:run?.videoQuiz?{phase:run.videoQuiz.phase,since:run.videoQuiz.since}:null,
        recovery:run?.recovery?{previousPhase:run.recovery.previousPhase,fromKind:run.recovery.fromKind,deadline:run.recovery.deadline}:null,
        runtime:await runtimeView(id,run),platformChoice:run?.platformChoice||'auto',
        counts:{completed:Object.values(run?.results||{}).filter(r=>r.status==='completed').length,skipped:run?.skipped||0},
        caches:{
            answerCache:typeof answerCacheStats==='function'?(await answerCacheStats()).count:0,
            fallbackCache:typeof fallbackCacheStats==='function'?(await fallbackCacheStats()).count:0
        },
        clientErrors:await clientErrors(id),logs:await cleanLogs(run?.logs)};
}
async function clientErrors(id){return (await chrome.storage.session.get('ads_client_errors_'+id))['ads_client_errors_'+id]||[];}
async function recordClientError(id,message){
    const text=(await cleanLogs([String(message||'页面异常').slice(0,500)]))[0],entries=await clientErrors(id);
    if(entries.at(-1)?.message===text&&Date.now()-entries.at(-1).at<60000)return;
    entries.push({at:Date.now(),message:text});await chrome.storage.session.set({['ads_client_errors_'+id]:entries.slice(-30)});
}
