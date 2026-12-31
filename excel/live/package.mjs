// Test the exact serialized program. Never compile arbitrary Excel code.
// Inspect the supplied file as data and accept only the expected generated
// expressions, image pages and power-on state for this build.
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {image} from './image.mjs'

export function coldPackage(path,dir){
  const trusted=image(dir)
  const data=execFileSync(process.env.PYTHON||'python3',['-B','-c',`
import json,sys
sys.path.insert(0,"excel/live")
import audit
from zipfile import ZipFile
import xml.etree.ElementTree as ET

state, io, pages = audit.load(sys.argv[1], cold=True)
with ZipFile(sys.argv[1]) as z:
    root = ET.fromstring(z.read("xl/workbook.xml"))
    names = {n.get("name"): n.text for n in root.findall(".//{*}definedName")
             if n.get("name").startswith(("lv_", "rv_"))}
json.dump(dict(initial=state, io=io, banks=list(pages.values()), names=names),sys.stdout)
`,path],{maxBuffer:80*1024*1024})
  const actual=JSON.parse(data)
  assert.equal(actual.initial,trusted.initial,'Expected a cold power-on state')
  assert.equal(actual.io,trusted.io)
  assert.deepEqual(actual.names,trusted.names)
  assert.equal(actual.banks.length,trusted.banks.length)
  for(const [i,value] of actual.banks.entries())
    assert(value===trusted.banks[i],'Power-on mismatch at bank '+i)
  return {...actual,kernel:trusted.kernel,disk:trusted.disk}
}
