export const questStyle=`
#questBtn{position:absolute;top:calc(var(--top) + clamp(91px,23vmin,148px) + 14px);left:var(--left);gap:.3em;padding:.43em .95em;font-size:1.08em;min-height:3em}
#questBtn svg{width:1.5em}
#modal:is([data-mode=book],[data-mode=stop],[data-mode=brief],[data-mode=album],[data-mode=award]){background:linear-gradient(#122f558a,#0b365da8)}
.logbook,.albums{width:min(54em,100%);background:#f5fcff;border-color:#c9efff;color:#14365c}
.logbook .head,.albums .head,.fleet .head{background:#117bc6;color:white;padding:.48em .84em}
.logbook .head h2,.albums .head h2{font-size:1.22em}
.stars{border-radius:2em;background:#115891;font-size:1.05em;padding:.31em .71em;display:flex;gap:.33em;align-items:center}
.stars svg{fill:#ffbe33;color:#ffeb67}
.board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.71em;padding:.86em;overflow:auto;touch-action:pan-y;overscroll-behavior:contain;min-height:0}
.case{position:relative;display:flex;align-items:center;justify-content:flex-start;gap:0;background:white;color:#14365c;padding:0;border-radius:1.39em;overflow:hidden;min-height:6.95em;box-shadow:0 3px #b2d9ec,0 5px 9px #8fbdcd42;border:2px solid #e0edf8;touch-action:pan-y}
.case::before{content:'';position:absolute;inset:0 59% 0 0;background:linear-gradient(#fff2,#fff0),var(--tint);clip-path:ellipse(100% 99% at 0 40%)}
.case>.art{width:43%;max-height:7em;z-index:1}
.case>span{position:relative;display:flex;flex-direction:column;align-items:flex-start;padding:0 .19em 0 .25em;gap:.26em}
.case>span>b:first-child{font-size:1.075em}
.case small{color:#6684a0;font-size:.82em;line-height:1.35}
.prize,.benefits b,.earned strong,.rank,.rank i{display:flex;align-items:center;gap:.23em}
.prize{color:#9b5300;background:#fff2ce;border-radius:2em;padding:.08em .49em .09em .13em;line-height:1.26}
.rank i{color:#cadce9}.rank i.full{color:#fb9b00}
.rank svg{fill:#e1ecf2}.rank i.full svg{fill:#ffdf2c}
.rank{gap:.06em}
.shelf{display:flex;align-items:center;justify-content:center;gap:.63em;padding:.17em .86em .77em}
.crescent{border-radius:1.14em;background:#163a67;color:#f5f9ff;flex:1;gap:.5em;box-shadow:0 3px #82b0dd}
.crescent b{color:#ffe16c}
.crescent.ready{background:linear-gradient(110deg,#6648ce,#8756ff,#bc4ce7)}
.brief{display:grid;grid-template-columns:32% 1fr;width:min(45em,100%);background:#fffdf7}
.story-art{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(#ffffff33,#12345418),var(--tint)}
.story-art>b{display:flex;align-items:center;gap:.26em;padding:.34em .74em;border-radius:2em;background:#06153f57;color:#fff}
.story-art .art{width:88%;height:auto}
.story{padding:.91em 1.12em 1.16em;min-height:0;overflow:auto;touch-action:pan-y;display:flex;flex-direction:column;gap:.82em}
.story>*{flex-shrink:0}
.story .head{padding:0}
.story .head button{font-size:.91em;min-height:2.76em}
.story-copy{display:grid;gap:.77em}
.story-copy h2{font-size:1.85em;letter-spacing:.025em;line-height:1.19}
.story-copy p{color:#395574;font-size:1em;line-height:1.48}
.story-copy small{color:#79552e}
.story-copy .listen{flex:none;border-radius:1.12em;min-height:3.84em;flex-direction:column;background:var(--tint);color:white;font-size:.876em;padding:.42em .74em;gap:.14em;box-shadow:none}
.benefits,.earned{display:flex;align-items:center;gap:.69em;flex-wrap:wrap}
.benefits{font-size:.91em}
.benefits b:not(.prize),.earned strong{color:#7654bc;background:#f1ebff;border-radius:2em;padding:.31em .77em}
.story-actions{display:flex;gap:.44em;margin-top:auto}
.story-actions button{flex:1;min-height:3.18em;padding:.48em .73em}
.story-copy .best{font-size:.836em;color:#497290}
.award{width:min(30em,100%);align-items:center;gap:.71em;padding:1.1em;overflow:auto;touch-action:pan-y}
.award>.round{position:absolute;right:.7em;top:.7em}
.rosette{display:grid;place-items:center;color:white;border:3px solid #ffdc42;background:var(--tint);border-radius:50%;width:4.34em;aspect-ratio:1;box-shadow:0 0 0 4px #fff0c4}
.award .rank svg{width:2.9em;height:2.9em}
.award .rank i:nth-child(2){transform:translateY(-.36em) scale(1.12)}
.award .story-actions{width:100%;margin-top:.2em}
.award .prize{font-size:1.29em}
.award p{font-size:.89em;color:#436384}
.postcards{display:flex;gap:.65em;padding:.96em;overflow:auto;touch-action:pan-y}
.postcards figure{flex:1;margin:0;text-align:center;box-shadow:0 3px #c0dfed;border-radius:1.041em;background:white;overflow:hidden}
.postcards figure div{display:grid;place-items:center;aspect-ratio:1.6;overflow:hidden;color:#76a0be;background:#d2e8f5}
.postcards img{width:100%;height:auto}
.postcards figcaption{padding:.58em 0}

#taskLayer{position:absolute;inset:0;pointer-events:none}
#taskLayer .objective{position:absolute;display:flex;align-items:center;gap:.67em;left:50%;transform:translateX(-50%);top:var(--top);background:#123456f5;border:2px solid #ffffffed;box-shadow:var(--rim);color:#fff;border-radius:2.17em;padding:.35em .83em .35em .45em;white-space:nowrap}
.objective b,.objective small{display:block}
.objective b{font-size:1.13em}
.objective small{color:#cbecff;font-size:.854em;margin-top:.17em}
.objective strong{background:#ffcf2f;color:#77410a;border-radius:1.64em;padding:.33em .56em;margin-left:.19em}
.pointer{position:absolute;top:var(--top);left:var(--left);display:flex;flex-direction:column;align-items:center;background:#17355bd9;color:white;gap:.235em;padding:.56em;border-radius:1.4em;border:2px solid white;min-width:5.13em}
.pointer i{color:#ffc025}
.pointer svg{fill:#ffdc25;stroke:white;width:2.11em;height:2.11em}
.aids{position:absolute;bottom:var(--bottom);right:var(--right);display:flex;align-items:center;gap:.6em}
.aids button{min-height:3.26em}
#hud:is([data-quest=rally],[data-quest=rescue]) .aids{bottom:calc(var(--bottom) + clamp(85px,22.5vmin,138px) + .84em)}
.keys{position:absolute;left:50%;transform:translateX(-50%);bottom:var(--bottom);display:flex;gap:.83em;justify-content:center}
.keys .key{width:clamp(67px,13.8vw,141px);height:clamp(57px,18vmin,113px);background:linear-gradient(#ffffff24,#ffffff00),var(--hue);color:#fff;border:3px solid white;border-radius:1.4em;box-shadow:inset 0 -5px #123a5a2e,var(--rim);font-size:1.22em;text-shadow:0 1px 4px #133e72}
.keys .key b{color:#123057;border-radius:100%;background:#ffffffe0;display:grid;place-items:center;min-width:1.65em;aspect-ratio:1;text-shadow:none}
.keys .key:disabled{opacity:.82}
.keys .key.lit{transform:translateY(-12%);opacity:1;filter:brightness(1.36);box-shadow:0 0 21px #fff,0 0 0 6px #fed523}
#hud[data-quest=chime] .aids{bottom:auto;left:var(--left);right:var(--right);top:var(--top);justify-content:space-between}
.notes{display:flex;gap:.16em;background:#17365ecc;padding:.4em;border-radius:2em}
.notes b{display:grid;place-items:center;aspect-ratio:1;width:2em;color:white;background:var(--hue);text-shadow:0 1px 4px #123d6d;border-radius:50%;border:1.5px solid white}
.notes .played{background:#0ba468}
#hud[data-quest=chime] .aids button{position:absolute;left:0;top:calc(100% + .658em);font-size:.89em}
.lens{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(47vmin,290px);border-radius:50%;border:2px dashed white;aspect-ratio:1;box-shadow:0 0 0 100vmax #07294730;display:grid;place-items:center}
.lens i{border:2px solid white;border-radius:50%;width:1em;aspect-ratio:1}
.lens.focused{border:4px solid #72ff87}
.lens.focused i{background:#54f595}
#hud[data-quest=photo] .aids .gold{font-size:1.17em}
#hud.integrated~#modal:is([data-mode=book],[data-mode=album],[data-mode=fleet]) .head{padding-right:92px}
#hud.integrated~#modal[data-mode=brief] .head{padding-right:76px}
@media(max-height:420px) and (orientation:landscape){
  .logbook .head,.albums .head{padding:.31em .72em}
  .logbook,.albums{width:min(51em,100%)}
  .board{padding:.66em;gap:.52em}
  .case{min-height:6.15em;border-radius:1.14em}
  .case>span>b:first-child{font-size:.982em}
  .case svg.art{width:41%;max-height:5.3em}
  .shelf{padding:.22em .71em .65em}
  .story{padding:.53em .76em .76em;gap:.53em}
  .story-copy{gap:.53em}
  .story-copy h2{font-size:1.5em}
  .award{gap:.48em;padding:.91em}
  .award .rank svg{width:2.2em;height:2.2em}
  .rosette{width:3.68em}
}
@media(max-height:350px){
  #questBtn{top:calc(var(--top) + 84px);min-height:2.82em;font-size:.99em}
  .case{min-height:5.05em}
  .case span{gap:.15em}
  .board{padding:.51em}
  .shelf button{min-height:3.04em}
  .award{gap:.36em}
  .award .rosette{display:none}
  .story-actions button{min-height:3.1em}
  .keys .key{font-size:1.13em}
  .logbook,.albums{width:min(49em,100%)}
}
@media(orientation:portrait){
  #questBtn{top:var(--top);left:calc(var(--left) + clamp(91px,23vmin,148px) + 13px);min-height:2.85em;padding:.42em .84em}
  .integrated #questBtn{top:calc(var(--top) + 38px)}
  .board{grid-template-columns:repeat(2,minmax(0,1fr));gap:.58em;padding:.72em}
  .logbook,.albums{width:min(100%,30em)}
  .case{min-height:8.65em;flex-direction:column;justify-content:center;padding:.26em .24em .49em}
  .case>span{padding:0;align-items:center;gap:.24em}
  .case>span>b:first-child{font-size:1em}
  .case>.art{height:4.8em;width:82%}
  .case::before{inset:0 0 46% 0;clip-path:ellipse(80% 100% at 50% 0)}
  .case small{display:none}
  .brief{width:min(100%,27em);grid-template-columns:1fr;grid-template-rows:min(27vh,14.5em) auto}
  .story-art .art{height:75%}
  .story{padding:.73em;gap:.82em}
  .story-copy h2{font-size:1.61em}
  .story-actions button{font-size:.935em;gap:.25em;padding:.55em}
  .story-actions button svg{width:1.35em}
  .shelf{gap:.48em}
  .shelf button{padding:.45em .71em;font-size:.92em}
  .postcards{flex-direction:column}
  .postcards figure{flex:none;display:flex;align-items:center}
  .postcards figure div{width:68%}
  .postcards figure figcaption{flex:1}
  .keys{gap:1.3vw}
  .keys .key{width:21vw;padding:.36em;font-size:1.06em;gap:.23em}
  #taskLayer .objective{top:calc(var(--top) + 89px)}
  #hud[data-quest=chime] .aids button{top:calc(100% + .25em)}
  .aids button{padding:.5em .8em}
  #hud.integrated~#modal[data-mode=brief] .head{padding-right:0}
}
@media(max-width:385px) and (orientation:portrait){
  .board{padding:.51em;gap:.41em}
  .case{min-height:7.37em}
  .case>.art{height:4.12em}
  #questBtn{left:calc(var(--left) + 98px);padding:.37em .51em;font-size:1em}
  #questBtn svg{width:1.22em}
  .shelf button{font-size:.87em}
  #hud.integrated~#modal:is([data-mode=book],[data-mode=album],[data-mode=fleet]) .head{padding-right:78px;gap:.2em}
  .logbook .head h2,.albums .head h2{font-size:1.08em}
}

#dealerBtn{position:absolute;top:calc(var(--top) + clamp(91px,23vmin,148px) + 14px + 3.62em);left:var(--left);gap:.3em;padding:.43em .95em;font-size:1.08em;min-height:3em}
#dealerBtn svg{width:1.5em}
.logbook .wash-call{font-size:.94em;min-height:2.7em;padding:.42em .85em;border-radius:2em;background:linear-gradient(#ffeda2,#ffc432);box-shadow:0 3px #b77714;color:#61320e}
#hud[data-quest=wash] .aids [data-do=horn]{font-size:1.12em;min-width:8em}
#hud[data-quest=wash] .aids.bath{bottom:calc(var(--bottom) + .32em);right:calc(var(--right) + 1em)}
@media(max-aspect-ratio:13/9){
  #hud[data-quest=wash] .aids.bath{left:50%;right:auto;transform:translateX(-50%)}
}
@media(max-width:480px){
  .logbook .head:has(.wash-call) .stars{display:none}
  .logbook .wash-call{font-size:.89em;padding-inline:.62em}
}
#hud[data-quest=wash] .aids,#hud[data-quest=sundae] .aids{bottom:calc(var(--bottom) + clamp(85px,22.5vmin,138px) + .84em)}
.catalog.extended{grid-template-columns:repeat(5,minmax(0,1fr))}
.catalog.extended .swatch{font-size:.89em}
.catalog.extended button b{font-size:.8em}
.vending{border-radius:1.14em;flex:1;background:linear-gradient(128deg,#ec4079,#ed5f72);color:#fff;box-shadow:0 3px #b73265}
.vending b{border-radius:50%;background:#fff;color:#12ae8d;padding:.075em}
.stall{background:#fffaf5;border-color:#fff1f7}
.stall .head{background:linear-gradient(115deg,#d83870,#f76b81);color:#fff}
.stall .inside{display:grid;gap:.65em;overflow:auto}
.recipe,.steps,.mixture{display:flex;align-items:center;justify-content:center;gap:.48em}
.recipe{gap:1em;text-align:center;background:#ffe7e7;border-radius:1.37em;padding:.38em .5em;color:#75324b}
.recipe>div{display:grid;gap:.9em;justify-items:center}
.recipe b{font-size:1.12em}
.dessert{height:clamp(98px,32vmin,180px);flex:none;filter:drop-shadow(0 .18em .06em #ce7c6f4f)}
.steps{color:#c3466a;gap:.34em}
.taste,.flavor{color:white;box-shadow:0 .27em var(--shade),inset 0 .17em #ffffff26;background:var(--base)}
.taste{display:grid;place-items:center;border-radius:50%;width:2.85em;height:2.85em}
.taste.current{outline:3px solid #ac264d;outline-offset:3px}
.taste.filled{background:#198263;box-shadow:none}
.flavor{flex-direction:column;gap:.25em;border-radius:1.18em;flex:1;padding:.59em .19em .55em;font-size:1.01em;text-shadow:0 1px 2px var(--shade)}
.flavor svg,.taste svg{fill:#fff;filter:drop-shadow(0 2px var(--shade))}
.mixture{min-height:4.36em}
.mixture .gold{width:100%;font-size:1.25em}
@media(max-height:350px){
 #dealerBtn{top:calc(var(--top) + 84px + 3.45em);font-size:.99em;min-height:2.82em}
 .stall .inside{gap:.51em}
 .dessert{height:96px}
}
@media(orientation:portrait){
 #dealerBtn{top:calc(var(--top) + 49px);left:calc(var(--left) + clamp(91px,23vmin,148px) + 13px);min-height:2.85em;padding:.42em .84em}
 .integrated #questBtn{top:var(--top)}
 .logbook .shelf{justify-content:stretch;gap:.41em}
 .logbook .shelf button{padding:.41em .55em;gap:.25em}
 .logbook .shelf svg{width:1.41em}
 .vending b,.logbook .crescent.ready svg,.logbook .shelf .quiet svg{display:none}
 .stall{max-height:56vh}
 .taste{width:2.51em;height:2.51em}
 .dessert{height:clamp(84px,20vh,154px)}
 #hud.integrated~#modal[data-mode=shop] .fleet-controls{top:calc(var(--top) + 33px)}
}
@media(max-width:385px) and (orientation:portrait){
  #dealerBtn{left:calc(var(--left) + 98px);padding:.37em .51em;font-size:1em}
  #dealerBtn svg{width:1.22em}
  .logbook .shelf .crescent svg{display:none}
  .logbook .shelf button{font-size:.86em;padding-inline:.48em}
  .recipe{gap:.56em}
}
@media(max-height:355px) and (orientation:landscape){
 .catalog.extended button b{font-size:.79em}
}
`
