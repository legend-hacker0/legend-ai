/* =====================================================================
   UNIVERSE PLUS for Personal Web AI
   Add this ONE line to index.html, right before </body> (after the last </script>):
       <script src="universe-plus.js"></script>
   Upgrades: 9 new planets, 6 new galaxies, 2 nebulae, a pulsar, a binary star,
   true 3D lit spheres (day/night, atmosphere, clouds, city lights, lava glow),
   moons that orbit, realistic rings, spiral/bar/edge-on/elliptical/merging galaxies,
   Milky Way band, coloured stars, space dust, meteor showers, sun prominences,
   plus extra UI animations. Quality adapts automatically to keep phones smooth.
   ===================================================================== */
(()=>{
const MOB=Math.min(innerWidth,innerHeight)<700,TAU=6.2831853,
 RM=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
let Q2=RM?0:MOB?1:2,fr=0,built=false;           // quality tier: 0 low, 1 medium, 2 high
const TX=MOB?320:512,rnd0=Math.random,GZ=MOB?256:384;

/* ---------- sprite glow (cached, much cheaper than a new gradient every frame) ---------- */
const SP={};
function spr(col){let s=SP[col];if(s)return s;s=document.createElement('canvas');s.width=s.height=64;const g=s.getContext('2d'),r=g.createRadialGradient(32,32,0,32,32,32);
 r.addColorStop(0,'rgba('+col+',1)');r.addColorStop(.35,'rgba('+col+',.35)');r.addColorStop(1,'rgba('+col+',0)');g.fillStyle=r;g.fillRect(0,0,64,64);return SP[col]=s}
function gl(x,y,r,col,a){c.globalAlpha=a;c.drawImage(spr(col),x-r,y-r,r*2,r*2);c.globalAlpha=1}
glow=gl;

/* ---------- procedural textures (seamless horizontally, integer noise scales) ---------- */
function* tex2(kind,P,seed,spot,TW,TH){
 TW=TW||TX;TH=TH||(TW>>1);
 const cn=document.createElement('canvas');cn.width=TW;cn.height=TH;
 const g=cn.getContext('2d'),im=g.createImageData(TW,TH),d=im.data,N=TW*TH,
  n=mkNoise(seed,8,512),n2=mkNoise(seed+7,8,512),n3=mkNoise(seed+13,8,512),sx=8/TW,sy=7/TH;
 let em=null;
 if(kind==='gas'){
  const f=P.f||12,w=P.w||3,soft=!!P.soft;
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy,pol=Math.abs(y/TH-.5)*2,pd=1-.3*pol*pol*pol;
   for(let x=0;x<TW;x++){const u=x*sx,t1=fbm(n,u,v*.5,4),t2=fbm(n2,u*5,v*1.3,3),band=.5+.5*Math.sin(v*f+t1*w*2.2);
    let q=band*.72+t2*.38;if(soft)q=.5+(q-.5)*.5;
    const col=ramp(P.c,q),m=pd*(.92+.16*fbm(n3,u*10,v*2.5,2));let r0=col[0],g0=col[1],b0=col[2];
    if(spot){const dx=(x-TW*.62)/(TW*.055),dy=(y-TH*.64)/(TH*.07),e=dx*dx+dy*dy;if(e<1.6){const k=Math.max(0,1-e/1.6)*(.65+.35*fbm(n,u*3+dy*.4,v*3,3));r0+=(205-r0)*k;g0+=(95-g0)*k;b0+=(60-b0)*k}}
    const k4=(y*TW+x)*4;d[k4]=r0*m;d[k4+1]=g0*m;d[k4+2]=b0*m;d[k4+3]=255}}}
 else if(kind==='rock'){
  const Hm=new Float32Array(N);
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy;for(let x=0;x<TW;x++){const u=x*sx;Hm[y*TW+x]=fbm(n,u,v,5)*1.15+.1*fbm(n2,u*6,v*6,3)}}
  const nc=P.cr?Math.round(N/(MOB?1000:1400)):0;
  for(let q=0;q<nc;q++){if(!(q&15))yield;const cx=rnd0()*TW,cy=TH*.06+rnd0()*TH*.88,rr=2+Math.pow(rnd0(),2.4)*TW*.028,dp=.05+rr*.012,ir=Math.ceil(rr*1.4);
   for(let dy=-ir;dy<=ir;dy++){const yy=(cy+dy)|0;if(yy<0||yy>=TH)continue;for(let dx=-ir;dx<=ir;dx++){const dd=Math.hypot(dx,dy)/rr,xx=(((cx+dx)|0)%TW+TW)%TW;let h0=0;if(dd<1)h0=-dp*(1-dd*dd);else if(dd<1.35)h0=dp*.3*(1-(dd-1)/.35);Hm[yy*TW+xx]+=h0}}}
  const ks=P.k||5;
  for(let y=0;y<TH;y++){if(!(y&7))yield;for(let x=0;x<TW;x++){const i=y*TW+x,hw=Hm[y*TW+((x-1+TW)%TW)],he=Hm[y*TW+((x+1)%TW)];
   const sh=cl(1+(hw-he)*ks,.55,1.5),col=ramp(P.c,cl(Hm[i]*1.1,0,.999));let r0=col[0]*sh,g0=col[1]*sh,b0=col[2]*sh;
   if(P.heart){const dx=(x-TW*.56)/(TW*.1),dy=(y-TH*.52)/(TH*.18),e=dx*dx+dy*dy;if(e<1){const k=(1-e)*.7;r0+=(240-r0)*k;g0+=(226-g0)*k;b0+=(214-b0)*k}}
   const k4=i*4;d[k4]=r0;d[k4+1]=g0;d[k4+2]=b0;d[k4+3]=255}}}
 else if(kind==='earth'){
  em=P.lights?new Uint8Array(N):null;const th=P.th||.52;
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy,pol=Math.abs(y/TH-.5)*2;
   for(let x=0;x<TW;x++){const u=x*sx,wx=(fbm(n2,u,v,3)-.5)*.9,h=fbm(n,u+wx,v+wx*.6,6),i=y*TW+x;let col;
    if(pol>.9+h*.07)col=[236,244,252];
    else if(h>th){const e=(h-th)*3.4,dz=fbm(n3,u*2,v*2,3);col=ramp(P.land,cl(e*.9+Math.max(0,pol-.55)*1.1,0,.999));
     if(dz>.6&&pol<.5){const k=Math.min(1,(dz-.6)*3);col=[col[0]+(205-col[0])*k,col[1]+(172-col[1])*k,col[2]+(112-col[2])*k]}
     if(em&&pol<.72&&e<.55){const cc=fbm(n3,u*9,v*9,3);if(cc>.58)em[i]=cl((cc-.58)*9*255,0,255)}}
    else{col=ramp(P.sea,cl(h/th*.98,0,.999));if(h>th-.045){const k=(h-(th-.045))/.045*.6;col=[col[0]+(60-col[0])*k,col[1]+(170-col[1])*k,col[2]+(175-col[2])*k]}}
    const k4=i*4;d[k4]=col[0];d[k4+1]=col[1];d[k4+2]=col[2];d[k4+3]=255}}
  if(em){cn.er=255;cn.eg=205;cn.eb=120}}
 else if(kind==='lava'){
  em=new Uint8Array(N);
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy;
   for(let x=0;x<TW;x++){const u=x*sx,h=fbm(n,u,v,5),r1=1-Math.abs(fbm(n2,u*2,v*2,4)*2-1),r2=1-Math.abs(h*2-1),
     crack=Math.max(Math.pow(r1,9),Math.pow(r2,12)),col=ramp(P.c,cl(h*1.3,0,.999)),i=y*TW+x,k4=i*4;
    d[k4]=col[0];d[k4+1]=col[1];d[k4+2]=col[2];d[k4+3]=255;em[i]=cl(crack*320+(h<.3?60:0),0,255)}}
  cn.er=255;cn.eg=110;cn.eb=25;cn.glow=true}
 else if(kind==='sun'){
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy;for(let x=0;x<TW;x++){const u=x*sx,col=ramp(P.c,fbm(n,u*2,v*2,5)*1.5+.15*fbm(n2,u*8,v*8,3)),k4=(y*TW+x)*4;d[k4]=col[0];d[k4+1]=col[1];d[k4+2]=col[2];d[k4+3]=255}}}
 else{ // cloud
  for(let y=0;y<TH;y++){if(!(y&7))yield;const v=y*sy;for(let x=0;x<TW;x++){const u=x*sx,w=fbm(n2,u,v,3),a=cl((fbm(n,u+w*.8,v+w*.4,5)-.46)*7,0,1)*220,k4=(y*TW+x)*4;d[k4]=d[k4+1]=d[k4+2]=255;d[k4+3]=a}}}
 g.putImageData(im,0,0);cn.data=d;cn.w=TW;cn.h=TH;cn.em=em;return cn}

