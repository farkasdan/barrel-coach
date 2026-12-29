// node test/hands.cjs <outdir>   close look at the tracked hands: open, pinched, and at the water
const {chromium}=require('playwright');const path=require('path');const out=process.argv[2];
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:900,height:700}});p.on('pageerror',e=>console.log('PE',e.message));
await p.addInitScript({path:path.resolve(__dirname,'../node_modules/iwer/build/iwer.js')});
await p.addInitScript(()=>{const d=new IWER.XRDevice(IWER.metaQuest3,{stereoEnabled:false});d.installRuntime({forceInstall:true});d.primaryInputMode='hand';window.dev=d});
await p.goto('file://'+path.resolve(__dirname,'../docs/index.html'));await p.waitForSelector('#xr:not([hidden])');
await p.evaluate(()=>{const t=__tube,r=t.renderer.render.bind(t.renderer);window.N=0;window.SKIP=30;t.renderer.render=(a,c)=>{if(++N%SKIP==0)r(a,c)};dev.position.set(0,1.2,0)});
await p.click('#xr');await p.waitForFunction(()=>__tube.s.state=='menu');
const snap=async n=>{await p.evaluate(()=>{SKIP=1});await p.waitForTimeout(900);await p.screenshot({path:`${out}/${n}.png`});await p.evaluate(()=>{SKIP=30})};
await snap('h0menu');
await p.evaluate(()=>{const t=__tube;t.press('mode:full');t.press('go')});await p.waitForFunction(()=>__tube.s.state=='surf',null,{timeout:40000});
await p.evaluate(()=>{dev.quaternion.set(-.17,0,0,.985);dev.hands.left.position.set(-.13,1.02,-.32);dev.hands.right.position.set(.13,1.02,-.32);dev.hands.left.quaternion.set(.35,0,.1,.93);dev.hands.right.quaternion.set(.35,0,-.1,.93)});await p.waitForTimeout(300);await snap('h1open');
const ok=await p.evaluate(()=>['left','right'].every(s=>{const h=__tube.s.handArt.side[s],v=h.bones[9].position.clone();h.m.updateMatrixWorld(true);h.m.getVertexPosition(500,v);return h.m.visible&&h.bones.every(b=>[...b.position.toArray(),...b.quaternion.toArray()].every(Number.isFinite))&&v.toArray().every(Number.isFinite)}));console.log(ok?'hands ok':'FAIL hands not drawn');if(!ok)process.exitCode=1;
await p.evaluate(()=>{dev.hands.left.updatePinchValue(1);dev.hands.right.updatePinchValue(1)});await p.waitForTimeout(300);await snap('h2pinch');
await b.close()})().catch(e=>{console.log('FAIL',e.message.slice(0,300));process.exit(1)})
