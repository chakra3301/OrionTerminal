/** Signed Euclidean distance, packed into RG16 so SVG extrusion works on
 * WebGL2 without float-texture extensions. Both sides use exact squared EDT. */
export function createSignedDistanceField(source:TexImageSource,size=256):HTMLCanvasElement{
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d')!;ctx.drawImage(source as CanvasImageSource,0,0,size,size);const image=ctx.getImageData(0,0,size,size),alpha=image.data;
 function transform1d(f:Float64Array):Float64Array{
  const length=f.length,v=new Int32Array(length),z=new Float64Array(length+1),d=new Float64Array(length);let k=0;v[0]=0;z[0]=-Infinity;z[1]=Infinity;
  for(let q=1;q<length;q++){let s=((f[q]!+q*q)-(f[v[k]!]!+v[k]!*v[k]!))/(2*q-2*v[k]!);while(s<=z[k]!){k--;s=((f[q]!+q*q)-(f[v[k]!]!+v[k]!*v[k]!))/(2*q-2*v[k]!);}k++;v[k]=q;z[k]=s;z[k+1]=Infinity;}
  k=0;for(let q=0;q<length;q++){while(z[k+1]!<q)k++;d[q]=(q-v[k]!)**2+f[v[k]!]!;}return d;
 }
 function distance(inside:boolean):Float64Array{
  const field=new Float64Array(size*size),line=new Float64Array(size);
  for(let y=0;y<size;y++){for(let x=0;x<size;x++)line[x]=(alpha[(y*size+x)*4+3]!>=128)===inside?0:1e12;field.set(transform1d(line),y*size);}
  for(let x=0;x<size;x++){for(let y=0;y<size;y++)line[y]=field[y*size+x]!;const out=transform1d(line);for(let y=0;y<size;y++)field[y*size+x]=out[y]!;}
  return field;
 }
 const inside=distance(true),outside=distance(false);
 for(let i=0;i<size*size;i++){const signed=(Math.sqrt(inside[i]!)-Math.sqrt(outside[i]!))*2/size,packed=Math.round(Math.max(0,Math.min(1,signed/4+.5))*65535);alpha[i*4]=packed>>8;alpha[i*4+1]=packed&255;alpha[i*4+2]=0;alpha[i*4+3]=255;}
 ctx.putImageData(image,0,0);return canvas;
}
