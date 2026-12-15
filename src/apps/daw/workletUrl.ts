// A file: document has an opaque origin. Chromium and WebKit both reject
// blob:null worklet modules from the standalone HTML, even on the same page.
// Only bundle-owned processor strings belong here. Project data travels
// separately by port or processorOptions and never enters the module source.
export function workletUrl(...source:string[]) {
  if(typeof location!=='undefined'&&location.protocol==='file:')
    return 'data:text/javascript;charset=utf-8,'+encodeURIComponent(source.join(''))
  return URL.createObjectURL(new Blob(source,{type:'text/javascript'}))
}
