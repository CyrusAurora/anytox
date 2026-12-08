export const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{color-scheme:light dark;-webkit-text-size-adjust:100%;height:100%}
html[data-mode=light]{color-scheme:light}
html[data-mode=dark]{color-scheme:dark}
body{
  margin:0;
  min-height:100%;
  background:var(--ax-bg);
  color:var(--ax-text);
  font-family:var(--ax-font-body);
  font-size:17px;
  line-height:1.6;
}
:lang(zh){line-height:1.7}
@media (max-width:480px){body{font-size:16px}}
h1,h2,h3,h4{font-family:var(--ax-font-head);font-weight:var(--ax-head-weight);letter-spacing:var(--ax-head-tracking);line-height:1.25;margin:0}
p{margin:0 0 1em}
ul,ol{margin:0 0 1em;padding-left:1.4em;list-style:none}
li{margin:.35rem 0}
ul>li{position:relative}
ul>li::before{content:"";position:absolute;left:-1em;top:.62em;width:6px;height:6px;border-radius:50%;background:var(--ax-accent)}
ol{counter-reset:ax-li}
ol>li{counter-increment:ax-li;position:relative}
ol>li::before{content:counter(ax-li) ".";position:absolute;left:-1.6em;top:0;color:var(--ax-muted);font-variant-numeric:tabular-nums}
.ax-sublist{margin:.35rem 0 0;padding-left:1.2em}
a{color:var(--ax-accent)}
img,svg,video{max-width:100%;height:auto}
figure{margin:0}
figcaption{color:var(--ax-muted);font-size:.85rem;margin-top:.5rem;text-align:center}
table{border-collapse:collapse;width:100%}
hr{border:none;border-top:1px solid var(--ax-line);margin:2.5rem 0}
[data-theme=studio] hr{border-top-width:2px}
:focus-visible{outline:2px solid var(--ax-accent);outline-offset:2px}
[hidden]{display:none!important}

[data-view=page] .ax-doc{max-width:760px;margin:0 auto;padding:clamp(20px,5vw,64px)}
[data-view=page] .ax-title{margin:0 0 4rem;padding-bottom:2rem;border-bottom:1px solid var(--ax-line)}
[data-theme=studio][data-view=page] .ax-title{border-bottom:none;padding-bottom:0}
[data-theme=studio][data-view=page] .ax-title::before{content:"";display:block;width:64px;height:10px;background:var(--ax-accent);margin-bottom:1.5rem}
[data-view=page] .ax-title h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.15;margin:0 0 .5rem}
[data-view=page] .ax-title .ax-subtitle{color:var(--ax-muted);font-size:1.2rem;max-width:36em;margin:0 0 .75rem}
[data-view=page] .ax-title .ax-meta{color:var(--ax-muted);font-size:.85rem;margin:0}
[data-view=page] .ax-section{margin:0 0 4.5rem}
[data-view=page] .ax-section:last-child{margin-bottom:0}
.ax-section > h2{font-size:1.6rem;margin:0 0 1.25rem}
[data-theme=paper] .ax-section > h2::before{content:"";display:block;width:40px;height:2px;background:var(--ax-accent);margin-bottom:.75rem}
[data-theme=ink] .ax-doc{counter-reset:ax-section}
[data-theme=ink] .ax-section{counter-increment:ax-section}
[data-theme=ink] .ax-section > h2::before{content:counter(ax-section,decimal-leading-zero);display:block;font-family:var(--ax-font-mono);font-size:.8rem;font-weight:400;letter-spacing:.08em;color:var(--ax-muted);margin-bottom:.5rem}
[data-theme=studio] .ax-section > h2{border-top:2px solid var(--ax-text);padding-top:.75rem}
[data-theme=mono][data-view=page] .ax-doc{counter-reset:ax-section}
[data-theme=mono][data-view=page] .ax-section{counter-increment:ax-section}
[data-theme=mono][data-view=page] .ax-section > h2{border-top:1px solid var(--ax-line);padding-top:.75rem}
[data-theme=mono][data-view=page] .ax-section > h2::before{content:counter(ax-section,decimal-leading-zero);display:block;font-family:var(--ax-font-mono);font-size:.75rem;font-weight:400;letter-spacing:.12em;color:var(--ax-muted);margin-bottom:.35rem}
[data-theme=mono] a{color:var(--ax-accent-2)}
[data-theme=mono] :focus-visible{outline-color:var(--ax-accent-2)}
.ax-section h3{font-size:1.15rem;margin:1.5rem 0 .5rem}
.ax-section h4{font-size:1rem;margin:1.25rem 0 .5rem}

