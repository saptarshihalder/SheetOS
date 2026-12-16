import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {math,lit} from './f.mjs'
import {memory,RAM,DISK} from './mem.mjs'
import {RV} from './rv.mjs'

// Formula runtime. JS below emits fixtures; it never executes the production bus.
export const fields=['rx','tx','txseq','inputack','ier','lcr','scr','dll','dlm','priority','enable_m','enable_s','threshold_m','threshold_s','claimed_m','claimed_s','status','feature_sel','driver_sel','features_lo','features_hi','queue_sel','num','ready','desc','avail','used','last','irq','notify','msip','mtimecmp','phase','head','walk','seen','chain','type','pos','length','part','offset','result','avail_index','used_index','stop','input_identity']
export const limits={chunk:128,rx:2048,tx:2048,descriptors:256,queues:1,indirect:false,eventIndex:false,ram:RAM,disk:DISK}
const q=x=>'"'+String(x).replaceAll('"','""')+'"',pair=x=>lit(x).slice(1,-1),hex=a=>Buffer.from(a).toString('hex').toUpperCase()
export function pack(d=new RV().dev){
  const u=d.uart,p=d.plic,z=d.virt
  if(u.rx.length>limits.rx)throw Error('UART input capacity')
  return ['x'+hex(u.rx),'x'+hex(Buffer.from(u.out,'latin1')).slice(-limits.tx*2),pair(u.out.length),0,u.ier,u.lcr,u.scr,u.dll,u.dlm,p.priority.join(','),...p.enable,...p.threshold,...p.claimed,z.status,z.featureSel,z.driverSel,...z.features,z.queueSel,z.num,z.ready,pair(z.desc),pair(z.avail),pair(z.used),z.last,z.irq,+z.notify,d.msip,pair(d.mtimecmp),0,0,0,'-','-',0,0,0,2,0,0,0,0,'-','x'].join(':')
}
export const initial=()=>pack()
export function change(s,v){const a=s.split(':');for(const [k,x] of Object.entries(v)){const n=fields.indexOf(k);if(n<0)throw Error('device field '+k);a[n]=String(x)}return a.join(':')}
export function values(s){const a=s.split(':');if(a.length!==fields.length)throw Error('device state');return Object.fromEntries(fields.map((k,i)=>[k,a[i]]))}

