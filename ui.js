// ADS dashboard and legacy course tools.

const UI = {
    view: 'ads',
    config: {
        id: "cx-dashboard",
        width: "300px",
        headerColor: "#3f51b5",
        zIndex: "99999999"
    },

    styles: {
        container: `position: fixed; top: 10px; right: 20px; width: 300px; max-height: 90vh; overflow: visible; background: #fff; box-shadow: 0 4px 15px rgba(0,0,0,0.2); border-radius: 18px; z-index: 99999999; font-family: sans-serif; font-size: 13px; border: 1px solid #ddd;`,
        header: `background: #3f51b5; color: white; padding: 10px; text-align: center; font-weight: bold; cursor: move; user-select: none; display: flex; justify-content: space-between; align-items: center;`,
        body: `padding: 15px; transition: all 0.3s ease;`,
        btnBase: `width: 100%; margin-bottom: 8px; border: none; padding: 8px; cursor: pointer; border-radius: 4px; font-weight: bold;`,
        btnCollapse: `cursor: pointer; padding: 0 8px; font-size: 16px; line-height: 1; opacity: 0.8; transition: opacity 0.2s;`,
        tabContainer: `display: flex; background: #f0f0f0; border-bottom: 1px solid #ddd;`,
        tabBtn: `flex: 1; text-align: center; padding: 8px 0; cursor: pointer; font-size: 12px; font-weight: bold; color: #666; transition: background 0.2s;`,
        tabActive: `background: #fff; color: #3f51b5; border-bottom: 2px solid #3f51b5;`
    },

    inject: function() {
        if (window.self !== window.top || document.getElementById(this.config.id)) return;
        const div = document.createElement("div");
        div.id = this.config.id;
        div.style.cssText = this.styles.container;
        div.innerHTML = this.renderTemplate();
        document.body.appendChild(div);

        window.top.updateScrapeCount = (count) => {
            const el = document.querySelector("#scrape-info");
            if(el) el.innerText = `本次已抓取: ${count} 题`;
        };

        this.bindEvents(div);
        if(!ADSPlatform.current().legacy){
            const legacyButton=div.querySelector('#btn-learn-toggle');legacyButton.disabled=true;
            legacyButton.textContent='请使用 ADS 连续学习';
            legacyButton.parentElement.querySelector('p').textContent='当前平台由 ADS 统一处理视频、阅读与外链；抓取仅采集当前显示的题目。';
        }
        this.makeDraggable(div);
        this.restoreState();
    },

    renderTemplate: function() {
        return `<div id="cx-header"><span class="cx-brand">ADS</span><button id="btn-collapse" type="button" title="折叠/展开 (Alt+A)" aria-label="折叠/展开" aria-expanded="true">−</button></div>
            <div id="cx-compact-status" role="status"><span id="cx-compact-stage">准备就绪</span></div>
            <div id="cx-expand-hint" aria-hidden="true">点击展开</div>
            <div id="cx-tabs"><button id="tab-answer" class="cx-tab" type="button">ADS</button><button id="tab-learn" class="cx-tab" type="button">刷课工具</button></div>
            <div id="cx-body">
                <div id="panel-answer"></div>
                <div id="panel-learn" style="display:none">
                    <div id="cx-status" class="cx-tools-status">准备就绪</div>
                    <section class="cx-tool-section"><h3>视频与文档</h3>
                        <select id="speed-select" aria-label="视频播放速度"><option value="1">1.0x 正常速度</option><option value="1.25">1.25x 加速</option><option value="1.5">1.5x 加速</option><option value="2" selected>2.0x 加速</option></select>
                        <button id="btn-learn-toggle" type="button">开始视频与文档任务</button>
                        <p>单独处理视频与 PPT。连续学习请使用 ADS。</p>
                    </section>
                    <section id="panel-scrape" class="cx-tool-section"><h3>题目抓取与导出</h3>
                        <button id="btn-scrape-toggle" type="button">开始自动抓取</button>
                        <button id="btn-export-modal" type="button">导出题库</button>
                        <p id="scrape-info">本次已抓取: 0 题</p>
                    </section>
                    <button id="btn-clear" type="button">清空缓存数据</button>
                </div>
            </div><footer class="cx-dashboard-footer"><small class="cx-version">RC1.3.0</small></footer>`;
    },

    bindEvents: function(div) {
        const get = (id) => div.querySelector(`#${id}`);

        get('btn-collapse').onclick = (e) => { e.stopPropagation(); this.toggleCollapse(div); };
        div.addEventListener('click',()=>{
            if(this.dragged)return;
            if(div.dataset.collapsed==='true')this.toggleCollapse(div);
            else if(this.hoverExpanded){this.hoverExpanded=false;this.armAutoCollapse(div);}
        });
        div.addEventListener('keydown',e=>{if(e.target===div&&div.dataset.collapsed==='true'&&['Enter',' '].includes(e.key)){e.preventDefault();this.toggleCollapse(div);}});
        div.addEventListener('pointerenter',e=>{
            if(e.pointerType==='touch')return;
            this.pointerInside=true;clearTimeout(this.hoverLeaveTimer);
            clearTimeout(this.hoverEnterTimer);
            this.hoverEnterTimer=setTimeout(()=>{
                if(this.pointerInside&&!this.hoverBlocked&&!this.dragging&&div.dataset.collapsed==='true')this.toggleCollapse(div,'hover');
            },140);
        });
        div.addEventListener('pointerleave',e=>{
            if(e.pointerType==='touch')return;
            this.pointerInside=false;this.hoverBlocked=false;clearTimeout(this.hoverEnterTimer);
            clearTimeout(this.hoverLeaveTimer);
            this.hoverLeaveTimer=setTimeout(()=>{
                if(!this.pointerInside&&this.hoverExpanded&&!this.dragging&&div.dataset.collapsed!=='true')this.toggleCollapse(div,'hover-leave');
            },180);
        });
        document.addEventListener('keydown', e => {
            if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            if (e.target?.matches?.('input,textarea,select,[contenteditable="true"]')) return;
            const key = (e.key || '').toLowerCase();
            if (key === 'a') {
                e.preventDefault();
                this.toggleCollapse(div);
            } else if (key === 's') {
                const startBtn = div.querySelector('#cx-ai-start'), stopBtn = div.querySelector('#cx-ai-stop');
                if (stopBtn && !stopBtn.disabled) { e.preventDefault(); stopBtn.click(); }
                else if (startBtn && !startBtn.disabled) { e.preventDefault(); startBtn.click(); }
            }
        });
        get('speed-select').onchange = (e) => State.set({ [KEYS.VIDEO_SPEED]: parseFloat(e.target.value) });

        // Looking at tools never cancels ADS. Starting a competing automation does.
        get('tab-learn').onclick = () => { this.view='tools';this.updateState(); };
        get('tab-answer').onclick = () => { this.view='ads';this.updateState(); };
        const toggleLegacy = (key,other) => State.get(async m => {
            if(!m[key])await chrome.runtime.sendMessage({type:'CX_AI_STOP'});
            State.set({[key]:!m[key],[other]:false,[KEYS.IS_LEARN_MODE]:key===KEYS.IS_LEARN_RUNNING&&!m[key],[KEYS.IS_SCRAPING]:key===KEYS.IS_SCRAPING_RUNNING&&!m[key]},()=>this.updateState());
        });
        get('btn-scrape-toggle').onclick = () => toggleLegacy(KEYS.IS_SCRAPING_RUNNING,KEYS.IS_LEARN_RUNNING);
        get('btn-learn-toggle').onclick = () => toggleLegacy(KEYS.IS_LEARN_RUNNING,KEYS.IS_SCRAPING_RUNNING);

        get('btn-export-modal').onclick = () => { State.set({ [KEYS.IS_SCRAPING_RUNNING]: false }, () => { this.updateState(); this.showExportModal(); }); };
        get('btn-clear').onclick = () => {
            if(confirm("确定要清空所有数据吗？")) {
                chrome.runtime.sendMessage({type:'CX_AI_STOP'});
                State.set({ [KEYS.SCRAPE_DATA]: [], [KEYS.QUESTION_BANK]: [], [KEYS.IS_SCRAPING_RUNNING]: false, [KEYS.IS_ANSWERING]: false, [KEYS.IS_LEARN_RUNNING]: false }, () => {
                    get("scrape-info").innerText = "本次已抓取: 0 题";
                    this.updateState(); alert("缓存已清空");
                });
            }
        };
    },

    syncAutoCollapse: function(run) {
        const div=document.getElementById(this.config.id);if(!div)return;
        const active=!!run?.active,seconds=run?.autoCollapseSeconds??60;
        const changed=this.autoRunId!==(active?run.id:null)||this.autoSeconds!==seconds;
        this.autoRunId=active?run.id:null;this.autoSeconds=seconds;
        if(!active||!seconds){clearTimeout(this.autoCollapseTimer);this.autoCollapseTimer=null;}
        else if(changed)this.armAutoCollapse(div,Math.max(0,run.started+seconds*1000-Date.now()));
    },

    armAutoCollapse: function(div,delay=this.autoSeconds*1000) {
        clearTimeout(this.autoCollapseTimer);this.autoCollapseTimer=null;
        if(!this.autoRunId||!this.autoSeconds||this.hoverExpanded||div.dataset.collapsed==='true')return;
        this.autoCollapseTimer=setTimeout(()=>{
            this.autoCollapseTimer=null;
            if(this.dragging){this.armAutoCollapse(div);return;}
            if(this.autoRunId&&!this.hoverExpanded&&div.dataset.collapsed!=='true')this.toggleCollapse(div,'auto');
        },delay);
    },

    toggleCollapse: function(div,source='manual') {
        const brand=div.querySelector('.cx-brand'),compactStage=div.querySelector('#cx-compact-stage'),fullStage=div.querySelector('#cx-ai-stage');
        const wasCollapsed=div.dataset.collapsed==='true';
        clearTimeout(this.hoverEnterTimer);clearTimeout(this.hoverLeaveTimer);clearTimeout(this.autoCollapseTimer);
        this.hoverExpanded=wasCollapsed&&source==='hover';
        if(!wasCollapsed)this.hoverBlocked=!!this.pointerInside;
        const measure=el=>el&&el.getBoundingClientRect().width?{rect:el.getBoundingClientRect(),font:getComputedStyle(el).font,color:getComputedStyle(el).color,letterSpacing:getComputedStyle(el).letterSpacing}:null;
        // Capture the currently painted positions, including an interrupted transition.
        const before=div.getBoundingClientRect(),brandBefore=measure(this.collapseMotion?.brand||brand),stageBefore=measure(this.collapseMotion?.stage||(wasCollapsed?compactStage:fullStage));
        this.collapseMotion?.finish();
        const body = div.querySelector("#cx-body");
        const tabs = div.querySelector("#cx-tabs");
        const btn = div.querySelector("#btn-collapse");
        if (wasCollapsed) {
            div.dataset.collapsed='false';
            div.style.width=this.config.width;
            for(const attribute of ['role','tabindex','aria-label'])div.removeAttribute(attribute);
            body.style.display = "block";
            tabs.style.display = "flex";
            btn.innerText = "−";
        } else {
            div.dataset.collapsed='true';
            div.style.width='208px';
            div.setAttribute('role','button');div.tabIndex=0;div.setAttribute('aria-label','展开 ADS 控制面板');
            body.style.display = "none";
            tabs.style.display = "none";
            btn.innerText = "+";
        }
        btn.setAttribute('aria-expanded',String(div.dataset.collapsed!=='true'));
        const collapsed=div.dataset.collapsed==='true',after=div.getBoundingClientRect();
        div.style.overflow='visible';div.dataset.resizing='false';
        if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
            const duration=480,easing='cubic-bezier(.4,0,.2,1)',animations=[],clones=[],restore=[];
            const motion={finish:()=>{
                for(const animation of animations)animation.cancel();
                for(const clone of clones)clone.remove();
                for(const [el,visibility] of restore)el.style.visibility=visibility;
                if(this.collapseMotion===motion){this.collapseMotion=null;this.resizeAnimation=null;div.style.overflow='visible';div.dataset.resizing='false';}
            }};
            this.collapseMotion=motion;
            const animate=(el,frames,options)=>{const animation=el.animate(frames,options);animations.push(animation);return animation;};
            const travel=(el,start,className)=>{
                const end=measure(el);if(!end)return;
                const clone=document.createElement('span');clone.className=className;clone.textContent=el.textContent;clone.setAttribute('aria-hidden','true');
                Object.assign(clone.style,{font:end.font,color:end.color,letterSpacing:end.letterSpacing,lineHeight:end.rect.height+'px',left:(end.rect.left-after.left-div.clientLeft)+'px',top:(end.rect.top-after.top-div.clientTop)+'px'});
                div.appendChild(clone);clones.push(clone);
                restore.push([el,el.style.visibility]);el.style.visibility='hidden';
                const dx=start?start.rect.left-before.left-(end.rect.left-after.left):0,dy=start?start.rect.top-before.top-(end.rect.top-after.top):6;
                const sx=start?start.rect.width/end.rect.width:1,sy=start?start.rect.height/end.rect.height:1;
                // Both the window and its travelling labels use the same curve. Fixed
                // local endpoints prevent centered flex children from jumping on resize.
                animate(clone,[{transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`,opacity:start?1:0},{transform:'translate(0,0) scale(1)',opacity:1}],{duration,easing,fill:'both'});
                return clone;
            };
            motion.brand=travel(brand,brandBefore,'cx-morph-brand');
            motion.stage=travel(collapsed?compactStage:fullStage,stageBefore,'cx-morph-status');
            div.style.overflow='hidden';div.dataset.resizing='true';
            const animation=animate(div,[{width:before.width+'px',height:before.height+'px'},{width:after.width+'px',height:after.height+'px'}],{duration,easing});this.resizeAnimation=animation;
            animation.finished.then(()=>{if(this.collapseMotion===motion)motion.finish();}).catch(()=>{});
            if(collapsed){
                animate(div.querySelector('#cx-expand-hint'),[{opacity:0,transform:'translateY(3px)'},{opacity:.45,transform:'translateY(0)'}],{duration:180,delay:300,fill:'backwards',easing:'ease-out'});
            }else{
                for(const el of [tabs,body])animate(el,[{opacity:0},{opacity:1}],{duration:240,delay:180,fill:'backwards',easing:'ease-out'});
            }
        }else this.resizeAnimation=null;
        if(!collapsed)this.armAutoCollapse(div);
        if(source==='manual')(collapsed?div:btn).focus({preventScroll:true});
    },

    clampToViewport: function(element, left, top) {
        const rect = element.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
        const maxTop = Math.max(8, window.innerHeight - Math.min(rect.height, 72) - 8);
        return [Math.min(Math.max(8, left), maxLeft), Math.min(Math.max(8, top), maxTop)];
    },

    makeDraggable: function(element) {
        const header = element.querySelector("#cx-header");
        let isDragging = false, startX, startY, initialLeft, initialTop;

        header.addEventListener("mousedown", (e) => {
            if (e.target.id === "btn-collapse") return;
            this.dragged=false;
            isDragging = true;this.dragging=true; startX = e.clientX; startY = e.clientY;
            const rect = element.getBoundingClientRect(); initialLeft = rect.left; initialTop = rect.top;
            e.preventDefault();
        });
        document.addEventListener("mousemove", (e) => {
            if (!isDragging) return;
            if(!this.dragged&&Math.hypot(e.clientX-startX,e.clientY-startY)<4)return;
            this.dragged=true;element.style.right="auto";element.style.bottom="auto";
            const [clampedLeft, clampedTop] = this.clampToViewport(element, initialLeft + (e.clientX - startX), initialTop + (e.clientY - startY));
            element.style.left = clampedLeft + "px"; element.style.top = clampedTop + "px";
        });
        window.addEventListener("resize", () => {
            if (!element.style.left || element.style.left === "auto") return;
            const rect = element.getBoundingClientRect();
            const [clampedLeft, clampedTop] = this.clampToViewport(element, rect.left, rect.top);
            element.style.left = clampedLeft + "px"; element.style.top = clampedTop + "px";
        });
        document.addEventListener("mouseup", () => {
            isDragging=false;this.dragging=false;setTimeout(()=>this.dragged=false,0);
            if(this.hoverExpanded&&!this.pointerInside){clearTimeout(this.hoverLeaveTimer);this.hoverLeaveTimer=setTimeout(()=>{if(this.hoverExpanded&&!this.pointerInside&&element.dataset.collapsed!=='true')this.toggleCollapse(element,'hover-leave');},180);}
        });
    },

    showExportModal: function() {
        if(document.getElementById("cx-modal")) return;
        const theme = document.getElementById(this.config.id)?.dataset.theme || 'light';
        const div = document.createElement("div");
        div.id = "cx-modal";
        div.dataset.theme = theme;
        div.innerHTML = `<div class="cx-export-dialog" role="dialog" aria-modal="true" aria-labelledby="cx-export-title">
            <h3 id="cx-export-title">导出抓取题库</h3>
            <p id="cx-export-count" class="cx-export-sub">正在读取题库…</p>
            <input type="text" id="export-name" value="ADS题库" aria-label="导出文件名" placeholder="输入导出文件名">
            <div class="cx-export-grid">
                <button id="exp-xls" type="button" data-fmt="excel">Excel (.xlsx)</button>
                <button id="exp-doc" type="button" data-fmt="word">Word (.doc)</button>
                <button id="exp-md" type="button" data-fmt="markdown">Markdown (.md)</button>
                <button id="exp-json" type="button" data-fmt="json">JSON (.json)</button>
            </div>
            <p id="exp-status" class="cx-export-status" role="status"></p>
            <button id="exp-close" class="cx-export-close" type="button">关闭</button>
        </div>`;
        document.body.appendChild(div);
        State.get(m => {
            const count = m[KEYS.SCRAPE_DATA]?.length || 0;
            const sub = div.querySelector('#cx-export-count');
            if (sub) sub.textContent = count ? `当前共收录 ${count} 道题目，选择格式导出：` : '当前题库为空，请先运行自动抓取。';
        });
        const close = () => { document.removeEventListener('keydown', onKey); div.remove(); };
        const onKey = e => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        div.addEventListener('click', e => { if (e.target === div) close(); });
        div.querySelector('#exp-close').onclick = close;
        for (const btn of div.querySelectorAll('[data-fmt]')) {
            btn.onclick = () => {
                const name = div.querySelector('#export-name').value || 'ADS题库';
                if (typeof Scraper !== 'undefined') {
                    Scraper.saveFile(btn.dataset.fmt, name, (ok, msg) => {
                        const statusEl = div.querySelector('#exp-status');
                        if (statusEl) { statusEl.textContent = msg; statusEl.dataset.ok = String(ok); }
                    });
                }
            };
        }
    },

    updateState: function() {
        State.get(m => {
            const root=document.querySelector('#cx-dashboard');if(!root)return;
            const tools=this.view==='tools';
            root.querySelector('#panel-answer').style.display=tools?'none':'block';
            root.querySelector('#panel-learn').style.display=tools?'block':'none';
            for(const [id,active] of [['tab-answer',!tools],['tab-learn',tools]]){
                const tab=root.querySelector('#'+id);tab.classList.toggle('is-active',active);tab.setAttribute('aria-pressed',String(active));
            }
            const learn=!!m[KEYS.IS_LEARN_RUNNING],scrape=!!m[KEYS.IS_SCRAPING_RUNNING];
            root.querySelector('#btn-learn-toggle').textContent=!ADSPlatform.current().legacy?'请使用 ADS 连续学习':learn?'停止刷课':'开始视频与文档任务';
            root.querySelector('#btn-scrape-toggle').textContent=scrape?'暂停抓取':'开始自动抓取';
            root.querySelector('#cx-status').textContent=learn?'视频与文档任务运行中':scrape?'正在抓取题目':'辅助工具 · 按需使用';
            root.querySelector('#scrape-info').textContent='本次已抓取: '+(m[KEYS.SCRAPE_DATA]?.length||0)+' 题';
            if(m[KEYS.VIDEO_SPEED])root.querySelector('#speed-select').value=m[KEYS.VIDEO_SPEED];
        });
    },

    restoreState: function() { this.updateState(); }
};
