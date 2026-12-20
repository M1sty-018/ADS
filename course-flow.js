/* One polling loop and messaging contract for every platform adapter. */
const CourseFlow=ADSPlatform.current().flow;
const ADSFlowEngine={
    busy:false,
    visible(el){return !!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';},
    async send(message){const r=await chrome.runtime.sendMessage(message);if(!r?.ok)throw new Error(r?.error||'扩展连接中断');return r;},
    event(run,event,extra={}){return this.send({type:ADSPlatform.current().id==='chaoxing'?'CX_FLOW_UPDATE':'ADS_FLOW_UPDATE',runId:run.id,epoch:run.flow.epoch,revision:run.flow.revision,event,...extra});},
    log(run,text){return this.send({type:'CX_AI_LOG',runId:run.id,text});},
    async stillActive(run){const s=await this.send({type:'CX_AI_STATUS'});return s.run?.active&&s.run.id===run.id&&s.run.flow?.epoch===run.flow.epoch;},
    async onQuestionsReady(run){return this.event(run,'READY');},
    async tick(){
        if(this.busy||!chrome.runtime?.id)return;this.busy=true;
        try{
            const {run,owner,settings}=await this.send({type:'CX_AI_STATUS'});
            ADSPlatform.current().configure?.(settings.experimental);
            if(!run?.active||!run.continuous){if(this.mediaToken||this.playingVideo)this.stop();return;}
            if(this.mediaToken&&this.mediaToken!==run.id+':'+run.flow.epoch){this.mediaToken=null;if(typeof TaskManager!=='undefined'&&TaskManager.aiMode){TaskManager.stop();TaskManager.aiMode=false;}}
            if(window.self===window.top)await this.topTick(run);else await this.frameTick?.(run,owner);
        }catch(error){if(typeof AIRunner!=='undefined')AIRunner.showError(error.message);}
        finally{this.busy=false;}
    }
};
Object.setPrototypeOf(CourseFlow,ADSFlowEngine);
if(window.self===window.top&&CourseFlow.watchFrame){CourseFlow.watchFrame();new MutationObserver(()=>CourseFlow.watchFrame()).observe(document.documentElement,{childList:true,subtree:true});}
window.addEventListener('message',event=>{
    if(ADSPlatform.current().id!=='chaoxing'||event.source!==window.parent||window.self===window.top||event.data?.action!=='CX_FLOW_CONTEXT')return;
    CourseFlow.context={runId:event.data.runId,epoch:event.data.epoch};
    for(const frame of document.querySelectorAll('iframe'))frame.contentWindow?.postMessage(event.data,'*');
});
chrome.runtime.onMessage.addListener(message=>{if(message?.type==='CX_AI_CANCEL_LOCAL')CourseFlow.stop();});
CourseFlow.timer=setInterval(()=>CourseFlow.tick(),1000);
