import { showBuildStamp } from '@/shared/build';
showBuildStamp();
// LEGACY TEMPLATE: Unit recognition chart v2 (compass, 2026-12-04).
// Original part drawings for all unit types (mechs, starcraft, Behemoths, vehicles, carriers, humanoids).
// Accepted as the starting graphics template (spec/00 §1.6). Plain JS, not type-checked.
// Soldier-scale parts have been superseded by L5's Soldier recognition chart; port parts into
// src/ as typed modules when a layer starts using them, and keep this app as the visual reference.
{
const PI=Math.PI, MOD='#eaf6ff', COL={player:'#3fe0b0',enemy:'#ff6b57'};
const S={view:'showcase',type:'all',stage:'hq',seed:4242,fac:'player',glow:true,zoom:1};
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
const rng=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const pick=(r,n)=>Math.floor(r()*n);
const ell=(rx,ry,n=18)=>Array.from({length:n},(_,i)=>[rx*Math.cos(i/n*2*PI),ry*Math.sin(i/n*2*PI)]);
const oct=r=>Array.from({length:8},(_,i)=>{const a=PI/8+i*PI/4;return[r*Math.cos(a),r*Math.sin(a)]});
const polys=h=>Array.isArray(h[0][0])?h:[h];
const fl=(c,k=1)=>.7+.3*Math.sin(c.t*17*k+k*7);

function mk(g,scale,col,t){
  const c={g,col,t,lw:1.5/scale,inv:1/scale,dash:null,alpha:1};
  const sty=o=>{g.globalAlpha=c.alpha*(o.dim?.42:1);g.lineWidth=c.lw*(o.w||1);const d=o.dash||c.dash;g.setLineDash(d?d.map(v=>v*c.inv):[]);g.strokeStyle=g.fillStyle=o.mod?MOD:col;g.lineJoin='round';g.lineCap='round'};
  const fs=o=>{if(o.fill){const a=g.globalAlpha;g.globalAlpha=a*o.fill;g.fill();g.globalAlpha=a}g.stroke()};
  c.poly=(p,o={},cl=true)=>{sty(o);g.beginPath();p.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1]));if(cl)g.closePath();fs(cl?o:{...o,fill:0})};
  c.line=(a,b,x,y,o={})=>c.poly([[a,b],[x,y]],o,false);
  c.circ=(x,y,r,o={})=>{sty(o);g.beginPath();g.arc(x,y,r,0,2*PI);fs(o)};
  c.dot=(x,y,r,o={})=>c.circ(x,y,r,{...o,fill:1});
  c.rect=(x,y,w,h,o={})=>c.poly([[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]],o);
  c.arc=(x,y,r,a,b,o={})=>{sty(o);g.beginPath();g.arc(x,y,r,a,b);g.stroke()};
  c.push=(x=0,y=0,r=0,sx=1,sy=1)=>{g.save();g.translate(x,y);g.rotate(r);g.scale(sx,sy)};
  c.pop=()=>g.restore();
  return c;
}
function hwAt(h,y){let m=0;for(const p of polys(h))for(let i=0;i<p.length;i++){const[a,b]=p[i],[x2,y2]=p[(i+1)%p.length];if((b-y)*(y2-y)<=0&&b!==y2)m=Math.max(m,Math.abs(a+(x2-a)*(y-b)/(y2-b)))}return m}

const WMODS={inc:'incendiary',emp:'EMP',ap:'armour-piercing'}, BMODS={plated:'plated armour',stealth:'stealth field',shield:'energy shield'};
const DOM={ground:'planet',space:'space',both:'space + planet'};
function wmark(c,[x,y],m,k){const o={mod:1,w:1.1/k};c.push(x,y,0,k,k);
  if(m==='inc'){c.dot(-2,-1.2,.9,o);c.dot(0,-2.3,.9,o);c.dot(2,-1.2,.9,o)}
  else if(m==='emp')c.poly([[-3,-.6],[-1,-3.4],[1,-.6],[3,-3.4]],o,false);
  else c.poly([[-2.6,-.3],[0,-3.4],[2.6,-.3]],o,false);
  c.pop()}
const B=(n,s,hull,post,pre,dom)=>({n,s,hull,dom,d:c=>{pre&&pre(c);for(const h of polys(hull))c.poly(h,{fill:.18});post&&post(c)}});
function body(c,u,b){if(u.bm==='stealth')c.dash=[5,3];b.d(c);c.dash=null;
  if(u.bm==='plated')for(const h of polys(b.hull)){c.push(0,0,0,1.14,1.14);c.poly(h,{w:.6});c.pop()}}
function shield(c,R){const a=.55+.35*Math.sin(c.t*4);c.alpha*=a;c.arc(0,0,R*1.12,-PI/2-1.05,-PI/2+1.05,{w:1.2});c.arc(0,0,R*1.22,-PI/2-.7,-PI/2+.7,{w:.6,dim:1});c.alpha/=a}

