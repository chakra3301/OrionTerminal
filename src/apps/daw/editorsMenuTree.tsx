import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import type { MenuItem } from './controls'
import { clamp } from './model'
import './editorsMenuTree.css'

type Menu={items:MenuItem[];x:number;y:number}
type Branch={items:MenuItem[];label?:string}
const idle:number[]=[]
const buttons=(node:HTMLElement)=>Array.from(node.querySelectorAll<HTMLButtonElement>('button:enabled[data-index]'))
const anchor=(node:HTMLElement,index:number)=>node.querySelector<HTMLButtonElement>('[data-index="'+index+'"]')!

// Each column is an independent scroll area. Keeping them as siblings avoids
// clipping descendants inside their parent's overflow viewport.
export function PopMenu({menu,close}:{menu:Menu;close:()=>void}) {
  const ref=useRef<HTMLDivElement>(null)
  const [tree,update]=useState({menu,path:idle})
  const path=tree.menu===menu?tree.path:idle
  const columns:Branch[]=[menu]
  for(const i of path) {
    const node=columns.at(-1)!.items[i]
    if(!node?.children)break
    columns.push({items:node.children,label:node.text})
  }
  const hover=useRef<number|undefined>(undefined)
  const keyboard=useRef<number|undefined>(0)
  const typeahead=useRef({time:0,keys:''})
  function cancel() {
    if(hover.current!==undefined)window.clearTimeout(hover.current)
    hover.current=undefined
  }
  useLayoutEffect(()=>{
    keyboard.current=0
    typeahead.current.keys=''
    return cancel
  },[menu])
  useLayoutEffect(()=>{
    const layer=ref.current!
    const panels=Array.from(layer.querySelectorAll<HTMLDivElement>('[role="menu"]'))
    function position() {
      const rect=layer.getBoundingClientRect()
      panels.forEach((panel,n)=>{
        let x=menu.x-rect.left,y=menu.y-rect.top
        if(n) {
          const parent=panels[n-1]!
          const host=parent.getBoundingClientRect()
          const trigger=anchor(parent,path[n-1]!).getBoundingClientRect()
          const right=rect.right-host.right,left=host.left-rect.left
          const width=panel.offsetWidth
          x=width<=right||right>=left?host.right-rect.left-3:left-width+3
          y=trigger.top-rect.top-4
          panel.classList.toggle('overlay',width>Math.max(left,right)+2)
        }
        panel.style.left=clamp(x,2,Math.max(2,rect.width-panel.offsetWidth-2))+'px'
        panel.style.top=clamp(y,2,Math.max(2,rect.height-panel.offsetHeight-2))+'px'
      })
    }
    position()
    if(keyboard.current!==undefined) {
      const panel=panels[keyboard.current]
      if(panel) {
        const enabled=buttons(panel)
        const selected=panel.querySelector<HTMLButtonElement>('button:enabled[aria-expanded=true]')
        const button=selected??enabled[0]
        if(button)button.focus({preventScroll:true})
        else panel.focus({preventScroll:true})
      }
      keyboard.current=undefined
    }
    const observer=new ResizeObserver(position)
    observer.observe(layer)
    return ()=>observer.disconnect()
  },[menu,path])
  function open(depth:number,index:number,focus:boolean) {
    cancel()
    const next=path.slice(0,depth)
    const item=columns[depth]!.items[index]
    if(item?.children&&!item.disabled)next.push(index)
    if(focus)keyboard.current=next.length
    update({menu,path:next})
  }
  function back(depth:number) {
    cancel()
    const panel=ref.current!.querySelectorAll<HTMLDivElement>('[role="menu"]')[depth-1]!
    anchor(panel,path[depth-1]!).focus({preventScroll:true})
    update({menu,path:path.slice(0,depth-1)})
  }
  function keys(e:KeyboardEvent<HTMLDivElement>,depth:number) {
    const el=e.currentTarget
    cancel()
    if(e.key==='Escape'||e.key==='ArrowLeft') {
      e.preventDefault()
      if(depth)back(depth)
      else if(e.key==='Escape')close()
      return
    }
    const nodes=buttons(el)
    const current=nodes.findIndex(node=>node===document.activeElement)
    if(e.key==='ArrowRight') {
      e.preventDefault()
      const node=nodes[current]
      if(node?.hasAttribute('aria-haspopup'))open(depth,Number(node.dataset.index),true)
      return
    }
    if(!nodes.length)return
    let next=-1
    if(e.key==='Home')next=0
    else if(e.key==='End')next=nodes.length-1
    else if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Tab') {
      const reverse=e.key==='ArrowUp'||e.shiftKey&&e.key==='Tab'
      next=(current+(reverse?-1:1)+nodes.length)%nodes.length
    } else if(e.key.length===1&&e.key!==' '&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.nativeEvent.isComposing) {
      const at=performance.now(),letter=e.key.toLowerCase()
      const before=at-typeahead.current.time<700?typeahead.current.keys:''
      if(!before&&!e.repeat){
        const hot=nodes.find(node=>columns[depth]!.items[Number(node.dataset.index)]?.shortcut?.toLowerCase()===letter)
        if(hot){e.preventDefault();hot.click();return}
      }
      const keys=before===letter?letter:before+letter
      typeahead.current={time:at,keys}
      for(let i=0;i<nodes.length;i++){
        const index=(Math.max(0,current+(keys===letter?1:0))+i)%nodes.length
        const item=columns[depth]!.items[Number(nodes[index]!.dataset.index)]
        if(item?.text.toLowerCase().startsWith(keys)){next=index;break}
      }
    } else return
    e.preventDefault()
    if(next<0)return
    if(path.length>depth)open(depth,-1,false)
    nodes[next]!.focus()
  }
  return <div className="dw-shade menu" ref={ref} onPointerDown={e=>{
    if(e.target===e.currentTarget){e.preventDefault();close()}
  }}>
    {columns.map(({items,label},depth)=>
      <div className="dw-menu dw-menu-tree" key={depth?path.slice(0,depth).join('/'):'root'}
        role="menu" aria-label={label} tabIndex={-1} onKeyDown={e=>keys(e,depth)}
        onPointerEnter={cancel} onPointerLeave={cancel}
        onScroll={()=>{if(path.length>depth)open(depth,-1,false)}}>
        {depth>0&&<button type="button" className="dw-menu-back" aria-label="Back" onClick={()=>back(depth)}><ChevronLeft size={14}/>{label}</button>}
        {items.map((item,i)=>item?<button key={i} type="button" role="menuitem" disabled={item.disabled}
          data-index={i} aria-keyshortcuts={item.shortcut} aria-haspopup={item.children?'menu':undefined} aria-expanded={item.children?path[depth]===i:undefined}
          onPointerEnter={e=>{
            cancel()
            if(e.pointerType==='touch'||path[depth]===i||!item.children&&path.length<=depth)return
            hover.current=window.setTimeout(()=>open(depth,i,false),path.length>depth?240:135)
          }}
          onClick={()=>{
            cancel()
            if(item.children)return open(depth,i,true)
            close()
            item.run()
          }}>
          <span style={{color:item.color}}>{item.checked?<Check size={12}/>:item.color?'●':null}</span>
          <span className="dw-menu-label">{item.text}</span><small>{item.hint}{item.children&&<ChevronRight size={12}/>}</small>
        </button>:<hr key={i}/>)}
      </div>)}
  </div>
}
