import {Sim} from '../src/sim.js';
// pilots: hands-off, and one that manages depth/line with human-ish limits
export function pilot(s,skill){const lift=s.lift;const i={power:lift<=2.8&&s.phase=='wait'?.95:s.phase=='caught'&&!skill?0:.0,popup:s.phase=='caught'&&s.t-s.log.caughtT>.7,headU:.3,headY:1.15};
 if(s.phase=='ride'&&skill){const left=s.sectionT-s.rideT,want=left<3.2?-2:4;const e=s.D-want,rel=s.curlV-s.vd;
  const c=e*.45+rel*.9; i.fwd=Math.max(-1,Math.min(1,c)); i.drag=c<-.3?Math.min(.8,-c*.6):0; i.lean=Math.max(-1,Math.min(1,(.45-s.L)*5));}
 return i;}
if(process.argv[1].endsWith('ride.mjs'))for(const mode of['tube','full'])for(const size of ['small','medium','large'])for(const coach of[true,false])for(const sk of[0,1]){const r=[];
for(let seed=0;seed<6;seed++){const s=new Sim({mode,size,coach,seed});while(!s.result&&s.t<60)s.step(1/60,pilot(s,sk));r.push(s.result.kind+' '+s.tubeT.toFixed(1)+'/'+s.maxDepth.toFixed(0))}
console.log(mode,size,coach?'coach':'expert',sk?'skilled':'idle',r.join(' | '))}