/* ---------- humanoid ---------- */
const HB=[
  B('Light trooper',{R:[8,-1],rear:4},ell(9,5),c=>c.circ(0,-.5,3.8,{fill:.35})),
  B('Armoured trooper',{R:[11,-1],rear:5},[[-10,-3],[10,-3],[11,3.5],[-11,3.5]],c=>{c.circ(10,-.5,3.4,{fill:.25});c.circ(-10,-.5,3.4,{fill:.25});c.circ(0,-1,4,{fill:.35});c.line(-2.4,-3.3,2.4,-3.3,{w:1.2})}),
  B('Heavy suit',{R:[13,-1],rear:8},[[-8,-7],[8,-7],[13,0],[8,7],[-8,7],[-13,0]],c=>{c.rect(0,-2,7,7,{fill:.35});c.line(-2.5,-4.6,2.5,-4.6,{w:1.3})}),
  B('Synth',{R:[10,-1],rear:6},[[0,-6],[10,-2],[9,4],[0,6],[-9,4],[-10,-2]],c=>{c.circ(0,-1,3.2,{fill:.2});c.dot(0,-3,.9)}),
];
const HI=[
  {n:'Rifle',w:1,d:c=>{c.rect(0,-6,2.4,14,{fill:.35});c.rect(1.7,-3.5,1.4,3);c.line(0,-13,0,-16.5,{w:1.1});return[0,-16.5]}},
  {n:'SMG',w:1,d:c=>{c.rect(0,-3,2.8,8,{fill:.35});c.line(0,-7,0,-9.5);return[0,-9.5]}},
  {n:'Shotgun',w:1,d:c=>{c.rect(0,-2,3.6,5,{fill:.35});c.line(-.9,-4,-.9,-14);c.line(.9,-4,.9,-14);return[0,-14]}},
  {n:'Grenade launcher',w:1,d:c=>{c.rect(0,-5,4.6,11,{fill:.2});c.circ(0,-3,2.4);c.line(0,-10.5,0,-12.5,{w:2});return[0,-12.5]}},
  {n:'Combat blade',w:1,d:c=>{c.poly([[-1,0],[1,0],[.7,-14],[0,-17],[-.7,-14]],{fill:.35});return[0,-17]}},
  {n:'Breaching drill',w:1,d:c=>{c.rect(0,-1.5,4,5,{fill:.25});c.poly([[-2,-4],[2,-4],[0,-11]],{fill:.35});return[0,-11]}},
  {n:'Riot shield',d:c=>{c.arc(-2,4,11,-PI/2-.75,-PI/2+.75,{w:2.4});return null}},
  {n:'Medkit',d:c=>{c.rect(0,-3,6,5,{fill:.2});c.line(-1.6,-3,1.6,-3);c.line(0,-4.6,0,-1.4);return null}},
  {n:'Scanner',d:c=>{c.rect(0,-2,3,4,{fill:.35});c.arc(0,-3,4,-PI/2-.6,-PI/2+.6,{w:.8});c.arc(0,-3,7,-PI/2-.5,-PI/2+.5,{w:.6,dim:1});return null}},
];
const HR=[
  {n:'Jetpack',d:(c,y)=>{for(const k of[1,-1]){c.rect(k*3.4,y+2.5,3.6,7,{fill:.3});c.line(k*3.4,y+6.5,k*3.4,y+6.5+5*fl(c,k+2),{dim:1,w:1.3})}}},
  {n:'Exoskeleton frame',d:(c,y)=>{for(const k of[1,-1]){c.poly([[k*7,-6],[k*13,-2],[k*12,y+3],[k*7,y+9]],{w:.9},false);c.dot(k*13,-2,1.1);c.dot(k*12,y+3,1.1)}c.line(0,-4,0,y+5,{w:.9});c.line(-3,y+1,3,y+1,{w:.8})}},
  {n:'Comms pack',d:(c,y)=>{c.rect(0,y+2.5,7,5,{fill:.3});c.line(2.5,y+1,6.5,y+12,{w:.8});c.dot(6.5,y+12,1.1)}},
  {n:'Ammo pack',d:(c,y)=>{c.rect(0,y+2.5,8,5,{fill:.3});c.line(-1.3,y+.5,-1.3,y+4.5,{w:.6});c.line(1.3,y+.5,1.3,y+4.5,{w:.6})}},
  {n:'Drone dock',d:(c,y)=>{c.rect(0,y+2,6,3.2,{fill:.3});const by=y+11+Math.sin(c.t*3);c.circ(0,by,2.2,{fill:.3});for(const[a,b]of[[-3,-3],[3,-3],[-3,3],[3,3]])c.circ(a,by+b,1.2,{w:.6})}},
];
function harm(c,[sx,sy],it,m,side){c.push(0,0,0,side,1);c.line(sx,sy,sx-1.5,sy-7,{w:1.4});c.push(sx-1.5,sy-7);const tp=it.d(c);if(m&&tp)wmark(c,tp,m,.95);c.pop();c.pop()}
function dHum(c,u){const b=HB[u.p.body];HR[u.p.rear].d(c,b.s.rear);body(c,u,b);harm(c,b.s.R,HI[u.p.R],u.wm.R,1);harm(c,b.s.R,HI[u.p.L],u.wm.L,-1);if(u.bm==='shield')shield(c,17)}