/* ---------- galaxies: spiral / grand design / barred / edge-on / elliptical / merger ---------- */
function* galGen(type,Z,seed){
 const cn=document.createElement('canvas');cn.width=cn.height=Z;const g=cn.getContext('2d');
 let s=seed*7919+13;const rnd=()=>((s=Math.imul(s^s>>>15,2246822519)+1013904223|0)>>>0)/4294967296,gau=()=>(rnd()+rnd()+rnd()-1.5)*.9;
 const C=Z/2,R=Z*.46;
 const dot=(x,y,t,a,sz)=>{t=t<0?0:t>1?1:t;g.fillStyle='rgba('+((255-t*105)|0)+','+((222-t*8+(t>.5?(t-.5)*30:0))|0)+','+((170+t*85)|0)+','+a.toFixed(2)+')';g.fillRect(x,y,sz,sz)};
 const halo=(x,y,r,rgb,a)=>{const q=g.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,'rgba('+rgb+','+a+')');q.addColorStop(1,'rgba('+rgb+',0)');g.fillStyle=q;g.fillRect(x-r,y-r,r*2,r*2)};
 const disc=function*(cx,cy,Rr,o){
  const arms=o.arms||2,wind=o.wind||4.4,bar=o.bar||0,ba=o.barAng||0,N=Math.round(Z*(MOB?12:18)*(Rr/R)),
   thf=(t,arm)=>ba+arm*TAU/arms+wind*(t-bar*.5);
  halo(cx,cy,Rr*1.15,'110,140,255',.09);halo(cx,cy,Rr*.5,'255,214,160',.2);
  for(let i=0;i<N;i++){if(!(i%900))yield;
   if(bar&&i<N*.22){const px=gau()*Rr*bar*1.1,py=gau()*Rr*bar*.16,ca=Math.cos(ba),sa=Math.sin(ba);dot(cx+px*ca-py*sa,cy+px*sa+py*ca,.08,.3+rnd()*.5,.8+rnd()*1.1);continue}
   const t=Math.pow(rnd(),.62),r=Rr*t,th=thf(t,Math.floor(rnd()*arms))+gau()*(.5-.3*t);
   dot(cx+Math.cos(th)*r,cy+Math.sin(th)*r,t,.28+rnd()*.6,(.7+rnd()*1.3)*(1-t*.35))}
  for(let i=0;i<N*.25;i++){const r=Rr*Math.pow(rnd(),1.6)*1.15,a=rnd()*TAU;dot(cx+Math.cos(a)*r,cy+Math.sin(a)*r,.5,.12+rnd()*.2,.8)}
  g.globalCompositeOperation='source-over';
  for(let i=0;i<N*.1;i++){const t=.2+rnd()*.65,th=thf(t,Math.floor(rnd()*arms))-.2+gau()*.1,r=Rr*t,sz=2+rnd()*4;g.fillStyle='rgba(10,4,14,.14)';g.fillRect(cx+Math.cos(th)*r-sz/2,cy+Math.sin(th)*r-sz/2,sz,sz)}
  g.globalCompositeOperation='lighter';
  for(let i=0;i<N*.012;i++){const t=.25+rnd()*.7,th=thf(t,Math.floor(rnd()*arms))+gau()*.08,r=Rr*t;halo(cx+Math.cos(th)*r,cy+Math.sin(th)*r,2.5+rnd()*3.5,rnd()<.6?'255,110,170':'150,190,255',.5)}
  halo(cx,cy,Rr*.2,'255,236,200',.7);halo(cx,cy,Rr*.07,'255,255,240',.95)};
 g.globalCompositeOperation='lighter';
 if(type==='spiral')yield*disc(C,C,R,{arms:2,wind:4.4});
 else if(type==='grand'){yield*disc(C,C,R*.9,{arms:2,wind:5.8});halo(C+R*.82,C-R*.7,R*.22,'255,222,185',.55);halo(C+R*.82,C-R*.7,R*.07,'255,245,225',.9)}
 else if(type==='bar')yield*disc(C,C,R,{arms:2,wind:3.4,bar:.38,barAng:.5});
 else if(type==='edge'){
  const N=Z*(MOB?14:22);
  g.save();g.translate(C,C);g.scale(1,.5);halo(0,0,R*.6,'255,215,160',.5);halo(0,0,R*.26,'255,240,210',.9);g.restore();
  for(let i=0;i<N;i++){if(!(i%900))yield;const x=C+gau()*R*1.05,r=Math.abs(x-C)/R;dot(x,C+gau()*R*.035*(1.2-r*.7),r,.3+rnd()*.5,.8+rnd()*1.2)}
  for(let i=0;i<N*.4;i++)dot(C+gau()*R*.22,C+gau()*R*.13,.05,.3+rnd()*.5,.8+rnd());
  g.globalCompositeOperation='source-over';
  for(let i=0;i<N*.35;i++){g.fillStyle='rgba(18,9,6,.34)';g.fillRect(C+gau()*R*.95,C+R*.004+gau()*R*.012,2.5+rnd()*3,1.4)}}
 else if(type==='ellip'){
  halo(C,C,R,'255,200,140',.25);halo(C,C,R*.4,'255,225,180',.45);
  const N=Z*(MOB?14:22);for(let i=0;i<N;i++){if(!(i%900))yield;const r=R*Math.pow(rnd(),1.6),a=rnd()*TAU,t=r/R;dot(C+Math.cos(a)*r,C+Math.sin(a)*r,t*.35,(.2+rnd()*.5)*(1-t*.6),.8+rnd())}
  for(let i=0;i<40;i++){const r=R*(.3+rnd()*.7),a=rnd()*TAU;dot(C+Math.cos(a)*r,C+Math.sin(a)*r,.2,.8,1.4)}
  halo(C,C,R*.12,'255,245,225',.9)}
 else if(type==='merge'){
  yield*disc(C-Z*.2,C+Z*.06,R*.58,{arms:2,wind:4.6,barAng:.3});yield*disc(C+Z*.18,C-Z*.08,R*.5,{arms:2,wind:4.2,barAng:2.2});
  const tail=(x0,y0,x1,y1,x2,y2)=>{for(let i=0;i<420;i++){const t=rnd(),u=1-t,x=u*u*x0+2*u*t*x1+t*t*x2+gau()*5,y=u*u*y0+2*u*t*y1+t*t*y2+gau()*5;dot(x,y,.9,.15+rnd()*.3,.8+rnd())}};
  tail(C-.26*Z,C,C-.46*Z,C-.28*Z,C-.15*Z,C-.46*Z);tail(C+.24*Z,C-.04*Z,C+.46*Z,C+.28*Z,C+.2*Z,C+.46*Z);
  for(let i=0;i<150;i++){const t=rnd();dot(C-Z*.2+t*Z*.38+gau()*4,C+Z*.06-t*Z*.14+gau()*4,.7,.15+rnd()*.25,.9)}}
 g.globalCompositeOperation='source-over';return cn}

