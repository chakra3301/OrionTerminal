import { uid, type Project } from './model'
import { parseProject } from './persistence'
import { basicTemplate, starter, summarize, templateSnapshot, type TemplateInfo } from './templates'

const prefsKey='orion.daw.templates'
type Settings={defaultId:string; startup:boolean}
export function templateSettings():Settings {
  try {
    const prefs=JSON.parse(localStorage.getItem(prefsKey)??'null')
    if(typeof prefs?.defaultId==='string')return {defaultId:prefs.defaultId,startup:prefs.startup===true}
  } catch { /* Browsing with storage disabled still supports built-in sessions. */ }
  return {defaultId:basicTemplate,startup:false}
}
export function setTemplateSettings(settings:Settings) {
  localStorage.setItem(prefsKey,JSON.stringify(settings))
}

// The browser list reads only small summaries, even if projects contain
// long recordings. A single transaction updates the two stores together.
async function transaction<T>(write:boolean,fn:(entries:IDBObjectStore,projects:IDBObjectStore)=>IDBRequest<T>) {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('orion-daw-templates',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('entries',{keyPath:'id'})
      req.result.createObjectStore('projects')
    }
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(['entries','projects'],write?'readwrite':'readonly')
      tx.onabort=()=>reject(tx.error??new Error('Could not update templates. Check available storage.'))
      try{
        const request=fn(tx.objectStore('entries'),tx.objectStore('projects'))
        tx.oncomplete=()=>resolve(request.result)
      }catch(err){tx.abort();reject(err)}
    })
  }finally{db.close()}
}
export async function savedTemplates() {
  const rows:TemplateInfo[]=await transaction(false,entries=>entries.getAll())
  return rows.sort((a,b)=>b.saved!-a.saved!)
}
export async function saveTemplate(p:Project,title:string,clearScore:boolean) {
  const name=title.trim().slice(0,100)
  if(!name)throw new Error('Enter a name for this template.')
  const project=parseProject(templateSnapshot(p,clearScore))
  const row:TemplateInfo={id:'saved-'+uid(),name,group:'My templates',saved:Date.now(),...summarize(project),
    detail:(clearScore?'Setup only':'Full project')+' · '+(project.alternates?.length?project.alternates.length+1+' arrangements · ':'')+
      project.patterns.length+(project.patterns.length===1?' pattern':' patterns')+' · '+project.clips.length+' clips'}
  await transaction(true,(entries,projects)=>{
    projects.add(project,row.id)
    return entries.add(row)
  })
  return row
}
export async function removeTemplate(id:string) {
  await transaction(true,(entries,projects)=>{
    projects.delete(id)
    return entries.delete(id)
  })
}
export async function readTemplate(id=templateSettings().defaultId) {
  if(!id.startsWith('saved-'))return starter(id)
  const value=await transaction(false,(_,projects)=>projects.get(id))
  if(!value)throw new Error('This template is no longer available. Select another in New from template.')
  return parseProject(value)
}
