// Deterministic half-turn solver. All moves and pruning data are built here.
"use strict";

const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");

const FACES = "URFDLB";
const NORMAL = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
const RIGHT = [[1,0,0],[0,0,-1],[1,0,0],[1,0,0],[0,0,1],[-1,0,0]];
const DOWN = [[0,0,1],[0,-1,0],[0,-1,0],[0,0,-1],[0,-1,0],[0,-1,0]];
const CORNER = [[0,1,2],[0,2,4],[0,4,5],[0,5,1],[3,2,1],[3,4,2],[3,5,4],[3,1,5]];
const EDGE = [[0,1],[0,2],[0,4],[0,5],[3,1],[3,2],[3,4],[3,5],[2,1],[2,4],[5,4],[5,1]];
const CP = 0, CO = 8, EP = 16, EO = 28, SIZE = 40;
const NT = 2187, NF = 2048, NS = 495, NP = 40320;
const MOVES = Array.from({length:18}, (_,m) => FACES[m/3|0] + ["","2","'"][m%3]);
const FACE = Uint8Array.from(MOVES, (_,m) => m/3|0);
const INV = Uint8Array.from(MOVES, (_,m) => m + 2 - 2*(m%3));
const P2 = [0,1,2,4,7,9,10,11,13,16];
const IN_P2 = Uint8Array.from(MOVES, (_,m) => +P2.includes(m));
const FREE = 6;

const vectorKey = v => v.join(",");
const stickerKey = (p,n) => p.join(",") + "/" + n.join(",");
function dot(a,b) { return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
function cross(a,b) { return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]; }
function spin(p,n) {
  const a=dot(p,n), x=cross(n,p);
  return [a*n[0]-x[0],a*n[1]-x[1],a*n[2]-x[2]];
}
function point(faces) {
  const p=[0,0,0];
  for(const face of faces)for(let j=0;j<3;j++)p[j]+=NORMAL[face][j];
  return p;
}
const CORNER_POS=CORNER.map(point), EDGE_POS=EDGE.map(point);
const STICKER = [], STICKER_INDEX = new Map();
for(let f=0;f<6;f++)for(let r=-1;r<=1;r++)for(let c=-1;c<=1;c++){
  const n=NORMAL[f], p=n.map((x,j)=>x+RIGHT[f][j]*c+DOWN[f][j]*r);
  STICKER_INDEX.set(stickerKey(p,n),STICKER.length);
  STICKER.push([p,n]);
}
function slots(parts,positions){
  return parts.map((faces,i)=>faces.map(f=>STICKER_INDEX.get(stickerKey(positions[i],NORMAL[f]))));
}
const CORNER_SLOT=slots(CORNER,CORNER_POS), EDGE_SLOT=slots(EDGE,EDGE_POS);
const CORNER_ID=new Int8Array(64).fill(-1), EDGE_ID=new Int8Array(64).fill(-1);
for(let i=0;i<8;i++)CORNER_ID[CORNER[i].reduce((m,f)=>m|1<<f,0)]=i;
for(let i=0;i<12;i++)EDGE_ID[EDGE[i].reduce((m,f)=>m|1<<f,0)]=i;

function facelets(s) {
  if(s.length!==54)throw new Error("cube needs 54 facelets");
  const a=Uint8Array.from(s, c=>FACES.indexOf(c));
  if(a.some(x=>x>=6))throw new Error("unknown facelet colour");
  for(let i=0;i<6;i++)if(a[9*i+4]!==i)throw new Error("incorrect centre colours");
  return a;
}

function decode(a) {
  const c=new Uint8Array(SIZE);
  let seen=0, total=0;
  for(let i=0;i<8;i++){
    const ix=CORNER_SLOT[i], a0=a[ix[0]], a1=a[ix[1]], a2=a[ix[2]];
    const k=CORNER_ID[(1<<a0)|(1<<a1)|(1<<a2)];
    if(k<0 || (seen&(1<<k)))throw new Error("invalid corners");
    const j=(a0===0||a0===3)?0:(a1===0||a1===3)?1:2;
    if(a[ix[(j+1)%3]]!==CORNER[k][1] || a[ix[(j+2)%3]]!==CORNER[k][2])
      throw new Error("reflected corner");
    seen|=1<<k; c[CP+i]=k; c[CO+i]=j; total+=j;
  }
  if(total%3)throw new Error("invalid corner orientation");
  seen=0; total=0;
  for(let i=0;i<12;i++){
    const ix=EDGE_SLOT[i], a0=a[ix[0]], a1=a[ix[1]], k=EDGE_ID[(1<<a0)|(1<<a1)];
    if(k<0 || (seen&(1<<k)))throw new Error("invalid edges");
    const j=+(a0!==EDGE[k][0]);
    seen|=1<<k; c[EP+i]=k; c[EO+i]=j; total^=j;
  }
  if(total)throw new Error("invalid edge orientation");
  return c;
}

function multiply(a,b,out) {
  for(let i=0;i<8;i++){
    const j=b[CP+i]; out[CP+i]=a[CP+j];
    const d=a[CO+j]+b[CO+i]; out[CO+i]=d>=3?d-3:d;
  }
  for(let i=0;i<12;i++){
    const j=b[EP+i];out[EP+i]=a[EP+j];out[EO+i]=a[EO+j]^b[EO+i];
  }
  return out;
}
function inverse(a){
  const b=new Uint8Array(SIZE);
  for(let i=0;i<8;i++){const j=a[CP+i];b[CP+j]=i;b[CO+j]=(3-a[CO+i])%3;}
  for(let i=0;i<12;i++){const j=a[EP+i];b[EP+j]=i;b[EO+j]=a[EO+i];}
  return b;
}
function identity(){
  const a=new Uint8Array(SIZE);
  for(let i=0;i<8;i++)a[CP+i]=i;
  for(let i=0;i<12;i++)a[EP+i]=i;
  return a;
}
function solved(a){
  for(let i=0;i<8;i++)if(a[CP+i]!==i||a[CO+i])return false;
  for(let i=0;i<12;i++)if(a[EP+i]!==i||a[EO+i])return false;
  return true;
}
const SOLVED_FACE = Uint8Array.from(STICKER, (_,i)=>i/9|0);
const TURN=[];
for(let f=0;f<6;f++){
  const n=NORMAL[f], moved=new Uint8Array(54);
  for(let i=0;i<54;i++){
    const [p,a]=STICKER[i], touch=dot(p,n)===1;
    const to=touch ? STICKER_INDEX.get(stickerKey(spin(p,n),spin(a,n))) : i;
    moved[to]=SOLVED_FACE[i];
  }
  const cw=decode(moved);
  TURN.push(cw,multiply(cw,cw,new Uint8Array(SIZE)));
  TURN.push(multiply(TURN[TURN.length-1],cw,new Uint8Array(SIZE)));
}