/* ---------- nebulae and the Milky Way band ---------- */
function* nebGen(Z,cA,cB,seed,aMax){
 const cn=document.createElement('canvas');cn.width=cn.height=Z;const g=cn.getContext('2d'),im=g.createImageData(Z,Z),d=im.data,n=mkNoise(seed*3+70,8,512),n2=mkNoise(seed*3+71,8,512);
 for(let y=0;y<Z;y++){if(!(y&7))yield;for(let x=0;x<Z;x++){const dx=x/Z-.5,dy=y/Z-.5,m=Math.max(0,1-Math.hypot(dx,dy)*2),
   wx=(fbm(n2,x/Z*5,y/Z*5,3)-.5)*1.6,v=fbm(n,x/Z*8+wx,y/Z*8+wx*.7,6),mix=cl(fbm(n2,x/Z*3+9,y/Z*3,3)*1.6-.2,0,1),wh=cl((v-.62)*3,0,.6),k=(y*Z+x)*4;
   d[k]=(cA[0]*(1-mix)+cB[0]*mix)*(1-wh)+255*wh;d[k+1]=(cA[1]*(1-mix)+cB[1]*mix)*(1-wh)+255*wh;d[k+2]=(cA[2]*(1-mix)+cB[2]*mix)*(1-wh)+255*wh;
   d[k+3]=Math.pow(m,1.25)*cl((v-.36)*4.2,0,1)*aMax}}
 g.putImageData(im,0,0);return cn}
let MW=null;
function* mwGen(){
 const W0=MOB?384:512,H0=W0>>1,cn=document.createElement('canvas');cn.width=W0;cn.height=H0;const g=cn.getContext('2d'),im=g.createImageData(W0,H0),d=im.data,n=mkNoise(555,8,512),n2=mkNoise(556,8,512);
 for(let y=0;y<H0;y++){if(!(y&7))yield;const dy=(y/H0-.5)*2,band=Math.exp(-dy*dy*5.5),core=Math.exp(-dy*dy*22)*.6,v=y/H0*7;
  for(let x=0;x<W0;x++){const u=x/W0*8,f=fbm(n,u*2,v*2,6),dust=fbm(n2,u*3,v*3,4);
   let I=band*cl((f-.3)*2.2,0,1)*(1-cl((dust-.5)*3,0,.8)*Math.exp(-dy*dy*14))+core*.5*dust;const k=(y*W0+x)*4;
   d[k]=205+50*core;d[k+1]=200+40*core;d[k+2]=235-30*core;d[k+3]=cl(I,0,1)*150}}
 g.putImageData(im,0,0);return cn}

/* ---------- rings ---------- */
function mkRing(style){
 const Z=MOB?192:288,cn=document.createElement('canvas');cn.width=cn.height=Z;const g=cn.getContext('2d'),C=Z/2;
 let s=99;const rn=()=>((s=Math.imul(s^s>>>15,2246822519)+1013904223|0)>>>0)/4294967296;
 if(style==='thin'){for(const q of [[.62,.012,.55],[.66,.01,.45],[.70,.015,.5],[.78,.012,.5],[.86,.02,.62],[.92,.03,.4]]){g.strokeStyle='rgba(190,215,225,'+q[2]+')';g.lineWidth=Math.max(1,C*q[1]*1.4);g.beginPath();g.arc(C,C,C*q[0],0,TAU);g.stroke()}return cn}
 const wide=style==='wide',inner=wide?.46:.52,N=wide?110:150;g.lineWidth=C*(1-inner)/N*1.5;
 for(let i=0;i<N;i++){const t=i/N,f=inner+(1-inner)*t;let a,col;
  if(wide){a=.25+.35*Math.abs(Math.sin(t*17))+.2*Math.sin(t*5.3);if(t>.93)a*=.3;col=[205,180,235]}
  else{if(t<.12)a=.12+t*2;else if(t<.5)a=.8;else if(t<.58)a=.04;else if(t<.83)a=.58;else if(t<.86)a=.07;else if(t<.95)a=.5;else a=.15;
   col=t<.5?[232,208,168]:[196,172,134]}
  a=Math.max(0,a)*(.85+rn()*.3);g.strokeStyle='rgba('+col[0]+','+col[1]+','+col[2]+','+a.toFixed(2)+')';g.beginPath();g.arc(C,C,C*f,0,TAU);g.stroke()}
 return cn}

/* ---------- true 3D sphere renderer (lookup table + per-pixel lighting) ---------- */
const LUT={};
function lut(Z){let L=LUT[Z];if(L)return L;const n=Z*Z;L={nx:new Float32Array(n),ny:new Float32Array(n),nz:new Float32Array(n),lon:new Float32Array(n),v:new Float32Array(n),a:new Uint8Array(n)};
 for(let y=0;y<Z;y++)for(let x=0;x<Z;x++){const i=y*Z+x,px=(x+.5)/Z*2-1,py=(y+.5)/Z*2-1,q=px*px+py*py;if(q>=1)continue;const dd=Math.sqrt(q),nz=Math.sqrt(1-q);
  L.nx[i]=px;L.ny[i]=py;L.nz[i]=nz;L.lon[i]=Math.atan2(px,nz);L.v[i]=.5-Math.asin(-py)/Math.PI;L.a[i]=Math.min(1,(1-dd)*Z*.5)*255}
 return LUT[Z]=L}
function bufFor(o,Z){let b=o.bf;if(b&&b.Z===Z)return b;const cv=document.createElement('canvas');cv.width=cv.height=Z;const ctx=cv.getContext('2d');b={Z,cv,ctx,im:ctx.createImageData(Z,Z),lut:lut(Z),fresh:true};o.bf=b;return b}
function sphere(T,CT,b,L,rot,crot,am,spec){
 const lt=b.lut,out=b.im.data,n=b.Z*b.Z,td=T.data,TW=T.w,TH=T.h,em=T.em,cd=CT?CT.data:null,lx=L[0],ly=L[1],lz=L[2],
  hl=Math.hypot(lx,ly,lz+1),hx=lx/hl,hy=ly/hl,hz=(lz+1)/hl,ar=am?am[0]:0,ag=am?am[1]:0,ab=am?am[2]:0,er=T.er||255,eg=T.eg||190,eb=T.eb||90,gm=T.glow,
  LA=lt.a,LX=lt.nx,LY=lt.ny,LZ=lt.nz,LN=lt.lon,LV=lt.v;
 for(let i=0;i<n;i++){const A=LA[i];if(!A)continue;
  const nz=LZ[i],px=LX[i],py=LY[i];let u=(LN[i]-rot)*.15915494;u-=Math.floor(u);
  const row=(LV[i]*TH)|0,ti=row*TW+((u*TW)|0);let k=ti*4,R=td[k],G=td[k+1],B=td[k+2];
  const dot=px*lx+py*ly+nz*lz;let sp=0;
  if(spec&&B>R*1.3&&B>G){const q=px*hx+py*hy+nz*hz;if(q>.93){const w0=(q-.93)*14;sp=w0*w0*w0*180}}
  if(cd){let u2=(LN[i]-crot)*.15915494;u2-=Math.floor(u2);const ca=cd[(row*TW+((u2*TW)|0))*4+3]*.0033;R+=(255-R)*ca;G+=(255-G)*ca;B+=(255-B)*ca;sp*=1-ca}
  let t=(dot+.08)*.926;t=t<0?0:t>1?1:t;
  const f=(.05+.95*t*(1.35-.35*t))*(.5+.5*nz*(2-nz));R*=f;G*=f;B*=f;
  if(sp>0&&dot>0){R+=sp;G+=sp;B+=sp*.95}
  if(am){const rim=1-nz,kk=rim*rim*rim*(dot>-.3?(dot+.3)*.8:0);R+=ar*kk;G+=ag*kk;B+=ab*kk}
  if(em){const e=em[ti];if(e){let q=gm?1:(dot<0?(dot<-.25?1:-dot*4):0);if(q>0){q*=e*.0039;R+=er*q;G+=eg*q;B+=eb*q}}}
  k=i*4;out[k]=R;out[k+1]=G;out[k+2]=B;out[k+3]=A}
 b.ctx.putImageData(b.im,0,0);b.fresh=false}

