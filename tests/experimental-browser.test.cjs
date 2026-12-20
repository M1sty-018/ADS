const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
let pw;try{pw=require('playwright');}catch{pw=require(path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));}
const root=path.join(__dirname,'..'),harness=require('./helpers/background.cjs');
test('experimental website: minimized preview, AI rule validation, video → quiz → confirmation, timing and themes',{timeout:90000},async t=>{
    const rules={name:'模拟学习平台',selectors:{question:'.question',title:'.title',options:'input[type=radio]',optionText:'',video:'video',submit:'#submit',confirm:'#confirm',success:'#success',next:'#next'}};
    let apiCalls=0,analysisCalls=0,registered=[];const metrics={};
    const h=harness({realTimers:true,fetchImpl:async(_url,req)=>{const body=JSON.parse(req.body);if(body.messages[0].content.includes('DOM 适配')){analysisCalls++;assert(!JSON.stringify(body).includes('PRIVATE_SECRET'));return Response.json({choices:[{message:{content:JSON.stringify(rules)}}]});}apiCalls++;return Response.json({choices:[{message:{content:'{"answers":["B"],"confidence":0.99}'}}]});}});
    h.chrome.scripting={getRegisteredContentScripts:async()=>registered,unregisterContentScripts:async()=>registered=[],registerContentScripts:async list=>registered.push(...list)};
    const options={id:'test-extension',url:'chrome-extension://test-extension/options.html'};
    await h.send({type:'CX_AI_CONFIG_SAVE',config:{baseUrl:'https://api.test',apiKey:'LOCAL_TEST',model:'test'}},options);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:'dark',autoCollapseSeconds:0}},options);
    await h.send({type:'ADS_SITE_ADD',url:'https://course.example',name:'测试平台'},options);assert.equal(registered.length,1);
    const browser=await pw.chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await context.exposeBinding('metric',(_source,key)=>metrics[key]=(metrics[key]||0)+1);
    await context.exposeBinding('sendADS',({page:p},message,docId)=>h.send(message,p.url().includes('/lab.html')?{id:'test-extension',url:'chrome-extension://test-extension/lab.html?tabId=7'}:{id:'test-extension',url:p.url(),frameId:0,documentId:docId,tab:{id:7}}));
    await context.addInitScript(()=>{window.listeners=[];window.docId=crypto.randomUUID();window.chrome={runtime:{id:'test-extension',onMessage:{addListener:f=>listeners.push(f)},sendMessage:m=>window.sendADS(m,docId)}};});
    h.chrome.tabs.get=async()=>({id:7,url:page.url()});h.chrome.tabs.sendMessage=async(id,message)=>page.evaluate(m=>{let result;for(const f of listeners)f(m,{id:'test-extension'},r=>result=r);return result;},message);
    await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname==='extension.test'||url.pathname.startsWith('/ads/')){const file=path.join(root,url.pathname.replace(/^\/ads\//,'').replace(/^\//,''));return route.fulfill({contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(file)});}
        const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/ads/ai-controls.css"><link rel="stylesheet" href="/ads/theme.css"><style>body{font:16px sans-serif;background:#fff}main{padding:30px}label{display:block}video{width:480px;height:270px}</style><header>PRIVATE_SECRET test@example.com</header><input type="password" value="PRIVATE_SECRET"><main><h1>学习视频</h1><video></video><button id="next">下一节</button></main><script>
        const video=document.querySelector('video');let ended=false,paused=true;Object.defineProperties(video,{ended:{get:()=>ended},paused:{get:()=>paused}});video.play=()=>{paused=false;metric('play');setTimeout(()=>{ended=true;paused=true;},2000);return Promise.resolve();};video.pause=()=>{paused=true;};
        document.querySelector('#next').onclick=()=>{metric('next');document.querySelector('main').innerHTML='<div class="question"><h2 class="title">【单选题】一加一等于几？</h2><label><input type="radio" name="answer">一</label><label><input type="radio" name="answer">二</label></div><button id="submit">提交</button><div role="dialog" hidden>确认提交？<button id="confirm">确定</button><button>取消</button></div>';document.querySelector('#submit').onclick=()=>{metric('submit');document.querySelector('[role=dialog]').hidden=false;};document.querySelector('#confirm').onclick=()=>{metric('confirm');document.querySelector('main').innerHTML='<p id="success">提交成功</p>';};};
        </script>`+registered[0].js.map(file=>'<script src="/ads/'+file+'"></script>').join('');return route.fulfill({contentType:'text/html',body:html});});
    await page.goto('https://course.example/lesson');await page.locator('#ads-lab-open').waitFor({state:'visible'});assert.equal(await page.locator('#cx-dashboard').getAttribute('data-theme'),'dark');
    const lab=await context.newPage();await lab.goto('https://extension.test/lab.html?tabId=7');await lab.waitForFunction(()=>!document.querySelector('#analyze').disabled);
    const preview=await lab.locator('#snapshot').inputValue();assert(!preview.includes('PRIVATE_SECRET'));assert(!preview.includes('type="password"'));assert(!preview.includes('<script'));assert(!preview.includes('test@example.com'));
    await lab.locator('#analyze').click();await lab.waitForFunction(()=>document.querySelector('#status').textContent.includes('规则已生成'));assert.equal(analysisCalls,1);assert.equal(apiCalls,0);
    await lab.locator('#saveRules').click();await lab.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已保存'));assert(h.local.ads_experimental_sites[0].rules);await lab.close();
    await page.locator('#cx-ai-start').click();await page.waitForFunction(()=>document.querySelector('#cx-ai-controls').dataset.state==='running');
    await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'ads-black-gold.png')});
    await page.locator('#success').waitFor({timeout:45000});await page.waitForFunction(()=>document.querySelector('#cx-ai-stage').textContent.includes('完成'));
    assert.equal(apiCalls,1);assert.equal(metrics.play,1);assert.equal(metrics.next,1);assert.equal(metrics.submit,1);assert.equal(metrics.confirm,1);
    await page.locator('#cx-ai-stop').click();await page.waitForFunction(()=>document.querySelector('#cx-ai-stop').disabled);assert(h.session.cx_ai_run_7.elapsedMs>5000);const elapsed=h.session.cx_ai_run_7.elapsedMs;
    await page.waitForTimeout(1700);assert.equal(h.session.cx_ai_run_7.elapsedMs,elapsed);
    await h.send({type:'CX_ADS_PREFS_SAVE',preferences:{theme:'auto'}},options);await page.evaluate(()=>document.body.style.backgroundColor='#101010');await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.theme==='dark');
    await page.evaluate(()=>document.body.style.backgroundColor='#ffffff');await page.waitForFunction(()=>document.querySelector('#cx-dashboard').dataset.theme==='light');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#cx-dashboard .cx-tab.is-active')).backgroundColor==='rgb(255, 255, 255)'&&getComputedStyle(document.querySelector('#cx-ai-stop')).backgroundColor==='rgb(246, 245, 249)');
    await page.locator('#cx-dashboard').screenshot({path:path.join(__dirname,'ads-white-rc12.png')});assert.deepEqual(errors,[]);
});
