/* Player overlay only. Submission is scoped to the visible question, never the course page. */
const ChaoxingVideoQuiz={
    visible(el){return !!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'&&!el.closest('[hidden],[aria-hidden="true"]');},
    roots(doc=document){return [...doc.querySelectorAll('.ans-videoquiz')].filter(el=>this.visible(el));},
    text(el){return (el?.textContent||'').replace(/\s+/g,' ').trim();},
    list(doc=document){return this.roots(doc).map(el=>this.read(el)).filter(Boolean);},
    read(el){
        if(!this.visible(el))return null;
        const titleEl=el.querySelector('.ans-videoquiz-des,.ans-videoquiz-title,.ans-videoquiz-question');
        if(!titleEl)return null;
        const title=this.text(titleEl),hint=ADSQuestionTools.uiText(title+' '+this.text(el.querySelector('.ans-videoquiz-type,.tkTopic_title')));
        const inputs=[...el.querySelectorAll('.ans-videoquiz-opt input[type="radio"],.ans-videoquiz-opt input[type="checkbox"],.ans-videoquiz-opts input[type="radio"],.ans-videoquiz-opts input[type="checkbox"]')];
        const options=inputs.map((input,i)=>{
            const label=input.closest('label')||[...(input.labels||[])].find(e=>el.contains(e))||input.closest('li,.ans-videoquiz-opt');
            return {id:String.fromCharCode(65+i),value:String.fromCharCode(65+i),row:input,marker:input,textEl:label||input,text:this.text(label).replace(/^[A-Z][.、．\s]+/,'')};
        });
        const allRadio = inputs.length > 0 && inputs.every(e => e.type === 'radio');
        const hasCheckbox = inputs.some(e => e.type === 'checkbox');
        const type=/填空|简答|问答|排序/.test(hint)?'unsupported':hasCheckbox?'multiple':allRadio?(/判断/.test(hint)?'judge':'single'):/判断/.test(hint)?'judge':/多选/.test(hint)?'multiple':'unsupported';
        const visual=ADSQuestionTools.visualNeeds([titleEl,...options.map(o=>o.textEl)]);
        return {el,titleEl,title,type,options,...visual,videoQuiz:true,
            fingerprint:JSON.stringify([el.getAttribute('data-question-id'),title,type,options.map(o=>[o.id,o.text]),[...el.querySelectorAll('img')].map(i=>i.getAttribute('src'))])};
    },
    async event(run,event,extra={}){return CourseFlow.send({type:'ADS_VIDEO_QUIZ_UPDATE',event,runId:run.id,epoch:run.flow.epoch,videoQuizId:run.videoQuiz?.id,...extra});},
    async current(run){const {run:r}=await CourseFlow.send({type:'CX_AI_STATUS'});return r?.active&&r.id===run.id&&r.flow?.epoch===run.flow.epoch&&r.videoQuiz?.id===run.videoQuiz?.id;},
    async tick(run){
        const roots=this.roots(),root=roots[0],state=run.videoQuiz;
        if(!root){
            if(state&&state.documentId&&document.querySelector('video')&&CourseFlow.matches(run))await this.event(run,'CLOSE');
            return false;
        }
        for(const video of document.querySelectorAll('video'))if(!video.paused)video.pause();
        const q=this.read(root);
        if(!state||q&&state.fingerprint!==q.fingerprint){
            if(q){await this.event(run,'OPEN',{fingerprint:q.fingerprint});return true;}
            if(Date.now()-run.flow.since>20000)await CourseFlow.event(run,'RECOVER',{reason:'视频弹题结构暂不支持，保留未完成状态'});
            return true;
        }
        await this.event(run,'SEEN');
        if(state.phase==='submitted'){
            const text=ADSQuestionTools.uiText(this.text(root)),buttons=[...root.querySelectorAll('button,a,[role="button"],input[type="button"]')];
            const next=buttons.find(e=>this.visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&/^(继续学习|继续播放|继续观看|下一题|确定)$/.test(ADSQuestionTools.uiText(this.text(e)||e.value)));
            const correct=/答对|回答正确|回答成功|提交成功/.test(text)&&!/答错|回答错误|不正确/.test(text);
            if(next&&correct&&!state.continueClicked){const result=await this.event(run,'CONTINUE');if(result.accepted&&await this.current(run)&&this.visible(next))next.click();return true;}
            if(/答错|回答错误|回答不正确|重新作答|请重试/.test(text)||Date.now()-state.since>30000)await this.event(run,'MANUAL');
        }
        return true;
    },
    async submit(run){
        const q=this.list()[0],state=run.videoQuiz;
        if(!q||q.fingerprint!==state?.fingerprint||!AIRunner.readyForSubmit())return;
        const button=q.el.querySelector('#videoquiz-submit,.ans-videoquiz-submit');
        if(!this.visible(button)||button.disabled||button.getAttribute('aria-disabled')==='true')return;
        const result=await this.event(run,'SUBMIT');
        if(result.accepted&&await this.current(run)&&AIRunner.readyForSubmit()&&q.el.isConnected&&this.visible(button))button.click();
    }
};
