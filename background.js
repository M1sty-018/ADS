importScripts('ai-core.js');
importScripts('core/platform-catalog.js');
importScripts('core/task-state.js');
importScripts('core/tab-coordinator.js');
importScripts('core/page-recovery.js');
importScripts('core/diagnostics.js');
importScripts('core/video-quiz-state.js');
importScripts('core/input-state.js');
importScripts('core/runtime-stats.js');
importScripts('core/experimental-schema.js');
importScripts('core/experimental.js');
importScripts('core/ai-fallback-schema.js');
importScripts('core/ai-fallback.js');
importScripts('core/answer-cache.js');
const PUBLIC_KEYS = ['cx_is_scraping','cx_scraping_run','cx_is_answering','cx_is_learn_mode','cx_learn_run','cx_video_speed','cx_question_bank','cx_bulldozer_data','cx_ans_col_index'];
const CONFIG_KEY = 'cx_ai_private_config';
const PREFS_KEY = 'cx_ads_preferences';
async function preferences() {
    const saved=(await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY]||{};
    const autoSelect=saved.autoSelect!==false;
    // Existing installations stored the threshold with the API configuration.
    const minConfidence=saved.minConfidence??(await loadConfig()).minConfidence;
    const legacy=(await chrome.storage.local.get('cx_video_speed')).cx_video_speed;
    return {theme:saved.theme||'light',platformChoice:saved.platformChoice||'auto',autoSelect,continuous:autoSelect&&saved.continuous!==false,aiFallback:saved.aiFallback!==false,answerCache:saved.answerCache===true,minConfidence,lowConfidenceSeconds:saved.lowConfidenceSeconds??30,lowConfidenceDefault:saved.lowConfidenceDefault||'yes',autoCollapseSeconds:saved.autoCollapseSeconds??60,pageWaitSeconds:saved.pageWaitSeconds??30,zhsIncludeOptional:saved.zhsIncludeOptional!==false,zhsIncludeOptionalModules:saved.zhsIncludeOptionalModules===true,zhsMasteryTarget:saved.zhsMasteryTarget??100,zhsAutoMaxSpeed:saved.zhsAutoMaxSpeed===true,zhsVideoSpeed:saved.zhsVideoSpeed??0,expVideoSpeed:saved.expVideoSpeed||1,zhsUnknownReturnSeconds:saved.zhsUnknownReturnSeconds??20,cxVideoSpeed:Number(legacy)||saved.cxVideoSpeed||1};
}
function logTab(sender) {
    try {
        const url=new URL(sender.url),base=chrome.runtime.getURL('logs.html');
        const value=url.searchParams.get('tabId');
        return sender.id===chrome.runtime.id&&url.href.split('?')[0]===base&&/^\d+$/.test(value||'')?Number(value):null;
    }catch{return null;}
}
// Hide persisted secrets from content scripts; legacy state is exposed via an allowlisted bridge.
const ready = chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).then(async()=>{await runtimeReconcile();await syncExperimental();});
const inflight = new Map();
let stateQueue = Promise.resolve();
function serial(fn) { const job=stateQueue.then(fn,fn);stateQueue=job.catch(()=>{});return job; }
function isOptions(sender) { return sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('options.html'); }
async function isCourse(sender) {
    if (sender.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id)) return false;
    return ADSCatalog.trusted(sender.url)||!!await experimentalSite(sender.url);
}
const runKey = id=>'cx_ai_run_'+id;
function sameCourse(beforeUrl,afterUrl) {
    try{
        const before=new URL(beforeUrl),after=new URL(afterUrl);
        const courseParams=u=>[...u.searchParams].filter(([k])=>/^(courseid|clazzid|classid)$/i.test(k)).map(([k,v])=>[k.toLowerCase(),v]).sort().toString();
        return before.origin===after.origin&&before.pathname===after.pathname&&courseParams(before)===courseParams(after);
    }catch{return false;}
}
function expectedNext(run,url) {const f=run.flow;return run.continuous&&(f?.phase==='next'||f?.phase==='recovering'&&f.recoverFrom==='next')&&(f.nextClicked||f.navigationRequestedAt)&&sameCourse(run.scope,url);}
async function getRun(id) { return (await chrome.storage.session.get(runKey(id)))[runKey(id)]; }
async function setRun(id, run) { await chrome.storage.session.set({[runKey(id)]:run}); }
async function loadConfig() {await ready;return AICore.config((await chrome.storage.local.get(CONFIG_KEY))[CONFIG_KEY] || {});}
async function permission(c) {if(!await chrome.permissions.contains({origins:[new URL(c.baseUrl).origin+'/*']}))throw new Error('请打开 API 设置，点击“授权并保存”允许连接该 API 域名');}
async function stop(id) {inflight.get(id)?.abort();const r=await getRun(id);if(r){await runtimePulse(id,r,{end:true});r.active=false;await cancelExternal(id,r);await cancelRecovery(id,r);await setRun(id,r);}try{await chrome.tabs.sendMessage(id,{type:'CX_AI_CANCEL_LOCAL'});}catch{}return {run:r};}
async function dispatch(m,sender) {
    if (!m || typeof m.type !== 'string') throw new Error('无效请求');
    const options=isOptions(sender), course=await isCourse(sender), sourceTab=logTab(sender), laboratory=labTab(sender);
    if (!options && !course && sourceTab===null && laboratory===null) throw new Error('不允许的消息来源');
    await ready;
    if(options&&m.type==='ADS_STATS_GET')return {runtime:await runtimeView(-1,null)};
    if(options&&m.type==='ADS_FALLBACK_CACHE_GET')return {cache:await fallbackCacheStats()};
    if(options&&m.type==='ADS_FALLBACK_CACHE_CLEAR')return {cache:await clearFallbackCache()};
    if(options&&m.type==='ADS_ANSWER_CACHE_GET')return {cache:await answerCacheStats()};
    if(options&&m.type==='ADS_ANSWER_CACHE_CLEAR')return {cache:await clearAnswerCache()};
    if(laboratory!==null||/^ADS_(?:SITE|SITES|LAB)_/.test(m.type))return experimentalDispatch(m,sender);
    if(sourceTab!==null){
        if(m.type==='ADS_DIAGNOSTICS_GET')return {diagnostics:await diagnostics(sourceTab)};
        if(m.type==='CX_ADS_LOGS_GET'){
            const run=await getRun(sourceTab);
            return {session:run?{active:run.active,started:run.started,phase:run.flow?.phase,logs:await cleanLogs(run.logs)}:null,clientErrors:await clientErrors(sourceTab),runtime:await runtimeView(sourceTab,run),theme:(await preferences()).theme};
        }
        if(m.type==='CX_ADS_BACK'){await chrome.tabs.update(sourceTab,{active:true});return {};}
        throw new Error('日志页面仅支持查看当前课程记录');
    }
    if(m.type==='CX_ADS_PREFS_GET'||m.type==='CX_ADS_PREFS_SAVE')return serial(async()=>{
        if(!options)throw new Error('请在设置页修改运行设置');
        if(m.type==='CX_ADS_PREFS_SAVE'){
            const old=await preferences(),patch=m.preferences;
            if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!Object.hasOwn(old,key)))throw new Error('运行设置字段无效');
            const p={...old,...patch};
            if(!['light','dark','auto'].includes(p.theme)||!['auto','chaoxing','zhihuishu-ai','experimental'].includes(p.platformChoice))throw new Error('外观或平台选择无效');
            if(typeof p?.autoSelect!=='boolean'||typeof p?.continuous!=='boolean'||typeof p?.aiFallback!=='boolean'||typeof p?.answerCache!=='boolean'||(p.continuous&&!p.autoSelect))throw new Error('连续学习需要开启自动选择');
            const seconds=p.lowConfidenceSeconds,choice=p.lowConfidenceDefault,threshold=p.minConfidence;
            if(!Number.isInteger(seconds)||seconds<5||seconds>600||!['yes','no'].includes(choice))throw new Error('低置信度等待时间应为 5–600 秒，并选择超时默认操作');
            if(typeof threshold!=='number'||!Number.isFinite(threshold)||threshold<0||threshold>1)throw new Error('置信度阈值应为 0–1');
            if(![0,5,20,60,180,300].includes(p.autoCollapseSeconds))throw new Error('请选择列表中的自动折叠时间');
            if(typeof p.zhsIncludeOptional!=='boolean'||typeof p.zhsIncludeOptionalModules!=='boolean'||![60,80,90,100].includes(p.zhsMasteryTarget))throw new Error('智慧树任务范围或掌握度目标无效');
            if(typeof p.zhsAutoMaxSpeed!=='boolean'||![0,1,1.25,1.5,2].includes(p.zhsVideoSpeed)||![5,20,30,60,120].includes(p.zhsUnknownReturnSeconds))throw new Error('请选择支持的智慧树播放速度或页面返回设置');
            if(![1,1.25,1.5,2].includes(p.expVideoSpeed))throw new Error('请选择支持的实验平台播放速度');
            if(![1,1.25,1.5,2].includes(p.cxVideoSpeed))throw new Error('请选择支持的学习通播放速度');
            if(![5,20,30,60,120].includes(p.pageWaitSeconds))throw new Error('请选择列表中的异常页面停留时间');
            await chrome.storage.local.set({[PREFS_KEY]:p,cx_video_speed:p.cxVideoSpeed});
        }
        return {preferences:await preferences()};
    });
    if(m.type==='CX_AI_LOGS_OPEN'){
        if(!course||sender.frameId!==0)throw new Error('请从 ADS 控制面板打开日志');
        await chrome.tabs.create({url:chrome.runtime.getURL('logs.html')+'?tabId='+sender.tab.id,openerTabId:sender.tab.id});return {};
    }
    if(m.type==='ADS_CLIENT_ERROR'){
        if(!course||sender.frameId!==0)throw new Error('页面错误仅由课程面板记录');
        await serial(()=>recordClientError(sender.tab.id,m.message));return {};
    }
    if (m.type==='CX_STATE_GET') return {state:await chrome.storage.local.get(PUBLIC_KEYS)};
    if (m.type==='CX_STATE_SET' || m.type==='CX_STATE_REMOVE') {
        const data=m.data||{};const keys=m.type==='CX_STATE_REMOVE' ? m.keys : Object.keys(data);
        if(!Array.isArray(keys)||keys.some(k=>!PUBLIC_KEYS.includes(k)))throw new Error('不允许的状态字段');
        if(m.type==='CX_STATE_REMOVE')await chrome.storage.local.remove(keys);else await chrome.storage.local.set(data);
        return {};
    }
    if (m.type==='CX_AI_OPEN') {await chrome.runtime.openOptionsPage();return {};}
    if (m.type==='CX_AI_CONFIG_GET') {
        if(!options)throw new Error('请在扩展设置页读取配置');
        const c=await loadConfig();return {config:{...c,apiKey:'',hasKey:!!c.apiKey}};
    }
    if (m.type==='CX_AI_CONFIG_SAVE') return serial(async()=>{
        if(!options)throw new Error('请在扩展设置页修改配置');
        const old=await loadConfig();
        const c=AICore.config({...m.config,minConfidence:m.config?.minConfidence??old.minConfidence,apiKey:m.clearKey ? '' : (m.config?.apiKey || old.apiKey)});
        if(new URL(c.baseUrl).origin!==new URL(old.baseUrl).origin&&!m.config?.apiKey&&!m.clearKey&&old.apiKey)throw new Error('更换 API 域名时请重新填写对应密钥');
        await permission(c);
        for(const id of inflight.keys())await stop(id);
        const sessions=await chrome.storage.session.get(null);let resumed=0;
        await chrome.storage.local.set({[CONFIG_KEY]:c});
        for(const [key,run] of Object.entries(sessions))if(key.startsWith('cx_ai_run_')&&run.active){
            const tabId=Number(key.slice(10));await refreshInputRequired(tabId,run);
            if(run.inputRequired&&c.apiKey&&c.baseUrl===old.baseUrl){
                if(c.vision){delete run.inputRequired;run.flow.since=Date.now();run.logs.push('视觉配置已保存，继续当前题目');run.logs=run.logs.slice(-30);resumed++;}
                await setRun(tabId,run);
            }else await stop(tabId);
        }
        return {hasKey:!!c.apiKey,resumed};
    });
    if (m.type==='CX_AI_CHAT') {
        if(!options)throw new Error('手动问答仅在扩展设置页可用');
        const prompt=String(m.prompt||'').trim();if(!prompt||prompt.length>16000)throw new Error('请输入 1–16000 字的问题');
        const c=await loadConfig();await permission(c);
        return {text:await AICore.completion(c,[{role:'user',content:prompt}])};
    }
    if(!course)throw new Error('请从课程页面操作');
    const id=sender.tab.id;
    if(m.type==='ADS_DIAGNOSTICS_GET')return {diagnostics:await diagnostics(id)};
    if(!['CX_AI_START','CX_AI_STATUS','CX_AI_STOP','CX_AI_LOG'].includes(m.type)){
        const run=await getRun(id),info=ADSCatalog.info(sender.url);
        if(run?.platform==='zhihuishu-ai'&&(!info||info.kind==='overview'||!ADSCatalog.same(run.scope,sender.url)||run.recovery))return {accepted:false,busy:true,run};
    }
    if(m.type==='ADS_RUNTIME_GET')return {runtime:await runtimeView(id,await getRun(id))};
    if(m.type==='ADS_PLATFORM_SELECT')return serial(async()=>{
        if(sender.frameId!==0)throw new Error('请从顶层面板选择平台');
        if((await getRun(id))?.active)throw new Error('请先停止运行再选择平台');
        if(!['auto','chaoxing','zhihuishu-ai','experimental'].includes(m.choice))throw new Error('平台无效');
        await chrome.storage.session.set({['ads_platform_'+id]:m.choice});return {};
    });
    if(m.type==='ADS_FLOW_UPDATE')return serial(async()=> (await getRun(id))?.platform==='experimental'?experimentalFlowUpdate(m,sender):adsFlowUpdate(m,sender));
    if(m.type==='ADS_AI_FALLBACK_ANALYZE')return analyzeFallbackPage(m,sender);
    if(m.type==='ADS_EXTERNAL_ARM')return serial(()=>armExternal(m,sender));
    if(m.type==='ADS_VIDEO_QUIZ_UPDATE')return serial(()=>videoQuizUpdate(m,sender));
    if(m.type==='ADS_INPUT_REQUIRED')return serial(()=>inputRequiredUpdate(m,sender));
    if(m.type.startsWith('CX_AI_REVIEW_'))return serial(async()=>{
        const run=await getRun(id),f=run?.flow;
        if(!run?.active||run.id!==m.runId||!run.continuous||f.epoch!==m.epoch||!(f.phase==='quiz'||f.phase==='media'&&run.videoQuiz?.phase==='answering'))return {accepted:false};
        if(m.type==='CX_AI_REVIEW_REQUEST'){
            if(run.videoQuiz&&!videoAnswerContext(run,m,sender))return {accepted:false};
            if(run.review||(sender.frameId===0&&!['zhihuishu-ai','experimental'].includes(run.platform)))return {accepted:false};
            if(!Array.isArray(m.answers)||m.answers.length>26||m.answers.some(a=>!String(a).match(/^[A-Z]$/))||typeof m.confidence!=='number'||!Number.isFinite(m.confidence)||m.confidence<0||m.confidence>1)throw new Error('待确认答案格式无效');
            run.review={id:crypto.randomUUID(),frameId:sender.frameId,videoQuizId:run.videoQuiz?.id,label:String(m.label||'当前题目').slice(0,50),answers:m.answers,confidence:m.confidence,decision:m.answers.length?'pending':'manual',deadline:Date.now()+(run.lowConfidenceSeconds??30)*1000,defaultChoice:run.lowConfidenceDefault||'yes',notice:m.answers.length?'':'模型未提供有效选项，请手动选择后点击“已选好，继续”。'};
            f.since=Date.now();await setRun(id,run);return {accepted:true,review:run.review};
        }
        const review=run.review;
        if(!review||review.id!==m.reviewId)return {accepted:false};
        if(m.type==='CX_AI_REVIEW_DECIDE'&&sender.frameId===0){
            if(review.decision==='pending'&&['yes','no'].includes(m.choice)){
                review.decision=m.choice==='yes'&&review.answers.length?'accept':'manual';review.notice='';
                run.logs.push(review.label+'：人工选择“'+(m.choice==='yes'?'是':'否')+'”');
            }else if(review.decision==='manual'&&m.choice==='manualDone'){review.decision='verifyManual';review.notice='';}
            else return {accepted:false};
        }else if(m.type==='CX_AI_REVIEW_RESULT'&&sender.frameId===review.frameId){
            if(m.manual){review.decision='manual';review.notice=String(m.notice||'请手动选择答案后继续').slice(0,200);}
            else if(m.complete&&['accept','verifyManual'].includes(review.decision)){delete run.review;f.since=Date.now();}
            else return {accepted:false};
        }else return {accepted:false};
        run.logs=run.logs.slice(-30);await setRun(id,run);return {accepted:true};
    });
    if(m.type==='CX_AI_START')return serial(async()=>{
        if(sender.frameId!==0)throw new Error('请从顶层面板启动');
        const legacy=await chrome.storage.local.get(['cx_learn_run','cx_scraping_run']);
        if(legacy.cx_learn_run||legacy.cx_scraping_run)throw new Error('请先停止刷课和自动抓取，再启动 API 答题');
        const c=await loadConfig();await permission(c);
        if(!c.apiKey)throw new Error('请先填写 API 密钥');
        await stop(id);
        await chrome.storage.local.set({cx_is_answering:false,cx_scraping_run:false,cx_learn_run:false,cx_is_learn_mode:false,cx_is_scraping:false});
        const saved=await preferences(),prefs=m.usePreferences?saved:{...saved,autoSelect:m.autoSelect!==false,continuous:m.continuous===true};
        const {autoSelect,continuous}=prefs;
        if(continuous&&!autoSelect)throw new Error('连续流程需要开启自动选择');
        const site=await experimentalSite(sender.url),platform=ADSCatalog.info(sender.url)||(site?{id:'experimental',kind:'course'}:null);
        const choice=(await chrome.storage.session.get('ads_platform_'+id))['ads_platform_'+id]||saved.platformChoice;
        if(choice!=='auto'&&choice!==platform?.id)throw new Error('所选平台与当前网站不匹配，请改为自动识别或进入对应网站');
        if(m.adapterId&&m.adapterId!==platform?.id)throw new Error('页面适配器与所选平台不一致，请刷新页面');
        if(platform?.id==='experimental'&&!site.rules&&!prefs.aiFallback)throw new Error('请先点击实验适配，分析并保存当前页面的规则');
        if(!platform)throw new Error('请进入课程知识点后开始；运行中遇到此页面会自动返回课程');
        if(platform.kind==='overview'){
            if(!/^\d+$/.test(m.nodeId||''))throw new Error('课程目录尚未加载，请先进入一个知识点');
            platform.nodeId=m.nodeId;platform.homeUrl=`https://ai-smart-course-student-pro.zhihuishu.com/learnPage/${platform.courseId}/${m.nodeId}/${platform.classId}?catalogActiveTab=personal`;
        }
        const run={...prefs,platformChoice:choice,...(site?{siteId:site.id}:{}),platform:platform.id,id:crypto.randomUUID(),active:true,started:Date.now(),logs:[],autoSelect,continuous,scope:sender.url,topDocumentId:sender.documentId||null};
        if(continuous)run.flow={phase:'plan',epoch:0,revision:0,since:Date.now(),initial:true,...(platform.id==='zhihuishu-ai'?{homeUrl:platform.homeUrl,nodeId:platform.nodeId}: {})};
        await runtimePulse(id,run,{force:true});await setRun(id,run);if(continuous&&platform.kind==='overview')await beginRecovery(id,run,sender.url);return {run:await getRun(id)};
    });
    if(m.type==='CX_AI_STOP')return serial(()=>stop(id));
    if(m.type==='CX_AI_STATUS') {
        // A tab can report loading when a nested card/quiz navigates. Only a new
        // top document identifies a real reload; same-document chapter navigation
        // is handled by the scoped URL listener and the course controller.
        const run=await serial(async()=>{
            let current=await getRun(id);
            if(current?.videoQuiz&&(current.videoQuiz.epoch!==current.flow?.epoch||current.flow?.phase!=='media'||Date.now()-(current.videoQuiz.lastSeen||current.videoQuiz.since)>90000)){
                inflight.get(id)?.abort();delete current.videoQuiz;delete current.review;
                current.logs.push('视频弹题页面已变化，重新识别当前任务');current.logs=current.logs.slice(-30);await setRun(id,current);
            }
            await refreshInputRequired(id,current);
            if(current?.active&&current.continuous&&current.platform==='zhihuishu-ai'&&sender.frameId===0){
                await observeStudyPage(id,current,sender.url);current=await getRun(id);
                if(current?.recovery||current?.external&&!ADSCatalog.same(current.scope,sender.url))return current;
            }
            if(current?.active&&sender.frameId===0&&sender.documentId){
                if(current.topDocumentId&&current.topDocumentId!==sender.documentId&&!expectedNext(current,sender.url)&&!experimentalNavigation(current,sender.url)&&!(current.platform==='zhihuishu-ai'&&ADSCatalog.same(current.scope,sender.url))){
                    current.logs.push('已停止：课程整页已刷新，请重新开始');await setRun(id,current);await stop(id);current=await getRun(id);
                }else if(current.topDocumentId!==sender.documentId){
                    if(current.platform==='zhihuishu-ai'&&current.topDocumentId){
                        const info=ADSCatalog.info(sender.url),f=current.flow;
                        if(f&&info?.kind==='quiz'&&['questionOpening','quiz','submitting','result'].includes(f.phase)){
                            inflight.get(id)?.abort();f.phase='quiz';f.epoch++;f.revision++;f.since=Date.now();
                            delete f.submitClicked;delete f.confirmations;delete current.review;
                            current.logs.push('答题页面已恢复，重新读取平台保存的答案并继续');current.logs=current.logs.slice(-30);
                        }else if(f&&info?.kind==='learn'&&['opening','media','document'].includes(f.phase)&&!current.external){
                            f.phase='plan';f.epoch++;f.revision++;f.since=Date.now();delete f.task;
                        }
                    }
                    current.topDocumentId=sender.documentId;current.scope=sender.url;await setRun(id,current);
                }
            }
            if(current?.active&&Date.now()-current.started>(current.continuous?12*60:30)*60*1000){await stop(id);current=await getRun(id);}
            if(current?.active&&current.review?.decision==='pending'&&Date.now()>=current.review.deadline){
                const r=current.review;r.decision=r.defaultChoice==='yes'&&r.answers.length?'accept':'manual';
                current.logs.push(r.label+'：等待超时，默认选择“'+(r.defaultChoice==='yes'?'是':'否')+'”');current.logs=current.logs.slice(-30);await setRun(id,current);
            }
            if(current?.active&&sender.frameId===0){await runtimePulse(id,current);await setRun(id,current);}
            return current;
        });
        const c=await loadConfig(),prefs=await preferences();return {run,owner:run?.flow?.ownerFrame===sender.frameId,settings:{...(sender.frameId===0?{runtime:await runtimeView(id,run),platformChoice:(await chrome.storage.session.get('ads_platform_'+id))['ads_platform_'+id]||prefs.platformChoice,detectedPlatform:ADSCatalog.info(sender.url)?.id||'experimental',experimental:await experimentalSite(sender.url),theme:prefs.theme}:{}),vision:c.vision,minConfidence:run?.active?(run.minConfidence??c.minConfidence):prefs.minConfidence,...(sender.frameId===0?{preferences:prefs}:{})}};
    }
    if(m.type==='CX_FLOW_UPDATE')return serial(async()=>{
        const run=await getRun(id),f=run?.flow;
        if(run?.platform!=='chaoxing'||!run?.active||run.id!==m.runId||!f||m.epoch!==f.epoch)return {accepted:false,run};
        const owner=f.ownerFrame===sender.frameId, now=Date.now();
        if(run.inputRequired&&['READY','RECOVER','SKIP','MEDIA_DONE'].includes(m.event))return {accepted:false,run};
        let accepted=false;
        if(m.event==='PLAN'&&sender.frameId===0&&m.revision===f.revision){
            // Only the top controller can choose cards or navigate chapters.
            const phases={plan:['opening'],opening:['media','quiz','unknown'],cardDone:['opening','next'],next:['opening'],recovering:['opening']};
            const p=m.patch||{};
            if(phases[f.phase]?.includes(p.phase)){
                const keys=['phase','cards','index','chapterKey','cardKey','initial','waitForLoad'];
                for(const key of keys)if(key in p)f[key]=p[key];
                f.since=now;f.epoch++;delete f.ownerFrame;delete f.submitClicked;delete f.confirmClicked;delete f.confirmations;delete f.nextClicked;
                if(p.phase==='opening')delete f.navigationRequestedAt;
                accepted=true;
            }
        }else if(m.event==='NEXT_CLICK'&&sender.frameId===0&&f.phase==='next'&&!f.nextClicked){f.nextClicked=true;f.navigationRequestedAt=now;f.since=now;accepted=true;
        }else if(m.event==='DISCOVER'&&f.phase==='unknown'&&['media','quiz'].includes(m.phase)&&!run.review&&!inflight.has(id)){
            f.phase=m.phase;f.since=now;delete f.ownerFrame;
            run.logs.push(`动态识别非典型页签内容为：${m.phase==='media'?'视频/文档任务':'测验答题'}`);run.logs=run.logs.slice(-30);accepted=true;
        }else if(m.event==='MEDIA_CLAIM'&&f.phase==='media'&&f.ownerFrame===undefined){f.ownerFrame=sender.frameId;accepted=true;
        }else if(m.event==='MEDIA_DONE'&&f.phase==='media'&&owner&&!run.videoQuiz){f.phase='cardDone';f.since=now;accepted=true;
        }else if(m.event==='READY'&&f.phase==='quiz'&&!run.review&&f.ownerFrame===undefined){f.phase='submitting';f.ownerFrame=sender.frameId;f.since=now;accepted=true;
        }else if(m.event==='ALREADY_DONE'&&((f.phase==='quiz'&&f.ownerFrame===undefined)||(['submitting','result'].includes(f.phase)&&f.submitClicked))){
            // A reviewed result may live in a newly created iframe with a new frameId.
            // It must still carry the current card epoch and a completed-page signal.
            f.phase='cardDone';f.since=now;accepted=true;
        }else if(m.event==='SUBMIT'&&f.phase==='submitting'&&owner&&!f.submitClicked){f.submitClicked=true;f.since=now;accepted=true;
        }else if(m.event==='CONFIRM'&&['submitting','result'].includes(f.phase)&&f.submitClicked){
            const key=m.dialogKey||'inline';
            const allowed=(owner&&['inline','workpop:frame'].includes(key))||(sender.frameId===0&&key==='workpop:top');
            if(allowed&&!f.confirmations?.[key]){
                // A top-level popup must validate the actual quiz frame before it submits.
                if(sender.frameId===0&&key==='workpop:top'){
                    let check;try{check=await chrome.tabs.sendMessage(id,{type:'CX_AI_VALIDATE_SUBMISSION',runId:run.id,epoch:f.epoch},{frameId:f.ownerFrame});}catch{}
                    if(!check?.ready)return {accepted:false,reason:'题目页未确认答案状态，等待题目页恢复',run};
                }
                f.confirmations={...f.confirmations,[key]:true};f.confirmClicked=true;f.phase='result';f.since=now;accepted=true;
            }
        }else if(m.event==='SUCCESS'&&['submitting','result'].includes(f.phase)&&owner&&f.submitClicked){f.phase='cardDone';f.since=now;accepted=true;
        }else if((m.event==='RECOVER'&&!run.review||m.event==='REVIEW_LOST'&&run.review?.frameId===sender.frameId)&&f.phase!=='recovering'&&!inflight.has(id)){
            f.recoverFrom=f.phase;f.phase='recovering';f.recoverUntil=now+(run.pageWaitSeconds??30)*1000;
            f.recoverReason=String(m.reason||'页面暂不支持').slice(0,350);f.since=now;f.epoch++;
            delete f.ownerFrame;delete f.submitClicked;delete f.confirmations;delete f.confirmClicked;
            run.logs.push(`继续运行：${f.recoverReason}；停留 ${run.pageWaitSeconds??30} 秒后${f.recoverFrom==='next'?'重试下一节':'跳过此页'}`);run.logs=run.logs.slice(-30);accepted=true;
        }else if(m.event==='RECOVER_ADVANCE'&&sender.frameId===0&&f.phase==='recovering'&&now>=f.recoverUntil){
            const hasCard=!m.noCards&&Array.isArray(f.cards)&&Number.isInteger(f.index)&&!!f.cards[f.index];
            f.phase=f.recoverFrom==='next'||!hasCard?'next':'cardDone';
            f.since=now;f.epoch++;delete f.nextClicked;
            if(f.recoverFrom==='next')run.logs.push('等待结束，重新尝试进入下一节');
            else{run.skipped=(run.skipped||0)+1;run.logs.push('已跳过：'+f.recoverReason+'（未标记为完成）');}
            run.logs=run.logs.slice(-30);accepted=true;
        }else if(m.event==='SKIP'&&['media','quiz','unknown'].includes(f.phase)&&!run.review&&!inflight.has(id)){
            f.phase='cardDone';f.since=now;f.epoch++;run.logs.push(String(m.reason||'本页无需处理，继续下一步').slice(0,350));run.logs=run.logs.slice(-30);accepted=true;
        }else if(m.event==='FINISH'&&sender.frameId===0&&f.phase==='next'){
            run.logs.push('已到课程末尾。'+(run.skipped?`本次跳过 ${run.skipped} 个异常页面，请在日志中查看。`:''));run.logs=run.logs.slice(-30);run.finished=true;
            await setRun(id,run);await stop(id);return {accepted:true,run:await getRun(id)};
        }else if(m.event==='PAUSE'){
            run.logs.push('流程已暂停：'+String(m.reason||'请检查页面').slice(0,350));run.logs=run.logs.slice(-30);
            await setRun(id,run);await stop(id);return {accepted:true,run:await getRun(id)};
        }
        if(accepted){if(f.phase!=='quiz')delete run.review;f.revision++;await setRun(id,run);}
        return {accepted,run};
    });
    if(m.type==='CX_AI_LOG')return serial(async()=>{
        const run=await getRun(id);if(!run||run.id!==m.runId)return {};
        run.logs.push(String(m.text||'').slice(0,500));run.logs=run.logs.slice(-30);
        if(run.active&&run.flow?.phase==='quiz')run.flow.since=Date.now();
        await setRun(id,run);return {};
    });
    if(m.type==='CX_AI_ANSWER') {
        const admission=await serial(async()=>{
            const run=await getRun(id);
            if(!run?.active||run.id!==m.runId)throw new Error('任务已停止');
            if(!answerContext(run,m,sender))throw new Error('题目卡片已切换');
            if(inflight.has(id)||run.review)return null;
            const controller=new AbortController();inflight.set(id,controller);return controller;
        });
        if(!admission)return {busy:true};
        let apiStarted=false;
        try {
            const q=AICore.question(m.question);
            const c=await loadConfig();
            const activeRun=await getRun(id);
            const minConf=activeRun?.minConfidence??c.minConfidence;
            if(activeRun?.answerCache===true&&!m.skipAnswerCache){
                const cachedAnswer=await lookupCachedAnswer(q,minConf);
                if(cachedAnswer){
                    await serial(async()=>{
                        const r=await getRun(id);
                        if(r?.active&&r.id===m.runId){r.logs.push(`题库记忆命中：秒答 ${cachedAnswer.answers.join(',')}`);r.logs=r.logs.slice(-30);await setRun(id,r);}
                    });
                    return {answer:cachedAnswer,minConfidence:minConf,cached:true};
                }
            }
            apiStarted=true;
            await permission(c);
            const text=await AICore.completion(c,AICore.messages(q),{signal:admission.signal,image:!!q.image,structured:true});
            const run=await getRun(id);if(!run?.active||run.id!==m.runId)throw new Error('任务已停止');
            if(!answerContext(run,m,sender))throw new Error('题目卡片已切换');
            const answer=AICore.parseAnswer(text,q);
            const effectiveMinConf=run.minConfidence??c.minConfidence;
            if(run.answerCache===true)await saveCachedAnswer(q,answer,effectiveMinConf);
            return {answer,minConfidence:effectiveMinConf};
        } catch(error) {
            if(apiStarted&&!admission.signal.aborted)await serial(async()=>{
                const run=await getRun(id);
                if(!run?.active||run.id!==m.runId||!answerContext(run,m,sender))return;
                run.logs.push('已停止：API 未能返回有效答案，'+String(error.message).slice(0,300));run.logs=run.logs.slice(-30);
                await setRun(id,run);await stop(id);
            });
            throw error;
        } finally {if(inflight.get(id)===admission)inflight.delete(id);}
    }
    throw new Error('未知请求');
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    dispatch(message,sender).then(result=>reply({ok:true,...result}),error=>reply({ok:false,error:error.message||'操作失败'}));return true;
});
chrome.tabs.onRemoved.addListener(id=>{clearTimeout(externalTimers.get(id));externalTimers.delete(id);chrome.alarms?.clear(externalAlarm(id));clearTimeout(recoveryTimers.get(id));recoveryTimers.delete(id);chrome.alarms?.clear(recoveryAlarm(id));inflight.get(id)?.abort();inflight.delete(id);serial(async()=>{const run=await getRun(id);if(run?.active)await runtimePulse(id,run,{end:true});await chrome.storage.session.remove([runKey(id),'ads_platform_'+id,'ads_client_errors_'+id]);});});
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.status==='loading'||change.url)serial(async()=>{
    const run=await getRun(id);if(!run?.active)return;
    if(!run.continuous){if(change.status==='loading'||(change.url&&change.url!==run.scope))await stop(id);return;}
    if(!change.url||change.url===run.scope)return;
    if(run.platform==='experimental'&&run.flow?.phase==='next'&&run.flow.nextClicked&&new URL(change.url).origin===new URL(run.scope).origin){
        run.scope=change.url;run.topDocumentId=null;run.flow={phase:'plan',epoch:run.flow.epoch+1,revision:run.flow.revision+1,since:Date.now()};delete run.review;await setRun(id,run);return;
    }
    if(experimentalNavigation(run,change.url)){run.scope=change.url;run.topDocumentId=null;await setRun(id,run);return;}
    if(run.platform==='zhihuishu-ai'){
        await observeStudyPage(id,run,change.url);return;
    }
    if(expectedNext(run,change.url)){run.scope=change.url;await setRun(id,run);return;}
    run.logs.push('已停止：已离开当前课程或手动切换章节');await setRun(id,run);await stop(id);
});});