/* ---------- mech ---------- */
const feet=(x,y,w,h)=>c=>{for(const k of[1,-1]){c.rect(k*x,y,w,h,{fill:.12,dim:1});const ty=y-h/2;c.poly([[k*x-w/2,ty],[k*x,ty-4],[k*x+w/2,ty]],{dim:1},false)}};
const MB=[
  B('Walker torso',{head:[0,-6],R:[18,-2]},[[-15,-10],[15,-10],[17,0],[15,12],[-15,12],[-17,0]],c=>{c.line(-8,4,8,4,{w:.7});c.line(-8,7,8,7,{w:.7})},feet(9,-2,8,30),'ground'),
  B('Space frame',{head:[0,-8],R:[19,-3]},[[-12,-14],[12,-14],[18,0],[12,12],[-12,12],[-18,0]],c=>{for(const k of[1,-1])c.line(k*18,-6,k*23,-6,{w:.7,dim:1})},c=>{for(const k of[1,-1]){c.poly([[k*7,11],[k*13,11],[k*15,19],[k*5,19]],{fill:.25});c.line(k*10,19,k*10,19+8*fl(c,k+3),{dim:1,w:1.6})}},'space'),
  B('Hybrid frame',{head:[0,-6],R:[17,-3]},[[-14,-11],[14,-11],[16,10],[-16,10]],null,c=>{feet(9,-3,7,26)(c);for(const k of[1,-1]){c.circ(k*6,13,3.5,{fill:.3});c.line(k*6,16.5,k*6,16.5+6*fl(c,k+5),{dim:1,w:1.4})}},'both'),
  B('Heavy frame',{head:[0,-9],R:[22,-2]},oct(20),c=>c.line(-10,8,10,8,{w:.7}),c=>{feet(11,-4,10,34)(c);for(const k of[1,-1]){c.rect(k*8,21,7,6,{fill:.3});c.line(k*8,24,k*8,24+7*fl(c,k+7),{dim:1,w:1.6})}},'both'),
];
const MH=[
  {n:'Visor head',d:c=>{c.rect(0,0,12,9,{fill:.3});c.line(-4.5,-2.5,4.5,-2.5,{w:1.6})}},
  {n:'Mono-eye',d:c=>{c.circ(0,0,6,{fill:.25});c.line(-4,-3,4,-3,{dim:1});c.dot(2.5*Math.sin(c.t*1.5),-3,1.5)}},
  {n:'Antenna crown',d:c=>{c.rect(0,0,9,8,{fill:.3});c.line(-3,-3,-8,-12,{w:.9});c.line(3,-3,8,-12,{w:.9});c.dot(-8,-12,1.1);c.dot(8,-12,1.1)}},
  {n:'Sensor dome',d:c=>{c.circ(0,0,7,{fill:.2});c.circ(0,0,2.5);const a=c.t*2;c.line(0,0,Math.cos(a)*7,Math.sin(a)*7,{w:.8})}},
  {n:'Command fin',d:c=>{c.poly([[0,-6],[5,-2],[4,4],[-4,4],[-5,-2]],{fill:.3});c.poly([[-10,-11],[0,-4],[10,-11]],{w:1.3},false)}},
];
const fa=c=>c.rect(0,-1,7,13,{fill:.25});
const MA=[
  {n:'Autocannon',w:1,d:c=>{c.rect(0,-6,8,20,{fill:.25});c.rect(0,-20,3.6,10,{fill:.45});c.line(-2.6,-25,2.6,-25,{w:1.4});return[0,-26]}},
  {n:'Beam rifle',w:1,d:c=>{fa(c);c.line(0,-7,0,-36,{w:1.2});c.line(-2.6,-17,2.6,-17);c.line(-2.6,-25,2.6,-25);c.dot(0,-37,1.6);return[0,-38]}},
  {n:'Missile pod',w:1,d:c=>{fa(c);c.rect(3,-11,13,13,{fill:.2});for(const x of[-.5,6.5])for(const y of[-14,-8])c.circ(x,y,2);return[3,-18]}},
  {n:'Gatling',w:1,d:c=>{fa(c);for(const x of[-2.2,0,2.2])c.line(x,-7,x,-27,{w:.9});c.rect(0,-19,6,2.4,{fill:.4});return[0,-28]}},
  {n:'Flamer',w:1,d:c=>{fa(c);c.circ(5.5,2,3.4,{fill:.3});c.poly([[-2,-7],[2,-7],[3.6,-18],[-3.6,-18]],{fill:.3});return[0,-19]}},
  {n:'Heat blade',w:1,d:c=>{fa(c);c.poly([[-2,-7],[2,-7],[1.6,-34],[0,-41],[-1.3,-34]],{fill:.3});return[0,-41]}},
  {n:'Drill',w:1,d:c=>{fa(c);c.poly([[-4.5,-7],[4.5,-7],[0,-25]],{fill:.3});c.line(-3.2,-11,3.2,-13,{w:.7});c.line(-2,-16,2,-18,{w:.7});return[0,-25]}},
  {n:'Tower shield',d:c=>{fa(c);c.poly([[-6,-22],[6,-24],[10,-14],[10,4],[4,8],[-6,4]],{fill:.22,w:1.5});c.line(2,-18,6,2,{w:.6,dim:1});return null}},
];
function marm(c,[sx,sy],it,m,side){c.push(0,0,0,side,1);c.circ(sx,sy,5,{fill:.3});c.push(sx+3,sy);const tp=it.d(c);if(m&&tp)wmark(c,tp,m,1);c.pop();c.pop()}
function dMech(c,u){const b=MB[u.p.body];body(c,u,b);c.push(...b.s.head);MH[u.p.head].d(c);c.pop();marm(c,b.s.R,MA[u.p.R],u.wm.R,1);marm(c,b.s.R,MA[u.p.L],u.wm.L,-1);if(u.bm==='shield')shield(c,42)}

/* ---------- starcraft ---------- */
const SB=[
  B('Dart fighter',{nose:-22,wing:[14,8],rear:13},[[0,-22],[4,-10],[16,7],[16,11],[4,10],[0,13],[-4,10],[-16,11],[-16,7],[-4,-10]],c=>c.circ(0,-7,2,{fill:.4})),
  B('Delta interceptor',{nose:-24,wing:[12,8],rear:9},[[0,-24],[18,13],[0,9],[-18,13]],c=>{c.line(0,-14,0,6,{dim:1});c.circ(0,-9,1.8,{fill:.4})}),
  B('Heavy gunship',{nose:-17,wing:[16,3],rear:16},[[-6,-17],[6,-17],[7,16],[-7,16]],c=>{c.rect(11,4,9,11,{fill:.18});c.rect(-11,4,9,11,{fill:.18});c.rect(0,-10,6,5,{fill:.4})}),
  B('Fork frame',{nose:-20,wing:[18,-1],rear:14},[[0,-20],[4,-12],[4,14],[-4,14],[-4,-12]],c=>{for(const k of[1,-1]){c.line(k*4,-2,k*18,-1,{w:1.3});c.line(k*4,10,k*18,12,{w:1.3});c.line(k*18,-4,k*18,14,{w:1.1})}c.circ(0,-8,1.8,{fill:.4})}),
];
const SBo=[
  {n:'Main thruster',d:(c,y)=>{c.poly([[-3.5,y],[3.5,y],[4.5,y+5],[-4.5,y+5]],{fill:.35});c.line(0,y+5,0,y+5+9*fl(c),{w:1.8,dim:1})}},
  {n:'Twin thrusters',d:(c,y)=>{for(const k of[1,-1]){c.poly([[k*2,y],[k*6,y],[k*6.5,y+4],[k*1.5,y+4]],{fill:.35});c.line(k*4,y+4,k*4,y+4+7*fl(c,k+2),{w:1.4,dim:1})}}},
  {n:'Thruster cluster',d:(c,y)=>{for(const[x,dy]of[[-6,0],[-2,1.5],[2,1.5],[6,0]]){c.circ(x,y+dy+1.5,1.8,{fill:.4});c.line(x,y+dy+3.5,x,y+dy+3.5+4*fl(c,x+5),{dim:1})}}},
  {n:'Ion ring',d:(c,y)=>{c.circ(0,y+4,4.5,{w:1.2});c.circ(0,y+4,2,{fill:.5+.4*Math.sin(c.t*6)})}},
];
const SW=[
  {n:'Nose cannons',w:1,d:(c,s,m)=>{const y=s.nose;for(const x of[-1.8,1.8])c.line(x,y+6,x,y-6,{w:1.3});m&&wmark(c,[0,y-6],m,.8)}},
  {n:'Wing guns',w:1,d:(c,s,m)=>{const[x,y]=s.wing;for(const k of[1,-1]){c.rect(k*x,y-1,2.6,6,{fill:.4});c.line(k*x,y-4,k*x,y-15,{w:1.1});m&&wmark(c,[k*x,y-15],m,.7)}}},
  {n:'Missile rails',w:1,d:(c,s,m)=>{const[x,y]=s.wing;for(const k of[1,-1])for(const dx of[-3,-6.5]){const mx=k*(x+dx);c.poly([[mx-1,y+3],[mx+1,y+3],[mx+1,y-5],[mx,y-7.5],[mx-1,y-5]],{fill:.5});m&&wmark(c,[mx,y-7.5],m,.5)}}},
  {n:'Torpedo bay',w:1,under:1,d:(c,s,m)=>{const a=s.nose+5,b=s.rear-3;c.poly([[-2.8,b],[2.8,b],[2.8,a+4],[0,a],[-2.8,a+4]],{fill:.35,dim:1});c.line(-5,b,5,b,{dim:1});m&&wmark(c,[0,a],m,.8)}},
  {n:'Beam spine',w:1,d:(c,s,m)=>{const y=s.nose;c.line(0,y+6,0,y-14,{w:1.2});c.circ(0,y-3,2.3);c.dot(0,y-14,1.4);m&&wmark(c,[0,y-15],m,.8)}},
];
function dStar(c,u){const b=SB[u.p.body],w=SW[u.p.W];if(w.under)w.d(c,b.s,u.wm.W);SBo[u.p.boost].d(c,b.s.rear);body(c,u,b);if(!w.under)w.d(c,b.s,u.wm.W);if(u.bm==='shield')shield(c,26)}

