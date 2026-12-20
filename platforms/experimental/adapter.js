const ExperimentalProfile={rules:null,fallbackQuestions:[]};
const ExperimentalQuestions={
    selector:'',
    listRules(doc=document){const s=ExperimentalProfile.rules?.selectors;if(!s)return [];try{return ADSExperimentalDOM.query(s.question,doc).slice(0,40).map(el=>this.readRule(el)).filter(Boolean);}catch{return [];}},
    list(doc=document){
        const ruled=this.listRules(doc);
        if(ruled.length)return ruled;
        if(!ExperimentalProfile.fallbackQuestions.length)return [];
        return ExperimentalProfile.fallbackQuestions.map(q=>this.readFallback(q)).filter(Boolean);
    },
    readRule(el){
        const s=ExperimentalProfile.rules?.selectors;if(!s||!ADSExperimentalDOM.visible(el))return null;
        const titles=ADSExperimentalDOM.query(s.title,el),inputs=ADSExperimentalDOM.query(s.options,el);if(titles.length!==1||inputs.length<2||inputs.some(i=>!i.matches('input[type=radio],input[type=checkbox]')))return null;
        const titleEl=titles[0],title=titleEl.textContent.trim();
        const options=inputs.map((input,i)=>{const label=[...(input.labels||[])].find(l=>el.contains(l))||input.closest('label')||input.parentElement;const textEl=s.optionText?label.querySelector(s.optionText):label;return {id:String.fromCharCode(65+i),value:String.fromCharCode(65+i),row:input,marker:input,textEl:textEl||label,text:(textEl||label).textContent.trim()};});
        const type=inputs.every(i=>i.type==='checkbox')?'multiple':inputs.every(i=>i.type==='radio')?(/判断/.test(ADSQuestionTools.uiText(title))?'judge':'single'):'unsupported';
        const visual=ADSQuestionTools.visualNeeds([titleEl,...options.map(o=>o.textEl)]);
        return {el,titleEl,title,type,options,...visual,fingerprint:JSON.stringify([title,type,options.map(o=>[o.id,o.text])])};
    },
    readFallback(cached){
        if(!cached||!cached.el?.isConnected||!cached.titleEl?.isConnected)return null;
        if(!cached.options.every(o=>o.row?.isConnected))return null;
        return cached;
    },
    read(el){
        const ruled=this.readRule(el);
        if(ruled)return ruled;
        const fb=ExperimentalProfile.fallbackQuestions.find(q=>q.el===el);
        return fb?this.readFallback(fb):null;
    },
    selected(o){return typeof ADSSemanticDOM!=='undefined'?ADSSemanticDOM.isOptionSelected(o):!!o.marker?.checked;}
};
Object.setPrototypeOf(ExperimentalQuestions,ADSQuestionTools);
const ExperimentalFlow={
    playingVideo:null,rules:null,lastPlay:0,missing:'',fallback:null,fallbackTriedSig:'',fallbackNextTriedSig:'',popupAttempts:0,
    clearFallback(){this.fallback=null;ExperimentalProfile.fallbackQuestions=[];this.fallbackTriedSig='';this.fallbackNextTriedSig='';this.popupAttempts=0;},
    stage(run){if(!run?.active)return null;const phase=run.flow?.phase;if(!ExperimentalProfile.rules&&run.aiFallback===false)return ['等待设置适配规则',0];return {plan:['识别实验页面',0],cardDone:['当前任务已完成',3],next:['等待下一页面',3]}[phase]||(run.notice?[run.notice,1]:null);},
    matches(run){return run.platform==='experimental'&&run.flow?.phase==='quiz';},
    completedQuiz(){return false;},
    signature(){
        const ruleVideos=ADSExperimentalDOM.query(ExperimentalProfile.rules?.selectors.video).map(v=>v.currentSrc||v.getAttribute('src')||'');
        const allVideos=ruleVideos.length?ruleVideos:[...document.querySelectorAll('video')].map(v=>v.currentSrc||v.getAttribute('src')||'v');
        const bodyHint=ADSExperimentalDOM.clean((document.querySelector('main')||document.body)?.textContent||'').slice(0,240);
        return JSON.stringify([location.href,ExperimentalQuestions.list().map(q=>q.fingerprint),allVideos,bodyHint]);
    },
    one(key){const s=ExperimentalProfile.rules?.selectors[key],items=ADSExperimentalDOM.query(s);return items.length===1?items[0]:null;},
    text(el){return ADSQuestionTools.uiText(el?.textContent||el?.value||'');},
    permitted(el,kind){
        if(!el||el.disabled||el.getAttribute('aria-disabled')==='true'||!ADSExperimentalDOM.visible(el))return false;
        const text=this.text(el),labels={submit:/^(提交|提交答案|提交作业|交卷)$/,confirm:/^(确定|确认|提交|确认提交|是)$/,next:/^(下一节|下一页|下一题|下一步|继续学习|继续)$/};
        if(!labels[kind].test(text))return false;
        if(el.matches('a[href]')){try{const u=new URL(el.getAttribute('href'),location.href);if(u.protocol==='javascript:'){if(!/^javascript:(?:void\(0\);?|;)$/i.test(el.getAttribute('href')))return false;}else if(u.origin!==location.origin)return false;}catch{return false;}}
        return true;
    },
    resolveVideo(){
        const v=this.one('video');if(v)return v;
        if(this.fallback?.plan?.videoId){
            const fv=this.fallback.registry.get(this.fallback.plan.videoId);
            if(typeof ADSSemanticDOM!=='undefined'&&ADSSemanticDOM.isSafeAction(fv,'video'))return fv;
        }
        return null;
    },
    resolveControl(kind){
        const ruled=this.one(kind);
        if(ruled&&this.permitted(ruled,kind))return ruled;
        const id=this.fallback?.plan?.[kind+'Id'];
        if(id&&this.fallback?.registry&&typeof ADSSemanticDOM!=='undefined'){
            const el=this.fallback.registry.get(id);
            if(ADSSemanticDOM.isSafeAction(el,kind))return el;
        }
        return null;
    },
    async runFallback(run,intent='classify'){
        if(typeof ADSSemanticDOM==='undefined')return null;
        const indexed=ADSSemanticDOM.indexPage(document);
        if(!indexed.ids.length)return null;
        const res=await this.send({
            type:'ADS_AI_FALLBACK_ANALYZE',
            runId:run.id,
            epoch:run.flow.epoch,
            intent,
            snapshot:{summary:indexed.summary,ids:indexed.ids,structureHash:indexed.structureHash}
        });
        if(res.busy||res.stale)return {defer:true};
        return {plan:res.plan,registry:indexed.registry,cached:!!res.cached};
    },
    async hold(run,reason){if(this.missing===reason)return;this.missing=reason;await this.event(run,'RECOVER',{reason});await this.log(run,reason);},
    async topTick(run){
        if(!ExperimentalProfile.rules&&run.aiFallback===false)return this.hold(run,'请先点击“实验适配”分析并保存规则');
        const f=run.flow;
        if(f.phase==='plan'){
            this.missing='';
            const ruledQ=ExperimentalQuestions.listRules(),ruledVideo=this.one('video');
            if(ruledQ.length){ExperimentalProfile.fallbackQuestions=[];if(ruledVideo&&!ruledVideo.paused)ruledVideo.pause();return this.event(run,'CLASSIFY',{phase:'quiz'});}
            if(ruledVideo){ExperimentalProfile.fallbackQuestions=[];return this.event(run,'CLASSIFY',{phase:'media'});}
            if(run.aiFallback!==false&&typeof ADSSemanticDOM!=='undefined'){
                const sig=this.signature();
                if(this.fallbackTriedSig===sig)return;
                const result=await this.runFallback(run,'classify');
                if(result?.defer)return;
                this.fallbackTriedSig=sig;
                const plan=result?.plan;
                if(plan&&plan.confidence>=0.55){
                    if(plan.pageType==='popup'&&plan.dismissId&&this.popupAttempts<2){
                        const btn=result.registry.get(plan.dismissId);
                        if(ADSSemanticDOM.isSafeAction(btn,'dismiss')){
                            this.popupAttempts++;btn.click();this.fallbackTriedSig='';
                            await this.log(run,'AI 兜底：已关闭阻塞弹窗，重新识别页面');
                            return;
                        }
                    }
                    if(plan.pageType==='quiz'){
                        const built=ADSSemanticDOM.buildQuestions(plan,result.registry);
                        if(built.length){
                            this.fallback={plan,registry:result.registry};
                            ExperimentalProfile.fallbackQuestions=built;
                            return this.event(run,'CLASSIFY',{phase:'quiz'});
                        }
                    }
                    if(plan.pageType==='video'&&plan.videoId){
                        const fv=result.registry.get(plan.videoId);
                        if(ADSSemanticDOM.isSafeAction(fv,'video')){
                            this.fallback={plan,registry:result.registry};
                            ExperimentalProfile.fallbackQuestions=[];
                            return this.event(run,'CLASSIFY',{phase:'media'});
                        }
                    }
                    if(plan.pageType==='next'&&plan.nextId){
                        const nb=result.registry.get(plan.nextId);
                        if(ADSSemanticDOM.isSafeAction(nb,'next')){
                            this.fallback={plan,registry:result.registry};
                            ExperimentalProfile.fallbackQuestions=[];
                            return this.event(run,'CLASSIFY',{phase:'cardDone'});
                        }
                    }
                }
                return this.hold(run,'AI 兜底识别：此页暂无可自动处理的题目或视频'+(plan?.reason?'（'+plan.reason+'）':''));
            }
            return this.hold(run,'此页尚无可识别的题目或视频，请更新适配规则');
        }
        if(f.phase==='media'){
            const video=this.resolveVideo();if(!video)return this.hold(run,'未找到视频，等待页面加载或手动操作');
            this.playingVideo=video;
            if(ExperimentalQuestions.listRules().length){video.pause();return this.hold(run,'检测到视频内题目，此实验规则需单独适配弹题');}
            if(video.ended){await this.log(run,'视频已播放结束，准备进入下一节');return this.event(run,'DONE');}
            if(video.paused&&Date.now()-this.lastPlay>5000){
                this.lastPlay=Date.now();
                try{await video.play();}catch{
                    try{video.muted=true;await video.play();await this.log(run,'浏览器限制有声自动播放，已切换静音继续播放');}
                    catch{await this.hold(run,'浏览器要求先手动点击一次视频播放');}
                }
            }
            const expSpeed=Number(run.expVideoSpeed)||1;
            if(expSpeed>1&&Math.abs(video.playbackRate-expSpeed)>.01){video.playbackRate=expSpeed;}
            if(!video.paused&&run.notice){this.missing='';await this.event(run,'RESUME');}
        }
        if(f.phase==='submitting'){
            const button=this.resolveControl('submit');if(!button)return this.hold(run,'答案已选择，未匹配到唯一提交按钮，可手动提交');
            if(!AIRunner.readyForSubmit())return this.hold(run,'答案已变化，等待核对');
            const claim=await this.event(run,'SUBMIT');if(claim.accepted&&await this.stillActive(run)&&AIRunner.readyForSubmit())button.click();
        }
        if(f.phase==='result'){
            const success=this.one('success');
            if(success&&/已完成|提交成功|已提交|待批阅|已批阅|回答正确/.test(this.text(success)))return this.event(run,'DONE');
            if(!ExperimentalProfile.rules?.selectors?.success&&this.fallback){
                const area=document.querySelector('main')||document.body;
                const bodyText=this.text(area);
                if(!ExperimentalQuestions.list().length&&/已完成|提交成功|已提交|待批阅|已批阅|回答正确/.test(bodyText))return this.event(run,'DONE');
            }
            const confirm=this.resolveControl('confirm'),dialog=confirm?.closest('[role=dialog],[role=alertdialog],dialog,.modal,.dialog');
            if(!f.confirmClicked&&confirm&&dialog&&/^(?:提示\s*)?(?:是否)?确认提交(?:吗)?[?？!！。\s]*(?:确定|确认|提交|取消|是|否|关闭|\s)*$/.test(this.text(dialog))&&AIRunner.readyForSubmit()){
                const claim=await this.event(run,'CONFIRM');if(claim.accepted&&await this.stillActive(run)&&AIRunner.readyForSubmit())confirm.click();
            }
            if(Date.now()-f.since>60000)await this.hold(run,'等待明确的提交结果；可检查页面或更新完成标志规则');
        }
        if(f.phase==='cardDone'){
            const catalogue=typeof ADSGzhu!=='undefined'&&ADSGzhu.active();
            let button=catalogue?ADSGzhu.next():this.resolveControl('next');
            if(!button&&!catalogue&&run.aiFallback!==false&&typeof ADSSemanticDOM!=='undefined'){
                const sig=this.signature();
                if(this.fallbackNextTriedSig!==sig){
                    const result=await this.runFallback(run,'next');
                    if(result?.defer)return;
                    this.fallbackNextTriedSig=sig;
                    if(result?.plan?.nextId){
                        const nb=result.registry.get(result.plan.nextId);
                        if(ADSSemanticDOM.isSafeAction(nb,'next')){
                            this.fallback={plan:result.plan,registry:result.registry};
                            button=nb;
                        }
                    }
                }
            }
            if(!button)return this.hold(run,'当前任务已完成；没有匹配到下一页，可停止或手动继续');
            const claim=await this.event(run,'NEXT',{signature:this.signature()});
            if(claim.accepted&&await this.stillActive(run)&&button.isConnected&&(!catalogue||ADSGzhu.next()===button))button.click();
        }
        if(f.phase==='next'&&Date.now()-f.since>2000&&this.signature()!==f.signature){this.clearFallback();return this.event(run,'ARRIVED');}
    },
    stop(){this.playingVideo?.pause();this.playingVideo=null;this.missing='';this.clearFallback();}
};
ADSPlatform.register({id:'experimental',name:'实验平台',legacy:false,questions:ExperimentalQuestions,flow:ExperimentalFlow,configure:site=>{ExperimentalProfile.rules=site?.rules||null;}});
