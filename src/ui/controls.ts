import { primary } from '#src/ui/palette.ts'

export const panel = '#1b1b1b'
export const font = '"Inter", "Segoe UI", system-ui, sans-serif'

export const surface = `
  --panel:${panel};--well:#262626;--raised:#353535;--canvas:#141414;
  --line:#333333;--border:#474747;--text:#f1f1f1;--label:#d4d4d4;--muted:#afafaf;
  --primary:${primary};--primary-hover:#5c7790;--accent:#92b1ce;
  --tint:#293b4d;--highlight:#bfd6eb;
  --radius:7px;--gutter:16px;
  color-scheme:dark;font:13px/1.45 ${font};color:var(--text);background:var(--panel);
  font-variant-numeric:tabular-nums;user-select:none;text-align:left;
`

/** In an open list the focus follows the pointer, so the pointer and the arrow keys mark one row. */
export function focusOption({ target }: Event) {
  if (target instanceof HTMLOptionElement && target.matches('select:open option:not(:focus)'))
    target.focus({ preventScroll: true })
}

export const controls = `
*{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:#565656 transparent}
[hidden]{display:none!important}
svg{display:block;flex:none}
strong{font-weight:600}
small,.small{font-size:12px;color:var(--muted)}
.row,.group,button,label,summary,.brand{display:flex;align-items:center;min-width:0;gap:8px}
.grow{flex:1;min-width:0}
.gap{justify-content:space-between}
.stack{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.brand{font-size:15px;letter-spacing:-.4px;font-weight:650;gap:9px}
.logo,.logo svg{display:block;flex:none;width:26px;height:26px}
button,input,textarea,select{margin:0;color:inherit;font:inherit;border:0;border-radius:var(--radius);min-width:0}
button,summary,select,input[type=color],input[type=checkbox],input[type=range],label:has(input[type=checkbox]){cursor:pointer}
button{height:32px;justify-content:center;flex:none;padding:0 10px;background:transparent;
  color:var(--label);white-space:nowrap;gap:7px}
button.icon-button{padding:0;width:32px}
button.comment-grip{flex:1;justify-content:flex-start;cursor:grab;touch-action:none;user-select:none;
  min-width:0;padding:0 6px;gap:7px;color:var(--label)}
.comment-grip svg{color:var(--muted)}
button.comment-grip:active{cursor:grabbing}
button.outline{border:1px solid var(--border);background:var(--well)}
button:hover:enabled,summary:hover{color:white;background:var(--raised)}
button:active:enabled{background:var(--border)}
button[aria-pressed=true]:enabled{color:var(--highlight);background:var(--tint)}
button.primary:enabled,.tools-primary button[aria-pressed=true]:enabled{
  background:var(--primary);color:white;box-shadow:inset 0 1px #ffffff24,0 1px 3px #0002}
button.primary{font-weight:600;padding-inline:14px}
button.primary:hover:enabled,.tools-primary button[aria-pressed=true]:hover:enabled{background:var(--primary-hover)}
button.danger:hover:enabled{color:#ffa3a7;background:#f6495b1c}
button:disabled,input:disabled{color:#758291;cursor:default}
button.primary:disabled{background:var(--raised);color:#96a4b3}
.group{gap:2px;background:var(--well);padding:2px;border-radius:9px}
.group button{height:30px;font-size:12px}
/* One of several is a lighter piece of the same strip. Only a mode that is on has a tint. */
.group:not(.tools-primary,.switches) button[aria-pressed=true]:enabled,
nav button[aria-pressed=true]:enabled{background:var(--border);color:white}
:focus-visible{outline:2px solid var(--highlight);outline-offset:-2px}
textarea,input:not([type=checkbox],[type=range],[type=color]),select{
  border:1px solid var(--border);background:var(--well);padding:6px 9px;color:var(--text)}
textarea,input:not([type=checkbox],[type=range]){user-select:text}
textarea{field-sizing:content;width:100%;max-height:min(40dvh,360px);resize:none;overflow-wrap:anywhere;overflow-y:auto}
textarea::placeholder,input::placeholder{color:var(--muted)}
select{max-width:100%;font-size:12px;padding:5px 9px;min-height:30px;align-items:center;gap:8px;white-space:nowrap}
/* The list looks like the rest of the editor. A browser without it opens the list of the system. */
@supports (appearance:base-select){
  select,select::picker(select){appearance:base-select}
  select::picker(select){margin-block:4px;padding:4px;border:1px solid var(--border);border-radius:10px;
    background:var(--panel);color:var(--label);box-shadow:0 10px 28px #0007}
  select::picker-icon{content:'';width:5px;height:5px;margin:-3px 2px 0 0;margin-inline-start:auto;
    border:solid currentColor;border-width:0 1.5px 1.5px 0;rotate:45deg}
  /* The browser paints a row under a resting pointer too. */
  option{background:none;min-height:28px;padding:3px 10px 3px 6px;border-radius:6px;gap:6px;outline:none}
  option:focus{background:var(--raised);color:white}
  option:checked{color:white}
  option::checkmark{color:var(--highlight);font-size:11px}
}
select:hover,input:not([type=range]):hover{border-color:#696969}
input[type=checkbox],input[type=range]{accent-color:var(--accent);flex:none}
input[type=checkbox]{width:15px;height:15px}
@media (forced-colors:none){
  input[role=switch]{appearance:none;position:relative;width:30px;height:18px;border-radius:9px;background:var(--border)}
  input[role=switch]::before{content:'';position:absolute;inset:3px auto 3px 3px;width:12px;border-radius:50%;background:var(--label)}
  input[role=switch]:checked{background:var(--primary)}
  input[role=switch]:checked::before{background:white;translate:12px}
  input[role=switch]:hover:enabled{background:#5b5b5b}
  input[role=switch]:checked:hover:enabled{background:var(--primary-hover)}
}
@media (prefers-reduced-motion:no-preference){input[role=switch]::before{transition:translate .12s}}
input[type=color]{height:26px;width:32px;background:transparent;flex:none;padding:0}
input[type=color]::-webkit-color-swatch-wrapper{padding:1px}
input[type=color]::-webkit-color-swatch{border:1px solid #ffffff36;border-radius:5px}
.divider{height:18px;width:1px;background:var(--border);flex:none}
.audio-controls{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;min-width:0;container-type:inline-size}
.recordings{display:grid;gap:4px;margin:0;padding:0;list-style:none}
.recordings li{display:grid;gap:4px}
.recordings li > .row{gap:4px}
.composer .recordings{margin-inline-end:-33px}
.words{min-height:0!important;max-height:150px;padding:6px 8px!important;font-size:12px;line-height:1.5!important}
.words[aria-busy=true]{color:var(--muted)}
.heard{margin:0;max-height:6em;overflow-y:auto;font-size:12px;line-height:1.5;overflow-wrap:anywhere;color:var(--label)}
.heard[data-waiting]{color:var(--muted)}
progress{width:100%;height:6px;accent-color:var(--accent)}
.attachment{flex-wrap:wrap;gap:2px}
.attachment .record{gap:0}
.attachment button{height:28px;padding-inline:8px;font-size:12px}
.record button.icon-button{width:20px;padding:0;color:var(--muted)}
.files{display:grid;gap:4px;margin:0;padding:0;list-style:none}
.files li{padding:3px 3px 3px 6px;border-radius:var(--radius);background:var(--well)}
.files img,.fragment{width:40px;height:30px;flex:none;object-fit:contain;border-radius:4px;background:var(--canvas)}
.fragment{display:grid;place-items:center;color:var(--label)}
.audio-controls [role=alert]{color:#ffa3a7}
.voice [role=timer],.playback small:not([role=alert]){white-space:nowrap}
.record-dot{width:9px;height:9px;border-radius:50%;background:#ff727a;flex:none}
.record-dot[data-paused]{background:transparent;box-shadow:inset 0 0 0 2px var(--muted)}
.record-dot[data-paused]+[role=timer]{color:var(--muted)}
.voice button[data-paused]{color:var(--highlight);background:var(--tint)}
.playback{gap:6px;border-radius:var(--radius);background:var(--well);padding:3px 8px 3px 3px}
.playback button{background:var(--tint);color:var(--highlight);border-radius:50%}
.scrub{position:relative;border-radius:4px}
.scrub > div{isolation:isolate;pointer-events:none}
.scrub:focus-within{outline:2px solid var(--highlight)}
.scrub .waveform{position:absolute;inset:0;width:100%;height:100%;opacity:0;z-index:1}
@container (max-width:260px){.attachment button,.voice button{padding-inline:6px}.audio-controls .row{gap:4px}.audio-controls :is(.attachment,.record){gap:0}}
/* The text, what is attached to it and the ways to attach more are one field. */
.entry{display:grid;grid-template-columns:minmax(0,1fr);border:1px solid var(--border);border-radius:10px;
  background:var(--well)}
.entry:hover{border-color:#5a5a5a}
.entry:has(> textarea:focus){border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 15%,transparent)}
.entry>textarea,.entry>textarea:focus{border:0;border-radius:9px;background:none;box-shadow:none;outline:none}
.entry>textarea{padding:10px 12px 4px}
.entry .audio-controls{padding:4px}
.entry .files{padding:4px 4px 0}
/* A file and a recording are rows of one list, each with its own cross at the end. */
.entry :is(.files li,.recordings li>.row){padding-right:3px;border-radius:var(--radius);background:var(--raised)}
.entry .playback{background:none}
.entry [role=alert]{padding-inline:8px}
/* As tall as the buttons it takes the place of. */
.entry .voice{padding-left:8px}
.entry .voice button{height:28px}
.badge,kbd{display:inline-flex;align-items:center;gap:5px;font:11px/1.6 ${font};
  border-radius:5px;padding:1px 6px;color:var(--muted);background:var(--well);white-space:nowrap}
kbd{border:1px solid var(--border);color:var(--label)}
`