/* ---------- behemoth ---------- */
const BB=[
  B('Block hull',{fy:-100,fw:30,ry:104,rw:32,tx:16,sl:[-62,-22,18,58]},[[-30,-100],[30,-100],[36,-90],[36,94],[30,104],[-30,104],[-36,94],[-36,-90]],c=>{for(const y of[-42,-2,38])c.line(-36,y,36,y,{w:.6,dim:1})}),
  B('Spindle hull',{fy:-112,fw:12,ry:104,rw:22,tx:15,sl:[-58,-18,22,62]},[[0,-118],[14,-108],[30,-70],[38,0],[32,80],[22,104],[-22,104],[-32,80],[-38,0],[-30,-70],[-14,-108]],c=>c.line(0,-100,0,96,{w:.6,dim:1})),
  B('Wedge hull',{fy:-108,fw:14,ry:100,rw:44,tx:12,sl:[-50,-10,30,70]},[[-14,-108],[14,-108],[46,100],[-46,100]],c=>{for(const y of[-40,20,60]){const w=14+32*(y+108)/208;c.line(-w,y,w,y,{w:.6,dim:1})}}),
  B('Twin hull',{fy:-98,fw:30,ry:100,rw:34,tx:28,sl:[-60,-20,20,60],twin:1},[[[-40,-98],[-16,-98],[-16,100],[-40,100]],[[16,-98],[40,-98],[40,100],[16,100]]],c=>{c.rect(0,-50,32,9,{fill:.2});c.rect(0,40,32,9,{fill:.2})}),
];
const BF=[
  {n:'Ram prow',d:(c,s)=>{const{fy:y,fw:w}=s;c.poly([[-w,y],[w,y],[0,y-30]],{fill:.22,w:1.4});c.poly([[-w*.5,y-3],[0,y-20],[w*.5,y-3]],{w:.7},false)}},
  {n:'Hangar mouth',d:(c,s)=>{const y=s.fy,W=Math.max(s.fw,16);c.poly([[-W,y+2],[-W,y-14],[W,y-14],[W,y+2]],{fill:.15});c.rect(0,y-8,W*1.1,8,{w:.8});for(let i=-2;i<=2;i++)c.dot(i*W*.25,y-17,1.1,{dim:(Math.floor(c.t*4)+i+9)%3===0?0:1})}},
  {n:'Sensor array',d:(c,s)=>{const y=s.fy,W=Math.max(s.fw,14);c.arc(0,y+6,W*1.1,PI+.6,2*PI-.6,{w:1.4});c.line(0,y-2,0,y-26);c.dot(0,y-26,1.6);for(const k of[1,-1]){c.line(k*W*.4,y-2,k*W*.7,y-18,{w:.8});c.dot(k*W*.7,y-18,1.2)}}},
  {n:'Armoured bow',d:(c,s)=>{const y=s.fy,W=Math.max(s.fw,16);c.poly([[-W-5,y+3],[W+5,y+3],[W,y-12],[-W,y-12]],{fill:.3,w:1.6});c.poly([[-W-1,y],[W+1,y],[W-3,y-9],[-W+3,y-9]],{w:.6})}},
];
const BR=[
  {n:'Triple drive',d:(c,s)=>{const{ry:y,rw:w}=s;for(const x of[-w*.6,0,w*.6]){c.poly([[x-6,y],[x+6,y],[x+8,y+12],[x-8,y+12]],{fill:.3});c.line(x,y+12,x,y+12+16*fl(c,x+40),{w:2.4,dim:1})}}},
  {n:'Engine array',d:(c,s)=>{const{ry:y,rw:w}=s;for(let i=0;i<5;i++){const x=-w*.8+i*w*.4;c.circ(x,y+4,4,{fill:.35});c.line(x,y+8,x,y+8+9*fl(c,i+1),{w:1.4,dim:1})}}},
  {n:'Great drive',d:(c,s)=>{const y=s.ry,W=Math.max(s.rw*.7,14);c.poly([[-W,y],[W,y],[W*1.25,y+20],[-W*1.25,y+20]],{fill:.25,w:1.4});c.line(-W*1.05,y+7,W*1.05,y+7,{w:.7});c.line(-W*1.15,y+14,W*1.15,y+14,{w:.7});c.line(0,y+20,0,y+20+22*fl(c),{w:4,dim:1})}},
  {n:'Vane fins',d:(c,s)=>{const{ry:y,rw:w}=s;for(const k of[1,-1]){c.poly([[k*w*.4,y-8],[k*w*1.25,y+20],[k*w*.7,y+20]],{fill:.25});c.poly([[k*6-4,y],[k*6+4,y],[k*6+5,y+8],[k*6-5,y+8]],{fill:.35});c.line(k*6,y+8,k*6,y+8+10*fl(c,k+3),{w:1.6,dim:1})}}},
];
const xs=s=>s.twin?[-28,28]:[0];
const BT=[
  {n:'Turret batteries',d:(c,s)=>{for(const y of s.sl)for(const k of[1,-1]){const x=k*s.tx;c.circ(x,y,6,{fill:.3});c.line(x-1.6,y-4,x-1.6,y-15,{w:1.1});c.line(x+1.6,y-4,x+1.6,y-15,{w:1.1})}}},
  {n:'Hangar deck',d:(c,s)=>{const a=s.sl[0]-14,b=s.sl[3]+14;for(const x of xs(s)){c.rect(x,(a+b)/2,s.twin?16:28,b-a,{fill:.1,w:.9});c.line(x,a+4,x,b-4,{w:.7,dash:[6,5]});for(let y=a+12;y<b;y+=26)c.poly([[x-5,y+4],[x,y],[x+5,y+4]],{w:.7},false)}}},
  {n:'Shield domes',d:(c,s)=>{for(const y of[s.sl[0],s.sl[3]])for(const x of xs(s)){c.circ(x,y,13,{w:.9,dash:[3,3]});c.circ(x,y,6,{fill:.35})}}},
  {n:'Command tower',d:(c,s)=>{const y=s.twin?-50:s.sl[1];c.rect(0,y,24,18,{fill:.25});c.rect(0,y-3,15,10,{fill:.3});c.rect(0,y-6,6,4,{fill:.5});const a=c.t;c.circ(0,y+22,9,{w:.5,dim:1});c.line(0,y+22,Math.cos(a)*9,y+22+Math.sin(a)*9,{w:.8})}},
  {n:'Point defence grid',d:(c,s)=>{for(const y of s.sl)for(const dy of[-9,9])for(const k of[1,-1]){const x=k*(s.twin?28:s.tx+6);c.circ(x,y+dy,2.2,{fill:.4});c.line(x,y+dy-2,x,y+dy-6,{w:.7})}}},
];
const BBt=[
  {n:'Drop-pod racks',d:(c,s)=>{for(const y of s.sl)for(const dy of[-6,6]){const h=hwAt(s.hull,y+dy);for(const k of[1,-1])c.circ(k*(h+3),y+dy,4,{fill:.3,dim:1})}}},
  {n:'Armour skirts',d:(c,s)=>{for(const y of s.sl){const h=hwAt(s.hull,y);for(const k of[1,-1])c.poly([[k*(h-6),y-16],[k*(h+8),y-9],[k*(h+8),y+11],[k*(h-6),y+16]],{fill:.25,dim:1})}}},
  {n:'Gun sponsons',d:(c,s)=>{for(const y of s.sl){const h=hwAt(s.hull,y);for(const k of[1,-1]){c.arc(k*h,y,9,k>0?-PI/2:PI/2,k>0?PI/2:3*PI/2,{dim:1,w:1.2});c.line(k*(h+5),y-3,k*(h+17),y-10,{dim:1,w:1.3})}}}},
  {n:'Tractor emitters',d:(c,s)=>{for(const y of[s.sl[0],s.sl[3]]){const h=hwAt(s.hull,y);for(const k of[1,-1]){c.line(k*h,y,k*(h+14),y-8,{dim:1});c.circ(k*(h+18),y-10,4,{dim:1,dash:[2,2]})}}}},
];
const BMg=[
  {n:'Spinal cannon',d:(c,s)=>{const a=s.ry-24,b=s.fy-44;c.line(-4,a,-4,b,{w:1.5});c.line(4,a,4,b,{w:1.5});c.circ(0,b,6.5,{w:1.4});c.dot(0,b,2+Math.sin(c.t*5))}},
  {n:'Siege beam',d:(c,s)=>{const y=s.fy+18;c.circ(0,y,12,{w:2,fill:.15});c.circ(0,y,5,{fill:.4});for(const k of[-1,0,1])c.line(k*9,y-8,0,s.fy-48,{w:.8,dim:1});c.dot(0,s.fy-48,2+Math.sin(c.t*5))}},
  {n:'Missile silos',d:(c,s)=>{for(let y=s.sl[3]+18;y<s.ry-6;y+=17)for(const x of s.twin?[-28,28]:[-12,0,12]){c.rect(x,y,8,8,{fill:.15});c.line(x-3,y-3,x+3,y+3,{w:.6});c.line(x+3,y-3,x-3,y+3,{w:.6})}}},
  {n:'Gravity lance',d:(c,s)=>{const y=s.fy;for(const k of[1,-1])c.poly([[k*6,y+4],[k*13,y-8],[k*7,y-48],[k*4,y-44]],{fill:.25});c.arc(0,y-40,9,-PI*.9,-PI*.1,{w:1.1});c.dot(0,y-34,1.8)}},
  {n:'Broadside batteries',d:(c,s)=>{for(let y=s.fy+30;y<s.ry-20;y+=13){const h=hwAt(s.hull,y);for(const k of[1,-1])c.line(k*h,y,k*(h+11),y,{w:1.8})}}},
];
function dBeh(c,u){const b=BB[u.p.body],s={...b.s,hull:b.hull};BBt[u.p.bottom].d(c,s);body(c,u,b);BR[u.p.rear].d(c,s);BF[u.p.front].d(c,s);BT[u.p.top].d(c,s);BMg[u.p.mega].d(c,s);if(u.bm==='shield')shield(c,125)}

