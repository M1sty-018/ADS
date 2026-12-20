'use strict';const get=id=>document.getElementById(id);let snapshot=null;
async function send(m){const r=await chrome.runtime.sendMessage(m);if(!r?.ok)throw new Error(r?.error||'扩展未响应');return r;}
async function task(fn){for(const id of ['capture','analyze','validate','saveRules'])get(id).disabled=true;try{await fn();}catch(e){get('status').textContent=e.message;}finally{for(const id of ['capture','analyze','validate','saveRules'])get(id).disabled=false;get('analyze').disabled=!snapshot;}}
function results(check){get('validation').textContent=JSON.stringify({通过:check.valid,问题:check.issues,题目:check.questions,视频:check.videos,控件:check.controls},null,2);}
async function capture(){snapshot=null;const r=await send({type:'ADS_LAB_CAPTURE'});snapshot=r;get('snapshot').value=r.html;get('siteTitle').textContent=r.site.name;ADSTheme.apply(r.theme);get('captureNote').textContent=(r.truncated?'页面较长，摘要已截断。':'摘要已读取。')+(r.frames?` 检测到 ${r.frames} 个 iframe，其内容未上传。`:'');if(r.site.rules)get('rules').value=JSON.stringify(r.site.rules,null,2);get('status').textContent=r.site.preset==='gzhu'?'已内置此站点的视频与课程目录适配，可返回课程直接开始。题目规则可在实际题目页继续分析。':'请检查摘要，点击发送后才调用模型。';}
get('capture').onclick=()=>task(capture);
get('analyze').onclick=()=>task(async()=>{get('status').textContent='正在请求已配置的模型…';const r=await send({type:'ADS_LAB_ANALYZE',token:snapshot.token,html:snapshot.html});get('rules').value=JSON.stringify(r.rules,null,2);results(r);get('status').textContent='规则已生成，请检查匹配结果再保存。';});
get('validate').onclick=()=>task(async()=>{results(await send({type:'ADS_LAB_VALIDATE',rules:JSON.parse(get('rules').value)}));get('status').textContent='本地检查完成，未点击页面控件。';});
get('saveRules').onclick=()=>task(async()=>{results(await send({type:'ADS_LAB_SAVE',rules:JSON.parse(get('rules').value)}));get('status').textContent='已保存。回到目标页面点击开始运行；该网站原运行任务已停止。';});
task(capture);
