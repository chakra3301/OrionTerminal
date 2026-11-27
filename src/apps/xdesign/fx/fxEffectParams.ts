import type {FxParamSpec} from "./fxModel";
export const numberParam=(key:string,label:string,value:number,min=0,max=1,step=.01,section?:string):FxParamSpec=>({key,label,type:"number",default:value,min,max,step,section});
export const colorParam=(key:string,label:string,value:string,section?:string):Extract<FxParamSpec,{type:"color"}>=>({key,label,type:"color",default:value,section});
export const choiceParam=(key:string,label:string,labels:string[],value=0,section?:string):FxParamSpec=>({key,label,type:"select",default:value,options:labels.map((label,value)=>({label,value})),section});
export const vectorParam=(key:string,label:string,value:number[],min=-2,max=2,section?:string):FxParamSpec=>({key,label,type:"vector",default:value,min,max,step:.01,section});
export const boolParam=(key:string,label:string,value=0,section?:string):FxParamSpec=>({key,label,type:"boolean",default:value,section});
export const positionParams=()=>[vectorParam("position","Position",[.5,.5],-2,3,"Transform")];
export const pointerParams=()=>[numberParam("trackMouse","Track mouse",0,0,1,.01,"Interactivity"),numberParam("momentum","Momentum",0,0,1,.01,"Interactivity"),numberParam("spring","Spring",0,0,1,.01,"Interactivity"),choiceParam("mouseAxes","Mouse axes",["Both","X only","Y only"],0,"Interactivity")];
export const POINTER_GLSL=`vec2 fxPointer(){return mix(vec2(.5),uMouse,vec2(u_mouseAxes>1.5?0.:1.,u_mouseAxes>.5&&u_mouseAxes<1.5?0.:1.));}`;

export const SPATIAL_EASES=['Linear','Smooth','Smoother','Sine',...['Quad','Cubic','Quart','Quint','Circ','Expo','Sine','Elastic'].flatMap(f=>['In','Out','In Out'].map(d=>`Ease ${d} ${f}`))];
export const SPATIAL_EASE_GLSL=`
float fxEaseOut(float family,float x){
 if(family<.5)return 1.-pow(1.-x,2.);if(family<1.5)return 1.-pow(1.-x,3.);
 if(family<2.5)return 1.-pow(1.-x,4.);if(family<3.5)return 1.-pow(1.-x,5.);
 if(family<4.5)return sqrt(max(0.,1.-(x-1.)*(x-1.)));if(family<5.5)return x>=1.?1.:1.-exp2(-10.*x);
 if(family<6.5)return sin(x*1.570796327);return x<=0.||x>=1.?x:exp2(-10.*x)*sin((x*10.-.75)*2.094395102)+1.;
}
float fxSpatialEase(float kind,float x){x=clamp(x,0.,1.);if(kind<.5)return x;
 if(kind<1.5)return x*x*(3.-2.*x);if(kind<2.5){float y=x*x*(3.-2.*x);return y*y*(3.-2.*y);}if(kind<3.5)return sin(x*1.570796327);
 float family=floor((kind-4.)/3.),direction=mod(kind-4.,3.);
 if(direction<.5)return 1.-fxEaseOut(family,1.-x);if(direction<1.5)return fxEaseOut(family,x);
 return x<.5?(1.-fxEaseOut(family,1.-2.*x))*.5:(1.+fxEaseOut(family,2.*x-1.))*.5;
}`;
