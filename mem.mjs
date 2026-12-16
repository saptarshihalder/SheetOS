import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {math,lit} from './f.mjs'
import {RV,Fault} from './rv.mjs'

export const PAGE=4096, RAM=128*1024*1024, DISK=64*1024*1024, MAX_REQUEST=20000
const q=x=>'"'+String(x).replaceAll('"','""')+'"'
const dense=p=>p==='z'?'x'+'00'.repeat(PAGE):p
export function pack(bytes){
  if(bytes.length!==PAGE)throw Error('page size')
  return bytes.some(x=>x)?'x'+Buffer.from(bytes).toString('hex').toUpperCase():'z'
}
export function unpack(p){
  if(p==='z')return new Uint8Array(PAGE)
  if(!/^x[0-9A-F]{8192}$/.test(p))throw Error('page format')
  return new Uint8Array(Buffer.from(p.slice(1),'hex'))
}
export function pages(bytes,offset=0){
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('image offset')
  const out=new Map()
  for(let i=0;i<bytes.length;){const at=offset+i,p=Math.floor(at/PAGE),b=new Uint8Array(PAGE),n=Math.min(PAGE-at%PAGE,bytes.length-i);b.set(bytes.subarray(i,i+n),at%PAGE);if(b.some(x=>x))out.set(p,pack(b));i+=n}
  return out
}

function tx(request,epoch,ramPages=RAM/PAGE,diskPages=DISK/PAGE){return `
_mt,${request},_me,${epoch},_mf,SPLIT(_mt,"|",FALSE,FALSE),
_mid,IFERROR(VALUE(INDEX(_mf,1,1)),-1),_mbase,IFERROR(VALUE(INDEX(_mf,1,2)),-1),_mphase,IFERROR(INDEX(_mf,1,3),""),_mraw,IFERROR(INDEX(_mf,1,4),""),_mpatches,IF(_mraw="-","",_mraw),
_mrlist,IF(_mpatches="","~",SPLIT(_mpatches,";",FALSE,FALSE)),
_mrec,LAMBDA(_r,IFERROR(LET(_f,SPLIT(_r,",",FALSE,FALSE),_k,INDEX(_f,1,1),_p,VALUE(INDEX(_f,1,2)),_o,VALUE(INDEX(_f,1,3)),_h,INDEX(_f,1,4),_n,(LEN(_h)-1)/2,AND(REGEXMATCH(_r,"^[rd],(0|[1-9][0-9]*),(0|[1-9][0-9]*),x([0-9A-F]{2})+$"),COLUMNS(_f)=4,_p<IF(_k="r",${ramPages},${diskPages}),_o<4096,_o+_n<=4096)),FALSE)),
_mtvalid,IFERROR(AND(COLUMNS(_mf)=4,REGEXMATCH(_mt,"^[0-9]+[|][0-9]+[|][PCA][|]"),LEN(_mt)<=${MAX_REQUEST},_mid>=1,_mid<=2147483647,_mid=INT(_mid),_mbase>=0,_mbase<2147483647,_mbase=INT(_mbase),OR(_mphase="P",_mphase="C",_mphase="A"),OR(_mbase=_me,AND(_mphase="C",_mbase+1=_me)),IF(_mpatches="",TRUE,AND(COLUMNS(_mrlist)<=64,AND(MAP(_mrlist,_mrec))))),FALSE),
_midentity,TEXT(_mid,"0")&"~"&TEXT(_mbase,"0")&"~"&_mpatches`.replace(/\n/g,'')}