function transform(p,s){
  return [s.sign[0]*p[s.axis[0]],s.sign[1]*p[s.axis[1]],s.sign[2]*p[s.axis[2]]];
}
function lookup(points){return new Map(points.map((p,i)=>[vectorKey(p),i]));}
const C_POS=lookup(CORNER_POS),E_POS=lookup(EDGE_POS),N_POS=lookup(NORMAL);
function symmetry(axis,sign){
  let det=sign[0]*sign[1]*sign[2];
  for(let i=0;i<3;i++)for(let j=0;j<i;j++)if(axis[j]>axis[i])det=-det;
  const s={axis,sign,det};
  s.face=Uint8Array.from(NORMAL,p=>N_POS.get(vectorKey(transform(p,s))));
  s.cm=Uint8Array.from(CORNER_POS,p=>C_POS.get(vectorKey(transform(p,s))));
  s.em=Uint8Array.from(EDGE_POS,p=>E_POS.get(vectorKey(transform(p,s))));
  s.stick=Uint8Array.from(STICKER,([p,n])=>STICKER_INDEX.get(stickerKey(transform(p,s),transform(n,s))));
  s.move=Uint8Array.from(MOVES,(_,m)=>3*s.face[FACE[m]]+(det===1?m%3:2-m%3));
  const back=new Uint8Array(18);
  for(let m=0;m<18;m++)back[s.move[m]]=m;
  s.back=back;
  return s;
}
const AXIAL=[];
for(const axis of [[0,1,2],[2,1,0]])for(let mask=0;mask<8;mask++){
  AXIAL.push(symmetry(axis,[mask&1?-1:1,mask&2?-1:1,mask&4?-1:1]));
}
const ALL_ROTS=[AXIAL[0],symmetry([1,0,2],[-1,1,1]),symmetry([0,2,1],[1,1,-1])];
const SMUL=new Uint8Array(256), SINV=new Uint8Array(16), SMOVE=new Uint8Array(288);
for(let a=0;a<16;a++){
  SMOVE.set(AXIAL[a].move,a*18);
  for(let b=0;b<16;b++){
    const k=AXIAL.findIndex(t=>t.face.every((f,i)=>f===AXIAL[a].face[AXIAL[b].face[i]]));
    if(k<0)throw new Error("symmetry group");
    SMUL[a*16+b]=k;
    if(k===0)SINV[b]=a;
  }
}
function rotateFacelets(a,s){
  const b=new Uint8Array(54);
  for(let i=0;i<54;i++)b[s.stick[i]]=s.face[a[i]];
  return decode(b);
}

const POP=new Uint8Array(4096);
for(let i=1;i<POP.length;i++)POP[i]=POP[i>>>1]+(i&1);
const MASKS=[], MASK_ID=new Int16Array(4096).fill(-1);
for(let i=0;i<4096;i++)if(POP[i]===4){MASK_ID[i]=MASKS.length;MASKS.push(i);}
const HOME_SLICE=MASK_ID[3840];

function twist(a){
  let t=0;
  for(let i=0;i<7;i++)t=t*3+a[CO+i];
  return t;
}
function readTwist(t,o){
  let sum=0;
  for(let i=6;i>=0;i--){o[i]=t%3;sum+=o[i];t=(t/3)|0;}
  o[7]=(3-sum%3)%3;
}
function flip(a){
  let f=0;
  for(let i=0;i<11;i++)f|=a[EO+i]<<i;
  return f;
}
function slice(a){
  let r=0;
  for(let i=0;i<12;i++)if(a[EP+i]>=8)r|=1<<i;
  return MASK_ID[r];
}
function rank(a,at,n,subtract=0){
  let r=0, available=(1<<n)-1;
  for(let i=0;i<n-1;i++){
    const v=a[at+i]-subtract, k=1<<v;
    r=r*(n-i)+POP[available&(k-1)];available^=k;
  }
  return r;
}

function makeMoveTables() {
  const twistGo=new Uint16Array(NT*18), flipGo=new Uint16Array(NF*18), sliceGo=new Uint16Array(NS*18);
  const temp=new Uint8Array(8);
  for(let t=0;t<NT;t++){
    readTwist(t,temp);
    for(let m=0;m<18;m++){
      const a=TURN[m];let u=0;
      for(let j=0;j<7;j++){
        const v=temp[a[CP+j]]+a[CO+j];u=u*3+(v>=3?v-3:v);
      }
      twistGo[t*18+m]=u;
    }
  }
  const flipDelta=TURN.map(a=>flip(a));
  for(let f=0;f<NF;f++){
    const all=f|POP[f]%2<<11;
    for(let m=0;m<18;m++){
      const a=TURN[m];let r=0;
      for(let j=0;j<11;j++)r|=((all>>>a[EP+j])&1)<<j;
      flipGo[f*18+m]=r^flipDelta[m];
    }
  }
  for(let s=0;s<NS;s++){
    const mask=MASKS[s];
    for(let m=0;m<18;m++){
      let out=0;
      for(let j=0;j<12;j++)out|=(mask>>>TURN[m][EP+j]&1)<<j;
      sliceGo[s*18+m]=MASK_ID[out];
    }
  }
  return {twistGo,flipGo,sliceGo};
}

const NOT_VISITED=15;
function nibble(table,key){return (table[key>>>1]>>>((key&1)*4))&15;}
function labelNibble(table,key,value){
  const at=key>>>1,k=(key&1)*4;
  table[at]=(table[at]&~(15<<k))|(value<<k);
}

