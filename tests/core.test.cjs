const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const core=require('../ai-core.js');
const q={title:'测试',type:'single',options:[{id:'A',text:'甲'},{id:'B',text:'乙'}]};
test('endpoint accepts DeepSeek, versioned gateways and full endpoints',()=>{
    for(const [base,result] of [['https://api.deepseek.com','https://api.deepseek.com/chat/completions'],['https://api.deepseek.com/v1/','https://api.deepseek.com/v1/chat/completions'],['https://example.com/compatible-mode/v1','https://example.com/compatible-mode/v1/chat/completions'],['https://example.com/v1/chat/completions','https://example.com/v1/chat/completions']])assert.equal(core.endpoint(base),result);
    for(const url of ['http://external.test','https://u:p@api.test','https://api.test/?key=secret','javascript:alert(1)'])assert.throws(()=>core.endpoint(url));
});
test('strict schema rejects ambiguous, fabricated and incomplete model answers',()=>{
    assert.deepEqual(core.parseAnswer('```json\n{"answers":["B"],"confidence":0.91}\n```',q).answers,['B']);
    for(const answer of [{answers:['C'],confidence:1},{answers:['A','B'],confidence:1},{answers:['A','A'],confidence:1},{answers:['A'],confidence:'1'},{answers:'A',confidence:1}])assert.throws(()=>core.parseAnswer(JSON.stringify(answer),q));
    assert.throws(()=>core.parseAnswer('答案：A',q));
    assert.deepEqual(core.parseAnswer('{"answers":[],"confidence":0}',q).answers,[]);
    assert.deepEqual(core.parseAnswer('{"answers":["B","A"],"confidence":1}',{...q,type:'multiple'}).answers,['B','A']);
});
test('vision request sends only supplied question image and fixed schema',()=>{
    const checked=core.question({...q,image:'data:image/png;base64,YQ==',cookie:'secret',url:'login-token'});
    const json=JSON.stringify(core.messages(checked));assert(!json.includes('secret'));assert(!json.includes('login-token'));
    assert(json.includes('image_url'));assert(!json.includes('测试'));
    assert.throws(()=>core.question({...q,image:'https://account.test/private'}));
});
test('DeepSeek protocol, thinking flag and final content handling',async()=>{
    let sent;
    const c=core.config({...core.defaults,apiKey:'test-only'});
    const result=await core.completion(c,core.messages(q),{structured:true,fetchImpl:async(url,req)=>{
        sent={url,req};return Response.json({choices:[{message:{content:'{"answers":["A"],"confidence":1}',reasoning_content:'NOT THE ANSWER'}}]});
    }});
    assert.equal(sent.url,'https://api.deepseek.com/chat/completions');
    const body=JSON.parse(sent.req.body);assert.equal(body.model,'deepseek-flash');assert.equal(body.thinking.type,'disabled');assert.equal(body.response_format.type,'json_object');assert.equal(sent.req.credentials,'omit');assert.equal(sent.req.redirect,'error');assert(!result.includes('NOT THE ANSWER'));
    await assert.rejects(()=>core.completion(c,[],{fetchImpl:async()=>Response.json({choices:[{message:{content:null,reasoning_content:'A'}}]})}),/content/);
    await assert.rejects(()=>core.completion(c,[],{fetchImpl:async()=>Response.json({choices:[{finish_reason:'length',message:{content:'partial'}}]})}),/截断/);
});
test('real HTTP transport retries server errors, reports auth errors without echoing secrets',async(t)=>{
    let calls=0,bodies=[];
    const server=http.createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;bodies.push(JSON.parse(text));calls++;res.setHeader('Content-Type','application/json');if(calls===1){res.writeHead(503);res.end('{}');}else res.end(JSON.stringify({choices:[{message:{content:'connected'}}]}));});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
    const c=core.config({baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'mock',apiKey:'test-only'});
    assert.equal(await core.completion(c,[{role:'user',content:'test'}]),'connected');assert.equal(calls,2);assert.equal(bodies[1].model,'mock');assert.equal(bodies[1].thinking,undefined);
    await assert.rejects(()=>core.completion(c,[],{fetchImpl:async()=>new Response('secret-key',{status:401})}),e=>e.message.includes('401')&&!e.message.includes('secret-key'));
});
test('abort prevents an API result from escaping after cancellation',async()=>{
    const controller=new AbortController();controller.abort();
    let called=false;await assert.rejects(()=>core.completion(core.config({}),[],{signal:controller.signal,fetchImpl:async()=>{called=true;}}));assert.equal(called,false);
});