export function bankFormula({old='C2',seed='B2',kind='r',page='A2',request="'CPU'!$C$2",epoch="'CPU'!$D$2",ramPages=RAM/PAGE,diskPages=DISK/PAGE}={}){
  if(!['r','d'].includes(kind))throw Error('bank kind')
  return `=LET(${tx(request,epoch,ramPages,diskPages)},
_ms,IF(OR(${old}="",${old}=0),"0|"&${seed}&"|0|z|0|I|||0",${old}),_ma,SPLIT(_ms,"|",FALSE,FALSE),
_mce,VALUE(INDEX(_ma,1,1)),_mcp,INDEX(_ma,1,2),_mne,VALUE(INDEX(_ma,1,3)),_mnp,INDEX(_ma,1,4),_mlast,VALUE(INDEX(_ma,1,5)),_mst,INDEX(_ma,1,6),_mi,INDEX(_ma,1,7),
_mput,LAMBDA(_ce,_cp,_ne,_np,_id,_st,_ident,_err,TEXT(_ce,"0")&"|"&_cp&"|"&TEXT(_ne,"0")&"|"&_np&"|"&TEXT(_id,"0")&"|"&_st&"|"&_ident&"|"&_err&"|"&IF(_err="","0",TEXT(_mid,"0"))),
_mfail,LAMBDA(_why,_mput(_mce,_mcp,_mne,_mnp,_mlast,_mst,_mi,_why)),
_mprefix,${q(kind+',')}&TEXT(${page},"0")&",",_mhit,IF(_mpatches="",FALSE,OR(MAP(_mrlist,LAMBDA(_r,LEFT(_r,LEN(_mprefix))=_mprefix)))),
_mpromote,AND(_mst="C",_mne<=_me),_mold,IF(_mpromote,_mnp,_mcp),_moldEpoch,IF(_mpromote,_mne,_mce),
_mapply,LAMBDA(_p,REDUCE(IF(_p="z","x"&REPT("00",4096),_p),_mrlist,LAMBDA(_v,_r,IF(LEFT(_r,LEN(_mprefix))<>_mprefix,_v,LET(_f,SPLIT(_r,",",FALSE,FALSE),_off,VALUE(INDEX(_f,1,3)),_hex,INDEX(_f,1,4),REPLACE(_v,2+2*_off,LEN(_hex)-1,MID(_hex,2,LEN(_hex)-1))))))),
IF(OR(NOT(_mtvalid),NOT(_mhit)),_ms,
IF(_mid=_mlast,IF(_midentity<>_mi,_mfail("identity"),SWITCH(_mphase,
"P",IF(OR(_mst="P",_mst="C"),_mput(_mce,_mcp,_mne,_mnp,_mlast,_mst,_mi,""),_mfail("aborted")),
"C",IF(OR(_mst="P",_mst="C"),_mput(_mce,_mcp,_mne,_mnp,_mlast,"C",_mi,""),_mfail("unprepared")),
"A",IF(OR(_mst="P",_mst="A"),_mput(_mce,_mcp,_mne,"z",_mlast,"A",_mi,""),_mfail("committed")),_mfail("phase"))),
IF(_mid<_mlast,_mfail("stale"),IF(_mphase<>"P",_mfail("unprepared"),IF(OR(_mst="P",AND(_mst="C",_mne>_me)),_mfail("busy"),IF(_moldEpoch>_mbase,_mfail("epoch"),_mput(_moldEpoch,_mold,_mbase+1,_mapply(_mold),_mid,"P",_midentity,""))))))))`.replace(/\n/g,'')
}

export function ackFormula(state='C2'){return `=LET(_s,SPLIT(${state},"|",FALSE,FALSE),IF(INDEX(_s,1,8)="",INDEX(_s,1,5),IFERROR(INDEX(_s,1,9),INDEX(_s,1,5)))&"|"&INDEX(_s,1,3)&"|"&IF(INDEX(_s,1,8)="",INDEX(_s,1,6),"F")&"|"&INDEX(_s,1,8))`}

export function memory({ram="'RAM'!$C$2:$C$32769",disk="'DISK'!$C$2:$C$16385",ramSeed="'RAM'!$B$2:$B$32769",diskSeed="'DISK'!$B$2:$B$16385",epoch='_epoch',ramPages=RAM/PAGE,diskPages=DISK/PAGE}={}){return `
_mpage,LAMBDA(_k,_p,IFERROR(LET(_raw,IF(_k="r",INDEX(${ram},_p+1,1),INDEX(${disk},_p+1,1)),_seed,IF(_k="r",INDEX(${ramSeed},_p+1,1),INDEX(${diskSeed},_p+1,1)),_s,SPLIT(IF(OR(_raw="",_raw=0),"0|"&_seed&"|0|z|0|I|||0",_raw),"|",FALSE,FALSE),_ce,VALUE(INDEX(_s,1,1)),_ne,VALUE(INDEX(_s,1,3)),IF(AND(INDEX(_s,1,6)="C",_ne<=${epoch}),INDEX(_s,1,4),IF(_ce<=${epoch},INDEX(_s,1,2),"FAULT~epoch"))),"FAULT~bank")),
_mb,LAMBDA(_k,_at,IFERROR(IF(AND(OR(_k="r",_k="d"),_at>=0,_at=INT(_at),_at<4096*IF(_k="r",${ramPages},${diskPages})),LET(_p,_mpage(_k,QUOTIENT(_at,4096)),IF(_p="z",0,IF(LEFT(_p,1)="x",HEX2DEC(MID(_p,2+2*MOD(_at,4096),2)),_p))),"FAULT~range"),"FAULT~bank")),
_mbo,LAMBDA(_k,_at,_ov,IFERROR(IF(OR(_ov="",_ov="-"),_mb(_k,_at),REDUCE(_mb(_k,_at),SPLIT(_ov,";",FALSE,FALSE),LAMBDA(_v,_r,LET(_f,SPLIT(_r,",",FALSE,FALSE),_rk,INDEX(_f,1,1),_rp,VALUE(INDEX(_f,1,2)),_ro,VALUE(INDEX(_f,1,3)),_rh,INDEX(_f,1,4),_start,_rp*4096+_ro,IF(AND(_rk=_k,_at>=_start,_at<_start+(LEN(_rh)-1)/2),HEX2DEC(MID(_rh,2+2*(_at-_start),2)),_v))))),"FAULT~overlay")),
_mro,LAMBDA(_k,_at,_n,_ov,IFERROR(IF(NOT(AND(OR(_k="r",_k="d"),OR(_n=1,_n=2,_n=4,_n=8),_at>=0,_at=INT(_at),_at+_n<=4096*IF(_k="r",${ramPages},${diskPages}))),"FAULT~range",IF(MOD(_at,_n)<>0,"FAULT~align",LET(_v,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,_mbo(_k,_at+_j,_ov))),IF(COUNT(_v)<>_n,"FAULT~bank",TEXT(SUM(MAKEARRAY(1,MIN(_n,4),LAMBDA(_row,_col,INDEX(_v,1,_col)*256^(_col-1)))),"0")&"~"&TEXT(IF(_n>4,SUM(MAKEARRAY(1,4,LAMBDA(_row,_col,INDEX(_v,1,_col+4)*256^(_col-1)))),0),"0"))))),"FAULT~bank")),
_mr,LAMBDA(_k,_at,_n,_mro(_k,_at,_n,"-")),
_mw,LAMBDA(_k,_at,_v,_n,IFERROR(IF(NOT(AND(OR(_k="r",_k="d"),OR(_n=1,_n=2,_n=4,_n=8),_at>=0,_at=INT(_at),_at+_n<=4096*IF(_k="r",${ramPages},${diskPages}))),"FAULT~range",IF(MOD(_at,_n)<>0,"FAULT~align",_k&","&TEXT(QUOTIENT(_at,4096),"0")&","&TEXT(MOD(_at,4096),"0")&",x"&TEXTJOIN("",FALSE,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,DEC2HEX(MOD(QUOTIENT(VALUE(INDEX(SPLIT(_v,"~"),1,IF(_j<4,1,2))),256^MOD(_j,4)),256),2)))))),"FAULT~value"))`.replace(/\n/g,'')}