/* ---------- moons ---------- */
const MT={},MCOL={gray:'#b4b4b8',ice:'#e8eef7',orange:'#d49a4a',io:'#e6cf5a',dark:'#6f655a'};
function drawMoon(o,m,mx,my,mr,L){
 const T=MT[m.tex];if(!T)return;
 if(mr<3){c.fillStyle=MCOL[m.tex]||'#bbb';c.beginPath();c.arc(mx,my,Math.max(.8,mr),0,TAU);c.fill();return}
 const px=mr*2*D,Z=px<40?32:px<70?48:64,b=bufFor(m,Z);
 if(b.fresh||(fr+m.id)%2===0)sphere(T,null,b,L,tt*.05*(m.sp<0?-1:1),0,null,false);
 c.drawImage(b.cv,mx-mr,my-mr,mr*2,mr*2)}
function moonsAt(o,r,L,front){const M=o.moons;if(!M)return;const tl=o.tilt||0,cs=Math.cos(tl),sn2=Math.sin(tl);
 for(const m of M){const a=m.a0+tt*m.sp,sn=Math.sin(a);if((sn>=0)!==front)continue;
  const lx=Math.cos(a)*r*m.rad,ly=sn*r*m.rad*.3,mr=r*m.r*(1+.12*sn);if(mr<.6)continue;
  drawMoon(o,m,lx*cs-ly*sn2,lx*sn2+ly*cs,mr,L)}}
function ringHalf(o,r,front){const R=r*o.ro;c.save();c.rotate(o.tilt);c.scale(1,o.rsq||.3);c.beginPath();c.rect(-R,front?0:-R,2*R,R);c.clip();c.drawImage(o.ringC,-R,-R,2*R,2*R);c.restore()}

/* ---------- object painters ---------- */
function drawPl(o,r,dx,dy){
 const T=o.tx;if(!T||!T.data)return;
 const ln=Math.hypot(dx*.82,dy*.82,.57),L=[dx*.82/ln,dy*.82/ln,.57/ln];
 if(o.am){c.globalCompositeOperation='lighter';gl(dx*r*.1,dy*r*.1,r*1.7,o.atm,.2+.04*Math.sin(tt*1.7+o.x));c.globalCompositeOperation='source-over'}
 if(o.ringC)ringHalf(o,r,false);
 moonsAt(o,r,L,false);
 const px=r*2*D*.8;let Z=px<40?32:px<60?48:px<84?64:px<112?96:px<140?128:px<180?160:200;Z=Math.min(Z,MOB?144:200);
 const b=bufFor(o,Z),every=(r<28?(Q2>1?2:3):r<60?2:1)+(Q2===0?1:0);
 if(b.fresh||(fr+o.id)%every===0){const rot=o.r0+tt*o.spin*22;sphere(T,o.cx,b,L,rot,rot*1.35+tt*.03,o.am,o.spec)}
 c.drawImage(b.cv,-r,-r,r*2,r*2);
 moonsAt(o,r,L,true);
 if(o.ringC)ringHalf(o,r,true)}
function drawGal(o,r){
 const im=o.gimg;if(!im)return;const sz=r*2.4;c.save();c.rotate(o.ang||0);c.scale(1,o.tilt);if(o.gt!=='edge')c.rotate(tt*o.sp);
 c.globalAlpha=.92+.06*Math.sin(tt*.7+o.x);c.drawImage(im,-sz/2,-sz/2,sz,sz);
 if(Q2>0){const ph=((tt+o.sn.t)%11)/11;if(ph<.12){const k=ph/.12;c.globalCompositeOperation='lighter';gl(o.sn.x*sz/2,o.sn.y*sz/2,r*.14*(.6+k),'255,240,220',Math.sin(k*Math.PI)*.95)}}
 c.restore()}
function drawNbl(o,r){
 const im=o.nimg;if(!im)return;c.globalCompositeOperation='lighter';c.save();c.rotate(o.r0+tt*.01);c.globalAlpha=.7+.2*Math.sin(tt*.5+o.x);c.drawImage(im,-r*1.3,-r*1.3,r*2.6,r*2.6);c.restore();
 c.globalAlpha=1;for(let i=0;i<5;i++){const a=o.r0*3+i*1.9;gl(Math.cos(a)*r*.35*(.4+i*.15),Math.sin(a*1.3)*r*.3,r*.05*(1.2+.4*Math.sin(tt*2+i*3)),'255,255,255',.7)}}
function drawPsr(o,r){
 c.globalCompositeOperation='lighter';gl(0,0,r*3.6,'110,170,255',.3+.12*Math.sin(tt*24));const a=tt*3.1+o.x;
 for(let s=0;s<2;s++){c.save();c.rotate(a+s*Math.PI);c.globalAlpha=.7;c.drawImage(spr('150,200,255'),r*.3,-r*.55,r*9,r*1.1);c.restore()}
 const ph=(tt*1.3)%1;c.strokeStyle='rgba(140,190,255,'+((1-ph)*.5).toFixed(2)+')';c.lineWidth=1.2;c.beginPath();c.arc(0,0,r*(.8+ph*5),0,TAU);c.stroke();
 c.fillStyle='#fff';c.beginPath();c.arc(0,0,r*.32,0,TAU);c.fill();c.globalAlpha=1}
function binStar(x,y,rad,col,ph){c.globalCompositeOperation='lighter';gl(x,y,rad*4.5,col,.5+.1*Math.sin(tt*3+ph));c.fillStyle='#fff';c.beginPath();c.arc(x,y,rad*.55,0,TAU);c.fill();
 c.fillStyle='rgba('+col+',.5)';c.fillRect(x-rad*3.5,y-.5,rad*7,1);c.fillRect(x-.5,y-rad*3.5,1,rad*7)}
function drawBin(o,r){
 const a=tt*1.1+o.x,ca=Math.cos(a),sa=Math.sin(a),ra=r*.8,rb=r*1.7,ax=-ca*ra,ay=-sa*ra*.4,bx=ca*rb,by2=sa*rb*.4;
 if(sa>0){binStar(ax,ay,r*.55,'255,190,110',1);binStar(bx,by2,r*.4,'150,190,255',2)}else{binStar(bx,by2,r*.4,'150,190,255',2);binStar(ax,ay,r*.55,'255,190,110',1)}
 c.globalAlpha=1}
