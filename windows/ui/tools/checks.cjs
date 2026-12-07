// Layout checks run inside each screenshot page (shots.cjs). Each returns short problem strings.
// - the page scrolls sideways, or a visible element ends past the window's right edge (scrolling strips excepted);
// - text cut off with an ellipsis (an element whose text is wider than its box while it clips);
// - a row of buttons, chips or tiles that leaves much more room on one side than on the other.
'use strict';
exports.inPage=function(){
 const out=[],W=document.documentElement.clientWidth;
 const vis=e=>{const s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden')return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
 const name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.classList.length?'.'+[...e.classList].slice(0,2).join('.'):'');
 const inScroller=e=>!!e.closest('.chart-frame,.chip-row,.terminal,pre,.pro-output table,.table-wrap,dialog:not([open])');
 if(document.documentElement.scrollWidth>W+1)out.push('page scrolls sideways ('+document.documentElement.scrollWidth+' > '+W+')');
 const all=[...document.querySelectorAll('body *')].filter(e=>!(e.closest('svg')&&e.tagName.toLowerCase()!=='svg'));
 let past=0;
 for(const e of all){if(past>3)break;if(!vis(e)||inScroller(e))continue;const r=e.getBoundingClientRect();if(r.right>W+1&&r.left<W){out.push('past right edge: '+name(e)+' ('+Math.round(r.right)+' > '+W+')');past++;}}
 // Clipped text.
 let clipped=0;
 for(const e of all){
  if(clipped>5)break;if(!vis(e)||!e.childNodes.length)continue;
  const s=getComputedStyle(e);if(s.textOverflow!=='ellipsis'||s.overflow==='visible')continue;if(e.getBoundingClientRect().width<=2)continue; // visually hidden label
  if(e.scrollWidth>e.clientWidth+1&&(e.textContent||'').trim()){out.push('text cut off: '+name(e)+' "'+e.textContent.trim().slice(0,40)+'"');clipped++;}
 }
 // Lopsided rows.
 const rows=document.querySelectorAll('.king-grid,.chip-row,.pill-row,.pro-actions,.sheet-actions,.dock,.kpi-trio,.segmented,.console-figs,.sub-entries,.roam-actions,.detail-tabs,.survey-tabs');
 for(const row of rows){
  if(!vis(row))continue;const kids=[...row.children].filter(vis);if(!kids.length)continue;
  const r=row.getBoundingClientRect(),s=getComputedStyle(row);
  if(row.scrollWidth>row.clientWidth+1)continue; // a scrolling strip starts at its leading edge by design
  const left=Math.min(...kids.map(k=>k.getBoundingClientRect().left))-(r.left+parseFloat(s.paddingLeft)),right=r.right-parseFloat(s.paddingRight)-Math.max(...kids.map(k=>k.getBoundingClientRect().right));
  if(Math.abs(left-right)>32&&Math.max(left,right)>48)out.push('lopsided row: '+name(row)+' (left '+Math.round(left)+', right '+Math.round(right)+')');
 }
 return out;
};