export function transaction({request='_req',epoch='_epoch',ramAck="'RAM'!$D$2:$D$32769",diskAck="'DISK'!$D$2:$D$16385",ramPages=RAM/PAGE,diskPages=DISK/PAGE}={}){return `${tx(request,epoch,ramPages,diskPages)},
_mack,LAMBDA(_r,LET(_f,SPLIT(_r,",",FALSE,FALSE),_k,INDEX(_f,1,1),_p,VALUE(INDEX(_f,1,2)),IF(_k="r",INDEX(${ramAck},_p+1,1),INDEX(${diskAck},_p+1,1)))),
_mtfault,IF(NOT(_mtvalid),"invalid transaction",IF(_mpatches="","",TEXTJOIN(";",TRUE,MAP(_mrlist,LAMBDA(_r,IFERROR(LET(_ack,SPLIT(_mack(_r),"|",FALSE,FALSE),IF(AND(VALUE(INDEX(_ack,1,1))=_mid,INDEX(_ack,1,3)="F"),INDEX(_ack,1,4),"")),"")))))),
_mtready,LAMBDA(_phase,IFERROR(AND(_mtvalid,OR(_phase="P",_phase="C",_phase="A"),IF(_mpatches="",TRUE,AND(MAP(_mrlist,LAMBDA(_r,LET(_ack,SPLIT(_mack(_r),"|",FALSE,FALSE),AND(VALUE(INDEX(_ack,1,1))=_mid,VALUE(INDEX(_ack,1,2))=_mbase+1,OR(INDEX(_ack,1,3)=_phase,AND(_phase="P",INDEX(_ack,1,3)="C")),INDEX(_ack,1,4)=""))))))),FALSE))`.replace(/\n/g,'')}

export function overlay({read='_mr'}={}){return `
_mro,LAMBDA(_k,_at,_n,_ov,IFERROR(LET(_base,${read}(_k,_at,_n),IF(OR(_ov="",_ov="-",NOT(REGEXMATCH(_base,"^[0-9]+~[0-9]+$"))),_base,
REDUCE(_base,SPLIT(_ov,";",FALSE,FALSE),LAMBDA(_v,_r,LET(_f,SPLIT(_r,",",FALSE,FALSE),_rk,INDEX(_f,1,1),_start,VALUE(INDEX(_f,1,2))*4096+VALUE(INDEX(_f,1,3)),_hex,INDEX(_f,1,4),
_bytes,MAKEARRAY(1,_n,LAMBDA(_row,_col,LET(_a,_at+_col-1,IF(AND(_rk=_k,_a>=_start,_a<_start+(LEN(_hex)-1)/2),HEX2DEC(MID(_hex,2+2*(_a-_start),2)),MOD(_lo(_shr(_v,8*(_col-1))),256))))),
_mk(SUM(MAKEARRAY(1,MIN(_n,4),LAMBDA(_row,_col,INDEX(_bytes,1,_col)*256^(_col-1)))),IF(_n=8,SUM(MAKEARRAY(1,4,LAMBDA(_row,_col,INDEX(_bytes,1,_col+4)*256^(_col-1)))),0))))))),"FAULT~overlay"))`.replace(/\n/g,'')}