function drawAst2(o,r){c.rotate(o.rot);c.fillStyle=o.c;c.beginPath();o.p.forEach((q,i)=>{const a=i/7*TAU;c[i?'lineTo':'moveTo'](Math.cos(a)*r*q,Math.sin(a)*r*q)});c.closePath();c.fill();
 c.fillStyle='rgba(0,0,0,.42)';c.beginPath();c.arc(r*.3,r*.3,r*.72,-.5,2.6);c.fill();c.fillStyle='rgba(255,255,255,.18)';c.beginPath();c.arc(-r*.3,-r*.3,r*.28,0,TAU);c.fill()}
function sunExtra(o,r){
 if(Q2<1)return;c.save();c.globalCompositeOperation='lighter';c.rotate(tt*.03);c.lineCap='round';
 for(let i=0;i<4;i++){const a=i*1.57+Math.sin(tt*.4+i)*.3,p=.5+.5*Math.sin(tt*.9+i*2),pr=r*(.16+.1*p);
  c.strokeStyle='rgba(255,'+((150+p*60)|0)+',60,'+(.18+p*.22).toFixed(2)+')';c.lineWidth=Math.max(1,r*.04);c.beginPath();c.arc(Math.cos(a)*r,Math.sin(a)*r,pr,a-Math.PI/2,a+Math.PI/2);c.stroke()}
 c.restore();c.globalCompositeOperation='source-over'}

/* ---------- the frame loop (replaces the original) ---------- */
const MARG={gal:1.35,sun:4.5,bh:4,nbl:1.5,psr:8,bin:4,pl:4.2};
let DU=[];
function F2(ts){
 requestAnimationFrame(F2);
 if(document.hidden||document.querySelector('.sheet.open')){last=ts;return}
 if(!built){built=true;ALL=[...OB,...AST].sort((a,b)=>a.d-b.d)}
 const raw=ts-last;last=ts;const dt=Math.min(raw/16.7||1,3);tt+=.016*dt;fr++;
 if(raw>0&&raw<200&&++fn&&(fa+=raw)&&fn===90){const av=fa/fn;if(av>25&&D>1){D=Math.max(1,D-.25);size()}else if(av>26&&Q2>0)Q2--;fa=fn=0}
 c.setTransform(D,0,0,D,0,0);c.fillStyle='#05030f';c.fillRect(0,0,W,H);
 if(sel){U.vx=U.vy=0;const e=1-Math.pow(.88,dt);U.cx+=wr(sel.x*K-U.cx*sel.d,WW)/sel.d*e;U.cy+=wr(sel.y*K-U.cy*sel.d+H*.1/U.z,WH)/sel.d*e}
 else if(!drag){U.cx+=U.vx*dt;U.cy+=U.vy*dt;const f=Math.pow(.94,dt);U.vx*=f;U.vy*=f;if(Math.hypot(U.vx,U.vy)<.2){U.cx+=.16*dt;U.cy+=Math.sin(tt*.2)*.05*dt}}
 U.z+=(U.tz-U.z)*(1-Math.pow(.9,dt));const spd=Math.hypot(U.vx,U.vy);
 /* Milky Way band + nebula layers */
 c.globalCompositeOperation='lighter';
 if(MW&&Q2>0){const s=Math.max(W,H)*2.4,ox=((-U.cx*.05)%s+s)%s;c.save();c.translate(W/2,H/2);c.rotate(-.5);c.globalAlpha=.5;c.drawImage(MW,ox-s,-s/4,s,s/2);c.drawImage(MW,ox,-s/4,s,s/2);c.restore()}
 c.globalAlpha=.6;const nbN=Q2>0?NB.length:Math.min(2,NB.length);
 for(let i=0;i<nbN;i++){const n=NB[i],s=Math.max(W,H)*(1+i*.18),x=W/2+wr(-U.cx*.06+[-.3,.35,0][i]*WW*.2,WW*.5)*U.z*.6,y=H/2+wr(-U.cy*.06+[-.15,.2,.35][i]*WH*.2,WH*.5)*U.z*.6;c.drawImage(n,x-s/2,y-s/2,s,s)}
 c.globalAlpha=1;c.globalCompositeOperation='source-over';
 /* coloured, twinkling stars */
 const sk=spd>2.5?2.2:0,wp=warp>.02,SC=['#d7deff','#ffe6cf','#ffc9a0'];
 for(let g=0;g<3;g++){c.fillStyle=c.strokeStyle=SC[g];for(const s of stars){if(s.g!==g)continue;s.p+=.03*dt;
  const x=((s.x*W-U.cx*s.z*.5*U.z)%W+W)%W,y=((s.y*H-U.cy*s.z*.5*U.z)%H+H)%H,q=s.z*.5*U.z,sx=U.vx*q*sk+(wp?(x-W/2)*warp*s.z*.5:0),sy=U.vy*q*sk+(wp?(y-H/2)*warp*s.z*.5:0);
  c.globalAlpha=(.55+Math.sin(s.p)*.4)*Math.min(1,s.z+.25);
  if(Math.abs(sx)+Math.abs(sy)>1.5){c.lineWidth=s.z*1.4;c.beginPath();c.moveTo(x,y);c.lineTo(x+sx,y+sy);c.stroke()}
  else{const z=s.z*1.7;c.fillRect(Math.round(x*D)/D,Math.round(y*D)/D,z,z);if(g&&s.z>.8){c.fillRect(x-6,y,12,.6);c.fillRect(x,y-6,.6,12)}}}}
 c.globalAlpha=1;
 /* space dust (parallax motes, streak when flying) */
 if(Q2>0){c.fillStyle='#cfd8ff';for(const p of DU){const x=((p.x-U.cx*p.z*.9*U.z)%W+W)%W,y=((p.y-U.cy*p.z*.9*U.z)%H+H)%H,sx=U.vx*p.z*1.6,sy=U.vy*p.z*1.6;c.globalAlpha=.16+.1*Math.sin(tt*2+p.x);
  if(Math.abs(sx)+Math.abs(sy)>2){c.strokeStyle='#cfd8ff';c.lineWidth=1;c.beginPath();c.moveTo(x,y);c.lineTo(x-sx,y-sy);c.stroke()}else c.fillRect(x,y,1.4*p.z,1.4*p.z)}c.globalAlpha=1}
 for(const o of AST){o.a+=o.va*dt;o.x=o.bx+Math.cos(o.a)*o.R;o.y=o.by+Math.sin(o.a)*o.R*o.fl;o.rot+=.01*dt}
 for(const o of ALL){if(o.vis<1&&o.rd)o.vis=Math.min(1,o.vis+.035*dt);const v=o.vis;
  o.sx=W/2+wr(o.x*K-U.cx*o.d,WW)*U.z;o.sy=H/2+wr(o.y*K-U.cy*o.d,WH)*U.z+(o.k==='ast'?0:Math.sin(tt*.8+o.x)*3*U.z);
  o.rr=(o.k==='ast'?o.s:o.r)*K*(.55+.45*o.d)*U.z*v*(2-v)*(1+.1*Math.sin(Math.PI*(o.pl||0)));if(o.pl>0)o.pl=Math.max(0,o.pl-.035*dt)}
 for(const o of ALL){const r=o.rr;if(r<1)continue;const m=r*(MARG[o.k]||3.4);if(o.sx<-m||o.sx>W+m||o.sy<-m||o.sy>H+m)continue;
  c.save();c.translate(o.sx,o.sy);
  switch(o.k){
   case 'ast':drawAst2(o,r);break;
   case 'gal':drawGal(o,r);break;
   case 'sun':if(o.tx){drawSun(o,r,tt);sunExtra(o,r)}break;
   case 'bh':drawBH(o,r,tt);break;
   case 'psr':drawPsr(o,r);break;
   case 'bin':drawBin(o,r);break;
   case 'nbl':drawNbl(o,r);break;
   default:{const dx=SUN.sx-o.sx,dy=SUN.sy-o.sy,L=Math.hypot(dx,dy)||1;drawPl(o,r,dx/L,dy/L)}}
  c.restore();c.globalAlpha=1;c.globalCompositeOperation='source-over';
  if(!tapped&&o.k!=='ast'&&o.vis===1){const q=Math.sin(tt*3+o.x);c.globalAlpha=.22+.12*q;c.strokeStyle=TH[0];c.lineWidth=1.2;c.beginPath();c.arc(o.sx,o.sy,Math.min(r,120)*1.3+5+q*3,0,7);c.stroke();c.globalAlpha=1}
  if(o.k!=='ast'){o.sa=(o.sa||0)+((o===sel?1:0)-(o.sa||0))*(1-Math.pow(.85,dt));if(o.sa>.01){c.save();c.translate(o.sx,o.sy);c.globalAlpha=o.sa;const R2=Math.min(r,200)*(1.45+(1-o.sa)*.7);c.strokeStyle=TH[0];c.lineWidth=1.6;c.rotate(tt);c.setLineDash([10,8]);c.beginPath();c.arc(0,0,R2,0,7);c.stroke();c.setLineDash([]);c.rotate(-tt*2);c.lineWidth=2.6;for(let i=0;i<4;i++){c.rotate(1.5708);c.beginPath();c.arc(0,0,R2+9,-.22,.22);c.stroke()}c.restore()}}}
 rip=rip.filter(q=>{q.t+=.035*dt;if(q.t>=1)return false;if(q.t<0)return true;c.globalAlpha=(1-q.t)*.8;c.strokeStyle=TH[0];c.lineWidth=2;c.beginPath();c.arc(q.x,q.y,q.t*(q.s||80),0,7);c.stroke();return true});c.globalAlpha=1;
 /* comets */
 cmT-=dt/60;if(cmT<0){spawnComet();cmT=7+Math.random()*8}
 CM=CM.filter(m=>{m.x+=m.vx*dt;m.y+=m.vy*dt;m.h.push([m.x,m.y]);if(m.h.length>(Q2>0?70:40))m.h.shift();const n=m.h.length;c.globalCompositeOperation='lighter';
  for(let i=1;i<n;i++){const f=i/n;c.strokeStyle='rgba(150,200,255,'+(f*.35)+')';c.lineWidth=f*9;c.lineCap='round';c.beginPath();c.moveTo(m.h[i-1][0],m.h[i-1][1]);c.lineTo(m.h[i][0],m.h[i][1]);c.stroke();c.strokeStyle='rgba(255,255,255,'+(f*.8)+')';c.lineWidth=f*2.2;c.stroke();if(Q2>0&&i>n*.6&&Math.random()<.18)parts.push({x:m.h[i][0],y:m.h[i][1],vx:Math.random()-.5,vy:Math.random()-.5,l:.6,r:1.2,c:'#bcd8ff'})}
  gl(m.x,m.y,26,'200,225,255',.9);c.fillStyle='#fff';c.beginPath();c.arc(m.x,m.y,3.2,0,7);c.fill();c.globalCompositeOperation='source-over';return m.y<H+80&&m.x>-120});
 /* shooting stars + occasional meteor shower */
 if(Math.random()<.008)shoot.push({x:Math.random()*W,y:Math.random()*H*.5,l:1});
 if(Q2>0&&Math.random()<.0012)for(let i=0;i<7;i++)shoot.push({x:W*.3+Math.random()*W*.9,y:Math.random()*H*.45,l:.7+Math.random()*.5});
 shoot=shoot.filter(s=>{s.x-=13*dt;s.y+=5.5*dt;s.l-=.018*dt;const g=c.createLinearGradient(s.x,s.y,s.x+90,s.y-38);g.addColorStop(0,'rgba(255,255,255,'+Math.min(1,s.l)+')');g.addColorStop(1,'transparent');c.strokeStyle=g;c.lineWidth=2;c.beginPath();c.moveTo(s.x,s.y);c.lineTo(s.x+90,s.y-38);c.stroke();return s.l>0});
 const cap=Q2>0?350:150;if(parts.length>cap)parts.length=cap;
 parts=parts.filter(p=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.96;p.vy*=.96;p.l-=.02*dt;c.globalAlpha=Math.max(p.l,0);c.fillStyle=p.c;c.beginPath();c.arc(p.x,p.y,p.r*Math.max(p.l,.2),0,7);c.fill();return p.l>0});c.globalAlpha=1;
 if(welcomeOn){const tx=Math.abs(nx)+Math.abs(ny)>0?nx:Math.sin(tt*.9)*.35,ty=Math.abs(nx)+Math.abs(ny)>0?ny:Math.cos(tt*.6)*.2;hx+=(tx-hx)*.07;hy+=(ty-hy)*.07;const h=$('rh'),e=$('re'),b=$('rb');if(h){h.style.transform='translate('+hx*14+'px,'+hy*8+'px) rotate('+hx*7+'deg)';e.style.transform='translate('+hx*9+'px,'+hy*6+'px)';b.style.translate=(-hx*5)+'px 0'}}}

