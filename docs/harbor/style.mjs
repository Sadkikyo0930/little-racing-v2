export const style=`
:host{position:fixed;inset:0;z-index:2147482400;touch-action:none;display:block;overflow:hidden;
 font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;line-height:1.25;font-weight:800;
 font-size:clamp(14px,2.78vmin,18px);color:#173c61;--ink:#133b62;--blue:#168cda;--navy:#113d68;
 --left:max(13px,env(safe-area-inset-left));--right:max(13px,env(safe-area-inset-right));
 --top:max(10px,env(safe-area-inset-top));--bottom:max(14px,env(safe-area-inset-bottom));
 --rim:0 3px 0 #12467b52,0 6px 18px #0a345747;--pad:clamp(8px,1.9vmin,16px);
 -webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
*,*::before,*::after{box-sizing:border-box} [hidden]{display:none!important}
button{position:relative;font:inherit;font-weight:900;display:inline-flex;align-items:center;justify-content:center;
 white-space:nowrap;gap:.36em;margin:0;cursor:pointer;touch-action:none;border:none;color:inherit;
 background:#fff;min-height:43px;padding:.57em .96em;border-radius:1.4em;box-shadow:var(--rim);outline:none;transition:filter .12s}
button:focus-visible{outline:3px solid #ffb71c;outline-offset:3px}
button:active,button.held{filter:brightness(.87);box-shadow:inset 0 4px 0 #18477939}
button:disabled{opacity:.63;cursor:default}
button>*{pointer-events:none} svg{display:block;flex-shrink:0} b,strong{font-weight:900}
h1,h2,h3,p{margin:0}i{font-style:normal}
.ht-disc,.coin,.pill,.row,.bar,.cell,.head,.summary,.tools,.dialog-actions{display:flex;align-items:center;gap:.48em}
.ht-disc{width:2.49em;height:2.49em;justify-content:center;color:white;border-radius:50%;flex-shrink:0;box-shadow:inset 0 -.16em #152d5b21}
.gold,.aqua,.ocean,.rose{border:2.3px solid white;box-shadow:inset 0 -.22em #17466e2b,var(--rim)}
.gold{color:#733a04;background:linear-gradient(#ffeb62,#ffb720)}
.aqua{color:white;background:linear-gradient(#14d8ae,#03a38a);text-shadow:0 1px #087662}
.ocean{color:white;background:linear-gradient(#43bcff,#117bd9);text-shadow:0 1px #1b588f}
.rose{color:white;background:linear-gradient(#ff8b72,#f84e52)}
.quiet{background:#e7f1fa;color:#346890;box-shadow:none}
.round{width:clamp(43px,8.7vmin,55px);height:clamp(43px,8.7vmin,55px);min-height:0;border-radius:50%;padding:0}
.round svg{width:53%;height:53%}
#look,#hud,#pins,#modal,.shade{position:absolute;inset:0;overflow:hidden}
#hud,#pins{pointer-events:none}
#hud button,#pins button,.stick{pointer-events:auto}
#look{touch-action:none}
#mapBtn{position:absolute;left:var(--left);top:var(--top);border-radius:50%;padding:0;border:3px solid white;background:#4ccbe2;width:clamp(91px,23vmin,148px);aspect-ratio:1}
#mapBtn canvas{width:100%;height:100%;border-radius:50%}
#mapBtn i{position:absolute;bottom:-4px;right:-7px;background:#16466d;color:#fff;padding:.35em;box-shadow:0 1px 3px #1d486980;border-radius:50%;border:2px solid white}
#prompt{position:absolute;top:var(--top);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:.55em;background:#103b60ed;border:2px solid #ffffffed;border-radius:2.28em;box-shadow:var(--rim);padding:.34em .44em;color:white;white-space:nowrap;max-width:58%;text-align:left}
#prompt .tip{display:grid;gap:.13em;min-width:0;line-height:1.17;flex:1;padding-right:.37em}
#prompt b{font-size:1.1em;letter-spacing:.01em}#prompt small{font-size:.83em;font-weight:700;color:#c4edff}
#prompt .ht-disc{color:white;background:#198bcf}
#prompt button{font-size:.95em;min-height:2.76em;box-shadow:inset 0 -.19em #95471429;text-shadow:none;padding:.35em .766em;border:0}
#prompt button svg{width:1.28em}
.tools{position:absolute;right:var(--right);top:var(--top);gap:.55em}
.integrated .tools{top:calc(var(--top) + 38px)}
.coin{justify-content:center;color:white;background:#133c60ed;border-radius:2em;border:2px solid #fff;padding:.22em .75em .22em .25em;box-shadow:var(--rim);font-size:1.18em;font-variant-numeric:tabular-nums;gap:.28em}
.coin svg{width:1.57em;height:1.57em}
#call{position:absolute;left:var(--left);bottom:var(--bottom);display:flex;align-items:center;gap:.715em}
#call button{width:clamp(66px,16.8vmin,102px);aspect-ratio:1;border:3px solid white;background:#174875d9;border-radius:1.72em;color:white;padding:0;box-shadow:inset 0 -.32em #00172d29,var(--rim)}
#call button.held{background:#0c94da}
#call svg{width:47%;height:47%}
#stick{width:clamp(113px,28.6vmin,155px);aspect-ratio:1;border-radius:50%;position:relative;background:#12365c60;border:3px solid #ffffffc7;box-shadow:inset 0 0 0 6px #ffffff16,0 2px 6px #05396c42;touch-action:none}
#stick i{position:absolute;inset:25%;background:linear-gradient(140deg,#fff,#cce8ff);border:3px solid white;box-shadow:0 5px 9px #122e5b52,inset 0 -5px #51a5d559;border-radius:50%;display:grid;place-items:center;color:#2388bd}
#stick:before,#stick:after{content:'';position:absolute;top:9%;bottom:9%;left:46%;width:8%;background:#fff9;border-radius:4px}
#stick:after{transform:rotate(90deg)}
#stick i{z-index:1}
#foot,#drive,#pedals,#vehicle,#hud-actions{position:absolute;right:var(--right);bottom:var(--bottom)}
#foot,#vehicle,#pedals,#hud-actions{display:flex;gap:.71em;align-items:center}
#foot{flex-direction:column;align-items:flex-end}
#foot button{min-width:7.5em;min-height:3.12em;border-radius:1.43em}
#foot .gold{font-size:1.24em}
#pedals{align-items:flex-end}
#pedals button{padding:0;border-radius:1.63em;border:3px solid white;flex-direction:column;gap:.15em;min-width:clamp(64px,15.6vmin,91px);height:clamp(72px,19vmin,111px)}
#pedals .aqua{min-width:clamp(74px,18.3vmin,105px);height:clamp(85px,22.5vmin,138px)}
#pedals svg{width:2.05em;height:2.05em;transform:rotate(13deg)}
#vehicle{bottom:calc(var(--bottom) + clamp(85px,22.5vmin,138px) + .79em)}
#vehicle button{min-height:43px}
#hud-actions{right:auto;left:50%;transform:translateX(-50%)}
#speed{position:absolute;left:50%;bottom:var(--bottom);transform:translateX(-50%);color:white;background:#103659dc;padding:.38em 1.02em;border-radius:2em;font-variant-numeric:tabular-nums;box-shadow:0 2px 6px #10365957}
#speed b{font-size:1.48em;letter-spacing:.01em}#speed small{font-size:.71em;margin-left:.33em}
#chime{position:absolute;left:50%;top:22%;transform:translateX(-50%);background:#133655ed;color:white;display:flex;align-items:center;gap:.41em;border-radius:2em;padding:.63em 1.15em;box-shadow:var(--rim);pointer-events:none;text-align:center;max-width:min(84%,32em)}
#pins button{position:absolute;top:0;left:0;min-height:0;border:2px solid white;padding:.33em .59em;gap:.26em;border-radius:1.31em;color:white;font-size:.94em;box-shadow:0 2px 6px #26476960;will-change:transform}
#pins button:after{position:absolute;content:"";border:6px solid transparent;border-bottom:0;border-top:7px solid #fff;bottom:-8px;left:calc(50% - 6px)}
#pins svg{width:1.21em;height:1.21em}
#pins button:before{content:"";position:absolute;inset:-9px -3px -15px}
#pins .hot{color:#723708;border-color:white;background:#ffda44!important}
#modal{display:grid;place-items:center;padding:var(--top) var(--right) var(--bottom) var(--left);background:rgba(8,33,62,.42)}
#modal[data-mode=shop],#modal[data-mode=talk],#modal[data-mode=stall]{background:transparent;display:flex;justify-content:flex-end}
#modal[data-mode=talk],#modal[data-mode=stall]{background:linear-gradient(90deg,transparent 34%,#1035575c)}
#modal[data-mode=shop]{pointer-events:none}
#modal .panel,#modal button{pointer-events:auto}
.panel{background:#fffcf4;border:3px solid white;border-radius:1.65em;box-shadow:0 6px 0 #0b3b5b4d,0 13px 42px #00234146;overflow:hidden;position:relative;max-width:100%;max-height:100%;display:flex;flex-direction:column}
.head{justify-content:space-between;padding:.66em .87em .56em}
.head h2{font-size:1.32em}
.head .round{width:2.84em;height:2.84em}
.cell{justify-content:center;flex-direction:column}
.bar{justify-content:space-between}
.inside{padding:.43em 1.23em 1.1em;overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
.inside button{touch-action:pan-y}
.inside p{line-height:1.64}
.talk{width:clamp(320px,45vw,472px);background:linear-gradient(#fffcf4 60%,#fff5da)}
.name{border-radius:1.46em;padding:.44em .85em;color:white;font-size:1.15em}
.talk p{font-size:1.12em;min-height:3.7em}
.job{background:#e5f6ff;padding:.66em .76em;border-radius:1.11em;margin:.66em 0}
.job b{font-size:1.07em}
.job strong{color:#935519;display:flex;align-items:center;gap:.22em;font-size:1.14em}
.dialog-actions{gap:.55em;margin-top:1em}
.dialog-actions button{flex:auto}
.dialog-actions .gold{font-size:1.09em}
.dialog-actions .quiet{border:1.6px solid #cee3f3}
.pause{width:min(25em,97%)}.pause .inside{display:grid;gap:.76em}
.pause .inside .row{flex-wrap:wrap}.pause .inside button{flex:auto}
.summary{justify-content:space-around;background:#e0f5f6;border-radius:1.2em;color:#20608b;padding:.71em .09em}
.summary span{display:flex;align-items:center;gap:.28em;font-size:.91em}
.summary b{font-size:1.33em}
.how{font-weight:600;color:#436781;font-size:.95em}
.reward{width:22.8em;align-items:center;text-align:center;padding:1.36em 1.22em 1.6em;gap:.66em}
.reward .ht-disc{width:4.16em;height:4.16em;box-shadow:0 0 0 .36em #fff1bc}
.reward .value{display:flex;align-items:center;gap:.2em;color:#df7902;font-size:2.11em}
.reward .dialog-actions{margin-top:.25em;width:100%}
.spark{position:absolute;top:42%;left:50%;width:9px;height:14px;border-radius:2px;background:#ffb21c;pointer-events:none;animation:fall 1.24s ease-out forwards}
@keyframes fall{0%{opacity:0;transform:translate(0,0)}20%{opacity:1}65%{opacity:1;transform:translate(var(--a),var(--b)) rotate(200deg)}100%{opacity:0;transform:translate(var(--c),var(--d)) rotate(480deg)}}
.tune{width:clamp(284px,42vw,438px);height:min(100%,31em);background:#f5fbff}
.tune .head,.chart .head{background:#117dca;color:white;padding:.48em .73em}
.tune .head h2,.chart .head h2{font-size:1.17em;display:flex;align-items:center;gap:.27em}
.head .coin{font-size:1.02em;box-shadow:none;border:0}
.head .quiet{background:#ffffff31;color:inherit}
.tune .inside{display:flex;flex-direction:column;gap:.55em;padding:.536em .79em .779em;flex:1}
.tabs,.catalog{display:grid;grid-template-columns:repeat(4,1fr);gap:.36em}
.tabs button{background:transparent;color:#557891;min-height:2.83em;font-size:.94em;padding:.16em;box-shadow:none}
.tabs svg{width:1.22em}
.tabs button.on{background:#d3edff;color:#0069b2}
.catalog{flex:1;align-content:center;grid-template-rows:repeat(2,minmax(49px,1fr))}
.catalog button{padding:.22em .13em;background:white;box-shadow:0 2px 1px #cedeeb;gap:.219em;min-height:0;border:2px solid #dfeefa;flex-direction:column;border-radius:1em;line-height:1.1}
.catalog button.on{background:#fff6cd;border-color:#ffa817;box-shadow:0 2px 1px #ecae48}
.catalog button i{color:#b05e00;display:flex;align-items:center;gap:.14em;font-size:.86em}
.catalog button small{display:flex;align-items:center;color:#178675;font-size:.83em}
.catalog[data-tab=kit]{grid-template-columns:repeat(3,1fr)}
.catalog:not([data-tab=paint]){grid-template-rows:minmax(89px,1fr)}
.catalog:not([data-tab=paint]) .swatch{height:2.74em;width:2.74em;max-height:none;border-radius:50%}
.swatch{width:2.7em;height:1.512em;max-height:36%;min-height:12px;display:flex;align-items:center;justify-content:center;border-radius:.61em;background:var(--choice);box-shadow:inset 0 3px 0 #ffffff41,inset 0 -3px 0 #10396824;color:white}
.catalog button b{font-size:.86em}
.selection{justify-content:space-between;display:flex;align-items:center;gap:.45em}
.selection span{min-width:0}
.selection strong{display:block;font-size:1.04em}
.selection small{display:block;color:#4b708f;line-height:1.2;margin-top:.18em;font-weight:700}
.selection button{padding:.49em .86em;flex-shrink:0;min-height:3.05em}
.shop-note{position:absolute;bottom:calc(var(--bottom) + .5em);left:calc((100% - clamp(284px,42vw,438px))/2);transform:translateX(-50%);font-size:.92em;color:#fff;border-radius:1.52em;background:#17436ecf;padding:.54em .83em}
.chart{width:min(62em,99%);height:min(42em,100%);background:#e7f6fa}
.chart-body{display:flex;min-height:0;flex:1;align-items:stretch}
#chart-canvas{position:relative;flex:1;min-width:0;overflow:hidden;background:#61d1ed}
#chart-canvas canvas{width:100%;height:100%}
#chart-canvas button{position:absolute;padding:0;transform:translate(-50%,-50%);line-height:1;min-height:0;background:transparent;display:flex;flex-direction:column;gap:0;box-shadow:none}
#chart-canvas .ht-disc{width:2.27em;height:2.27em;box-shadow:0 2px 4px #18507a73;border:2px solid white}
#chart-canvas b{font-size:.79em;border-radius:1em;background:white;color:#20435e;padding:.22em .42em;box-shadow:0 1px 3px #19548465}
#chart-canvas button.on .ht-disc{border-color:#ffe54f;box-shadow:0 0 0 4px #ffbc20}
#chart-canvas button.on b{background:#ffdb38}
#chart-canvas button.on{z-index:1}
#chart-canvas.overview .ht-disc{border-width:2px;width:2.7em;height:2.7em}
#chart-canvas.overview b{background:#0c3d69;color:white;font-size:1.056em;letter-spacing:.046em;border:1.5px solid white;padding:.37em .824em;box-shadow:0 2px 4px #144c6c89}
#chart-canvas.overview button:active{transform:translate(-50%,-50%) scale(.96)}
@media(max-height:365px){#chart-canvas.overview b{font-size:.936em;padding:.25em .534em}}
#chart-canvas .wave{width:.897em;height:.897em;position:absolute;top:-.06em;right:.24em;background:#ff7347;border:1.6px solid white;border-radius:50%}
.map-info{display:flex;flex-direction:column;gap:.6em;padding:1em;width:33%;min-width:14em;max-width:19em;background:white;justify-content:center;overflow:auto;touch-action:pan-y}
.map-info h3{font-size:1.27em}
.map-info p{line-height:1.53;font-weight:700;color:#416785}
.map-info button{width:100%;touch-action:pan-y}
.map-info .row small{color:#5281a0}
.map-info .how{font-size:.85em}
#cancelNav{min-height:2.37em}
@media(max-height:405px) and (orientation:landscape){
  .head{padding:.47em .66em}.inside{padding:.23em 1em .83em}
  .tune .inside{gap:.4em}.catalog button b{font-size:.81em}
  .catalog[data-tab=paint] button{gap:.04em}.catalog[data-tab=paint] .swatch{height:1.11em}
  .tune .head,.chart .head{padding:.34em .64em}.map-info{padding:.66em .85em;gap:.54em}
  .head .round{width:2.49em;height:2.49em}.dialog-actions{margin-top:.6em}.pause .inside{gap:.54em}
  #mapBtn{width:89px}.reward{padding:1em}
}
@media(max-height:349px) and (orientation:landscape){
  :host{font-size:12px;--bottom:9px;--top:6px}.tune .inside{gap:.17em;padding:.18em .7em .45em}
  #vehicle{bottom:calc(var(--bottom) + 90px)}
  .tune .head{padding:.26em .64em}.selection button,.tabs button{min-height:2.85em}
  .tune .catalog{gap:.24em}.catalog button b{font-size:.89em}
  #mapBtn{width:72px}#prompt{max-width:55%}.tools .coin{font-size:1.1em}
}
@media(orientation:portrait){
  :host{--bottom:max(21px,env(safe-area-inset-bottom));--left:max(11px,env(safe-area-inset-left));--right:max(11px,env(safe-area-inset-right))}
  #prompt{top:calc(var(--top) + 109px);max-width:95%;min-width:min(232px,85vw)}
  #chime{top:calc(var(--top) + 176px)}#vehicle{bottom:calc(var(--bottom) + 105px)}
  #speed{bottom:calc(var(--bottom) + 127px);left:var(--left);transform:none}
  #call{gap:.45em}#call button{width:clamp(59px,16.5vw,83px)}
  #pedals{gap:.44em}#pedals button{min-width:clamp(58px,15vw,77px)}
  #pedals .aqua{min-width:clamp(64px,17vw,86px)}
  #hud-actions{bottom:calc(var(--bottom) + 140px);left:var(--left);transform:none}
  #modal[data-mode=talk],#modal[data-mode=shop],#modal[data-mode=stall]{align-items:flex-end;justify-content:center}
  #modal[data-mode=talk],#modal[data-mode=stall]{background:linear-gradient(transparent 30%,#10355760)}
  .talk,.tune{width:min(100%,31em);max-height:52vh}.tune{height:min(48vh,27em)}
  .tune .inside{gap:.48em}.tune .head,.chart .head{padding:.4em .68em}
  .shop-note{top:var(--top);bottom:auto;left:var(--left);transform:none}
  .chart-body{flex-direction:column}
  .map-info{width:100%;min-width:0;max-width:none;gap:.48em;padding:.8em 1em;max-height:46%}
  .map-info .how{font-size:.91em}
  .chart .head h2{font-size:1.1em}
  .chart{height:min(100%,61em)}
  #chart-canvas b{font-size:.76em}
}
@media(max-width:365px){:host{font-size:12px}.tabs button,.selection button{min-height:2.8em}.tune .inside{gap:.27em}.catalog button b{font-size:.935em}}
@media(prefers-reduced-motion:reduce){.spark{display:none}}

.head h2{display:flex;align-items:center;gap:.39em}
#hud.integrated~#modal[data-mode=map] .head{padding-right:92px}
@media(orientation:landscape){
  #hud.integrated~#modal[data-mode=shop] .head{padding-right:91px}
  #hud.integrated~#modal[data-mode=shop] .head .coin{padding:.19em .42em .19em .16em}
  #hud.integrated~#modal[data-mode=shop] .head h2{font-size:1.12em}
}
@media(max-width:715px) and (orientation:landscape){
  #hud.integrated~#modal[data-mode=shop] .head h2 svg{display:none}
  #hud.integrated~#modal[data-mode=shop] .head{padding-right:83px}
  #hud.integrated~#modal[data-mode=shop] .head h2{font-size:1.04em}
  #hud.integrated~#modal[data-mode=shop] .head .row{gap:.26em}
}
@media(max-width:374px) and (orientation:portrait){
  .chart .head h2 svg{display:none}
  .chart .head h2{font-size:1em}
  #hud.integrated~#modal[data-mode=map] .head{padding-right:83px}
}
#modal[data-mode=ride]{pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;background:transparent}
.ride-top{border-radius:1.53em;background:#123f65e8;color:#fff;box-shadow:var(--rim);padding:.66em 1.3em .76em;border:2px solid white}
.ride-top .progress{height:5px;margin-top:.46em;background:#3e728f;border-radius:.3em;overflow:hidden}
.ride-top i{height:100%;display:block;background:#ffcd2f}
.reward .aqua{width:100%}
@media(max-height:355px){.reward{gap:.3em}.reward .ht-disc{display:none}}


.fleet-controls{position:absolute;display:flex;gap:.62em;top:calc(var(--top) + .47em);left:calc(var(--left) + .5em)}
.fleet-controls button{min-height:2.95em;padding:.4em 1em}
.fleet{width:min(100%,47em);max-height:100%;padding-bottom:.62em}
.fleet .head{background:#117dca;color:white}
.fleet>small{font-size:.83em;align-self:center;color:#406388;padding:.3em .72em}
.cars{padding:.86em;display:grid;gap:.73em;grid-template-columns:repeat(4,minmax(0,1fr));overflow:auto;touch-action:pan-y;overscroll-behavior:contain}
.cars button{display:flex;flex-direction:column;align-items:center;gap:.18em;position:relative;padding:.37em .4em .52em;border:2px solid #d5edff;border-radius:1.2em;background:linear-gradient(#d4f4ff,#fff);box-shadow:0 3px #bdd8ed}
.cars button.on{border-color:#f9ac09;background:linear-gradient(#fff9d0,#ffe176);box-shadow:0 3px #f79e15}
.cars button span{background-image:var(--cars);background-size:300% 300%;width:100%;aspect-ratio:1.8}
.cars button svg{position:absolute;right:.21em;top:.21em;background:#09b48c;border-radius:100%;color:white}
@media(orientation:portrait){
  .cars{grid-template-columns:repeat(2,minmax(0,1fr))}
  .fleet-controls{left:var(--left);top:var(--top);font-size:.9em;gap:.35em}
  .fleet-controls button{padding:.36em .64em}
  .shop-note{display:none}
}
@media(max-height:349px) and (orientation:landscape){
  .cars button span{width:84%}
  .cars{gap:.52em;padding:.62em 1.73em}
  .fleet{width:min(100%,43em)}
  .fleet .head{padding:.26em .72em}
}

.regions{display:flex;gap:.36em;background:#0f659e;padding:.28em .58em .4em}
.regions button{gap:.3em;flex:1;font-size:.92em;padding:.1em .27em;min-height:2.62em;box-shadow:none;background:#2f86bb;color:#ecfcff;border-radius:.78em}
.regions button.on{color:#534010;background:#ffe173}
.regions button svg{width:1.22em}
#chart-canvas{min-height:0;isolation:isolate}
#chart-canvas button{font-size:clamp(10px,3.35vmin,15px)}
.map-info{justify-content:safe center}
@media(max-height:380px){
 .regions button{min-height:2.42em}
 #chart-canvas button{font-size:10px}
 #chart-canvas button b{font-size:.92em}
 .map-info p{display:none}
}
@media(max-width:415px){
 .regions button{font-size:.83em}
 #chart-canvas button b{font-size:.88em}
}


.talk .invite{color:#3660a3;min-height:2.36em;padding:.27em .77em;gap:.32em;font-size:.92em;background:#e1f0ff;border-radius:1em;box-shadow:none;margin:.21em 0 .41em}
.talk .invite svg{width:1.25em}
.tune .head{background:linear-gradient(110deg,#135fb4,#158ccc)}
.tune .tabs{border-bottom:1px solid #d4e4f2;padding-bottom:.27em}
.tune .tabs button.on{color:#0755ac;background:#dbeeff}
.catalog button{position:relative}
.favorite{position:absolute;top:.24em;left:.32em;color:#f29013;display:flex;align-items:center}
.favorite svg{fill:#ffdc42}
.catalog[data-tab=wheel] .favorite svg{width:14px;height:14px;max-height:none}
#modal:has(+ #chime:not([hidden])) .shop-note{display:none}
@media(min-height:360px){.tune .catalog[data-tab=paint] button{gap:.28em}.tune .catalog[data-tab=paint] .swatch{height:1.49em}}
.finish{position:relative;isolation:isolate;overflow:hidden;width:3.25em;border-radius:.62em;transform:skewX(-12deg);box-shadow:inset 0 -4px 5px #09234435,inset 0 1px 4px #fff6,0 2px 3px #14335629}
.finish:after{content:'';position:absolute;inset:0;background:linear-gradient(166deg,#ffffff56 4%,#ffffff1c 42%,transparent 44%),linear-gradient(112deg,transparent 57%,var(--accent) 58% 66%,transparent 67% 71%,var(--accent) 72% 75%,transparent 76%)}
.catalog[data-tab=wheel] svg{width:3.22em;height:3.22em;max-height:44%;filter:drop-shadow(0 2px 2px #12365233)}
.fleet-controls{max-width:calc(100% - clamp(284px,42vw,438px) - var(--left) - 1.2em);flex-wrap:wrap;row-gap:.29em}
#modal[data-mode=shop]+#chime{top:auto;bottom:calc(var(--bottom) + .45em);left:calc((100% - clamp(284px,42vw,438px))/2);background:#095c56}
@media(orientation:portrait){
  .fleet-controls{max-width:calc(100% - var(--right) - var(--left))}
  #modal[data-mode=shop]+#chime{top:38%;bottom:auto;left:50%}
}
@media(max-height:418px),(max-width:827px){
  .fleet-controls button{padding:.35em .69em;min-height:2.89em}
}

`
