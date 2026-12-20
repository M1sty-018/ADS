/* DOM-based adapter. Only the platform's rendered completion signals count as done. */
const ZhihuishuFlow={
    playingVideo:null,lastPlay:0,stableKey:'',stableSince:0,documentStep:0,skippedOptionalNodeId:'',
    info(){return ADSCatalog.info(location.href);},
    startContext(){const el=document.querySelector('[id^="knowledgeId-"]');return {nodeId:el?.id.match(/^knowledgeId-(\d+)$/)?.[1]};},
    text(el){return (el?.innerText||el?.textContent||'').replace(/\s+/g,' ').trim();},
    stage(run){
        const f=run?.flow;
        if(run?.recovery)return ['等待返回课程 · '+Math.max(0,Math.ceil((run.recovery.deadline-Date.now())/1000))+' 秒',3];
        const stages={document:['正在阅读资料',0],external:['正在打开外链并返回',3],verifying:['正在确认任务完成',3],quizOpening:['正在进入知识点练习',1],questionOpening:['正在保存并切换题目',1],returning:['正在返回知识点',3],waiting:[f?.waitReason||'等待页面恢复',3]};
        return stages[f?.phase];
    },
    isOptionalNode(el){
        if(!el)return false;
        if(el.matches('.optional,.elective,[data-optional="true"]'))return true;
        const progress=this.text(el.querySelector('.collapse-info-progress'));
        if(/选学|选修/.test(progress)&&!/必学|必修/.test(progress))return true;
        const titleArea=this.text(el.querySelector('.section-item-collapse-title'));
        if(/(?:^|[\s【\[（(])(?:选学|选修)(?:模块|章节|单元|知识点|课程)?(?:[\s】\]）)]|$)/.test(titleArea))return true;
        for(let p=el.parentElement;p;p=p.parentElement){
            if(p.classList.contains('el-collapse-item')){
                const headerText=this.text(p.querySelector(':scope > .el-collapse-item__header, :scope > div > .el-collapse-item__header'));
                if(/选学|选修/.test(headerText)&&!/必学|必修/.test(headerText))return true;
            }
        }
        return false;
    },
    nodes(){return [...document.querySelectorAll('.section-item-collapse-info')].map((el,index)=>({el,index,title:this.text(el.querySelector('.section-item-collapse-title .title-text')),optional:this.isOptionalNode(el)})).filter(n=>n.title);},
    node(){return this.nodes().find(n=>n.el.classList.contains('active'));},
    resources(){
        const nodeId=this.info()?.nodeId,groups=[...document.querySelectorAll('#middle-section-id .resources-list')];
        return groups.flatMap((group,groupIndex)=>{
            const heading=this.text(group.previousElementSibling||group.parentElement?.previousElementSibling);
            const required=/选学|选修|拓展/.test(heading)?false:/必学|必修/.test(heading)?true:groupIndex===0;
            return [...group.querySelectorAll('.basic-info-video-card-container')].map(el=>({el,required}));
        }).map((r,index)=>{
            const label=this.text(r.el.querySelector('h5.video-title')),icon=r.el.querySelector('.icon-box');
            const kind=icon?.classList.contains('video')?'video':icon?.matches('.bzhan,.zhiwang')?'external':icon?.classList.contains('book')||/\.(pptx?|pdf|docx?)$/i.test(label)?'document':'unknown';
            const complete=[...r.el.querySelectorAll('.finished-icon')].some(e=>/^(已完成|100%)$/.test(this.text(e)));
            return {...r,index,label,kind,nodeId,key:`resource:${nodeId}:${index}:${label}`,complete};
        }).filter(r=>r.label);
    },
    stable(){
        const info=this.info(),node=this.node();if(info?.kind!=='learn'||!node||!document.querySelector('.simplified-mastery'))return false;
        const title=this.text(document.querySelector('.point-title-text'));
        if(title&&title!==node.title)return false;
        const key=info.nodeId+'|'+node.title+'|'+this.resources().map(r=>r.label).join('|');
        if(key!==this.stableKey){this.stableKey=key;this.stableSince=Date.now();return false;}
        return Date.now()-this.stableSince>=1500;
    },
    matches(run){const i=this.info();return window.self===window.top&&i?.id==='zhihuishu-ai'&&i.kind==='quiz'&&i.nodeId===run.flow?.nodeId;},
    completedQuiz(){
        const root=document.querySelector('#app-content')||document.querySelector('#app');
        if(!root||this.visible(root.querySelector('.reviewDone')))return false;
        return /提交成功|作业已完成|已提交|练习结果|作答结果|本次得分|本次掌握度/.test(this.text(root));
    },
    async acceptCompleted(run){return this.event(run,'QUIZ_DONE');},
    blocked(){
        for(const d of document.querySelectorAll('.el-dialog,.el-message-box,[role="alertdialog"]'))if(this.visible(d)&&/验证码|人机验证|登录失效|重新登录/.test(this.text(d)))return this.text(d).slice(0,100);
        return '';
    },
    async act(run,fn){if(await this.stillActive(run))fn();},
    async selectTask(run,t){
        const r=await this.event(run,'TASK',{task:{key:t.key,label:t.label,kind:t.kind,index:t.index,nodeId:t.nodeId},nodeTitle:this.node()?.title||''});
        if(!r.accepted)return;
        if(t.kind==='quiz')return;
        if(t.kind==='external'){
            const armed=await this.send({type:'ADS_EXTERNAL_ARM',runId:r.run.id,epoch:r.run.flow.epoch});
            if(armed.accepted)await this.act(armed.run,()=>t.el.querySelector('.video-wrap')?.click());
        }else if(!t.el.classList.contains('active'))await this.act(r.run,()=>t.el.querySelector('.video-wrap')?.click());
    },
    async plan(run){
        const info=this.info();
        if(info.kind==='quiz'||info.kind==='history')return this.selectTask(run,{key:'quiz:'+info.nodeId,label:'知识点练习',kind:'quiz',nodeId:info.nodeId,index:-1});
        if(!this.stable()){
            if(Date.now()-run.flow.since>30000)return this.event(run,'RECOVER',{reason:'知识点资源尚未稳定加载',skipNode:true});return;
        }
        if(run.results?.['node:'+info.nodeId]?.status==='skipped')return this.nextNode(run);
        if(run.zhsIncludeOptionalModules!==true&&this.node()?.optional){
            if(this.skippedOptionalNodeId!==info.nodeId){
                this.skippedOptionalNodeId=info.nodeId;
                await this.log(run,'已跳过选学模块知识点：'+this.node().title);
            }
            return this.nextNode(run);
        }
        const tasks=this.resources().filter(r=>run.zhsIncludeOptional!==false||r.required);
        const todo=tasks.find(r=>!r.complete&&!run.results?.[r.key]);
        if(todo)return this.selectTask(run,todo);
        const mastery=this.text(document.querySelector('.simplified-mastery'));
        if(/免考|无练习题/.test(mastery))return this.nextNode(run);
        const score=Number(mastery.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]);
        const quizKey='quiz:'+info.nodeId;
        if(run.results?.[quizKey])return this.nextNode(run);
        if(Number.isFinite(score)&&score>=(run.zhsMasteryTarget??100))return this.event(run,'QUIZ_VERIFIED',{passed:true,evidence:'页面最高掌握度 '+score+'%'});
        if((run.attempts?.[info.nodeId]||0)>=2)return this.event(run,'QUIZ_VERIFIED',{passed:false,evidence:'两次练习后最高掌握度 '+score+'%，未达目标'});
        const button=document.querySelector('.simplified-mastery__action');
        if(this.visible(button)&&/去提升/.test(this.text(button)))return this.selectTask(run,{key:quizKey,label:'知识点练习',kind:'quiz',nodeId:info.nodeId,index:-1});
        return this.event(run,'RECOVER',{reason:'当前知识点暂无可用练习入口',skipNode:true});
    },
    async nextNode(run){
        const nodes=this.nodes(),current=this.node();
        // node() constructs fresh objects, so use the observed DOM element identity.
        const actual=nodes.findIndex(n=>n.el===current?.el);
        if(actual<0)return this.event(run,'RECOVER',{reason:'未找到当前知识点位置',skipNode:true});
        const includeOptionalModules=run.zhsIncludeOptionalModules===true;
        const next=nodes.slice(actual+1).find(n=>includeOptionalModules||!n.optional);
        if(!next){
            const collapsed=[...document.querySelectorAll('.el-collapse-item__header[aria-expanded="false"]')].filter(b=>{
                if(includeOptionalModules)return true;
                const h=this.text(b);
                return !(/选学|选修/.test(h)&&!/必学|必修/.test(h));
            });
            if(collapsed.length){await this.act(run,()=>collapsed.forEach(b=>b.click()));this.stableKey='';return;}
        }
        return this.event(run,'NEXT_NODE',{title:current.title,nextTitle:next?.title||'',nextIndex:next?.index??-1});
    },
    expandNode(el){
        const wraps=[];for(let p=el.parentElement;p;p=p.parentElement)if(p.classList.contains('el-collapse-item__wrap'))wraps.unshift(p);
        for(const wrap of wraps){const b=wrap.previousElementSibling;if(b?.matches('button[aria-expanded="false"]'))b.click();}
        el.scrollIntoView({block:'nearest'});(el.querySelector('.collapse-info-progress')||el).click();
    },
    async navigate(run,mode,fn){
        const r=await this.event(run,'NAVIGATE',{mode});if(r.accepted)await this.act(r.run,fn);
    },
    async onQuestionsReady(run){
        const q=QuestionAdapter.list()[0];if(!q)return;
        const cards=[...document.querySelectorAll('.font-sec-style-node')];
        const unanswered=cards.find(e=>Number(this.text(e))!==q.number&&!e.parentElement.classList.contains('answer'));
        if(unanswered){
            const r=await this.event(run,'QUESTION_NEXT',{fingerprint:q.fingerprint});
            if(r.accepted)await this.act(r.run,()=>{
                const next=document.querySelector('.next-topic');
                if(Number(this.text(unanswered))===q.number+1&&this.visible(next)&&!next.classList.contains('nonext'))next.click();
                else unanswered.click();
            });
            return;
        }
        if(!cards.length)return this.event(run,'RECOVER',{reason:'未识别到完整答题卡，未提交'});
        return this.event(run,'READY');
    },
    allOtherQuestionsSaved(){
        const q=QuestionAdapter.list()[0],cards=[...document.querySelectorAll('.font-sec-style-node')];
        return !!q&&cards.length>0&&cards.every(e=>Number(this.text(e))===q.number||e.parentElement.classList.contains('answer'));
    },
    async submit(run){
        if(this.completedQuiz())return this.acceptCompleted(run);
        const f=run.flow;
        if(!f.submitClicked){
            if(!AIRunner.readyForSubmit()||!this.allOtherQuestionsSaved())return this.event(run,'RECOVER',{reason:'答题卡仍有未保存答案，未提交'});
            const button=document.querySelector('.reviewDone');
            if(!this.visible(button)||!/^提交(作业|试卷)$/.test(this.text(button)))return this.event(run,'RECOVER',{reason:'提交入口尚未就绪'});
            const r=await this.event(run,'SUBMIT');if(r.accepted)await this.act(r.run,()=>button.click());return;
        }
        const dialogs=[...document.querySelectorAll('.el-dialog,.el-message-box')].filter(d=>this.visible(d)&&!d.closest('.questionContent'));
        for(const [index,dialog] of dialogs.entries()){
            const text=this.text(dialog),buttons=[...dialog.querySelectorAll('.comfirm,button')];
            const button=buttons.find(b=>this.visible(b)&&/^(确定|确认|提交|交卷|确认提交)$/.test(this.text(b)));
            if(!button)continue;
            if(/未作答|未答|未完成|漏答|删除|退出|验证码|人机验证/.test(text))return this.event(run,'RECOVER',{reason:'提交提示需要处理：'+text.slice(0,120)});
            if(!/提交|交卷/.test(text))continue;
            const key=index+':'+text.slice(0,180);
            if(f.confirmations?.[key])continue;
            const r=await this.event(run,'CONFIRM',{dialogKey:key});if(r.accepted)await this.act(r.run,()=>button.click());return;
        }
        // The platform may navigate straight back to the learning report after submission.
        if(this.info()?.kind==='history')return this.acceptCompleted(run);
        if(Date.now()-f.since>60000)return this.event(run,'RECOVER',{reason:'提交后尚未检测到成功结果'});
    },
    async topTick(run){
        const f=run.flow,info=this.info(),elapsed=Date.now()-f.since;
        if(run.recovery)return;
        if(!info)return;
        const blocked=this.blocked();
        if(blocked){if(f.phase!=='waiting')await this.event(run,'WAIT',{reason:blocked});return;}
        if(f.phase==='waiting')return this.event(run,'STAGE',{phase:f.waitPhase});
        if(info.kind==='learn'&&f.nodeId&&info.nodeId!==f.nodeId&&f.phase!=='next')return this.event(run,'RESET_NODE');
        if(f.phase==='recovering'){
            if(Date.now()>=f.recoverUntil)return this.event(run,'RECOVER_ADVANCE');return;
        }
        if(['plan','cardDone'].includes(f.phase))return this.plan(run);
        if(f.phase==='next'){
            if(info.nodeId!==f.nodeId&&this.stable()&&this.node()?.title===f.nextTitle)return this.event(run,'NODE_OPENED');
            if(!f.nextTitle&&f.nextIndex===-1)return this.event(run,'FINISH');
            if(elapsed>30000)return this.event(run,'RECOVER',{reason:'下一知识点未加载',skipNode:true});
            if(!f.nav){const node=this.nodes().find(n=>n.index===f.nextIndex&&n.title===f.nextTitle);if(node)return this.navigate(run,'node',()=>this.expandNode(node.el));}return;
        }
        if(f.phase==='returning'){
            if(info.kind==='learn'&&info.nodeId===f.nodeId&&this.stable())return this.event(run,'RETURNED');
            if(!f.nav||f.nav.mode!=='home')return this.navigate(run,'home',()=>{location.href=f.homeUrl||info.homeUrl;});
            return;
        }
        if(f.phase==='quizOpening'){
            if(info.kind==='quiz'&&QuestionAdapter.list().length)return this.event(run,'STAGE',{phase:'quiz'});
            if(elapsed>45000)return this.event(run,'RECOVER',{reason:'练习页面未加载'});
            if(f.nav?.source===location.href)return;
            const button=info.kind==='history'?document.querySelector('.improve-btn'):document.querySelector('.simplified-mastery__action');
            if(this.visible(button)&&/去提升/.test(this.text(button)))return this.navigate(run,'quiz',()=>button.click());return;
        }
        if(f.phase==='questionOpening'){
            const q=QuestionAdapter.list()[0];
            if(q&&q.fingerprint!==f.previousQuestion)return this.event(run,'STAGE',{phase:'quiz'});
            if(elapsed>20000)return this.event(run,'RECOVER',{reason:'下一题未加载或答案未保存'});return;
        }
        if(['submitting','result'].includes(f.phase))return this.submit(run);
        if(f.phase==='quiz'){
            if(run.review)return;
            if(this.completedQuiz())return this.acceptCompleted(run);
            if(elapsed>180000)return this.event(run,'RECOVER',{reason:'题目处理等待超时'});return;
        }
        if(f.phase==='external')return; // The background coordinator survives tab navigation.
        const task=this.resources().find(r=>r.key===f.task?.key);
        if(!task){if(elapsed>20000)await this.event(run,'RECOVER',{reason:'当前资源已变化或尚未加载'});return;}
        if(task.complete){if(this.playingVideo){this.playingVideo.pause();this.playingVideo=null;}return this.event(run,'RESOURCE_DONE',{evidence:'资源卡片显示 '+this.text(task.el.querySelector('.finished-icon'))});}
        if(f.phase==='opening'){
            if(elapsed<2000)return;
            if(!task.el.classList.contains('active')){if(elapsed>15000)await this.event(run,'RECOVER',{reason:'资源未成功打开'});return;}
            if(task.kind==='video')return this.event(run,'STAGE',{phase:'media'});
            if(task.kind==='document')return this.event(run,'STAGE',{phase:'document'});
            return this.event(run,'RECOVER',{reason:'暂不支持的资源类型：'+task.label});
        }
        if(f.phase==='media'){
            const video=[...document.querySelectorAll('#middle-section-id video')].find(v=>this.visible(v));
            if(!video){if(elapsed>20000)await this.event(run,'RECOVER',{reason:'视频播放器未加载'});return;}
            this.playingVideo=video;
            if(this.progress?.video!==video||this.progress.time!==video.currentTime)this.progress={video,time:video.currentTime,at:Date.now()};
            if(video.ended)return this.event(run,'STAGE',{phase:'verifying'});
            if(video.paused&&Date.now()-this.lastPlay>4000){this.lastPlay=Date.now();if(await this.stillActive(run)){video.muted=true;try{await video.play();}catch{await this.log(run,'浏览器暂未允许播放，将重试；可手动点击一次播放');}}}
            await this.selectMaxSpeed(run,video);
            if(Date.now()-this.progress.at>90000)return this.event(run,'RECOVER',{reason:'视频播放进度长时间未变化'});
            if(elapsed>2*60*60*1000)return this.event(run,'RECOVER',{reason:'视频长时间未完成'});return;
        }
        if(f.phase==='document'){
            if(Date.now()-this.documentStep>2500){
                this.documentStep=Date.now();
                const pages=[...document.querySelectorAll('.ppt-preview-container .div-img-container')],current=pages.findIndex(p=>p.classList.contains('choose'));
                if(pages[current+1])await this.act(run,()=>pages[current+1].click());
                else{const preview=document.querySelector('.preview-content');if(preview)await this.act(run,()=>{for(const el of [preview,...preview.querySelectorAll('div')])if(el.clientHeight>100&&el.scrollHeight>el.clientHeight+20)el.scrollTop+=el.clientHeight;});}
            }
            if(elapsed>60000)return this.event(run,'RECOVER',{reason:'阅读后平台尚未确认资源完成'});return;
        }
        if(f.phase==='verifying'&&elapsed>20000)return this.event(run,'RECOVER',{reason:'平台尚未确认资源完成'});
    },
    async selectMaxSpeed(run,video){
        const autoMax=run.zhsAutoMaxSpeed===true;
        const target=Number(run.zhsVideoSpeed??0);
        if(!autoMax&&target<=0)return;
        const root=video.closest('#middle-section-id')||document;
        const parseRate=el=>{
            const attr=Number(el.getAttribute('rate')??el.getAttribute('data-rate'));
            if(Number.isFinite(attr)&&attr>0)return attr;
            const m=this.text(el).match(/(\d+(?:\.\d+)?)\s*[xX×]/);
            return m?Number(m[1]):NaN;
        };
        const options=[...(root.querySelectorAll('.speedBox .speedTab')||[])].map(el=>({el,rate:parseRate(el)})).filter(o=>Number.isFinite(o.rate)&&o.rate>0&&!o.el.matches('[disabled],[aria-disabled="true"],.disabled')).sort((a,b)=>b.rate-a.rate);
        const best=autoMax?options[0]:(options.find(o=>Math.abs(o.rate-target)<.01)||options.find(o=>o.rate<=target+.01));
        if(!best||Math.abs(video.playbackRate-best.rate)<.01)return;
        if(this.speedAttempt?.video===video&&Date.now()-this.speedAttempt.at<3000)return;
        this.speedAttempt={video,at:Date.now()};
        if(!await this.stillActive(run)||!best.el.isConnected)return;
        best.el.click();
        if(Math.abs(video.playbackRate-best.rate)<.01)await this.log(run,(autoMax?'已选择播放器最高倍速 ':'已选择播放器倍速 ')+best.rate+'×');
    },
    stop(){if(this.playingVideo){this.playingVideo.pause();this.playingVideo=null;}this.stableKey='';this.speedAttempt=null;this.skippedOptionalNodeId='';}
};