/* ---------- world data ---------- */
const MOONS={
 Earth:[{tex:'gray',r:.27,rad:2.1,sp:.9,a0:0}],
 Jupiter:[{tex:'io',r:.07,rad:1.7,sp:1.6,a0:0},{tex:'ice',r:.065,rad:2.1,sp:1.1,a0:2},{tex:'gray',r:.1,rad:2.7,sp:.7,a0:4},{tex:'dark',r:.09,rad:3.3,sp:.45,a0:1}],
 Saturn:[{tex:'orange',r:.12,rad:3.3,sp:.3,a0:1},{tex:'ice',r:.05,rad:2.7,sp:.6,a0:4}],
 Mars:[{tex:'gray',r:.06,rad:1.9,sp:1.2,a0:0},{tex:'gray',r:.045,rad:2.5,sp:.7,a0:3}],
 Neptune:[{tex:'ice',r:.1,rad:2.6,sp:-.35,a0:2}]};
const NEWOBJ=[
 {n:'Mercury',k:'pl',x:-640,y:-120,d:.7,r:21,spin:.003,t:['rock',{c:[[40,36,34],[96,90,84],[150,142,132],[200,192,180]],cr:1,k:7},51],f:'The smallest planet and the closest to the Sun, covered in craters like our Moon.'},
 {n:'Uranus',k:'pl',x:1150,y:-430,d:.65,r:45,spin:.005,atm:'150,230,240',ring:'thin',tilt:1.25,t:['gas',{c:[[90,170,185],[130,205,215],[165,225,230]],f:7,w:1.2,soft:1},61],f:'It rolls around the Sun on its side, tilted 98 degrees, so its poles take turns facing the Sun.'},
 {n:'Pluto',k:'pl',x:2050,y:-300,d:.5,r:17,spin:.003,t:['rock',{c:[[70,45,35],[150,110,90],[215,185,160],[240,225,210]],cr:1,k:4,heart:1},71],moons:[{tex:'gray',r:.45,rad:1.7,sp:.25,a0:1}],f:'A dwarf planet with a giant heart-shaped plain of nitrogen ice, and a huge moon called Charon.'},
 {n:'Thalassa',k:'pl',x:-1900,y:-520,d:.75,r:40,spin:.006,atm:'80,200,255',cl:1,spec:1,t:['earth',{sea:[[2,20,70],[8,80,160],[30,150,210]],land:[[60,150,90],[180,170,110],[220,220,210]],th:.66},81],f:'An imagined ocean world: deep seas, a few green islands and swirling storm clouds.'},
 {n:'Magmar',k:'pl',x:700,y:830,d:.6,r:34,spin:.004,atm:'255,110,40',t:['lava',{c:[[18,10,8],[50,28,20],[90,50,34]]},91],f:'An imagined lava world. Rivers of molten rock glow through cracks in a black crust.'},
 {n:'Aurelia',k:'pl',x:-1100,y:920,d:.85,r:54,spin:.007,atm:'210,170,255',ring:'wide',tilt:-.22,t:['gas',{c:[[90,60,140],[160,120,200],[220,190,235],[120,80,170]],f:14,w:3.5},101,1],moons:[{tex:'ice',r:.1,rad:2.9,sp:.5,a0:2}],f:'An imagined violet gas giant wrapped in wide, pale rings and a storm that never fades.'},
 {n:'Cryos',k:'pl',x:1750,y:830,d:.55,r:30,spin:.004,atm:'170,220,255',t:['rock',{c:[[120,150,190],[180,210,235],[225,240,250],[250,252,255]],cr:1,k:3},111],f:'An imagined frozen world of blue ice, scarred by ancient impact craters.'},
 {n:'Sandara',k:'pl',x:-250,y:1060,d:.65,r:38,spin:.005,atm:'255,170,90',t:['rock',{c:[[110,55,25],[190,110,50],[225,165,95],[245,210,150]],k:2},121],moons:[{tex:'gray',r:.12,rad:2.2,sp:.8,a0:0},{tex:'orange',r:.08,rad:3,sp:.5,a0:3}],f:'An imagined desert planet with two moons chasing each other across an orange sky.'},
 {n:'Andromeda',k:'gal',gt:'spiral',x:-1950,y:150,d:.28,r:170,tilt:.36,ang:-.6,sp:.05,seed:5,f:'Our nearest big galaxy, 2.5 million light-years away. It is slowly falling toward the Milky Way.'},
 {n:'Whirlpool Galaxy',k:'gal',gt:'grand',x:880,y:-900,d:.3,r:135,tilt:.85,ang:.5,sp:.07,seed:7,f:'A classic grand-design spiral with a small companion galaxy tugging at one of its arms.'},
 {n:'NGC 1300',k:'gal',gt:'bar',x:-700,y:-1000,d:.25,r:140,tilt:.62,ang:.3,sp:-.05,seed:9,f:'A barred spiral galaxy: a straight bar of stars feeds two sweeping spiral arms.'},
 {n:'Sombrero Galaxy',k:'gal',gt:'edge',x:1900,y:520,d:.32,r:125,tilt:1,ang:-.2,sp:0,seed:11,f:'Seen edge-on, a bright bulge sits inside a dark dust lane that looks like a hat brim.'},
 {n:'M87',k:'gal',gt:'ellip',x:300,y:1250,d:.22,r:105,tilt:.8,ang:.4,sp:0,seed:13,f:'A giant elliptical galaxy. Its central black hole was the first ever photographed.'},
 {n:'Antennae Galaxies',k:'gal',gt:'merge',x:-1550,y:-980,d:.27,r:150,tilt:.75,ang:.2,sp:.02,seed:15,f:'Two galaxies crashing together, throwing out long tails of stars and lighting up new star clusters.'},
 {n:'Crab Pulsar',k:'psr',x:-300,y:-780,d:.8,r:18,f:'The spinning core of a star that exploded in 1054. It flashes about 30 times every second.'},
 {n:'Alpha Centauri',k:'bin',x:1450,y:-780,d:.7,r:24,f:'The closest star system to the Sun. Two Sun-like stars circle each other every 80 years (sped up here).'},
 {n:'Orion Nebula',k:'nbl',x:200,y:-1150,d:.4,r:230,nc:[[255,90,150],[90,150,255]],seed:3,f:'A glowing stellar nursery where new stars are being born, visible to the naked eye in Orion.'},
 {n:'Eagle Nebula',k:'nbl',x:-1300,y:1150,d:.4,r:210,nc:[[60,230,190],[255,170,80]],seed:8,f:'Home of the Pillars of Creation, towers of gas and dust several light-years tall.'}];
