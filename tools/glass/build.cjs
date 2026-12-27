'use strict';
// This build runs only when upgrading the UI. No Node, package registry or CDN
// is used at install time, at runtime or by the Android Gradle build.
const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');
process.chdir(__dirname);
const out=path.resolve('../../app/src/main/assets');
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const emit=(name,data)=>fs.writeFileSync(path.join(out,name),data.trimEnd()+'\n');
const lucide=require('./lucide.cjs');
const mono=s=>s.replace(/#(?:3291ff|0055b3|7ac0ff)\b/gi,'#000000').replace("let paint = 'blue'","let paint = '#000000'");
const layer=mono(read('vendor/glass-layer.tsx'));
const action=mono(read('vendor/glass-action-button.tsx'));
const constant=(input,name)=>{
  const from=input.indexOf('const '+name+' = `');
  if(from<0)throw Error('Kit constant missing: '+name);
  const start=input.indexOf('`',from)+1;
  return input.slice(start,input.indexOf('`',start));
};
const css=constant(layer,'GLASS_CSS').replace('${TEMPO_CSS}',constant(read('vendor/engine.ts'),'TEMPO_CSS'));
// Tailwind 4 utilities used by the actual controls only, not Preflight. The
// surrounding Android app keeps its own forms, type scale and cascade.
async function styles(){
  const tw=require('tailwindcss');
  const compiler=await tw.compile('@layer theme,utilities; @layer theme{'+read('node_modules/tailwindcss/theme.css')+'}\n@layer utilities { @tailwind utilities; }');
  const controls=['button','action-button','tabs','badge','input','tab-bar','layer','lens'];
  const tokens=controls.flatMap(x=>mono(read('vendor/glass-'+x+'.tsx')).replace(/#A12D39|#FFA3AC|#CE2C3C|#FF5C6C/gi,'#000000').replace(/^\s*\/\/.*$/gm,'')
    .split(/[\s"'\x60]+/).filter(x=>!x.includes('dark:')&&!/^(?:filter|scale|rotate|text|shadow|transform|hidden:|font|size|container|select|grow|shrink|table|static|resize|underline|block|absolute:|inset|contents|transition|outline|grid|border-.*-500)$/.test(x)));
  const utilities=compiler.build([...new Set(tokens)].sort());
  emit('glass-base.css','/* Liquid Glass UI · Tailwind · see glass-notices.txt */\n'+utilities+'\n'+css+'\n'+constant(action,'LETTERS_CSS'));
}
styles().catch(e=>{console.error(String(e));process.exitCode=1});
const useExternal={
  name:'webview-strict-csp',
  setup(build){
    // The upstream injector is unnecessary in our local, script-src self
    // WebView. Emit the very same kit CSS as a local asset instead.
    // Avoid a software rasterizer (including old WebViews) stalling touch
    // dispatch. Use the kit's motion with our CSS fallback on those devices.
    build.onLoad({filter:/engine\.ts$/},()=>{
      const src=read('vendor/engine.ts');
      const contents=src.replace("getContext('webgl2', { alpha:", "getContext('webgl2', { failIfMajorPerformanceCaveat:true, alpha:");
      if(contents===src)throw Error('Check kit GPU context options');
      return {contents,loader:'ts'};
    });
    // The copy receipt stays on the same screen. Keep the stock no-sweep
    // path, and don't ship a full-page, multicolour publishing shader.
    build.onLoad({filter:/glass-action-button\.tsx$/},()=>{
      const contents=action
        .replace(/    const turn = sweep === true[\s\S]+?else work\.then\(change, fail\)/,'    work.then(land, fail)')
        .replace(/<style href="liquid-glass-letters"[\s\S]+?<\/style>/,'')
        .replace(/const Arrow = [\s\S]+?\nexport function GlassActionButton/,`const Arrow = ()=><svg {...svg} data-lucide="arrow-right" strokeWidth="2"><path d="${lucide.paths.arrow}" /></svg>
const Spinner = ()=><svg {...svg} data-lucide="loader-circle" strokeWidth="2" data-glass-spin=""><path d="${lucide.paths.spin}" /></svg>
const Check = ()=><svg {...svg} data-lucide="check" strokeWidth="2"><path data-glass-draw="" d="${lucide.paths.check}" /></svg>
export function GlassActionButton`);
      if(contents.includes('const turn = sweep')||contents.includes('<style href'))throw Error('Check action control');
      return {contents,loader:'tsx'};
    });
    build.onLoad({filter:/glass-(button|tabs|badge|tab-bar|input)\.tsx$/},args=>{
      let contents=mono(read(args.path));
      if(args.path.endsWith('glass-input.tsx')){
        contents=contents.replace(/#A12D39|#FFA3AC|#CE2C3C|#FF5C6C/gi,'#000000')
          .replace('d="M7 7l10 10M17 7 7 17"',`d="${lucide.paths.x}"`);
      }
      // The Android bar is hidden while a detail screen is open. Ignore
      // the outgoing refraction frame once its layout height has gone to 0.
      if(args.path.endsWith('glass-tab-bar.tsx')){
        contents=contents.replace('if (up < 1) {','if (up < 1 && lens.w > 0 && h > 0) {');
      }
      return {contents,loader:'tsx'};
    });
    build.onLoad({filter:/glass-layer\.tsx$/},()=>{
      const contents=layer.replace(/export function GlassStyles\(\) \{[\s\S]+?\n\}/,'export function GlassStyles() {return null}');
      if(contents===layer)throw Error('Check kit style injector');
      return {contents,loader:'tsx'};
    });
  }
};
const notices=['Liquid Glass UI · https://liquidglass.onemorethink.dev/docs',
  'Android 适配：WebGL2 请求硬件加速，组件样式改由本机样式表加载；浅色模式；复制操作关闭全页扫光。使用 Lucide 官方 SVG、字体及交互回退。',read('vendor/LICENSE'),
  read('vendor/glass-tab-bar-motion.ts').split('\nimport ')[0].replace(/^\/\/\s{0,3}/gm,'')];
for(const name of ['react','react-dom','scheduler','@ui-sdk/core','@ui-sdk/react','tailwindcss','lucide-static']){
 const d='node_modules/'+name+'/';
 notices.push(name+' '+JSON.parse(read(d+'package.json')).version,read(d+'LICENSE'));
 if(fs.existsSync(d+'NOTICE'))notices.push(read(d+'NOTICE'));
}
emit('glass-notices.txt',notices.join('\n\n'));
esbuild.build({
  entryPoints:['adapter.tsx'],bundle:true,jsx:'automatic',format:'iife',globalName:'JourneyGlass',
  target:['chrome88'],plugins:[useExternal],charset:'utf8',minify:true,
  define:{'process.env.NODE_ENV':'"production"'},legalComments:'inline',
  banner:{js:'/*! 行笺 · Liquid Glass UI · React · UI SDK. License texts in glass-notices.txt. */'},
  outfile:path.join(out,'glass-kit.js'),logLevel:'info'
}).catch(()=>process.exitCode=1);