class SliceTwistFlip {
  constructor(dmax) {
    const {twistGo,flipGo,sliceGo}=makeMoveTables();
    this.twistGo=twistGo;
    const st=new Uint16Array(16*NT), se=new Uint16Array(16*4096);
    this.st=st;
    const so=new Uint16Array(16*NS), sc=new Uint16Array(16*NS);
    const ori=new Uint8Array(8), t2=new Uint8Array(8);
    for(let v=0;v<16;v++){
      const s=AXIAL[v];
      for(let t=0;t<NT;t++){
        readTwist(t,ori);
        for(let i=0;i<8;i++)t2[s.cm[i]]=s.det===1?ori[i]:(3-ori[i])%3;
        let c=0;for(let i=0;i<7;i++)c=c*3+t2[i];
        st[v*NT+t]=c;
      }
      for(let p=0;p<4096;p++){
        let q=0;
        for(let j=0;j<12;j++)q|=(p>>>j&1)<<s.em[j];
        se[v*4096+p]=q;
      }
      for(let k=0;k<NS;k++){
        so[v*NS+k]=MASK_ID[se[v*4096+MASKS[k]]];
        sc[v*NS+k]=s.axis[0]===0?0:se[v*4096+(MASKS[k]^3840)]&2047;
      }
    }
    // Classify the slice/flip part first. The small stabilizer of each
    // class is used during BFS to fill equivalent twist entries for free.
    const map=new Int32Array(NS*NF).fill(-1), repr=[], stab=[];
    this.map=map;
    for(let raw=0;raw<map.length;raw++){
      if(map[raw]>=0)continue;
      const k=raw>>>11, f=raw&2047, id=repr.length;
      repr.push(raw);
      let stabilizer=0;
      for(let s=0;s<16;s++){
        const q=so[s*NS+k]*NF+((se[s*4096+(f|POP[f]%2<<11)]&2047)^sc[s*NS+k]);
        if(q===raw)stabilizer|=1<<s;
        if(map[q]<0)map[q]=(id<<4)|SINV[s];
      }
      stab.push(stabilizer^1);
    }
    const go=new Int32Array(repr.length*18), rawOf=new Int32Array(repr.length*16);
    this.go=go;this.rawOf=rawOf;
    for(let g=0;g<repr.length;g++){
      const raw=repr[g], s=raw>>>11, f=raw&2047;
      for(let m=0;m<18;m++)go[g*18+m]=map[sliceGo[s*18+m]*NF+flipGo[f*18+m]];
      const ff=f|POP[f]%2<<11;
      for(let a=0;a<16;a++)rawOf[g*16+a]=(so[a*NS+s]<<11)|((se[a*4096+ff]&2047)^sc[a*NS+s]);
    }
    const origin=map[HOME_SLICE*NF]>>>4;
    this.home=origin;
    const table=new Uint8Array(Math.ceil(repr.length*NT/2)).fill(255);
    this.table=table;
    this.layer=dmax;this.hole=dmax+2;
    labelNibble(table,origin*NT,0);
    let queue=new Uint32Array(1048576), front=0, end=1;
    queue[0]=origin*NT;
    for(let d=1;d<=dmax;d++){
      const oldEnd=end, label=d, need=d<dmax;
      for(;front<oldEnd;front++){
        const old=queue[front], g=(old/NT)|0, t=old-g*NT;
        const a=g*18,b=t*18;
        for(let m=0;m<18;m++){
          const c=go[a+m], dest=c>>>4, edge=dest*NT;
          const to=st[(c&15)*NT+twistGo[b+m]];
          const key=edge+to;
          if(nibble(table,key)!==NOT_VISITED)continue;
          labelNibble(table,key,label);
          let sy=stab[dest];
          while(sy){
            const z=sy&-sy;sy^=z;
            labelNibble(table,edge+st[(31-Math.clz32(z))*NT+to],label);
          }
          if(need){
            if(end===queue.length){
              const bigger=new Uint32Array(queue.length*2);bigger.set(queue);queue=bigger;
            }
            queue[end++]=key;
          }
        }
      }
    }
  }
  distance(key){
    const table=this.table, d=nibble(table,key);
    if(d!==NOT_VISITED)return d;
    // One extra layer is exact on demand. This avoids materializing
    // the large frontier of states whose ninth layer is never queried.
    const g=(key/NT)|0,t=key-g*NT, a=g*18,b=t*18, go=this.go,tw=this.twistGo,st=this.st;
    const base=this.layer;
    for(let m=0;m<18;m++){
      const c=go[a+m], h=nibble(table,(c>>>4)*NT+st[(c&15)*NT+tw[b+m]]);
      if(h<=base){labelNibble(table,key,base+1);return base+1;}
    }
    labelNibble(table,key,this.hole);
    return this.hole;
  }
  location(a){
    const k=this.map[(slice(a)<<11)|flip(a)], f=k&15, g=k>>>4;
    const t=this.st[f*NT+twist(a)];
    return {g,t,f,h:this.distance(g*NT+t)};
  }
}

function permTable(n, off, subtract, list){
  let total=1;
  for(let k=2;k<=n;k++)total*=k;
  const go=new Uint16Array(total*list.length), v=new Uint8Array(n), out=new Uint8Array(n);
  for(let j=0;j<n;j++)v[j]=j;
  for(let k=0;k<total;k++){
    for(let z=0;z<list.length;z++){
      const move=TURN[list[z]];
      for(let j=0;j<n;j++)out[j]=v[move[off+j]-subtract];
      go[k*list.length+z]=rank(out,0,n);
    }
    let a=n-2;
    while(a>=0&&v[a]>=v[a+1])a--;
    if(a<0)break;
    let b=n-1;
    while(v[b]<=v[a])b--;
    const x=v[a];v[a]=v[b];v[b]=x;
    for(let l=a+1,r=n-1;l<r;l++,r--){const q=v[l];v[l]=v[r];v[r]=q;}
  }
  return go;
}

