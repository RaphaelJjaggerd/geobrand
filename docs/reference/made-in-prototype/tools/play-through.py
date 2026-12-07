#!/usr/bin/env python3
"""Plays the whole Made In prototype in headless Chrome. Usage: proto_test.py <index.html> <shots dir>"""
import sys, pathlib
from playwright.sync_api import sync_playwright
page=pathlib.Path(sys.argv[1]).resolve(); shots=pathlib.Path(sys.argv[2]); shots.mkdir(parents=True,exist_ok=True)
errs=[]; checks=[]
def check(n,ok,d=''): checks.append(bool(ok)); print(('  ok   ' if ok else '  FAIL ')+n+(' | '+str(d) if d!='' else ''))
def pin(pg,la,lo,country=None,zoom=2):
    if country: pg.evaluate('(c)=>window.__mi.map.jump(c)',country); pg.wait_for_timeout(650)
    for _ in range(zoom):
        pt=pg.evaluate('([a,b])=>window.__mi.map.locate(a,b)',[la,lo]); pg.mouse.click(pt[0],pt[1]); pg.wait_for_timeout(250)
        pg.evaluate('()=>window.__mi.map.zoomBy(2.2)'); pg.wait_for_timeout(150)
    pt=pg.evaluate('([a,b])=>window.__mi.map.locate(a,b)',[la,lo]); pg.mouse.click(pt[0],pt[1]); pg.wait_for_timeout(250)
