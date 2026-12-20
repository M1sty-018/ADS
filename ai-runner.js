const AIRunner = {
    busy:false, runId:null, seen:new Map(), ready:new Map(), active:false, completed:false, epoch:null, videoQuizId:null, uiPending:null, uiRun:null, pendingReview:null, reviewUiBusy:false,
    updateControls(run=this.uiRun) {
        this.uiRun=run;
        const box=document.querySelector('#cx-ai-controls');if(!box)return;
        const running=!!run?.active,state=this.uiPending||(running?'running':'idle');box.dataset.state=state;
        document.querySelector('#cx-dashboard').dataset.adsRunning=String(running);
        const stages={plan:['正在准备课程',0],opening:['正在切换页面',0],media:['正在播放视频',0],quiz:['AI 正在答题',1],submitting:['正在提交答案',2],result:['等待提交完成',2],cardDone:['正在继续下一步',3],next:['正在进入下一节',3],unknown:['正在识别页面',3],recovering:['等待继续 · '+Math.max(0,Math.ceil(((run?.flow?.recoverUntil||0)-Date.now())/1000))+' 秒',3]};
        let adapterStage=null;
        if(running){try{adapterStage=CourseFlow.stage?.(run);}catch(error){this.showError('状态显示异常：'+error.message);}}
        const stage=run?.videoQuiz?[run.videoQuiz.phase==='answering'?'AI 正在回答视频弹题':'正在确认视频弹题',run.videoQuiz.phase==='answering'?1:2]:adapterStage||stages[run?.flow?.phase]||['AI 正在答题',1];
        box.dataset.stage=running?['video','answer','submit','next'][stage[1]]:'idle';
        document.querySelector('#cx-dashboard').dataset.adsStage=box.dataset.stage;
        box.querySelector('#cx-ai-stage').textContent=this.uiPending==='starting'?'正在启动…':this.uiPending==='stopping'?'正在停止…':running?stage[0]:run?.id?'已停止':'准备就绪';
        const start=box.querySelector('#cx-ai-start'),stop=box.querySelector('#cx-ai-stop');
        start.disabled=running||!!this.uiPending;stop.disabled=!running||!!this.uiPending;
        start.querySelector('.cx-button-label').textContent=this.uiPending==='starting'?'启动中':running?'运行中':'开始运行';
        stop.querySelector('.cx-button-label').textContent=this.uiPending==='stopping'?'停止中':'停止';
        box.querySelectorAll('.cx-flow-steps li').forEach((el,i)=>el.classList.toggle('is-current',running&&i===stage[1]));
        const mode=running?run:this.uiPreferences||{autoSelect:true,continuous:true};
        box.querySelector('#cx-ai-mode').textContent=mode.continuous?'连续学习 · 自动答题与下一节':mode.autoSelect?'单页作答 · 完成后由你提交':'预览模式 · 不自动选择答案';
        const inputHint=box.querySelector('#cx-ai-input-hint');inputHint.hidden=!running||!run.inputRequired;
        if(running&&run.inputRequired){box.querySelector('#cx-ai-stage').textContent='等待开启视觉输入';inputHint.textContent=run.inputRequired.message;}
        const lines=(run?.logs||[]).slice(-2),older=box.querySelector('#cx-log-previous'),latest=box.querySelector('#cx-log-latest');
        older.hidden=lines.length<2;
        for(const [el,text] of [[older,lines.length===2?lines[0]:''],[latest,lines.at(-1)||'等待开始学习']]){if(el.textContent!==text)el.textContent=text;el.title=text;}
        const review=running?run.review:null,prompt=box.querySelector('#cx-ai-review');prompt.hidden=!review;
        if(review){
            const pending=review.decision==='pending',manual=review.decision==='manual';
            box.querySelector('#cx-ai-stage').textContent=pending?'等待答案确认':manual?'等待手动选择':'正在继续作答';
            box.querySelector('#cx-review-title').textContent=review.label+' · '+(review.answers.length?'置信度 '+Math.round(review.confidence*100)+'%':'模型未给出答案');
            box.querySelector('#cx-review-text').textContent=pending?'模型建议 '+review.answers.join('、')+'，是否采用并继续？':manual?'请在题目中选择答案，选好后继续。':'正在确认答案，请稍候…';
            box.querySelector('#cx-review-countdown').textContent=review.notice||(pending?Math.max(0,Math.ceil((review.deadline-Date.now())/1000))+' 秒后默认选择“'+(review.defaultChoice==='yes'?'是':'否')+'”':manual?'当前任务会保持等待，无需重新启动。':'');
            for(const id of ['cx-review-yes','cx-review-no']){const b=box.querySelector('#'+id);b.hidden=!pending;b.disabled=this.reviewUiBusy;}
            const done=box.querySelector('#cx-review-done');done.hidden=!manual;done.disabled=this.reviewUiBusy;
        }
        const compact=document.querySelector('#cx-compact-stage'),label=box.querySelector('#cx-ai-stage').textContent;
        if(compact&&compact.textContent!==label){compact.textContent=label;compact.title=label;}
        const chooser=box.querySelector('#ads-platform-choice');if(chooser){chooser.disabled=running;chooser.value=this.platformChoice||'auto';}
        const duration=ms=>{const s=Math.floor((ms||0)/1000);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');};
        for(const key of ['sessionMs','todayMs','totalMs']){const el=box.querySelector('[data-runtime='+key+']');if(el)el.textContent=duration(this.runtime?.[key]);}
        UI.syncAutoCollapse(run);
    },
    async handleReview(run) {
        const review=run.review;
        if(review.videoQuizId&&!this.pendingReview&&review.answers.length===0){
            const q=QuestionAdapter.list().find(q=>q.fingerprint===run.videoQuiz?.fingerprint);
            if(q)this.pendingReview={id:review.id,q,answer:{answers:[]},original:QuestionAdapter.selection(q),label:'视频弹题'};
        }
        const pending=this.pendingReview;
        if(!pending||pending.id!==review.id)return;
        const {q,answer,original,label}=pending;
        const fresh=q.el.isConnected?QuestionAdapter.read(q.el):null;
        if(!fresh||fresh.fingerprint!==q.fingerprint){await CourseFlow.event(run,'REVIEW_LOST',{reason:'待确认的题目已变化'});return;}
        if(!['accept','verifyManual'].includes(review.decision))return;
        const result=extra=>this.send({type:'CX_AI_REVIEW_RESULT',runId:run.id,epoch:run.flow.epoch,videoQuizId:run.videoQuiz?.id,reviewId:review.id,...extra});
        let selected=QuestionAdapter.selection(fresh);
        if(review.decision==='accept'){
            if(selected!==original){await result({manual:true,notice:'检测到你已修改选项。请完成选择，再点“已选好，继续”。'});return;}
            const check=await this.send({type:'CX_AI_STATUS'});
            if(!check.run?.active||check.run.id!==run.id||check.run.review?.id!==review.id||check.run.review.decision!=='accept')return;
            await QuestionAdapter.apply(q,answer,original,()=>this.active&&this.runId===run.id&&this.epoch===run.flow.epoch);
            selected=QuestionAdapter.selection(QuestionAdapter.read(q.el)||q);
        }else if(!selected||(q.type!=='multiple'&&selected.split(',').length!==1)){
            await result({manual:true,notice:'尚未检测到完整选择，请先在本题选择答案。'});return;
        }
        this.ready.set(q.el,{fingerprint:q.fingerprint,selection:selected});
        const saved=await result({complete:true});
        if(saved.accepted){
            this.pendingReview=null;this.note(q,label+'：已确认答案 '+selected+'，继续后续流程。');
            await this.log(label+'：'+(review.decision==='accept'?'已采用模型建议 ':'已采用人工选择 ')+selected,run.id);
        }
    },
    readyForSubmit() {
        const questions=QuestionAdapter.list();
        return questions.length>0&&questions.every(q=>{
            const saved=this.ready.get(q.el),selected=QuestionAdapter.selection(q);
            return q.type!=='unsupported'&&saved?.fingerprint===q.fingerprint&&saved.selection===selected&&selected!==''&&(q.type==='multiple'||selected.split(',').length===1);
        });
    },
    async send(message) {
        const response=await chrome.runtime.sendMessage(message);
        if(!response?.ok)throw new Error(response?.error||'扩展连接已断开，请刷新页面');
        return response;
    },
    async log(text,runId=this.runId) {try{await this.send({type:'CX_AI_LOG',runId,text});}catch{}},
    applyStatus(run,settings={}) {
        this.uiPreferences=settings.preferences;this.runtime=settings.runtime;this.platformChoice=settings.platformChoice;
        if(typeof ADSTheme!=='undefined')ADSTheme.apply(settings.theme);
        try{ADSPlatform.current().configure?.(settings.experimental);}catch(error){this.showError('适配配置异常：'+error.message);}
        this.updateControls(run);
    },
    async refreshControls() {
        if(window.self!==window.top||this.controlsBusy||!chrome.runtime?.id)return;
        this.controlsBusy=true;
        try{const {run,settings}=await this.send({type:'CX_AI_STATUS'});this.active=!!run?.active;this.applyStatus(run,settings);}
        catch(error){this.showError(error.message);}
        finally{this.controlsBusy=false;}
    },
    note(q,text) {
        let box=q.el.querySelector('.cx-ai-result');
        if(!box){box=document.createElement('div');box.className='cx-ai-result';box.style.cssText='padding:10px;margin:8px 0;border:1px solid #c7d2fe;border-radius:6px;background:#eef2ff;color:#243056;font:14px/1.6 sans-serif;white-space:pre-wrap;';q.el.appendChild(box);}
        box.textContent=text;
    },
    async tick() {
        if(this.busy||!chrome.runtime?.id)return;
        this.busy=true;
        try{
            const {run,settings}=await this.send({type:'CX_AI_STATUS'});
            this.active=!!run?.active;
            if(window.self===window.top)this.applyStatus(run,settings);
            if(!run?.active)return;
            if(this.runId!==run.id||this.epoch!==run.flow?.epoch||this.videoQuizId!==(run.videoQuiz?.id||null)){this.runId=run.id;this.epoch=run.flow?.epoch;this.videoQuizId=run.videoQuiz?.id||null;this.seen.clear();this.ready.clear();this.completed=false;this.pendingReview=null;}
            if(run.continuous&&((run.flow.phase!=='quiz'&&!(run.flow.phase==='media'&&run.videoQuiz?.phase==='answering'))||!CourseFlow.matches(run)))return;
            if(run.videoQuiz&&!QuestionAdapter.list().some(q=>q.videoQuiz&&q.fingerprint===run.videoQuiz.fingerprint))return;
            if(run.continuous&&!run.videoQuiz&&CourseFlow.completedQuiz()){await CourseFlow.acceptCompleted(run);return;}
            if(run.review){try{await this.handleReview(run);}catch(error){await this.send({type:'CX_AI_REVIEW_RESULT',runId:run.id,epoch:run.flow.epoch,reviewId:run.review.id,manual:true,notice:error.message});}return;}
            const questions=QuestionAdapter.list();
            for(let i=0;i<questions.length;i++){
                const q=questions[i],key=q.fingerprint,runId=run.id;
                if(this.seen.get(q.el)===key)continue;
                this.completed=false;
                this.seen.set(q.el,key);
                const label=`${q.videoQuiz?'视频弹题':'题'} ${i+1}`;
                try{
                    if(q.type==='unsupported'||q.options.length<2)throw new Error('未识别为可答的选择题');
                    const original=QuestionAdapter.selection(q);
                    if(original){
                        if(run.continuous&&(q.type==='multiple'||original.split(',').length===1)){
                            this.ready.set(q.el,{fingerprint:key,selection:original});this.note(q,`${label}：保留已有答案 ${original}，将随本页一并提交。`);return;
                        }
                        throw new Error('已有选择，已跳过以保留你的答案');
                    }
                    if(q.needsImage&&!settings.vision){
                        const message=q.encrypted?'自定义字体题需识图（直接读取会乱码）':'图片题需识图';
                        this.note(q,`${label}：${message}。请在设置 → API 配置开启视觉输入，并配置支持图片的视觉模型。`);
                        if(run.continuous&&run.platform==='chaoxing'){
                            this.seen.delete(q.el);
                            await this.send({type:'ADS_INPUT_REQUIRED',runId,epoch:run.flow.epoch,videoQuizId:run.videoQuiz?.id,reason:q.encrypted?'font':'image'});
                            return;
                        }
                        throw new Error(message+'，请在设置 → API 配置开启视觉输入');
                    }
                    this.note(q,`${label}：${q.needsImage?'正在生成题目图片并请求视觉模型':'正在读取并请求模型'}…`);
                    const image=q.needsImage?await QuestionAdapter.image(q):'';
                    const check=await this.send({type:'CX_AI_STATUS'});
                    if(!check.run?.active||check.run.id!==runId||check.run.flow?.epoch!==run.flow?.epoch||check.run.videoQuiz?.id!==run.videoQuiz?.id)return;
                    const result=await this.send({type:'CX_AI_ANSWER',runId,epoch:run.flow?.epoch,videoQuizId:run.videoQuiz?.id,question:{title:q.title,type:q.type,options:q.options.map(o=>({id:o.id,text:o.text})),image}});
                    if(result.busy){this.seen.delete(q.el);return;}
                    const state=await this.send({type:'CX_AI_STATUS'});
                    if(!state.run?.active||state.run.id!==runId||state.run.flow?.epoch!==run.flow?.epoch||state.run.videoQuiz?.id!==run.videoQuiz?.id)return;
                    const a=result.answer;
                    const detail=`模型答案：${a.answers.join('、')||'不确定'} · 置信度 ${Math.round(a.confidence*100)}%\n${a.explanation}`;
                    if(!a.answers.length||a.confidence<result.minConfidence){
                        this.note(q,detail+'\n请在 ADS 控制面板确认是否采用本题答案。');
                        await this.log(`${label}：${a.answers.length?'置信度较低，等待确认':'没有有效建议，等待手动选择'}`,runId);
                        if(run.continuous){
                            const request=await this.send({type:'CX_AI_REVIEW_REQUEST',runId,epoch:run.flow.epoch,videoQuizId:run.videoQuiz?.id,label,answers:a.answers,confidence:a.confidence});
                            if(request.accepted)this.pendingReview={id:request.review.id,q,answer:a,original,label};
                            else this.seen.delete(q.el);
                            return;
                        }
                        this.note(q,detail+'\n未自动选择：需要人工核对');continue;
                    }
                    if(run.autoSelect){
                        await QuestionAdapter.apply(q,a,original,()=>this.active&&this.runId===runId);
                        this.ready.set(q.el,{fingerprint:key,selection:QuestionAdapter.selection(QuestionAdapter.read(q.el)||q)});
                        this.note(q,detail+(run.continuous?'\n已选中，全部题目完成后自动提交。':'\n已选中；请核对后自行提交。'));await this.log(`${label}：已选择 ${a.answers.join(',')}`,runId);
                    }else{this.note(q,detail+'\n预览模式，未选择选项。');await this.log(`${label}：已生成答案预览`,runId);}
                }catch(error){this.note(q,`${label}：${error.message}`);await this.log(`${label}：${error.message}`,runId);if(run.continuous)await CourseFlow.event(run,'RECOVER',{reason:`${label}：${error.message}`});}
                // Yield to other frames; the next tick handles the next question.
                return;
            }
            if(questions.length&&!this.completed){this.completed=true;await this.log(`本题目框架的 ${questions.length} 题已处理完毕，${run.continuous?'准备自动提交':'请核对结果'}。`);}
            if(run.continuous&&questions.length){
                if(this.readyForSubmit())await CourseFlow.onQuestionsReady(run);
                else await CourseFlow.event(run,'RECOVER',{reason:'仍有未完成题目或答案被修改，未提交'});
            }
        }catch(error){this.showError(error.message);}
        finally{this.busy=false;}
    },
    showError(message) {
        const el=document.querySelector('#cx-ai-error');if(el){el.hidden=false;el.textContent=message;}
        if(window.self===window.top&&(this.lastError!==message||Date.now()-(this.lastErrorAt||0)>60000)){
            this.lastError=message;this.lastErrorAt=Date.now();
            this.send({type:'ADS_CLIENT_ERROR',message:String(message).slice(0,500)}).catch(()=>{});
        }
    },
    mount() {
        if(window.self!==window.top)return;
        const panel=document.querySelector('#panel-answer');if(!panel||document.querySelector('#cx-ai-controls'))return;
        const box=document.createElement('section');box.id='cx-ai-controls';
        box.innerHTML=`<div class="cx-run-console">
                <div class="cx-run-heading" role="status"><span class="cx-state-dot" aria-hidden="true"></span><span id="cx-ai-stage">准备就绪</span><span class="cx-live-badge" aria-hidden="true">LIVE</span></div>
                <div class="cx-run-actions">
                    <button id="cx-ai-start" class="cx-run-button" type="button" title="开始运行 (Alt+S)"><svg class="cx-play-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.8c0-.8.8-1.2 1.5-.8l9 6.2c.6.4.6 1.2 0 1.6l-9 6.2c-.7.4-1.5 0-1.5-.8z"/></svg><span class="cx-spinner" aria-hidden="true"></span><span class="cx-button-label">开始运行</span></button>
                    <button id="cx-ai-stop" class="cx-run-button" type="button" title="停止运行 (Alt+S)" disabled><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="3"/></svg><span class="cx-button-label">停止</span></button>
                </div>
                <ol class="cx-flow-steps" aria-label="运行阶段"><li>视频</li><li>答题</li><li>提交</li><li>下一节</li></ol>
            </div>
            <label class="ads-platform-picker">平台<select id="ads-platform-choice" aria-label="平台选择"><option value="auto">自动识别</option><option value="chaoxing">手动 · 学习通</option><option value="zhihuishu-ai">手动 · 智慧树</option><option value="experimental">手动 · 实验平台</option></select></label>
            <div class="ads-runtime" aria-label="运行时间"><span>本次<b data-runtime="sessionMs">00:00:00</b></span><span>今日<b data-runtime="todayMs">00:00:00</b></span><span>累计<b data-runtime="totalMs">00:00:00</b></span></div>
            <button id="ads-lab-open" type="button" hidden>实验适配 · 分析此页</button>
            <p id="cx-ai-mode">视频 · 测验 · 自动继续下一节</p>
            <p id="cx-ai-input-hint" role="status" hidden style="font-size:12px;line-height:1.6;color:#9a6700"></p>
            <section id="cx-ai-review" class="cx-review" aria-label="低置信度答案确认" hidden><b id="cx-review-title"></b><p id="cx-review-text"></p><small id="cx-review-countdown" role="status"></small><div class="cx-review-actions"><button id="cx-review-yes" type="button">是，采用</button><button id="cx-review-no" type="button">否，我来选</button><button id="cx-review-done" type="button" hidden>已选好，继续</button></div></section>
            <div class="cx-log-preview" role="log" aria-label="最近两条运行记录"><div id="cx-log-previous" class="cx-log-line cx-previous" hidden></div><div id="cx-log-latest" class="cx-log-line">等待开始学习</div></div>
            <div class="cx-utility-actions">
                <button id="cx-ai-settings" type="button"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 6h14M3 14h14M7 3v6m6 2v6"/></svg>设置<span aria-hidden="true">↗</span></button>
                <button id="cx-ai-logs" type="button"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 3h10v14H5zM8 7h4M8 10h4M8 13h3"/></svg>日志<span aria-hidden="true">↗</span></button>
            </div><p id="cx-ai-error" role="alert" hidden></p>`;
        panel.appendChild(box);
        const invoke=async(type)=>{
            const lifecycle=['CX_AI_START','CX_AI_STOP'].includes(type);
            if(lifecycle&&this.uiPending)return;
            try{
                box.querySelector('#cx-ai-error').hidden=true;
                // Settings/logs remain accessible even if a run or an adapter fails.
                if(!lifecycle){await this.send({type});return;}
                this.uiPending=type==='CX_AI_START'?'starting':'stopping';this.updateControls();
                const result=await this.send({type,usePreferences:true,adapterId:ADSPlatform.current().id,...(type==='CX_AI_START'?CourseFlow.startContext?.():{})});
                this.uiRun=result.run||this.uiRun;UI.updateState();
            }catch(error){this.showError(error.message);}
            finally{if(lifecycle){this.uiPending=null;try{this.updateControls();}catch(error){this.showError(error.message);}await this.refreshControls();}}
        };
        const lab=box.querySelector('#ads-lab-open');lab.hidden=ADSPlatform.current().id!=='experimental';lab.onclick=()=>invoke('ADS_LAB_OPEN');
        box.querySelector('#ads-platform-choice').onchange=async e=>{try{await this.send({type:'ADS_PLATFORM_SELECT',choice:e.target.value});await this.tick();}catch(error){this.showError(error.message);}};
        box.querySelector('#cx-ai-settings').onclick=()=>invoke('CX_AI_OPEN');
        box.querySelector('#cx-ai-logs').onclick=()=>invoke('CX_AI_LOGS_OPEN');
        box.querySelector('#cx-ai-start').onclick=()=>invoke('CX_AI_START');
        box.querySelector('#cx-ai-stop').onclick=()=>{this.active=false;invoke('CX_AI_STOP');};
        const decide=async choice=>{
            const run=this.uiRun;if(!run?.active||!run.review||this.reviewUiBusy)return;
            this.reviewUiBusy=true;this.updateControls();
            try{await this.send({type:'CX_AI_REVIEW_DECIDE',runId:run.id,epoch:run.flow.epoch,reviewId:run.review.id,choice});}
            catch(error){this.showError(error.message);}
            finally{this.reviewUiBusy=false;await this.tick();}
        };
        box.querySelector('#cx-review-yes').onclick=()=>decide('yes');
        box.querySelector('#cx-review-no').onclick=()=>decide('no');
        box.querySelector('#cx-review-done').onclick=()=>decide('manualDone');
    }
};
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(message?.type==='CX_AI_CANCEL_LOCAL')AIRunner.active=false;
    if(message?.type==='CX_AI_VALIDATE_SUBMISSION'){
        reply({ready:AIRunner.active&&AIRunner.runId===message.runId&&AIRunner.epoch===message.epoch&&AIRunner.readyForSubmit()});
    }
});
AIRunner.mount();AIRunner.refreshControls();
AIRunner.timer=setInterval(()=>{AIRunner.mount();AIRunner.refreshControls();AIRunner.tick();},1500);