function pairDistances(a,b,bsize,bcount) {
  const size=a.length/P2.length*bsize;
  const d=new Uint8Array(size).fill(255), queue=new Uint32Array(size);
  d[0]=0;let head=0,tail=1;
  while(head<tail){
    const key=queue[head++], x=(key/bsize)|0, y=key-x*bsize;
    const off=x*bcount, off2=y*bcount, dep=d[key]+1;
    for(let m=0;m<bcount;m++){
      const u=a[off+m]*bsize+b[off2+m];
      if(d[u]===255){d[u]=dep;queue[tail++]=u;}
    }
  }
  return d;
}
class PhaseTwo {
  constructor(){
    this.c=permTable(8,CP,0,P2);
    this.e=permTable(8,EP,0,P2);
    this.s=permTable(4,EP+8,8,P2);
    this.dc=pairDistances(this.c,this.s,24,10);
    this.de=pairDistances(this.e,this.s,24,10);
  }
  alignCorners(moves){
    const simple=new Uint8Array(NP).fill(255), queue=new Uint16Array(NP);
    for(let i=0;i<NP;i++)for(let k=0;k<24;k++)simple[i]=Math.min(simple[i],this.dc[i*24+k]);
    this.minC=simple;
    this.approach=[];
    for(let b=0;b<=8;b++){
      const dist=new Uint8Array(NP).fill(255);
      let start=0,end=0;
      for(let i=0;i<NP;i++)if(simple[i]<=b){dist[i]=0;queue[end++]=i;}
      while(start<end){
        const u=queue[start++],d=dist[u]+1;
        for(let m=0;m<18;m++){
          const j=moves[u*18+m];
          if(dist[j]===255){dist[j]=d;queue[end++]=j;}
        }
      }
      this.approach.push(dist);
    }
  }
}
// Complete corner distances. Spatial conjugation has only about a thousand
// permutation representatives; orientation is transformed after picking one.
class CornerTable {
  constructor(){
    const perms=new Uint8Array(NP*8), x=new Uint8Array(8);
    for(let i=0;i<8;i++)x[i]=i;
    for(let i=0;i<NP;i++){
      perms.set(x,8*i);
      let a=6;while(a>=0&&x[a]>=x[a+1])a--;
      if(a<0)break;
      let b=7;while(x[b]<=x[a])b--;
      const v=x[a];x[a]=x[b];x[b]=v;
      for(let l=a+1,r=7;l<r;l++,r--){const z=x[l];x[l]=x[r];x[r]=z;}
    }
    const syms=[];
    for(const axis of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]])
      for(let mask=0;mask<8;mask++){
        const s=symmetry(axis,[mask&1?-1:1,mask&2?-1:1,mask&4?-1:1]);
        s.shift=Uint8Array.from(CORNER, (faces,j)=>CORNER[s.cm[j]].indexOf(s.face[faces[0]]));
        s.edgeShift=Uint8Array.from(EDGE, (faces,j)=>EDGE[s.em[j]].indexOf(s.face[faces[0]]));
        syms.push(s);
      }
    const inverseSym=syms.map(s=>syms.findIndex(t=>s.face.every((f,i)=>t.face[f]===i)));
    const ord=new Uint16Array(48*NT), raw=new Uint8Array(8), o=new Uint8Array(8);
    for(let s=0;s<48;s++){
      const m=syms[s];
      for(let t=0;t<NT;t++){
        readTwist(t,raw);
        for(let i=0;i<8;i++)o[m.cm[i]]=m.det===1?raw[i]:(3-raw[i])%3;
        let v=0;for(let i=0;i<7;i++)v=3*v+o[i];
        ord[s*NT+t]=v;
      }
    }
    const rotP=new Int32Array(NP).fill(-1), delta=new Uint16Array(NP), reps=[], stabs=[];
    const offset=(m,v)=>{
      let a=0;
      for(let j=0;j<8;j++)o[m.cm[j]]=(3+m.shift[j]-m.shift[v[j]])%3;
      for(let j=0;j<7;j++)a=3*a+o[j];
      return a;
    };
    for(let cp=0;cp<NP;cp++){
      if(rotP[cp]>=0)continue;
      const id=reps.length, p=perms.subarray(cp*8,cp*8+8), z=[];reps.push(cp);
      for(let s=0;s<48;s++){
        const m=syms[s];
        for(let j=0;j<8;j++)raw[m.cm[j]]=m.cm[p[j]];
        const v=rank(raw,0,8);
        if(v===cp&&s)z.push(s,offset(m,raw));
        if(rotP[v]<0){const inv=inverseSym[s];rotP[v]=id*64+inv;delta[v]=offset(syms[inv],raw);}
      }
      stabs.push(z);
    }
    const gray=(mod)=>{
      const r=new Uint8Array(mod*mod);
      for(let i=0;i<mod;i++)for(let j=0;j<mod;j++){
        let a=i,b=j,n=0,k=1;
        while(k<mod){n+=((a%3+b%3)%3)*k;k*=3;a=(a/3)|0;b=(b/3)|0;}
        r[i*mod+j]=n;
      }
      return r;
    };
    const loAdd=gray(81), hiAdd=gray(27);
    const lo=new Uint8Array(NT), hi=new Uint8Array(NT);
    for(let t=0;t<NT;t++){lo[t]=t%81;hi[t]=(t/81)|0;}
    const add=(a,b)=>81*hiAdd[hi[a]*27+hi[b]]+loAdd[lo[a]*81+lo[b]];
    const perm=permTable(8,CP,0,MOVES.map((_,i)=>i));
    const {twistGo}=makeMoveTables();
    const table=new Uint8Array(reps.length*NT), queue=new Uint32Array(table.length);
    let front=0,end=1;table[0]=1;
    while(front<end){
      const key=queue[front++], g=(key/NT)|0, t=key-g*NT;
      const a=reps[g]*18,b=t*18,label=table[key]+1;
      for(let m=0;m<18;m++){
        const cp=perm[a+m], sr=rotP[cp], dst=sr>>>6, base=dst*NT;
        const w=add(ord[(sr&63)*NT+twistGo[b+m]],delta[cp]);
        const k=base+w;
        if(table[k])continue;
        table[k]=label;queue[end++]=k;
        const eq=stabs[dst];
        for(let j=0;j<eq.length;j+=2)table[base+add(ord[eq[j]*NT+w],eq[j+1])]=label;
      }
    }
    this.perm=perm;this.rotP=rotP;this.delta=delta;this.ord=ord;
    this.lo=lo;this.hi=hi;this.loAdd=loAdd;this.hiAdd=hiAdd;this.table=table;
    this.syms=syms;this.stabs=stabs;
  }
  orient(s,t,b){
    const a=this.ord[s*NT+t];
    return 81*this.hiAdd[27*this.hi[a]+this.hi[b]]+this.loAdd[81*this.lo[a]+this.lo[b]];
  }
  distance(cp,t){
    const q=this.rotP[cp],a=this.ord[(q&63)*NT+t],b=this.delta[cp];
    const x=81*this.hiAdd[27*this.hi[a]+this.hi[b]]+this.loAdd[81*this.lo[a]+this.lo[b]];
    return this.table[(q>>>6)*NT+x]-1;
  }
}

function after(prev,m) {
  const f=FACE[m];
  return f!==prev && prev-f!==3;
}
const P1_LIST=Array.from({length:7},(_,p)=>Uint8Array.from(MOVES.map((_,m)=>m).filter(m=>p===FREE||after(p,m))));
const P1_END=P1_LIST.map(list=>list.filter(m=>!IN_P2[m]));
const P2_LIST=Array.from({length:7},(_,p)=>Uint8Array.from(P2.map((_,m)=>m).filter(m=>p===FREE||after(p,P2[m]))));
const P2_FIRST=Array.from({length:7},(_,p)=>Uint8Array.from(P2.map((_,m)=>m).filter(m=>FACE[P2[m]]!==p)));

function normalForm(path) {
  const blocks=[];
  for(const m of path) {
    const f=FACE[m], axis=f%3;
    if(!blocks.length||blocks[blocks.length-1][0]!==axis)blocks.push([axis,0,0]);
    const b=blocks[blocks.length-1], at=f<3?1:2;
    b[at]=(b[at]+m%3+1)&3;
    if(!b[1]&&!b[2])blocks.pop();
  }
  const out=[];
  for(const [a,b,c] of blocks){if(b)out.push(3*a+b-1);if(c)out.push(3*(a+3)+c-1);}
  return out;
}

