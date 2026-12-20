'use strict';
const get=id=>document.getElementById(id);
let busy=false,lastLogs='';
const PHASE_NAMES={plan:'准备任务',opening:'切换资源',media:'播放视频',document:'阅读资料',external:'外链核验',quizOpening:'进入练习',questionOpening:'切换题目',quiz:'AI 答题',submitting:'提交答案',result:'等待结果',verifying:'核验完成',cardDone:'继续下一步',next:'切换下一节',returning:'返回知识点',returnUnknown:'等待返回课程',recovering:'异常恢复等待',waiting:'等待人工处理',unknown:'动态识别页面'};
let latestLogLines=[];
async function send(type){const r=await chrome.runtime.sendMessage({type});if(!r?.ok)throw new Error(r?.error||'日志连接中断');return r;}
async function refresh(){
    if(busy)return;busy=true;
    try{
        const {session,runtime,theme,clientErrors=[]}=await send('CX_ADS_LOGS_GET');ADSTheme.apply(theme);get('runtimeStats').textContent='本次 '+ADSTheme.duration(runtime?.sessionMs)+' · 今日 '+ADSTheme.duration(runtime?.todayMs)+' · 累计 '+ADSTheme.duration(runtime?.totalMs);
        get('log-error').hidden=true;
        const phaseText=session?.active&&session?.phase?` · ${PHASE_NAMES[session.phase]||session.phase}`:'';
        get('run-state').textContent=(session?.active?'正在运行':session?'运行已停止':'尚未开始')+phaseText;
        get('run-state').dataset.active=String(!!session?.active);
        get('run-started').textContent=session?'开始于 '+new Date(session.started).toLocaleString():'';
        const logs=[...(session?.logs||[]),...clientErrors.map(e=>'[页面错误 '+new Date(e.at).toLocaleTimeString()+'] '+e.message)],key=JSON.stringify(logs);
        latestLogLines=logs;
        if(key!==lastLogs){lastLogs=key;get('entries').replaceChildren(...logs.map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));}
        get('empty').hidden=logs.length>0;
        const latestDiagnostics=(await send('ADS_DIAGNOSTICS_GET')).diagnostics;
        get('diagnostics').textContent=JSON.stringify(latestDiagnostics,null,2);
    }catch(e){get('log-error').hidden=false;get('log-error').textContent=e.message;}
    finally{busy=false;}
}
get('back').onclick=async()=>{try{await send('CX_ADS_BACK');}catch{get('log-error').hidden=false;get('log-error').textContent='原课程标签页已关闭，请重新打开课程。';}};
get('refresh').onclick=refresh;
get('copy-logs').onclick=async()=>{
    try{
        await navigator.clipboard.writeText(latestLogLines.length?latestLogLines.join('\n'):'暂无运行记录');
        const btn=get('copy-logs');btn.textContent='已复制';setTimeout(()=>{btn.textContent='复制日志';},1500);
    }catch(e){get('log-error').hidden=false;get('log-error').textContent='复制失败：'+e.message;}
};
get('export-diagnostics').onclick=async()=>{try{const data=(await send('ADS_DIAGNOSTICS_GET')).diagnostics;const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ADS-RC1.3.0-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){get('log-error').hidden=false;get('log-error').textContent=e.message;}};
refresh();setInterval(refresh,2000);
