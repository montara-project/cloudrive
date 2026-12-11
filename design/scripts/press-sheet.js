/**
 * @schema 2.11
 * @input inset: number = 40
 * @input mark: number = 28
 * @input color: color = #0f172b
 * @input targets: boolean = true
 */
const W=pencil.width,H=pencil.height,i=pencil.input.inset,m=pencil.input.mark,c=pencil.input.color;
const out=[];const line=(x1,y1,x2,y2)=>out.push({type:"path",name:"Crop",x:Math.min(x1,x2),y:Math.min(y1,y2),width:Math.max(1,Math.abs(x2-x1)),height:Math.max(1,Math.abs(y2-y1)),geometry:"M"+(x1-Math.min(x1,x2))+" "+(y1-Math.min(y1,y2))+"L"+(x2-Math.min(x1,x2))+" "+(y2-Math.min(y1,y2)),viewBox:[0,0,Math.max(1,Math.abs(x2-x1)),Math.max(1,Math.abs(y2-y1))],stroke:c,strokeWidth:1});
for(const [x,y,sx,sy] of [[i,i,-1,-1],[W-i,i,1,-1],[i,H-i,-1,1],[W-i,H-i,1,1]]){line(x+sx*6,y,x+sx*(6+m),y);line(x,y+sy*6,x,y+sy*(6+m));}
if(pencil.input.targets){for(const [x,y] of [[i/2,H/2],[W-i/2,H/2]]){const r=9;out.push({type:"ellipse",name:"Target Ring",x:x-r,y:y-r,width:r*2,height:r*2,stroke:c,strokeWidth:1});line(x-r-6,y,x+r+6,y);line(x,y-r-6,x,y+r+6);}}
return out;