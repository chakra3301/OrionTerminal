import { clamp } from './model'

export type BrowserPrefs={full:boolean;right:boolean;one:boolean;size:number;autoHide:boolean}
const prefKey='orion.daw.browser.v1'

export function browserPrefs():BrowserPrefs {
  const defaults={full:false,right:false,one:false,size:22,autoHide:false}
  try {
    const data=JSON.parse(localStorage.getItem(prefKey)??'{}')
    return {full:data.full===true,right:data.right===true,one:data.one===true,autoHide:data.autoHide===true,
      size:Number.isInteger(data.size)?clamp(data.size,17,36):defaults.size}
  } catch { return defaults }
}

export function saveBrowserPrefs(prefs:BrowserPrefs) {
  try {localStorage.setItem(prefKey,JSON.stringify(prefs))}catch { /* session controls remain active */ }
}
