import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronsDown, ChevronsLeft, ChevronsRight, ChevronsUp } from 'lucide-react'

// Size the toolbar against its full row, even while the scroll buttons take
// space. A pinned roll changes width without a corresponding window resize.
export function EditorToolbar({children}:{children:ReactNode}) {
  const tools=useRef<HTMLDivElement>(null)
  const [edges,show]=useState(0)
  const [wrapped,wrap]=useState(false)
  useLayoutEffect(()=>{
    const node=tools.current!
    const row=node.parentElement!
    function update() {
      const width=node.scrollWidth
      const from=node.scrollLeft
      show(width<=row.clientWidth+1?0:(from>1?1:0)|(from+node.clientWidth<width-1?2:0))
    }
    const sizes=new ResizeObserver(update)
    function watch() {
      sizes.disconnect()
      sizes.observe(row)
      sizes.observe(node)
      for(const child of node.children)sizes.observe(child)
      update()
    }
    const structure=new MutationObserver(watch)
    structure.observe(node,{childList:true})
    node.addEventListener('scroll',update,{passive:true})
    watch()
    return ()=>{
      node.removeEventListener('scroll',update)
      structure.disconnect()
      sizes.disconnect()
    }
  },[])
  function page(direction:number) {
    const node=tools.current!
    node.scrollLeft+=direction*Math.round(node.clientWidth*.8)
  }
  return <div role="group" aria-label="Editor toolbar" className={'daw-ed-tools-shell'+(wrapped?' wrapped':'')}>
    {wrapped?<button type="button" title="Collapse toolbar" aria-label="Collapse toolbar" onClick={()=>wrap(false)}><ChevronsUp size={15}/></button>:
      (edges&1)===0&&edges?<button type="button" title="Expand toolbar" aria-label="Expand toolbar" onClick={()=>wrap(true)}><ChevronsDown size={15}/></button>:
      !!edges&&<button type="button" title="Previous toolbar controls" aria-label="Previous toolbar controls"
      disabled={!(edges&1)} onClick={()=>page(-1)}><ChevronsLeft size={15}/></button>}
    <div className="daw-ed-tools" ref={tools} onWheel={e=>{
      const node=e.currentTarget
      if(!e.deltaX&&!e.ctrlKey&&!e.metaKey&&node.scrollWidth>node.clientWidth&&
        !(e.target as Element).closest('input,select'))node.scrollLeft+=e.deltaY
    }}>{children}</div>
    {!wrapped&&!!edges&&<button type="button" title="More toolbar controls" aria-label="More toolbar controls"
      disabled={!(edges&2)} onClick={()=>page(1)}><ChevronsRight size={15}/></button>}
  </div>
}
