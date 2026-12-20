/* Runs only on the offline fixture, never on the real course page. */
(async()=>{
    const results=document.querySelector('#test-results'),report=[];
    function assert(v,m){if(!v)throw new Error(m);}
    async function test(name,fn){try{await fn();report.push({name,pass:true});}catch(e){report.push({name,pass:false,error:e.message});}results.textContent=report.map(r=>(r.pass?'PASS':'FAIL')+' '+r.name+(r.error?'：'+r.error:'')).join('\n');}
    const reset=()=>document.querySelectorAll('.check_answer,.check_answer_dx').forEach(el=>el.classList.remove('check_answer','check_answer_dx'));
    document.addEventListener('click',e=>{const row=e.target.closest('li[qtype],.answerBg');if(!row)return;const q=row.closest('.singleQuesId,.questionLi');const multiple=row.getAttribute('qtype')==='1'||!!row.querySelector('.num_option_dx');const marker=row.querySelector('.num_option,.num_option_dx');if(!multiple)q.querySelectorAll('.check_answer').forEach(el=>el.classList.remove('check_answer'));marker.classList.toggle(multiple?'check_answer_dx':'check_answer');});
    const qs=QuestionAdapter.list();
    await test('繁体题型和控制文字兼容，题干原文不变',()=>{
        const wrap=document.createElement('div');wrap.className='questionLi';wrap.innerHTML='<h3 class="mark_name">【多選題】原文測試</h3><div class="answerBg"><span class="num_option_dx" data="A">A</span><div class="answer_p">甲</div></div><div class="answerBg"><span class="num_option_dx" data="B">B</span><div class="answer_p">乙</div></div>';document.body.append(wrap);
        const q=QuestionAdapter.read(wrap);assert(q.type==='multiple'&&q.title==='【多選題】原文測試','题型或原文被改动');assert(ADSQuestionTools.uiText('確認提交？ 確定 繼續學習 回答錯誤')==='确认提交? 确定 继续学习 回答错误','繁体控件转换');wrap.remove();
    });
    await test('题目外围图标不触发识图，选项中的图片仍触发',()=>{
        const wrap=document.createElement('div');wrap.className='questionLi';wrap.innerHTML='<h3 class="mark_name">【单选题】纯文字</h3><div class="answerBg"><span class="num_option" data="A">A</span><div class="answer_p">甲</div></div><div class="answerBg"><span class="num_option" data="B">B</span><div class="answer_p">乙</div></div><svg aria-label="收藏"></svg>';document.body.append(wrap);
        assert(!QuestionAdapter.read(wrap).needsImage,'外围图标误判');wrap.querySelector('.answer_p').append(document.createElement('img'));assert(QuestionAdapter.read(wrap).needsImage,'遗漏选项图片');wrap.remove();
    });
    await test('自定义字体只存在于题干根节点时仍正确识别',()=>{
        assert(qs[0].encrypted&&qs[0].needsImage,'编码字体未识别');const title=qs[0].titleEl;assert(ADSQuestionTools.visualNeeds([title]).encrypted,'遗漏根节点字体');
    });
    await test('实际 HTML 识别 3 题，嵌套 TiMu 不重复',()=>{assert(qs.length===3,'题数 '+qs.length);assert(qs.map(q=>q.type).join(',')==='single,multiple,judge','题型');assert(qs.map(q=>q.options.length).join(',')==='4,4,2','选项数');});
    await test('复用原抓取器去重后为 3 题',()=>assert(Scraper.parsePage().length===3,'抓取重复'));
    await test('单选返回 B，点击并验证页面状态',async()=>{reset();await QuestionAdapter.apply(qs[0],{answers:['B']},'');assert(QuestionAdapter.selection(qs[0])==='B','未选 B');});
    await test('多选 A/B/D，移除残留 C，重复应用不反选',async()=>{reset();qs[1].options[2].row.click();await QuestionAdapter.apply(qs[1],{answers:['A','B','D']},'C');await QuestionAdapter.apply(qs[1],{answers:['A','B','D']},'A,B,D');assert(QuestionAdapter.selection(qs[1])==='A,B,D','多选不完整');});
    await test('判断 B 映射到 false，而非字母数据值',async()=>{reset();await QuestionAdapter.apply(qs[2],{answers:['B']},'');assert(qs[2].options[1].value==='false'&&QuestionAdapter.selection(qs[2])==='B','判断错误');});
    await test('拒绝覆盖请求期间人工改动的答案',async()=>{reset();qs[0].options[0].row.click();let failed=false;try{await QuestionAdapter.apply(qs[0],{answers:['B']},'');}catch{failed=true;}assert(failed&&QuestionAdapter.selection(qs[0])==='A','覆盖了人工选择');});
    await test('拒绝过期题目、无效选项和停止后的点击',async()=>{reset();let count=0;for(const args of [[{...qs[0],fingerprint:'old'},{answers:['A']},'',()=>true],[qs[0],{answers:['Z']},'',()=>true],[qs[0],{answers:['A']},'',()=>false]])try{await QuestionAdapter.apply(...args);}catch{count++;}assert(count===3&&QuestionAdapter.selection(qs[0])==='','意外点击');});
    await test('自定义字体生成正常字形图片',async()=>{const image=await QuestionAdapter.image(qs[0]);assert(image.startsWith('data:image/png;base64,'),'图片无效');document.querySelector('#glyph-preview').src=image;});
    await test('真实 HTTP 模拟模型 → JSON 解析 → 自动选择',async()=>{reset();const c=AICore.config({baseUrl:location.origin+'/v1',model:'mock',apiKey:'test-only'});const q=AICore.question({title:qs[0].title,type:qs[0].type,options:qs[0].options.map(o=>({id:o.id,text:o.text})),image:await QuestionAdapter.image(qs[0])});const raw=await AICore.completion(c,AICore.messages(q),{structured:true});const answer=AICore.parseAnswer(raw,q);await QuestionAdapter.apply(qs[0],answer,'');assert(QuestionAdapter.selection(qs[0])==='B','未选 B');});
    await test('旧版 answerBg 结构兼容',async()=>{const wrap=document.createElement('div');wrap.innerHTML='<div class="questionLi"><h3 class="mark_name">【单选题】旧版测试</h3><div class="answerBg"><span class="num_option" data="A">A</span><div class="answer_p">甲</div></div><div class="answerBg"><span class="num_option" data="B">B</span><div class="answer_p">乙</div></div></div>';document.body.appendChild(wrap);const q=QuestionAdapter.read(wrap.firstElementChild);await QuestionAdapter.apply(q,{answers:['B']},'');assert(QuestionAdapter.selection(q)==='B','旧版失败');wrap.remove();});
    let run={id:'test-run-1',active:false,autoSelect:true,logs:[]},calls=0,answer={answers:['B'],confidence:0.99,explanation:'本地模拟回复'},cancelOnAnswer=false;
    window.chrome.runtime={id:'test-runtime',onMessage:{addListener(){}},sendMessage:async m=>{
        if(m.type==='CX_AI_STATUS')return {ok:true,run:{...run},settings:{vision:true,minConfidence:0.8}};
        if(m.type==='CX_AI_LOG'){run.logs.push(m.text);return {ok:true};}
        if(m.type==='CX_AI_ANSWER'){calls++;if(cancelOnAnswer)run.active=false;return {ok:true,answer,minConfidence:0.8};}
        return {ok:true};
    }};
    await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/ai-runner.js';s.onload=resolve;s.onerror=reject;document.body.appendChild(s);});
    clearInterval(AIRunner.timer);
    const restart=(id,autoSelect=true)=>{reset();run={id,autoSelect,active:true,logs:[]};calls=0;AIRunner.seen.clear();AIRunner.busy=false;cancelOnAnswer=false;answer={answers:['B'],confidence:0.99,explanation:'模拟'};};
    await test('运行器逐题处理，重复轮询不重复请求',async()=>{restart('normal');for(let i=0;i<6;i++)await AIRunner.tick();assert(calls===3,'调用次数 '+calls);assert(qs.every(q=>QuestionAdapter.selection(q)==='B'),'选项未全部应用');assert(run.logs.some(x=>x.includes('处理完毕')),'缺少完成信息');});
    await test('预览模式生成答案但不点击',async()=>{restart('preview',false);await AIRunner.tick();assert(calls===1&&QuestionAdapter.selection(qs[0])==='','预览修改了选项');});
    await test('低置信度答案不点击',async()=>{restart('low');answer.confidence=0.2;await AIRunner.tick();assert(calls===3,'未处理全部低置信度题目');assert(qs.every(q=>QuestionAdapter.selection(q)===''),'低置信度仍点击');});
    await test('停止后迟到的答案不会应用',async()=>{restart('stop');cancelOnAnswer=true;await AIRunner.tick();assert(calls===1&&QuestionAdapter.selection(qs[0])==='','停止后仍点击');});
    await test('已有答案的题不上传、不覆盖',async()=>{restart('existing');qs[0].options[0].row.click();await AIRunner.tick();assert(calls===0&&QuestionAdapter.selection(qs[0])==='A','已答题被修改');});
    run.active=false;
    document.querySelector('#summary').textContent=`${report.filter(r=>r.pass).length}/${report.length} 项浏览器测试通过`;
    await fetch('/test-report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(report)});
})();
