const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const root=path.join(__dirname,'..');
const server=http.createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(req.method==='POST'&&pathname==='/v1/chat/completions'){let body='';for await(const c of req)body+=c;const data=JSON.parse(body);if(!data.messages?.length){res.writeHead(400);return res.end('{}');}res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"answers":["B"],"confidence":0.99,"explanation":"本地模拟 API 返回，用于测试点击映射"}'}}]}));}
    if(req.method==='POST'&&pathname==='/test-report'){let body='';for await(const c of req)body+=c;fs.writeFileSync(path.join(__dirname,'browser-test-report.json'),body);res.end('ok');return;}
    if(pathname==='/preview-options.js'){res.setHeader('Content-Type','text/javascript');return res.end("window.chrome={runtime:{sendMessage:async m=>m.type==='CX_AI_CONFIG_GET'?{ok:true,config:{...AICore.defaults,hasKey:false}}:{ok:false,error:'这是界面预览，请在安装后的扩展设置页使用。'}},permissions:{request:async()=>false}};");}
    let file=path.resolve(root,'.'+(pathname==='/'?'/tests/fixtures/quiz.html':pathname));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
    if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
    res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'})[path.extname(file)]||'application/octet-stream');
    let data=fs.readFileSync(file);if(pathname==='/options.html')data=data.toString().replace('<script src="options.js">','<script src="/preview-options.js"></script><script src="options.js">');res.end(data);
});server.listen(8765,'127.0.0.1',()=>console.log('Local fixture server: http://127.0.0.1:8765'));
