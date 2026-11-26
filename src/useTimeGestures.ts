import {useEffect,useMemo,useRef,type RefObject} from 'react';
import {centeredWindow,windowCenter} from './domain/timeline';

const reduceMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
// True on tablets and phones, and on laptops that also have a touch screen.
export const touchScreen=typeof matchMedia==='function'&&matchMedia('(any-pointer: coarse)').matches;
// A tap on a hold button travels this share of the window.
const STEP=.15;

// Moving through time by hand, shared by the ruler under the map and the timeline lanes: a finger or the mouse drags
// time and a flick keeps gliding, two fingers drag it too and pinch to zoom, a trackpad swipes and pinches through
// wheel events.
// `zone` is where a drag may start and `track` the element that is one window of years wide.
export function useTimeGestures(root:RefObject<HTMLElement|null>,{window,bounds,onWindow,zone,track}:{window:[number,number];bounds:[number,number];onWindow:(window:[number,number])=>void;zone:string;track:string}){
 const view=useRef(window),move=useRef(onWindow),carry=useRef(0),frame=useRef(0);
 view.current=window;move.current=onWindow;
 const [lo,hi]=bounds;
 const time=useMemo(()=>{
  const span=()=>view.current[1]-view.current[0];
  const set=(next:[number,number])=>{view.current=next;move.current(next)};
  const stop=()=>{cancelAnimationFrame(frame.current);frame.current=0};
  const run=(step:(dt:number)=>boolean)=>{
   stop();let prev=performance.now();
   const tick=(t:number)=>{const dt=Math.min(32,t-prev);prev=t;frame.current=step(dt)?requestAnimationFrame(tick):0};
   frame.current=requestAnimationFrame(tick);
  };
  // The window moves in whole years; the fraction left over waits for the next move. False once a bound stops it.
  const pan=(years:number)=>{
   carry.current+=years;const shift=Math.trunc(carry.current);if(!shift)return true;carry.current-=shift;
   const [a,b]=view.current,next=centeredWindow(windowCenter([a,b])+shift,b-a,[lo,hi]);
   if(next[0]===a)return false;
   set(next);return true;
  };
  // Zooming keeps the centre line's year, so the map holds still.
  const zoom=(width:number)=>set(centeredWindow(windowCenter(view.current),width,[lo,hi]));
  // An arrow button travels for as long as it is held, gently at first and then faster; `released` is told when the
  // hold ends. A tap still takes one short step, and so does a call without `released` (keyboard, screen reader).
  const hold=(direction:number,released?:()=>void)=>{
   let held=!!released,age=0,gone=0;
   const release=()=>{if(!held)return;held=false;removeEventListener('pointerup',release);removeEventListener('pointercancel',release);removeEventListener('blur',release);released?.()};
   if(held){addEventListener('pointerup',release);addEventListener('pointercancel',release);addEventListener('blur',release)}
   carry.current=0;
   run(dt=>{
    age+=dt;const ramp=Math.min(1,age/2400),share=(.4+1.4*ramp*ramp)*dt/1000;gone+=share;
    const going=pan(direction*share*span())&&(held||gone<STEP);
    if(!going)release();
    return going;
   });
  };
  return {span,stop,run,pan,zoom,hold,moving:()=>frame.current!==0};
 },[lo,hi]);
 useEffect(()=>{
  const el=root.current;if(!el)return;
  const px=()=>el.querySelector(track)?.getBoundingClientRect().width||600;
  const onWheel=(e:WheelEvent)=>{
   // A trackpad pinch arrives as ctrl+wheel.
   if(e.ctrlKey){e.preventDefault();time.stop();time.zoom(time.span()*Math.exp(e.deltaY*.01));return}
   const dx=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.shiftKey?e.deltaY:0;if(!dx)return;
   e.preventDefault();time.stop();time.pan(dx*time.span()/px());
  };
  // Sideways drags belong to time and vertical ones to the page (touch-action:pan-y), which then cancels the pointer.
  const pointers=new Map<number,{x:number;y:number}>();
  let drag:{id:number;x:number;t:number;v:number;moved:boolean;slop:number}|undefined,pinch:{gap:number;span:number;x:number;zooming:boolean}|undefined;
  // A drag, or a tap that only stopped a glide, must not also count as a click on what lies under it.
  let mute=false,halted=false,timer=0;
  const silence=(ms:number)=>{mute=true;clearTimeout(timer);timer=self.setTimeout(()=>{mute=false;el.classList.remove('dragging')},ms)};
  const gap=()=>{const [p,q]=[...pointers.values()];return Math.max(1,Math.hypot(p.x-q.x,p.y-q.y))};
  const middle=()=>{const [p,q]=[...pointers.values()];return (p.x+q.x)/2};
  const twoFingers=()=>({gap:gap(),span:time.span(),x:middle(),zooming:false});
  // Two fingers sliding together drag time; spreading or closing them zooms. Each finger reports on its own, so both
  // are read once per frame, and their spacing wobbles as they slide, so it only zooms once it has clearly changed.
  let pending=0;
  const twoMove=()=>{
   pending=0;if(!pinch||pointers.size<2)return;
   const g=gap(),x=middle();
   if(!pinch.zooming&&Math.abs(g-pinch.gap)>Math.max(24,pinch.gap*.15)){pinch.zooming=true;pinch.gap=g}
   if(pinch.zooming)time.zoom(pinch.span*pinch.gap/g);
   time.pan((pinch.x-x)*time.span()/px());pinch.x=x;
  };
  const onDown=(e:PointerEvent)=>{
   if(e.button!==0||!(e.target as Element).closest(zone))return;
   mute=false;halted=time.moving();time.stop();
   // A first finger starts afresh, in case an earlier one was lifted where this element could not see it.
   if(e.isPrimary){pointers.clear();pinch=undefined}
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(pointers.size===1){carry.current=0;drag={id:e.pointerId,x:e.clientX,t:e.timeStamp,v:0,moved:false,slop:e.pointerType==='mouse'?4:10}}
   else if(pointers.size===2){
    drag=undefined;carry.current=0;pinch=twoFingers();el.classList.add('dragging');
    // Bars under the fingers come and go while zooming, so the fingers report to the timeline itself.
    for(const id of pointers.keys())try{el.setPointerCapture(id)}catch{}
   }
  };
  const onMove=(e:PointerEvent)=>{
   const p=pointers.get(e.pointerId);if(!p)return;
   p.x=e.clientX;p.y=e.clientY;
   if(pinch){if(!pending)pending=requestAnimationFrame(twoMove);return}
   const d=drag;if(!d||d.id!==e.pointerId)return;
   const dx=d.x-e.clientX;if(!d.moved&&Math.abs(dx)<d.slop)return;
   if(!d.moved){d.moved=true;el.classList.add('dragging');try{el.setPointerCapture(e.pointerId)}catch{}}
   const years=dx*time.span()/px(),dt=Math.max(1,e.timeStamp-d.t);
   d.v=d.v*.6+years/dt*.4;d.x=e.clientX;d.t=e.timeStamp;time.pan(years);
  };
  const onEnd=(e:PointerEvent)=>{
   if(!pointers.delete(e.pointerId))return;
   const late=e.pointerType==='mouse'?0:500;
   if(pinch){
    // The finger still on the glass carries on as a drag from where it is.
    const [rest]=[...pointers];
    if(pointers.size===1){pinch=undefined;drag={id:rest[0],x:rest[1].x,t:e.timeStamp,v:0,moved:true,slop:0}}
    else if(!pointers.size){pinch=undefined;silence(late)}
    else pinch=twoFingers();
    return;
   }
   const d=drag;if(!d||d.id!==e.pointerId)return;
   drag=undefined;
   if(!d.moved){if(halted)silence(late);return}
   silence(late);
   // A quick flick keeps gliding and slows down.
   let v=d.v;const speed=()=>Math.abs(v)*px()/time.span();
   if(e.type==='pointercancel'||reduceMotion()||e.timeStamp-d.t>80||speed()<.25)return;
   time.run(dt=>{v*=Math.pow(.994,dt);return time.pan(v*dt)&&speed()>=.02});
  };
  const onClick=(e:MouseEvent)=>{if(mute){mute=false;e.stopPropagation();e.preventDefault()}};
  el.addEventListener('wheel',onWheel,{passive:false});el.addEventListener('pointerdown',onDown);el.addEventListener('pointermove',onMove);el.addEventListener('pointerup',onEnd);el.addEventListener('pointercancel',onEnd);el.addEventListener('click',onClick,true);
  return ()=>{time.stop();clearTimeout(timer);cancelAnimationFrame(pending);el.classList.remove('dragging');el.removeEventListener('wheel',onWheel);el.removeEventListener('pointerdown',onDown);el.removeEventListener('pointermove',onMove);el.removeEventListener('pointerup',onEnd);el.removeEventListener('pointercancel',onEnd);el.removeEventListener('click',onClick,true)};
 },[time,zone,track]);
 return time;
}
