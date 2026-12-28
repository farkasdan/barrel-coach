// node test/shots.cjs <outdir> <part a|b|c>   renders key moments off-line at fixed time steps
const {chromium}=require('playwright');const [,,out,part]=process.argv;
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:960,height:600}});
p.on('console',m=>['error','warning'].includes(m.type())&&!/GPU stall/.test(m.text())&&console.log(m.text().slice(0,600)));p.on('pageerror',e=>console.log('PE',e.message,e.stack?.slice(0,400)));
await p.goto('file://'+require('path').resolve(__dirname,'../docs/index.html'));
await p.evaluate(()=>{const t=__tube;t.stop();window.T=performance.now();const real=t.renderer.render;window.adv=(s,f)=>{const n=Math.round(s*30);t.renderer.render=()=>{};for(let i=0;i<n;i++){f&&f(t.s);T+=33.3;t.frame(T)}t.renderer.render=real};window.show=()=>{T+=1;t.frame(T)};
 window.pl=s=>{const S=s.sim;if(!S||S.phase!='ride')return;const left=S.sectionT-S.rideT,c=(S.D-(left<3.2?-2:4))*.45+(S.curlV-S.vd)*.9;t.keys.KeyW=c>.25;t.keys.KeyS=c<-.25;t.keys.KeyD=S.L<.38;t.keys.KeyA=S.L>.55};
 window.info=()=>{const S=t.s.sim;return JSON.stringify(S?{ph:S.phase,D:+S.D.toFixed(1),L:+S.L.toFixed(2),u:+S.u.toFixed(1),lift:+S.lift.toFixed(1),head:S.headIn,tube:S.tubeT,log:S.log,res:S.result?.kind}:t.s.state)}});
const shot=async n=>{await p.evaluate(()=>show());await p.screenshot({path:out+'/'+n+'.png'});console.log(n,await p.evaluate(()=>info()))};
const surf=process.argv[4];if(surf)await p.evaluate(k=>__tube.press('surface:'+k),surf);
if(part=='a'){await p.evaluate(()=>adv(5));await shot('a1attract');await p.click('#flat');await p.evaluate(()=>adv(.3));await shot('a2menu')}
else{await p.click('#flat');
if(part=='b'){await p.evaluate(()=>{const t=__tube;t.press('mode:full');t.press('go');while(t.s.state!='surf')adv(.1);t.keys.KeyQ=true;while(t.s.sim.lift>3)adv(.1)});await shot('b1back');
await p.evaluate(()=>{const t=__tube;t.keys.KeyQ=false;let k=0;const f=s=>{if(s.sim?.phase=='wait'&&k++%15==0)t.tapStroke()};adv(1.4,f)});await shot('b2paddle');
await p.evaluate(()=>{const t=__tube;let k=0;const f=s=>{if(s.sim?.phase=='wait'&&k++%15==0)t.tapStroke()};while(t.s.sim.phase=='wait'&&!t.s.sim.result)adv(.1,f);adv(.4)});await shot('b3caught');
await p.evaluate(()=>{__tube.pop();adv(.9)});await shot('b4drop')}
else if(part=='d'){await p.evaluate(()=>{const t=__tube;t.s.panel.mesh.visible=false;t.look.yaw=.45;t.look.pitch=.05;const w=t.s.wild;w.reset();adv(1.2);w.leap(t.s.rig.position,null);adv(.62)});await shot('d1dolphin');await p.evaluate(()=>{const t=__tube,c=t.camera;const d=t.s.wild.dolphins.find(d=>d.m.visible);c.fov=16;c.updateProjectionMatrix();if(d){const v=d.m.position.clone();const e=c.getWorldPosition(v.clone());t.look.yaw=Math.atan2(-(v.x-e.x),-(v.z-e.z));t.look.pitch=Math.atan2(v.y-e.y,Math.hypot(v.x-e.x,v.z-e.z));for(let i=0;i<40;i++){T+=1;const r=t.renderer.render;t.renderer.render=()=>{};t.frame(T);t.renderer.render=r}}});await shot('d4close');await p.evaluate(()=>{__tube.camera.fov=78;__tube.camera.updateProjectionMatrix()});
await p.evaluate(()=>{const t=__tube,w=t.s.wild,r=t.s.rig.position;w.flock={x:r.x-4,z:r.z-11,y:5,vx:-1,vz:-1};t.look.yaw=.2;t.look.pitch=.38;adv(.6)});await shot('d2pelican');await p.evaluate(()=>{const t=__tube,c=t.camera;t.s.wild.flock={x:t.s.rig.position.x-5,z:t.s.rig.position.z-7,y:2.6,vx:-1,vz:-.4};c.fov=30;c.updateProjectionMatrix();t.look.yaw=.62;t.look.pitch=.17;adv(.9)});await shot('d5birds');await p.evaluate(()=>{__tube.camera.fov=78;__tube.camera.updateProjectionMatrix()});
await p.evaluate(()=>{const t=__tube;t.press('mode:tube');t.press('go');while(t.s.state!='surf')adv(.2);adv(4,pl);t.look.pitch=-.95;adv(.5,pl)});await shot('d3board')}
else{await p.evaluate(()=>{const t=__tube;t.press('mode:tube');t.press('go');while(t.s.state!='surf')adv(.1);adv(4,pl)});await shot('c1tube');
await p.evaluate(()=>{__tube.look.yaw=2.6;adv(.8,pl)});await shot('c2back');await p.evaluate(()=>{__tube.look.yaw=-1.1;adv(.8,pl)});await shot('c3wall');
await p.evaluate(()=>{__tube.look.yaw=0;const t=__tube;while(t.s.sim&&!t.s.sim.result)adv(.1,pl);adv(.25)});await shot('c4out');await p.evaluate(()=>adv(3));await shot('c5result')}}
await b.close()})()
