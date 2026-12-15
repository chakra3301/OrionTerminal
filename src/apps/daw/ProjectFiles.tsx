import { useEffect, useState } from 'react'
import { Clock3, History, Save, Music2, Search } from 'lucide-react'
import { Dialog } from './controls'
import { recents, versions, type Recent } from './persistence'
import { errorText } from './session'

interface Props {
  current:string;name:string;close:()=>void;open:(file:Recent)=>void
  save:()=>Promise<Recent>
}

const format=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})

export function ProjectFiles({current,name,close,open,save}:Props) {
  const [all,setAll]=useState<Recent[]>([])
  const [backups,setBackups]=useState<Recent[]>([])
  const [search,query]=useState('')
  const [tab,show]=useState(current)
  const [busy,setBusy]=useState(false)
  const [error,report]=useState('')
  useEffect(()=>{
    let active=true
    void recents().then(rows=>{if(active)setAll(rows)}).catch(e=>{if(active)report(errorText(e))})
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    let active=true
    setBackups([])
    void versions(tab).then(rows=>{if(active)setBackups(rows)}).catch(()=>{if(active)report('Versions require available local storage.')})
    return ()=>{active=false}
  },[tab])
  const currentRow=all.find(r=>r.id===current)
  const files=[...currentRow?[{...currentRow,name}]:[],...all.filter(r=>r.id!==current)]
  const selected=files.find(r=>r.id===tab)
  async function saveNow(){
    setBusy(true)
    try {
      const version=await save()
      if(tab===current)setBackups(rows=>[version,...rows.filter(row=>row.id!==version.id)])
      else show(current)
      report('')
    } catch(e){report('Could not save a version. '+errorText(e))}
    finally{setBusy(false)}
  }
  return <Dialog title="Local projects and versions" close={close}>
    <div className="dw-project-files">
      <label><Search size={15}/><input aria-label="Find project" className="dw-field" value={search} placeholder="Find a project" onChange={e=>query(e.target.value)}/></label>
      <div className="dw-project-list">
        {files.filter(r=>r.name.toLowerCase().includes(search.trim().toLowerCase())).map(r=>
          <button key={r.id} onClick={()=>show(r.id)} className={r.id===tab?'on':''}
            onDoubleClick={()=>{if(r.id!==current)open(r)}} title={r.name}>
            <Music2 size={14}/><span>{r.name}<small>{r.bpm} BPM · {format.format(r.updated)}</small></span>
            {r.temporary?<em>Temporary</em>:r.id===current&&<strong>Current</strong>}
          </button>)}
      </div>
      <label><History size={15}/><b>Versions</b><span>{selected?.name??name}</span></label>
      <div className="dw-project-list versions">
        {!backups.length&&<p>No previous versions.</p>}
        {backups.map(r=><button key={r.id} onClick={()=>open(r)} title="Restore as a new project">
          {r.automatic?<Clock3 size={14}/>:<Save size={14}/>}<span>{format.format(r.updated)}
            <small>{r.automatic?'Auto backup':'Saved version'} · {r.bpm} BPM</small></span><strong>Open copy</strong>
        </button>)}
      </div>
      <p>{error||'Automatic backups follow edits every five minutes. The five most recent backups and all manually saved versions are kept locally.'}</p>
      <div className="dw-actions">
        <button onClick={close}>Close</button>
        <button disabled={busy} onClick={()=>void saveNow()}>Save current version</button>
        <button disabled={busy||tab===current||!selected} onClick={()=>selected&&open(selected)}>Open project</button>
      </div>
    </div>
  </Dialog>
}
