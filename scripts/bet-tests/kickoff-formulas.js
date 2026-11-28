'use strict';

const {validateKickoff}=require('./kickoff-engine');
const MARKER='BET_R_KICKOFF_GROUPS_V4';
const labels=['Group','Position','State','Entry reason','Color result','Group end','Wait left','Color stake','Draw stake','Color return','Draw return','Net','Bankroll'];
const VISIBLE=['Round','Timestamp','Outcome',...['P1','P2'].flatMap(id=>labels.map(label=>`${id} ${label}`)),'Net','Cumulative','Status','Key'];
const MAX='9007199254740991';
const IF=(test,yes,no)=>`IF(${test},${yes},${no})`;
const AND=(...args)=>`AND(${args.join(',')})`;
const OR=(...args)=>`OR(${args.join(',')})`;
const quote=text=>`"${text}"`;
const write=(sheet,col,row,formula,result)=>{sheet.getCell(row,col).value={formula,...(result===undefined||result===null?{}:{result})};};

function buildKickoffFormulas(ws,{rounds,optionsSheet:opts,results,inputLayout}) {
  const external=address=>`'Test Options'!${address}`;
  const absolute=address=>address.replace(/^([A-Z]+)(\d+)$/,'$$$1$$$2');
  const raw=address=>external(absolute(address));
  const read=layout=>Object.fromEntries(Object.entries(layout).map(([key,value])=>[key,Array.isArray(value)?value.map(a=>opts.getCell(a).value):opts.getCell(value).value]));
  const initialInputs={globals:read(inputLayout.globals),p1:read(inputLayout.p1),p2:read(inputLayout.p2)};
  let helperRow=0;
  opts.getColumn(27).hidden=true;
  const helper=formula=>{
    const row=++helperRow;
    write(opts,27,row,formula);
    return external(`$AA$${row}`);
  };
  const invalid=[],missing=[];
  const bad=condition=>invalid.push(helper(`IFERROR(${condition},TRUE)`));
  const currencyValid=cell=>`IFERROR(AND(ISNUMBER(${cell}),${cell}>=0,${cell}*100<=${MAX},ABS(${cell}*100-ROUND(${cell}*100,0))<=0.000001),FALSE)`;
  const numberValid=cell=>`IFERROR(AND(ISNUMBER(${cell}),${cell}>=0,${cell}<=${MAX}),FALSE)`;
  const blank=cell=>`OR(ISBLANK(${cell}),${cell}="")`;
  const enumValid=(cell,values)=>OR(blank(cell),...values.map(v=>typeof v==='number'?AND(`ISNUMBER(${cell})`,`${cell}=${v}`):`EXACT(${cell},${quote(v)})`));
  function amount(address,active='TRUE',currency=true) {
    const cell=raw(address), valid=currency?currencyValid(cell):numberValid(cell);
    bad(AND(active,`NOT(${blank(cell)})`,`NOT(${valid})`));
    return helper(`IFERROR(IF(${valid},${currency?`ROUND(${cell}*100,0)`:cell},0),0)`);
  }
  const global={};
  for(const [field,address] of Object.entries(inputLayout.globals)) global[field]=amount(address,'TRUE',field==='profitTarget'||field==='lossLimit');
  const configs=['p1','p2'].map(id=>{
    const layout=inputLayout[id], r=Object.fromEntries(Object.entries(layout).map(([key,value])=>[key,Array.isArray(value)?value.map(raw):raw(value)]));
    const group=helper(IF(`${r.groupSize}=6`,'6','5')), max=helper(`${group}-1`);
    const bankroll=amount(layout.bankroll),start=amount(layout.start);
    const arrays={};
    for(const field of ['afterWin','afterLoss','draw']) arrays[field]=layout[field].map((a,i)=>amount(a,i===4?`${max}=5`:'TRUE'));
    const color=helper(OR(`${start}>0`,...['afterWin','afterLoss'].flatMap(field=>arrays[field].map((a,i)=>AND(i===4?`${max}=5`:'TRUE',`${a}>0`)))));
    const hasDraw=helper(OR(...arrays.draw.map((a,i)=>AND(i===4?`${max}=5`:'TRUE',`${a}>0`))));
    const active=helper(OR(color,hasDraw));
    bad(AND(active,`NOT(${enumValid(r.groupSize,[5,6])})`));
    const normalized={};
    for(const field of ['waitWin','waitBust']) {
      bad(AND(active,`NOT(${enumValid(r[field],[0,1,2,3,4,5])})`));
      normalized[field]=helper(`IFERROR(IF(${blank(r[field])},0,${r[field]}),0)`);
    }
    bad(AND(active,`NOT(${enumValid(r.entryEvent,['Always','Win','Loss','Bust'])})`));
    normalized.entryEvent=helper(IF(blank(r.entryEvent),quote('Always'),r.entryEvent));
    const gated=AND(active,`${normalized.entryEvent}<>"Always"`);
    bad(AND(gated,`NOT(${enumValid(r.entryMode,['Start own group','One matching bet','Stay active after entry'])})`));
    normalized.entryMode=helper(IF(blank(r.entryMode),quote('Start own group'),r.entryMode));
    // Numeric dropdown text is accepted only for entryStep, as in the independent validator.
    const stepValid=OR(blank(r.entryStep),`EXACT(${r.entryStep},"Any")`,...Array.from({length:5},(_,i)=>OR(AND(`ISNUMBER(${r.entryStep})`,`${r.entryStep}=${i+1}`),`EXACT(${r.entryStep},"${i+1}")`)));
    bad(AND(gated,`NOT(${stepValid})`));
    normalized.entryStep=helper(IF(OR(blank(r.entryStep),`EXACT(${r.entryStep},"Any")`),quote('Any'),`IFERROR(1*${r.entryStep},0)`));
    layout.winAction.forEach((a,i)=>bad(AND(active,i===4?`${max}=5`:'TRUE',`NOT(${enumValid(raw(a),['End group','Continue group'])})`)));
    missing.push(helper(AND(active,blank(r.bankroll))));
    missing.push(helper(AND(OR(...['afterWin','afterLoss'].flatMap(field=>arrays[field].map((a,i)=>AND(i===4?`${max}=5`:'TRUE',`${a}>0`)))),blank(r.start))));
    return {id,layout,raw:r,group,max,bankroll,start,color,hasDraw,active,...normalized};
  });
  configs.forEach((p,i)=>bad(AND(p.active,`${p.entryEvent}<>"Always"`,`${p.entryStep}<>"Any"`,`${p.entryStep}>${configs[1-i].max}`)));
  for(const [field,required] of [['payout',OR(...configs.map(p=>p.color))],['drawPayout',OR(...configs.map(p=>p.hasDraw))]]) {
    missing.push(helper(AND(required,blank(raw(inputLayout.globals[field])))));
    bad(AND(required,`NOT(${blank(raw(inputLayout.globals[field]))})`,`${global[field]}<=0`));
  }
  missing.push(helper(AND(...configs.map(p=>`NOT(${p.active})`))));
  const status=raw(inputLayout.status), ready=`${status}="Ready"`;
  opts.getCell(inputLayout.status).value={formula:IF(OR(...invalid),quote('Invalid input'),IF(OR(...missing),quote('Setup incomplete'),quote('Ready'))),result:validateKickoff(initialInputs).status};

  const perPlayer=['match','eligible','reason','stake','draw','colorProfit','drawProfit','returned','drawReturn','net','bankCandidate','colorResult','end',
    'plan','position','group','wait','waitReason','inGroup','latch','bank'];
  const names=[...configs.flatMap(p=>perPlayer.map(field=>`${p.id}_${field}`)),
    'netCandidate','cumCandidate','cashUnsafe','cashStop','unsafe','settle','stop','cumulative',...Array.from({length:11},(_,i)=>`sum${i}`)];
  const map=Object.fromEntries(names.map((name,i)=>[name,i+VISIBLE.length+1]));
  for(const name of names){ws.getCell(6,map[name]).value=name;ws.getColumn(map[name]).hidden=true;}
  const ref=(name,row)=>`${ws.getColumn(map[name]).letter}${row}`;
  for(let i=0;i<rounds.length;i++) {
    const row=i+7, history=i+2;
    const q=name=>ref(name,row);
    const initial={cumulative:'0',stop:'""'};
    for(const p of configs) Object.assign(initial,{[p.id+'_plan']:p.start,[p.id+'_position']:'1',[p.id+'_group']:'1',[p.id+'_wait']:'0',
      [p.id+'_waitReason']:'""',[p.id+'_inGroup']:'FALSE',[p.id+'_latch']:'FALSE',[p.id+'_bank']:p.bankroll,
      [p.id+'_colorResult']:'""',[p.id+'_end']:'""',[p.id+'_stake']:'0',[p.id+'_eligible']:'FALSE'});
    const prev=name=>i?ref(name,row-1):(initial[name]??'0');
    const put=(name,formula)=>write(ws,map[name],row,IF(ready,formula,'0'));
    const outcome=`Results!$D${history}`;
    const stopped=`${prev('stop')}<>""`;
    const at=(p,field)=>q(p.id+'_'+field), before=(p,field)=>prev(p.id+'_'+field);
    const lookup=(p,field)=>`INDEX(${raw(p.layout[field][0])}:${absolute(p.layout[field][4])},${before(p,'position')})`;
    for(const [j,p] of configs.entries()) {
      const other=configs[1-j];
      // Previous final position is not the next pending position. Read the consumed visible position.
      const otherPosition=i?`${ws.getColumn(j===0?18:5).letter}${row-1}`:'0';
      put(p.id+'_match',AND(`${before(p,'wait')}=0`,`${before(other,'stake')}>0`,`${prev('stop')}=""`,
        OR(`${p.entryStep}="Any"`,`${p.entryStep}=${otherPosition}`),
        IF(`${p.entryEvent}="Bust"`,`${before(other,'end')}="Bust"`,`${p.entryEvent}=${before(other,'colorResult')}`)));
      const match=at(p,'match');
      put(p.id+'_eligible',AND(p.active,`NOT(${stopped})`,`${before(p,'wait')}=0`,
        IF(`${p.entryEvent}="Always"`,'TRUE',IF(`${p.entryMode}="Start own group"`,OR(before(p,'inGroup'),match),
          IF(`${p.entryMode}="One matching bet"`,match,OR(before(p,'latch'),match))))));
      put(p.id+'_reason',IF(at(p,'eligible'),IF(`${p.entryEvent}="Always"`,quote('Always'),
        IF(`${p.entryMode}="Start own group"`,IF(before(p,'inGroup'),quote('Group active'),quote('Trigger match')),
          IF(`${p.entryMode}="One matching bet"`,quote('Trigger match'),IF(before(p,'latch'),quote('Active'),quote('Trigger match'))))),'""'));
      put(p.id+'_stake',IF(at(p,'eligible'),before(p,'plan'),'0'));
      put(p.id+'_draw',IF(at(p,'eligible'),`IFERROR(ROUND(${lookup(p,'draw')}*100,0),0)`,'0'));
      const win=AND(`${outcome}="${j===0?'A':'B'}"`,`${at(p,'stake')}>0`),drawWin=AND(`${outcome}="D"`,`${at(p,'draw')}>0`);
      const multiply=(amount,rate)=>`IFERROR(ROUND(${amount}*${rate},0),${MAX}+1)`;
      put(p.id+'_colorProfit',IF(win,multiply(at(p,'stake'),global.payout),`-${at(p,'stake')}`));
      put(p.id+'_drawProfit',IF(drawWin,multiply(at(p,'draw'),global.drawPayout),`-${at(p,'draw')}`));
      put(p.id+'_returned',IF(win,`${at(p,'stake')}+${at(p,'colorProfit')}`,'0'));
      put(p.id+'_drawReturn',IF(drawWin,`${at(p,'draw')}+${at(p,'drawProfit')}`,'0'));
      put(p.id+'_net',`${at(p,'colorProfit')}+${at(p,'drawProfit')}`);
      put(p.id+'_bankCandidate',`${before(p,'bank')}+${at(p,'net')}`);
    }
    const monetary=configs.flatMap(p=>['stake','draw','returned','drawReturn','net'].map(field=>at(p,field))).concat(q('netCandidate'));
    put('netCandidate',configs.map(p=>at(p,'net')).join('+'));
    put('cumCandidate',`${prev('cumulative')}+${q('netCandidate')}`);
    put('cashUnsafe',OR(...configs.map(p=>`${at(p,'stake')}+${at(p,'draw')}>${MAX}`)));
    put('cashStop',OR(...configs.map(p=>`${at(p,'stake')}+${at(p,'draw')}>${before(p,'bank')}`)));
    const unsafe=[...monetary,...configs.flatMap(p=>['colorProfit','drawProfit','bankCandidate'].map(field=>at(p,field))),q('cumCandidate')];
    put('unsafe',`IFERROR(${OR(q('cashUnsafe'),...unsafe.map(a=>`ABS(${a})>${MAX}`),...monetary.map((a,k)=>`ABS(${prev('sum'+k)}+${a})>${MAX}`))},TRUE)`);
    put('settle',AND(`NOT(${stopped})`,`NOT(${q('cashStop')})`,`NOT(${q('unsafe')})`));
    const target=AND(`${global.profitTarget}>0`,`${q('cumCandidate')}>=${global.profitTarget}`),limit=AND(`${global.lossLimit}>0`,`${q('cumCandidate')}<=-${global.lossLimit}`);
    put('stop',IF(stopped,prev('stop'),IF(q('cashUnsafe'),quote('Arithmetic limit: unsafe currency amount'),
      IF(q('cashStop'),quote('Stopped: insufficient bankroll'),IF(q('unsafe'),quote('Arithmetic limit: unsafe currency amount'),
        IF(limit,quote('Stopped: loss limit'),IF(target,quote('Stopped: profit target'),'""')))))));
    put('cumulative',IF(q('settle'),q('cumCandidate'),prev('cumulative')));
    monetary.forEach((amount,k)=>put('sum'+k,IF(q('settle'),`${prev('sum'+k)}+${amount}`,prev('sum'+k))));
    for(const [j,p] of configs.entries()) {
      const consumed=AND(q('settle'),at(p,'eligible')),final=`${before(p,'position')}=${p.max}`;
      put(p.id+'_colorResult',IF(AND(consumed,`${at(p,'stake')}>0`),IF(`${outcome}="${j===0?'A':'B'}"`,quote('Win'),quote('Loss')),'""'));
      const won=`${at(p,'colorResult')}="Win"`;
      const action=lookup(p,'winAction');
      const endWin=OR(final,blank(action),`${action}="End group"`);
      put(p.id+'_end',IF(consumed,IF(`${at(p,'stake')}>0`,IF(won,IF(endWin,quote('Win'),'""'),IF(final,quote('Bust'),'""')),IF(final,quote('Skipped'),'""')),'""'));
      const ended=`${at(p,'end')}<>""`;
      const next=IF(won,IF(blank(lookup(p,'afterWin')),at(p,'stake'),`ROUND(${lookup(p,'afterWin')}*100,0)`),
        IF(blank(lookup(p,'afterLoss')),at(p,'stake'),`ROUND(${lookup(p,'afterLoss')}*100,0)`));
      put(p.id+'_plan',IF(AND(consumed,`${at(p,'stake')}>0`),next,before(p,'plan')));
      put(p.id+'_position',IF(consumed,IF(ended,'1',`${before(p,'position')}+1`),before(p,'position')));
      put(p.id+'_group',IF(AND(consumed,ended),`${before(p,'group')}+1`,before(p,'group')));
      put(p.id+'_inGroup',IF(consumed,`NOT(${ended})`,before(p,'inGroup')));
      put(p.id+'_latch',OR(before(p,'latch'),AND(consumed,`${p.entryMode}="Stay active after entry"`,at(p,'match'))));
      const wait=IF(consumed,IF(`${at(p,'stake')}>0`,IF(won,p.waitWin,IF(`${at(p,'end')}="Bust"`,p.waitBust,'0')),'0'),IF(`${before(p,'wait')}>0`,`${before(p,'wait')}-1`,'0'));
      put(p.id+'_wait',IF(q('settle'),wait,before(p,'wait')));
      put(p.id+'_waitReason',IF(consumed,IF(won,quote('Waiting after win'),IF(`${at(p,'end')}="Bust"`,quote('Waiting after bust'),'""')),before(p,'waitReason')));
      put(p.id+'_bank',IF(q('settle'),at(p,'bankCandidate'),before(p,'bank')));
    }
    const show=(col,formula,key)=>write(ws,col,row,formula,results?.rows?.[i]?.[key]);
    const visible=formula=>IF(AND(ready,q('settle')),formula,'""');
    show(1,String(i+1),'index');
    write(ws,2,row,`IF(ISNUMBER(Results!$B${history}),Results!$B${history}/86400000+DATE(1970,1,1),"")`);
    write(ws,3,row,IF(`${outcome}="A"`,quote('Red'),IF(`${outcome}="B"`,quote('Blue'),quote('Draw'))),rounds[i].outcome==='A'?'Red':rounds[i].outcome==='B'?'Blue':'Draw');
    configs.forEach((p,j)=>{
      const col=4+j*13;
      show(col,visible(IF(at(p,'eligible'),before(p,'group'),'""')),p.id+'Group');
      show(col+1,visible(IF(at(p,'eligible'),before(p,'position'),'""')),p.id+'Position');
      const state=IF(`NOT(${p.active})`,quote('Inactive'),IF(`NOT(${q('settle')})`,quote('Stopped'),IF(at(p,'eligible'),quote('bet'),IF(`${before(p,'wait')}>0`,before(p,'waitReason'),quote('Waiting for other player')))));
      show(col+2,IF(ready,state,'""'),p.id+'State');
      show(col+3,visible(at(p,'reason')),p.id+'EntryReason');
      show(col+4,visible(at(p,'colorResult')),p.id+'ColorResult');
      show(col+5,visible(at(p,'end')),p.id+'GroupEnd');
      show(col+6,visible(IF(AND(p.active,`${before(p,'wait')}>0`),before(p,'wait'),'""')),p.id+'WaitLeft');
      ['stake','draw','returned','drawReturn','net'].forEach((field,k)=>show(col+7+k,visible(IF(at(p,'eligible'),`${at(p,field)}/100`,'""')),p.id+['Stake','DrawStake','Return','DrawReturn','Net'][k]));
      show(col+12,visible(IF(p.active,`${at(p,'bank')}/100`,'""')),p.id+'Bankroll');
    });
    show(30,visible(`${q('netCandidate')}/100`),'net');
    show(31,visible(`${q('cumulative')}/100`),'cumulative');
    show(32,IF(ready,IF(`${q('stop')}<>""`,q('stop'),quote('bet')),status),'status');
    show(33,`Results!$A${history}`,'key');
  }
  return {columns:Object.fromEntries(VISIBLE.map((label,i)=>[label,i+1])),state:map};
}

module.exports={buildKickoffFormulas,MARKER,VISIBLE};