/* ---------- vehicles ---------- */
const tracks=(x,len)=>c=>{for(const k of[1,-1]){c.rect(k*x,0,7,len,{fill:.12});for(let y=-len/2+2;y<len/2;y+=4.5)c.line(k*x-3.5,y,k*x+3.5,y,{w:.5,dim:1})}};
const VB=[
  B('Tracked hull',{t:2},[[-11,-18],[11,-18],[11,18],[-11,18]],c=>c.line(-11,-13,11,-13,{w:.7}),tracks(15,42)),
  B('Wheeled 6x6',{t:0},[[-11,-21],[11,-21],[13,-15],[13,20],[-13,20],[-13,-15]],c=>c.line(-9,-16,9,-16,{w:.7}),c=>{for(const k of[1,-1])for(const y of[-12,1,14])c.rect(k*15.5,y,4,9,{fill:.4})}),
  B('Hover sled',{t:0},[[-10,-19],[10,-19],[12,-12],[12,17],[-12,17],[-12,-12]],c=>{for(const k of[1,-1])c.circ(k*7,12,3.5,{w:.8})},c=>c.poly([[-12,-23],[12,-23],[18,-15],[18,16],[12,23],[-12,23],[-18,16],[-18,-15]],{w:.7,dash:[3,3],dim:1})),
  B('Quad walker',{t:0},oct(13),null,c=>{for(const kx of[1,-1])for(const ky of[1,-1]){c.line(kx*8,ky*8,kx*19,ky*19,{w:1.4});c.dot(kx*19,ky*19,2.5)}}),
];
const VW=[
  {n:'Cannon',w:1,d:c=>{c.circ(0,0,8,{fill:.3});c.rect(0,-16,3.2,18,{fill:.45});return[0,-25]}},
  {n:'Twin MG',w:1,d:c=>{c.rect(0,0,10,9,{fill:.3});c.line(-1.7,-4,-1.7,-17);c.line(1.7,-4,1.7,-17);return[0,-17]}},
  {n:'Missile rack',w:1,d:c=>{c.rect(0,0,17,14,{fill:.2});for(const x of[-5.2,0,5.2])for(const y of[-3,3])c.circ(x,y,2);return[0,-7]}},
  {n:'Artillery',w:1,d:c=>{c.rect(0,1,12,12,{fill:.3});c.line(0,-5,0,-36,{w:2.2});c.rect(0,-36,5,3,{fill:.5});return[0,-38]}},
  {n:'Beam projector',w:1,d:c=>{c.circ(0,0,7,{fill:.3});c.rect(0,-11,4,10,{fill:.3});c.line(-3,-17,3,-17);c.line(-3,-20,3,-20);c.dot(0,-23,2);return[0,-24]}},
  {n:'Flak',w:1,d:c=>{c.circ(0,0,8,{fill:.3});for(const x of[-5,-2,2,5])c.line(x,-5,x,Math.abs(x)>3?-13:-16);return[0,-16]}},
  {n:'Mortar',w:1,d:c=>{c.rect(0,0,13,13,{fill:.2});c.circ(0,-1,4.5,{w:1.6});c.circ(0,-1,2,{fill:.6});return[0,-6]}},
];
function dVeh(c,u){const b=VB[u.p.body];body(c,u,b);c.push(0,b.s.t);const tp=VW[u.p.W].d(c);if(u.wm.W&&tp)wmark(c,tp,u.wm.W,1);c.pop();if(u.bm==='shield')shield(c,32)}

