/* Missing vision configuration holds the current question instead of skipping the card. */
async function inputRequiredUpdate(m,sender){
    const id=sender.tab.id,run=await getRun(id),f=run?.flow;
    if(!run?.active||run.platform!=='chaoxing'||!run.continuous||run.id!==m.runId||sender.frameId===0||
        !answerContext(run,m,sender)||run.review||inflight.has(id)||!['font','image'].includes(m.reason))return {accepted:false};
    if((await loadConfig()).vision)return {accepted:false};
    const old=run.inputRequired;
    if(old&&old.frameId!==sender.frameId&&Date.now()-old.lastSeen<30000)return {accepted:false};
    const message=(m.reason==='font'?'本题使用学习通自定义字体，直接读取会乱码。':'本题包含图片，需要视觉输入。')+
        '请在设置 → API 配置开启视觉输入，并配置支持图片的视觉模型；保存后自动继续当前题。';
    if(!old||old.epoch!==f.epoch||old.videoQuizId!==run.videoQuiz?.id){
        run.logs.push('等待视觉配置：'+message);run.logs=run.logs.slice(-30);
    }
    run.inputRequired={reason:m.reason,message,epoch:f.epoch,frameId:sender.frameId,documentId:sender.documentId||null,
        videoQuizId:run.videoQuiz?.id,lastSeen:Date.now()};
    await setRun(id,run);return {accepted:true};
}
async function refreshInputRequired(id,run){
    const input=run?.inputRequired;if(!input)return;
    const valid=run.active&&run.flow?.epoch===input.epoch&&run.videoQuiz?.id===input.videoQuizId&&
        (run.flow.phase==='quiz'||run.flow.phase==='media'&&run.videoQuiz?.phase==='answering');
    if(!valid||Date.now()-input.lastSeen>30000){
        delete run.inputRequired;if(run.flow)run.flow.since=Date.now();await setRun(id,run);
    }
}
