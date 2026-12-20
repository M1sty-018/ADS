const fs=require('node:fs'),path=require('node:path');
const manifest=require('../manifest.json'),scripts=manifest.content_scripts[1].js.filter(s=>s!=='xlsx.full.min.js');
const study='https://ai-smart-course-student-pro.zhihuishu.com',exam='https://studentexamcomh5.zhihuishu.com';
module.exports={study,exam,home:study+'/learnPage/42/1/9?catalogActiveTab=personal',quiz:exam+'/studentReviewTestOrExam/99/1/1/42/title/1/true?foAiRun=1&point=1&classId=9&pointId=1',
 html(url,scenario='normal'){
    const u=new URL(url),kind=u.pathname.split('/')[1],node=u.pathname.split('/')[3]||'1';
    const bootstrap=`<script>
    const listeners=[],documentId=crypto.randomUUID();
    window.chrome={runtime:{id:'test-extension',onMessage:{addListener:f=>listeners.push(f)},sendMessage:m=>window.adsTestSend(m,documentId)}};
    function metric(name){return window.adsMetric(name);}
    const scenario=${JSON.stringify(scenario)};
    </script>`;
    let body='';
    if(kind==='learnPage')body=`<div id="app"><div id="learn-page-scroll" class="learn-page-container">
    <aside><div class="section-item-collapse-info ${node==='1'?'active':''}" data-node="1"><div class="section-item-collapse-title"><div class="title-text">知识点一</div></div><div class="collapse-info-progress">必学 0/2</div></div>
    <div class="el-collapse-item"><button class="el-collapse-item__header" aria-expanded="false">下一单元</button><div class="el-collapse-item__wrap" style="display:none"><div class="section-item-collapse-info ${node==='2'?'active':''}" data-node="2"><div class="section-item-collapse-title"><div class="title-text">知识点二</div></div><div class="collapse-info-progress">必学 0/1</div></div></div></div></aside>
    <div id="middle-section-id"><div class="point-title-text">知识点${node==='1'?'一':'二'}</div><div class="preview-content"></div>
    <div class="simplified-mastery">${node==='1'?'<span>知识点最高掌握度： <b id="score">0</b>%</span><button class="simplified-mastery__action">去提升</button>':'免考知识点，无练习题'}</div>
    <h3>必学资源</h3><div><div class="resources-list">
    ${node==='1'?`<div class="basic-info-video-card-container" data-kind="external"><div class="video-wrap"><div class="icon-box bzhan"></div>封面</div><div class="video-info"><h5 class="video-title">外链资源</h5><div class="finished-icon status">0%</div></div></div>`:''}
    <div class="basic-info-video-card-container" data-kind="document"><div class="video-wrap"><div class="icon-box book"></div>封面</div><div class="video-info"><h5 class="video-title">教材片段</h5><div class="finished-icon status">0%</div></div></div></div></div>
    <h3>选学资源</h3><div><div class="resources-list">${node==='1'?`<div class="basic-info-video-card-container" data-kind="video"><div class="video-wrap"><div class="icon-box video"></div>封面</div><div class="video-info"><h5 class="video-title">视频资源</h5><div class="finished-icon status">0%</div></div></div>`:''}</div></div>
    </div></div></div><script>
    const nodeId=${JSON.stringify(node)};
    document.querySelectorAll('[data-node]').forEach(e=>e.onclick=()=>{metric('nextNode');location.href='${study}/learnPage/42/'+e.dataset.node+'/9?catalogActiveTab=personal';});
    document.querySelector('.el-collapse-item__header').onclick=function(){this.setAttribute('aria-expanded','true');this.nextElementSibling.style.display='block';};
    if(nodeId==='2'){document.querySelector('.el-collapse-item__header').click();}
    if(document.querySelector('#score'))document.querySelector('#score').textContent=sessionStorage.getItem('score')||'0';
    document.querySelector('.simplified-mastery__action')?.addEventListener('click',()=>{location.href='${study}/masteryHistory/42/9/'+nodeId;});
    document.querySelectorAll('.basic-info-video-card-container').forEach(card=>{
      const key=nodeId+':'+card.dataset.kind;
      if(sessionStorage.getItem(key)==='done')card.querySelector('.status').textContent='已完成';
      card.querySelector('.video-wrap').onclick=()=>{
        document.querySelectorAll('.basic-info-video-card-container').forEach(c=>c.classList.remove('active'));card.classList.add('active');
        const done=()=>{if(!(scenario==='unconfirmed'&&card.dataset.kind==='external')){card.querySelector('.status').textContent='已完成';sessionStorage.setItem(key,'done');}};
        if(card.dataset.kind==='external'){metric('external');window.open('https://external.example/resource','_blank');setTimeout(done,250);}
        if(card.dataset.kind==='document'){metric('document');setTimeout(done,250);}
        if(card.dataset.kind==='video'){
          document.querySelector('.preview-content').innerHTML='<video width="300" height="100"></video><div class="speedBox"><span>X 1.0</span><div class="speedList">'+[1.25,1.5,1.0].map(rate=>'<div class="speedTab" rate="'+rate+'">X '+rate+'</div>').join('')+'</div></div>';
          const video=document.querySelector('video');let ended=false,paused=true,timer;
          document.querySelectorAll('.speedTab').forEach(el=>el.onclick=()=>{video.playbackRate=Number(el.getAttribute('rate'));metric('speed-'+video.playbackRate);});
          Object.defineProperties(video,{ended:{get:()=>ended},paused:{get:()=>paused}});
          video.play=()=>{if(paused){paused=false;metric('play');timer=setTimeout(()=>{ended=true;paused=true;done();},scenario==='stop-video'?20000:900);}return Promise.resolve();};
          video.pause=()=>{paused=true;clearTimeout(timer);metric('pause');};
        }
      };
    });
    </script>`;
    if(kind==='masteryHistory')body=`<div id="app"><p>知识点学习报告 / 历史提升掌握度</p><div class="improve-btn">去提升 →</div><span id="history-score">0%</span></div><script>
    if(sessionStorage.getItem('score'))document.querySelector('#history-score').textContent=sessionStorage.getItem('score')+'%';
    document.querySelector('.improve-btn').onclick=()=>location.href=${JSON.stringify(this.quiz)};
    </script>`;
    if(kind==='studentReviewTestOrExam')body=`<div id="app-content"><span class="reviewDone">提交作业</span><div class="questionContent"></div><div class="pre-next"><span class="pre-topic">上一题</span><span class="next-topic">下一题</span></div><div class="el-tree">${[1,2,3].map(i=>`<span class="custom-tree-answer-normal no-answer"><span class="font-sec-style-node">${i}</span></span>`).join('')}</div></div>
    <div class="el-dialog" style="display:none"><p class="el-dialog__body">确认提交作业？</p><span class="comfirm">提交</span><span class="cancle">取消</span></div>
    <script>
    let current=1,selected=[],confirmed=0;const saved=JSON.parse(sessionStorage.getItem('answers')||'{}');
    const question=document.querySelector('.questionContent');
    function render(number){current=number;selected=saved[number]||[];const types=['单选题','多选题','判断题'];
      question.innerHTML='<div class="questionName"><div class="questionTitle"><span class="letterSortNum">'+number+'. '+types[number-1]+'</span></div><div class="centent-pre"><pre class="preStyle">模拟问题 '+number+'</pre></div></div>'+(number===2?'<div class="checkbox-view">'+['A','B','C'].map(a=>'<label class="el-checkbox"><input type="checkbox" value="'+a+'" '+(selected.includes(a)?'checked':'')+'><span class="letterSort">'+a+'</span><pre class="preStyle">选项 '+a+'</pre></label>').join('')+'</div>':'<ul class="radio-view">'+['A','B'].map(a=>'<li><i class="checkIcon '+(selected.includes(a)?'checkedIcon':'')+'"></i><span class="letterSort">'+a+'.</span><div class="preStyle stem">'+(number===3?(a==='A'?'对':'错'):'选项 '+a)+'</div></li>').join('')+'</ul>');
      question.querySelectorAll('.radio-view li').forEach((e,i)=>e.onclick=()=>{selected=[['A','B'][i]];question.querySelectorAll('.checkedIcon').forEach(x=>x.classList.remove('checkedIcon'));e.querySelector('i').classList.add('checkedIcon');});
      question.querySelectorAll('input').forEach(e=>e.onchange=()=>{selected=[...question.querySelectorAll('input:checked')].map(x=>x.value);});
      document.querySelectorAll('.font-sec-style-node').forEach(e=>e.parentElement.className='custom-tree-answer-normal '+(saved[e.textContent]?.length?'answer':'no-answer'));
    }
    function save(){if(selected.length)saved[current]=selected.slice();sessionStorage.setItem('answers',JSON.stringify(saved));}
    function turn(n){save();setTimeout(()=>render(n),250);metric('questionNext');}
    document.querySelector('.next-topic').onclick=()=>turn(Math.min(3,current+1));
    document.querySelectorAll('.font-sec-style-node').forEach(e=>e.onclick=()=>turn(Number(e.textContent)));
    document.querySelector('.reviewDone').onclick=()=>{save();metric('submit');document.querySelector('.el-dialog').style.display='block';};
    document.querySelector('.comfirm').onclick=()=>{confirmed++;metric('confirm');if(confirmed===1){document.querySelector('.el-dialog__body').textContent='是否确认交卷？';document.querySelector('.comfirm').textContent='确定';}else{document.querySelector('.el-dialog').style.display='none';document.querySelector('#app-content').innerHTML='<p>提交成功</p><p>练习结果：100%</p>';sessionStorage.setItem('submitted','true');window.adsCompleted();}};
    document.querySelector('.cancle').onclick=()=>document.querySelector('.el-dialog').style.display='none';render(1);
    </script>`;
    return `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/extension/ai-controls.css"><style>body{font:16px sans-serif}aside{width:230px}.section-item-collapse-info,.video-wrap,.comfirm,.font-sec-style-node,.reviewDone,.improve-btn,.next-topic{cursor:pointer;padding:8px;display:inline-block}.basic-info-video-card-container{border:1px solid #aaa;margin:6px;padding:8px}.checkedIcon{background:green}.el-dialog{background:white;border:2px solid;padding:20px}.preStyle{display:inline}label{display:block}</style><body>${bootstrap}${body}${scripts.map(s=>'<script src="/extension/'+s+'"></script>').join('')}`;
 }
};
