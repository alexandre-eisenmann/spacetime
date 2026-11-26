import {useEffect,useRef,useState,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Minus,Plus} from 'lucide-react';
import {formatYear} from './domain/schema';
import {centeredWindow} from './domain/timeline';
import {useTimeGestures} from './useTimeGestures';

const steps=[1,2,5,10,20,25,50,100,200,250,500,1000,2000];
const LABEL_GAP=96;
const capture=(e:PointerEvent<HTMLElement>)=>{try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}};

// Time control under the map. The ruler shares the timeline's window, so both always show the same year and zoom.
export function MapScrubber({year,note,window,bounds,onWindow,onDate,children}:{year:number;note:string;window:[number,number];bounds:[number,number];onWindow:(window:[number,number])=>void;onDate:(year:number)=>void;children?:ReactNode}){
 const [start,end]=window,width=end-start;
 const tape=useRef<HTMLDivElement>(null),[tapePx,setTapePx]=useState(600);
 useEffect(()=>{const el=tape.current;if(!el)return;const ro=new ResizeObserver(([e])=>{if(e.contentRect.width)setTapePx(e.contentRect.width)});ro.observe(el);return ()=>ro.disconnect()},[]);
 // Dragging the ruler moves time under the fixed needle and pinching zooms it, like the timeline below; a tap jumps.
 // Vertical scrolling stays with the page.
 const root=useRef<HTMLDivElement>(null);
 useTimeGestures(root,{window,bounds,onWindow,zone:'.scrub-tape',track:'.scrub-tape'});

 const keys=(e:KeyboardEvent)=>{
  const page=Math.max(1,Math.round(width/10));
  const to={ArrowLeft:year-(e.shiftKey?10:1),ArrowRight:year+(e.shiftKey?10:1),PageUp:year-page,PageDown:year+page,Home:bounds[0],End:bounds[1]}[e.key];
  if(to!==undefined){e.preventDefault();onDate(Math.max(bounds[0],Math.min(bounds[1],to)))}
 };

 const step=steps.find(s=>s/width*tapePx>=LABEL_GAP)??steps.at(-1)!;
 const minor=step>=10?step/5:step>=2?step/2:0;
 const calendar=(y:number)=>y<=0?1-y:y;
 const ticks:{y:number;major:boolean}[]=[];
 for(let y=Math.max(start-1,bounds[0]);y<=Math.min(end+1,bounds[1]);y++){
  const c=calendar(y);
  if(c%step===0)ticks.push({y,major:true});else if(minor&&c%minor===0)ticks.push({y,major:false});
 }
 const x=(y:number)=>(y-start)/width*100;
 const voidLeft=start<bounds[0]?x(bounds[0]):0,voidRight=end>bounds[1]?100-x(bounds[1]):0;

 return <div ref={root} className="map-scrubber">
  <div className="scrub-year"><strong aria-hidden="true">{formatYear(year)}</strong><span aria-hidden="true">{note}</span>{children}</div>
  <div className="scrub-tape" ref={tape} role="slider" tabIndex={0} aria-label="Year on the map" aria-valuemin={bounds[0]} aria-valuemax={bounds[1]} aria-valuenow={year} aria-valuetext={formatYear(year)} onKeyDown={keys} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();onDate(Math.round(start+(e.clientX-r.left)/r.width*width))}}>
   {voidLeft>0&&<div className="scrub-void" style={{left:0,width:`${voidLeft}%`}}/>}
   {voidRight>0&&<div className="scrub-void" style={{right:0,width:`${voidRight}%`}}/>}
   {ticks.map(t=><span key={t.y} className={t.major?'major':''} style={{left:`${x(t.y)}%`}}>{t.major&&<em>{formatYear(t.y)}</em>}</span>)}
   <div className="scrub-needle" aria-hidden="true"/>
  </div>
 </div>;
}

// Above the map: playback controls and a line spanning the whole atlas for long jumps, keeping the current zoom.
export function TimeOverview({year,window,bounds,onWindow,onZoom,children}:{year:number;window:[number,number];bounds:[number,number];onWindow:(window:[number,number])=>void;onZoom:(direction:number)=>void;children?:ReactNode}){
 const [start,end]=window,width=end-start,full=bounds[1]-bounds[0],ox=(y:number)=>(y-bounds[0])/full*100;
 const overview=useRef<HTMLDivElement>(null),overviewDrag=useRef(false);
 const at=(clientX:number)=>{const r=overview.current!.getBoundingClientRect();return Math.round(bounds[0]+Math.max(0,Math.min(1,(clientX-r.left)/r.width))*(bounds[1]-bounds[0]))};
 const onOverviewDown=(e:PointerEvent<HTMLDivElement>)=>{if(e.button!==0)return;capture(e);overviewDrag.current=true;onWindow(centeredWindow(at(e.clientX),width,bounds))};
 const onOverviewMove=(e:PointerEvent<HTMLDivElement>)=>{if(overviewDrag.current)onWindow(centeredWindow(at(e.clientX),width,bounds))};
 return <div className="time-bar">
  {children}
  <div className="scrub-overview" onPointerDown={onOverviewDown} onPointerMove={onOverviewMove} onPointerUp={()=>{overviewDrag.current=false}} onPointerCancel={()=>{overviewDrag.current=false}} title="Slide to travel across all of history">
   <span className="scrub-end">{formatYear(bounds[0])}</span>
   <div className="scrub-line" ref={overview}><i className="scrub-window" style={{left:`${ox(Math.max(bounds[0],start))}%`,width:`${Math.max(.6,ox(Math.min(bounds[1],end))-ox(Math.max(bounds[0],start)))}%`}}/><b className="scrub-dot" style={{left:`${ox(year)}%`}}/></div>
   <span className="scrub-end">Today</span>
   <span className="scrub-zoom" onPointerDown={e=>e.stopPropagation()}><button type="button" aria-label="Zoom out timeline" title={`Show more years (now ${width.toLocaleString('en')})`} disabled={width>=full} onClick={()=>onZoom(1)}><Minus size={14}/></button><button type="button" aria-label="Zoom in timeline" title={`Show fewer years (now ${width.toLocaleString('en')})`} disabled={width<=10} onClick={()=>onZoom(-1)}><Plus size={14}/></button></span>
  </div>
 </div>;
}