const CB=[
  B('Armoured transport',{},[[-13,-23],[13,-23],[13,22],[-13,22]],c=>{c.line(-13,-17,13,-17,{w:.7});for(const x of[-5,5])for(const y of[-8,3])c.rect(x,y,6,6,{w:.7});c.poly([[-9,22],[-9,27],[9,27],[9,22]],{w:.9},false)},tracks(17,46)),
  B('Wheeled carrier 8x8',{},[[-12,-27],[12,-27],[14,-21],[14,26],[-14,26],[-14,-21]],c=>{c.line(-10,-21,10,-21,{w:.7});c.rect(0,6,16,28,{w:.6,dash:[3,2]})},c=>{for(const k of[1,-1])for(const y of[-17,-6,8,19])c.rect(k*16.5,y,4,8,{fill:.4})}),
  B('Hover carrier',{},[[-14,-25],[14,-25],[18,-19],[18,22],[14,27],[-14,27],[-18,22],[-18,-19]],c=>{for(const x of[-9,9])for(const y of[-13,15]){c.circ(x,y,5.5,{w:.8});const a=c.t*8;c.line(x-Math.cos(a)*5,y-Math.sin(a)*5,x+Math.cos(a)*5,y+Math.sin(a)*5,{w:.6})}c.line(-18,1,18,1,{w:.5,dim:1})}),
  B('Crawler hauler',{},[[-10,-30],[10,-30],[11,-14],[-11,-14]],c=>{for(const[y,h]of[[1,24],[27,22]]){c.rect(0,y,22,h,{fill:.15});c.line(-11,y-h/2,11,y+h/2,{w:.5,dim:1});c.line(11,y-h/2,-11,y+h/2,{w:.5,dim:1})}c.line(0,-14,0,-11,{w:1.6});c.line(0,13,0,16,{w:1.6});c.line(-5,-25,5,-25,{w:.8})},c=>{for(const[y,h]of[[-22,16],[1,24],[27,22]])for(const k of[1,-1])c.rect(k*13.5,y,4,h-2,{fill:.15,dim:1})}),
];
function dCar(c,u){body(c,u,CB[u.p.body]);if(u.bm==='shield')shield(c,30)}

const TYPES={
  humanoid:{n:'Humanoid',ext:23,cy:7,slots:{body:HB,R:HI,L:HI,rear:HR},lab:{body:'Body',R:'R arm',L:'L arm',rear:'Rear'},ws:['R','L'],draw:dHum},
  mech:{n:'Mech',ext:47,slots:{body:MB,head:MH,R:MA,L:MA},lab:{body:'Body',head:'Head',R:'R arm',L:'L arm'},ws:['R','L'],draw:dMech},
  star:{n:'Starcraft',ext:31,cy:4,slots:{body:SB,boost:SBo,W:SW},lab:{body:'Body',boost:'Booster',W:'Weapon system'},ws:['W'],draw:dStar},
  behemoth:{n:'Behemoth mothership',ext:160,ew:72,tall:1,cy:6,slots:{body:BB,front:BF,rear:BR,top:BT,bottom:BBt,mega:BMg},lab:{body:'Body',front:'Front',rear:'Rear',top:'Top',bottom:'Bottom',mega:'Mega weapon'},ws:[],draw:dBeh},
  vehicle:{n:'Combat vehicle',ext:44,cy:6,slots:{body:VB,W:VW},lab:{body:'Body',W:'Weapon'},ws:['W'],draw:dVeh},
  carrier:{n:'Carrier vehicle',ext:40,slots:{body:CB},lab:{body:'Body'},ws:[],draw:dCar},
};

