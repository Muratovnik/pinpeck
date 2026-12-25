import { controls, surface } from '#src/ui/controls.ts'

export const css = `
:host{
  all:initial;${surface}
  position:fixed;inset:0;z-index:2147483647;pointer-events:auto;
  display:grid;grid-template-rows:auto minmax(0,1fr) auto;
  grid-template-columns:auto minmax(0,1fr) auto;outline:none
}
:host([hidden]){display:none!important}
${controls}
header,footer{grid-column:1/-1;display:grid;align-items:center;gap:12px;padding:10px var(--gutter)}
header{grid-template-columns:1fr auto auto 1fr;border-bottom:1px solid var(--line)}
header .primary{justify-self:end}
nav,aside{min-height:0;overflow:auto;overscroll-behavior:contain}
nav{grid-column:1;grid-row:2;border-right:1px solid var(--line);padding:10px 8px}
.rail{display:flex;flex-direction:column;align-items:center;gap:4px}
.rail button.icon-button{width:36px;height:36px}
.rail .divider{height:1px;width:22px;margin:5px 0}
aside{grid-column:3;grid-row:2;border-left:1px solid var(--line);width:236px;font-size:12px;color:var(--label)}
aside section{padding:18px var(--gutter);align-content:start}
aside strong{color:var(--text);font-size:13px;gap:9px}
.properties{gap:16px}
.swatch,output{background:var(--well);color:var(--text);border-radius:6px;border:1px solid var(--line)}
.swatch{padding:3px 8px 3px 3px;font-size:12px;gap:6px;cursor:pointer}
.swatch input[type=color]{height:22px;width:22px}
output{padding:3px 7px;text-align:right;min-width:50px}
.slider{display:grid;gap:5px}
.slider input{width:100%;height:18px}
@media (forced-colors:none){
  .slider input{appearance:none;cursor:pointer;background:transparent}
  .slider input::-webkit-slider-runnable-track{background:linear-gradient(to right,
    var(--accent) var(--fill),var(--border) var(--fill));height:4px;border-radius:4px}
  .slider input::-webkit-slider-thumb{appearance:none;width:14px;height:14px;margin-top:-5px;
    background:var(--text);border-radius:50%;box-shadow:0 1px 3px #0007}
}
.layers{border-top:1px solid var(--line);gap:3px}
.layers strong{margin-bottom:8px}
.layers small{color:var(--muted);margin:10px 0 4px}
.layers label{padding:7px 6px;margin:0 -6px;border-radius:6px;gap:9px}
.layers label:hover{background:var(--well);color:white}
.layers label svg{color:var(--muted)}
.layers input{margin-left:auto}
main{grid-column:2;grid-row:2;position:relative;overflow:hidden;touch-action:none;min-width:0;min-height:0;
  background:radial-gradient(#ffffff15 .9px, transparent 1px) center / 16px 16px var(--canvas)}
main div,main img{position:absolute;inset:0}
main img{pointer-events:none;transform-origin:top left;max-width:none}
dialog{position:fixed;inset:auto;margin:0;width:min(316px,calc(100vw - 16px));max-width:none;
  padding:10px;border:1px solid var(--border);border-radius:14px;color:var(--text);background:var(--panel);
  box-shadow:0 12px 32px #0005,0 2px 6px #0004}
dialog::backdrop{background:transparent}
dialog textarea{min-height:64px;line-height:1.5}
dialog form{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
dialog form > .row:last-child{justify-content:flex-end}
dialog .danger{margin-right:auto}
.comment-list{border-top:1px solid var(--line);gap:4px;grid-column:1/-1}
.comment-list button{justify-content:start;width:100%;height:auto;text-align:left;padding:7px;align-items:start}
.comment-list b{color:var(--highlight)}
.comment-list span{overflow-wrap:anywhere;white-space:pre-wrap;line-height:1.4}
footer{grid-template-columns:1fr auto 1fr;grid-row:-2;border-top:1px solid var(--line);padding-block:7px}
footer .row{gap:3px}
footer .divider{margin:0 4px}
footer small{justify-self:end}
.zoom span:not(.divider){font-size:12px;min-width:44px;text-align:center}
button[data-studio=delete]:hover:enabled{color:#ffa3a7}
@media (height < 610px){
  .rail{gap:2px}
  .rail button.icon-button{height:30px;width:32px}
  .properties{gap:10px}
  aside section{padding-block:12px}
}
@media (width < 820px){
  :host{--gutter:10px}
  header{gap:8px}
  header button,.primary{padding-inline:7px}
  .brand span:last-child{display:none}
  aside{width:198px}
  nav{padding:8px 5px}
}
@media (width < 680px){
  :host{grid-template-rows:auto auto minmax(0,1fr) auto auto;grid-template-columns:minmax(0,1fr)}
  header{grid-template-columns:1fr auto;padding-block:6px}
  .brand{display:none}
  .views{justify-self:start}
  .modes{grid-column:1/-1;grid-row:2}
  .modes button{flex:1}
  nav{grid-column:1;grid-row:2;border:0;border-bottom:1px solid var(--line);padding:4px}
  .rail{flex-direction:row;justify-content:safe center;gap:2px}
  .rail .divider{height:18px;width:1px;margin:0 3px}
  .rail button.icon-button{width:32px;height:32px}
  main{grid-column:1;grid-row:3}
  aside{grid-column:1;grid-row:4;width:auto;display:grid;grid-template-columns:minmax(0,1fr) 40%;
    border:0;border-top:1px solid var(--line);max-height:30dvh}
  aside section{padding:10px;gap:6px}
  .layers{border:0;border-left:1px solid var(--line);gap:0;grid-column:2;grid-row:1}
  .layers strong{margin-bottom:6px}
  footer{grid-template-columns:1fr auto;gap:0;padding:5px}
  footer small{display:none}
}
@media (width < 500px){
  .rail{display:grid;grid-template-columns:repeat(7,1fr);justify-items:center}
  .rail .divider{display:none}
  .rail button.icon-button{width:min(44px,100%);height:29px}
}
@media (width < 410px){
  aside{grid-template-columns:minmax(0,1fr)}
  .layers{border-left:0;border-top:1px solid var(--line);grid-column:auto;grid-row:auto}
  .views button{padding-inline:6px}
  footer .row{gap:0}
  footer .divider{margin-inline:2px}
  footer .icon-button{width:26px}
}
`
