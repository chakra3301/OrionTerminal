import { pageMarks, type Book, type Mark } from './editorsEngraving'

const encoder=new TextEncoder()
function encoded(text:string){
  // Hex strings keep punctuation, newlines and PDF delimiters out of the
  // page program. Base-14 fonts provide the Latin repertoire without embeds.
  return [...text.normalize('NFKC')].map(s=>{
    const ch=s.charCodeAt(0)
    return (ch>=32&&ch<127||ch>=160&&ch<=255?ch:63).toString(16)
  }).join('')
}

function command(mark:Mark){
  if('text' in mark)return 'BT /'+(mark.bold?'B':'R')+' '+mark.size+' Tf 1 0 0 -1 '+mark.x+' '+mark.y+
    ' Tm <'+encoded(mark.text)+'> Tj ET'
  return (mark.white?'1 g ':'')+(mark.stroke?mark.stroke+' w ':'')+mark.points.map((p,i)=>
    p.join(' ')+(i?p.length===2?' l':' c':' m')).join(' ')+(mark.stroke?' S':' f')+(mark.white?' 0 g':'')
}

// A small vector-only PDF writer. Every page uses absolute coordinates,
// with the same y-down transform as the score preview. No external assets,
// scripts, links, file references, arbitrary drawing commands or attachments.
export function scorePdf(book:Book):Uint8Array<ArrayBuffer>{
  const {space}=book.options
  const w=Math.round(book.width*space),h=Math.round(book.height*space)
  const chunks:Uint8Array<ArrayBuffer>[]=[]
  const offsets:number[]=[0]
  let length=0
  function add(text:string){
    const bytes=encoder.encode(text+'\n')
    chunks.push(bytes)
    length+=bytes.length
    if(length>48*1024*1024)throw Error('Select a shorter passage for PDF export.')
  }
  function object(body:string){
    offsets.push(length)
    add((offsets.length-1)+' 0 obj\n'+body+'\nendobj')
  }
  add('%PDF-1.4')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  const kids=book.pages.map((_,i)=>(5+i*2)+' 0 R').join(' ')
  object('<< /Type /Pages /Count '+book.pages.length+' /Kids ['+kids+'] >>')
  for(const font of ['Helvetica','Helvetica-Bold'])
    object('<< /Type /Font /Subtype /Type1 /BaseFont /'+font+' /Encoding /WinAnsiEncoding >>')
  for(let i=0;i<book.pages.length;i++){
    const data=space+' 0 0 -'+space+' 0 '+h+' cm 1 J 1 j\n'+pageMarks(book,i).map(command).join('\n')+'\n'
    object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h+'] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents '+(6+i*2)+' 0 R >>')
    object('<< /Length '+data.length+' >>\nstream\n'+data+'endstream')
  }
  const xref=length
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f ')
  for(const offset of offsets.slice(1))add(String(offset).padStart(10,'0')+' 00000 n ')
  add('trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+xref+'\n%%EOF')
  const pdf=new Uint8Array(length)
  let at=0
  for(const bytes of chunks){pdf.set(bytes,at);at+=bytes.length}
  return pdf
}
