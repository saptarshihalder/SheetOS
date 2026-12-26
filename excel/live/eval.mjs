// CPU test harness only. Compile this repository's generated Excel expressions
// to JS to exercise long guest runs. Never evaluate user-supplied workbooks.
import assert from 'node:assert/strict'
import {pages} from './layout.mjs'

const digits = Array.from({length:65536},(_,i)=>i.toString(16).toUpperCase().padStart(4,'0'))
function hex(x,n){
  if(n===8 && x>>>0===x) return digits[x>>>16]+digits[x&65535]
  if(!Number.isSafeInteger(x)||x<0||x>=16**n||n>10) throw Error('DEC2HEX '+x+' / '+n)
  if(n===10)return digits[Math.floor(x/4294967296)].slice(2)+digits[x>>>16]+digits[x&65535]
  return x.toString(16).toUpperCase().padStart(n,'0')
}
function dec(s){
  const x=parseInt(s,16)
  if(!Number.isFinite(x)||s.length>10)throw Error('HEX2DEC '+s)
  return x>=2**39?x-2**40:x
}
const functions={
  LEN:s=>s.length,INT:Math.floor,ABS:Math.abs,NOT:a=>!a,
  CHAR:n=>n>0&&n<256?String.fromCharCode(n):fail('CHAR'),
  MOD:(a,b)=>a-b*Math.floor(a/b),
  LEFT:(s,n)=>s.slice(0,n),RIGHT:(s,n)=>n?s.slice(-n):'',
  MID:(s,n,l)=>n>=1&&l>=0?s.slice(n-1,n-1+l):fail('MID'),
  REPT:(s,n)=>s.repeat(n),
  REPLACE:(s,n,l,t)=>n>=1&&l>=0?s.slice(0,n-1)+t+s.slice(n-1+l):fail('REPLACE'),
  HEX2DEC:dec,DEC2HEX:hex,
  BITAND:(a,b)=>(a&b)>>>0,BITOR:(a,b)=>(a|b)>>>0,BITXOR:(a,b)=>(a^b)>>>0,
  INDEX:(xs,n)=>xs[n-1]??fail('INDEX '+n),
  FIND:(t,s)=>s.indexOf(t)+1||fail('FIND'),
  MATCHPOS:(t,s)=>s.indexOf(t)+1,
  SEQUENCE:(n,cols=1,k=1,step=1)=>({n,cols,k,step}),
  REDUCE:(v,{n,cols,k,step},fn)=>{
    if(cols!==1||n<=0||!Number.isInteger(n))fail('SEQUENCE')
    for(let i=0;i<n;i++,k+=step)v=fn(v,k)
    return v
  },
  NA:()=>fail('NA')
}
function fail(t){throw Error(t)}
const prec={'=':1,'<>':1,'<':1,'>':1,'<=':1,'>=':1,'&':2,'+':3,'-':3,'*':4,'/':4,'^':5}
const op={'=':'===','<>':'!==','^':'**'}
function parse(source,names){
  const tokens=source.match(/"[^"]*"|\d+|[a-zA-Z_][\w.!$:]*|<>|>=|<=|./g)
  let pos=0
  const take=()=>tokens[pos++]
  function atom(){
    const t=take()
    if(t==='('){const v=expr();assert.equal(take(),')');return '('+v+')'}
    if(t==='-')return '(-'+atom()+')'
    if(t.startsWith('"'))return JSON.stringify(t.slice(1,-1))
    if(/^\d+$/.test(t))return t
    if(t===pages)return 'banks'
    if(t==='TRUE'||t==='FALSE')return t.toLowerCase()
    if(/^_xlpm\._\w+$/.test(t))return t.slice(6)
    const name=t.replace(/^_xlfn\./,'')
    assert.equal(take(),'(',t)
    const args=[]
    if(tokens[pos]!==')')for(;;){
      args.push(expr())
      if(tokens[pos]!==',')break
      take()
    }
    assert.equal(take(),')',name)
    if(name==='LAMBDA'||name==='LET'){
      const body=args.pop(), bindings=[], seen=new Set()
      while(args.length){
        const k=args.shift()
        assert(/^_\w+$/.test(k)&&!seen.has(k),k)
        seen.add(k)
        bindings.push(name==='LET'?k+'='+args.shift():k)
      }
      return name==='LET'?`(()=>{const ${bindings};return ${body}})()`:`((${bindings})=>${body})`
    }
    const [a,b,c]=args
    if(name==='IF'){assert.equal(args.length,3);return `(${a}?${b}:${c})`}
    if(name==='CHOOSE')return `(()=>{switch(${a}){${args.slice(1).map((v,i)=>'case '+(i+1)+':return '+v+';').join('')}default:return NA()}})()`
    if(name==='AND'||name==='OR')return '(!!('+args.join(name==='AND'?'&&':'||')+'))'
    if(name==='IFERROR'){
      if(a.startsWith('FIND(')&&b==='0')return 'MATCHPOS'+a.slice(4)
      return `(()=>{try{return ${a}}catch{return ${b}}})()`
    }
    assert(Object.hasOwn(functions,name)||Object.hasOwn(names,name),name)
    return `${name}(${args})`
  }
  function expr(rank=0){
    let a=atom()
    while(prec[tokens[pos]]>rank){
      const o=take(),b=expr(prec[o])
      a=o==='&'?`(""+${a}+${b})`:`(${a}${op[o]||o}${b})`
    }
    return a
  }
  const value=expr()
  assert.equal(pos,tokens.length)
  return value
}
export function compile(names,banks){
  const lines=Object.entries(names).map(([k,s])=>{
    assert(/^(lv|rv)_\w+$/.test(k))
    try{return 'const '+k+'='+parse(s,names)}catch(e){throw Error(k+' '+e.message,{cause:e})}
  })
  return Function('banks',...Object.keys(functions),'"use strict";\n'+lines.join(';\n')+
    ';\nreturn {'+Object.keys(names)+'}')(banks,...Object.values(functions))
}
