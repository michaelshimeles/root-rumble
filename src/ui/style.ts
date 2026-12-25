import { PAL } from '../art/palette';
import { TILE, pinked, ru } from './art';
import { ONLINE_CSS } from './lobbystyle';

const CSS = `
.rr{position:absolute;inset:0;overflow:hidden;contain:strict;
--e:clamp(11px,min(1.25vw,2.222vh),96px);
--cut:Rootcut,"American Typewriter",Rockwell,"Rockwell Nova","Roboto Slab","DejaVu Serif",Georgia,serif;
--txt:"American Typewriter",Rockwell,"Rockwell Nova","Sitka Text","Roboto Slab","DejaVu Serif",Georgia,serif;
--spring:cubic-bezier(.3,1.7,.5,1);--out:cubic-bezier(.2,.8,.3,1);
--nl:max(var(--sal,0px),env(safe-area-inset-left,0px));--nr:max(var(--sar,0px),env(safe-area-inset-right,0px));--sl:max(1.4ru,var(--nl));--sr:max(1.4ru,var(--nr));--st:max(var(--sat,0px),env(safe-area-inset-top,0px));--sb:max(var(--sab,0px),env(safe-area-inset-bottom,0px));
font:600 max(13px,.95ru)/1.32 var(--txt);color:var(--ink);-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:none}
@media (max-aspect-ratio:4/5){.rr{--e:clamp(12px,min(3.9vw,1.9vh),46px)}}
@supports (transition-timing-function:linear(0,1)){.rr{--spring:linear(0,.009,.035 2.1%,.141,.281 6.7%,.723 12.9%,.938 16.7%,1.017,1.077,1.121,1.149 24.3%,1.159,1.163,1.161,1.154 29.9%,1.129 32.8%,1.051 39.6%,1.017 43.1%,.991,.977 51%,.974 53.8%,.975 57.1%,.997 69.8%,1.003 76.9%,1.004 83.8%,1)}}
:where(.rr *),:where(.rr *)::before,:where(.rr *)::after{box-sizing:border-box}
/* resets carry no specificity, so any component rule wins */
:where(.rr) :where(h1,h2,p,ol,dl,dd){margin:0;padding:0;font:inherit}:where(.rr) :where(ol){list-style:none}:where(.rr) :where(i,em){font-style:normal}:where(.rr) :where(small){font-size:inherit}:where(.rr svg){display:block;overflow:visible}
:where(.rr) :where(button){all:unset;box-sizing:border-box;position:relative;display:block;cursor:pointer;pointer-events:auto;touch-action:manipulation;color:inherit;font-family:var(--cut);text-align:center}
.rr button[hidden],.rank[hidden]{display:none}:where(.rr) :where(input){pointer-events:auto;color:inherit}
.layer{position:absolute;inset:0;pointer-events:none;isolation:isolate}.layer>*{position:absolute;inset:0}
.num{font-family:var(--cut);font-weight:400}

/* sheets of paper, wood and enamel: shadow, ink edge, face */
.l{position:absolute;inset:0;z-index:-1}.sh{background:var(--ink);opacity:.34;transform:translate(.28ru,.46ru)}.bk{background:var(--ink)}.fc{inset:.2ru}
.paper{background:var(--cream) ${TILE.fleck} 0 0/10ru}.jam{background:var(--jam)}
.wood{background:var(--oak) ${TILE.grain} 0 0/15ru}
.tile{background:#f7dfae}
.enamel-g{--f:var(--pine);--rim:var(--cream)}.enamel-r{--f:#c9301d;--rim:var(--cream)}.enamel-b{--f:var(--denim);--rim:var(--cream)}.enamel-c{--f:var(--butter);--rim:var(--soil)}
[class*=enamel-]{background:var(--f);box-shadow:none}
[class*=enamel-]::before{content:"";position:absolute;inset:.32ru;border:.13ru solid var(--rim);border-radius:.35ru;opacity:.9}
[class*=enamel-]::after{content:"";position:absolute;left:1ru;top:0;width:1.1ru;height:100%;background:#fff;opacity:.13;transform:skewX(-24deg);box-shadow:1.9ru 0 0 -.3ru #fff}
.sign,.btn,.stake,.lift,.panel,.page,.board,.cnt,.rank,.spec,.hints,.scores,.ibox,.blurb,.rno,.odds,.bpaper,.disc,.vname,.rhead,.tray,.verdict,.slip,.about,.pic,.steps li,.play small{position:relative;isolation:isolate}
.strings{position:absolute;left:0;bottom:calc(100% - .7ru);width:100%;height:max(14ru,75vh);z-index:-2}.strings i,.ptag::before{background:repeating-linear-gradient(162deg,var(--soil) 0 .13ru,var(--oak) .13ru .46ru);box-shadow:0 0 0 .13ru var(--ink)}.strings i{position:absolute;bottom:0;left:12%;width:.42ru;height:100%;transform-origin:50% 100%;transform:rotate(1.5deg)}.strings i+i{left:auto;right:12%;transform:rotate(-1.5deg)}

/* focus: a hoop of dashed twine */
.rr :focus{outline:none}
.rr[data-nav=keys] button:focus,.rr[data-nav=keys] .set:has(input:focus),.rr[data-nav=keys] .hue:has(input:focus),.rr[data-nav=keys] .field:has(input:focus),.rr button:focus-visible{outline:max(3px,.24ru) dashed var(--ink);outline-offset:.28ru;border-radius:.7ru;box-shadow:0 0 0 .5ru var(--butter)}
.rr[data-nav=keys] .set:has(input:focus),.rr[data-nav=keys] .hue:has(input:focus),.rr[data-nav=keys] .field:has(input:focus){outline-offset:0}
.rr[data-nav=mouse] button:focus{outline:none;box-shadow:none}

/* small parts */
.ico{width:1.9ru;height:1.9ru}
.round{width:max(44px,3.2ru);height:max(44px,3.2ru);border-radius:50%!important;background:var(--pine);border:.2ru solid var(--ink);box-shadow:inset 0 0 0 .14ru var(--pine),inset 0 0 0 .27ru var(--cream),.2ru .38ru 0 rgba(43,33,24,.36);transition:transform .35s var(--spring)}
.rr button.round{display:grid;place-items:center}.round .ico{width:52%;height:52%}.round:hover,.round:focus-visible{transform:scale(1.1) rotate(-5deg)}.round:active{transform:scale(.92)}
.sign{display:inline-block;padding:.7ru 1.7ru .72ru}.sign span{font:400 2.3ru/1 var(--cut);color:var(--cream);white-space:nowrap}
.head{display:flex;align-items:center;gap:1.1ru}
.btn{padding:.92ru 1.7ru;transition:transform .4s var(--spring)}.btn span{display:flex;align-items:center;justify-content:center;gap:.6ru;font:400 max(15px,1.45ru)/1 var(--cut);color:var(--cream);white-space:nowrap}.btn.cream span{color:var(--ink)}
.btn.big{padding:1.15ru 2.2ru}.btn.big span{font-size:1.95ru}
.btn:hover,.rr[data-nav=keys] .btn:focus{transform:translateY(-.2ru) rotate(-1.4deg) scale(1.04)}.btn:active{transform:translateY(.25ru) scale(.96)!important;transition-duration:.08s}
.rr kbd{display:inline-grid;place-items:center;min-width:1.75ru;height:1.75ru;padding:0 .45ru;margin-right:.2ru;font:400 max(11px,.92ru)/1 var(--cut);color:var(--ink);background:#fff;border:.13ru solid var(--ink);border-bottom-width:.32ru;border-radius:.34ru;white-space:nowrap}
.row{display:flex;gap:1ru;justify-content:center;margin-top:1.1ru}

/* ---------- main menu ---------- */
.mark{position:absolute;left:50%;top:calc(var(--st) + 1.1ru);width:min(27.5ru,92vw);transform:translateX(-50%)}
.wl{transform-box:fill-box;transform-origin:50% 90%;animation:sprout .8s calc(var(--i)*55ms) var(--spring) backwards}

.again :is(.wl,.soil,.stake,.play),.again .wordmark>g{animation:none}@keyframes sprout{from{transform:translateY(46%) scale(.2,.05);opacity:0}}
.wordmark>g{animation:fade .3s backwards}@keyframes fade{from{opacity:0}}
.rr .ptag{position:absolute;top:calc(var(--st) - 1ru);transform-origin:50% 0;animation:sway 5.2s ease-in-out infinite alternate}
.ptag::before{content:"";position:absolute;left:50%;top:-2ru;width:.3ru;height:5.2ru;margin-left:-.15ru;z-index:2;border-radius:.2ru}
.ptag::after{content:"";position:absolute;left:50%;top:2.8ru;width:.9ru;height:.9ru;margin-left:-.45ru;border-radius:50%;background:var(--ink);box-shadow:0 0 0 .2ru var(--tomato),0 0 0 .32ru var(--ink)}
@keyframes sway{from{transform:rotate(-1.8deg)}to{transform:rotate(1.8deg)}}
.me.ptag{left:calc(var(--sl) + .6ru)}.tally{right:calc(var(--sr) + .6ru);animation-delay:-2.4s!important}
.ptag .lift{display:block;margin-top:1.8ru;padding:2.5ru 1.3ru .95ru;transition:transform .4s var(--spring)}button.ptag:hover .lift,.rr[data-nav=keys] button.ptag:focus .lift{transform:translateY(.4ru) scale(1.03)}
.who small{display:block;font:600 max(12px,.88ru)/1.2 var(--txt)}.who b{display:block;font:400 1.75ru/1.1 var(--cut);max-width:15ru;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tally dl{display:flex;gap:1.2ru}.tally dl div{display:flex;flex-direction:column-reverse;align-items:center}.tally dt{font:600 max(12px,.88ru)/1.2 var(--txt)}.tally dd{font:400 2ru/1 var(--cut);color:var(--jam)}
.soil{position:absolute;left:0;right:0;bottom:0;background-repeat:repeat-x;background-size:auto 100%;animation:rise .6s var(--out) backwards}
.soil.b{height:calc(5.7ru + var(--sb));background-image:${TILE.soilBack};background-position:-9ru 0}.soil.f{height:calc(5ru + var(--sb));background-image:${TILE.soilFront}}
@keyframes rise{from{transform:translateY(105%)}}
.bed{position:absolute;left:0;right:0;bottom:calc(2ru + var(--sb));display:flex;justify-content:center;align-items:flex-end;gap:1.6ru}
.rr .stake{width:7.6ru;height:11.2ru;transform:rotate(var(--r));z-index:1;animation:plant .7s calc(.25s + var(--d)*70ms) var(--spring) backwards}
@keyframes plant{from{transform:translateY(120%) rotate(var(--r))}}
.lift{display:block;width:100%;height:100%;transition:transform .5s var(--spring)}.stake:hover .lift,.rr[data-nav=keys] .stake:focus .lift{transform:translateY(-1ru) rotate(-2deg) scale(1.05)}.stake:active .lift{transform:translateY(.7ru);transition-duration:.08s}
.rr[data-nav=keys] .stake:focus{outline:none;box-shadow:none}.rr[data-nav=keys] .stake:focus .bk,.rr[data-nav=keys] .play:focus>.lift>.bk{background:var(--butter);inset:-.42ru}.rr[data-nav=keys] .stake:focus .fc{inset:.24ru}
.rr[data-nav=keys] .stake:focus .lift::before,.rr[data-nav=keys] .play:focus .lift::before{content:"";position:absolute;inset:-.7ru -.5ru auto;height:8.4ru;border:max(3px,.24ru) dashed var(--ink);border-radius:.8ru;background:var(--butter);z-index:-2}
.rr[data-nav=keys] .play:focus .lift::before{inset:-.9ru;height:auto;border-radius:1.2ru}.rr[data-nav=keys] .play:focus{outline:none;box-shadow:none}
.stk{display:flex;flex-direction:column;align-items:center;gap:.35ru;padding-top:.85ru}.stk .ico{width:3.3ru;height:3.3ru}.stk b{font:400 1.32ru/1.02 var(--cut);max-width:6.4ru}
.rr .menu.again :is(.stake,.play){animation:none}.rr .play{width:21ru;height:9ru;margin:0 .8ru 3.1ru;animation:plant .75s .12s var(--spring) backwards;--r:0deg}
.play .lift{display:grid;place-items:center;padding-bottom:.9ru;transform-origin:50% 130%}.play:hover .lift,.rr[data-nav=keys] .play:focus .lift{transform:rotate(-1.6deg) scale(1.045)}.play:active .lift{transform:translateY(.8ru) scale(1.02,.94);transition-duration:.08s}
.play b{font:400 6.6ru/1 var(--cut);color:var(--cream);letter-spacing:.02em;text-shadow:.12ru .12ru 0 var(--ink),.24ru .26ru 0 var(--ink),.34ru .42ru 0 var(--ink)}
.play small{position:absolute;left:50%;bottom:-.75ru;transform:translateX(-50%) rotate(-1.2deg);padding:.42ru 1.3ru .5ru;font:600 max(12px,.95ru)/1.1 var(--txt);white-space:nowrap}
.post{position:absolute;left:2.4ru;top:20%;width:1.3ru;height:115%;background:var(--bark);border:.2ru solid var(--ink);z-index:-3}.post.r{left:auto;right:2.4ru}

/* ---------- wardrobe ---------- */
.ward>.head{position:absolute;left:var(--sl);top:calc(var(--st) + 1.4ru)}
.panel{position:absolute;right:calc(var(--sr) + .4ru);top:50%;width:29ru;padding:1.2ru 1.3ru 1.35ru;transform:translateY(-50%);animation:slideR .6s var(--spring) backwards}@keyframes slideR{from{transform:translate(110%,-50%) rotate(5deg)}}
.tabs{display:flex;gap:.35ru;padding:0 .8ru}.rr .tab{flex:1;min-height:44px;padding:.75ru .2ru .9ru;margin-bottom:-.5ru;font:400 1.35ru/1 var(--cut);color:var(--cream);background:var(--tc);border:.2ru solid var(--ink);border-radius:.6ru .8ru 0 0;transition:transform .3s var(--spring);transform:translateY(.4ru);z-index:0;display:grid;place-items:center}
.t0{--tc:#b8294f}.t1{--tc:var(--clay)}.t2{--tc:var(--denim)}.t3{--tc:var(--pine)}.tab:hover{transform:translateY(.1ru)}.rr .tab[aria-selected=true]{transform:none;background:var(--cream);color:var(--ink);border-bottom-color:var(--cream)}
.panel .page{padding:1.2ru 1.1ru 1ru}
.opts{display:grid;grid-template-columns:repeat(4,1fr);gap:.55ru .6ru;min-height:17.6ru;align-content:start;pointer-events:auto}
.opts.six{grid-template-columns:repeat(3,1fr);padding:0 2.6ru}.opt .pic{display:block;padding:.35ru .5ru .2ru;transition:transform .35s var(--spring)}.opt .pt{height:6.7ru;margin:0 auto;max-width:100%}.opt b{display:block;margin-top:.3ru;font:400 max(12px,1.02ru)/1.1 var(--cut);white-space:nowrap}
.opt:hover .pic{transform:rotate(-3deg) scale(1.06)}.opt:active .pic{transform:scale(.92)}.opt[aria-pressed=true] .tile{background:var(--butter)}.opt[aria-pressed=true] .bk{background:var(--jam);inset:-.18ru}.opt[aria-pressed=true] b{color:var(--jam)}
.hue,.field{display:flex;align-items:center;gap:.9ru;margin-top:.75ru;padding:.2ru .3ru;border-radius:.6ru}.hue>span:first-child,.field>span:first-child{font:400 1.25ru/1 var(--cut);width:4.8ru;flex:none}
.chips{position:relative;flex:1;height:2.9ru}.hue output{width:7.4ru;font:400 1.1ru/1 var(--cut);color:var(--jam)}.strip{position:absolute;inset:.45ru .2ru;display:flex;border:.2ru solid var(--ink);border-radius:.4ru;overflow:hidden}.field.tall{display:none}.strip i{flex:1}.strip i+i{border-left:.12ru solid var(--ink)}
.rr input[type=range]{-webkit-appearance:none;appearance:none;position:absolute;inset:0;width:100%;height:100%;margin:0;background:none;cursor:pointer;touch-action:none}
.chips input::-webkit-slider-thumb{-webkit-appearance:none;width:2.1ru;height:2.9ru;border:.24ru solid var(--ink);border-radius:.6ru;background:var(--now);box-shadow:inset 0 0 0 .24ru #fff}.chips input::-moz-range-thumb{width:1.9ru;height:2.9ru;box-sizing:border-box;border:.24ru solid var(--ink);border-radius:.6ru;background:var(--now);box-shadow:inset 0 0 0 .24ru #fff}
.rr input[type=text]{all:unset;box-sizing:border-box;flex:1;min-width:0;height:2.7ru;padding:0 .7ru;pointer-events:auto;touch-action:manipulation;cursor:text;font:600 max(16px,1.3ru)/1 var(--txt);color:var(--ink);background:#fff;border:.2ru solid var(--ink);border-radius:.3ru .5ru .25ru .45ru;-webkit-user-select:text;user-select:text}
.panel .row .btn{flex:1}

/* ---------- practice ---------- */
.rack{position:absolute;inset:0;padding:calc(var(--st) + 1.4ru) var(--sr) calc(var(--sb) + 5.4ru) var(--sl);background:#a86f42 ${TILE.grain} 0 0/26ru;display:flex;flex-direction:column;gap:.7ru;animation:drop .5s var(--out) backwards}@keyframes drop{from{transform:translateY(-102%)}}
.shelf{flex:1;min-height:0;overflow:hidden auto;overscroll-behavior:contain;pointer-events:auto;touch-action:pan-y;display:grid;grid-template-columns:repeat(5,10.7ru);justify-content:space-evenly;align-content:space-evenly;gap:1.1ru 1ru;padding:.5ru .8ru 1ru;scrollbar-width:thin;scrollbar-color:var(--soil) transparent}
.rr .slot{animation:deal .5s calc(.12s + var(--i)*45ms) var(--spring) backwards;transition:transform .4s var(--spring)}@keyframes deal{from{transform:translateY(3ru) rotate(6deg) scale(.7);opacity:0}}
.slot:hover,.rr[data-nav=keys] .slot:focus{transform:translateY(-.4ru) rotate(-1.6deg) scale(1.05);z-index:2}.slot.picked{transform:scale(1.14)}
.about{position:absolute!important;left:50%;bottom:calc(var(--sb) + 1.1ru);transform:translateX(-50%);padding:.75ru 2ru .8ru;width:max-content;max-width:92vw;text-align:center;font-size:max(14px,1.1ru)}.about b{font:400 1.15em/1 var(--cut);margin-right:.5em}
.none{grid-column:1/-1;color:var(--cream);text-align:center}
/* seed packet */
.pk{display:block;container-type:inline-size;position:relative;aspect-ratio:1/1.4;filter:drop-shadow(.22ru .36ru 0 rgba(43,33,24,.42));text-align:center}
.pk-flap{position:absolute;inset:0 0 auto;height:12%;background:var(--pk);clip-path:${pinked(15, 0.42)};border:solid var(--ink);border-width:0 .16ru}
.pk-flap::after{content:"";position:absolute;left:0;right:0;bottom:34%;border-top:.12ru dashed var(--cream)}
.pk-body{position:absolute;inset:10% 0 0;display:flex;flex-direction:column;background:var(--cream) ${TILE.fleck} 0 0/10ru;border:.2ru solid var(--ink);border-radius:0 0 .4ru .5ru;overflow:hidden}
.pk-name{flex:none;height:29%;display:grid;place-items:center;padding:0 4cqw;font:400 15.4cqw/.98 var(--cut);color:var(--cream);background:var(--pki);border-bottom:.2ru solid var(--ink);text-wrap:balance}
.pk-art{position:relative;flex:1;min-height:0;border-bottom:.2ru solid var(--ink);overflow:hidden}.scene{position:absolute;inset:0;width:100%;height:100%}
.pk-foot{flex:none;height:19%;display:flex;flex-direction:column;justify-content:center;gap:1.2cqw}.pk-foot b{display:flex;gap:2.5cqw;align-items:center;justify-content:center;font:400 9.6cqw/1 var(--cut)}.ki{width:1em;height:1em;color:var(--jam)}.pk-foot i{font:600 max(9.5px,6.1cqw)/1 var(--txt)}
.pk-final{position:absolute;left:4%;bottom:7%;padding:2.2cqw 4cqw;font:400 9.5cqw/1 var(--cut);color:var(--cream);background:var(--jam);border:.16ru solid var(--ink);border-radius:.3ru;transform:rotate(-5deg)}
.a-spin{animation:spin 9s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.a-bob{animation:bob 2.6s ease-in-out infinite alternate}@keyframes bob{to{transform:translateY(-5px)}}.a-hop{animation:hop 1.9s var(--spring) infinite}@keyframes hop{0%{transform:translateY(24px)}45%,80%{transform:none}100%{transform:translateY(24px)}}.a-roll{animation:roll 2.4s ease-in-out infinite alternate}@keyframes roll{from{transform:translateX(-7px)}to{transform:translateX(9px)}}
.shelf .slot:not(:hover):not(:focus) :is(.a-spin,.a-bob,.a-hop,.a-roll){animation-play-state:paused}.shelf .slot:not(:hover):not(:focus) .a-hop{animation:none}

/* ---------- settings, how to play, pause ---------- */
.veil{display:grid;place-items:center;background:rgba(43,33,24,.5);pointer-events:auto;animation:fade .2s}
.board{width:min(39ru,94vw);padding:0 1.6ru 1.5ru;animation:swing .8s var(--spring) backwards;transform-origin:50% -30ru}@keyframes swing{from{transform:translateY(-70vh) rotate(-7deg)}}
.board>.head{justify-content:center;margin:-1.3ru 0 1ru}.board .back{position:absolute;left:-.6ru;top:-1.4ru}.board>.page{padding:1ru 1.5ru}
.set{display:flex;align-items:center;justify-content:space-between;gap:1ru;min-height:max(44px,3.55ru);padding:0 .4ru;border-radius:.5ru;font-size:max(14px,1.12ru)}.set+.set{border-top:.12ru dashed var(--oak)}.set>span:first-child{flex:1}.set.field{margin:0;padding:.3ru .4ru}.set.field>span:first-child{font:inherit}.set.field input{flex:none;width:18ru}
.furrow{position:relative;width:18ru;height:max(40px,2.8ru);display:flex;align-items:center}.rr .furrow input[type=range]{position:relative;flex:1;width:0;inset:auto}.furrow output{width:4ru;text-align:right;font:400 1.25ru/1 var(--cut)}
.furrow input::-webkit-slider-runnable-track{height:1ru;border:.18ru solid var(--ink);border-radius:.6ru;background:linear-gradient(90deg,var(--leaf) calc(var(--v)*100%),var(--soil) 0)}.furrow input::-moz-range-track{height:1ru;box-sizing:border-box;border:.18ru solid var(--ink);border-radius:.6ru;background:linear-gradient(90deg,var(--leaf) calc(var(--v)*100%),var(--soil) 0)}
.furrow input::-webkit-slider-thumb{-webkit-appearance:none;width:2.7ru;height:2.7ru;margin-top:-1.12ru;background:${TILE.radish} center/contain no-repeat;transition:transform .3s var(--spring)}.furrow input::-moz-range-thumb{width:2.7ru;height:2.7ru;border:0;background:${TILE.radish} center/contain no-repeat}.furrow input:active::-webkit-slider-thumb{transform:scale(1.2) rotate(-12deg)}
.rr .peg{display:flex;align-items:center;gap:.8ru;width:18ru;min-height:max(40px,2.6ru);justify-content:flex-start}.peg i{position:relative;width:4.6ru;height:2.1ru;background:var(--soil);border:.2ru solid var(--ink);border-radius:1.2ru;transition:background .2s}.peg i::after{content:"";position:absolute;left:-.25ru;top:-.45ru;width:2.2ru;height:2.2ru;box-sizing:content-box;background:${TILE.radish} center/contain no-repeat;padding:.1ru;transition:transform .4s var(--spring)}.peg b{font:400 1.25ru/1 var(--cut)}.peg[aria-checked=true] i{background:var(--leaf)}.peg[aria-checked=true] i::after{transform:translateX(2.4ru) rotate(360deg)}
.seg{display:flex;width:18ru;border:.2ru solid var(--ink);border-radius:.5ru;background:#fff}.rr .seg button{flex:1;min-height:max(38px,2.4ru);display:grid;place-items:center;font:400 1.2ru/1 var(--cut)}.seg button+button{border-left:.16ru solid var(--ink)}.seg button[aria-pressed=true]{background:var(--pine);color:var(--cream)}
.board.wide{width:min(64ru,95vw)}.board.slim{width:min(23ru,86vw);padding-bottom:1.8ru}.stack{display:grid;gap:.9ru;padding:0 1ru}
.board.wide>.page{padding:1.2ru 1.2ru}.two{display:grid;grid-template-columns:1fr 1.04fr;gap:1.6ru;max-height:calc(100dvh - 14ru);overflow:hidden auto;padding:.2ru .5ru .5ru .3ru;pointer-events:auto;touch-action:pan-y;scrollbar-width:thin}
.steps{display:grid;gap:.9ru;align-content:space-between}.steps li{display:flex;align-items:center;gap:.8ru;padding:.6ru 1ru .6ru .7ru}.steps .pt{width:5.4ru;flex:none}.steps b{font:400 1.45ru/1.1 var(--cut);color:var(--jam)}.steps p{font-size:max(12.5px,.98ru);margin-top:.15ru}
.keys table{width:100%;border-collapse:collapse}.keys th{font:400 1.25ru/1 var(--cut);text-align:left;padding:.42ru .5ru .42ru 0}.keys thead th{font-size:1ru;color:var(--jam);padding-top:0}.keys td{padding:.42ru .3ru .42ru 0}.keys tbody tr:not(.note) :is(th,td){border-top:.12ru dashed var(--oak)}.note td{padding:0 0 .5ru;font-size:max(12px,.92ru)}.keys{align-self:center}.tk,.rr[data-device=touch] .kk{display:none!important}.rr[data-device=touch] .tk{display:table!important}.tk td{font-size:max(13px,1ru)}.tk :is(th,td){padding-block:.62ru!important}.tk tr:first-child :is(th,td){border-top:0!important}

/* ---------- reveal ---------- */
.reveal{background-color:var(--cream);background-image:linear-gradient(rgba(228,87,46,.5) 50%,transparent 0),linear-gradient(90deg,rgba(228,87,46,.5) 50%,transparent 0);background-size:100% 5ru,5ru 100%;animation:wipe .42s var(--out)}@keyframes wipe{from{clip-path:polygon(0 100%,18% 104%,42% 98%,70% 105%,100% 100%,100% 110%,0 110%)}to{clip-path:polygon(0 -8%,18% -4%,42% -10%,70% -3%,100% -8%,100% 110%,0 110%)}}
.reveal.out{animation:lift .42s cubic-bezier(.6,0,.9,.4) forwards}@keyframes lift{to{transform:translateY(-104%)}}
.spot{position:absolute;inset:0;display:grid;grid-template-columns:1fr 20ru 1fr;align-items:center;justify-items:center;gap:3.4ru;padding:0 5vw}
.deck{grid-column:2;grid-row:1;position:relative;width:20ru;height:28ru}.cardx{position:absolute;inset:0;transform:rotate(var(--r,0deg))}.cardx.hit{z-index:1;transform:scale(.94)}.landed .hit{animation:land .75s var(--spring) forwards;z-index:3}@keyframes land{from{transform:scale(.94)}30%{transform:scale(1.2) rotate(-4deg)}to{transform:scale(1.06) rotate(-1.5deg)}}
.blurb{position:absolute;left:50%;top:calc(100% - .2ru);width:max-content;max-width:min(27ru,88vw);padding:.7ru 1.7ru;transform:translateX(-50%) scale(0) rotate(2deg);font-size:max(14px,1.15ru);text-align:center;text-wrap:balance}.landed .blurb{animation:pop .5s .3s var(--spring) forwards}@keyframes pop{to{transform:translateX(-50%) scale(1) rotate(2deg)}}
.rno{grid-column:1;grid-row:1;justify-self:end;display:grid;place-items:center;width:15ru;padding:1.6ru 1ru 1.4ru;color:var(--cream);animation:swing .8s .1s var(--spring) backwards;transform-origin:50% -20ru}.rno small{font:400 2ru/1 var(--cut)}.rno b{font:400 8.4ru/.95 var(--cut)}.rno.fin b{font-size:4.6ru;padding:.5ru 0 .7ru}
.odds{grid-column:3;grid-row:1;justify-self:start;width:17ru;padding:2.6ru 1.6ru 1.6ru;opacity:0;transform:translateX(4ru) rotate(8deg)}.odds::before{content:"";position:absolute;left:50%;top:.95ru;width:.9ru;height:.9ru;margin-left:-.45ru;border-radius:50%;background:var(--ink);box-shadow:0 0 0 .2ru var(--tomato),0 0 0 .32ru var(--ink)}
.landed .odds{animation:tagin .6s .15s var(--spring) forwards}@keyframes tagin{to{opacity:1;transform:rotate(2deg)}}.odds p{font-size:max(14px,1.3ru);text-align:center;text-wrap:balance}.odds p b{font:400 2.1ru/1 var(--cut);color:var(--jam)}
.seeds{display:grid;grid-template-columns:repeat(8,1fr);gap:.4ru .3ru;margin-top:.8ru}.seeds i{aspect-ratio:1/1.25;background:var(--soil);border:.15ru solid var(--ink);border-radius:50% 50% 46% 46%/64% 64% 36% 36%}.landed .seeds i.go{animation:ripe .4s calc(.35s + var(--i)*28ms) var(--spring) forwards}@keyframes ripe{50%{transform:scale(1.5)}to{background:var(--leaf);transform:none}}

/* ---------- intro and countdown ---------- */
.intro{display:grid;align-content:end;justify-content:center;padding:0 1ru calc(var(--sb) + 3.4ru)}.ibox{display:flex;align-items:center;gap:1.4ru;max-width:96vw;padding:1ru 3.6ru 1.1ru 1.1ru;animation:plantup .8s var(--spring) backwards}@keyframes plantup{from{transform:translateY(20ru) rotate(5deg)}}.intro.out{animation:down .35s ease-in forwards}@keyframes down{to{transform:translateY(24ru)}}
.ipic{position:relative;flex:none;width:12.6ru;height:9.4ru;border:.22ru solid var(--ink);border-radius:.4ru;overflow:hidden;transform:rotate(-2deg)}.ibox em{display:inline-flex;align-items:center;gap:.4ru;padding:.32ru .8ru .36ru;font:400 1.15ru/1 var(--cut);color:var(--cream);background:var(--jam);border:.16ru solid var(--ink);border-radius:.3ru}.ibox em .ki{color:var(--butter)}.ibox h2{font:400 3.5ru/1 var(--cut);margin:.45ru 0 .35ru}.ibox p{font-size:max(15px,1.4ru);max-width:30ru}
.count{display:grid;place-items:center;align-content:start;padding-top:calc(var(--st) + 11vh)}.disc{width:14ru;height:14ru;display:grid;place-items:center;animation:popin .45s var(--spring) backwards}@keyframes popin{from{transform:scale(0) rotate(-30deg)}}.disc .l{border-radius:0}.count.go .disc .fc{background:var(--leaf)}
.stamp{position:absolute;display:grid;place-items:center;width:11.4ru;height:11.4ru;border:.62ru solid;border-radius:50%;color:#c22a18;transform:rotate(var(--r));-webkit-mask:${TILE.inkMask} center/16ru;mask:${TILE.inkMask} center/16ru;animation:thump .3s cubic-bezier(.5,0,.9,.5) backwards}@keyframes thump{from{transform:rotate(calc(var(--r)*2.4)) scale(2.3);opacity:0}55%{opacity:1}}
.stamp::before{content:"";position:absolute;inset:.42ru;border:.16ru solid;border-radius:50%}.stamp b{font:400 8.6ru/1 var(--cut)}.count.go .stamp{color:var(--ink)}.count.go .stamp b{font-size:5.5ru}.count.out{animation:whoosh .36s ease-in forwards}@keyframes whoosh{to{transform:scale(1.9);opacity:0}}

/* ---------- HUD ---------- */
.hudx{animation:hudin .5s var(--out)}@keyframes hudin{from{transform:translateY(-5ru);opacity:0}}.layer.hud .out{animation:fadeout .25s forwards}@keyframes fadeout{to{opacity:0}}
.tl{position:absolute;left:var(--sl);top:calc(var(--st) + 1ru);display:flex;flex-direction:column;align-items:flex-start;gap:.8ru}
.cnt{padding:.65ru 2.6ru .7ru 1.1ru;min-width:11ru}.cnt>span{display:block;font:400 1.15ru/1 var(--cut)}.cnt p{display:flex;align-items:baseline;gap:.5ru;margin-top:.15ru}.cnt b{font-size:3.1ru;line-height:1}.cnt i.of{font:600 max(13px,1.12ru)/1 var(--txt);white-space:nowrap}.bump{animation:bump .4s var(--spring)}@keyframes bump{30%{transform:scale(1.45) rotate(-6deg)}}
.rank{padding:.75ru 1.2ru;min-width:6ru;text-align:center;color:var(--cream)}.rank b{font:400 2.3ru/1 var(--cut)}
.clock{position:absolute;left:50%;top:calc(var(--st) + .5ru);width:9.4ru;transform:translateX(-50%)}.clock svg{width:100%;filter:drop-shadow(.22ru .36ru 0 rgba(43,33,24,.36))}.clock b{position:absolute;left:0;right:0;top:55.5%;transform:translateY(-50%);text-align:center;font-size:2.05ru;line-height:1}.ring{transition:stroke-dashoffset 1s linear}
.late .clock{animation:ring .5s linear infinite}.late .clock b{color:var(--jam);font-size:3.3ru}.late .ring{stroke:var(--tomato)}@keyframes ring{0%,100%{transform:translateX(-50%) rotate(-3.5deg)}50%{transform:translateX(-50%) rotate(3.5deg) scale(1.05)}}
.tr{position:absolute;right:var(--sr);top:calc(var(--st) + 1ru);display:flex;flex-direction:column;align-items:flex-end;gap:.9ru}
.scores{width:16ru;padding:.8ru 1.5ru .9ru}.scores li{display:flex;align-items:baseline;gap:.5ru;padding:.26ru .4ru;font-size:max(13px,1.02ru);border-radius:.3ru}.scores li[hidden]{display:none}.scores i:not(.l){font:400 1em/1 var(--cut);width:1.4em}.scores span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.scores b{font:400 1.2em/1 var(--cut)}.scores .me{background:var(--butter);box-shadow:inset 0 0 0 .12ru var(--ink)}
.bc{position:absolute;left:50%;bottom:calc(var(--sb) + 1.3ru);transform:translateX(-50%);display:grid;justify-items:center}
.gauge{width:12.5ru;text-align:center;transition:opacity .3s,transform .3s;opacity:.92}.gauge svg{filter:drop-shadow(.16ru .3ru 0 rgba(43,33,24,.36))}.gauge small{display:inline-block;margin-top:.15ru;padding:.18ru .7ru .22ru;font:400 max(12px,1ru)/1 var(--cut);color:var(--cream);background:var(--ink);border-radius:.3ru}.gauge.used{transform:scale(1.1)}.gauge.low .rgf{fill:var(--tomato)}
.rr[data-device=touch] .spec .k{display:none}.hudx:not([data-me=in]) .gauge,.hudx:not([data-me=in]) .hints{display:none}
.spec{display:none;align-items:center;gap:1ru;padding:.75ru 1ru .8ru}.spec.on{display:flex;animation:plantup .6s var(--spring)}.spec p{min-width:12ru;text-align:center}.spec small{display:block;font:600 max(12px,.9ru)/1.1 var(--txt)}.spec p b{display:block;font:400 1.7ru/1.1 var(--cut);max-width:16ru;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hints{position:absolute;left:var(--sl);bottom:calc(var(--sb) + 1.4ru);display:grid;gap:.42ru;padding:.95ru 1.5ru 1ru 1.1ru;transition:opacity .8s,transform .8s}.hints p{display:flex;align-items:center;gap:.5ru;font-size:max(13px,1ru)}.hints.gone{opacity:0;transform:translateX(-3ru);visibility:hidden;transition:opacity .8s,transform .8s,visibility 0s .8s}.hints .g,.rr[data-device=pad] .hints .k,.rr[data-device=touch] .hints{display:none}.rr[data-device=pad] .hints .g{display:inline}

/* ---------- banners ---------- */
.banner{display:grid;place-items:center;align-content:start;padding-top:24vh}.bin{position:relative;display:grid;place-items:center}.banner.out{animation:bye .32s ease-in forwards}@keyframes bye{to{transform:translateY(-6ru) scale(.8);opacity:0}}
.bpaper{padding:1.5ru 4ru;transform:rotate(-4deg);animation:slap .42s var(--spring) backwards}@keyframes slap{from{transform:rotate(9deg) scale(1.7);opacity:0}}.bpaper b{font:400 7.4ru/1 var(--cut);white-space:nowrap}
.b-safe .ink{display:block;color:#1d7034;padding:.7ru 1.6ru;border:.6ru solid;border-radius:1ru;-webkit-mask:${TILE.inkMask} center/20ru;mask:${TILE.inkMask} center/20ru;animation:thump2 .34s .16s cubic-bezier(.5,0,.9,.5) backwards}@keyframes thump2{from{transform:scale(2.2);opacity:0}}
.sp{--w:15ru;--h:8ru;position:absolute;left:50%;top:50%;width:4.6ru;height:4.6ru;margin:-2.3ru;transform:translate(calc(var(--x)*var(--w)),calc(var(--y)*var(--h))) rotate(var(--a));animation:burst .6s calc(.22s + var(--i)*20ms) var(--spring) backwards}@keyframes burst{from{transform:rotate(var(--a)) scale(0)}}
.b-win .sp{--w:18ru;--h:12ru}.b-win .rosette{height:19ru;margin-bottom:-6ru;animation:popin .6s var(--spring) backwards}.b-win .bpaper{color:var(--cream);animation-delay:.12s}
.b-over{padding-top:0}.b-over .bin{margin-top:23vh;animation:swing .9s var(--spring) backwards;transform-origin:50% -20ru}.b-over .bpaper{animation:none;transform:none;color:var(--cream)}.b-over .bpaper b{font-size:6ru}
.b-out .bin{position:absolute;inset:auto 0 0;height:100%;animation:none}.heap{position:absolute;left:0;right:0;bottom:0;height:11ru;background:${TILE.heap} 50% 0/auto 100% repeat-x;animation:rise .5s var(--spring) backwards}.b-out .heap{height:13ru}.b-out.out{animation:sink .4s ease-in forwards}@keyframes sink{to{transform:translateY(60%);opacity:0}}
.fall{position:absolute;bottom:9.4ru;font:400 9ru/1 var(--cut);color:var(--cream);letter-spacing:.015em;white-space:nowrap}.fall.edge,.fall.edge span{color:var(--ink)!important;text-shadow:.16ru .16ru 0 var(--ink),.3ru .34ru 0 var(--ink),.44ru .52ru 0 var(--ink),-.16ru -.12ru 0 var(--ink),.16ru -.12ru 0 var(--ink),-.16ru .16ru 0 var(--ink)}.fall span{display:inline-block;transform:rotate(calc((var(--i) - 4.5)*1.7deg)) translateY(calc((var(--i) - 4.5)*(var(--i) - 4.5)*.045ru));animation:tumble .62s calc(.1s + var(--i)*42ms) cubic-bezier(.4,0,.6,1.3) backwards}@keyframes tumble{from{transform:translateY(-70vh) rotate(-80deg)}}.fall span:nth-child(3n){color:var(--butter)}.fall span:nth-child(3n+2){color:var(--sprout)}

/* ---------- results ---------- */
.results{background:#a86f42 ${TILE.grain} 0 0/26ru;overflow:hidden;display:flex;flex-direction:column;align-items:center;padding:calc(var(--st) + 1.1ru) 1.4ru 0;pointer-events:auto;animation:wipe .42s var(--out)}.results.out{animation:lift .42s cubic-bezier(.6,0,.9,.4) forwards}.results .soil{position:absolute}
.rtop{display:flex;align-items:center;gap:2.4ru;margin-bottom:1.1ru}.rhead{padding:.65ru 2ru .7ru;color:var(--cream)}.rhead h2{font:400 2.5ru/1 var(--cut)}.rsum{display:flex;gap:1.6ru;font-size:max(14px,1.3ru);color:var(--cream)}.rsum span{white-space:nowrap;display:flex;align-items:center;gap:.5ru}.rsum b{font-size:1.7em;line-height:1}
.tray{--cols:8;display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:.55ru .8ru;width:min(76ru,100%);padding:.9ru 1.6ru 1.2ru}.traybg{background:var(--pine)}.n9 .tray{--cols:5;width:58ru}.n5 .tray{--cols:5;width:60ru}
.cell{position:relative;height:9.5ru;animation:pop2 .45s calc(.18s + var(--i)*24ms) var(--spring) backwards}@keyframes pop2{from{transform:scale(0)}}.n16 .cell,.n9 .cell{height:14.2ru}.n5 .cell{height:21ru}
.hole{position:absolute;inset:18% 0 1.9ru;background:var(--soil);border:.2ru solid var(--ink);border-radius:.8ru}.lip{position:absolute;left:.2ru;right:.2ru;bottom:2.1ru;height:12%;background:#54321f;border-radius:50% 60% .6ru .6ru/80% 60% .6ru .6ru}
.veg{position:absolute;left:0;right:0;top:0;bottom:2.4ru;z-index:1}.veg .pt{height:100%;margin:0 auto;max-width:100%}.lost .veg{z-index:4}.cell .lip{z-index:2}.lost .lip{z-index:0}
.nm{position:absolute;left:0;right:0;bottom:0;z-index:3;padding:.26ru .3ru .3ru;text-align:center;font:600 max(11px,.86ru)/1.15 var(--txt);background:var(--cream);border:.15ru solid var(--ink);border-radius:.25ru;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nm em{font:400 1.2em/1 var(--cut)}.cell.me .nm{background:var(--butter)}.cell.me .hole{box-shadow:0 0 0 .3ru var(--butter)}.cell.me:not(.lost) .hole{background:var(--mustard)}
.lost .nm{background:#b69a78;text-decoration:line-through;text-decoration-thickness:.12ru;transition:background .3s}.lost .hole{background:#3d2417}.kept .veg{animation:cheer .5s calc(var(--i)*14ms) var(--spring)}@keyframes cheer{40%{transform:translateY(-14%) rotate(4deg)}}
.results .heap{height:calc(7.2ru + var(--sb));z-index:5}.verdict{position:absolute!important;left:50%;bottom:calc(var(--sb) + 1.1ru);z-index:6;transform:translateX(-50%) rotate(-2deg);padding:.9ru 2.6ru 1ru}.verdict:empty{display:none}.verdict b{font:400 3ru/1 var(--cut);white-space:nowrap}.verdict.yes b{color:#1d7034}.verdict.no b{color:var(--jam)}.verdict:not(:empty){animation:verd .5s var(--spring)}@keyframes verd{from{transform:translateX(-50%) scale(0) rotate(12deg)}}

/* ---------- victory ---------- */
.vtop{position:absolute;left:50%;width:max-content;top:calc(var(--st) + 1ru);transform:translateX(-50%);display:grid;justify-items:center}.vtop .rosette{height:10ru;animation:popin .8s var(--spring) backwards}.vname{margin-top:-2.5ru;padding:.85ru 3.2ru .95ru;animation:slap .5s .2s var(--spring) backwards}.vname h2{font:400 3ru/1.04 var(--cut);text-align:center;white-space:nowrap}.vname span{color:var(--jam)}.won .vname{color:var(--cream)}
.vbtn{position:absolute;left:0;right:0;bottom:calc(var(--sb) + 2.6ru);display:flex;justify-content:center;gap:1.4ru}.vbtn .btn{min-width:16ru}
.big.tally dl{gap:1.3ru}
.slip{position:absolute!important;inset:auto!important;left:50%!important;bottom:calc(var(--sb) + .9ru)!important;width:max-content;max-width:88vw;transform:translateX(-50%);padding:.8ru 1.8ru;font-size:max(14px,1.15ru);isolation:isolate;animation:pop3 .4s var(--spring) backwards}@keyframes pop3{from{transform:translate(-50%,3ru) scale(.6)}}.slip.out{animation:fadeout .3s forwards}
.layer.screen>.out:not(.reveal):not(.results){animation:fadeout .2s forwards}

/* ---------- portrait phones and tablets ---------- */
@media (max-aspect-ratio:4/5){
.rr .ptag{top:calc(var(--st) - .3ru)}.mark{top:calc(var(--st) + 6.6ru);width:min(23.6ru,92vw)}.me.ptag{left:max(.7ru,var(--nl))}.tally{right:max(.7ru,var(--nr))}.ptag .lift{margin-top:0;padding:2.1ru 1ru .6ru}.ptag::before{height:3ru}.ptag::after{top:.75ru;transform:scale(.8)}.who b{font-size:1.4ru;max-width:9ru}.tally dl{gap:.9ru}.tally dd{font-size:1.45ru}
.bed{display:grid;grid-template-columns:repeat(4,5.6ru);gap:1.3ru .55ru;bottom:calc(1.3ru + var(--sb))}.rr .play{grid-column:1/-1;grid-row:1;width:20ru;height:7.6ru;justify-self:center;margin:0}.play b{font-size:5.6ru}.post{height:190%}.rr .stake{width:auto;height:8.4ru}.stk .ico{width:2.4ru;height:2.4ru}.stk b{font-size:max(11px,.98ru)}.rr[data-nav=keys] .stake:focus .lift::before{height:6.4ru}.soil.b{height:calc(4.6ru + var(--sb))}.soil.f{height:calc(4ru + var(--sb))}
.panel{left:0;right:0;top:auto;bottom:0;width:auto;transform:none;padding:.7ru .7ru calc(.8ru + var(--sb));animation-name:slideU}@keyframes slideU{from{transform:translateY(105%)}}.panel>.bk,.panel>.fc,.panel>.sh{bottom:-1ru}.tabs{padding:0 .4ru}.panel .page{padding:.8ru .8ru .5ru}.opts{display:flex;overflow:auto hidden;min-height:0;margin:0 -.4ru;padding:.45ru .5ru .4ru!important;touch-action:pan-x;scrollbar-width:none;gap:.5ru}.rr .opt{flex:0 0 5ru}.opt .pt{height:4.4ru}.hue,.field{margin-top:.1ru}.chips{height:2.6ru}.panel .row{margin-top:.6ru}.panel .row .btn{padding-block:.8ru}.field.wide{display:none}.field.tall{display:flex;position:absolute;left:50%;top:calc(var(--st) + 6ru);width:19ru;transform:translateX(-50%);padding:.5ru .7ru;background:var(--cream);border:.2ru solid var(--ink);box-shadow:.25ru .4ru 0 rgba(43,33,24,.34)}.field.tall>span{width:auto}.rr .tab{min-height:38px;padding:.5ru .2ru .75ru}
.shelf{grid-template-columns:repeat(auto-fill,minmax(10.4ru,1fr));align-content:start;gap:1.2ru 1.1ru;margin:0 calc(var(--sr)*-.5) 0 calc(var(--sl)*-.5)}.rack{padding-bottom:calc(var(--sb) + 5.8ru)}.about{width:92vw;padding:.7ru 1.6ru}
.board{padding:0 .8ru 1.1ru}.board>.page{padding:.7ru .8ru}.set{gap:.5ru;padding:0 .2ru}.furrow,.seg,.rr .peg,.set.field input{width:12.6ru}.rr .seg button{font-size:1.02ru}.furrow output{width:3.2ru;font-size:1.1ru}.board .back{left:-.1ru}
.board.wide{width:96vw}.board.wide>.page{padding:.6ru}.two{grid-template-columns:1fr;gap:.9ru;max-height:calc(100dvh - 12ru - var(--st) - var(--sb))}.steps{gap:.5ru}.steps li{padding:.35ru .7ru}.steps .pt{width:3.6ru}.steps b{font-size:1.2ru}.keys th,.keys td{padding-block:.26ru}.keys th{font-size:1.1ru}.note td{padding-bottom:.3ru}
.spot{grid-template-columns:1fr;grid-template-rows:auto auto auto;gap:0;align-content:center;padding:0}.rno{grid-column:1;grid-row:1;justify-self:center;display:flex;align-items:center;gap:.7ru;width:auto;padding:.7ru 1.6ru;margin-bottom:2.2ru}.rno b{font-size:2.6ru}.rno small{font-size:2ru}.deck{grid-column:1;grid-row:2;width:15ru;height:21ru}.rno.fin b{font-size:2.6ru;padding:0}.odds{grid-column:1;grid-row:3;justify-self:center;width:20ru;padding:2.3ru 1.2ru 1ru;margin-top:4.8ru}.odds p{white-space:nowrap;font-size:max(13px,1.05ru)}.seeds{grid-template-columns:repeat(12,1fr)}
.intro{padding:0 .6ru calc(var(--sb) + 2ru)}.ibox{gap:.9ru;padding:.7ru 2.2ru .8ru .7ru}.ipic{width:7.6ru;height:8.4ru}.ibox h2{font-size:2ru}.ibox p{font-size:max(13.5px,1ru)}.ibox em{font-size:1ru}
.count{padding-top:calc(var(--st) + 14vh)}
.clock{width:7.4ru}.clock b{font-size:1.7ru}.late .clock b{font-size:2.7ru}.tl{top:calc(var(--st) + .6ru);left:max(.6ru,var(--nl));gap:.5ru}.cnt{min-width:0;padding:.5ru 1.9ru .55ru .8ru}.cnt b{font-size:2.1ru}.cnt>span{font-size:1ru}.cnt i.of{font-size:max(12px,.85ru)}.rank{min-width:4.4ru;padding:.55ru .9ru}.rank b{font-size:1.6ru}.tr{top:calc(var(--st) + .6ru);right:max(.6ru,var(--nr));gap:3.4ru}.scores{width:12ru;padding:.6ru 1.25ru}.scores li{padding:.14ru .3ru;font-size:max(12px,.82ru)}
.gauge{width:8.6ru}.bc{bottom:calc(var(--sb) + 1ru)}.spec p{min-width:9ru}.spec p b{font-size:1.4ru;max-width:10.5ru}
.bpaper{padding:1ru 2.4ru}.bpaper b{font-size:4.6ru}.b-win .bpaper b{font-size:3.7ru}.b-over .bpaper b{font-size:3.6ru}.sp{--w:10ru;--h:6.4ru;width:3.4ru;height:3.4ru;margin:-1.7ru}.b-win .sp{--w:11ru;--h:9.4ru}.b-win .rosette{height:14ru;margin-bottom:-4ru}.fall{font-size:4.1ru;bottom:10ru}
.results{padding-inline:.6ru}.rtop{flex-direction:column;gap:.6ru;margin-bottom:.7ru}.rsum{font-size:max(13px,1.05ru);gap:1.2ru}.tray,.n9 .tray,.n5 .tray{--cols:5;width:100%;padding:.9ru .8ru 1ru;gap:.55ru .5ru}.n16 .tray{--cols:4}.n9 .tray,.n5 .tray{--cols:3}.cell{height:7ru}.n16 .cell{height:9ru}.n9 .cell,.n5 .cell{height:11ru}.hole{bottom:1.4ru}.lip{bottom:1.6ru}.veg{bottom:1.8ru}.nm{font-size:max(9.5px,.68ru);padding:.16ru .15ru .2ru}.verdict b{font-size:2.2ru}.results .heap{height:calc(7ru + var(--sb))}
.vtop{width:96vw}.vname h2{text-wrap:balance}.vtop .rosette{height:10ru}.vname{padding:.9ru 2ru 1ru}.vname h2{font-size:2.1ru;white-space:normal;text-wrap:balance}.vbtn{flex-direction:column;align-items:center;gap:.7ru;bottom:calc(var(--sb) + 1.4ru)}.big.tally{position:absolute;top:auto;bottom:calc(var(--sb) + 11.6ru);right:50%;margin-right:-9.6ru;width:19.2ru;animation:none}.big.tally dl{justify-content:space-around}.big.tally::before{display:none}.btn.big{padding:1ru 1.8ru}
}
`;
/**
 * Phones on their side: thumbs at both bottom corners and very little height. A 390 px tall iPhone has 331 left under Safari's bar, an
 * Android phone often about 280. Panels go wide instead of tall, so that nothing important ends up below the edge.
 */
