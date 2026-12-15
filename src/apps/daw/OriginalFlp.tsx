import { useMemo } from 'react'
import { Dialog } from './controls'
import { inspectFlEdits, type FlSource } from './formats'
import type { Project } from './model'
import { errorText } from './session'

export function OriginalFlp({project,source,close,save}:{project:Project;source:FlSource;close:()=>void;save:()=>void}) {
  const {supported,blocked}=useMemo(()=>{
    try {return inspectFlEdits(source,project)}
    catch(e){return {supported:[],blocked:[errorText(e)]}}
  },[project,source])
  return <Dialog title="Save edited FLP copy · Beta" close={close}>
    <p><strong>{source.filename}</strong> · {(source.size/1048576).toFixed(2)} MiB</p>
    <p>The copy starts from the original file. It keeps unedited plugin data, sample paths and unknown events. Use the original sample folder when opening it in FL Studio.</p>
    {!!supported.length&&<p><b>Edits to include</b><br/>{supported.join(' · ')}</p>}
    {!!blocked.length&&<>
      <p><b>These changes cannot be written back</b></p>
      <ul>{blocked.map(message=><li key={message}>{message}</li>)}</ul>
      <p>Undo these edits or save an Orion DAW project to keep them.</p>
    </>}
    {!blocked.length&&!supported.length&&<p>There are no changes to write. You can save a byte-for-byte copy.</p>}
    <p>The original FLP is available while this session stays open. Local snapshots and Orion project files do not contain it.</p>
    <div className="dw-actions">
      <button onClick={close}>Cancel</button>
      <button disabled={!!blocked.length} onClick={save}>Save FLP copy…</button>
    </div>
  </Dialog>
}
