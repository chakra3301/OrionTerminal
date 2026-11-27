export const COLOUR_PRESETS=[
  {id:'original',name:'Original'},
  {id:'sage',name:'Sage',light:['#47796a','#52766c'],dark:['#b4d6c3','#77a995']},
  {id:'glacier',name:'Glacier',light:['#436f9b','#527d9d'],dark:['#b7d7eb','#75a6cb']},
  {id:'rose',name:'Rose',light:['#9c566d','#985f77'],dark:['#e1b3c7','#bf8ca6']},
  {id:'amber',name:'Amber',light:['#99702f','#947d54'],dark:['#e3cc9e','#b5a073']}
];
export const colourDefaults=(style,mode)=>mode==='dark'?(style==='studio'?{nodes:'#e6f4ec',threads:'#6f8e96'}:{nodes:'#dbe6de',threads:'#99aba6'}):(style==='studio'?{nodes:'#273430',threads:'#5a7077'}:{nodes:'#0b0b0b',threads:'#1a1f1f'});
export const validColours=c=>c&&/^#[\da-f]{6}$/i.test(c.nodes)&&/^#[\da-f]{6}$/i.test(c.threads)?{nodes:c.nodes.toLowerCase(),threads:c.threads.toLowerCase()}:null;
export const rgb=hex=>[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16)/255);