class Search {
  constructor(p1,p2,corners){
    this.p=p1;this.q=p2;this.c=corners;this.nodes=0;
    p2.alignCorners(corners.perm);
    this.a=new Uint8Array(32);this.b=new Uint8Array(32);
    this.cubes=Array.from({length:32},()=>new Uint8Array(SIZE));
    this.cacheKeys=new Float64Array(262144).fill(-1);
    this.cacheBounds=new Uint8Array(262144);
  }
  run(root,depth,target,allowance){
    if(root.h>depth || depth+root.length>target)return null;
    this.root=root;this.maxB=target-depth-root.length;
    this.limit=this.nodes+allowance;this.result=null;
    this.cornerBound=root.tails===null || root.tails.length===1;
    this.align=this.cornerBound?this.q.approach[this.maxB]:null;
    if(this.align&&this.align[root.cp]>depth)return null;
    this.phaseOne(root.g,root.t,root.f,0,depth,FREE,root.cp);
    return this.result;
  }
  phaseOne(g,t,frame,depth,remain,prev,cp){
    if(!remain)return (!this.cornerBound||this.q.minC[cp]<=this.maxB)&&this.atBoundary(depth,prev);
    const p=this.p;
    const go=p.go, tw=p.twistGo, st=p.st, prune=p.table;
    const list=remain===1?P1_END[prev]:P1_LIST[prev];
    const part=g*18, bend=t*18, fbase=frame*18, room=remain-1, bound=room+this.maxB;
    const cc=this.c, cpbase=cp*18, cornerBound=this.cornerBound, align=this.align;
    const check=room<p.hole, extend=room>p.layer;
    for(let i=0;i<list.length;i++){
      if(this.nodes>=this.limit)return false;
      this.nodes++;
      const m=list[i], q=SMOVE[fbase+m];
      const c=go[part+q], u=c>>>4, s=c&15;
      const x=st[s*NT+tw[bend+q]];
      const key=u*NT+x;
      if(check){
        const v=nibble(prune,key);
        if(v>room&&(!extend||v!==NOT_VISITED||p.distance(key)>room))continue;
      }
      const nextFrame=SMUL[s*16+frame], pc=cornerBound?cc.perm[cpbase+m]:0;
      if((align&&align[pc]>room)||(cornerBound&&bound<11&&cc.distance(pc,st[SINV[nextFrame]*NT+x])>bound))continue;
      this.a[depth]=m;
      if(this.phaseOne(u,x,nextFrame,depth+1,room,FACE[m],pc))return true;
    }
    return false;
  }
  atBoundary(depth,prev){
    const root=this.root;
    let core=root.cube;
    for(let i=0;i<depth;i++)core=multiply(core,TURN[this.a[i]],this.cubes[i]);
    if(root.tails===null)return this.close(core,depth,prev,[]);
    for(const [product,tail] of root.tails){
      if(this.close(multiply(product,core,this.cubes[31]),depth,prev,tail))return true;
      if(this.nodes>=this.limit)break;
    }
    return false;
  }
  close(cube,depth,prev,tail){
    const bound=this.maxB;
    const c=rank(cube,CP,8), s=rank(cube,EP+8,4,8);
    const q=this.q, h0=q.dc[c*24+s];
    if(h0>bound)return false;
    const e=rank(cube,EP,8);
    const h=Math.max(h0,q.de[e*24+s]);
    if(h>bound)return false;
    const key=((c*NP+e)*24+s)*7+prev;
    const k=(Math.imul(c,73856093)^Math.imul(e,19349663)^Math.imul(s*7+prev,83492791))&(this.cacheKeys.length-1);
    let floor=h;
    if(this.cacheKeys[k]===key)floor=Math.max(floor,this.cacheBounds[k]);
    for(let d=floor;d<=bound;d++){
      if(this.phaseTwo(c,e,s,d,0,prev)){
        const root=this.root;
        const path=Array.from(this.a.subarray(0,depth));
        for(let i=0;i<d;i++)path.push(this.b[i]);
        for(const m of tail)path.push(m);
        if(root.rev){path.reverse();for(let i=0;i<path.length;i++)path[i]=INV[path[i]];}
        this.result=normalForm(path.map(m=>root.sym.back[m]));
        return true;
      }
      if(this.nodes>=this.limit)return false;
      this.cacheKeys[k]=key;this.cacheBounds[k]=d+1;
    }
    return false;
  }
  phaseTwo(c,e,s,remain,depth,prev){
    if(remain===0)return (c|e|s)===0;
    const q=this.q, cg=q.c, eg=q.e, sg=q.s, dc=q.dc, de=q.de;
    const a=c*10,b=e*10,f=s*10,goal=remain-1;
    const list=(depth===0?P2_FIRST:P2_LIST)[prev];
    for(let i=0;i<list.length;i++){
      if(this.nodes>=this.limit)return false;
      this.nodes++;
      const m=list[i], j=sg[f+m], x=cg[a+m], y=eg[b+m];
      if(dc[x*24+j]>goal || de[y*24+j]>goal)continue;
      const move=P2[m];this.b[depth]=move;
      if(this.phaseTwo(x,y,j,goal,depth+1,FACE[move]))return true;
    }
    return false;
  }
}

function conjugate(a,s) {
  const out=new Uint8Array(SIZE);
  for(let i=0;i<8;i++){
    const dst=s.cm[i], piece=a[CP+i];
    const x=CORNER[dst].indexOf(s.face[CORNER[i][0]]);
    const y=CORNER[s.cm[piece]].indexOf(s.face[CORNER[piece][0]]);
    out[CP+dst]=s.cm[piece];out[CO+dst]=(6+x-y+s.det*a[CO+i])%3;
  }
  for(let i=0;i<12;i++){
    const dst=s.em[i], piece=a[EP+i];
    const x=+(EDGE[dst][0]!==s.face[EDGE[i][0]]);
    const y=+(EDGE[s.em[piece]][0]!==s.face[EDGE[piece][0]]);
    out[EP+dst]=s.em[piece];out[EO+dst]=a[EO+i]^x^y;
  }
  return out;
}

// Complete neighbourhood of the solved cube, represented by move words
// modulo spatial conjugation. The key is only an index: every proposed
// match is replayed on the actual cube, so projection collisions are safe.
class ShortWords {
  constructor(radius,corners) {
    this.radius=radius;
    this.c=corners;
    const slots=1<<(radius===7?22:19);
    this.key=new Float64Array(slots);this.head=new Uint32Array(slots);
    this.word=new Uint32Array(slots);this.next=new Uint32Array(slots);
    this.count=0;
    const moves=new Uint8Array(radius), stack=Array.from({length:radius+1},()=>new Uint8Array(SIZE));
    stack[0]=identity();
    const syms=corners.syms;
    const build=(d,prev,stabilizer)=>{
      this.add(stack[d],moves,d);
      if(d===radius)return;
      for(const m of P1_LIST[prev]){
        let rest=stabilizer;
        if(stabilizer.length>1){
          let first=m;
          for(const j of stabilizer)first=Math.min(first,syms[j].move[m]);
          if(first!==m)continue;
          rest=stabilizer.filter(j=>syms[j].move[m]===m);
        }
        moves[d]=m;
        multiply(stack[d],TURN[m],stack[d+1]);
        build(d+1,FACE[m],rest);
      }
    };
    build(0,FREE,syms.map((_,i)=>i));
  }
  slot(corner,edge,k){
    let h=Math.imul(corner,0x9e3779b1)^Math.imul(edge,0x85ebca6b);
    h=Math.imul(h^(h>>>16),0x7feb352d);
    const mask=this.key.length-1;
    let i=(h^(h>>>15))&mask;
    while(this.key[i]&&this.key[i]!==k)i=(i+1)&mask;
    return i;
  }
  add(cube,word,len){
    const c=this.c, cp=rank(cube,CP,8), q=c.rotP[cp], iso=q&63, s=c.syms[iso];
    const corner=(q>>>6)*NT+c.orient(iso,twist(cube),c.delta[cp]);
    let mask=0, f=0, code=1;
    for(let i=0;i<12;i++){
      const dst=s.em[i], p=cube[EP+i];
      if(s.em[p]>=8)mask|=1<<dst;
      f|=(cube[EO+i]^s.edgeShift[i]^s.edgeShift[p])<<dst;
    }
    const edge=(MASK_ID[mask]<<11)|(f&2047), k=corner*1048576+edge+1;
    for(let i=0;i<len;i++)code=code*18+s.move[word[i]];
    const b=this.slot(corner,edge,k);
    for(let q=this.head[b];q;q=this.next[q])if(this.word[q]===code)return;
    const x=++this.count;
    if(x>=this.word.length)throw new Error("short-word capacity");
    this.key[b]=k;this.word[x]=code;this.next[x]=this.head[b];this.head[b]=x;
  }
}

