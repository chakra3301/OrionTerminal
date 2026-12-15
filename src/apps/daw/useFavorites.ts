import { useSyncExternalStore } from 'react'

const key='orion.daw.favorites'
let cache:string[]|undefined
function read() {
  if(cache)return cache
  try {
    const data:unknown=JSON.parse(localStorage.getItem(key)??'[]')
    if(Array.isArray(data))return cache=data.filter(item=>typeof item==='string').slice(-5000)
  } catch { /* Use in-memory favorites in private previews. */ }
  return cache=[]
}
const listeners=new Set<()=>void>()
function broadcast(){for(const fn of listeners)fn()}
function updated(e:StorageEvent) {
  if(e.key===key||e.key===null){cache=undefined;broadcast()}
}
function subscribe(fn:()=>void) {
  if(!listeners.size)window.addEventListener('storage',updated)
  listeners.add(fn)
  return ()=>{
    listeners.delete(fn)
    if(!listeners.size)window.removeEventListener('storage',updated)
  }
}
function toggleFavorite(id:string) {
  const favorites=read()
  cache=favorites.includes(id)?favorites.filter(s=>s!==id):favorites.concat(id).slice(-5000)
  try { localStorage.setItem(key,JSON.stringify(cache)) } catch { /* session only */ }
  broadcast()
}
export function useFavorites() {
  return {favorites:useSyncExternalStore(subscribe,read),toggleFavorite}
}
