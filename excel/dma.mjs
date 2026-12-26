// First virtio-blk transaction. B1 is the CPU state at the doorbell and
// B2 is the read-only medium, in the same hex word order as RAM. All
// addresses below come from the live queue registers and descriptors.
import {base,pageCount,tail} from './core.mjs'

export const notice = '~1000105000000000'
export function transfer() {
  const rows = {}
  const put = (row,label,formula) => {
    rows['B'+row] = {label,formula:row===3?formula:`IF(B3,${formula},"")`}
  }
  put(3,'Queue 0 notified',`RIGHT(B1,17)="${notice}"`)
  put(4,'RAM before transfer',`MID(B1,${tail},LEN(B1)-${tail-1}-17)`)
  const io = offset => `HEX2DEC(rv_ioread(B4,${0x10001000+offset}))`
  const ram = (addr,n) => `HEX2DEC(rv_load(B4,${addr},${n}))`
  for (const [i,label] of ['Descriptors','Available ring','Used ring'].entries()) {
    const offset=128+16*i
    put(5+i,label,`IF(${io(offset+4)}=0,${io(offset)},NA())`)
  }
  put(8,'Queue length',io(56))
  put(9,'Available index',ram('B6+2',2))
  put(10,'Used index',ram('B7+2',2))
  put(11,'Head',ram('B6+4',2))
  const fits = (a,n) => `AND(${a}>=${base},${a}+${n}<=${base+pageCount*4096})`
  for (const i of [0,1,2]) {
    const r=12+5*i, id='B'+(r-1)
    put(r,'Descriptor '+i,`IF(${id}<B8,B5+16*${id},NA())`)
    put(r+1,'Buffer address',`IF(${ram('B'+r+'+4',4)}=0,${ram('B'+r,4)},NA())`)
    put(r+2,'Length',ram('B'+r+'+8',4))
    put(r+3,'Flags',ram('B'+r+'+12',2))
    put(r+4,'Next',ram('B'+r+'+14',2))
  }
  put(27,'Request type',ram('B13',4))
  put(28,'Starting sector',`IF(${ram('B13+12',4)}=0,${ram('B13+8',4)},NA())`)
  // Accept only the first direct, three-descriptor read issued by xv6.
  // No out-of-window sector is silently replaced by a zero-filled block.
  const checks = [
    io(112)+'=15',io(68)+'=1',io(48)+'=0','B8=8','B9=1','B10=0',
    fits('B5',128),fits('B6',20),fits('B7',68),
    'B11<>B16','B11<>B21','B16<>B21',
    'B14=16','B15=1','B19=1024','B20=3','B24=1','B25=2',
    fits('B13',16),fits('B18',1024),fits('B23',1),
    'MOD(B18,8)=0','B27=0','B28*512+B19<=LEN(B2)/2'
  ]
  put(29,'Valid request',`AND(${checks.join(',')})`)
  put(30,'Transfer input','IF(B29,B4,NA())')
  for (let i=0;i<128;i++) {
    put(31+i,'Data +'+8*i,`rv_store(B${30+i},B18+${8*i},8,MID(B2,1024*B28+${1+16*i},16))`)
  }
  put(159,'Status byte','rv_store(B158,B23,1,"00")')
  put(160,'Used head','rv_store(B159,B7+4,4,DEC2HEX(B11,8))')
  put(161,'Used length','rv_store(B160,B7+8,4,DEC2HEX(B19+1,8))')
  put(162,'Publish used index','rv_store(B161,B7+2,2,DEC2HEX(B10+1,4))')
  put(163,'RAM and interrupt status','B162&"~1000106000000001"')
  put(164,'State after DMA',`LEFT(B1,${tail-1})&B163`)
  put(165,'Next available index','HEX2DEC(rv_load(B163,B7+2,2))')
  put(166,'Superblock magic','rv_load(B163,B18,4)')
  put(167,'Filesystem blocks','HEX2DEC(rv_load(B163,B18+4,4))')
  put(168,'Completion length','HEX2DEC(rv_load(B163,B7+8,4))')
  put(169,'Interrupt status','HEX2DEC(rv_ioread(B163,268439648))')
  return rows
}

export function media(bytes) {
  if (bytes.length<4096) throw Error('Missing disk page')
  return Buffer.from(bytes.subarray(0,4096)).swap64().toString('hex').toUpperCase()
}