class ExactSearch {
  constructor(p1,corners,words){
    this.p=p1;this.c=corners;this.w=words;this.nodes=0;
    this.path=new Uint8Array(24);
    this.cubes=Array.from({length:28},()=>new Uint8Array(SIZE));
    this.ax=new Uint8Array(48);this.iso=new Uint8Array(48);
    this.comb=new Uint8Array(48*48);
    this.moves=new Uint8Array(3*16*18);
    const syms=corners.syms;
    for(let i=0;i<48;i++){
      const s=syms[i];
      for(let j=0;j<48;j++){
        const t=syms[j];
        this.comb[i*48+j]=syms.findIndex(u=>u.face.every((f,k)=>f===s.face[t.face[k]]));
      }
      let found=false;
      for(let ax=0;ax<3;ax++)for(let z=0;z<16;z++){
        if(s.face.every((f,k)=>f===AXIAL[z].face[ALL_ROTS[ax].face[k]])){
          this.ax[i]=ax;this.iso[i]=z;found=true;
        }
      }
      if(!found)throw new Error("axis decomposition");
    }
    for(let a=0;a<3;a++)for(let k=0;k<16;k++)for(let m=0;m<18;m++)
      this.moves[(a*16+k)*18+m]=SMOVE[k*18+ALL_ROTS[a].move[m]];
  }
  run(cube,max,allowance){
    this.start=cube;this.result=null;this.stop=this.nodes+allowance;
    const init=ALL_ROTS.map((s,i)=>this.p.location(i===0?cube:conjugate(cube,s)));
    if(init.some(x=>x.h>max))return null;
    const cp=rank(cube,CP,8), t=twist(cube);
    if(this.c.distance(cp,t)>max)return null;
    const [a,b,c]=init.map(x=>(x.g*NT+x.t)*16+x.f);
    this.dfs(a,b,c,cp,t,max,0,FREE);
    return this.result;
  }
  dfs(k0,k1,k2,cp,ct,left,depth,prev){
    if(left<=this.w.radius)return this.meet(k0,k1,k2,cp,ct,left,depth);
    if(cp===0&&ct===0&&nibble(this.p.table,k0>>>4)===0&&this.meet(k0,k1,k2,cp,ct,0,depth))return true;
    const p=this.p, cc=this.c, go=p.go, tw=p.twistGo, st=p.st;
    const list=P1_LIST[prev], room=left-1, check=room<p.hole, extend=room>p.layer;
    const tab=p.table, cpbase=cp*18, ctbase=ct*18;
    const l0=k0>>>4,l1=k1>>>4,l2=k2>>>4;
    const i0=(l0/NT)|0,i1=(l1/NT)|0,i2=(l2/NT)|0;
    const g0=i0*18,g1=i1*18,g2=i2*18;
    const t0=(l0-i0*NT)*18,t1=(l1-i1*NT)*18,t2=(l2-i2*NT)*18;
    const u0=k0&15,u1=k1&15,u2=k2&15,m0=u0*18,m1=(16+u1)*18,m2=(32+u2)*18;
    const mm=this.moves;
    for(let i=0;i<list.length;i++){
      if(this.nodes>=this.stop)return false;
      this.nodes++;
      const m=list[i], np=cc.perm[cpbase+m], nt=tw[ctbase+m];
      if(room<11&&cc.distance(np,nt)>room)continue;
      const a=mm[m0+m], j0=go[g0+a], s0=j0&15;
      const v0=(j0>>>4)*NT+st[s0*NT+tw[t0+a]];
      if(check){
        const h=nibble(tab,v0);
        if(h>room&&(!extend||h!==NOT_VISITED||p.distance(v0)>room))continue;
      }
      const b=mm[m1+m], j1=go[g1+b], s1=j1&15;
      const v1=(j1>>>4)*NT+st[s1*NT+tw[t1+b]];
      if(check){
        const h=nibble(tab,v1);
        if(h>room&&(!extend||h!==NOT_VISITED||p.distance(v1)>room))continue;
      }
      const c=mm[m2+m], j2=go[g2+c], s2=j2&15;
      const v2=(j2>>>4)*NT+st[s2*NT+tw[t2+c]];
      if(check){
        const h=nibble(tab,v2);
        if(h>room&&(!extend||h!==NOT_VISITED||p.distance(v2)>room))continue;
      }
      this.path[depth]=m;
      if(this.dfs(v0*16+SMUL[s0*16+u0],v1*16+SMUL[s1*16+u1],v2*16+SMUL[s2*16+u2],
                  np,nt,room,depth+1,FACE[m]))return true;
    }
    return false;
  }
  meet(k0,k1,k2,cp,tw,left,d){
    const cc=this.c,w=this.w, p=this.p;
    const q=cc.rotP[cp], rep=q>>>6, sym=q&63;
    const t=cc.orient(sym,tw,cc.delta[cp]), inv=cc.stabs[rep], high=rep*NT;
    let core=null;
    const limit=Math.pow(18,left+1);
    for(let j=-2;j<inv.length;j+=2){
      const frame=j<0?sym:this.comb[inv[j]*48+sym];
      const corner=high+(j<0?t:cc.orient(inv[j],t,inv[j+1]));
      const axis=this.ax[frame];
      const k=axis===0?k0:axis===1?k1:k2;
      const group=((k>>>4)/NT)|0, b=SMUL[this.iso[frame]*16+SINV[k&15]];
      const edge=p.rawOf[group*16+b];
      const h=w.slot(corner,edge,corner*1048576+edge+1);
      for(let q=w.head[h];q;q=w.next[q]){
        if(w.key[h]!==corner*1048576+edge+1)break;
        let code=w.word[q];
        if(code>=limit)continue;
        if(!core){
          core=this.start;
          for(let i=0;i<d;i++)core=multiply(core,TURN[this.path[i]],this.cubes[i]);
        }
        const map=cc.syms[frame].back;
        let a=core, s=0;
        for(let v=code;v>1;v=(v/18)|0)a=multiply(a,TURN[map[INV[v%18]]],this.cubes[25+(s++&1)]);
        if(!solved(a))continue;
        const ans=Array.from(this.path.subarray(0,d));
        for(;code>1;code=(code/18)|0)ans.push(map[INV[code%18]]);
        this.result=normalForm(ans);
        return true;
      }
    }
    return false;
  }
}

function variants(face,p1){
  const all=[];
  for(const sym of ALL_ROTS){
    const cube=rotateFacelets(face,sym);
    all.push({cube,sym,rev:false,length:0,tails:null,cp:rank(cube,CP,8),...p1.location(cube)});
    const back=inverse(cube);
    all.push({cube:back,sym,rev:true,length:0,tails:null,cp:rank(back,CP,8),...p1.location(back)});
  }
  return all;
}

