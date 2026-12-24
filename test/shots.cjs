// node test/shots.cjs <outdir> <part a|b|c>   renders key moments off-line at fixed time steps
const {chromium}=require('playwright');const [,,out,part]=process.argv;
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:960,height:600}});
p.on('console',m=>['error','warning'].includes(m.type())&&!/GPU stall/.test(m.text())&&console.log(m.text().slice(0,600)));p.on('pageerror',e=>console.log('PE',e.message,e.stack?.slice(0,400)));
await p.goto('file://'+require('path').resolve(__dirname,'../docs/index.html'));
await p.evaluate(()=>{const t=__tube;t.stop();window.T=performance.now();const real=t.renderer.render;window.adv=(s,f)=>{const n=Math.round(s*30);t.renderer.render=()=>{};for(let i=0;i<n;i++){f&&f(t.s);T+=33.3;t.frame(T)}t.renderer.render=real};window.show=()=>{T+=1;t.frame(T)};
 window.pl=s=>{const S=s.sim;if(!S||S.phase!='ride')return;const left=S.sectionT-S.rideT,c=(S.D-(left<3.2?-2:4))*.45+(S.curlV-S.vd)*.9;t.keys.KeyW=c>.25;t.keys.KeyS=c<-.25;t.keys.KeyD=S.L<.38;t.keys.KeyA=S.L>.55};
 window.info=()=>{const S=t.s.sim;return JSON.stringify(S?{ph:S.phase,D:+S.D.toFixed(1),L:+S.L.toFixed(2),u:+S.u.toFixed(1),lift:+S.lift.toFixed(1),head:S.headIn,tube:S.tubeT,log:S.log,res:S.result?.kind}:t.s.state)}});
const shot=async n=>{await p.evaluate(()=>show());await p.screenshot({path:out+'/'+n+'.png'});console.log(n,await p.evaluate(()=>info()))};
if(part=='a'){await p.evaluate(()=>adv(5));await shot('a1attract');await p.click('#flat');await p.evaluate(()=>adv(.3));await shot('a2menu')}
else{await p.click('#flat');
if(part=='b'){await p.evaluate(()=>{const t=__tube;t.press('mode:full');t.press('go');adv(5.2);t.keys.KeyQ=true;while(t.s.sim.lift>3)adv(.1)});await shot('b1back');
await p.evaluate(()=>{const t=__tube;t.keys.KeyQ=false;let k=0;const f=s=>{if(s.sim?.phase=='wait'&&k++%15==0)t.tapStroke()};adv(1.4,f)});await shot('b2paddle');
await p.evaluate(()=>{const t=__tube;let k=0;const f=s=>{if(s.sim?.phase=='wait'&&k++%15==0)t.tapStroke()};while(t.s.sim.phase=='wait'&&!t.s.sim.result)adv(.1,f);adv(.4)});await shot('b3caught');
await p.evaluate(()=>{__tube.pop();adv(.9)});await shot('b4drop')}
else{await p.evaluate(()=>{const t=__tube;t.press('mode:tube');t.press('go');adv(5.2);adv(4,pl)});await shot('c1tube');
await p.evaluate(()=>{__tube.look.yaw=2.6;adv(.8,pl)});await shot('c2back');await p.evaluate(()=>{__tube.look.yaw=-1.1;adv(.8,pl)});await shot('c3wall');
await p.evaluate(()=>{__tube.look.yaw=0;const t=__tube;while(t.s.sim&&!t.s.sim.result)adv(.1,pl);adv(.25)});await shot('c4out');await p.evaluate(()=>adv(3));await shot('c5result')}}
await b.close()})()