function gen(type,r){const T=TYPES[type],u={type,p:{},wm:{},bm:null};for(const k in T.slots)u.p[k]=pick(r,T.slots[k].length);if(r()<.4)u.bm=['plated','stealth','shield'][pick(r,3)];for(const k of T.ws)if(T.slots[k][u.p[k]].w&&r()<.3)u.wm[k]=['inc','emp','ap'][pick(r,3)];return u}
function genF(type,r,f){let u;for(let i=0;i<60;i++){u=gen(type,r);if(f(u))break}return u}
function desc(u){const T=TYPES[u.type];return Object.keys(T.slots).map(k=>{const p=T.slots[k][u.p[k]];let s=`<b>${T.lab[k]}</b> ${p.n}`;if(k==='body'&&p.dom)s+=` <i>(${DOM[p.dom]})</i>`;if(k==='body'&&u.bm)s+=` <em>+ ${BMODS[u.bm]}</em>`;if(u.wm[k])s+=` <em>+ ${WMODS[u.wm[k]]}</em>`;return`<div>${s}</div>`}).join('')}
function drawUnit(g,u,x,y,sc,rot,col,t){g.save();g.translate(x,y);g.rotate(rot);g.scale(sc,sc);const c=mk(g,sc,col,t);if(u.bm==='stealth')c.alpha=.6;TYPES[u.type].draw(c,u);g.restore()}

/* ---------- canvases ---------- */
let live=[];
const io=new IntersectionObserver(es=>es.forEach(e=>e.target._vis=e.isIntersecting));
function frame(cv,draw,t){
  const d=devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;
  const W=Math.round(w*d),H=Math.round(h*d);if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
  const g=cv.getContext('2d');g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.globalAlpha=1;g.filter='none';g.clearRect(0,0,W,H);
  g.setTransform(d,0,0,d,0,0);draw(g,w,h,t);g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.setLineDash([]);
  if(S.glow){g.globalCompositeOperation='lighter';g.filter=`blur(${2.5*d}px)`;g.globalAlpha=.8;g.drawImage(cv,0,0);g.filter='none';g.globalAlpha=1}
  g.globalCompositeOperation='destination-over';
  g.strokeStyle='rgba(63,224,176,.07)';g.lineWidth=1;g.beginPath();const st=24*d;
  for(let x=(W/2)%st;x<W;x+=st){g.moveTo(x,0);g.lineTo(x,H)}for(let y=(H/2)%st;y<H;y+=st){g.moveTo(0,y);g.lineTo(W,y)}g.stroke();
  g.fillStyle='#071217';g.fillRect(0,0,W,H);g.globalCompositeOperation='source-over';
}
let last=0;
function loop(ts){requestAnimationFrame(loop);if(ts-last<33)return;last=ts;const t=still?0:ts/1000;for(const L of live)if(L.cv.isConnected&&L.cv._vis!==false)frame(L.cv,L.draw,t)}
requestAnimationFrame(loop);

const out=document.getElementById('out');
function cardHTML(i,u,label){return`<div class="card${TYPES[u.type].tall?' tall':''}"><canvas data-u="${i}" role="img" aria-label="${TYPES[u.type].n}"></canvas><div class="d">${label}</div></div>`}
function bindCards(units){out.querySelectorAll('canvas[data-u]').forEach(cv=>{const u=units[+cv.dataset.u],T=TYPES[u.type];io.observe(cv);
  live.push({cv,draw:(g,w,h,t)=>{const sc=Math.min((w/2-6)/(T.ew||T.ext),(h/2-6)/T.ext);drawUnit(g,u,w/2,h/2+(T.cy||0)*sc,sc,0,COL[S.fac],t)}})})}

function showcase(){const r=rng(S.seed),units=[];let html='';
  for(const t of S.type==='all'?Object.keys(TYPES):[S.type]){const T=TYPES[t],n=S.type==='all'?(T.tall?2:5):(T.tall?6:15);
    html+=`<section class="row"><h2>${T.n}</h2><p class="sub">Slots: ${Object.values(T.lab).join(', ')}${t==='carrier'?' (no modular parts by design)':''}</p><div class="cards">`;
    for(let i=0;i<n;i++){const u=gen(t,r);units.push(u);html+=cardHTML(units.length-1,u,desc(u))}html+='</div></section>'}
  out.innerHTML=html;bindCards(units)}

function catalog(){const t=S.type,T=TYPES[t],units=[];const base={type:t,p:{},wm:{},bm:null};for(const k in T.slots)base.p[k]=0;
  const add=(u,l)=>{units.push(u);return cardHTML(units.length-1,u,l)};let html='';
  for(const k in T.slots){if(k==='L')continue;const list=T.slots[k];
    html+=`<section class="row"><h2>${k==='R'?'Arm parts':T.lab[k]} <span style="color:var(--mute);font-size:16px">${list.length}</span></h2><p class="sub">${k==='R'?'One list for both arms; shown on the right arm, mirrored on the left. ':''}Other slots held at their first part.</p><div class="cards">`;
    list.forEach((p,i)=>{const u=structuredClone(base);u.p[k]=i;html+=add(u,`<b>${p.n}</b>${p.dom?` <i>(${DOM[p.dom]})</i>`:''}`)});html+='</div></section>'}
  html+=`<section class="row"><h2>Modifiers</h2><p class="sub">Body modifiers change the outline; ammo modifiers add a white mark at the muzzle.</p><div class="cards">`;
  for(const m in BMODS){const u=structuredClone(base);u.bm=m;html+=add(u,`<em>${BMODS[m]}</em>`)}
  if(T.ws.length)for(const m in WMODS){const u=structuredClone(base);u.wm[T.ws[0]]=m;html+=add(u,`<em>${WMODS[m]} ammo</em>`)}
  html+='</div></section>';out.innerHTML=html;bindCards(units)}