function endings(root,p1,max){
  const result=[root], path=new Uint8Array(max), seen=new Map(), moved=new Uint8Array(SIZE);
  const stack=Array.from({length:max+1},()=>new Uint8Array(SIZE));
  stack[0]=identity();
  function visit(len,prev){
    if(len){
      const prod=stack[len];
      multiply(prod,root.cube,moved);
      const loc=p1.location(moved), key=((loc.g*NT+loc.t)*16+loc.f)*4+len;
      let v=seen.get(key);
      if(!v){
        v={cube:root.cube,sym:root.sym,rev:root.rev,length:len,tails:[],cp:rank(moved,CP,8),...loc};
        seen.set(key,v);result.push(v);
      }
      v.tails.push([prod.slice(),Array.from(path.subarray(0,len))]);
    }
    if(len===max)return;
    for(const m of P1_LIST[prev]){
      if(len===0&&IN_P2[m])continue;
      path[len]=m;
      multiply(stack[len],TURN[m],stack[len+1]);
      visit(len+1,FACE[m]);
    }
  }
  visit(0,FREE);
  return result;
}

// Many different tails are in the same left coset of G1. Their phase-one
// prefixes are identical: (C1 * g) and (C2 * g) are in the same coset iff
// C1 and C2 are. Build these tail classes once, then apply each input's
// right action directly to the three phase-one coordinates.
class TailClasses {
  constructor(max){
    const {twistGo,flipGo,sliceGo}=makeMoveTables();
    this.level=Array(max+1).fill(null);
    let last=new Uint32Array(6);
    for(const m of P1_END[FREE])last[FACE[m]]++;
    for(let d=1;d<=max;d++){
      const n=last.reduce((a,b)=>a+b,0);
      if(d>=4){
        let cap=32;while(cap<1.12*n)cap*=2;
        this.level[d]={
          hash:new Uint32Array(cap), keys:new Uint32Array(Math.min(n+1,cap>>>1)),
          heads:new Uint32Array(Math.min(n+1,cap>>>1)),
          words:new Uint32Array(n+1), links:new Uint32Array(n+1), groups:0, count:0, len:d,
        };
      }
      const next=new Uint32Array(6);
      for(let f=0;f<6;f++)for(const m of P1_LIST[f])next[FACE[m]]+=last[f];
      last=next;
    }
    const generate=(d,face,t,f,s,word)=>{
      if(d>=4)this.put(this.level[d],((s<<11)|f)*NT+t,word);
      if(d===max)return;
      for(const m of (d?P1_LIST:P1_END)[face]){
        generate(d+1,FACE[m],twistGo[t*18+m],flipGo[f*18+m],sliceGo[s*18+m],word*18+m);
      }
    };
    generate(0,FREE,0,0,HOME_SLICE,1);
    for(const t of this.level)if(t)t.hash=null;
    this.pool=[];
    this.solved=identity();
    this.scratch=[new Uint8Array(SIZE),new Uint8Array(SIZE)];
    this.joined=new Uint8Array(SIZE);
    this.candidate={cube:null,sym:null,rev:false,length:0,tails:[],cp:0,g:0,t:0,f:0,h:0};
  }
  put(tab,key,word){
    const hash=tab.hash, mask=hash.length-1;
    let h=Math.imul(key^(key>>>16),0x45d9f3b);
    h=Math.imul(h^(h>>>16),0x45d9f3b);
    let p=(h^(h>>>16))&mask;
    while(hash[p]&&tab.keys[hash[p]-1]!==key)p=(p+1)&mask;
    if(!hash[p]){
      const g=tab.groups++;
      if(g===tab.keys.length){
        const a=new Uint32Array(g*2),b=new Uint32Array(g*2);
        a.set(tab.keys);b.set(tab.heads);tab.keys=a;tab.heads=b;
      }
      tab.keys[g]=key;hash[p]=g+1;
    }
    const k=hash[p]-1, row=++tab.count;
    tab.words[row]=word;tab.links[row]=tab.heads[k];tab.heads[k]=row;
  }
  close(tab,id,root,g,t,f,h){
    const candidate=this.candidate, tails=candidate.tails, pool=this.pool;
    let count=0;
    for(let row=tab.heads[id];row;row=tab.links[row]){
      const pair=pool[count]||(pool[count]=[new Uint8Array(SIZE),[]]);
      const path=pair[1];
      path.length=tab.len;
      let word=tab.words[row];
      for(let j=tab.len-1;j>=0;j--){path[j]=word%18;word=(word/18)|0;}
      let a=this.solved;
      for(let j=0;j<path.length;j++)a=multiply(a,TURN[path[j]],this.scratch[j&1]);
      pair[0].set(a);
      tails[count++]=pair;
    }
    tails.length=count;
    candidate.cp=count===1?rank(multiply(tails[0][0],root.cube,this.joined),CP,8):0;
    candidate.cube=root.cube;candidate.sym=root.sym;candidate.rev=root.rev;
    candidate.length=tab.len;candidate.g=g;candidate.t=t;candidate.f=f;candidate.h=h;
    return candidate;
  }
}

function rightAction(a) {
  const t=new Uint16Array(NT), f=new Uint16Array(NF), s=new Uint16Array(NS), at=new Uint8Array(8);
  for(let y=0;y<NT;y++){
    readTwist(y,at);
    let x=0;
    for(let i=0;i<7;i++){const q=at[a[CP+i]]+a[CO+i];x=3*x+(q>=3?q-3:q);}
    t[y]=x;
  }
  const d=flip(a);
  for(let y=0;y<NF;y++){
    const all=y|POP[y]%2<<11;
    let x=0;
    for(let i=0;i<11;i++)x|=(all>>>a[EP+i]&1)<<i;
    f[y]=x^d;
  }
  for(let y=0;y<NS;y++){
    let x=0;
    for(let i=0;i<12;i++)x|=(MASKS[y]>>>a[EP+i]&1)<<i;
    s[y]=MASK_ID[x];
  }
  return {t,f,s};
}

function deepImprove(job,search,catalog,allowance,upper=18,margin=3,stopLength=14){
  const buckets=Array.from({length:48},()=>[]);
  const p=search.p, limit=Math.min(job.best.length-1,upper), stop=search.nodes+allowance;
  const actions=job.roots.map(r=>rightAction(r.cube));
  const locate=(u,v)=>{
    const raw=(v/NT)|0, t0=v-raw*NT;
    const k=p.map[(u.s[raw>>>11]<<11)|u.f[raw&2047]], g=k>>>4, f=k&15;
    const t=p.st[f*NT+u.t[t0]];
    return (g*NT+t)*16+f;
  };
  for(let ix=0;ix<6;ix++){
    const u=actions[ix];
    for(let len=4;len<catalog.level.length;len++){
      const lev=catalog.level[len], cap=Math.min(limit-len-margin,len===6?8:11);
      if(cap<0)continue;
      const base=((len-4)*6+ix)*4;
      for(let id=0;id<lev.groups;id++){
        const hx=locate(u,lev.keys[id]), key=hx>>>4;
        const h=cap<=p.layer?nibble(p.table,key):p.distance(key);
        if(h>cap)continue;
        const z=(h+len)*2+(len>=6?1:0);
        const code=id*128+base;
        buckets[z].push(code);
        if(h+1<=cap)buckets[z+5].push(code+1);
        if(h+2<=cap)buckets[z+10].push(code+2);
      }
    }
  }
  for(const bucket of buckets)for(const code of bucket){
    if(search.nodes>=stop||job.best.length<=stopLength)return;
    const id=code>>>7, group=(code&127)>>>2, ix=group%6;
    const lev=catalog.level[4+((group/6)|0)], root=job.roots[ix];
    const k=locate(actions[ix],lev.keys[id]), key=k>>>4, g=(key/NT)|0, h=nibble(p.table,key);
    const d=h+(code&3);
    let target=Math.min(job.best.length-1,upper);
    if(d+lev.len+margin>target)continue;
    const cube=catalog.close(lev,id,root,g,key-g*NT,k&15,h);
    while(search.nodes<stop){
      const ans=search.run(cube,d,target,stop-search.nodes);
      if(!ans||ans.length>=job.best.length)break;
      job.best=ans;
      if(job.best.length<=stopLength)return;
      target=Math.min(job.best.length-1,upper);
      if(d+lev.len+margin>target)break;
    }
  }
}

