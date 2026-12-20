/* URL identity is shared by the service worker and page adapters. No page state. */
const ADSCatalog = {
    trusted(value) {
        try {const u=new URL(value);return /^https?:$/.test(u.protocol)&&(/(^|\.)(chaoxing\.com|erya100\.com|xuexitong\.com)$/.test(u.hostname)||['ai-smart-course-student-pro.zhihuishu.com','studentexamcomh5.zhihuishu.com'].includes(u.hostname));}catch{return false;}
    },
    info(value) {
        try {
            const u=new URL(value),p=u.pathname.split('/').filter(Boolean),q=u.searchParams;
            if(/(^|\.)(chaoxing\.com|erya100\.com|xuexitong\.com)$/.test(u.hostname)){
                const ids=[...q].filter(([k])=>/^(courseid|clazzid|classid)$/i.test(k)).map(([k,v])=>[k.toLowerCase(),v]).sort().toString();
                return {id:'chaoxing',key:u.origin+u.pathname+'?'+ids,kind:'course'};
            }
            let courseId,classId,nodeId,kind;
            if(u.hostname==='ai-smart-course-student-pro.zhihuishu.com'){
                if(p[0]==='singleCourse'&&p[1]==='knowledgeStudy'){
                    courseId=p[2];classId=p[3];
                    if([courseId,classId].every(s=>/^\d+$/.test(s||'')))return {id:'zhihuishu-ai',key:`zhihuishu:${courseId}:${classId}`,courseId,classId,kind:'overview'};
                }
                if(p[0]==='learnPage'){[,courseId,nodeId,classId]=p;kind='learn';}
                if(p[0]==='masteryHistory'){[,courseId,classId,nodeId]=p;kind='history';}
            }else if(u.hostname==='studentexamcomh5.zhihuishu.com'&&q.get('foAiRun')==='1'&&q.get('point')==='1'){
                courseId=p[4];classId=q.get('classId');nodeId=q.get('pointId');kind='quiz';
            }
            if(!kind||![courseId,classId,nodeId].every(s=>/^\d+$/.test(s||'')))return null;
            return {id:'zhihuishu-ai',key:`zhihuishu:${courseId}:${classId}`,courseId,classId,nodeId,kind,
                homeUrl:`https://ai-smart-course-student-pro.zhihuishu.com/learnPage/${courseId}/${nodeId}/${classId}?catalogActiveTab=personal`};
        }catch{return null;}
    },
    same(a,b){const x=this.info(a),y=this.info(b);return !!x&&!!y&&x.id===y.id&&x.key===y.key;}
};
if(typeof module!=='undefined')module.exports=ADSCatalog;
