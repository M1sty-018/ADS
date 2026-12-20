/* Observed studentexamcomh5 knowledge-point practice form (October 2026). */
const ZhihuishuQuestions={
    text(el){return (el?.textContent||'').replace(/\s+/g,' ').trim();},
    list(doc=document){return [...doc.querySelectorAll('.questionContent')].filter(el=>el.getClientRects().length).map(el=>this.read(el)).filter(Boolean);},
    read(el){
        const titleEl=el.querySelector('.questionName');if(!titleEl)return null;
        const title=this.text(titleEl),caption=this.text(el.querySelector('.letterSortNum'));
        const checkboxRows=[...el.querySelectorAll('.checkbox-view > label.el-checkbox')];
        const radioRows=[...el.querySelectorAll('.radio-view > li')];
        const rows=checkboxRows.length?checkboxRows:radioRows;
        const type=checkboxRows.length?'multiple':/判断题/.test(caption)?'judge':/单选题/.test(caption)||radioRows.length?'single':'unsupported';
        const options=rows.map((row,i)=>{
            const textEl=row.querySelector('.stem,.preStyle')||row;
            const letter=this.text(row.querySelector('.letterSort')).replace(/[.、\s]/g,'');
            return {id:/^[A-Z]$/.test(letter)?letter:String.fromCharCode(65+i),text:this.text(textEl),textEl,row,marker:row.querySelector('input,.checkIcon'),value:row.querySelector('input')?.value||letter};
        });
        const nodes=[titleEl,...options.map(o=>o.textEl)],needsImage=nodes.some(n=>n.querySelector('img,svg,canvas,math,mjx-container'));
        return {el,titleEl,title,type,options,number:Number(caption.match(/^\s*(\d+)/)?.[1]),needsImage,encrypted:false,
            fingerprint:JSON.stringify([title,type,options.map(o=>[o.id,o.text,o.value]),nodes.flatMap(n=>[...n.querySelectorAll('img')].map(i=>i.getAttribute('src')))])};
    },
    selected(option){return !!(option.marker?.checked||option.marker?.classList.contains('checkedIcon')||option.row.classList.contains('is-checked')||option.row.getAttribute('aria-checked')==='true');}
};
Object.setPrototypeOf(ZhihuishuQuestions,ADSQuestionTools);
