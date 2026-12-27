'use strict';
// Fulfil the production origin from disk, including local WOFF2. No web server.
// A file: URL has an opaque origin for fonts, unlike Android's WebView.
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const root=resolve(__dirname,'..','app','src','main');
const android=readFileSync(resolve(root,'java/cn/xingjian/local/MainActivity.java'),'utf8');
const origin=android.match(/String ROOT\s*=\s*"([^"]+)"/)[1];
const allowed=new Set([...android.matchAll(/"([a-z][a-z0-9-]*\.(?:png|svg|js|html|css|woff2))"/gi)].map(x=>x[1]));
module.exports=async function useLocalWebView(page,onIssue){
  await page.route('**/*',async route=>{
    const req=route.request(),url=req.url();
    const name=url.startsWith(origin)?url.slice(origin.length):'';
    if(req.method()!=='GET'||!allowed.has(name)){
      onIssue('意外网络或资源请求 '+new URL(url).origin+' '+name.slice(0,48));
      return route.abort('blockedbyclient');
    }
    await route.fulfill({path:resolve(root,'assets',name)});
  });
  await page.goto(origin+'index.html');
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
};
