const ADSPlatform={
    adapter:null,
    register(adapter){if(this.adapter)throw new Error('重复的平台适配器');this.adapter=adapter;},
    current(){if(!this.adapter)throw new Error('当前页面尚未注册适配器');return this.adapter;}
};