function validate(cube,path){
  let a=cube,b=new Uint8Array(SIZE),c=new Uint8Array(SIZE);
  for(const m of path){multiply(a,TURN[m],b);a=b;b=c;c=a;}
  return solved(a);
}

function shortenWindows(job,exact,budget){
  const cap=exact.nodes+budget;
  const sizes=[9,11,13,14,10,12,8,7];
  for(;;){
    if(job.best.length<=14||exact.nodes>=cap)return;
    let changed=false;
    for(const size of sizes){
      const path=job.best;
      if(size>=path.length)continue;
      const intervals=Array.from({length:path.length-size+1},(_,i)=>i);
      intervals.sort((a,b)=>Math.abs(2*a+size-path.length)-Math.abs(2*b+size-path.length)||a-b);
      for(const start of intervals){
        if(exact.nodes>=cap)return;
        let a=identity(),b=new Uint8Array(SIZE);
        for(let i=start;i<start+size;i++){multiply(a,TURN[path[i]],b);const x=a;a=b;b=x;}
        const q=exact.run(inverse(a),size-1,Math.min(150000,cap-exact.nodes));
        if(!q)continue;
        job.best=normalForm(path.slice(0,start).concat(q,path.slice(start+size)));
        changed=true;
        break;
      }
      if(changed)break;
    }
    if(!changed)return;
  }
}

function firstSolution(job,search){
  const order=job.roots.slice().sort((a,b)=>a.h-b.h);
  for(let extra=0;extra<6;extra++){
    for(const root of order){
      const d=root.h+extra;
      if(d>13)continue;
      const ans=search.run(root,d,extra<2?24:30,1200000);
      if(ans)return ans;
    }
  }
  // G1 can be reached in at most twelve turns. This only runs on unusual
  // inputs if the bounded quick pass did not reach its boundary.
  for(let d=0;d<=12;d++){
    const ans=search.run(order[0],d,32,20000000);
    if(ans)return ans;
  }
  throw new Error("no solution");
}

function improve(job,search,allowance,upper=18,floor=14){
  if(job.best.length<=floor||allowance<=0)return;
  const queue=Array.from({length:112},()=>[]);
  for(const v of job.roots)for(const r of endings(v,search.p,3)){
    const tail=r.length;
    for(let a=r.h;a<=14&&a+tail<=upper;a++){
      const p=3*(a-r.h)+4*(a+tail)+tail+3*Math.max(0,a-11);
      if(p<queue.length)queue[p].push([r,a]);
    }
  }
  const start=search.nodes, end=start+allowance;
  for(let i=0;i<queue.length;i++){
    for(const [root,d] of queue[i]){
      if(search.nodes>=end||job.best.length<=floor)return;
      let target=Math.min(upper,job.best.length-1);
      if(root.length+d>target)continue;
      for(;;){
        const ans=search.run(root,d,target,end-search.nodes);
        if(!ans)break;
        if(ans.length>=job.best.length)break;
        job.best=ans;
        target=Math.min(upper,job.best.length-1);
        if(root.length+d>target||search.nodes>=end)break;
      }
    }
  }
}

function main(){
  const src=process.env.MAKEFUN_INPUT_DIR||"/input", dst=process.env.MAKEFUN_OUTPUT_DIR||"/output";
  const jobs=[];
  for(let j=1;j<=10;j++){
    const id="i"+String(j).padStart(3,"0");
    let s;
    try{s=readFileSync(join(src,id,"cube.txt"),"utf8").trim();}
    catch(e){if(e.code==="ENOENT")continue;throw e;}
    const face=facelets(s), a=decode(face), path=join(dst,id);
    mkdirSync(path,{recursive:true});
    jobs.push({id,face,a,path});
  }
  if(!jobs.length)return;
  const p1=new SliceTwistFlip(8), p2=new PhaseTwo(), corners=new CornerTable(), search=new Search(p1,p2,corners);
  for(const job of jobs){
    job.roots=variants(job.face,p1);
    job.best=firstSolution(job,search);
    output(job);
  }
  // First pass: buy a short solution with a small, equal work allowance.
  // The second pass spends its budget where shortening matters most.
  const workLimit=185000000;
  for(let i=0;i<jobs.length;i++){
    const job=jobs[i], share=Math.floor((workLimit-search.nodes)/(jobs.length-i));
    improve(job,search,Math.min(10000000,share),18,16);
    output(job);
  }
  const order=(a,b)=>b.best.length-a.best.length||(a.id<b.id?-1:1);
  const hard=jobs.filter(j=>j.best.length>=18).sort(order);
  let catalog=null;
  if(hard.length&&workLimit-search.nodes>8000000){
    catalog=new TailClasses(6);
    for(let i=0;i<hard.length;i++){
      const job=hard[i], share=Math.floor((workLimit-search.nodes-9000000)/(hard.length-i));
      if(share<=0)break;
      deepImprove(job,search,catalog,Math.min(57000000,share),18,3,16);
      output(job);
    }
  }
  // If the short-bound passes did not succeed on an instance, still seek
  // a useful improvement rather than spending everything on a proof.
  const left=jobs.filter(j=>j.best.length>18).sort(order);
  for(let i=0;i<left.length;i++){
    const job=left[i], share=Math.floor((workLimit-search.nodes)/(left.length-i));
    if(share<=0)break;
    improve(job,search,Math.min(4800000,share),21);
    output(job);
  }
  const medium=jobs.filter(j=>j.best.length===17).sort(order);
  if(medium.length&&workLimit-search.nodes>5500000){
    if(!catalog)catalog=new TailClasses(5);
    for(let i=0;i<medium.length;i++){
      const share=Math.floor((workLimit-search.nodes)/(medium.length-i));
      if(share<=500000)break;
      deepImprove(medium[i],search,catalog,Math.min(2200000,share),16,4,15);
      output(medium[i]);
    }
  }
  if(jobs.some(j=>j.best.length>14)){
    const exact=new ExactSearch(p1,corners,new ShortWords(6,corners));
    for(const job of jobs){
      shortenWindows(job,exact,750000);
      output(job);
    }
  }
}
function output(job){
  if(!validate(job.a,job.best))throw new Error("internal move validation failed for "+job.id);
  writeFileSync(join(job.path,"solution.txt"),job.best.map(m=>MOVES[m]).join(" ")+"\n");
}

main();
