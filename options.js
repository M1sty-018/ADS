'use strict';
const get=id=>document.getElementById(id);
const fields=Object.keys(AICore.defaults).filter(key=>key!=='minConfidence');
const savedKeyMask='••••••••••••';
let keyIsPlaceholder=false;
get('apiKey').addEventListener('input',()=>{keyIsPlaceholder=false;get('keyState').textContent='尚未保存更改';});
get('apiKey').addEventListener('focus',()=>{if(keyIsPlaceholder)get('apiKey').select();});
get('toggleKey').onclick=()=>{
    const input=get('apiKey'),show=input.type==='password';
    if(show&&keyIsPlaceholder){status('已保存密钥出于安全不回显明文；输入新密钥时可点击“显示”核对。');return;}
    input.type=show?'text':'password';
    get('toggleKey').textContent=show?'隐藏':'显示';
};
async function send(message){const r=await chrome.runtime.sendMessage(message);if(!r?.ok)throw new Error(r?.error||'扩展连接失败');return r;}
function fill(c){for(const key of fields){if(c[key]===undefined)continue;const el=get(key);if(el.type==='checkbox')el.checked=c[key];else el.value=c[key];}if(c.apiKey!==undefined)keyIsPlaceholder=false;visionState();}
function visionState(){get('visionState').textContent=get('vision').checked?'已开启 · 图片题使用 '+(get('visionModel').value.trim()||get('model').value.trim()||'高级设置中的视觉模型')+'；修改后请保存。':'未开启 · 学习通字体编码题会等待配置；可在高级设置指定视觉模型。';}
for(const id of ['vision','visionModel','model'])get(id).addEventListener('input',visionState);
function read(){const c={};for(const key of fields){const el=get(key);c[key]=el.type==='checkbox'?el.checked:el.value;}if(keyIsPlaceholder&&c.apiKey===savedKeyMask)c.apiKey='';const config=AICore.config(c);delete config.minConfidence;return config;}
function keyState(hasKey){get('keyState').textContent=hasKey?'密钥已保存 · 以密码形式显示':'尚未保存密钥';if(hasKey&&!get('apiKey').value){get('apiKey').value=savedKeyMask;keyIsPlaceholder=true;}}
function status(text){get('status').textContent=text;}
async function task(button,fn){button.disabled=true;try{await fn();}catch(e){status(e.message);}finally{button.disabled=false;}}
const tabs=[...document.querySelectorAll('.settings-nav [role="tab"]')];
function showPage(tab){for(const item of tabs){const selected=item===tab;item.setAttribute('aria-selected',String(selected));item.tabIndex=selected?0:-1;get(item.getAttribute('aria-controls')).hidden=!selected;}}
for(const tab of tabs){tab.onclick=()=>showPage(tab);tab.onkeydown=event=>{const index=tabs.indexOf(tab);let next;if(event.key==='ArrowRight')next=tabs[(index+1)%tabs.length];if(event.key==='ArrowLeft')next=tabs[(index+tabs.length-1)%tabs.length];if(event.key==='Home')next=tabs[0];if(event.key==='End')next=tabs.at(-1);if(next){event.preventDefault();showPage(next);next.focus();}};}
get('preset').onchange=()=>{if(get('preset').value==='deepseek'){fill(AICore.defaults);status('已载入 DeepSeek 官方预设，请填写密钥并保存。');}else{fill({baseUrl:'',model:'',visionModel:'',apiKey:'',vision:false,thinking:'default'});get('apiAdvanced').open=true;get('baseUrl').focus();status('请在高级设置填写兼容接口地址和模型；支持图片时再启用视觉输入。');}};
get('save').onclick=()=>task(get('save'),async()=>{
    let c;try{c=read();}catch(e){get('apiAdvanced').open=true;throw e;}
    // Called directly from the button gesture, before unrelated async operations.
    const granted=await chrome.permissions.request({origins:[new URL(c.baseUrl).origin+'/*']});
    if(!granted)throw new Error('未获得该 API 域名的访问权限');
    const result=await send({type:'CX_AI_CONFIG_SAVE',config:c,clearKey:get('clearKey').checked});
    if(get('clearKey').checked){get('apiKey').value='';keyIsPlaceholder=false;}
    keyState(result.hasKey);get('clearKey').checked=false;status(result.resumed?'已保存。等待视觉配置的课程已自动继续。':'已保存。可以测试连接，或回到课程页的 ADS 面板启动。');
});
get('test').onclick=()=>task(get('test'),async()=>{status('正在使用已保存配置测试…');const r=await send({type:'CX_AI_CHAT',prompt:'连接测试，请只回复：连接成功'});status('API 已返回：'+r.text);});
get('chat').onclick=()=>task(get('chat'),async()=>{get('reply').textContent='正在等待回复…';try{get('reply').textContent=(await send({type:'CX_AI_CHAT',prompt:get('prompt').value})).text;}catch(e){get('reply').textContent=e.message;throw e;}});
get('import').onclick=()=>get('importFile').click();
get('importFile').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;if(file.size>65536)throw new Error('配置文件不能超过 64 KB');const parsed=JSON.parse(await file.text()),c=AICore.config(parsed);fill(c);get('preset').value=new URL(c.baseUrl).hostname==='api.deepseek.com'?'deepseek':'custom';get('apiAdvanced').open=true;status('API 配置已填入表单，检查后点击“授权并保存”。置信度规则请在“置信度”页面单独设置。');}catch(e){status('导入失败：'+e.message);}event.target.value='';};
get('export').onclick=()=>{try{const c=read();delete c.apiKey;const url=URL.createObjectURL(new Blob([JSON.stringify(c,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ADS-api-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){status(e.message);}};
send({type:'CX_AI_CONFIG_GET'}).then(({config})=>{fill(config);keyState(config.hasKey);get('preset').value=new URL(config.baseUrl).hostname==='api.deepseek.com'?'deepseek':'custom';status(config.hasKey?'已保存密钥。重新打开时显示占位掩码；直接保存会保留原密钥，输入新密钥可替换。':'请填写 API Key，授权并保存后即可使用。');}).catch(e=>status(e.message));

get('adsAutoSelect').onchange=()=>{if(!get('adsAutoSelect').checked)get('adsContinuous').checked=false;};
get('adsContinuous').onchange=()=>{if(get('adsContinuous').checked)get('adsAutoSelect').checked=true;};
get('savePreferences').onclick=async()=>{
    get('savePreferences').disabled=true;
    try{await send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:get('theme').value,autoSelect:get('adsAutoSelect').checked,continuous:get('adsContinuous').checked,aiFallback:get('adsAiFallback').checked,answerCache:get('adsAnswerCache').checked,autoCollapseSeconds:Number(get('autoCollapseSeconds').value),pageWaitSeconds:Number(get('pageWaitSeconds').value)}});get('preferencesStatus').textContent='已保存。外观立即生效，其他运行设置下次开始时生效。';}
    catch(e){get('preferencesStatus').textContent=e.message;}
    finally{get('savePreferences').disabled=false;}
};
get('saveConfidence').onclick=async()=>{
    get('saveConfidence').disabled=true;
    try{
        if(!get('minConfidence').value||!get('lowConfidenceSeconds').value)throw new Error('请填写置信度阈值和等待时间');
        await send({type:'CX_ADS_PREFS_SAVE',preferences:{minConfidence:Number(get('minConfidence').value),lowConfidenceSeconds:Number(get('lowConfidenceSeconds').value),lowConfidenceDefault:get('lowConfidenceDefault').value}});
        get('confidenceStatus').textContent='已保存，下次开始运行时生效；当前任务继续运行。';
    }catch(e){get('confidenceStatus').textContent=e.message;}
    finally{get('saveConfidence').disabled=false;}
};
for(const button of document.querySelectorAll('[data-platform]'))button.onclick=()=>{get('platform-list').hidden=true;get('platform-'+button.dataset.platform).hidden=false;};
for(const button of document.querySelectorAll('.platform-back'))button.onclick=()=>{get('platform-list').hidden=false;get('platform-cx').hidden=true;get('platform-zhs').hidden=true;};
for(const platform of ['cx','zhs'])get('save-'+platform).onclick=async()=>{
    const button=get('save-'+platform),message=get(platform+'Status');button.disabled=true;
    try{const preferences=platform==='cx'?{cxVideoSpeed:Number(get('cxVideoSpeed').value)}:{zhsAutoMaxSpeed:get('zhsAutoMaxSpeed').checked,zhsVideoSpeed:Number(get('zhsVideoSpeed').value),zhsUnknownReturnSeconds:Number(get('zhsUnknownReturnSeconds').value),zhsIncludeOptional:get('zhsIncludeOptional').checked,zhsIncludeOptionalModules:get('zhsIncludeOptionalModules').checked,zhsMasteryTarget:Number(get('zhsMasteryTarget').value)};
        await send({type:'CX_ADS_PREFS_SAVE',preferences});message.textContent='已保存，下次开始运行时生效。';
    }catch(e){message.textContent=e.message;}finally{button.disabled=false;}
};
send({type:'CX_ADS_PREFS_GET'}).then(({preferences:p})=>{get('theme').value=p.theme;ADSTheme.apply(p.theme);get('platformChoice').value=p.platformChoice;get('adsAutoSelect').checked=p.autoSelect;get('adsContinuous').checked=p.continuous;get('adsAiFallback').checked=p.aiFallback!==false;get('adsAnswerCache').checked=p.answerCache===true;get('minConfidence').value=p.minConfidence;get('lowConfidenceSeconds').value=p.lowConfidenceSeconds;get('lowConfidenceDefault').value=p.lowConfidenceDefault;get('autoCollapseSeconds').value=p.autoCollapseSeconds;get('pageWaitSeconds').value=p.pageWaitSeconds;get('zhsIncludeOptional').checked=p.zhsIncludeOptional;get('zhsIncludeOptionalModules').checked=p.zhsIncludeOptionalModules===true;get('zhsMasteryTarget').value=p.zhsMasteryTarget;get('zhsAutoMaxSpeed').checked=p.zhsAutoMaxSpeed;get('zhsVideoSpeed').value=String(p.zhsVideoSpeed??0);get('zhsVideoSpeed').disabled=!!p.zhsAutoMaxSpeed;get('expVideoSpeed').value=String(p.expVideoSpeed||1);get('zhsUnknownReturnSeconds').value=p.zhsUnknownReturnSeconds;get('cxVideoSpeed').value=p.cxVideoSpeed;}).catch(e=>{get('preferencesStatus').textContent=e.message;get('confidenceStatus').textContent=e.message;});
get('zhsAutoMaxSpeed').onchange=()=>{get('zhsVideoSpeed').disabled=get('zhsAutoMaxSpeed').checked;};
get('save-exp').onclick=async()=>{const btn=get('save-exp'),msg=get('expStatus');btn.disabled=true;try{await send({type:'CX_ADS_PREFS_SAVE',preferences:{expVideoSpeed:Number(get('expVideoSpeed').value)}});msg.textContent='已保存，下次开始运行时生效。';}catch(e){msg.textContent=e.message;}finally{btn.disabled=false;}};
async function refreshFallbackCache(){try{const {cache}=await send({type:'ADS_FALLBACK_CACHE_GET'});get('fallbackCacheStatus').textContent='页面结构 '+cache.count+' 条';}catch{}}
async function refreshAnswerCache(){try{const {cache}=await send({type:'ADS_ANSWER_CACHE_GET'});get('answerCacheStatus').textContent='题目记忆 '+cache.count+' 题';}catch{}}
get('clearFallbackCache').onclick=async()=>{get('clearFallbackCache').disabled=true;try{await send({type:'ADS_FALLBACK_CACHE_CLEAR'});await refreshFallbackCache();}catch(e){get('fallbackCacheStatus').textContent=e.message;}finally{get('clearFallbackCache').disabled=false;}};
get('clearAnswerCache').onclick=async()=>{get('clearAnswerCache').disabled=true;try{await send({type:'ADS_ANSWER_CACHE_CLEAR'});await refreshAnswerCache();}catch(e){get('answerCacheStatus').textContent=e.message;}finally{get('clearAnswerCache').disabled=false;}};
refreshFallbackCache();refreshAnswerCache();

get('theme').onchange=()=>ADSTheme.apply(get('theme').value);
get('savePlatformChoice').onclick=async()=>{try{await send({type:'CX_ADS_PREFS_SAVE',preferences:{platformChoice:get('platformChoice').value}});get('platformChoiceStatus').textContent='默认选择已保存。已有标签页的单独选择优先；运行中不切换适配器。';}catch(e){get('platformChoiceStatus').textContent=e.message;}};
async function refreshSites(){const {sites}=await send({type:'ADS_SITES_GET'});get('siteList').replaceChildren(...sites.map(site=>{const row=document.createElement('div');row.className='ads-site';const name=document.createElement('span');name.textContent=site.name;const sub=document.createElement('small');sub.textContent=site.origin+' · '+(site.rules?'已保存规则':'等待分析页面');name.append(sub);row.append(name);const actions=document.createElement('div');actions.className='ads-sites-actions';for(const [label,type] of [['打开网站','ADS_SITE_OPEN'],['移除','ADS_SITE_REMOVE']]){const button=document.createElement('button');button.className='secondary';button.textContent=label;button.onclick=async()=>{try{await send({type,id:site.id});await refreshSites();}catch(e){get('siteStatus').textContent=e.message;}};actions.append(button);}row.append(actions);return row;}));}
get('addSite').onclick=async()=>{get('addSite').disabled=true;try{const url=new URL(get('siteUrl').value.trim());if(url.username||url.password||!['https:','http:'].includes(url.protocol))throw new Error('请输入有效网站地址');const granted=await chrome.permissions.request({permissions:['scripting'],origins:[url.origin+'/*']});if(!granted)throw new Error('未获得目标网站权限');await send({type:'ADS_SITE_ADD',url:url.origin,name:get('siteName').value.trim()});get('siteStatus').textContent='已添加。打开目标网站（已打开的页面请刷新），点击 ADS 中的实验适配。';await refreshSites();}catch(e){get('siteStatus').textContent=e.message;}finally{get('addSite').disabled=false;}};
async function refreshRuntime(){try{const {runtime:r}=await send({type:'ADS_STATS_GET'});get('runtimeStats').textContent='今日 '+ADSTheme.duration(r.todayMs)+' · 累计 '+ADSTheme.duration(r.totalMs);}catch{get('runtimeStats').textContent='暂时无法读取统计';}}
refreshSites().catch(e=>get('siteStatus').textContent=e.message);refreshRuntime();setInterval(refreshRuntime,5000);