export function translation({ramBytes=RAM}={}){return `
_xbit,LAMBDA(_v,_n,MOD(_lo(_shr(_v,_n)),2)=1),
_xram,LAMBDA(_p,_n,AND(_hi(_p)=0,_lo(_p)>=2147483648,_lo(_p)+_n<=${2147483648+ramBytes})),
_xpmp,LAMBDA(_pa,_n,_kind,_eff,_cfg,_top,LET(_end,_add(_pa,_mk(_n,0)),_tor,MOD(QUOTIENT(_lo(_cfg),8),4)=1,_lock,BITAND(_lo(_cfg),128)<>0,_hit,AND(_tor,_lt(_pa,_top)),
AND(NOT(_lt(_end,_pa)),IF(_hit,AND(NOT(_lt(_top,_end)),OR(AND(_eff=3,NOT(_lock)),BITAND(_lo(_cfg),SWITCH(_kind,"x",4,"w",2,1))<>0)),_eff=3)))),
_xpatch,LAMBDA(_pa,_v,"r,"&TEXT(QUOTIENT(_lo(_pa)-2147483648,4096),"0")&","&TEXT(MOD(_lo(_pa),4096),"0")&",x"&TEXTJOIN("",FALSE,MAP(SEQUENCE(1,8,0),LAMBDA(_j,DEC2HEX(MOD(_lo(_shr(_v,8*_j)),256),2))))),
_mx,LAMBDA(_va,_kind,_n,_mode,_ms,_satp,_cfg,_addr,_env,_dirty,_overlay,LET(
_ac,SWITCH(_kind,"x",1,"w",7,5),_pf,SWITCH(_kind,"x",12,"w",15,13),_af,"FAULT!"&_ac&"!"&_va,_pagefault,"FAULT!"&_pf&"!"&_va,
_eff,IF(AND(_mode=3,_kind<>"x",_xbit(_ms,17)),MOD(QUOTIENT(_lo(_ms),2048),4),_mode),_top,_shl(_addr,2),_satmode,QUOTIENT(_hi(_satp),268435456),
_cfgbad,OR(_hi(_cfg)<>0,_lo(_cfg)>=256,BITAND(_lo(_cfg),96)<>0,AND(MOD(QUOTIENT(_lo(_cfg),8),4)<>0,MOD(QUOTIENT(_lo(_cfg),8),4)<>1)),
_argsbad,OR(AND(_kind<>"x",_kind<>"r",_kind<>"w"),AND(_n<>1,_n<>2,_n<>4,_n<>8),AND(_eff<>0,_eff<>1,_eff<>3)),
IF(_argsbad,"STOP!translation_arguments!-",IF(_cfgbad,"STOP!unsupported_pmp!-",IF(MOD(_lo(_va),_n)<>0,"FAULT!"&SWITCH(_kind,"x",0,"w",6,4)&"!"&_va,
IF(OR(_eff=3,_satmode=0),IF(_xpmp(_va,_n,_kind,_eff,_cfg,_top),"OK!"&_va&"!-",_af),
IF(_satmode<>8,"STOP!unsupported_satp!-",IF(NOT(OR(_hi(_va)<64,_hi(_va)>=4294967232)),_pagefault,
REDUCE("W!"&_shl(_mk(_lo(_satp),MOD(_hi(_satp),4096)),12)&"!-",SEQUENCE(1,3,2,-1),LAMBDA(_walk,_level,
IF(LEFT(_walk,2)<>"W!",_walk,LET(_table,INDEX(SPLIT(_walk,"!",FALSE,FALSE),1,2),_vpn,MOD(_lo(_shr(_va,12+9*_level)),512),_at,_add(_table,_mk(8*_vpn,0)),
_ptaccess,AND(_xram(_at,8),_xpmp(_at,8,"r",_eff,_cfg,_top)),_pte,IF(_ptaccess,_mro("r",_lo(_at)-2147483648,8,_overlay),"0~0"),_pteok,REGEXMATCH(_pte,"^[0-9]+~[0-9]+$"),_p,IF(_pteok,_pte,"0~0"),
_valid,_xbit(_p,0),_r,_xbit(_p,1),_w,_xbit(_p,2),_x,_xbit(_p,3),_u,_xbit(_p,4),_a,_xbit(_p,6),_d,_xbit(_p,7),_ppn,_shr(_p,10),_leaf,OR(_r,_x),
_permission,AND(NOT(AND(_eff=0,NOT(_u))),NOT(AND(_eff=1,_u,OR(_kind="x",NOT(_xbit(_ms,18))))),SWITCH(_kind,"x",_x,"w",_w,OR(_r,AND(_x,_xbit(_ms,19))))),
_superok,_lo(_and(_ppn,_mk(2^(9*_level)-1,0)))=0,_pa,_or(_shl(_ppn,12),_and(_va,_mk(2^(12+9*_level)-1,0))),
_needD,AND(_kind="w",_dirty,NOT(_d)),_needAD,OR(NOT(_a),_needD),_adok,OR(NOT(_needAD),_xbit(_env,61)),
_ptwrite,OR(NOT(_needAD),_xpmp(_at,8,"w",_eff,_cfg,_top)),_targetok,_xpmp(_pa,_n,_kind,_eff,_cfg,_top),
IF(NOT(_ptaccess),_af,IF(NOT(_pteok),"STOP!memory_bank_fault!-",IF(OR(NOT(_valid),AND(_w,NOT(_r)),_hi(_p)>=4194304),_pagefault,
IF(_leaf,IF(OR(NOT(_permission),NOT(_superok),NOT(_adok)),_pagefault,IF(OR(NOT(_ptwrite),NOT(_targetok)),_af,"OK!"&_pa&"!"&IF(_needAD,_xpatch(_at,_or(_p,_mk(64+IF(_needD,128,0),0))),"-"))),
IF(OR(_level=0,BITAND(_lo(_p),208)<>0),_pagefault,"W!"&_shl(_ppn,12)&"!-")))))))))))))))))`.replace(/\n/g,'')}

