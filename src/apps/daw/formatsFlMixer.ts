import { canRoute } from './audioRouting'
import { mixerAddress } from './formatsFlAutomation'
import type { MixerEffects } from './formatsFlEffects'
import { defaultBands, eqFrequency } from './insertEq'
import { makeInsert, type MixerBand, type Project } from './model'

export function importMixer(
  project: Project, names: Map<number,string>, routes: Map<number,Uint8Array>,
  params: DataView | undefined, count: number, warnings: Set<string>, initial?: DataView, effects?: MixerEffects,
) {
  const gains = new Map<number,number>()
  const levels = new Map<number,{volume?: number; pan?: number; separation?:number; eq?:MixerBand[]}>()
  // The final source maps to FL's special send, not a regular insert.
  const max = count ? Math.min(500, count-2) : 500
  // Each event 225 row has a time, packed destination and initial value.
  // Both observed layouts use a stride of 64 between mixer destinations.
  // Event 216 overrides saved fader positions with song-start values.
  for (const data of [params,initial]) {
    if (!data || data.byteLength % 12) continue
    for (let at=0; at<data.byteLength; at+=12) {
      if (data.getUint32(at,true) !== 0) continue
      const param = data.getUint16(at+4,true)
      const address = data.getUint16(at+6,true)
      const raw = data.getInt32(at+8,true)
      if(param===0x1f00||param===0x1f01||param===0x8000||param===0x8001) {
        effects?.control(address,param,raw)
        continue
      }
      const base = address >= 0x7000 ? 0x7000 : 0x2000
      const index = mixerAddress(address)
      if (index<0 || index>max) continue
      if (param >= 0x1fc0 && param <= 0x1fc2) {
        const strip = levels.get(index) ?? {}
        if (param === 0x1fc0 && raw >= 0 && raw <= 16000) strip.volume = raw / 12800
        if (param === 0x1fc1 && Math.abs(raw) <= 6400) strip.pan = raw / 6400
        if (param === 0x1fc2 && Math.abs(raw) <= 64) strip.separation = raw / 64
        levels.set(index,strip)
      } else if (param >= 0x1fd0 && param <= 0x1fe2 && (param&7)<3) {
        const strip=levels.get(index)??{}
        const band=(strip.eq??=defaultBands())[param&7]!
        if (param<0x1fd8&&Math.abs(raw)<=1800) band.gain=raw/100
        if (param>=0x1fd8&&raw>=0&&raw<=65536) {
          if(param<0x1fe0)band.frequency=eqFrequency(raw/65536)
          else band.width=raw/65536
        }
        levels.set(index,strip)
      } else {
        const target = param - (base === 0x2000 ? 0x1f40 : 0x2000)
        if (target>=0 && target<=max && (base!==0x2000 || target<=125) && raw>=0 && raw<=16000) {
          gains.set(index*512+target, raw/12800)
        }
      }
    }
  }

  effects?.apply(project,max,warnings)
  // Follow live sources only. Legacy files can declare 125 blank strips.
  const used = new Set([0, ...project.channels.map(c => c.insert)])
  for (const [index,name] of names) if (name && index<=max) used.add(index)
  project.inserts.forEach((row,i)=>{if(i&&row.effects.some(Boolean))used.add(i)})
  const buses = new Map<number, {insert:number; amount:number}[]>()
  for (const from of used) {
    const flags = routes.get(from)
    if (!flags || !from || from>max) continue
    const choices = []
    for (let to=0; to<flags.length && to<=max; to++) {
      if (!flags[to] || to===from) continue
      const amount = gains.get(from*512+to)
      // An enabled cable at zero carries a detector or auxiliary signal.
      // A disabled cable can have a saved level too. Its flag takes priority.
      choices.push({insert:to, amount: amount ?? 1, known:amount !== undefined})
    }
    // Unspecified secondary levels vary by producer. Guessing full gain on
    // every route can multiply the output. Retain only explicit sends.
    choices.sort((a,b) => Number(a.known)-Number(b.known) ||
      Number(b.amount===1)-Number(a.amount===1) || b.amount-a.amount || a.insert-b.insert)
    const retained = choices.filter((item,i) => i===0 || item.known)
    for (const item of retained) used.add(item.insert)
    if (retained.length || flags.length) buses.set(from, retained)
  }
  const last = Math.max(...used)
  while (project.inserts.length<=last) project.inserts.push(makeInsert(project.inserts.length))
  project.inserts.forEach((strip,index) => {
    Object.assign(strip,levels.get(index))
    strip.name = names.get(index) || strip.name
  })
  let sends = 0
  for (const [from,links] of buses) {
    const strip = project.inserts[from]!
    // All non-unity levels belong to individual post-fader sends. Moving
    // a boost or cut into track volume would change the sidechain detector.
    const main = links[0]?.amount===1 ? links[0] : undefined
    if (main && canRoute(project.inserts, from, main.insert)) {
      strip.route = main.insert
    } else {
      // Never turn a detector-only strip into an audible master signal.
      strip.noOutput=true
      if(main)warnings.add('Feedback paths were disconnected.')
    }
    for (const link of links.slice(main?1:0)) {
      if (sends >= 7680) {warnings.add('Excess mixer sends were omitted.');break}
      if (!canRoute(project.inserts,from,link.insert)) {warnings.add('Feedback paths were disconnected.');continue}
      const list = strip.sends ??= []
      list.push({insert:link.insert,amount:link.amount})
      sends++
    }
  }
  if ([...buses.values()].some(links => links.length>1 || links.length&&links[0]?.insert !== 0)) {
    warnings.add('Mixer routing and gain are approximate. Only explicit secondary send levels are used.')
  }
}
