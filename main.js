/* Platform-neutral dashboard bootstrap. */
if(window.self===window.top)UI.inject();
if(!ADSPlatform.current().legacy)setInterval(()=>State.get(memory=>{if(memory[KEYS.IS_SCRAPING]&&memory[KEYS.IS_SCRAPING_RUNNING])Scraper.run(memory);}),2000);