export function layout({request="'CPU'!$C$2",epoch="'CPU'!$D$2",ramPages=RAM/PAGE,diskPages=DISK/PAGE,ram=new Map(),disk=new Map()}={}){
  if(!Number.isInteger(ramPages)||ramPages<1||ramPages>RAM/PAGE||!Number.isInteger(diskPages)||diskPages<1||diskPages>DISK/PAGE)throw Error('region size')
  return [['RAM','r',ramPages,ram],['DISK','d',diskPages,disk]].map(([name,kind,n,image])=>{
    for(const [p,v] of image){if(!Number.isInteger(p)||p<0||p>=n)throw Error('image outside '+name);unpack(v)}
    return {name,header:['page','seed','old/prepared','ack'],values:Array.from({length:n},(_,p)=>[p,image.get(p)||'z']),state:bankFormula({kind,request,epoch,ramPages,diskPages}),ack:ackFormula(),rows:n+1}
  })
}

export function install(book,opts={}){
  const spec=layout(opts)
  for(const x of spec){const s=book.worksheets.add(x.name);s.showGridLines=false;s.getRange('A1:D1').values=[x.header];s.getRange(`A2:B${x.rows}`).values=x.values;s.getRange('C2').formulas=[[x.state]];s.getRange(`C2:C${x.rows}`).fillDown();s.getRange('D2').formulas=[[x.ack]];s.getRange(`D2:D${x.rows}`).fillDown()}
  return spec.map(({name,rows})=>({name,rows}))
}

export function parse(request,epoch,{ramPages=RAM/PAGE,diskPages=DISK/PAGE}={}){
  const f=request.split('|'),id=Number(f[0]),base=Number(f[1]),phase=f[2],raw=f[3]==='-'?'':f[3]||''
  if(f.length!==4||!/^\d+\|\d+\|[PCA]\|/.test(request)||request.length>MAX_REQUEST||!Number.isInteger(id)||id<1||id>2147483647||!Number.isInteger(base)||base<0||base>=2147483647||!['P','C','A'].includes(phase)||!(base===epoch||phase==='C'&&base+1===epoch))return null
  const patches=[]
  if(raw){for(const r of raw.split(';')){if(!/^[rd],(?:0|[1-9][0-9]*),(?:0|[1-9][0-9]*),x(?:[0-9A-F]{2})+$/.test(r))return null;const [kind,ps,os,hex]=r.split(','),p=Number(ps),off=Number(os),n=(hex.length-1)/2;if(p>=(kind==='r'?ramPages:diskPages)||off>=PAGE||off+n>PAGE)return null;patches.push({kind,p,off,hex})}if(patches.length>64)return null}
  return {id,base,phase,patches,identity:id+'~'+base+'~'+raw}
}
export const initial=(seed='z')=>'0|'+seed+'|0|z|0|I|||0'
const decode=s=>{const f=s.split('|');return {ce:Number(f[0]),cp:f[1],ne:Number(f[2]),np:f[3],id:Number(f[4]),phase:f[5],identity:f[6],error:f[7],errorId:Number(f[8]||f[4])}}
const encode=s=>[s.ce,s.cp,s.ne,s.np,s.id,s.phase,s.identity,s.error,s.error?s.errorId||s.id:0].join('|')
export function step(state,request,epoch,kind,p,limits){
  const t=parse(request,epoch,limits),s=decode(state),hit=t?.patches.filter(x=>x.kind===kind&&x.p===p)
  if(!t||!hit.length)return state
  const fail=e=>encode({...s,error:e,errorId:t.id})
  if(t.id===s.id){
    if(t.identity!==s.identity)return fail('identity')
    if(t.phase==='P')return ['P','C'].includes(s.phase)?encode({...s,error:''}):fail('aborted')
    if(t.phase==='C')return ['P','C'].includes(s.phase)?encode({...s,phase:'C',error:''}):fail('unprepared')
    return ['P','A'].includes(s.phase)?encode({...s,phase:'A',np:'z',error:''}):fail('committed')
  }
  if(t.id<s.id)return fail('stale')
  if(t.phase!=='P')return fail('unprepared')
  if(s.phase==='P'||s.phase==='C'&&s.ne>epoch)return fail('busy')
  const promote=s.phase==='C'&&s.ne<=epoch,ce=promote?s.ne:s.ce,cp=promote?s.np:s.cp
  if(ce>t.base)return fail('epoch')
  let np=dense(cp)
  for(const h of hit){const at=2*h.off+1;np=np.slice(0,at)+h.hex.slice(1)+np.slice(at+h.hex.length-1)}
  return encode({ce,cp,ne:t.base+1,np,id:t.id,phase:'P',identity:t.identity,error:''})
}
export function read(state,epoch){const s=decode(state);if(s.phase==='C'&&s.ne<=epoch)return unpack(s.np);if(s.ce<=epoch)return unpack(s.cp);throw Error('epoch unavailable')}
export function ack(state){const s=decode(state);return [s.error?s.errorId:s.id,s.ne,s.error?'F':s.phase,s.error].join('|')}
export function ready(request,epoch,banks,limits){const t=parse(request,epoch,limits);return !!t&&t.patches.every(p=>{const [id,ne,phase,error]=ack(banks.get(p.kind+':'+p.p)||initial()).split('|');return Number(id)===t.id&&Number(ne)===t.base+1&&(phase===t.phase||t.phase==='P'&&phase==='C')&&!error})}

