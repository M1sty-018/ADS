/* Guangzhou University MOOC: native JWPlayer video and the visible course catalogue.
 * Use the site's existing link handlers; never construct progress requests or lesson URLs.
 */
const ADSGzhu={
    active(){return location.origin==='https://mooc.gzhu.edu.cn'&&/^\/study\/unit\/\d+\.mooc$/.test(location.pathname);},
    next(){
        if(!this.active())return null;
        const items=[...document.querySelectorAll('.sub-nav a.sub-nav-text[unitid]')];
        const current=items.filter(el=>el.classList.contains('current'));
        if(current.length!==1||current[0].getAttribute('unitid')!==location.pathname.match(/\/(\d+)\.mooc$/)?.[1])return null;
        const next=items[items.indexOf(current[0])+1];
        if(!next||!/^\d+$/.test(next.getAttribute('unitid'))||items.filter(el=>el.getAttribute('unitid')===next.getAttribute('unitid')).length!==1||next.getAttribute('aria-disabled')==='true')return null;
        if(!/^javascript:void\(0\);?$/i.test(next.getAttribute('href')||''))return null;
        // A later chapter may be collapsed. Its catalogue link is still the next lesson.
        return next;
    }
};