// _dio returns status!value!candidate!patches!stop; status 0=OK, 1=fault, 2=DMA bus stall.
// The caller freezes candidate+patches, publishes both only after all memory C acks.
// op 0=read, 1=write, 2=tick. _dpending is the device-only mip contribution.
export function devices(){return `
_dg,LAMBDA(_s,_k,INDEX(SPLIT(_s,":",FALSE,FALSE),1,_k)),_dn,LAMBDA(_s,_k,VALUE(_dg(_s,_k))),
_du,LAMBDA(_s,_keys,_vals,LET(_kk,MAP(SPLIT(_keys,","),LAMBDA(_key,VALUE(_key))),_vv,SPLIT(_vals,"|",FALSE,FALSE),TEXTJOIN(":",FALSE,MAP(SEQUENCE(1,47),LAMBDA(_j,IFERROR(INDEX(_vv,1,MATCH(_j,_kk,0)),_dg(_s,_j))))))),
_ds,LAMBDA(_s,_k,_v,_du(_s,TEXT(_k,"0"),_v)),
_dret,LAMBDA(_code,_v,_s,_patch,_why,TEXT(_code,"0")&"!"&_v&"!"&_s&"!"&IF(_patch="","-",_patch)&"!"&_why),
_dfail,LAMBDA(_s,_why,_dret(1,"0~0",_s,"-",_why)),
_dvalid,LAMBDA(_a,_n,AND(_hi(_a)=0,_lo(_a)>=2147483648,_n>=0,_lo(_a)+_n<=2281701376)),
_dr,LAMBDA(_a,_n,IF(_dvalid(_a,_n),IF(MOD(_lo(_a),_n)=0,_mr("r",_lo(_a)-2147483648,_n),LET(_at,_lo(_a)-2147483648,_bytes,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,_mb("r",_at+_j))),IF(COUNT(_bytes)<>_n,"FAULT~dma",_mk(SUM(MAKEARRAY(1,MIN(_n,4),LAMBDA(_row,_col,INDEX(_bytes,1,_col)*256^(_col-1)))),IF(_n=8,SUM(MAKEARRAY(1,4,LAMBDA(_row,_col,INDEX(_bytes,1,_col+4)*256^(_col-1)))),0))))),"FAULT~dma")),
_dbit,LAMBDA(_x,_n,MOD(QUOTIENT(_x,2^_n),2)=1),
_draw,LAMBDA(_s,IF(_dn(_s,29)>0,2,0)+IF(AND(LEN(_dg(_s,1))>1,_dbit(_dn(_s,5),0)),1024,0)),
_dclaim,LAMBDA(_s,_ctx,LET(_raw,BITAND(_draw(_s),_dn(_s,11+_ctx)),_taken,BITOR(_dn(_s,15),_dn(_s,16)),_pr,SPLIT(_dg(_s,10),","),_th,_dn(_s,13+_ctx),VALUE(INDEX(SPLIT(REDUCE("0|"&_th,SEQUENCE(1,31),LAMBDA(_best,_i,LET(_bp,VALUE(INDEX(SPLIT(_best,"|"),1,2)),_ip,VALUE(INDEX(_pr,1,_i+1)),IF(AND(_dbit(_raw,_i),NOT(_dbit(_taken,_i)),_ip>_bp),_i&"|"&_ip,_best)))),"|"),1,1)))),
_dpending,LAMBDA(_s,_time,_mk(IF(_dn(_s,31)>0,8,0)+IF(NOT(_lt(_time,_dg(_s,32))),128,0)+IF(_dclaim(_s,0)>0,2048,0)+IF(_dclaim(_s,1)>0,512,0),0)),
_dc,LAMBDA(_chain,_i,_f,INDEX(SPLIT(INDEX(SPLIT(_chain,","),1,_i),"/"),1,_f)),
_dbytes,LAMBDA(_k,_at,_n,IFERROR(TEXTJOIN("",FALSE,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,DEC2HEX(_mb(_k,_at+_j),2)))),"FAULT")),
_dhpatch,LAMBDA(_k,_at,_h,LET(_n,LEN(_h)/2,_first,MIN(_n,4096-MOD(_at,4096)),_k&","&QUOTIENT(_at,4096)&","&MOD(_at,4096)&",x"&LEFT(_h,_first*2)&IF(_first=_n,"",";"&_k&","&(QUOTIENT(_at,4096)+1)&",0,x"&MID(_h,_first*2+1,(_n-_first)*2)))),
_dstart,LAMBDA(_s,LET(_num,_dn(_s,23),_desc,_dg(_s,25),_av,_dg(_s,26),_used,_dg(_s,27),
IF(NOT(AND(_num>=1,_num<=256,IFERROR(BITAND(_num,_num-1)=0,FALSE))),_dfail(_s,"virtio_queue_size"),
IF(NOT(AND(MOD(_lo(_desc),16)=0,MOD(_lo(_av),2)=0,MOD(_lo(_used),4)=0,_dvalid(_desc,_num*16),_dvalid(_av,6+2*_num),_dvalid(_used,6+8*_num))),_dfail(_s,"virtio_ring_bounds"),
LET(_ai,_lo(_dr(_add(_av,"2~0"),2)),_ui,_lo(_dr(_add(_used,"2~0"),2)),_count,MOD(_ai-_dn(_s,28),65536),
IF(_count=0,_dret(0,"0~0",_ds(_s,30,0),"-","-"),IF(_count>_num,_dfail(_s,"virtio_avail_overrun"),
LET(_head,_lo(_dr(_add(_av,_mk(4+2*MOD(_dn(_s,28),_num),0)),2)),_dret(2,"0~0",_du(_s,"33,34,35,36,37,40,41,42,43,44,45","1|"&_head&"|"&_head&"|-|-|0|2|0|0|"&_ai&"|"&_ui),"-","-"))))))))),
_dwalk,LAMBDA(_s,LET(_num,_dn(_s,23),_i,_dn(_s,35),_seen,_dg(_s,36),_chain,_dg(_s,37),
IF(OR(_i<0,_i>=_num,REGEXMATCH(","&_seen&",",","&_i&",")),_dfail(_s,"virtio_chain_cycle"),
LET(_at,_add(_dg(_s,25),_mk(16*_i,0)),_a,_dr(_at,8),_n,_lo(_dr(_add(_at,"8~0"),4)),_fl,_lo(_dr(_add(_at,"12~0"),2)),_next,_lo(_dr(_add(_at,"14~0"),2)),_more,_dbit(_fl,0),_newchain,IF(_chain="-","",_chain&",")&_a&"/"&_n&"/"&_fl&"/"&_next,_newseen,IF(_seen="-","",_seen&",")&_i,
IF(_fl>3,_dfail(_s,"virtio_descriptor_flags"),IF(AND(_more,COLUMNS(SPLIT(_newchain,","))>=_num),_dfail(_s,"virtio_chain_cycle"),_dret(2,"0~0",_du(_s,"33,35,36,37",IF(_more,1,2)&"|"&_next&"|"&_newseen&"|"&_newchain),"-","-"))))))),
_dcheck,LAMBDA(_s,LET(_chain,_dg(_s,37),_count,COLUMNS(SPLIT(_chain,",")),
IF(_count<3,_dfail(_s,"virtio_block_chain"),LET(_head,_dc(_chain,1,1),_tail,_dc(_chain,_count,1),_hf,VALUE(_dc(_chain,1,3)),_tf,VALUE(_dc(_chain,_count,3)),
IF(NOT(AND(VALUE(_dc(_chain,1,2))>=16,NOT(_dbit(_hf,1)),VALUE(_dc(_chain,_count,2))>=1,_dbit(_tf,1),_dvalid(_head,16),_dvalid(_tail,1))),_dfail(_s,"virtio_block_header"),
LET(_type,_lo(_dr(_head,4)),_sector,_dr(_add(_head,"8~0"),8),_len,SUM(MAP(SEQUENCE(1,_count-2,2),LAMBDA(_j,VALUE(_dc(_chain,_j,2))))),_pos,IF(_hi(_sector)=0,_lo(_sector)*512,${DISK+1}),
_good,AND(_hi(_sector)=0,_pos+_len<=${DISK},AND(MAP(SEQUENCE(1,_count-2,2),LAMBDA(_j,AND(_dvalid(_dc(_chain,_j,1),VALUE(_dc(_chain,_j,2))),_dbit(VALUE(_dc(_chain,_j,3)),1)=(_type=0)))))),
_status,IF(OR(_type=0,_type=1),IF(_good,0,1),2),_dret(2,"0~0",_du(_s,"33,38,39,40,41,42,43",IF(AND(_status=0,_len>0),3,4)&"|"&_type&"|"&_pos&"|"&_len&"|2|0|"&_status),"-","-"))))))),
_dcopy,LAMBDA(_s,LET(_chain,_dg(_s,37),_part,_dn(_s,41),_off,_dn(_s,42),_count,COLUMNS(SPLIT(_chain,",")),
IF(_part>=_count,_dret(2,"0~0",_ds(_s,33,4),"-","-"),LET(_n,VALUE(_dc(_chain,_part,2)),_addr,_lo(_dc(_chain,_part,1))-2147483648+_off,_pos,_dn(_s,39),_take,MIN(128,_n-_off),
IF(_take=0,_dret(2,"0~0",_du(_s,"41,42",(_part+1)&"|0"),"-","-"),LET(_read,_dn(_s,38)=0,_src,IF(_read,"d","r"),_dst,IF(_read,"r","d"),_bytes,_dbytes(_src,IF(_read,_pos,_addr),_take),
IF(NOT(REGEXMATCH(_bytes,"^([0-9A-F]{2})+$")),_dfail(_s,"virtio_dma_read"),LET(_done,_off+_take=_n,_last,AND(_done,_part+1=_count),_new,_du(_s,"33,39,41,42",IF(_last,4,3)&"|"&(_pos+_take)&"|"&IF(_done,_part+1,_part)&"|"&IF(_done,0,_off+_take)),_dret(2,"0~0",_new,_dhpatch(_dst,IF(_read,_addr,_pos),_bytes),"-"))))))))),
_dfinish,LAMBDA(_s,LET(_chain,_dg(_s,37),_tail,_dc(_chain,COLUMNS(SPLIT(_chain,",")),1),_ui,_dn(_s,45),_num,_dn(_s,23),_at,_lo(_dg(_s,27))-2147483648+4+MOD(_ui,_num)*8,_length,IF(AND(_dn(_s,38)=0,_dn(_s,43)=0),_dn(_s,40)+1,1),_last,MOD(_dn(_s,28)+1,65536),
_patch,TEXTJOIN(";",FALSE,_mw("r",_lo(_tail)-2147483648,_mk(_dn(_s,43),0),1),_mw("r",_at,_mk(_dn(_s,34),0),4),_mw("r",_at+4,_mk(_length,0),4),_mw("r",_lo(_dg(_s,27))-2147483648+2,_mk(MOD(_ui+1,65536),0),2)),
_dret(2,"0~0",_du(_s,"28,29,30,33,36,37",_last&"|"&BITOR(_dn(_s,29),1)&"|"&IF(_last=_dn(_s,44),0,1)&"|0|-|-"),_patch,"-"))),
_dtick,LAMBDA(_s,_input,_seq,LET(_h,IF(EXACT(LEFT(_input,1),"x"),MID(_input,2,LEN(_input)),_input),_ack,_dn(_s,4),_fresh,_seq=_ack+1,
_bad,IF(NOT(AND(ISNUMBER(_seq),_seq=INT(_seq),_seq>=0,_seq<=2147483647,REGEXMATCH(_h,"^([0-9A-F]{2})*$"),LEN(_h)<=1024)),"input_format",IF(_seq>_ack+1,"input_gap",IF(AND(_seq=_ack,"x"&_h<>_dg(_s,47)),"input_identity",IF(AND(_fresh,LEN(_dg(_s,1))+LEN(_h)>${limits.rx*2+1}),"uart_rx_full","-")))),
IF(_bad<>"-",_dfail(_s,_bad),LET(_d,IF(_fresh,_du(_s,"1,4,47",_dg(_s,1)&_h&"|"&_seq&"|x"&_h),_s),_phase,_dn(_d,33),
IF(_dg(_d,46)<>"-",_dfail(_d,_dg(_d,46)),SWITCH(_phase,0,IF(AND(_dn(_d,30)>0,_dn(_d,24)>0,_dbit(_dn(_d,17),2)),_dstart(_d),_dret(0,"0~0",_d,"-","-")),1,_dwalk(_d),2,_dcheck(_d),3,_dcopy(_d),4,_dfinish(_d),_dfail(_d,"virtio_phase"))))))),
_duart,LAMBDA(_s,_o,_wr,_x,LET(_dlab,_dbit(_dn(_s,6),7),_rx,_dg(_s,1),_val,SWITCH(_o,0,IF(_dlab,_dn(_s,8),IF(LEN(_rx)>1,HEX2DEC(MID(_rx,2,2)),0)),1,IF(_dlab,_dn(_s,9),_dn(_s,5)),2,IF(AND(LEN(_rx)>1,_dbit(_dn(_s,5),0)),4,1),3,_dn(_s,6),5,96+IF(LEN(_rx)>1,1,0),7,_dn(_s,7),0),
_new,IF(_wr,SWITCH(_o,0,IF(_dlab,_ds(_s,8,_x),_du(_s,"2,3","x"&RIGHT(MID(_dg(_s,2),2,LEN(_dg(_s,2)))&DEC2HEX(_x,2),${limits.tx*2})&"|"&_add(_dg(_s,3),"1~0"))),1,_ds(_s,IF(_dlab,9,5),IF(_dlab,_x,BITAND(_x,15))),3,_ds(_s,6,_x),7,_ds(_s,7,_x),_s),IF(AND(_o=0,NOT(_dlab),LEN(_rx)>1),_ds(_s,1,"x"&MID(_rx,4,LEN(_rx))),_s)),_dret(0,IF(_wr,"0~0",_mk(_val,0)),_new,"-","-"))),
_dplic,LAMBDA(_s,_o,_wr,_x,LET(_ctx,IF(OR(_o=8192,_o=2097152,_o=2097156),0,IF(OR(_o=8320,_o=2101248,_o=2101252),1,-1)),_pri,AND(_o<128,MOD(_o,4)=0),_en,OR(_o=8192,_o=8320),_th,OR(_o=2097152,_o=2101248),_claim,IF(_ctx>=0,_dclaim(_s,MAX(_ctx,0)),0),
_val,IF(_pri,VALUE(INDEX(SPLIT(_dg(_s,10),","),1,QUOTIENT(_o,4)+1)),IF(_o=4096,_draw(_s),IF(_ctx>=0,IF(_en,_dn(_s,11+_ctx),IF(_th,_dn(_s,13+_ctx),_claim)),0))),
_new,IF(_pri,IF(_wr,_ds(_s,10,TEXTJOIN(",",FALSE,MAP(SEQUENCE(1,32,0),LAMBDA(_i,IF(_i=QUOTIENT(_o,4),BITAND(_x,7),INDEX(SPLIT(_dg(_s,10),","),1,_i+1)))))),_s),IF(_ctx<0,_s,IF(_en,IF(_wr,_ds(_s,11+_ctx,_x),_s),IF(_th,IF(_wr,_ds(_s,13+_ctx,BITAND(_x,7)),_s),IF(_wr,IF(_x<32,_ds(_s,15+_ctx,BITAND(_dn(_s,15+_ctx),4294967295-2^_x)),_s),IF(_claim>0,_ds(_s,15+_ctx,BITOR(_dn(_s,15+_ctx),2^_claim)),_s)))))),_dret(0,IF(_wr,"0~0",_mk(_val,0)),_new,"-","-"))),
_dvirt,LAMBDA(_s,_o,_wr,_x,LET(_fs,_dn(_s,18),_dsr,_dn(_s,19),_val,SWITCH(_o,0,1953655158,4,2,8,2,12,1431127377,16,IF(_fs=1,1,0),20,_fs,32,IF(_dsr<2,_dn(_s,20+_dsr),0),36,_dsr,48,_dn(_s,22),52,IF(_dn(_s,22)=0,256,0),56,_dn(_s,23),68,_dn(_s,24),96,_dn(_s,29),112,_dn(_s,17),128,_lo(_dg(_s,25)),132,_hi(_dg(_s,25)),144,_lo(_dg(_s,26)),148,_hi(_dg(_s,26)),160,_lo(_dg(_s,27)),164,_hi(_dg(_s,27)),256,${DISK/512},260,0,0),
_addr,OR(_o=128,_o=132,_o=144,_o=148,_o=160,_o=164),_ak,IF(_o<144,25,IF(_o<160,26,27)),
_new,IF(NOT(_wr),_s,SWITCH(_o,20,_ds(_s,18,_x),36,_ds(_s,19,_x),32,IF(_dsr<2,_ds(_s,20+_dsr,_x),_s),48,_ds(_s,22,_x),56,_ds(_s,23,_x),68,_ds(_s,24,BITAND(_x,1)),80,_ds(_s,30,IF(_x=0,1,0)),100,_ds(_s,29,BITAND(_dn(_s,29),4294967295-_x)),112,IF(_x=0,_du(_s,"17,23,24,25,26,27,28,29,30,33,36,37","0|0|0|0~0|0~0|0~0|0|0|0|0|-|-"),_ds(_s,17,_x)),IF(_addr,_ds(_s,_ak,IF(MOD(_o,8)=0,_mk(_x,_hi(_dg(_s,_ak))),_mk(_lo(_dg(_s,_ak)),_x))),_s))),_dret(0,IF(_wr,"0~0",_mk(_val,0)),_new,"-","-"))),
_dio,LAMBDA(_s,_pa,_n,_op,_v,_time,_input,_seq,IFERROR(IF(_op=2,_dtick(_s,_input,_seq),LET(_a,_lo(_pa),_wr,_op=1,_x,MOD(_lo(_v),2^(8*MIN(_n,4))),
IF(OR(_hi(_pa)<>0,NOT(OR(_op=0,_op=1)),NOT(OR(_n=1,_n=2,_n=4,_n=8)),MOD(_a,_n)<>0),_dfail(_s,"mmio_access"),
IF(AND(_a>=268435456,_a<268435464,_n=1),_duart(_s,_a-268435456,_wr,_x),
IF(AND(_a>=201326592,_a<205520896,_n=4),_dplic(_s,_a-201326592,_wr,_x),
IF(AND(_a>=268439552,_a<268440064,_n=4),_dvirt(_s,_a-268439552,_wr,_x),
IF(AND(_a=33554432,_n=4),_dret(0,IF(_wr,"0~0",_mk(_dn(_s,31),0)),IF(_wr,_ds(_s,31,BITAND(_x,1)),_s),"-","-"),
IF(AND(_a=33570816,_n=8),_dret(0,IF(_wr,"0~0",_dg(_s,32)),IF(_wr,_ds(_s,32,_v),_s),"-","-"),
IF(AND(_a=33603576,_n=8),_dret(0,IF(_wr,"0~0",_time),_s,"-","-"),_dfail(_s,"unsupported_mmio")))))))))),_dfail(_s,"device_formula_error")))`.replace(/\n/g,'')}