export function cases(){
  const out=[],small={ramPages:2,diskPages:2},r1='1|0|P|r,0,0,x78563412EFCDAB90;r,0,3,xFE;d,1,4094,xABCD',r2=r1.replace('|P|','|C|'),s1=step(initial(),r1,0,'r',0,small),s2=step(s1,r2,0,'r',0,small)
  const add=(name,old,request,epoch,kind='r',p=0)=>{const expected=step(old,request,epoch,kind,p,small);out.push({name,formula:bankFormula({old:q(old),seed:'"z"',request:q(request),epoch:String(epoch),kind,page:String(p),...small}),expected})}
  add('prepare ordered writes',initial(),r1,0);add('retry prepare',s1,r1,0);add('commit',s1,r2,0);add('retry commit',s2,r2,0);add('published commit retry',s2,r2,1);add('abort prepared',s1,r1.replace('|P|','|A|'),0);add('reject commit abort',s2,r1.replace('|P|','|A|'),0);add('reject changed identity',s1,r1.replace('FE','FF'),0);add('reject overlapping transaction',s1,'2|0|P|r,0,1,x11',0);add('next epoch',s2,'2|1|P|r,0,8,x00',1);add('untouched bank',initial(),r1,0,'r',1);add('disk boundary',initial(),r1,0,'d',1);add('reject page crossing',initial(),'1|0|P|r,0,4095,x1122',0);add('reject invalid region',initial(),'1|0|P|r,2,0,x11',0);add('reject malformed hex',initial(),'1|0|P|r,0,0,xA',0);add('empty patch',initial(),'1|0|P|',0);add('empty sentinel',initial(),'1|0|P|-',0)
  const mf=(state,epoch,expr)=>`=LET(${memory({ram:`{${q(state)};${q(initial())}}`,disk:`{${q(initial())};${q(initial())}}`,ramSeed:'{"z";"z"}',diskSeed:'{"z";"z"}',epoch:String(epoch),...small})},${expr})`
  for(const [name,state,epoch,n,want] of [['read prepared old',s1,0,8,'0~0'],['read committed old',s2,0,8,'0~0'],['read committed byte',s2,1,1,'120~0'],['read committed half',s2,1,2,'22136~0'],['read committed word',s2,1,4,'4264842872~0'],['read committed double',s2,1,8,'4264842872~2427178479']])out.push({name,formula:mf(state,epoch,`_mr("r",0,${n})`),expected:want})
  for(const [name,expr,want] of [['unaligned read','_mr("r",1,8)','FAULT~align'],['out of range read','_mr("r",8192,1)','FAULT~range'],['last RAM byte','_mr("r",8191,1)','0~0'],['last disk byte','_mr("d",8191,1)','0~0'],['zero page','_mr("r",4096,8)','0~0'],['little endian store','_mw("r",4096,"305419896~2427178479",8)','r,1,0,x78563412EFCDAB90'],['byte store','_mw("d",4095,"255~0",1)','d,0,4095,xFF'],['unaligned store','_mw("r",4095,"0~0",2)','FAULT~align'],['out of range store','_mw("r",8192,"0~0",1)','FAULT~range']])out.push({name,formula:mf(initial(),0,expr),expected:want})
  for(const [name,state] of [['prepared ack',s1],['committed ack',s2],['initial ack',initial()]])out.push({name,formula:ackFormula(q(state)),expected:ack(state)})
  const tf=(req,acks)=>`=LET(${transaction({request:q(req),epoch:'0',ramAck:`{${q(acks[0])};"0|0|I|"}`,diskAck:`{"0|0|I|";${q(acks[1])}}`,...small})},_mtready(${q(req.split('|')[2])}))`
  for(const [name,req,acks,want] of [['no ack',r1,['0|0|I|','0|0|I|'],'FALSE'],['partial ack',r1,['1|1|P|','0|0|I|'],'FALSE'],['all prepared',r1,['1|1|P|','1|1|P|'],'TRUE'],['partial commit',r2,['1|1|C|','1|1|P|'],'FALSE'],['all committed',r2,['1|1|C|','1|1|C|'],'TRUE'],['fault acknowledgement',r2,['1|1|F|identity','1|1|C|'],'FALSE'],['empty transaction','1|0|P|-',['0|0|I|','0|0|I|'],'TRUE']])out.push({name,formula:tf(req,acks),expected:want})
  return out
}

