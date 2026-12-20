// Local-only course simulator: the production scripts run in nested real frames.
const scripts=["core/platform-catalog.js","core/platform-registry.js","core/questions.js","platforms/chaoxing/video-quiz.js","platforms/chaoxing/questions.js","platforms/chaoxing/flow.js","platforms/chaoxing/register.js","question-adapter.js","utils.js","pagination.js","ui.js","scraper.js","platforms/chaoxing/video.js","platforms/chaoxing/document.js","platforms/chaoxing/legacy.js","theme.js","main.js","course-flow.js","ai-runner.js"];
const fontCss=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/quiz.html'),'utf8').match(/@font-face\{[^}]+\}/)[0];
module.exports=function fixture(url){
    const p=url.searchParams,kind=p.get('kind')||'top',chapter=Number(p.get('chapter')||1),scenario=(p.get('scenario')||'normal').replace(/-traditional$/,'');
    const traditional=(p.get('scenario')||'').endsWith('-traditional');
    const beginWithQuiz=chapter===1&&!['full-course','empty-tasks','unknown-card'].includes(scenario),lastChapter=scenario.startsWith('low')||['empty-tasks','unknown-card'].includes(scenario)?1:scenario==='full-course'?3:2;
    const frame={top:0,cards:10,'work-cards':10,'work-wrapper':11,video:20,quiz:30,result:31}[kind];
    const link=(k,c=chapter)=>`/flow?kind=${k}&chapter=${c}&scenario=${scenario}${traditional?'-traditional':''}`;
    const bootstrap=`<script>
    const listeners=[],channel=new BroadcastChannel('flow-fixture'),documentId=crypto.randomUUID();
    channel.onmessage=e=>listeners.forEach(f=>f(e.data));
    window.chrome={runtime:{id:'test-extension',onMessage:{addListener:f=>listeners.push(f)},sendMessage:async m=>{
        const r=await fetch('/bridge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:m,frame:${frame},chapter:${chapter},documentId})}).then(r=>r.json());
        if(m.type==='CX_AI_STOP'){listeners.forEach(f=>f({type:'CX_AI_CANCEL_LOCAL'}));channel.postMessage({type:'CX_AI_CANCEL_LOCAL'});}
        return r;
    }}};
    function metric(name){return fetch('/metric?name='+name,{method:'POST'});}
    ${frame===0?'':"chrome.runtime.sendMessage({type:'TEST_FRAME_LOADING'});"}
    </script>`;
    let body='';
    if(kind==='top')body=`<main id="mainid"><h1>模拟课程，第 ${chapter} 节</h1><ul>
        <li id="dct1" cardid="${chapter}-video" title="${scenario==='unknown-card'?'学习资料':'视频'}" class="${beginWithQuiz?'':'active'}">视频</li>
        <li id="dct2" cardid="${chapter}-quiz" title="章节测验" class="${beginWithQuiz?'active':''}">章节测验</li></ul>
        <iframe id="iframe" src="${beginWithQuiz?link('work-cards'):link('cards')}"></iframe>
        <button id="prevNextFocusNext" class="prev_next next" style="${chapter<lastChapter&&!['top-confirm','double-confirm','unsafe-popup','stop-popup'].includes(scenario)?'':'display:none'}">下一节</button></main>
        <div class="maskDiv" id="workpop" style="display:none"><div class="popDiv"><p id="popcontent">确认提交？</p><a id="popok" role="button" aria-label="确定">提交</a><a id="popno">取消</a></div></div>
        <script>
        function workPop(callback){popcontent.textContent=${JSON.stringify(scenario==='unsafe-popup'?'您还有未做完的题目，确认提交吗？':'确认提交？')};workpop.style.display='block';popok.onclick=()=>{metric('top-confirm');workpop.style.display='none';callback();};}
        popno.onclick=()=>{workpop.style.display='none';};
        function bindChapter(chapter){
            const main=document.querySelector('#mainid'),video=main.querySelector('#dct1'),quiz=main.querySelector('#dct2'),frame=main.querySelector('#iframe');
            const url=kind=>'/flow?kind='+kind+'&chapter='+chapter+'&scenario=${scenario}${traditional?'-traditional':''}';
            video.onclick=()=>{video.className='active';quiz.className='';frame.src=url('cards');};
            quiz.onclick=()=>{video.className='';quiz.className='active';frame.src=url('work-cards');};
            main.querySelector('#prevNextFocusNext').onclick=async()=>{
                await metric('next');const nextUrl='/flow?kind=top&chapter='+(chapter+1)+'&scenario=${scenario}';
                if('${scenario}'==='full-course'){
                    main.innerHTML='<p>正在加载下一节…</p>';
                    const html=await fetch(nextUrl).then(r=>r.text()),nextMain=new DOMParser().parseFromString(html,'text/html').querySelector('#mainid');
                    await chrome.runtime.sendMessage({type:'TEST_FRAME_LOADING'});
                    setTimeout(()=>{main.replaceWith(document.importNode(nextMain,true));bindChapter(chapter+1);},750);
                }else{await chrome.runtime.sendMessage({type:'TEST_NAV',nextChapter:chapter+1});location.href=nextUrl;}
            };
        }
        bindChapter(${chapter});
        </script>`;
    if(kind==='work-cards')body=`<div class="ans-cc"><iframe src="${link('work-wrapper')}"></iframe></div>`;
    if(kind==='work-wrapper')body=`<div>正在加载测验…</div><script>setTimeout(()=>{const frame=document.createElement('iframe');frame.id='frame_content';frame.src='${link(scenario==='completed-start'&&chapter===1?'result':'quiz')}';document.body.appendChild(frame);},1800);</script>`;
    if(kind==='cards')body=`<script>try{mArg={"attachments":[{"job":true,"isPassed":false,"property":{"jobid":"video-2"}}]};}catch(e){}</script>
        <div class="ans-cc"><iframe module="video" data='{"jobid":"video-2"}' src="${link('video')}"></iframe></div>`;
    if(kind==='video')body=`<video></video><script>
        const video=document.querySelector('video');let ended=false;
        Object.defineProperty(video,'ended',{get:()=>ended});
        video.play=()=>{metric('play');setTimeout(()=>{ended=true;video.dispatchEvent(new Event('ended'));video.dispatchEvent(new Event('ended'));},${scenario==='stop-video'?6000:300});return Promise.resolve();};
        video.pause=()=>{};
        </script>`;
    if(kind==='video'&&scenario.startsWith('video-popup'))body=`<video width="400" height="150"></video><div id="popups"></div><script>
        const video=document.querySelector('video');let ended=false,paused=true,current=0,submitted=0,timer;
        Object.defineProperties(video,{ended:{get:()=>ended},paused:{get:()=>paused}});
        video.pause=()=>{if(!paused){paused=true;video.dispatchEvent(new Event('pause'));}clearTimeout(timer);};
        function popup(){
            current++;video.pause();metric('popup');
            const multiple=current===2,root=document.createElement('div');root.className='ans-videoquiz';root.dataset.questionId=String(current);
            root.innerHTML='<div class="ans-videoquiz-des">【'+(multiple?'多选题':current===3?'判断题':'单选题')+'】视频弹题 '+current+'</div><ul class="ans-videoquiz-opts">'+['A','B','C'].slice(0,current===3?2:3).map((letter,i)=>'<li class="ans-videoquiz-opt"><label><input type="'+(multiple?'checkbox':'radio')+'" name="option" value="'+(i===0?'true':'false')+'">'+letter+'. 选项 '+letter+'</label></li>').join('')+'</ul><button id="videoquiz-submit" class="ans-videoquiz-submit">提交</button><p class="feedback"></p>';
            document.querySelector('#popups').append(root);
            root.querySelector('button').onclick=()=>{
                submitted++;metric('popupSubmit');
                const selected=[...root.querySelectorAll('input')].flatMap((input,i)=>input.checked?['ABC'[i]]:[]).join(',');
                if(selected!==(multiple?'A,B':'B')||('${scenario}'==='video-popup-wrong'&&submitted===1)){root.querySelector('.feedback').textContent='回答错误，请重试';return;}
                root.innerHTML='<p>恭喜你，答对了！</p><button>继续学习</button>';
                root.querySelector('button').onclick=()=>{metric('popupContinue');root.remove();};
            };
        }
        video.play=()=>{if(paused){paused=false;metric('play');timer=setTimeout(()=>{if(current<3)popup();else{ended=true;paused=true;video.dispatchEvent(new Event('ended'));video.dispatchEvent(new Event('ended'));}},800);}return Promise.resolve();};
    </script>`;
    if(kind==='quiz')body=`<div class="singleQuesId"><div class="TiMu" data="0"><h3 class="fontLabel">【单选题】一加一等于几？</h3><ul class="Zy_ulTop">
        <li><span class="num_option" data="A">A</span><span class="after">一</span></li>
        <li><span class="num_option" data="B">B</span><span class="after">二</span></li></ul></div></div>
        <div class="ZY_sub"><a class="btnSubmit" onclick="btnBlueSubmit()">提交</a></div>
        <div id="confirmSubWin" style="display:none" role="alertdialog"><p id="tipContent">确认提交？</p><a class="bluebtn" onclick="submitCheckTimes()">确定</a></div>
        <div id="verifyCodeWin" style="display:none" role="alertdialog">请输入验证码<a class="bluebtn" onclick="metric('captcha-confirm')">确定</a></div>
        <script>
        document.querySelectorAll('.Zy_ulTop li').forEach(row=>row.onclick=()=>{document.querySelectorAll('.check_answer').forEach(e=>e.classList.remove('check_answer'));row.querySelector('span').classList.add('check_answer');});
        function finishSubmit(){${scenario==='no-result'?'':`const replacement=document.createElement('iframe');replacement.id='frame_content';replacement.src='${link('result')}';window.frameElement.replaceWith(replacement);`};}
        function btnBlueSubmit(){metric('submit');${['top-confirm','unsafe-popup','stop-popup'].includes(scenario)?'top.workPop(finishSubmit);':`${scenario==='captcha'?'verifyCodeWin':'confirmSubWin'}.style.display='block';`}}
        function submitCheckTimes(){metric('confirm');confirmSubWin.style.display='none';${scenario==='double-confirm'?'top.workPop(finishSubmit);':'finishSubmit();'}}
        </script>`;
    if(kind==='result')body='<title>查看已批阅作业</title><div class="newTestTitle"><div class="TestTitle_name">章节测验</div><div class="testTit_status testTit_status_complete"><i></i>已完成</div></div><div class="TiMu newTiMu ans-cc singleQuesId" data="405761482"><div class="fontLabel">【单选题】已批阅题目</div><ul class="Zy_ulTop qtDetail"><li>A、选项一</li><li>B、选项二</li></ul><div class="newAnswerBx"><div class="myAnswer">我的答案：B</div></div></div>';
    if(scenario==='empty-tasks'&&kind==='cards')body='<script>try{mArg={"attachments":[{"job":false,"isPassed":false,"property":{"jobid":"video-2"}}]};}catch(e){}</script><div class="ans-cc"><iframe module="video" data=\'{"jobid":"video-2"}\' src="'+link('video')+'"></iframe></div>';
    if(scenario==='empty-tasks'&&kind==='work-cards')body='<p>本页暂无测验，无需作答。</p>';
    if(scenario==='unknown-card'&&kind==='cards')body='<p>课程阅读资料</p>';
    if(scenario==='vision-disabled'&&kind==='quiz')body='<style>'+fontCss+'</style>'+body.replace('class="fontLabel"','class="fontLabel font-cxsecret" style="font-family:font-cxsecret"');
    if(traditional){const from='确认单选题断视频测验业务请达码机继续学习误错吗',to='確認單選題斷視頻測驗業務請達碼機繼續學習誤錯嗎';body=body.replace(/./gu,c=>{const i=from.indexOf(c);return i<0?c:to[i];});}
    return '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/ai-controls.css"><style>body{font:16px sans-serif}iframe{width:90%;height:500px}li,a,button{padding:8px;cursor:pointer}.check_answer{background:lightgreen}</style>'+bootstrap+body+scripts.map(s=>`<script src="/${s}"></script>`).join('');
};
