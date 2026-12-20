const EXP_SITES='ads_experimental_sites';
const EXP_FILES=['core/platform-catalog.js','core/platform-registry.js','core/questions.js','core/experimental-schema.js','core/ai-fallback-schema.js','platforms/experimental/dom.js','platforms/experimental/semantic-dom.js','platforms/experimental/gzhu.js','platforms/experimental/adapter.js','question-adapter.js','xlsx.full.min.js','utils.js','pagination.js','ui.js','scraper.js','theme.js','main.js','course-flow.js','ai-runner.js'];
async function experimentalSites(){return (await chrome.storage.local.get(EXP_SITES))[EXP_SITES]||[];}
function experimentalOrigin(value){const u=new URL(value);if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw new Error('实验网站需使用 HTTPS（本机测试地址除外）');if(u.username||u.password)throw new Error('网站地址不能含账号密码');return u.origin;}
async function experimentalSite(value){try{const origin=new URL(value).origin;const site=(await experimentalSites()).find(s=>s.origin===origin);return site&&await chrome.permissions.contains({permissions:['scripting'],origins:[site.origin+'/*']})?{...site,...ADSExperimentalSchema.preset(origin,site.rules)}:null;}catch{return null;}}
async function syncExperimental(){
    if(!chrome.scripting||!await chrome.permissions.contains({permissions:['scripting']}))return;const sites=await experimentalSites(),current=await chrome.scripting.getRegisteredContentScripts();
    
    const old=current.filter(s=>s.id.startsWith('ads-exp-')).map(s=>s.id);if(old.length)await chrome.scripting.unregisterContentScripts({ids:old});
    for(const site of sites)if(await experimentalSite(site.origin))await chrome.scripting.registerContentScripts([{id:'ads-exp-'+site.id,matches:[site.origin+'/*'],js:EXP_FILES,css:['ai-controls.css','theme.css'],allFrames:false,runAt:'document_idle',persistAcrossSessions:true}]);
}
function labTab(sender){try{const u=new URL(sender.url);return sender.id===chrome.runtime.id&&u.href.split('?')[0]===chrome.runtime.getURL('lab.html')&&/^\d+$/.test(u.searchParams.get('tabId')||'')?Number(u.searchParams.get('tabId')):null;}catch{return null;}}
async function experimentalTarget(id){const tab=await chrome.tabs.get(id),site=await experimentalSite(tab.url);if(!site)throw new Error('目标标签页不属于已授权实验网站');return {tab,site};}
function experimentalNavigation(run,url){try{const f=run?.flow;return run?.platform==='experimental'&&Date.now()-f.since<60000&&new URL(url).origin===new URL(run.scope).origin&&(f.phase==='next'&&f.nextClicked||f.phase==='result'&&f.submitClicked);}catch{return false;}}
async function experimentalMessage(id,message){await experimentalTarget(id);let r;try{r=await chrome.tabs.sendMessage(id,message,{frameId:0});}catch{throw new Error('请刷新目标网站，让 ADS 加载后重试');}if(!r?.ok)throw new Error(r?.error||'页面未返回识别结果');return r;}
async function experimentalDispatch(m,sender){
    const tabId=labTab(sender),options=isOptions(sender);
    if(options&&m.type==='ADS_SITES_GET')return {sites:await experimentalSites()};
    if(options&&m.type==='ADS_SITE_ADD')return serial(async()=>{
        const origin=experimentalOrigin(m.url);if(ADSCatalog.trusted(origin))throw new Error('该网站已有内置适配，请使用平台选择');
        if(!await chrome.permissions.contains({permissions:['scripting'],origins:[origin+'/*']}))throw new Error('请先授权目标网站');
        const sites=await experimentalSites();if(sites.length>=20)throw new Error('最多添加 20 个实验网站');if(sites.some(s=>s.origin===origin))throw new Error('该网站已添加');
        sites.push({id:crypto.randomUUID(),origin,name:String(m.name||new URL(origin).hostname).slice(0,60),rules:null});
        await chrome.storage.local.set({[EXP_SITES]:sites});await syncExperimental();return {sites};
    });
    if(options&&m.type==='ADS_SITE_REMOVE')return serial(async()=>{
        const sites=await experimentalSites(),site=sites.find(s=>s.id===m.id);if(!site)return {};
        for(const [key,run] of Object.entries(await chrome.storage.session.get(null)))if(key.startsWith('cx_ai_run_')&&run.siteId===site.id)await stop(Number(key.slice(10)));
        await chrome.storage.local.set({[EXP_SITES]:sites.filter(s=>s.id!==m.id)});await syncExperimental();return {};
    });
    if(options&&m.type==='ADS_SITE_OPEN'){const site=(await experimentalSites()).find(s=>s.id===m.id);if(!site)throw new Error('网站已移除');await chrome.tabs.create({url:site.origin});return {};}
    if(tabId!==null){
        if(m.type==='ADS_LAB_CAPTURE'){const {site}=await experimentalTarget(tabId),result=await experimentalMessage(tabId,{type:'ADS_DOM_CAPTURE'});return {...result,site:{name:site.name,rules:site.rules,preset:site.preset},theme:(await preferences()).theme};}
        if(m.type==='ADS_LAB_ANALYZE'){
            const {site}=await experimentalTarget(tabId),snapshot=await experimentalMessage(tabId,{type:'ADS_DOM_CAPTURE'});
            if(m.token!==snapshot.token||m.html!==snapshot.html)throw new Error('页面已变化，请重新获取预览');
            if(snapshot.html.length>45000)throw new Error('页面摘要过大');
            const c=await loadConfig();await permission(c);
            const raw=await AICore.completion(c,[{role:'system',content:ADSExperimentalSchema.prompt},{role:'user',content:snapshot.html}],{structured:true});
            const check=await experimentalMessage(tabId,{type:'ADS_DOM_CAPTURE'});if(check.token!==snapshot.token)throw new Error('目标页面已切换，请重新分析');
            const rules=ADSExperimentalSchema.merge(site.rules,JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')));
            return {rules,...await experimentalMessage(tabId,{type:'ADS_DOM_VALIDATE',rules})};
        }
        if(m.type==='ADS_LAB_VALIDATE'||m.type==='ADS_LAB_SAVE'){
            const rules=ADSExperimentalSchema.plan(m.rules),check=await experimentalMessage(tabId,{type:'ADS_DOM_VALIDATE',rules});
            if(m.type==='ADS_LAB_SAVE')return serial(async()=>{
                if(!check.valid)throw new Error('当前页面的规则检查未通过，未保存');
                const {site}=await experimentalTarget(tabId),sites=await experimentalSites();
                await stop(tabId);const target=sites.find(s=>s.id===site.id);if(!target)throw new Error('网站已移除');target.rules=rules;target.name=rules.name;
                await chrome.storage.local.set({[EXP_SITES]:sites});return check;
            });
            return check;
        }
        throw new Error('实验分析页不支持此操作');
    }
    if(m.type==='ADS_LAB_OPEN'&&sender.frameId===0&&await experimentalSite(sender.url)){await chrome.tabs.create({url:chrome.runtime.getURL('lab.html')+'?tabId='+sender.tab.id,openerTabId:sender.tab.id});return {};}
    throw new Error('实验操作的来源或类型无效');
}
async function experimentalFlowUpdate(m,sender){
    const run=await getRun(sender.tab.id),f=run?.flow;
    if(!run?.active||run.platform!=='experimental'||sender.frameId!==0||run.id!==m.runId||f?.epoch!==m.epoch||f.revision!==m.revision||new URL(sender.url).origin!==new URL(run.scope).origin)return {accepted:false};
    let accepted=false;const advance=phase=>{f.phase=phase;f.since=Date.now();f.revision++;delete run.notice;};
    if(m.event==='CLASSIFY'&&f.phase==='plan'&&['quiz','media','cardDone'].includes(m.phase)){f.epoch++;advance(m.phase);accepted=true;}
    if(m.event==='READY'&&f.phase==='quiz'&&!run.review){advance('submitting');accepted=true;}
    if(m.event==='SUBMIT'&&f.phase==='submitting'&&!f.submitClicked){f.submitClicked=true;advance('result');accepted=true;}
    if(m.event==='CONFIRM'&&f.phase==='result'&&f.submitClicked&&!f.confirmClicked){f.confirmClicked=true;f.revision++;accepted=true;}
    if(m.event==='DONE'&&(f.phase==='media'||f.phase==='result')){advance('cardDone');accepted=true;}
    if(m.event==='NEXT'&&f.phase==='cardDone'&&!f.nextClicked){f.nextClicked=true;f.signature=String(m.signature||'').slice(0,20000);advance('next');accepted=true;}
    if(m.event==='ARRIVED'&&f.phase==='next'){f.epoch++;delete f.nextClicked;delete f.submitClicked;delete f.confirmClicked;advance('plan');accepted=true;}
    if(m.event==='RECOVER'){run.notice=String(m.reason||'等待页面变化或手动操作').slice(0,200);accepted=true;}
    if(m.event==='RESUME'&&run.notice){delete run.notice;accepted=true;}
    if(accepted)await setRun(sender.tab.id,run);return {accepted,run};
}
