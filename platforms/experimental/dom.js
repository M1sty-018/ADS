/* An HTML outline, not document.outerHTML: omit scripts, values, URLs and hidden content. */
const ADSExperimentalDOM={
    token:crypto.randomUUID(),
    visible(el){return !!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'&&!el.closest('[hidden],[aria-hidden="true"],#cx-dashboard,.cx-ai-result');},
    clean(text){return String(text||'').replace(/https?:\/\/[^\s<>"']+/g,'[链接]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[邮箱]').replace(/\b(?:\d[ -]?){11,19}\b/g,'[号码]').replace(/\b(?:sk-[\w-]+|Bearer\s+\S+|(?:token|password|api[_-]?key)\s*[:=]\s*\S+)/gi,'[凭据]').replace(/\s+/g,' ').trim();},
    capture(){
        let nodes=0,length=0,truncated=false;const escape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
        const walk=(el,depth)=>{
            if(nodes>=600||length>=35000||depth>20){truncated=true;return '';}
            if(el.nodeType===3){const value=escape(this.clean(el.textContent).slice(0,600));length+=value.length;return value;}
            if(el.nodeType!==1||!this.visible(el)||el.matches('script,style,noscript,iframe,textarea,select,header,nav,footer,.inner-header,.inner-footer,.jwcontrols,.jwclick,[contenteditable],input:not([type=radio]):not([type=checkbox])'))return '';
            nodes++;const tag=el.tagName.toLowerCase();let attrs='';
            for(const key of ['id','class','type','role']){let value=el.getAttribute(key)||'';value=value.split(/\s+/).filter(s=>/^[a-zA-Z_-][\w-]{0,55}$/.test(s)&&!/token|secret|password|email/i.test(s)).slice(0,8).join(' ');if(value)attrs+=' '+key+'="'+escape(value)+'"';}
            const children=[...el.childNodes].map(child=>walk(child,depth+1)).join(' ');return '<'+tag+attrs+'>'+children+'</'+tag+'>';
        };
        const html=walk(document.body,0).slice(0,44000);return {token:this.token,html,truncated,frames:document.querySelectorAll('iframe').length};
    },
    query(selector,root=document){if(!selector)return [];return [...root.querySelectorAll(selector)].filter(el=>this.visible(el));},
    validate(input){
        const rules=ADSExperimentalSchema.plan(input),s=rules.selectors,issues=[],questions=[];
        for(const value of Object.values(s))if(value)document.querySelectorAll(value);
        const roots=this.query(s.question);if(roots.length>40)issues.push('题目容器过多，请缩小选择范围');
        for(const root of roots.slice(0,40)){
            const title=this.query(s.title,root),options=this.query(s.options,root);
            if(title.length!==1||options.length<2||options.length>26||options.some(el=>!el.matches('input[type=radio],input[type=checkbox]'))||roots.some(r=>r!==root&&root.contains(r))){issues.push('题干需唯一，选项需为 2–26 个可见原生单选/多选控件，题目容器不可嵌套');continue;}
            questions.push({title:this.clean(title[0].textContent).slice(0,160),options:options.length});
        }
        const videos=this.query(s.video);if(videos.some(v=>v.tagName!=='VIDEO')||videos.length>1)issues.push('视频规则应匹配一个原生 video');
        const controls={};for(const key of ['submit','confirm','success','next']){controls[key]=this.query(s[key]).length;if(key!=='success'&&controls[key]>1)issues.push(key+' 匹配到多个控件');}
        if(!questions.length&&!videos.length)issues.push('当前页未匹配到可处理的题目或视频');
        return {valid:!issues.length,issues,questions,videos:videos.length,controls};
    }
};
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.id&&sender.id!==chrome.runtime.id)return;
    if(!['ADS_DOM_CAPTURE','ADS_DOM_VALIDATE'].includes(m?.type))return;
    try{reply({ok:true,...(m.type==='ADS_DOM_CAPTURE'?ADSExperimentalDOM.capture():ADSExperimentalDOM.validate(m.rules))});}catch(e){reply({ok:false,error:e.message});}
});
