const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
module.exports=function harness({fetchImpl,local={},session={},realTimers=false}={}){
    let dispatch,updated,created,removed,timer=0;const alarmListeners=[],timers=new Map(),calls={closed:[],updated:[],alarms:[]};
    const area=data=>({get:async keys=>Object.fromEntries((keys==null?Object.keys(data):Array.isArray(keys)?keys:[keys]).filter(k=>k in data).map(k=>[k,structuredClone(data[k])])),set:async x=>Object.assign(data,structuredClone(x)),remove:async k=>{delete data[k];},setAccessLevel:async()=>{}});
    const chrome={runtime:{id:'test-extension',getURL:p=>'chrome-extension://test-extension/'+p,openOptionsPage:async()=>{},onMessage:{addListener:f=>dispatch=f}},storage:{local:area(local),session:area(session)},permissions:{contains:async()=>true},
        alarms:{create:async(name,args)=>calls.alarms.push({name,...args}),clear:async()=>true,onAlarm:{addListener:f=>alarmListeners.push(f)}},
        tabs:{get:async()=>({id:7,url:'https://ai-smart-course-student-pro.zhihuishu.com/learnPage/42/1/9'}),remove:async id=>calls.closed.push(id),update:async(id,change)=>calls.updated.push({id,...change}),sendMessage:async()=>{},onCreated:{addListener:f=>created=f},onRemoved:{addListener:f=>removed=f},onUpdated:{addListener:f=>updated=f}}};
    const context=vm.createContext({chrome,URL,AbortController,crypto:webcrypto,fetch:fetchImpl||(()=>Promise.resolve(Response.json({choices:[{message:{content:'{"answers":["B"],"confidence":0.99}'}}]}))),setTimeout:realTimers?setTimeout:(f,ms)=>{timers.set(++timer,{f,ms});return timer;},clearTimeout:realTimers?clearTimeout:id=>timers.delete(id)});
    context.importScripts=p=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../..',p),'utf8'),context);context.importScripts('background.js');
    const drain=()=>vm.runInContext('stateQueue',context);
    return {chrome,local,session,calls,context,drain,send:(m,s)=>new Promise(resolve=>dispatch(m,s,resolve)),created:async tab=>{created(tab);await drain();},updated:async(id,c)=>{updated(id,c);await drain();},removed:id=>removed(id),alarm:async name=>{for(const alarm of alarmListeners)alarm({name});await drain();}};
};
