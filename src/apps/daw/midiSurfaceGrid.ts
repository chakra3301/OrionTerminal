// The channel and orientation are local controller settings. Internally the
// Performance window always sees 36…99 for pads and 100…107 for scenes.
export type GridMap={channel:number;first:number;flip:boolean;feedback:boolean}
export const defaultGrid:GridMap={channel:0,first:36,flip:false,feedback:false}
export type PerformanceControl={
  stop:()=>void;run:(key:string)=>void;levels:Uint8Array;playing:boolean;click:boolean;queued:boolean
}
type Status={active?:{col:number};pending?:{col:number};queue?:{col:number}[]}

export function readGrid(map?:GridMap):GridMap|undefined {
  if(!map||!Number.isInteger(map.channel)||map.channel<0||map.channel>15||!Number.isInteger(map.first)||map.first<0||map.first>56)return
  return {channel:map.channel,first:map.first,feedback:map.feedback===true,flip:map.flip===true}
}
export function padIndex(map:GridMap,channel:number,note:number) {
  const i=note-map.first
  if(channel!==map.channel||i<0||i>=72)return -1
  return i<64&&map.flip?(i^56):i
}
export function liveLevels(rows:number,cols:number,start:number,states:Status[],loaded:(row:number,col:number)=>boolean){
  const out=new Uint8Array(72)
  const active=states.filter(s=>s.active)
  for(let c=0;c<cols;c++) {
    const col=c+start
    let queued=false,filled=false
    for(let r=0;r<rows;r++){
      const s=states[r]
      const cue=s?.pending?.col===col||s?.queue?.some(n=>n.col===col)
      const ready=loaded(r,c)
      if(cue)queued=true
      if(ready)filled=true
      out[r*8+c]=s?.active?.col===col?127:cue?64:ready?16:0
    }
    out[64+c]=active.length&&active.every(s=>s.active!.col===col)?127:queued?64:filled?16:0
  }
  return out
}