export function formula(s,{address=0n,size=0,op=2,value=0n,time=0n,input='',seq=0,select='',mem=memory()}={}){
  const call=`_dio(${q(s)},${lit(address)},${size},${op},${lit(value)},${lit(time)},${q(input)},${seq})`
  return `=LET(${math},_epoch,0,${mem},${devices()},_answer,${call},${select||'_answer'})`
}

function fixtureMemory(m){
  const keys=[],vals=[]
  for(const [k,r] of [['r',m.ram],['d',m.disk]])for(const [p,b] of r.pages)for(let j=0;j<b.length;j++)if(b[j]){keys.push(q(k+'_'+(p*4096+j)));vals.push(b[j])}
  const mb=keys.length?`IFERROR(INDEX({${vals.join(',')}},1,MATCH(_k&"_"&_at,{${keys.join(',')}},0)),0)`:'0',mw=memory().slice(memory().indexOf('_mw,'))
  return `_mb,LAMBDA(_k,_at,${mb}),_mr,LAMBDA(_k,_at,_n,LET(_bs,MAP(SEQUENCE(1,_n,0),LAMBDA(_j,_mb(_k,_at+_j))),_mk(SUM(MAKEARRAY(1,MIN(_n,4),LAMBDA(_row,_col,INDEX(_bs,1,_col)*256^(_col-1)))),IF(_n=8,SUM(MAKEARRAY(1,4,LAMBDA(_row,_col,INDEX(_bs,1,_col+4)*256^(_col-1)))),0)))),${mw}`
}