export function translationCases(){
  const out=[],base=0x80000000n,root=base+4096n,l1=base+8192n,l0=base+12288n,pair=x=>lit(x).slice(1,-1)
  const fixture=(name,opt={})=>{
    const va=opt.va??0x4000n,kind=opt.kind||'r',n=opt.n||8,mode=opt.mode??0,flags=opt.flags??223n,level=opt.level??0,target=opt.target??base+65536n
    const cfg=opt.cfg??15n,addr=opt.addr??0x3fffffffffffffn,ms=opt.ms??0n,env=opt.env??(1n<<61n),satp=opt.satp??((8n<<60n)|(root>>12n)),dirty=opt.dirty??true,ov=opt.overlay||'-'
    const m=new RV(),words=new Map(),put=(a,v)=>{words.set(a,v);m.write(a,8,v)},vpn=i=>(va>>BigInt(12+9*i))&511n
    let leaf=root+8n*vpn(2)
    if(level<2){put(leaf,((l1>>12n)<<10n)|(opt.nonleafFlags??1n));leaf=l1+8n*vpn(1)}
    if(level<1){put(leaf,((l0>>12n)<<10n)|1n);leaf=l0+8n*vpn(0)}
    put(leaf,((target>>12n)<<10n)|flags|(opt.extra||0n))
    m.mode=mode;m.csr.set(0x300,ms);m.csr.set(0x180,satp);m.csr.set(0x3a0,cfg);m.csr.set(0x3b0,addr);m.csr.set(0x30a,env)
    if(ov!=='-')for(const r of ov.split(';')){const [k,p,o,h]=r.split(',');if(k!=='r')continue;const at=BigInt(Number(p)*4096+Number(o))+base,b=Buffer.from(h.slice(1),'hex');for(let i=0;i<b.length;i++)m.write(at+BigInt(i),1,BigInt(b[i]))}
    let expected=opt.expected
    if(expected===undefined){m.begin();try{if(va%BigInt(n))throw new Fault(kind==='x'?0:kind==='w'?6:4,va);const pa=m.translate(va,kind,n);const patches=m.tx.stores.map(s=>'r,'+Math.floor(Number(s.a-base)/4096)+','+Number(s.a%4096n)+',x'+Buffer.from(Array.from({length:s.n},(_,i)=>Number((s.v>>BigInt(8*i))&255n))).toString('hex').toUpperCase());expected='OK!'+pair(pa)+'!'+(patches.join(';')||'-')}catch(e){if(!(e instanceof Fault))throw e;expected='FAULT!'+e.cause+'!'+pair(va)}m.abort()}
    const args=[lit(va),q(kind),n,mode,lit(ms),lit(satp),lit(cfg),lit(addr),lit(env),dirty?'TRUE':'FALSE',q(ov)].join(',')
    const reads=[...words].map(([a,v])=>[Number(a-base),pair(v)])
    const reader=`_mr,LAMBDA(_k,_at,_n,SWITCH(_at,${reads.map(([a,v])=>a+','+q(v)).join(',')},"0~0"))`
    const formula=`=LET(${math},${reader},${overlay()},${translation()},_mx(${args}))`
    out.push({name,formula,expected,va:String(va),kind,n,mode,ms:String(ms),satp:String(satp),cfg:String(cfg),addr:String(addr),env:String(env),dirty,overlay:ov,reads})
  }
  fixture('sv39 user read');fixture('sv39 user write',{kind:'w'});fixture('sv39 user execute',{kind:'x',n:4})
  fixture('sv39 A update',{flags:159n});fixture('sv39 AD update',{kind:'w',flags:31n});fixture('sv39 missing A trap',{flags:159n,env:0n});fixture('sv39 missing D trap',{kind:'w',flags:95n,env:0n})
  fixture('sv39 U rejects supervisor page',{flags:207n});fixture('sv39 S rejects U page',{mode:1});fixture('sv39 SUM permits U read',{mode:1,ms:1n<<18n});fixture('sv39 SUM never permits U execution',{mode:1,ms:1n<<18n,kind:'x',n:4})
  fixture('sv39 execute only unreadable',{flags:217n});fixture('sv39 MXR execute read',{flags:217n,ms:1n<<19n});fixture('sv39 read only write fault',{kind:'w',flags:219n})
  fixture('sv39 invalid V',{flags:222n});fixture('sv39 reserved W without R',{flags:221n});fixture('sv39 reserved high PTE',{extra:1n<<54n});fixture('sv39 reserved nonleaf U',{nonleafFlags:17n});fixture('sv39 reserved nonleaf A',{nonleafFlags:65n});fixture('sv39 final nonleaf',{flags:1n})
  fixture('sv39 negative canonical',{va:0xffffffc000004000n});fixture('sv39 noncanonical positive',{va:0x0000004000004000n});fixture('sv39 noncanonical negative',{va:0xffffff8000004000n})
  fixture('sv39 2MiB superpage',{va:0x1234568n,level:1,target:0x80200000n});fixture('sv39 1GiB superpage',{va:0x1234568n,level:2,target:0x80000000n});fixture('sv39 misaligned superpage',{level:1,target:0x80001000n})
  fixture('sv39 PTW read PMP fault',{cfg:14n});fixture('sv39 PTW partial PMP fault',{addr:(root+4n)>>2n});fixture('sv39 PTW write PMP fault',{flags:159n,cfg:13n});fixture('sv39 final PMP fault drops A patch',{flags:159n,addr:(base+65536n)>>2n})
  fixture('sv39 MPRV user translation',{mode:3,ms:1n<<17n});fixture('sv39 M execute ignores MPRV',{va:base,mode:3,ms:1n<<17n,kind:'x',n:4});fixture('sv39 M bare',{va:base,mode:3});fixture('sv39 S bare',{va:base,mode:1,satp:0n});fixture('sv39 S bare PMP off',{va:base,mode:1,satp:0n,cfg:0n});fixture('sv39 M locked TOR fault',{va:base,mode:3,cfg:136n})
  fixture('sv39 fetch misalignment',{va:0x4002n,kind:'x',n:4});fixture('sv39 load misalignment',{va:0x4001n});fixture('sv39 store misalignment',{va:0x4001n,kind:'w'})
  fixture('sv39 unsupported NAPOT',{cfg:31n,expected:'STOP!unsupported_pmp!-'});fixture('sv39 unsupported SATP',{satp:9n<<60n,expected:'STOP!unsupported_satp!-'})
  fixture('sv39 failed SC no D update',{kind:'w',flags:95n,dirty:false,env:0n,expected:'OK!2147549184~0!-'})
  const pte=(((base+65536n)>>12n)<<10n)|223n,patch='r,3,32,x'+Buffer.from(Array.from({length:8},(_,i)=>Number((pte>>BigInt(i*8))&255n))).toString('hex').toUpperCase()
  fixture('sv39 prior fetch overlay visible',{flags:0n,overlay:patch});fixture('sv39 IO leaf allowed',{target:0x10000000n})
  return out
}