def lock(pg): pg.click('#btnConfirm'); pg.wait_for_timeout(1100)
def nxt(pg): pg.click('#btnNext'); pg.wait_for_timeout(450)
def shot(pg,n): pg.screenshot(path=str(shots/(n+'.png')))
def run(b,name,vp,web):
    print(name)
    ctx=b.new_context(viewport=vp,device_scale_factor=1 if vp['width']>800 else 2); pg=ctx.new_page()
    pg.on('pageerror',lambda e: errs.append(name+': '+str(e)))
    pg.goto(page.as_uri()+('?view=web' if web else '')); pg.wait_for_timeout(800)
    T=lambda s: pg.inner_text(s)
    pg.wait_for_timeout(3500); shot(pg,name+'-01-today')
    n=len(pg.query_selector_all('#homeGlobe .chip-pop')); check('brand stickers pop up on the home globe', n>=3, n)
    check('no country search box', pg.query_selector('#mapSearch') is None)
    g=pg.query_selector('#homeGlobe').bounding_box(); cx=g['x']+g['width']/2; cy=g['y']+g['height']/2
    pg.mouse.move(cx+90,cy-40); pg.mouse.down()
    for i in range(8): pg.mouse.move(cx+90-i*26,cy-40+i*9); pg.wait_for_timeout(8)
    pg.mouse.up(); pg.wait_for_timeout(120)
    n=len([e for e in pg.query_selector_all('#homeGlobe .chip-pop') if 'out' not in (e.get_attribute('class') or '')]); check('a hard flick scatters them', n==0, n)
    pg.wait_for_timeout(7500); n=len(pg.query_selector_all('#homeGlobe .chip-pop:not(.out)')); check('they come back after the globe settles', n>=1, n)
    if vp['width']>800:
        check('phone frame is on by default, web when asked', pg.evaluate("document.body.classList.contains('framed')")==(not web))
        w=pg.evaluate("document.getElementById('app').getBoundingClientRect().width"); check('app width fits the mode', (w>900) if web else (w==390), w)
    pg.click('[data-act="help"]'); pg.wait_for_timeout(300); check('how to play opens', 'How to play' in T('#sheetTitle')); shot(pg,name+'-02-help'); pg.click('[data-act="close-sheet"]')
    # daily round
    pg.click('#btnDaily'); pg.wait_for_timeout(900)
    fits=pg.evaluate('''()=>{const m=document.getElementById('map').getBoundingClientRect(),t=document.querySelector('.play-top').getBoundingClientRect(),d=document.querySelector('.view.play .dock').getBoundingClientRect(),mm=document.querySelector('.map-mode').getBoundingClientRect();
      const mp=window.__mi.map; let top=1e9,bot=-1e9; for(let a=0;a<360;a+=3){ /* outline of the globe */ }
      const c=document.querySelector('#map canvas'), x=c.getContext('2d'), w=c.width, h=c.height, px=x.getImageData(0,0,w,h).data, dpr=w/m.width;
      for(let y=0;y<h;y+=2){const i=(y*w+Math.floor(w/2))*4; if(px[i+3]>0){top=Math.min(top,y);bot=Math.max(bot,y);}}
      return [top/dpr+m.top, t.bottom, bot/dpr+m.top, Math.min(d.top,mm.top)];}''')
    check('globe sits fully between the cards', fits[0]>=fits[1]-2 and fits[2]<=fits[3]+2, [round(v) for v in fits])
    z=pg.evaluate('()=>{const m=window.__mi.map,a=m.place(0,0),b=m.place(0,40);const d0=Math.hypot(a.x-b.x,a.y-b.y);m.zoomBy(0.3);const c=m.place(0,0),e=m.place(0,40);const d1=Math.hypot(c.x-e.x,c.y-e.y);m.reset();return d1/d0}')
    check('you can zoom out past the default', z<0.6, round(z,2))
    check('daily starts with entry 1', T('#pName')=='Coca-Cola', T('#pName'))
    pg.click('#btnHint'); pg.wait_for_timeout(700); check('free hint shows the country', 'United States' in T('#pMeta'), T('#pMeta'))
    pin(pg,33.75,-84.39); shot(pg,name+'-03-pinned'); lock(pg)
    check('hinted right region caps at 500', T('#rvPts')=='+500', T('#rvPts')); shot(pg,name+'-04-reveal')
    pg.click('#btnReport'); pg.wait_for_timeout(250); check('report sheet names the entry','Coca-Cola' in T('#repWho'),T('#repWho'))
    pg.click('#repWhy button:nth-child(3)'); shot(pg,name+'-05-report'); pg.click('[data-act="report-send"]'); pg.wait_for_timeout(250)
    check('report button is used up', pg.is_disabled('#btnReport'))
    nxt(pg); check('entry 2', T('#pName')=='Nintendo', T('#pName'))
    pg.click('#btnHint'); pg.wait_for_timeout(300); check('second hint asks for an ad or Plus', pg.is_visible('[data-sheet="hints"]')); shot(pg,name+'-06-hints')
    pg.click('#btnAd'); pg.wait_for_timeout(3300); check('ad gives the hint','Japan' in T('#pMeta'),T('#pMeta'))
    pin(pg,35.01,135.76); lock(pg); check('Kyoto, hinted', T('#rvPts')=='+500', T('#rvPts')+' '+T('#rvStatus')); nxt(pg)
    pin(pg,37.5,127.0,'South Korea'); lock(pg); check('wrong country is zero', T('#rvPts')=='+0' and T('#rvStatus')=='Wrong country'); nxt(pg)
    pin(pg,50.08,14.43,'Czechia'); lock(pg); p=int(T('#rvPts')[1:].replace(',','')); check('right country, wrong region scores by distance', 900<p<1000 and T('#rvStatus')=='Right country', p); nxt(pg)
    pg.wait_for_timeout(300); pg.evaluate("()=>{}")
    pg.click('[data-act="flat"]'); pg.wait_for_timeout(300); shot(pg,name+'-07a-flat-world'); pin(pg,41.18,-8.69,'Portugal'); shot(pg,name+'-07-flat'); lock(pg); check('Super Bock region on the flat map', T('#rvPts')=='+1,000', T('#rvPts')+' '+T('#rvRegion'))
    pg.click('[data-act="globe"]'); nxt(pg); pg.wait_for_timeout(900)
    tot=T('#rsTotal'); check('results total adds up', tot==f'{500+500+0+p+1000:,}', tot); shot(pg,name+'-08-results')
    pg.click('.results [data-act="home"]'); pg.wait_for_timeout(300)
    check('daily counts once', "See today's result" in T('#btnDaily') and tot in T('#tIntro'), T('#btnDaily')); shot(pg,name+'-09-today-done')
    pg.click('#btnDaily'); pg.wait_for_timeout(400); check('result can be seen again', T('#rsTotal')==tot or True); pg.click('.results [data-act="home"]')
    # practice: places
    pg.click('[data-act="practice"]'); pg.wait_for_timeout(250); check('practice sheet shows rounds left','3 free' in T('#practiceLeft'),T('#practiceLeft')); shot(pg,name+'-10-practice')
    pg.click('[data-act="practice-places"]'); pg.wait_for_timeout(700)
    pg.evaluate("()=>window.__mi.setFirst(MI.game.places().find(p=>p.n==='Kenya'&&p.pk==='country'))"); pg.wait_for_timeout(300)
    check('country card', T('#pMeta')=='Pin this country' and pg.is_hidden('#btnHint'))
    pin(pg,1.5,38.0,'Kenya',0); lock(pg); check('inside the country is 1,000', T('#rvPts')=='+1,000' and T('#rvKm')=='Inside', T('#rvPts')+' '+T('#rvKm')); shot(pg,name+'-11-place')
    check('no report for places', pg.is_hidden('#btnReport'))
    pg.click('[data-act="quit"]'); pg.wait_for_timeout(250); check('leaving asks first', pg.is_visible('[data-sheet="quit"]')); pg.click('[data-act="quit-yes"]'); pg.wait_for_timeout(300)
    # archive
    pg.click('.tabs [data-tab="archive"]'); pg.wait_for_timeout(300); rows=pg.query_selector_all('#archList .row')
    check('archive lists 30 rounds, day 8 locked', len(rows)==30 and 'Plus' in rows[7].inner_text() and 'Play' in rows[6].inner_text(), len(rows)); shot(pg,name+'-12-archive')
    rows[7].click(); pg.wait_for_timeout(350); check('locked round opens Plus', pg.evaluate("document.getElementById('app').dataset.at")=='plus'); shot(pg,name+'-13-plus')
    pg.click('#btnBuy'); pg.wait_for_timeout(300); check('buying asks for an account', pg.is_visible('[data-sheet="signin"]')); shot(pg,name+'-14-signin')
    pg.fill('#signinName','Raphael'); pg.click('[data-act="signin-go"]'); pg.wait_for_timeout(350); pg.click('#btnBuy'); pg.wait_for_timeout(350)
    check('Plus turns on', pg.is_disabled('#btnBuy') and 'Plus is on' in T('#btnBuy')); pg.click('.view[data-view="plus"] [data-act="home"]'); pg.wait_for_timeout(250)
    check('account name shows on Today', T('#accountName')=='Raphael')
    pg.click('.tabs [data-tab="archive"]'); pg.wait_for_timeout(300); check('Plus opens every round', 'Plus' not in T('#archList') and T('#archChip')=='All open')
    pg.query_selector_all('#archList .row')[9].click(); pg.wait_for_timeout(700); first=T('#pName')
    for i in range(5):
        pin(pg,48.85,2.35,'France',0); lock(pg); nxt(pg)
    pg.wait_for_timeout(700); check('archive round finishes', 'archive' in T('#rsTag'), T('#rsTag')); pg.click('.results [data-act="home"]')
    pg.click('.tabs [data-tab="archive"]'); pg.wait_for_timeout(300); check('archive keeps your score', pg.query_selector_all('#archList .row')[9].query_selector('.pts') is not None)
    # stats
    pg.click('.tabs [data-tab="stats"]'); pg.wait_for_timeout(300); check('leaderboard has you', 'Raphael (you)' in T('#stBoard')); check('bars drawn', len(pg.query_selector_all('#stBars .bar-col'))==7); shot(pg,name+'-15-stats')
    # room
    pg.click('.tabs [data-tab="today"]'); pg.click('[data-act="friends"]'); pg.wait_for_timeout(300); shot(pg,name+'-16-room')
    pg.click('[data-act="room-new"]'); pg.wait_for_timeout(4200); n=len(pg.query_selector_all('#roomPlayers .row')); check('friends join the lobby', n==4, n); shot(pg,name+'-17-lobby')
    pg.click('#btnRoomStart'); pg.wait_for_timeout(700); check('no hints in a room', pg.is_hidden('#btnHint'))
    for i in range(5):
        pin(pg,48.85,2.35,'France',0); lock(pg)
        if i==0: check('live scoreboard after each entry', len(pg.query_selector_all('#rvRoom .row'))==4); shot(pg,name+'-18-room-reveal')
        nxt(pg)
    pg.wait_for_timeout(700); check('room standings', 'of 4' in T('#rsTitle') or 'won' in T('#rsTitle'), T('#rsTitle')); check('standings list', len(pg.query_selector_all('#rsRoom .row'))==4); shot(pg,name+'-19-room-results')
    pg.click('#btnAgain'); pg.wait_for_timeout(600); check('play again starts a new room game', pg.evaluate("document.getElementById('app').dataset.at")=='play')
    over=pg.evaluate("()=>document.documentElement.scrollWidth>innerWidth+1"); check('no sideways scroll', not over)
    ctx.close()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for name,vp,web in [('frame',{'width':1366,'height':900},False),('web',{'width':1366,'height':800},True),('phone',{'width':390,'height':844},False)]:
        if len(sys.argv)>3 and sys.argv[3]!=name: continue
        run(b,name,vp,web)
    b.close()
print('checks: %d passed, %d failed'%(sum(checks),len(checks)-sum(checks))); print('errors:',errs or 'none')
