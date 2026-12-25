import { controls, surface } from '#src/ui/controls.ts'

export const theme = `
:host{pointer-events:none}
:host([hidden]){display:none!important}
article{
  all:initial;${surface}
  box-sizing:border-box;position:fixed;inset:0;pointer-events:auto;
  display:flex;flex-direction:column;z-index:2147483646;
  overflow:hidden;isolation:isolate;container-type:inline-size
}
${controls}
article:not(.panel){width:min(372px,100vw);border:1px solid var(--border);
  box-shadow:0 12px 40px #0003,0 3px 8px #0002}
article.left{right:auto}
article.right{left:auto}
article.float{inset:min(16px,2vh) min(16px,2vw) auto auto;width:min(372px,96vw);max-height:96dvh;border-radius:15px}
article.float.collapsed{width:176px}
.collapsed :is(main,footer,.notice,nav,.divider,.hint,button[data-action=close]){display:none}
.collapsed header{border:0}
.workspace{display:flex;flex-direction:column;min-height:0;flex:auto}
.workspace[inert]:not([aria-busy=true]){opacity:.54}
article:has(> .workspace[aria-busy=true]){cursor:progress}
.draft-label{position:relative}
.draft-loading{position:absolute;inset:0;display:flex;align-items:center;background:var(--panel);
  color:var(--highlight);font-size:12px;animation:show-draft-status 0s .5s backwards}
@keyframes show-draft-status{from{visibility:hidden}}
header,footer,.tools,.tree{display:flex;align-items:center;min-width:0}
header,footer,.markup{padding:10px var(--gutter);flex:none}
/* The sign of the last button stands at the edge of the content, not the button around it. */
header{border-bottom:1px solid var(--line);gap:2px;padding-block:9px;padding-right:calc(var(--gutter) - 8px)}
header .divider{margin-inline:4px}
header nav{gap:2px}
header nav button:has(.count){width:auto;padding-inline:7px;gap:4px}
.count{display:grid;place-items:center;min-width:17px;height:17px;padding-inline:4px;
  border-radius:9px;background:var(--primary);color:white;font-size:11px;font-weight:650;line-height:1}
button[aria-pressed=true] .count{background:var(--highlight);color:var(--panel)}
.reply{display:flex;gap:6px;color:var(--muted);overflow-wrap:anywhere;white-space:pre-line}
.reply svg{flex:none;margin-top:2px}
.note a{color:var(--highlight);text-decoration:none;font-size:12px}
.note a:hover{text-decoration:underline}
.float .brand{cursor:grab;touch-action:none}
.float .brand>svg{color:var(--muted);margin:0 -4px 0 -7px}
.float .brand:active{cursor:grabbing}
.hint{margin:0;padding:8px var(--gutter);border-top:1px solid var(--line)}
.hint+footer{border-top:0;padding-top:0}
footer{gap:8px;border-top:1px solid var(--line);padding-block:12px}
footer button{height:36px}
footer button.icon-button{width:36px}
.markup{border-bottom:1px solid var(--line);background:var(--well)}
main,.scroll{overflow:auto;overscroll-behavior:contain}
.table{overflow-x:auto}
main{flex:1 1 auto;min-height:0;scrollbar-gutter:stable}
/* The scrollbar takes its width from the padding, so the content keeps its place and its edges. */
section{--end:max(0px,var(--gutter) - 100cqi + 100%);position:relative;overflow-x:clip;
  padding:14px var(--end) 14px var(--gutter)}
section+section{border-top:1px solid transparent}
section+section::before{content:'';position:absolute;inset:-1px var(--end) auto var(--gutter);height:1px;background:var(--line)}
details+details,.note+.note{border-top:1px solid var(--line)}
.row.wrap{flex-wrap:wrap}
/* A group grows by the number of its buttons, which gives all buttons of a row one width. */
.toolbar{display:grid;gap:6px;padding-block:12px}
.tools{gap:6px}
.tools .group{flex:3 1 auto}
.tools .group:has(> :nth-child(4)){flex-grow:4}
.tools .group:has(> :nth-child(6)){flex-grow:6}
.tools .group:not(:has(> :nth-child(3))){flex-grow:2}
.tools .group button{flex:1 1 24px;width:24px}
.secondary button{height:26px}
.tools .switches button:disabled{color:#687685}
.compose{padding-bottom:0}
.draft-label{min-height:32px;gap:8px}
.draft-label [data-action=discard]{margin-inline:auto -6px;width:28px;height:28px}
.composer{
  all:initial;${surface}
  display:grid;gap:8px;grid-template-columns:minmax(0,1fr);
  box-sizing:border-box;position:fixed;z-index:2147483647;pointer-events:auto;
  width:min(320px,100vw - 16px);max-height:calc(100dvh - 16px);
  padding:8px;border:1px solid var(--border);border-radius:14px;
  box-shadow:0 10px 32px #0005,0 2px 6px #0003;overflow:auto;overscroll-behavior:contain
}
.composer.through{pointer-events:none;opacity:.3}
.composer .comment-bar{margin:-4px -4px -6px;gap:4px}
.composer .entry>textarea{min-height:56px}
.composer [data-action=attachFiles] span{display:none}
.composer button.primary{border-radius:50%;align-self:end;margin:0 5px 5px 0;width:28px;height:28px}
.composer .entry>.row{gap:0}
.composer [data-action=dockComment]{color:var(--muted)}
.pictures[aria-busy=false] .picture:disabled{opacity:.6}
.pictures[aria-busy=true] button.picture{cursor:progress;opacity:1}
nav[inert]{opacity:.54}
/* Not a password field: password managers would offer to fill and save the key. */
#pair{-webkit-text-security:disc}
textarea{min-height:68px;line-height:1.55;padding:10px 11px}
textarea:focus{border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 15%,transparent);outline:none}
.moments{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.moment{position:relative;width:58px;height:40px;padding:0;overflow:hidden;background:var(--well);
  border:1px solid var(--border)}
.moment img{width:100%;height:100%;object-fit:contain}
.moment span{position:absolute;left:0;bottom:0;min-width:18px;padding:0 5px;border-radius:0 6px 0 0;
  background:var(--panel);color:var(--label);font-size:11px;line-height:17px;text-align:center}
.moment[aria-pressed=true]:enabled{border-color:var(--highlight);background:var(--well)}
.moment[aria-pressed=true] span{background:var(--highlight);color:var(--panel);font-weight:600}
.moment:not(:has(img)){border-style:dashed}
.moment:disabled img{opacity:.5}
.moment-add{margin-inline-start:-8px;padding-inline:8px;font-size:12px}
.awaiting{padding:10px 12px;border-radius:9px;background:var(--well)}
.awaiting .small{color:var(--label)}
.changes{margin:0;padding:0 0 0 18px}
.changes li{margin-block:3px;overflow-wrap:anywhere;user-select:text}
.captures{padding-top:10px}
.captures::before{display:none}
.captures label{color:var(--label);font-size:12px}
.captures label svg{color:var(--muted)}
.captures .small{color:var(--label)}
.pictures{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}
.picture{height:auto;display:grid;grid-template-columns:minmax(0,1fr);padding:0;gap:0;overflow:hidden;
  border:1px solid var(--line);border-radius:9px;background:var(--well);container-type:inline-size}
.picture .thumbnail{width:100%;height:92px;padding:6px 6px 0;object-fit:contain}
.picture:only-child .thumbnail{height:122px}
.skeleton{color:var(--muted)}
.skeleton .thumbnail{padding:0;background:color-mix(in srgb,var(--muted) 12%,transparent)}
.skeleton small{color:transparent;border-radius:4px;background:color-mix(in srgb,var(--muted) 14%,var(--canvas))}
.skeleton svg{visibility:hidden}
@media(prefers-reduced-motion:no-preference){
  .skeleton .thumbnail,.skeleton small{animation:waiting 1.2s ease-in-out infinite alternate}
}
@keyframes waiting{to{opacity:.55}}
.caption{display:flex;align-items:center;gap:6px;padding:6px 8px;font-size:12px;line-height:18px}
.caption>span{overflow:hidden;text-overflow:ellipsis}
.caption small{font-size:11px;line-height:inherit}
.caption svg{margin-left:auto;color:var(--muted)}
.composer .pictures{grid-auto-columns:minmax(0,116px)}
.composer .picture .thumbnail{height:56px}
.composer .caption{padding:3px 6px;font-size:11px}
/* Too narrow for the size next to the name. */
@container (width < 142px){.picture small{display:none}}
.picture:hover:enabled{border-color:var(--accent)}
.picture:hover svg{color:var(--highlight)}
.details{padding-block:0}
.details:not(:has(*)){display:none}
summary{padding:11px 0;list-style:none;border-radius:6px}
summary:hover{background:transparent}
summary>svg{color:var(--muted)}
summary:hover>svg{color:white}
summary>svg:last-child{margin-left:auto}
details[open]>summary>svg:last-child,.disclosure[aria-expanded=true]>svg{transform:rotate(90deg)}
details[open]{padding-bottom:12px}
details>button,details .gap>button:first-child{margin-inline-start:-10px}
.scroll{max-height:min(30vh,270px)}
.tree{padding:2px 3px;gap:3px;border-radius:6px;font-size:12px}
.tree:hover{background:var(--well)}
.tree.active{background:var(--raised);box-shadow:inset 2px 0 var(--accent)}
.tree select{font-size:12px;width:90px;padding:3px 6px;min-height:26px;
  background:transparent;border-color:transparent;color:var(--muted)}
.tree select:is(:hover,:focus,:open){background:var(--well);border-color:var(--border);color:var(--text)}
.tree button{padding-inline:3px;height:29px;font-size:12px}
.tree button.disclosure{width:18px;height:23px;padding:0;color:var(--muted)}
.tree button.grow{justify-content:start}
.tree button.grow:hover{background:transparent;color:var(--highlight)}
.edits{padding-block:12px;gap:6px;border-bottom:1px solid var(--line)}
.edits ul{display:grid;gap:2px;margin:0;padding:0;list-style:none}
.edits li{color:var(--label)}
.edits li button.icon-button{width:26px;height:26px}
.clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ref{color:var(--highlight)}
.field{font-size:12px;color:var(--muted);margin-block:4px}
/* A page in quirks mode does not let a table inherit its color and font. */
table{color:inherit;font:inherit;width:100%;border-collapse:collapse;font-size:12px}
th,td{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--line);user-select:text;max-width:200px;overflow-wrap:anywhere}
th{color:var(--muted);font-weight:400}
th:first-child{position:sticky;left:0;background:var(--panel);white-space:nowrap}
pre,p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
pre{font:12px/1.5 ui-monospace,Consolas,monospace;margin-bottom:8px}
.notice{color:var(--label);background:var(--well);padding:9px var(--gutter);
  font-size:12px;max-height:18vh;overflow:auto;overflow-wrap:anywhere;user-select:text;flex:none}
.warning{background:#372921;color:#ffce99}
.warning button{font-size:12px;padding-inline:8px}
.note{padding-block:12px;gap:6px}
.note .about{gap:4px;color:var(--muted)}
.note time{flex:none}
.note time::before{content:'· ';white-space:pre}
.note.resolved>p:not(.reply){color:var(--muted)}
/* The actions keep their place when a mark wraps to the next line. */
.note .foot{align-items:start;min-height:28px}
.note .marks{flex-wrap:wrap;gap:4px;min-height:28px}
.note .foot>.row:last-child{gap:0;margin-right:-6px}
.note .foot button.icon-button{width:28px;height:28px}
.note .foot button:not([aria-pressed=true]) svg{color:var(--muted)}
.note .foot button:hover svg{color:inherit}
.empty{justify-items:center;padding:32px 0;color:var(--muted)}
.settings{gap:4px}
.settings>:is(strong,.row){min-height:28px;align-content:center}
.settings label{min-height:32px}
.settings label{justify-content:space-between;gap:12px}
.settings select{flex:none;width:168px}
.settings label svg{color:var(--muted)}
.settings>button{justify-self:start;margin-top:4px}
.settings>button:not(.outline){margin-inline-start:-10px}
.settings kbd{color:var(--muted)}
.placement.group{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:6px}
.placement button{justify-content:start}
@container (width < 340px){
  .workspace,.markup{--gutter:12px}
  .brand{font-size:14px;gap:6px}
  header button.icon-button{width:28px}
  .tools,.toolbar{gap:4px}
  .placement button{gap:5px;padding-inline:6px}
  .settings select{width:160px}
  .warning{flex-wrap:wrap}
  .warning .grow{min-width:145px}
}
@container (width < 296px){
  .brand span:last-child{display:none}
  .tools .group,header,header nav{gap:0}
  .tree{flex-wrap:wrap}
  .tree .grow{min-width:62px}
}
article.collapsed .brand span:last-child{display:inline}
`
