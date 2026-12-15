// A self-contained DAW for quick browser auditions. The desktop plug-in
// shares this entry's React component and supplies the native audio commands.
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { frontendLicenses } from './frontend-licenses.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const file=resolve(process.argv[2] || 'dist-daw/Orion DAW.html')
if(!file.endsWith('.html'))throw new Error('Use an HTML output filename.')
const {output}=await build({
  root, configFile:false, publicDir:false, base:'./', logLevel:'warn',
  plugins:[react(),frontendLicenses('daw',root)],
  resolve:{alias:{'@':resolve(root,'src')}},
  build:{
    target:'es2022',write:false,cssCodeSplit:false,modulePreload:false,
    rollupOptions:{input:resolve(root,'previews/daw-preview.html'),output:{inlineDynamicImports:true}},
  }
})
const read=ext=>{
  const assets=output.filter(a=>a.fileName.endsWith(ext))
  if(assets.length!==1)throw new Error('Expected exactly one '+ext+' preview asset.')
  return String(assets[0].code??assets[0].source)
}
if(output.some(a=>!a.fileName.match(/\.(css|html|js|json|md)$/)))throw new Error('Preview contains an external asset.')
const js=read('.js').replace(/<\/script/gi,'<\\/script')
const styles=read('.css').replace(/<\/style/gi,'<\\/style')
const licenses=read('.md').replace(/&/g,'&amp;').replace(/</g,'&lt;')
const html=read('.html')
  .replace(/<script type="module"[^>]+src="[^"]+"[^>]*><\/script>/,'')
  .replace(/<link rel="stylesheet"[^>]+>/,()=>'<style>'+styles+'</style>')
  .replace('</body>',()=>'<pre hidden id="third-party-notices">'+licenses+'</pre><script type="module">'+js+'</script></body>')
if(!html.includes(js)||!html.includes(styles)||html.includes('<script type="module" crossorigin src='))
  throw new Error('Could not inline the preview assets.')
await mkdir(dirname(file),{recursive:true})
await writeFile(file,html)
console.log(file+' · '+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB')