export function cases(){
  const out=[],result=(s,{code=0,value=0n,patch='-',why='-'}={})=>`${code}!${pair(value)}!${s}!${patch}!${why}`
  const add=(name,s,opts,want,m=new RV())=>{const f=formula(s,{...opts,mem:fixtureMemory(m)});syntax(f);out.push({name,formula:f,want})}
  const mmio=(name,m,address,size,value)=>{const before=pack(m.dev),op=value===undefined?0:1,v=op?(m.write(address,size,value),0n):m.read(address,size);add(name,before,{address,size,op,value:value||0n,time:m.time},result(pack(m.dev),{value:v}),m)}
  let m=new RV()
  mmio('UART line ready',m,0x10000005n,1)
  mmio('UART output byte',m,0x10000000n,1,65n)
  m.input('AZ');mmio('UART input ready',m,0x10000005n,1);mmio('UART dequeue exactly one',m,0x10000000n,1)
  mmio('UART enable receive interrupt',m,0x10000001n,1,1n);mmio('UART interrupt identity',m,0x10000002n,1)
  mmio('UART DLAB set',m,0x10000003n,1,128n);mmio('UART divisor low',m,0x10000000n,1,45n);mmio('UART divisor high',m,0x10000001n,1,9n)
  mmio('UART divisor read does not consume RX',m,0x10000000n,1);mmio('UART DLAB clear',m,0x10000003n,1,3n)
  mmio('PLIC UART priority',m,0xc000028n,4,3n);mmio('PLIC supervisor enable',m,0xc002080n,4,1024n)
  add('PLIC supervisor pending',pack(m.dev),{select:`_dpending(${q(pack(m.dev))},"0~0")`},pair(m.pending()),m)
  mmio('PLIC claim consumes gateway',m,0xc201004n,4);mmio('PLIC claim not repeated',m,0xc201004n,4);mmio('PLIC complete level source',m,0xc201004n,4,10n)
  mmio('PLIC level source asserted again',m,0xc201004n,4);mmio('UART drain source',m,0x10000000n,1);mmio('PLIC complete drained source',m,0xc201004n,4,10n)
  mmio('CLINT software interrupt',m,0x2000000n,4,1n);mmio('CLINT software interrupt read',m,0x2000000n,4)
  mmio('CLINT mtimecmp high half exact',m,0x2004000n,8,0x123456789abcdef0n);mmio('CLINT mtimecmp read',m,0x2004000n,8)
  m.time=0x123456789abcdef0n;mmio('CLINT time read',m,0x200bff8n,8)
  m=new RV()
  for(const [name,off] of [['magic',0],['version',4],['device',8],['vendor',12],['features low',16],['queue max',52],['capacity',256]])mmio('virtio '+name,m,0x10001000n+BigInt(off),4)
  mmio('virtio select high feature',m,0x10001014n,4,1n);mmio('virtio VERSION1 feature',m,0x10001010n,4)
  for(const [name,off,val] of [['driver selector',36,1],['driver features',32,1],['descriptor low',128,0x80001000],['descriptor high',132,0xabcdef01],['avail low',144,0x80002000],['used low',160,0x80003000],['num',56,8],['ready',68,1],['status',112,15],['notify',80,0]])mmio('virtio write '+name,m,0x10001000n+BigInt(off),4,BigInt(val))
  m.dev.virt.irq=3;mmio('virtio IRQ acknowledge one bit',m,0x10001064n,4,1n);mmio('virtio reset',m,0x10001070n,4,0n)
  const s=initial(),fresh=change(s,{rx:'x4142',inputack:1,input_identity:'x4142'})
  add('input first sequence',s,{input:'4142',seq:1},result(fresh))
  add('input duplicate sequence no replay',fresh,{input:'4142',seq:1},result(fresh))
  add('input stale sequence ignored',fresh,{input:'',seq:0},result(fresh))
  add('input conflicting sequence rejected',fresh,{input:'41',seq:1},result(fresh,{code:1,why:'input_identity'}))
  add('input sequence gap rejected',fresh,{input:'43',seq:3},result(fresh,{code:1,why:'input_gap'}))
  for(const input of ['X','A','xA','XA','XA0','GG','aa','A B','0\n','xgg'])add('input malformed byte rejected '+JSON.stringify(input),s,{input,seq:1},result(s,{code:1,why:'input_format'}))
  add('input lowercase prefix accepted',s,{input:'x4142',seq:1},result(fresh))
  const full=change(s,{rx:'x'+'41'.repeat(limits.rx)})
  add('input capacity failure preserves acknowledgment',full,{input:'42',seq:1},result(full,{code:1,why:'uart_rx_full'}))
  const nearly=change(s,{rx:'x'+'41'.repeat(limits.rx-1)})
  add('input exact capacity accepted',nearly,{input:'42',seq:1},result(change(nearly,{rx:values(nearly).rx+'42',inputack:1,input_identity:'x42'})))
  m=new RV();m.dev.uart.out='A'.repeat(limits.tx);mmio('UART rolling log preserves total count',m,0x10000000n,1,66n)
  add('unknown MMIO is not silent zero',s,{address:0x10002000n,size:4,op:0},result(s,{code:1,why:'unsupported_mmio'}))
  add('misaligned MMIO rejected',s,{address:0xc000001n,size:4,op:0},result(s,{code:1,why:'mmio_access'}))

  const setup=(type=0,bytes=512)=>{
    const r=new RV(),z=r.dev.virt,b=0x80000000n
    Object.assign(z,{desc:b+0x1000n,avail:b+0x2000n,used:b+0x3000n,num:8,ready:1,status:15,notify:true})
    const ds=[[b+0x4000n,16,1,1],[b+0x5000n,bytes,type===0?3:1,2],[b+0x6000n,1,2,0]]
    for(let i=0;i<3;i++){const [a,n,f,next]=ds[i],at=z.desc+BigInt(i*16);r.write(at,8,a);r.write(at+8n,4,BigInt(n));r.write(at+12n,2,BigInt(f));r.write(at+14n,2,BigInt(next))}
    r.write(b+0x4000n,4,BigInt(type));r.write(z.avail+2n,2,1n)
    const chain=ds.map(d=>[pair(d[0]),...d.slice(1)].join('/')).join(',')
    return {r,chain,start:pack(r.dev)}
  }
  let d=setup(),start=d.start,walk=change(start,{phase:1,head:0,walk:0,avail_index:1,used_index:0}),chain=d.chain
  add('virtio begin coherent request',start,{},result(walk,{code:2}),d.r)
  let next=change(walk,{walk:1,seen:'0',chain:chain.split(',')[0]})
  add('virtio walk header',walk,{},result(next,{code:2}),d.r)
  walk=next;next=change(walk,{walk:2,seen:'0,1',chain:chain.split(',').slice(0,2).join(',')})
  add('virtio walk data',walk,{},result(next,{code:2}),d.r)
  walk=next;next=change(walk,{phase:2,walk:0,seen:'0,1,2',chain})
  add('virtio walk status',walk,{},result(next,{code:2}),d.r)
  const checked=change(next,{phase:3,type:0,pos:0,length:512,part:2,offset:0,result:0})
  add('virtio validate before first DMA',next,{},result(checked,{code:2}),d.r)
  const bytes=Uint8Array.from({length:128},(_,i)=>i+1);for(let i=0;i<128;i++)d.r.disk.write(i,1,BigInt(bytes[i]))
  add('virtio disk to RAM chunk',checked,{},result(change(checked,{pos:128,offset:128}),{code:2,patch:'r,5,0,x'+hex(bytes)}),d.r)
  const crossing=change(checked,{chain:chain.replace(pair(0x80005000n),pair(0x80005fc0n))})
  add('virtio DMA crosses RAM page',crossing,{},result(change(crossing,{pos:128,offset:128}),{code:2,patch:'r,5,4032,x'+hex(bytes.subarray(0,64))+';r,6,0,x'+hex(bytes.subarray(64))}),d.r)
  const final=change(checked,{phase:4,pos:512,part:3,offset:0}),done=change(final,{last:1,irq:1,notify:0,phase:0,seen:'-',chain:'-'})
  d.r.begin();d.r.service();const stores=d.r.tx.stores;d.r.abort()
  const patch=stores.slice(-4).map(({a,n,v})=>{let h='';for(let j=0;j<n;j++)h+=Number(v>>BigInt(8*j)&255n).toString(16).padStart(2,'0').toUpperCase();const o=Number(a-0x80000000n);return `r,${o>>>12},${o&4095},x${h}`}).join(';')
  add('virtio completion matches independent RV used ring',final,{},result(done,{code:2,patch}),d.r)
  add('virtio completion replay from same epoch identical',final,{},result(done,{code:2,patch}),d.r)
  add('virtio notification already consumed',done,{},result(done),d.r)
  add('virtio cyclic chain rejected before DMA',change(walk,{walk:0}),{},result(change(walk,{walk:0}),{code:1,why:'virtio_chain_cycle'}),d.r)
  add('virtio invalid queue size rejected',change(start,{num:3}),{},result(change(start,{num:3}),{code:1,why:'virtio_queue_size'}),d.r)
  add('virtio ring outside RAM rejected',change(start,{desc:pair(0x1000n)}),{},result(change(start,{desc:pair(0x1000n)}),{code:1,why:'virtio_ring_bounds'}),d.r)
  const bad=change(next,{chain:chain.replace(pair(0x80005000n),pair(0x87ffff00n))}),rejected=change(bad,{phase:4,type:0,pos:0,length:512,part:2,offset:0,result:1})
  add('virtio data outside RAM produces IOERR no DMA',bad,{},result(rejected,{code:2}),d.r)
  d=setup(1);const write=change(d.start,{phase:3,chain:d.chain,type:1,pos:0,length:512,part:2,offset:0,seen:'0,1,2',avail_index:1})
  for(let i=0;i<128;i++)d.r.ram.write(0x5000+i,1,BigInt(bytes[i]))
  add('virtio RAM to disk chunk',write,{},result(change(write,{pos:128,offset:128}),{code:2,patch:'d,0,0,x'+hex(bytes)}),d.r)
  const crossed=change(write,{pos:4032});add('virtio DMA crosses disk page',crossed,{},result(change(crossed,{pos:4160,offset:128}),{code:2,patch:'d,0,4032,x'+hex(bytes.subarray(0,64))+';d,1,0,x'+hex(bytes.subarray(64))}),d.r)
  d=setup();d.r.write(d.r.dev.virt.avail+2n,2,9n);add('virtio avail overrun rejected',d.start,{},result(d.start,{code:1,why:'virtio_avail_overrun'}),d.r)
  d=setup();d.r.write(d.r.dev.virt.desc+12n,2,5n);const indirect=change(d.start,{phase:1});add('virtio unnegotiated indirect descriptor rejected',indirect,{},result(indirect,{code:1,why:'virtio_descriptor_flags'}),d.r)
  d=setup();d.r.write(0x80004008n,8,BigInt(DISK/512));let check=change(d.start,{phase:2,chain:d.chain}),end=change(check,{phase:4,length:512,pos:DISK,result:1})
  add('virtio disk capacity checked before DMA',check,{},result(end,{code:2}),d.r)
  d=setup(99);check=change(d.start,{phase:2,chain:d.chain});end=change(check,{phase:4,type:99,length:512,result:2});add('virtio unsupported operation completes UNSUPP',check,{},result(end,{code:2}),d.r)
  d=setup(0,0);check=change(d.start,{phase:2,chain:d.chain});end=change(check,{phase:4});add('virtio zero byte transfer goes directly to completion',check,{},result(end,{code:2}),d.r)
  const unready=change(d.start,{ready:0});add('virtio notification waits for queue ready',unready,{},result(unready),d.r)
  return out
}