[data-view=page] .ax-l-hero{text-align:center;padding:3rem 0}
[data-view=page] .ax-l-hero h1,[data-view=page] .ax-l-hero h2{font-size:clamp(2.25rem,6vw,3.75rem)}

.ax-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:1rem 2rem;margin:0 0 1.25rem}
[data-view=page] .ax-l-grid .ax-stats{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.ax-stat{display:flex;flex-direction:column;gap:.25rem}
.ax-stat .ax-stat-label{font-size:.8rem;color:var(--ax-muted)}
.ax-stat .ax-stat-label.ax-latin{text-transform:uppercase;letter-spacing:.04em}
.ax-stat .ax-stat-value{font-size:2.25rem;font-family:var(--ax-font-head);font-weight:var(--ax-head-weight);font-variant-numeric:tabular-nums;line-height:1.1}
.ax-stat .ax-stat-value.ax-stat-up{color:var(--ax-accent)}
.ax-stat .ax-stat-value.ax-stat-down{color:var(--ax-muted)}
[data-theme=sage] .ax-stat{background:color-mix(in srgb,var(--ax-accent) 8%,var(--ax-surface));border-radius:var(--ax-radius);padding:.8rem 1rem}

.ax-table-wrap{display:block;width:100%;overflow-x:auto;max-width:100%;margin:0 0 1.25rem}
.ax-table-wrap table{width:100%;margin:0}
.ax-table-wrap th,.ax-table-wrap td{padding:.55rem .75rem;border-bottom:1px solid color-mix(in srgb,var(--ax-line) 60%,transparent);text-align:left;font-size:.92rem;vertical-align:top}
.ax-table-wrap thead th{font-size:.8rem;font-weight:600;color:var(--ax-muted);border-bottom:1px solid var(--ax-line)}
.ax-table-wrap td.num,.ax-table-wrap th.num{text-align:right;font-variant-numeric:tabular-nums}
.ax-table-wrap .ax-rest{display:none}
.ax-table-wrap:has(.ax-more[open]) .ax-rest{display:table-row}
.ax-more{margin-top:.5rem}
.ax-more summary{display:inline-block;padding:.35rem .85rem;border:1px solid var(--ax-line);border-radius:var(--ax-radius);background:var(--ax-surface);color:var(--ax-muted);font-size:.85rem;cursor:pointer}
.ax-more summary:hover{color:var(--ax-text)}
.ax-more summary::-webkit-details-marker{display:none}

pre{font-family:var(--ax-font-mono);font-size:.86rem;line-height:1.6;background:var(--ax-surface);border:1px solid var(--ax-line);border-radius:var(--ax-radius);padding:1rem 1.25rem;overflow-x:auto;margin:0 0 1.25rem}
:not(pre)>code{font-family:var(--ax-font-mono);font-size:.9em;background:var(--ax-surface);padding:.1em .4em;border-radius:calc(var(--ax-radius) / 2)}

blockquote{margin:0 0 1.25rem;padding-left:1.25rem;border-left:3px solid var(--ax-accent);color:var(--ax-muted);font-size:1.1em}
[data-theme=paper] blockquote{font-family:var(--ax-font-head)}
blockquote p:last-child{margin-bottom:0}
.ax-cite{color:var(--ax-muted);font-size:.85rem;margin-top:.5rem}

.ax-callout{--ax-tone:var(--ax-accent);margin:0 0 1.25rem;padding:1rem 1.25rem;border-radius:var(--ax-radius);background:color-mix(in srgb,var(--ax-tone) 8%,var(--ax-surface))}
.ax-callout[data-tone=info]{--ax-tone:#0b6bcb}
.ax-callout[data-tone=tip]{--ax-tone:#0f8a5f}
.ax-callout[data-tone=warn]{--ax-tone:#b45309}
.ax-callout-label{display:block;color:var(--ax-tone);font-size:.78rem;font-weight:600;margin-bottom:.35rem}
.ax-callout p:last-child{margin-bottom:0}
[data-theme=sage] .ax-callout{background:color-mix(in srgb,var(--ax-accent) 8%,var(--ax-surface))}

figure img{border-radius:var(--ax-radius)}
.ax-chart{width:100%}
.ax-chart svg{display:block;width:100%;height:auto}
.ax-diagram-wrap{display:block;width:100%;max-width:100%;container-type:inline-size;margin:0 0 1.25rem}
.ax-diagram{display:block;width:100%;max-width:var(--ax-diagram-width,100%);height:auto}
@container (max-width:559.98px){.ax-diagram-lr{display:none}}
@container (min-width:560px){.ax-diagram-td{display:none}}

.ax-split-visual{margin-top:1.25rem}

@media (min-width:960px){
  [data-view=page] .ax-l-split{
    display:grid;
    grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);
    column-gap:3rem;
    align-items:start;
    width:min(1120px,calc(100vw - 48px));
    margin-inline-start:50%;
    transform:translateX(-50%);
  }
  [data-view=page] .ax-l-split > h2{grid-column:1 / -1}
  [data-view=page] .ax-l-split > .ax-split-text{grid-column:1;min-width:0}
  [data-view=page] .ax-l-split > .ax-split-visual{grid-column:2;min-width:0;margin-top:0;align-self:start}
}

@media (max-width:480px){
  [data-view=page] .ax-doc{padding:20px}
  [data-view=page] .ax-title h1{font-size:2rem}
  .ax-stat .ax-stat-value{font-size:1.75rem}
  .ax-doc{overflow-wrap:anywhere}
  .ax-table-wrap{max-width:100%}
}

[data-view=deck]{overflow:hidden}
[data-view=deck] body{overflow:hidden;height:100%;background:color-mix(in srgb,var(--ax-bg) 92%,var(--ax-text))}
[data-view=deck] .ax-doc{position:fixed;inset:0;max-width:none;margin:0;padding:0}
[data-view=deck] .ax-title,
[data-view=deck] .ax-section{
  display:none;
  position:absolute;
  top:50%;
  left:50%;
  width:1280px;
  height:720px;
  padding:64px 80px;
  margin:0;
  overflow:hidden;
  box-sizing:border-box;
  background:var(--ax-bg);
  transform:translate(-50%,-50%) scale(var(--ax-scale,1));
  transform-origin:center center;
}
[data-view=deck][data-ax-letterbox=true] .ax-title,
[data-view=deck][data-ax-letterbox=true] .ax-section{box-shadow:0 18px 60px rgb(0 0 0 / .25)}
[data-view=deck] .ax-title.is-current{display:flex;flex-direction:column}
[data-view=deck] .ax-section.is-current{display:flex;flex-direction:column}
[data-view=deck] .ax-slide-inner{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:0;transform:scale(var(--ax-fit,1));transform-origin:top center}
[data-view=deck] .ax-title .ax-slide-inner{align-items:flex-start;justify-content:center;text-align:left}
[data-view=deck] .ax-section .ax-slide-inner{justify-content:flex-start}
[data-view=deck] .ax-title,[data-view=deck] .ax-section{opacity:0;transition:opacity .2s ease}
[data-view=deck] .ax-title.is-current,[data-view=deck] .ax-section.is-current{opacity:1}
[data-view=deck] .ax-title.is-next,[data-view=deck] .ax-title.is-prev{display:flex;flex-direction:column;opacity:0;pointer-events:none}
[data-view=deck] .ax-section.is-next,[data-view=deck] .ax-section.is-prev{display:flex;flex-direction:column;opacity:0;pointer-events:none}
[data-view=deck] .ax-title h1{font-size:4.5rem;margin:0 0 .75rem}
[data-view=deck] .ax-title .ax-subtitle{font-size:1.8rem;color:var(--ax-muted);margin:0 0 .75rem}
[data-view=deck] .ax-title .ax-meta{font-size:1.1rem;color:var(--ax-muted);margin:0}
.ax-lede{display:none}
[data-view=deck] .ax-lede{display:block;font-size:1.5rem;color:var(--ax-muted);margin:0 0 .75rem;max-width:52ch}
[data-view=deck] .ax-section > h2,
[data-view=deck] .ax-section .ax-slide-inner > h2{font-size:3rem;margin:0 0 28px;border-top:none;padding-top:0}
[data-view=deck] .ax-section p{font-size:1.55rem;line-height:1.5}
[data-view=deck] .ax-section li{font-size:1.45rem}
[data-view=deck] .ax-stat .ax-stat-value{font-size:4rem}
[data-view=deck] .ax-stat .ax-stat-label{font-size:1rem}
[data-view=deck] .ax-table-wrap[data-charted]{display:none}
[data-view=deck] .ax-table-wrap th,[data-view=deck] .ax-table-wrap td{font-size:1.15rem}
[data-view=deck] .ax-section blockquote,[data-view=deck] .ax-section blockquote p,[data-view=deck] .ax-section .ax-callout p{font-size:1.4rem}
[data-view=deck] pre{font-size:1.05rem}
[data-view=deck] .ax-table-wrap,[data-view=deck] .ax-diagram-wrap,[data-view=deck] .ax-img{flex:1 1 auto;min-height:0}
[data-view=deck] .ax-chart{flex:none;min-height:0}
[data-view=deck] .ax-table-wrap,[data-view=deck] .ax-chart,[data-view=deck] .ax-diagram-wrap,[data-view=deck] .ax-img{overflow:hidden}
[data-view=deck] .ax-diagram-wrap{display:flex;margin:0}
[data-view=deck] .ax-diagram{flex:1 1 auto;width:100%;height:100%;max-width:none;max-height:100%;min-width:0;min-height:0}
[data-view=deck] .ax-diagram-td{display:none}
[data-view=deck] .ax-img img{max-height:100%}
[data-view=deck] .ax-table-wrap tbody tr:nth-child(n+7){display:none}
[data-view=deck] .ax-has-chart-table .ax-table-wrap tbody tr:nth-child(n+5){display:none}
[data-view=deck] .ax-table-wrap .ax-rest,
[data-view=deck] .ax-table-wrap:has(.ax-more[open]) .ax-rest{display:none}
[data-view=deck] .ax-more{display:none}
.ax-deck-more{display:none}
[data-view=deck] .ax-deck-more{display:block;margin:.5rem 0 0;color:var(--ax-muted);font-size:1rem}
[data-view=deck] .ax-counter{position:fixed;right:16px;bottom:12px;z-index:40;color:var(--ax-muted);font-size:.85rem;font-variant-numeric:tabular-nums}

[data-theme=paper][data-view=deck] .ax-slide-inner::before{content:"";position:absolute;left:0;top:0;width:48px;height:3px;background:var(--ax-accent)}
[data-theme=studio][data-view=deck] .ax-title::before,
[data-theme=studio][data-view=deck] .ax-section::before{content:"";position:absolute;left:0;top:0;bottom:0;width:12px;background:var(--ax-accent);z-index:1}
[data-theme=ink][data-view=deck] .ax-title,
[data-theme=ink][data-view=deck] .ax-section{
  background-image:radial-gradient(70% 80% at 100% 0%,color-mix(in srgb,var(--ax-accent) 24%,transparent),transparent 70%);
}
[data-theme=ink][data-view=deck] .ax-title .ax-slide-inner{align-items:center;text-align:center}
[data-theme=dusk][data-view=deck] .ax-title{background-image:radial-gradient(70% 80% at 0% 0%,color-mix(in srgb,var(--ax-accent) 14%,transparent),transparent 70%)}

@media (max-width:699px) and (orientation:portrait){
  [data-view=deck] .ax-title,
  [data-view=deck] .ax-section{
    top:0;
    left:0;
    width:100vw;
    height:100vh;
    height:100svh;
    padding:calc(24px + env(safe-area-inset-top)) calc(20px + env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) calc(20px + env(safe-area-inset-left));
    overflow-x:hidden;
    overflow-y:auto;
    overscroll-behavior:contain;
    -webkit-overflow-scrolling:touch;
    transform:none;
  }
  [data-view=deck] .ax-slide-inner{
    flex:none;
    height:auto;
    min-height:100%;
    transform:none;
  }
  [data-view=deck] .ax-title h1{font-size:2rem;line-height:1.15;margin:0 0 .5rem}
  [data-view=deck] .ax-title .ax-subtitle{font-size:1.2rem}
  [data-view=deck] .ax-title .ax-meta{font-size:.85rem}
  [data-view=deck] .ax-lede{font-size:1.2rem}
  [data-view=deck] .ax-section > h2,
  [data-view=deck] .ax-section .ax-slide-inner > h2{font-size:1.6rem;margin:0 0 1.25rem}
  [data-view=deck] .ax-section p{font-size:1rem;line-height:1.6}
  [data-view=deck] .ax-section li{font-size:1rem}
  [data-view=deck] .ax-stat .ax-stat-value{font-size:1.75rem}
  [data-view=deck] .ax-stat .ax-stat-label{font-size:.8rem}
  [data-view=deck] .ax-table-wrap th,
  [data-view=deck] .ax-table-wrap td{font-size:.92rem}
  [data-view=deck] .ax-section blockquote,
  [data-view=deck] .ax-section blockquote p,
  [data-view=deck] .ax-section .ax-callout p{font-size:1.1rem}
  [data-view=deck] pre{font-size:.86rem}
  [data-view=deck] .ax-table-wrap,
  [data-view=deck] .ax-chart,
  [data-view=deck] .ax-diagram-wrap,
  [data-view=deck] .ax-img{flex:none;min-height:0}
  [data-view=deck] .ax-table-wrap{overflow-x:auto;overflow-y:visible}
  [data-view=deck] .ax-chart,
  [data-view=deck] .ax-diagram-wrap,
  [data-view=deck] .ax-img{overflow:visible}
  [data-view=deck] .ax-table-wrap tbody tr{display:table-row}
  [data-view=deck] .ax-diagram-wrap{display:block;margin:0 0 1.25rem}
  [data-view=deck] .ax-diagram{flex:none;width:100%;height:auto;max-width:100%;max-height:none}
  [data-view=deck] .ax-diagram-lr{display:none}
  [data-view=deck] .ax-diagram-td{display:block}
  [data-view=deck] .ax-img img{max-height:none}
  [data-view=deck] .ax-counter{
    top:max(12px,env(safe-area-inset-top));
    right:max(16px,env(safe-area-inset-right));
    bottom:auto;
  }
}

@page{size:A4;margin:0}
@page ax-deck{size:1280px 720px;margin:0}
@media print{
  html,body{
    background:var(--ax-bg);
    -webkit-print-color-adjust:exact;
    print-color-adjust:exact;
  }
  .ax-toolbar,.ax-section-tools,.ax-toast,.ax-counter,.ax-menu,.ax-notes-panel{display:none!important}
  figure,.ax-chart,.ax-diagram,.ax-stats,.ax-stat,.ax-callout,pre,blockquote{
    break-inside:avoid;
    page-break-inside:avoid;
  }
  table{break-inside:auto;page-break-inside:auto}
  thead{display:table-header-group}
  tr{break-inside:avoid;page-break-inside:avoid}
  html:not([data-print=deck]) .ax-table-wrap{overflow:visible;break-inside:auto;page-break-inside:auto}

  html:not([data-print=deck]) .ax-doc{
    max-width:none!important;
    width:auto!important;
    margin:0!important;
    padding:16mm!important;
    background:var(--ax-bg);
  }
  html:not([data-print=deck]) .ax-l-split{
    display:block!important;
    width:auto!important;
    margin:0!important;
    transform:none!important;
  }

  html[data-print=deck]{background:#fff!important}
  html[data-print=deck] body,
  html[data-print=deck] .ax-doc{
    position:static!important;
    overflow:visible!important;
    height:auto!important;
    min-height:0!important;
    background:transparent!important;
    background-image:none!important;
  }
  html[data-print=deck] .ax-title:not(.ax-slide),
  html[data-print=deck] .ax-section:not(.ax-slide){display:none!important}
  html[data-print=deck] .ax-slide{
    display:block!important;
    position:relative!important;
    top:auto!important;
    left:auto!important;
    right:auto!important;
    bottom:auto!important;
    width:1280px!important;
    height:720px!important;
    padding:64px 80px!important;
    margin:0!important;
    opacity:1!important;
    transform:none!important;
    overflow:hidden!important;
    box-shadow:none!important;
    break-inside:avoid;
    break-after:page;
    page-break-after:always;
    page:ax-deck;
  }
  html[data-print=deck] .ax-slide:last-child{
    break-after:auto;
    page-break-after:auto;
  }
  html[data-print=deck] .ax-slide-inner{height:100%;min-height:0}
  html[data-print=deck] .ax-title .ax-slide-inner{align-items:flex-start;justify-content:center;text-align:left}
  html[data-print=deck] .ax-section .ax-slide-inner{justify-content:flex-start}
  html[data-print=deck] .ax-slide.is-next,
  html[data-print=deck] .ax-slide.is-prev{display:block!important;opacity:1!important}
  [data-view=deck] .ax-table-wrap[data-charted]{display:block!important}
  html[data-print=deck] .ax-table-wrap[data-charted]{display:none!important}
  html:not([data-print=deck]) [data-view=deck] .ax-table-wrap tbody tr{display:table-row!important}
  html:not([data-print=deck]) .ax-table-wrap .ax-rest{display:table-row!important}
  .ax-more,.ax-deck-more{display:none!important}
  html:not([data-print=deck]) a[href*="://"]::after{content:" (" attr(href) ")";font-size:.8em;word-break:break-all}
}

html[data-export] .ax-toolbar,
html[data-export] .ax-counter,
html[data-export] .ax-toast,
html[data-export] .ax-section-tools,
html[data-export] .ax-notes-panel,
html[data-export] .ax-menu{display:none!important}

.ax-toolbar{
  position:fixed;
  top:12px;
  right:12px;
  z-index:60;
  display:flex;
  align-items:center;
  gap:8px;
  padding:6px;
  background:var(--ax-surface);
  border:1px solid var(--ax-line);
  border-radius:999px;
  box-shadow:0 8px 28px rgb(0 0 0 / .18);
  transition:opacity .2s ease;
}
.ax-toolbar.is-idle{opacity:.2}
.ax-toolbar.is-idle:hover,.ax-toolbar.is-idle:focus-within{opacity:1}
.ax-toolbar.is-deck-idle,.ax-toolbar.is-deck-idle:hover,.ax-toolbar.is-deck-idle:focus-within{opacity:0;pointer-events:none}
.ax-toolbar-main{display:flex;align-items:center;gap:8px}
.ax-toolbar .ax-toolbar-more{display:none}
.ax-toolbar .ax-toolbar-more .ax-label{display:none}
.ax-toolbar button,.ax-toolbar-link{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:6px;
  height:36px;
  min-width:36px;
  padding:0 10px;
  font:inherit;
  font-size:.85rem;
  color:var(--ax-text);
  background:transparent;
  border:1px solid transparent;
  border-radius:999px;
  cursor:pointer;
}
.ax-toolbar button:hover,.ax-toolbar-link:hover{background:color-mix(in srgb,var(--ax-text) 10%,transparent)}
.ax-toolbar button[aria-pressed=true]{background:var(--ax-accent);color:var(--ax-accent-text)}
.ax-toolbar-link{text-decoration:none}
.ax-toolbar .ax-icon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:0 0 auto}
.ax-toolbar .ax-icon svg{width:20px;height:20px}
.ax-menu-wrap{position:relative;display:flex}
.ax-menu{
  position:absolute;
  top:calc(100% + 8px);
  right:0;
  z-index:61;
  display:flex;
  flex-direction:column;
  gap:2px;
  min-width:172px;
  padding:6px;
  background:var(--ax-surface);
  border:1px solid var(--ax-line);
  border-radius:var(--ax-radius);
  box-shadow:0 8px 28px rgb(0 0 0 / .18);
}
.ax-menu button{
  width:100%;
  height:32px;
  justify-content:flex-start;
  padding:0 10px;
  border-radius:var(--ax-radius);
  font-size:.85rem;
}
.ax-menu button[aria-checked=true]{background:color-mix(in srgb,var(--ax-accent) 14%,transparent)}
.ax-menu button[aria-checked=true]::after{content:"✓";margin-left:auto;font-size:.85em}
.ax-menu-sep{height:1px;background:var(--ax-line);margin:4px 6px}
.ax-theme-swatches{display:grid;grid-template-columns:repeat(3,minmax(44px,56px));gap:2px;justify-content:center;padding:2px 0 6px}
.ax-toolbar .ax-swatch{display:flex;flex-direction:column;align-items:center;gap:4px;width:auto;height:auto;min-width:44px;min-height:44px;padding:4px 2px;border:0;background:transparent;border-radius:var(--ax-radius)}
.ax-toolbar .ax-swatch:hover{background:color-mix(in srgb,var(--ax-text) 10%,transparent)}
.ax-toolbar .ax-swatch[aria-pressed=true]{background:color-mix(in srgb,var(--ax-accent) 12%,transparent);color:inherit}
.ax-swatch-circle{--sw-bg:var(--sw-bg-light);--sw-accent:var(--sw-accent-light);position:relative;display:block;width:24px;height:24px;border-radius:50%;background:var(--sw-bg);border:1px solid var(--ax-line);box-shadow:0 0 0 1px color-mix(in srgb,var(--ax-text) 12%,transparent)}
.ax-swatch-circle::after{content:"";position:absolute;right:2px;bottom:2px;width:8px;height:8px;border-radius:50%;background:var(--sw-accent);box-shadow:0 0 0 1px var(--sw-bg)}
.ax-swatch-name{font-size:12px;line-height:1.2;color:var(--ax-muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ax-toolbar .ax-swatch[aria-pressed=true] .ax-swatch-name{color:var(--ax-text)}
.ax-toolbar .ax-swatch[aria-pressed=true] .ax-swatch-circle{box-shadow:0 0 0 2px var(--ax-surface),0 0 0 3px var(--ax-accent)}
@media (prefers-color-scheme:dark){html:not([data-mode=light]) .ax-swatch-circle{--sw-bg:var(--sw-bg-dark);--sw-accent:var(--sw-accent-dark)}}
html[data-mode=dark] .ax-swatch-circle{--sw-bg:var(--sw-bg-dark);--sw-accent:var(--sw-accent-dark)}
@media (min-width:640px){
  .ax-toolbar .ax-toolbar-more{display:none}
}
@media (max-width:639px){
  .ax-toolbar{
    top:auto;
    left:auto;
    right:max(16px,env(safe-area-inset-right));
    bottom:max(16px,env(safe-area-inset-bottom));
    display:flex;
    gap:0;
    padding:0;
    background:transparent;
    border:0;
    border-radius:0;
    box-shadow:none;
  }
  .ax-toolbar .ax-toolbar-main{display:none}
  .ax-toolbar .ax-toolbar-more{
    display:inline-flex;
    position:fixed;
    right:max(16px,env(safe-area-inset-right));
    bottom:max(16px,env(safe-area-inset-bottom));
    z-index:60;
    width:48px;
    height:48px;
    min-width:48px;
    padding:0;
    background:var(--ax-surface);
    border:1px solid var(--ax-line);
    border-radius:50%;
    box-shadow:0 6px 20px rgb(0 0 0 / .18);
  }
  .ax-toolbar .ax-toolbar-more .ax-icon,
  .ax-toolbar .ax-toolbar-more .ax-icon svg{width:22px;height:22px}
  .ax-toolbar:not(.is-open) .ax-label{display:none}
  .ax-toolbar.is-open{
    top:auto;
    left:0;
    right:0;
    bottom:0;
    width:auto;
    max-height:calc(100vh - 16px);
    overflow:auto;
    flex-direction:column;
    align-items:stretch;
    gap:4px;
    padding:8px 12px max(16px,env(safe-area-inset-bottom));
    background:var(--ax-surface);
    border:1px solid var(--ax-line);
    border-bottom:0;
    border-radius:16px 16px 0 0;
    box-shadow:0 -8px 28px rgb(0 0 0 / .24);
  }
  .ax-toolbar.is-open .ax-toolbar-more{
    position:static;
    align-self:flex-end;
    width:44px;
    height:44px;
    min-width:44px;
    background:transparent;
    border-color:transparent;
    box-shadow:none;
  }
  .ax-toolbar.is-open .ax-toolbar-main{
    display:flex;
    flex-direction:column;
    align-items:stretch;
    gap:2px;
    width:100%;
  }
  .ax-toolbar.is-open .ax-toolbar-main > button,
  .ax-toolbar.is-open .ax-toolbar-main > .ax-toolbar-link,
  .ax-toolbar.is-open .ax-toolbar-main > .ax-menu-wrap > button{
    width:100%;
    height:auto;
    min-height:44px;
    justify-content:flex-start;
    gap:10px;
    padding:0 12px;
    border-radius:var(--ax-radius);
    font-size:1rem;
  }
  .ax-toolbar.is-open .ax-toolbar-main > .ax-menu-wrap{
    width:100%;
    flex-direction:column;
    align-items:stretch;
  }
  .ax-toolbar.is-open .ax-menu{
    position:static;
    width:100%;
    min-width:0;
    margin:2px 0 6px;
    box-shadow:none;
  }
  .ax-toolbar.is-open .ax-menu button{
    height:auto;
    min-height:44px;
    font-size:.95rem;
  }
  .ax-swatch-circle{width:32px;height:32px}
}

.ax-editing [data-path]{outline:1px solid transparent;outline-offset:2px;border-radius:2px}
.ax-editing [data-path]:hover,.ax-editing [data-path]:focus-visible{outline:2px solid var(--ax-accent);outline-offset:2px}
[data-view=page] .ax-editing .ax-section{position:relative}
.ax-section-tools{
  position:absolute;
  top:.25rem;
  right:0;
  z-index:5;
  display:none;
  align-items:center;
  gap:4px;
  margin:0;
  padding:3px;
  background:var(--ax-surface);
  border:1px solid var(--ax-line);
  border-radius:calc(var(--ax-radius) + 2px);
  box-shadow:0 4px 16px rgb(0 0 0 / .16);
}
.ax-editing .ax-section-tools{display:flex;flex-wrap:wrap}
.ax-section-tools button{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  height:24px;
  min-width:24px;
  padding:0 4px;
  font:inherit;
  font-size:.75rem;
  color:var(--ax-muted);
  background:transparent;
  border:1px solid transparent;
  border-radius:var(--ax-radius);
  cursor:pointer;
}
.ax-section-tools button:hover{color:var(--ax-text);border-color:var(--ax-line)}
.ax-section-tools button[disabled]{opacity:.35;cursor:default}
.ax-section-tools .ax-icon{display:inline-flex;width:16px;height:16px}
.ax-section-tools .ax-icon svg{width:16px;height:16px}

.ax-notes-panel{
  position:fixed;
  left:0;
  right:0;
  bottom:0;
  z-index:55;
  max-height:38vh;
  overflow:auto;
  padding:16px 24px;
  background:var(--ax-surface);
  border-top:1px solid var(--ax-line);
  box-shadow:0 -8px 24px rgb(0 0 0 / .18);
  font-size:.95rem;
  white-space:pre-wrap;
}

.ax-toast{
  position:fixed;
  left:50%;
  bottom:24px;
  z-index:70;
  display:flex;
  align-items:center;
  gap:.75rem;
  transform:translateX(-50%);
  padding:.6rem 1.1rem;
  background:var(--ax-surface);
  border:1px solid var(--ax-line);
  border-radius:var(--ax-radius);
  box-shadow:0 8px 24px rgb(0 0 0 / .2);
  font-size:.9rem;
}
.ax-toast[hidden]{display:none}
.ax-toast-action{
  padding:.15rem .6rem;
  font:inherit;
  font-size:.8rem;
  color:var(--ax-accent-text);
  background:var(--ax-accent);
  border:1px solid var(--ax-accent);
  border-radius:var(--ax-radius);
  cursor:pointer;
}

@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{
    animation-duration:.01ms!important;
    animation-iteration-count:1!important;
    transition-duration:.01ms!important;
    scroll-behavior:auto!important;
  }
}
`;