const STAGES={
  hq:{W:760,H:420,note:'HQ battle: soldier-scale squads fighting through rooms. Hover a unit to check your read of its loadout.',pop:[['humanoid',9]]},
  planet:{W:1150,H:620,note:'Planetside: only planet-capable mechs (feet visible) appear here, with combat and carrier vehicles. Hover to check.',pop:[['mech',3,u=>MB[u.p.body].dom!=='space'],['vehicle',4],['carrier',2]]},
  orbit:{W:1600,H:860,note:'Orbit: Behemoths, starcraft and space-capable mechs (thrusters visible) over the planet edge. Hover to check.',pop:[['behemoth',1],['mech',3,u=>MB[u.p.body].dom!=='ground'],['star',7]]},
};
function env(c,st,W,H){const o={dim:1,w:1.3};
  if(st==='hq'){c.rect(0,0,W-20,H-20,{w:2,dim:1});for(const[a,b]of[[-H/2+10,-140],[-100,-30],[30,100],[140,H/2-10]])c.line(0,a,0,b,{w:2,dim:1});
    for(const ky of[1,-1])for(const[a,b]of[[-370,-250],[-190,-60],[60,190],[250,370]])c.line(a,ky*70,b,ky*70,{w:2,dim:1})}
  else if(st==='planet'){for(let i=0;i<4;i++){const p=[];for(let x=-W/2;x<=W/2;x+=40)p.push([x,-H/2+70+i*150+Math.sin(x/90+i*2)*22]);c.poly(p,{dim:1,w:.6,dash:[8,6]},false)}}
  else{c.arc(0,H/2+1400,1500,-PI/2-.6,-PI/2+.6,o);c.arc(0,H/2+1400,1514,-PI/2-.6,-PI/2+.6,{dim:1,w:.6,dash:[6,6]})}}
let placed=[];
function battle(){const st=STAGES[S.stage],r=rng(S.seed);placed=[];
  for(const fac of['player','enemy']){const k=fac==='player'?-1:1;
    for(const[t,n,f]of st.pop)for(let i=0;i<n+(t==='behemoth'&&fac==='player'?1:0);i++){const u=f?genF(t,r,f):gen(t,r),R=TYPES[t].ext*.85;let x=0,y=0;
      for(let a=0;a<300;a++){x=k*(40+R+r()*(st.W/2-80-2*R));y=-st.H/2+R+10+r()*(st.H-2*R-20);
        const okW=S.stage!=='hq'||(Math.abs(x)>26&&Math.abs(Math.abs(y)-70)>16);
        if(okW&&placed.every(p=>Math.hypot(p.x-x,p.y-y)>(TYPES[p.u.type].ext*.85+R)))break}
      placed.push({u,x,y,fac,rot:-k*PI/2+(r()-.5)*.5})}}
  out.innerHTML=`<div class="bw"><canvas id="bc" role="img" aria-label="Battle-scale view of both sides"></canvas><div class="tip d" id="tip"></div></div><p class="note">${st.note} Use Zoom to test how small units can get before loadouts stop reading.</p>`;
  const cv=document.getElementById('bc'),tip=document.getElementById('tip');let view={sc:1,ox:0,oy:0};
  live.push({cv,draw:(g,w,h,t)=>{const sc=Math.min(w/st.W,h/st.H)*S.zoom;view={sc,ox:w/2,oy:h/2};g.save();g.translate(w/2,h/2);g.scale(sc,sc);env(mk(g,sc,'#4c7a84',t),S.stage,st.W,st.H);g.restore();
    for(const p of placed)drawUnit(g,p.u,w/2+p.x*sc,h/2+p.y*sc,sc,p.rot,COL[p.fac],t)}});
  cv.addEventListener('mousemove',e=>{const b=cv.getBoundingClientRect(),mx=e.clientX-b.left,my=e.clientY-b.top;let best=null,bd=1e9;
    for(const p of placed){const d=Math.hypot(view.ox+p.x*view.sc-mx,view.oy+p.y*view.sc-my);if(d<TYPES[p.u.type].ext*view.sc*.8&&d<bd){bd=d;best=p}}
    if(!best){tip.style.display='none';return}tip.innerHTML=`<div><b style="color:${COL[best.fac]}">${best.fac==='player'?'Player':'Enemy'} ${TYPES[best.u.type].n.toLowerCase()}</b></div>`+desc(best.u);
    tip.style.display='block';tip.style.left=Math.min(mx+14,b.width-270)+'px';tip.style.top=Math.min(my+14,b.height-tip.offsetHeight-6)+'px'});
  cv.addEventListener('mouseleave',()=>tip.style.display='none')}

function render(){live=[];const btn=(sel,key,val)=>document.querySelectorAll(sel).forEach(b=>b.setAttribute('aria-pressed',b.dataset[key]===val));
  if(S.view==='catalog'&&S.type==='all')S.type='humanoid';
  btn('[data-v]','v',S.view);btn('[data-t]','t',S.type);btn('[data-st]','st',S.stage);btn('[data-f]','f',S.fac);
  document.getElementById('types').hidden=S.view==='battle';document.getElementById('stages').hidden=S.view!=='battle';
  document.getElementById('fac').hidden=S.view==='battle';document.getElementById('zoomL').hidden=S.view!=='battle';
  document.querySelector('[data-t=all]').hidden=S.view==='catalog';document.getElementById('seed').value=S.seed;
  ({showcase,catalog,battle})[S.view]()}
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{S.view=b.dataset.v;render()});
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{S.type=b.dataset.t;render()});
document.querySelectorAll('[data-st]').forEach(b=>b.onclick=()=>{S.stage=b.dataset.st;render()});
document.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.fac=b.dataset.f;render()});
document.getElementById('reroll').onclick=()=>{S.seed=1+Math.floor(Math.random()*99998);render()};
document.getElementById('seed').onchange=e=>{S.seed=Math.max(1,parseInt(e.target.value)||1);render()};
document.getElementById('glow').onchange=e=>S.glow=e.target.checked;
document.getElementById('zoom').oninput=e=>S.zoom=+e.target.value;

const parts=new Set(),combos=Object.values(TYPES).reduce((a,T)=>{const ls=Object.values(T.slots);ls.forEach(l=>l.forEach(p=>parts.add(p)));return a+ls.reduce((m,l)=>m*l.length,1)},0);
document.getElementById('stat').textContent=`${parts.size} parts across 6 unit types, ${combos.toLocaleString('en')} distinct loadouts before modifiers.`;
render();
}