function balanced(f){let depth=0,str=false;for(let i=0;i<f.length;i++){if(f[i]==='"'){if(str&&f[i+1]==='"'){i++;continue}str=!str}else if(!str){if(f[i]==='(')depth++;if(f[i]===')')depth--;assert(depth>=0)}}assert(!str);assert.equal(depth,0);assert(f.length<50000)}
export function tests(){
  let n=0;const check=(v)=>{assert(v);n++},banks=new Map(),lim={ramPages:2,diskPages:2},req='1|0|P|r,0,0,x78563412EFCDAB90;r,0,3,xFE;d,1,4094,xABCD'
  for(const k of ['r:0','d:1'])banks.set(k,initial())
  check(!ready(req,0,banks,lim));banks.set('r:0',step(banks.get('r:0'),req,0,'r',0,lim));check(!ready(req,0,banks,lim));banks.set('d:1',step(banks.get('d:1'),req,0,'d',1,lim));check(ready(req,0,banks,lim));check(read(banks.get('r:0'),0).every(x=>x===0))
  const commit=req.replace('|P|','|C|');banks.set('r:0',step(banks.get('r:0'),commit,0,'r',0,lim));check(!ready(commit,0,banks,lim));check(read(banks.get('r:0'),0)[0]===0);banks.set('d:1',step(banks.get('d:1'),commit,0,'d',1,lim));check(ready(commit,0,banks,lim));check(Buffer.from(read(banks.get('r:0'),1).slice(0,8)).toString('hex')==='785634feefcdab90');check(read(banks.get('d:1'),1)[4095]===205)
  const s=banks.get('r:0'),retry=step(s,commit,1,'r',0,lim);check(retry===s);let p=step(s,'2|1|P|r,0,0,xFF',1,'r',0,lim);check(read(p,1)[0]===120);let a=step(p,'2|1|A|r,0,0,xFF',1,'r',0,lim);check(read(a,1)[0]===120);check(ack(a)==='2|2|A|');check(step(a,'2|1|A|r,0,0,xFF',1,'r',0,lim)===a)
  p=step(a,'3|1|P|r,0,4095,x00',1,'r',0,lim);check(ack(p)==='3|2|P|');check(ready('4|1|P|',1,new Map(),lim));check(!parse('1|0|P|r,0,4095,x1234',0,lim));check(!parse('1|0|P|r,0,0,x01;d,3,0,x01',0,lim));check(step(initial(),'1|0|P|r,0,0,x01;d,3,0,x01',0,'r',0,lim)===initial());check(!parse('1|0|P|r,0,0,x01',1,lim));check(pack(unpack('z'))==='z')
  for(const c of cases()){balanced(c.formula);check(c.expected.length<50000)}
  for(const c of translationCases()){balanced(c.formula);check(/^(OK|FAULT|STOP)!/.test(c.expected))}
  for(const f of [ackFormula(),`=LET(${memory()},_mr("r",0,8))`,`=LET(${transaction()},_mtready("P"))`])balanced(f)
  check(layout({ramPages:2,diskPages:2})[0].values.length===2)
  return n
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){if(process.argv[2]==='test')console.log(`ok ${tests()} memory protocol/reference checks (live Sheets execution still required)`);else if(process.argv[2]==='emit')console.log(JSON.stringify({memory:memory(),transaction:transaction(),bank:bankFormula(),ack:ackFormula(),translation:translation(),overlay:overlay(),cases:cases(),translationCases:translationCases()}));else throw Error('test | emit')}