const NEWINFO={
 'Mercury':['Rocky planet','#d6d3d1','#9ca3af','Diameter|4,879 km','From Sun|57.9M km','Day|59 Earth days','Surface|-180 to 430 °C'],
 'Uranus':['Ice giant','#67e8f9','#a5f3fc','Diameter|50,724 km','From Sun|2.87B km','Day|17 hours','Tilt|98° sideways'],
 'Pluto':['Dwarf planet','#fde68a','#fca5a5','Diameter|2,377 km','From Sun|5.9B km','Year|248 Earth years','Moons|5'],
 'Thalassa':['Imagined world','#38bdf8','#2dd4bf','Type|Ocean planet','Surface|96% water','Clouds|Always stormy','Moons|0'],
 'Magmar':['Imagined world','#fb923c','#ef4444','Type|Lava planet','Surface|1,200 °C','Crust|Cracked basalt','Glow|Visible at night'],
 'Aurelia':['Imagined world','#c4b5fd','#e879f9','Type|Ringed gas giant','Rings|Wide, pale violet','Moons|1','Storm|Permanent'],
 'Cryos':['Imagined world','#bae6fd','#93c5fd','Type|Ice planet','Surface|-190 °C','Craters|Thousands','Air|Thin and cold'],
 'Sandara':['Imagined world','#fdba74','#f59e0b','Type|Desert planet','Surface|Dunes and rock','Moons|2','Sky|Orange'],
 'Andromeda':['Spiral galaxy','#a5b4fc','#f0abfc','Width|~220,000 ly','From us|2.5M ly','Stars|~1 trillion','Future|Merges with us'],
 'Whirlpool Galaxy':['Spiral galaxy','#93c5fd','#f9a8d4','Width|~76,000 ly','From us|23M ly','Also known as|M51','Companion|NGC 5195'],
 'NGC 1300':['Barred spiral','#fcd34d','#93c5fd','Width|~110,000 ly','From us|61M ly','Feature|Central bar','Arms|2 main arms'],
 'Sombrero Galaxy':['Edge-on galaxy','#fde68a','#fb923c','Width|~50,000 ly','From us|29M ly','Also known as|M104','Feature|Dust lane'],
 'M87':['Elliptical galaxy','#fcd34d','#fb923c','From us|53M ly','Type|Giant elliptical','Black hole|~6.5B Suns','Feature|Jet of plasma'],
 'Antennae Galaxies':['Colliding galaxies','#93c5fd','#f472b6','From us|~45M ly','Event|Collision','Tails|Long star streams','Result|Star bursts'],
 'Crab Pulsar':['Neutron star','#93c5fd','#c4b5fd','Spin|~30 times/second','Born|Supernova, 1054','Distance|6,500 ly','Size|~20 km wide'],
 'Alpha Centauri':['Binary star','#fcd34d','#93c5fd','Distance|4.37 ly','Stars|Two Sun-like','Orbit|Every ~80 years','Status|Nearest to Sun'],
 'Orion Nebula':['Nebula','#f9a8d4','#93c5fd','Distance|1,344 ly','Width|~24 ly','Type|Stellar nursery','Seen from|Earth by eye'],
 'Eagle Nebula':['Nebula','#5eead4','#fdba74','Distance|~7,000 ly','Feature|Pillars of Creation','Pillar height|~4 to 5 ly','Type|Star-forming']};

