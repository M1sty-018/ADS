const VideoWorker = {
    active:false,token:null,video:null,timer:null,watcher:null,isFinished:false,endedAt:0,resumeRequested:false,
    stop() {this.active=false;clearTimeout(this.timer);clearInterval(this.watcher);if(this.video){this.video.removeEventListener('ended',this.onEnded);this.video.removeEventListener('pause',this.onPause);this.video.pause();}this.video=null;},
    play(speed=2,token='legacy',aiMode=false) {
        if(this.active&&this.token===token)return;
        this.stop();this.active=true;this.token=token;this.isFinished=false;this.endedAt=0;this.resumeRequested=true;
        const find=()=>{
            if(!this.active||this.token!==token)return;
            const video=document.querySelector('video,.vjs-tech');
            if(!video){this.timer=setTimeout(find,1000);return;}
            this.video=video;
            let checkingEnd=false;
            const tick=async()=>{
                if(!this.active||this.isFinished||this.token!==token)return;
                if(ChaoxingVideoQuiz.roots().length){this.endedAt=0;this.resumeRequested=true;if(!video.paused)video.pause();return;}
                if(video.ended){
                    if(!this.endedAt){this.endedAt=Date.now();return;}
                    if(Date.now()-this.endedAt<600)return;
                    if(checkingEnd)return;checkingEnd=true;
                    try{
                        if(aiMode){const state=await chrome.runtime.sendMessage({type:'CX_AI_STATUS'});if(!state?.ok||!state.run?.active||state.run.videoQuiz||state.run.flow?.phase!=='media')return;}
                        if(!this.active||this.token!==token||ChaoxingVideoQuiz.roots().length)return;
                    }catch{return;}finally{checkingEnd=false;}
                    this.isFinished=true;this.active=false;clearInterval(this.watcher);window.parent.postMessage({action:'TASK_FINISHED',type:'video',token},'*');return;
                }
                this.endedAt=0;
                if(targetRate>1&&Math.abs(video.playbackRate-targetRate)>.01)video.playbackRate=targetRate;
                if(this.resumeRequested){this.resumeRequested=false;video.play().catch(()=>{this.resumeRequested=true;});}
            };
            const targetRate=Math.max(1,Math.min(2,Number(speed)||1));
            this.onEnded=tick;
            this.onPause=()=>{this.resumeRequested=true;};
            video.addEventListener('ended',this.onEnded);video.addEventListener('pause',this.onPause);
            video.muted=true;video.playbackRate=targetRate;
            this.watcher=setInterval(tick,800);tick();
        };
        find();
    }
};
window.addEventListener('message',event=>{
    if(event.source!==window.parent)return;
    if(event.data?.action==='START_VIDEO')VideoWorker.play(event.data.speed,event.data.token,event.data.aiMode===true);
    if(event.data?.action==='STOP_TASK')VideoWorker.stop();
});
chrome.runtime.onMessage.addListener(message=>{if(message?.type==='CX_AI_CANCEL_LOCAL')VideoWorker.stop();});
