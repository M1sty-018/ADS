/* Continuous course controller. Navigation is owned by the top frame; submission by
 * the quiz frame. Every mutation is bound to a persisted run and card epoch. */
const ChaoxingFlow = {
    busy:false, context:null, mediaToken:null, frameLoads:new WeakMap(), watchedFrames:new WeakSet(),
    watchFrame() {
        const frame=document.querySelector('#iframe');
        if(frame&&!this.watchedFrames.has(frame)){
            this.watchedFrames.add(frame);frame.addEventListener('load',()=>this.frameLoads.set(frame,Date.now()));
        }
    },
    visible(el) {return !!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';},
    text(value) {return ADSQuestionTools.uiText(value);},
    async send(message) {const r=await chrome.runtime.sendMessage(message);if(!r?.ok)throw new Error(r?.error||'扩展连接中断');return r;},
    event(run,event,extra={}) {return this.send({type:'CX_FLOW_UPDATE',runId:run.id,epoch:run.flow.epoch,revision:run.flow.revision,event,...extra});},
    log(run,text) {return this.send({type:'CX_AI_LOG',runId:run.id,text});},
    matches(run) {return this.context?.runId===run.id&&this.context?.epoch===run.flow?.epoch;},
    async onQuestionsReady(run){if(run.videoQuiz)return ChaoxingVideoQuiz.submit(run);return this.event(run,'READY');},
    cards() {
        return [...document.querySelectorAll('li[id^="dct"][cardid]')].map(el=>({id:el.id,key:el.getAttribute('cardid'),label:el.getAttribute('title')||el.querySelector('.spanText')?.textContent||'',el}));
    },
    chapterKey(cards) {return cards.map(c=>c.key).join('|');},
    kind(card) {const label=this.text(card.label);return /视频|文档|课件|PPT/i.test(label)?'media':/测验|作业|测试/.test(label)?'quiz':'unknown';},
    noTask() {
        if(document.querySelector('.TiMu,.singleQuesId,video,iframe'))return false;
        const text=this.text(document.body?.innerText);
        return text.length<1800&&/无需(?:观看|作答|答题|完成)|(?:暂无|没有|无)(?:视频|测验|作业|任务|题目)|非任务点/.test(text);
    },
    broadcast(run) {
        const iframe=document.querySelector('#iframe');
        if(iframe?.contentWindow)iframe.contentWindow.postMessage({action:'CX_FLOW_CONTEXT',runId:run.id,epoch:run.flow.epoch},'*');
    },
    blockedDialog() {
        for(const el of document.querySelectorAll('#verifyCodeWin,#verifyCodeTipWin,#submitBack,#workpop,[role="alertdialog"],.layui-layer-content,.popContent')){
            if(this.visible(el)&&/验证码|人机验证|未达到|请重做|未完成.*任务|未答|漏答/.test(this.text(el.innerText)))return (el.innerText||'').trim().slice(0,180);
        }
        return '';
    },
    completedQuiz() {
        // The review page retains .TiMu elements but has no editable answer controls.
        const status=document.querySelector('.newTestTitle .testTit_status_complete');
        return this.visible(status)&&/已完成/.test(this.text(status.textContent))&&!this.visible(document.querySelector('.ZY_sub .btnSubmit'));
    },
    async acceptCompleted(run) {
        const done=await this.event(run,'ALREADY_DONE');
        if(done.accepted)await this.log(run,run.flow.phase==='quiz'?'本测验已完成，直接继续下一步':'页面已显示测验完成，继续下一步');
    },
    async confirmDialog(run,top=false) {
        if(!run.flow.submitClicked||!['submitting','result'].includes(run.flow.phase))return false;
        const candidates=top?[['#workpop','#popcontent','#popok','workpop:top']]:[
            ['#confirmSubWin','#tipContent','.bluebtn[onclick*="submitCheckTimes"]','inline'],
            ['#workpop','#popcontent','#popok','workpop:frame']
        ];
        for(const [selector,textSelector,buttonSelector,key] of candidates){
            const dialog=document.querySelector(selector);if(!this.visible(dialog))continue;
            const text=this.text(dialog.querySelector(textSelector)?.innerText),button=dialog.querySelector(buttonSelector);
            if(!/^(?:是否)?确认提交(?:吗)?[？?！!。\s]*$/.test(text)||!this.visible(button)||!/^(提交|确定|确认)$/.test(this.text(button.textContent))){
                if(!run.flow.confirmations?.[key])await this.event(run,'RECOVER',{reason:'提交弹窗内容需要处理：'+text.slice(0,160)});
                return true;
            }
            if(button.disabled||button.getAttribute('aria-disabled')==='true')return true;
            if(run.flow.confirmations?.[key])continue;
            if(!top&&(typeof AIRunner==='undefined'||!AIRunner.readyForSubmit())){
                await this.event(run,'RECOVER',{reason:'提交前答案已改变，未自动提交'});return true;
            }
            const claim=await this.event(run,'CONFIRM',{dialogKey:key});
            if(claim.accepted&&await this.stillActive(run)&&this.visible(dialog)&&this.visible(button)){
                if(!top&&!AIRunner.readyForSubmit())return true;
                button.click();await this.log(run,top?'已确认课程顶层提交弹窗，等待提交结果':'已确认题目页提交弹窗，继续等待后续确认或提交结果');
            }
            return true;
        }
        return false;
    },
    async openCard(run,cards,index,initial=false) {
        this.watchFrame();
        if(!cards[index])return this.event(run,'RECOVER',{reason:'没有识别到可切换的章节卡片'});
        const card=cards[index];
        const r=await this.event(run,'PLAN',{patch:{phase:'opening',cards:cards.map(({id,key,label})=>({id,key,label})),index,chapterKey:this.chapterKey(cards),cardKey:card.key,initial,waitForLoad:!card.el.classList.contains('active')}});
        if(r.accepted){
            await this.log(run,`进入${card.label}（${index+1}/${cards.length}）`);
            const state=await this.send({type:'CX_AI_STATUS'});
            if(state.run?.active&&state.run.id===run.id&&state.run.flow.epoch===r.run.flow.epoch&&!card.el.classList.contains('active'))card.el.click();
        }
    },
    async topTick(run) {
        const f=run.flow,cards=this.cards(),key=this.chapterKey(cards),elapsed=Date.now()-f.since;
        if(f.phase==='recovering'){
            if(cards.length&&f.chapterKey&&key!==f.chapterKey)return this.openCard(run,cards,0);
            if(Date.now()>=f.recoverUntil){
                const cancel=document.querySelector('#workpop #popno');
                if(this.visible(cancel)&&/取消|返回/.test(cancel.textContent||''))cancel.click();
                return this.event(run,'RECOVER_ADVANCE',{noCards:!cards.length});
            }
            return;
        }
        const blocked=this.blockedDialog();if(blocked&&!['cardDone','next'].includes(f.phase))return this.event(run,'RECOVER',{reason:blocked});
        if(f.phase==='plan'){
            if(!cards.length){if(elapsed>5000)await this.event(run,'RECOVER',{reason:'当前页没有可识别的课程页签'});return;}
            const active=cards.findIndex(c=>c.el.classList.contains('active'));
            return this.openCard(run,cards,Math.max(active,0));
        }
        if(f.phase==='next'){
            if(cards.length&&key!==f.chapterKey)return this.openCard(run,cards,0);
            if(elapsed>45000)return this.event(run,'RECOVER',{reason:'下一节未加载完成'});
            if(!f.nextClicked){
                const next=document.querySelector('#prevNextFocusNext,.prev_next.next');
                if(next&&(!this.visible(next)||next.classList.contains('disabled')||next.getAttribute('aria-disabled')==='true')&&cards.length&&f.index===cards.length-1)return this.event(run,'FINISH');
                if(!this.visible(next)||next.classList.contains('disabled')||next.getAttribute('aria-disabled')==='true')return this.event(run,'RECOVER',{reason:'暂时没有可用的下一节按钮，稍后重试'});
                const r=await this.event(run,'NEXT_CLICK');
                if(r.accepted){const current=await this.send({type:'CX_AI_STATUS'});if(current.run?.active&&current.run.id===run.id&&current.run.flow.epoch===f.epoch){next.click();await this.log(run,'本节完成，进入下一节');}}
            }
            return;
        }
        if(!cards.length||key!==f.chapterKey)return this.event(run,'RECOVER',{reason:'章节结构变化，等待重新识别'});
        if(f.phase==='opening'){
            if(elapsed<2200)return;
            if(f.waitForLoad&&(this.frameLoads.get(document.querySelector('#iframe'))||0)<f.since){
                if(elapsed>20000)await this.event(run,'RECOVER',{reason:'目标卡片尚未加载完成'});return;
            }
            const card=cards[f.index];
            if(card?.key!==f.cardKey||!card.el.classList.contains('active')){
                if(elapsed>15000)await this.event(run,'RECOVER',{reason:'卡片切换失败'});return;
            }
            return this.event(run,'PLAN',{patch:{phase:this.kind(card)}});
        }
        if(f.phase==='cardDone'){
            if(f.index+1<cards.length)return this.openCard(run,cards,f.index+1);
            return this.event(run,'PLAN',{patch:{phase:'next'}});
        }
        if(!cards[f.index]?.el.classList.contains('active'))return this.event(run,'RECOVER',{reason:'当前页签发生变化，等待继续'});
        if(f.phase==='unknown'){
            // Broadcast context briefly so child frames with actual quiz/video DOM can self-discover.
            if(elapsed<3500&&document.querySelector('#iframe')){this.broadcast(run);return;}
            return this.event(run,'RECOVER',{reason:'非典型页面：'+cards[f.index].label});
        }
        // A low-confidence decision or manual answer keeps this run alive in place.
        if(run.inputRequired||(f.phase==='quiz'&&run.review)||f.phase==='media'&&run.videoQuiz){this.broadcast(run);return;}
        const limit=f.phase==='media'?2*60*60*1000:f.phase==='quiz'?5*60*1000:60000;
        if(elapsed>limit)return this.event(run,'RECOVER',{reason:`${{media:'视频播放',quiz:'题目读取或作答',submitting:'提交确认',result:'提交结果确认'}[f.phase]||'页面'}等待超时`});
        if(['media','quiz'].includes(f.phase)&&elapsed>5000){
            // An absent outer frame cannot report its own failure.
            const frame=document.querySelector('#iframe');
            if(!frame)return this.event(run,'RECOVER',{reason:'当前卡片没有可读取的内容框架'});
        }
        if(await this.confirmDialog(run,true))return;
        this.broadcast(run);
    },
    async frameTick(run,owner) {
        const f=run.flow;
        if(!this.matches(run)||f.phase==='recovering')return;
        if(f.phase==='media'&&document.querySelector('video')&&await ChaoxingVideoQuiz.tick(run))return;
        if(run.inputRequired)return;
        const blocked=this.blockedDialog();if(blocked)return this.event(run,'RECOVER',{reason:blocked});
        if(f.phase==='unknown'&&document.readyState==='complete'){
            if(this.noTask())return this.event(run,'SKIP',{reason:'本页无需观看或作答，继续下一步'});
            if(document.querySelector('.TiMu,.singleQuesId')||(typeof QuestionAdapter!=='undefined'&&QuestionAdapter.list().length))return this.event(run,'DISCOVER',{phase:'quiz'});
            if(document.querySelector('video,.ans-cc iframe[module*="video"],.ans-cc iframe[module*="doc"],.ans-cc iframe[module*="pdf"],.ans-cc iframe[module*="ppt"]'))return this.event(run,'DISCOVER',{phase:'media'});
            return;
        }
        if(['media','quiz'].includes(f.phase)&&document.readyState==='complete'&&Date.now()-f.since>4000){
            if(this.noTask())return this.event(run,'SKIP',{reason:'本页无需观看或作答，继续下一步'});
            // Allow delayed nested work frames to mount before classifying a leaf.
            if(!document.querySelector('iframe,video,.TiMu,.singleQuesId')&&(f.phase==='quiz'||!document.querySelector('.ans-cc'))&&Date.now()-f.since>8000)return this.event(run,'RECOVER',{reason:'本页未识别到视频或可答题目'});
        }
        if(['quiz','submitting','result'].includes(f.phase)&&this.completedQuiz()){await this.acceptCompleted(run);return;}
        if(f.phase==='media'&&document.querySelector('.ans-cc')){
            const token=run.id+':'+f.epoch;
            if(this.mediaToken===token)return;
            const claim=await this.event(run,'MEDIA_CLAIM');if(!claim.accepted)return;
            this.mediaToken=token;
            State.get(memory=>{
                if(this.mediaToken!==token)return;
                TaskManager.start(run.cxVideoSpeed??memory[KEYS.VIDEO_SPEED],error=>error?this.event(run,'RECOVER',{reason:error}):this.event(run,'MEDIA_DONE'),true);
            });
        }
        if(f.phase==='quiz'&&document.querySelector('.ans-cc')){
            const works=[...document.querySelectorAll('iframe')].filter(el=>/\/work\//.test(el.src));
            if(works.length>1)await this.event(run,'RECOVER',{reason:'同一卡片包含多个测验，暂不支持合并提交'});
        }
        if(owner&&['submitting','result'].includes(f.phase))await this.submissionTick(run);
    },
    async submissionTick(run) {
        const f=run.flow,blocked=this.blockedDialog();
        if(blocked)return this.event(run,'RECOVER',{reason:blocked});
        if(this.completedQuiz()){
            const done=await this.event(run,'SUCCESS');if(done.accepted)await this.log(run,'页面已显示测验完成，继续下一步');return;
        }
        if(f.phase==='submitting'){
            if(!f.submitClicked){
                if(typeof AIRunner==='undefined'||!AIRunner.readyForSubmit())return this.event(run,'RECOVER',{reason:'答案发生变化或仍有未完成题目，未提交'});
                const submit=document.querySelector('.ZY_sub .btnSubmit[onclick*="btnBlueSubmit"],.ZY_sub .btnSubmit');
                if(!this.visible(submit))return this.event(run,'RECOVER',{reason:'未找到已适配的提交按钮'});
                const claim=await this.event(run,'SUBMIT');
                if(claim.accepted&&await this.stillActive(run)&&AIRunner.readyForSubmit()){submit.click();await this.log(run,'已点击提交，等待确认弹窗');}
                return;
            }
            await this.confirmDialog(run);
        }else if(f.phase==='result'){
            if(await this.confirmDialog(run))return;
            // A click or a disappearing form is not a successful submission.
            const submit=document.querySelector('.ZY_sub .btnSubmit');
            const text=this.text(document.body?.innerText);
            const success=/提交成功|已提交|已批阅|待批阅|(?:完成|提交)时间\s*[:：]|(?:作业|测验|任务)状态\s*[:：]?\s*已完成/.test(text);
            if(!this.visible(submit)&&success&&!/未达到.{0,12}(及格|通过)|请重做|提交失败/.test(text)){
                const done=await this.event(run,'SUCCESS');if(done.accepted)await this.log(run,'已确认提交结果，本测验完成');
            }
        }
    },
    async stillActive(run) {const s=await this.send({type:'CX_AI_STATUS'});return s.run?.active&&s.run.id===run.id&&s.run.flow?.epoch===run.flow.epoch;},
    stop() {this.mediaToken=null;this.context=null;if(typeof TaskManager!=='undefined'&&TaskManager.aiMode){TaskManager.stop();TaskManager.aiMode=false;}},
};
