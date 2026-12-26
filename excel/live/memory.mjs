import {ram,disk,pages,pos,read,num,low,zero} from './layout.mjs'

// Between commits, each word record is # + physical address + full value.
// Newest first for forwarding. Replay from the other end on page commit.
export function memory(add) {
  add('ram',`_m,_a,LET(_tag,"#"&DEC2HEX(_a-MOD(_a,8),8),_i,IFERROR(FIND(_tag,_m),0),
    IF(_i,MID(_m,_i+9,16),LET(_pg,INDEX(${pages},1+INT((_a-${ram})/4096)),
      IF(LEN(_pg)=8,${zero},MID(_pg,9+16*INT(MOD(_a,4096)/8),16)))))`)
  add('load',`_m,_a,_n,HEX2DEC(MID(lv_ram(_m,_a),17-2*(MOD(_a,8)+_n),2*_n))`)
  add('store',`_m,_a,_n,_v,"#"&DEC2HEX(_a-MOD(_a,8),8)&
    IF(_n=8,_v,REPLACE(lv_ram(_m,_a),17-2*(MOD(_a,8)+_n),2*_n,RIGHT(_v,2*_n)))&_m`)
  add('mark',`_m,_t,IF(LEN(_t)=8,_m,"#"&RIGHT(_t,24)&_m)`)
  add('pa','_t,HEX2DEC(LEFT(_t,8))')
  // A successful lookup contains the PA and an optional A/D write.
  // Faults start with '?'. Walkers never write the page tables themselves.
  add('walk',`_s,_m,_va,_kind,_r,_size,
    IF(LEFT(_r,1)<>"@",_r,LET(_table,HEX2DEC(RIGHT(_r,8)),
      _at,_table+8*MOD(INT(_va/_size),512),
      IF(OR(_at<${ram},_at>=${disk}),"?",LET(
        _word,lv_ram(_m,_at),_pte,rv_lo(_word),_page,INT(_pte/1024)*4096,
        _user,BITAND(_pte,16),_mode,${num('mode')},_ms,${low(0x300)},
        IF(OR(rv_hi(_word)<>0,_pte>=1073741824,BITAND(_pte,1)=0,BITAND(_pte,6)=4),"?",
          IF(BITAND(_pte,10)=0,
             IF(OR(_size=4096,BITAND(_pte,208)<>0),"?","@"&DEC2HEX(_page,8)),
             IF(OR(MOD(_page,_size)<>0,
                IF(_mode=0,_user=0,AND(_user,OR(_kind=8,BITAND(_ms,262144)=0))),
                AND(BITAND(_pte,_kind)=0,NOT(AND(_kind=2,BITAND(_pte,8),BITAND(_ms,524288))))),"?",
                LET(_new,BITOR(_pte,IF(_kind=4,192,64)),_pa,DEC2HEX(_page+MOD(_va,_size),8),
                  IF(_pte=_new,_pa,IF(BITAND(rv_hi(${read(0x30a)}),536870912),
                    _pa&DEC2HEX(_at,8)&rv_pack(0,_new),"?"))))))))))`)
  add('translate',`_s,_m,_va,_kind,LET(_root,${read(0x180)},_mode,${num('mode')},
    IF(OR(_va<0,_va>=274877906944),"?",
    IF(OR(_mode=3,_root=${zero}),IF(_va<4294967296,DEC2HEX(_va,8),"?"),
      IF(LEFT(_root,11)<>"80000000000","?",LET(
        _top,"@"&DEC2HEX(rv_lo(_root)*4096,8),
        _a,lv_walk(_s,_m,_va,_kind,_top,1073741824),
        _b,IF(LEFT(_a,1)="@",lv_walk(_s,_m,_va,_kind,_a,2097152),_a),
        IF(LEFT(_b,1)="@",lv_walk(_s,_m,_va,_kind,_b,4096),_b))))))`)
  add('prefix',`_state,LEFT(_state,FIND("!",_state)-1)`)
  add('log',`_state,MID(_state,FIND("!",_state)+1,32767)`)
  add('epoch',`_state,MID(_state,${pos.time},8)`)
  // One self-referential scalar per page. A successor cannot start until
  // every target carries the generation of the last CPU result.
  add('apply',`_prev,_log,_id,_tag,
    IF(LEFT(_log,9)=_tag&"001",_id&REPT(MID(_log,10,16),512),IF(OR(LEFT(_prev,8)=_id,
    IFERROR(FIND(_tag,_log),0)=0),_prev,_id&
    REDUCE(IF(LEN(_prev)=8,REPT("0",8192),RIGHT(_prev,8192)),
      SEQUENCE(LEN(_log)/25,1,LEN(_log)-24,-25),
      LAMBDA(_page,_at,IF(MID(_log,_at,6)=_tag,
        REPLACE(_page,1+2*HEX2DEC(MID(_log,_at+6,3)),16,MID(_log,_at+9,16)),_page)))))`)
  add('ready',`_log,_id,IF(_log="",TRUE,
     REDUCE(TRUE,SEQUENCE(LEN(_log)/25,1,2,25),LAMBDA(_ok,_at,
     AND(_ok,LEFT(INDEX(${pages},1+HEX2DEC(MID(_log,_at,5))-524288),8)=_id))))`)
}