function syntax(f){
  const stack=[],arity={IF:[2,3],IFERROR:[1,2],VALUE:[1,1],INDEX:[2,4],SPLIT:[2,4],REDUCE:[3,3],SWITCH:[3,999],LAMBDA:[2,999],LET:[3,999],TEXTJOIN:[3,999]}
  let str=false
  for(let i=0;i<f.length;i++){
    const c=f[i]
    if(c==='"'){if(str&&f[i+1]==='"'){i++;continue}str=!str;continue}if(str)continue
    if(c==='('||c==='{'){const name=c==='('?f.slice(0,i).match(/[A-Za-z_][A-Za-z_0-9]*$/)?.[0]||'':'';stack.push({name,start:i,n:1,kind:c})}
    else if(c===','&&stack.length)stack.at(-1).n++
    else if(c===')'||c==='}'){
      const t=stack.pop();assert(t,`unexpected ${c} at ${i}: ${f.slice(i-70,i+20)}`);assert.equal(t.kind,c===')'?'(':'{')
      const a=arity[t.name];if(a)assert(t.n>=a[0]&&t.n<=a[1],`${t.name} has ${t.n} arguments at ${t.start}: ${f.slice(t.start,t.start+100)}`)
      if(t.name==='LET')assert(t.n%2===1,`LET has ${t.n} arguments at ${t.start}`)
    }
  }
  assert(!str,'unclosed string');assert.equal(stack.length,0,'unclosed parentheses')
}

export function tests(){
  const s=initial(),v=values(s)
  assert.equal(fields.length,47);assert.equal(Object.keys(v).length,47);assert.equal(v.mtimecmp,'4294967295~4294967295')
  assert(!/[;#@!]/.test(s));assert(devices().length<20000);assert(!/\b(?:eval|fetch)\(/.test(devices()))
  const m=new RV();m.input('AZ');m.write(0x10000000n,1,66n);const p=values(pack(m.dev));assert.equal(p.rx,'x415A');assert.equal(p.tx,'x42');assert.equal(p.txseq,'1~0')
  assert.equal(values(change(s,{phase:3,pos:123})).pos,'123');syntax(formula(s))
  const c=cases();assert(c.length>60);for(const x of c){assert(x.formula.length<50000);assert(x.want.length<50000);assert(!x.want.includes('undefined'))}
  return {checks:12,fixtures:c.length,bindings:devices().length,maxFormula:Math.max(...c.map(x=>x.formula.length)),note:'Generator/serialization and fixture construction only; execute cases() in native Google Sheets before runtime claims.'}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(process.argv[2]==='test')console.log(JSON.stringify(tests()))
  else throw Error('node dev.mjs test')
}
