// Whole session in an emulated headset: pinch and pull to paddle, hold both pinches to stand, tilt the head to steer, reach to stall.
const {chromium}=require('playwright');const path=require('path');const [,,out,posture='seated',mode='full',side='right',surface='textured']=process.argv;
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:640,height:480}});
p.on('console',m=>m.type()=='error'&&console.log(m.text().slice(0,500)));p.on('pageerror',e=>console.log('PE',e.message,e.stack?.slice(0,300)));
await p.addInitScript({path:path.resolve(__dirname,'../node_modules/iwer/build/iwer.js')});
await p.addInitScript(()=>{const d=new IWER.XRDevice(IWER.metaQuest3,{stereoEnabled:false});d.installRuntime({forceInstall:true});d.primaryInputMode='hand';window.dev=d;});
await p.goto('file://'+path.resolve(__dirname,'../docs/index.html'));await p.waitForSelector('#xr:not([hidden])',{timeout:8000});
await p.evaluate(({posture,mode,side,surface})=>{localStorage.clear();const t=__tube,y0={lying:.4,seated:1.2,standing:1.65}[posture];window.y0=y0;dev.position.set(.3,y0,.2);
 t.press('surface:'+surface);Object.assign(t.s.opt,{mode,side});const real=t.renderer.render.bind(t.renderer);window.N=0;t.renderer.render=(a,b)=>{if(++N%window.SKIP==0)real(a,b)};window.SKIP=30;
 dev.hands.left.position.set(.1,y0-.35,-.2);dev.hands.right.position.set(.5,y0-.35,-.2);},{posture,mode,side,surface});
await p.click('#xr');await p.waitForFunction(()=>__tube.s.state=='menu',{timeout:15000});
console.log('menu; hands',await p.evaluate(()=>JSON.stringify([__tube.s.hands.left.ok,__tube.s.hands.right.ok])));
// aim right hand's ray at Paddle out and pinch
await p.evaluate(()=>new Promise(r=>{const t=__tube.s;const m=t.panel.mesh;m.updateWorldMatrix(true,false);const h=t.panel.hits.find(h=>h.id=='go');const v=m.localToWorld(new m.position.constructor(((h.x+h.w/2)/1200-.5)*1.55,(.5-(h.y+h.h/2)/840)*1.085,0));t.rig.worldToLocal(v);
 const H=dev.hands.right;const o=H.position;const dir=v.clone().set(v.x-o.x,v.y-o.y,v.z-o.z).normalize();const q=t.rig.quaternion.clone().setFromUnitVectors(v.clone().set(0,0,-1),dir);H.quaternion.set(q.x,q.y,q.z,q.w);setTimeout(()=>{H.updatePinchValue(1);setTimeout(()=>{H.updatePinchValue(0);r()},250)},300)}));
await p.waitForFunction(()=>__tube.s.state=='ready',{timeout:4000});console.log('pinch on Paddle out works');
const snap=async n=>{await p.evaluate(()=>{SKIP=1});await p.waitForTimeout(350);await p.screenshot({path:`${out}/x_${posture}_${side}_${n}.png`});await p.evaluate(()=>{SKIP=30})};
await p.evaluate(({posture})=>{const L=dev.hands.left,R=dev.hands.right;[L,R].forEach(h=>h.quaternion.set(0,0,0,1));const D=dev;window.hist=[];let k=0;
 setInterval(()=>{const t=__tube.s,s=t.sim,T=performance.now()/1000;if(!s||t.state!='surf')return;
  if(s.phase=='wait'){const go=s.lift<3.2;[[L,.1,0],[R,.5,.5]].forEach(([h,x,ph])=>{const c=go?((T*.9+ph)%1):0;const pull=c<.55?c/.55:1-(c-.55)/.45;h.position.set(x,y0-(c<.55?.4:.22),-.45+pull*.6);h.updatePinchValue(go&&c<.55?1:0)});hist.push(+t.power.toFixed(2))}
  else if(s.phase=='caught'){[[L,.1],[R,.5]].forEach(([h,x])=>{h.position.set(x,y0-.3,-.1);if(s.t-s.log.caughtT<.5)h.updatePinchValue(0)});if(s.t-s.log.caughtT>.6&&!window.popAt)window.popAt=1;if(s.t-s.log.caughtT>.6){if(posture=='lying')D.position.set(.3,1.35,.3);else{L.updatePinchValue(1);R.updatePinchValue(1)}}}
  else if(s.phase=='ride'){L.updatePinchValue(0);R.updatePinchValue(0);const hy=posture=='lying'?1.35:posture=='standing'?1.3:y0;const left=s.sectionT-s.rideT,c=(s.D-(left<3.2?-2:4))*.45+(s.curlV-s.vd)*.9,sg=t.opt.side=='right'?1:-1;
   if(s.rideT>1.6){const f=Math.max(-1,Math.min(1,c)),l=Math.max(-1,Math.min(1,(.45-s.L)*5));D.position.set(.3,hy,t.neutral.z-Math.max(0,f)*.2);const ro=-sg*l*.34;D.quaternion.set(0,0,Math.sin(ro/2),Math.cos(ro/2));
    const H=sg>0?R:L;const reach=c<-.3?.62:.25;H.position.set(t.neutral.x+sg*reach,hy-.35,.1)}else D.position.set(.3,hy,.3)}
 },15)},{posture});
const wait=f=>p.waitForFunction(f,null,{timeout:32000,polling:50});
await wait(()=>__tube.s.state=='surf');if(mode!='tube'){await wait(()=>__tube.s.sim?.lift<2);await snap('paddle');await p.evaluate(()=>{const q=Math.PI*.47;dev.quaternion.set(-.2*Math.cos(q),Math.sin(q),-.2*Math.sin(q),Math.cos(q))});await snap('legs');await p.evaluate(()=>dev.quaternion.set(0,0,0,1));await wait(()=>__tube.s.sim?.phase!='wait');console.log(await p.evaluate(()=>JSON.stringify([__tube.s.stance,__tube.s.sim.phase,__tube.s.sim.log,'peak power',Math.max(...hist)])))}
await wait(()=>__tube.s.sim?.phase=='ride'||__tube.s.sim?.result);await wait(()=>__tube.s.sim?.tubeT>1||!__tube.s.sim||__tube.s.sim.result);await snap('tube');
await wait(()=>!__tube.s.sim||__tube.s.sim.result);console.log(await p.evaluate(()=>{const s=__tube.s.sim;return JSON.stringify(s&&{r:s.result.kind,title:s.result.title,tube:s.tubeT,depth:s.maxDepth})}));
await b.close()})().catch(e=>{console.log('FAIL',e.message.slice(0,400));process.exit(1)})