/* ---------- extra UI animations ---------- */
function ui(){
 const st=document.createElement('style');
 st.textContent=
 '@property --ang{syntax:"<angle>";inherits:false;initial-value:0deg}'+
 '.ib,.send,.gen,.chip,.card,.mi,.go,.ask,.fb,.ci{position:relative;overflow:hidden}'+
 '.bar::before{content:"";position:absolute;inset:-1.5px;border-radius:30px;padding:1.5px;background:conic-gradient(from var(--ang),transparent 0 55%,var(--a),var(--b),#f472b6,transparent 95%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;opacity:0;transition:opacity .4s;pointer-events:none}'+
 '.bar:focus-within::before{opacity:1;animation:angr 4s linear infinite}@keyframes angr{to{--ang:360deg}}'+
 '.card em{display:block;animation:bob 3.6s ease-in-out infinite}.card:nth-child(2) em{animation-delay:.5s}.card:nth-child(3) em{animation-delay:1s}.card:nth-child(4) em{animation-delay:1.5s}@keyframes bob{50%{transform:translateY(-5px) rotate(6deg)}}'+
 '.gen::after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.35),transparent);transform:skewX(-20deg);animation:gs 3.4s 1s infinite;pointer-events:none}'+
 '.msg.me,.msg.ai{animation-timing-function:cubic-bezier(.2,1.1,.3,1.15)}'+
 '.toast{transition:opacity .35s,transform .45s cubic-bezier(.2,1.3,.4,1)}'+
 '.mi i{transition:transform .3s cubic-bezier(.2,1.5,.4,1)}.mi:hover i{transform:rotate(-8deg) scale(1.1)}'+
 '.chip:hover{transform:translateY(-1px)}'+
 '#info::after{content:"";position:absolute;inset:-1px;border-radius:22px;border:1px solid var(--a);opacity:0;pointer-events:none}#info.on::after{animation:ipl 2.4s ease-in-out infinite}@keyframes ipl{50%{opacity:.7}}'+
 '.ask::after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.4),transparent);transform:skewX(-20deg);animation:gs 3s 1s infinite;pointer-events:none}'+
 '.rp{position:absolute;border-radius:50%;pointer-events:none;background:radial-gradient(circle,color-mix(in srgb,var(--a) 60%,#fff) 0,transparent 70%);transform:scale(0);opacity:.55;animation:rpl .6s ease-out forwards}@keyframes rpl{to{transform:scale(1);opacity:0}}'+
 '.hero p{animation:up .8s .35s both}';
 document.head.appendChild(st);
 if(!RM)document.addEventListener('pointerdown',e=>{const t=e.target.closest&&e.target.closest('.ib,.send,.gen,.chip,.card,.mi,.go,.ask,.fb,.ci');if(!t)return;
  const r=t.getBoundingClientRect(),s=Math.max(r.width,r.height)*2,p=document.createElement('span');p.className='rp';p.style.cssText='width:'+s+'px;height:'+s+'px;left:'+(e.clientX-r.left-s/2)+'px;top:'+(e.clientY-r.top-s/2)+'px';
  t.appendChild(p);setTimeout(()=>p.remove(),650)},{passive:true})}

/* ---------- setup: add objects, rebuild the asset queue, take over rendering ---------- */
function setup(){
 const by=n=>OB.find(o=>o.n===n);
 by('Earth').t[1].lights=1;by('Earth').spec=1;by('Earth').cl=1;
 by('Mars').t[1].cr=1;by('Mars').t[1].k=5;
 by('Spiral Galaxy').gt='spiral';Object.assign(by('Spiral Galaxy'),{tilt:.5,ang:.1,sp:.06,seed:3});
 Object.keys(MOONS).forEach(k=>by(k).moons=MOONS[k].map(m=>Object.assign({},m)));
 Object.assign(by('Saturn'),{ring:'sat',ro:2.45});
 OB.push(...NEWOBJ);Object.assign(INFO,NEWINFO);
 OB.forEach((o,i)=>{o.id=i;o.vis=0;o.rd=false;o.spin=o.spin||.005;o.r0=rnd0()*TAU;o.am=o.atm?o.atm.split(',').map(Number):null;
  if(o.ring&&!o.ro)o.ro=o.ring==='wide'?2.6:2.2;if(o.moons)o.moons.forEach((m,j)=>m.id=i*10+j);
  if(o.k==='gal'){o.sn={x:(rnd0()-.5)*.9,y:(rnd0()-.5)*.9,t:rnd0()*11}}
  if(o.k==='bh'||o.k==='psr'||o.k==='bin')o.rd=true});
 const cols=['#7c7468','#8a7f70','#6b6459','#968a78','#5f5850'];
 AST.forEach(o=>{o.bx=700;o.by=120;o.fl=.32;o.c=cols[(rnd0()*5)|0]});
 for(let i=0;i<(MOB?30:56);i++)AST.push({k:'ast',a:rnd0()*TAU,va:(rnd0()*.0007+.0002)*(i%2?1:-1),R:380+rnd0()*190,d:.85+rnd0()*.1,s:2.5+rnd0()*6,rot:rnd0()*6,p:Array.from({length:7},()=>.7+rnd0()*.5),bx:-900,by:520,fl:.36,c:cols[(rnd0()*5)|0]});
 /* stars with colour variety */
 stars.length=0;const ns=Math.round(W*H/(MOB?1300:1500));for(let i=0;i<ns;i++)stars.push({x:rnd0(),y:rnd0(),z:rnd0()*.85+.15,p:rnd0()*6,g:rnd0()<.65?0:rnd0()<.6?1:2});
 DU=Array.from({length:MOB?26:48},()=>({x:rnd0()*W,y:rnd0()*H,z:.8+rnd0()*1.4}));
 /* asset queue */
 ALL=[];built=false;Q.length=0;QJ=null;NB.length=0;
 OB.forEach(o=>{
  if(o.t){Q.push(()=>({g:tex2(o.t[0],o.t[1],o.t[2],o.t[3]),d:v=>{o.tx=v;o.rd=true}}));
   if(o.cl)Q.push(()=>({g:tex2('cloud',{},o.t[2]+5),d:v=>{o.cx=v}}));
   if(o.ring)Q.push(()=>({g:(function*(){yield;return mkRing(o.ring)})(),d:v=>{o.ringC=v}}))}
  if(o.k==='gal')Q.push(()=>({g:galGen(o.gt,GZ,o.seed),d:v=>{o.gimg=v;o.rd=true}}));
  if(o.k==='nbl')Q.push(()=>({g:nebGen(MOB?256:352,o.nc[0],o.nc[1],o.seed,235),d:v=>{o.nimg=v;o.rd=true}}))});
 const MS={gray:['rock',{c:[[45,45,50],[120,120,125],[190,190,195],[225,225,228]],cr:1,k:6},77],ice:['rock',{c:[[150,160,175],[200,212,225],[235,242,250],[250,252,255]],cr:1,k:3},78],
  orange:['gas',{c:[[150,90,30],[205,140,55],[235,175,80]],f:5,w:1,soft:1},79],io:['rock',{c:[[120,90,20],[200,170,50],[235,210,90],[250,240,150]],k:2},80],dark:['rock',{c:[[25,22,20],[60,54,48],[100,92,84],[140,130,120]],cr:1,k:5},81]};
 Object.keys(MS).forEach(k=>Q.push(()=>({g:tex2(MS[k][0],MS[k][1],MS[k][2],0,192),d:v=>{MT[k]=v}})));
 [[167,139,250],[34,211,238],[244,114,182]].forEach((col,i)=>Q.push(()=>({g:nebGen(MOB?256:384,col,[col[2],col[0],col[1]],10+i,140),d:v=>NB.push(v)})));
 Q.push(()=>({g:mwGen(),d:v=>{MW=v}}));
 frame=F2;pump()}

ui();setup();
})();