const LOW = `@media (max-height:480px) and (min-aspect-ratio:4/5){
.rr{--e:clamp(5.6px,2.222vh,11px)}.veil{place-items:safe center;overflow:hidden auto;touch-action:pan-y;scrollbar-width:none}.rr .stake{width:max(58px,7.6ru)}.stk b{font-size:max(10.5px,1.32ru)}.play small{font-size:max(10.5px,1.05ru);padding-inline:1.1ru}.bed{gap:1ru}.cell .nm{font-size:max(10px,.86ru)}.tab{font-size:max(13px,1.35ru)!important}.opts{min-height:0;gap:.3ru .5ru}.opt .pt{height:5.4ru}.hue,.field{margin-top:.2ru}.rr input[type=text]{height:max(24px,2.9ru)}.row{margin-top:.5ru}.rr .tab{min-height:0;padding:.6ru .2ru .8ru}.round{width:42px;height:42px}.trow{gap:12px}
.panel{padding:.5ru .9ru .6ru;width:max(270px,35ru)}.panel .page{padding:.6ru .9ru .4ru}
.set{min-height:34px}.furrow,.rr .peg{height:32px;min-height:32px}.rr .seg button{min-height:30px;font-size:max(11px,1.2ru)}.board>.head{margin-bottom:.4ru}.board>.page{padding:.4ru 1.5ru}.board{padding-bottom:.9ru}
.sett{width:min(88ru,95vw)}.sett>.page{display:grid;grid-template-columns:1fr 1fr;column-gap:2.6ru}.sett .set{min-height:38px}.sett .cover small{display:none}.sett :is(.furrow,.seg,.field input),.rr .sett .peg{width:max(128px,18ru)}.sett .cover .seg{width:max(172px,24ru)}
.board.wide .two{max-height:calc(100vh - 92px)}.steps{align-content:start;gap:.6ru}.steps li{padding:.4ru .8ru}.steps .pt{width:4.4ru}.steps p{font-size:12px;line-height:1.2}.keys{align-self:start}.tk td{font-size:12px;line-height:1.2}.tk :is(th,td){padding-block:.45ru!important}
.board.slim{width:max(220px,23ru)}.stack{gap:.7ru}.quiz .row{flex-direction:row}.quiz .pt{height:6ru}
.gatep{width:max(64ru,min(470px,74vw));padding:.8ru 1.2ru 1ru}.gatep>.wire{margin-bottom:.5ru}.gatep>.cover{display:none}.ways{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr);gap:.7ru 1.2ru;align-items:center}.ways>.oops.top{grid-column:1/-1;margin:0}.ways .pair{grid-column:1;grid-row:2;align-self:stretch;align-content:stretch}.rr .way{display:grid;align-content:center;padding:.7ru .8ru .8ru}.way b{font-size:2.1ru}.way.busy b{font-size:1.7ru}.ways .join{grid-column:2;grid-row:2;margin:0;padding:.8ru 1ru .9ru}.jh{display:block;margin-bottom:.5ru}.jh small{display:block;margin-top:.3ru;text-align:left;font-size:11px}.lts{gap:.3ru}.lt{width:3ru;height:3.8ru}.lt b{font-size:2.6ru}.jr{gap:.6ru}.jr .btn{padding:1.1ru 1ru}.ways .botr{grid-column:1;grid-row:3;margin:0}.botr small{font-size:10.5px}.ways .nmf{grid-column:2;grid-row:3;margin:0;gap:.8ru}.ways .nmf input{width:0}.panel .fail{padding:.8ru 1.6ru 1ru}.fail .wilt{width:6ru}.fail .btn{margin-top:.7ru}
.gard{--soilh:2.2ru;grid-template-columns:auto auto minmax(0,1fr) max(204px,27ru) 40px;gap:.7ru 1.2ru;padding-top:calc(var(--st) + .8ru);padding-bottom:calc(var(--sb) + .9ru)}.gard .round{width:38px;height:38px}.gard>.cover,.gard .pk-foot i,.seedbox .pk-foot i{display:none}.gard .sign{padding-block:.55ru}.wire .leaf{width:2.2ru;height:2.2ru}.seat .nm{font-size:max(10px,.92ru)}.stt{font-size:max(9.5px,.78ru)}
.gcode{display:grid;grid-template-columns:1fr auto;align-items:center;gap:0 1ru;padding:.75ru 1.1ru .8ru}.gcode h3{display:none}.gcode .lts{gap:.35ru;justify-content:flex-start}.gcode .lt{width:3.1ru;height:3.7ru}.gcode .lt b{font-size:2.6ru}.gcode .row{margin:0;gap:.4ru}.gcode .row .btn{display:grid;place-items:center;min-height:36px;padding:0 1.2ru}.gcode .row .btn span{font-size:max(12.5px,1.2ru)}.rr .lid{inset:-.1ru 0;font-size:11px;gap:.4ru;padding:0 .5ru;text-align:left}.lid .ico{width:1.8ru;height:1.8ru}.fuse{margin:.3ru 0 -.3ru}
.gard .next{grid-template-columns:6ru 1fr;gap:1ru;padding:.7ru 1ru .8ru .8ru}.nx{gap:.4ru .8ru;grid-template-columns:1fr auto;align-items:center}.nx h3{font-size:1.35ru}.nx .btn{display:grid;place-items:center;min-height:34px;padding:0 1.2ru}.nx .btn span{font-size:max(12.5px,1.1ru)}.rr .nx .seg button{min-height:34px}.nx .fl{grid-column:1/-1;font-size:11.5px}.nx .botg{grid-column:1;gap:.8ru}.rr .botg .peg{min-width:7.4ru}.nx.crowd .seg{grid-column:2;width:100%}.nx.crowd .fl{display:none}.gard:not(.hosting) .nx.crowd .fl{display:block}
.gate{min-height:0;padding-bottom:1.5ru}.rr .start{height:5.4ru}.start b{font-size:2.8ru}.start small{bottom:-.9ru;font-size:11px}.hold{padding:.7ru 1.2ru .8ru}.hold b{font-size:1.6ru}.hold small{margin-top:.2ru;font-size:11.5px}.hold .hopb{margin-top:.4ru;padding:.6ru 1ru}.hold .hopb span{font-size:12px}.tomato{width:5.4ru}.tomato b{font-size:1.75ru}
}
`;
/** last, so it beats every other rule */
const CALM = `@media (prefers-reduced-motion:reduce){.rr *,.rr *::before,.rr *::after{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}
`;
/** Browsers count vh from a window with their own bars folded away. --vh comes from what is really in sight, see viewport.ts. */
const shown = (css: string) => css.replace(/(\d*\.?\d+)d?vh\b/g, (_, n) => `calc(var(--vh,1vh)*${n})`);
let done = false;
export function injectStyle() {
  if (done) return; done = true; const s = document.createElement('style');
  s.textContent = `.rr{${Object.entries(PAL).map(([k, v]) => `--${k}:${v}`).join(';')}}` + shown(ru(CSS + ONLINE_CSS + LOW + CALM)); document.head.append(s);
}
