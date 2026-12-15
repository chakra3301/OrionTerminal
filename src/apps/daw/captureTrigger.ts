export type InputCue='transport'|'audio'

// Trigger the transport synchronously in the first note's stack. Awaiting a
// promise before launch loses the triggering note and splits incoming chords.
export function inputTrigger(){
  type Entry={kind:InputCue;start:()=>Promise<boolean>;resolve:(ready:boolean)=>void;reject:(reason:unknown)=>void}
  let next:Entry|undefined
  const listeners=new Set<()=>void>()
  function replace(entry?:Entry){
    next=entry
    for(const listener of listeners)listener()
  }
  function cancel(){
    const old=next
    if(!old)return
    replace()
    old.resolve(false)
  }
  return {
    get:()=>next?.kind,
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}},
    arm(kind:InputCue,start:()=>Promise<boolean>){
      cancel()
      return new Promise<boolean>((resolve,reject)=>replace({kind,start,resolve,reject}))
    },
    cancel,
    fire(){
      const entry=next
      if(!entry)return false
      replace()
      try{entry.start().then(entry.resolve,entry.reject)}
      catch(e){entry.reject(e)}
      return true
    },
  }
}
