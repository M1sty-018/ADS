/* Scoped theme: leave the host page's colors and styles untouched. */
const ADSTheme={
    mode:'light',last:'',
    apply(mode=this.mode){
        this.mode=['light','dark','auto'].includes(mode)?mode:'light';let dark=this.mode==='dark';
        if(this.mode==='auto'){
            const background=[document.body,document.documentElement].filter(Boolean).map(e=>getComputedStyle(e).backgroundColor).find(c=>c!=='rgba(0, 0, 0, 0)'&&c!=='transparent');
            const rgb=background?.match(/[\d.]+/g)?.map(Number);
            dark=rgb?.length>=3?(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)<115:matchMedia('(prefers-color-scheme: dark)').matches;
            if(location.protocol==='chrome-extension:'||document.documentElement.dataset.adsUtility==='true')dark=matchMedia('(prefers-color-scheme: dark)').matches;
        }
        const value=dark?'dark':'light',panel=document.querySelector('#cx-dashboard');
        if(panel)panel.dataset.theme=value;
        if(location.protocol==='chrome-extension:'||document.documentElement.dataset.adsUtility==='true')document.documentElement.dataset.adsTheme=value;
        this.last=value;
    },
    duration(ms){const seconds=Math.max(0,Math.floor((ms||0)/1000));return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');}
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>ADSTheme.apply());
