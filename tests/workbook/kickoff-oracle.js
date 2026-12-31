'use strict';

const empty = value => value === null || value === undefined || value === '';
const MAX = Number.MAX_SAFE_INTEGER;
const playerFields = ['Group','Position','State','EntryReason','ColorResult','GroupEnd','WaitLeft','Stake','DrawStake','Return','DrawReturn','Net','Bankroll'];
const sumKeys = ['p1Stake','p1DrawStake','p1Return','p1DrawReturn','p1Net','p2Stake','p2DrawStake','p2Return','p2DrawReturn','p2Net','net'];
const dollars = cents => cents === 0 ? 0 : cents / 100;

function validateKickoff(inputs = {}) {
  const invalid = [], missing = [];
  function number(raw, label, {currency = false, fallback = 0} = {}) {
    if (empty(raw)) return fallback;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > MAX ||
        (currency && (!Number.isSafeInteger(Math.round(raw * 100)) || Math.abs(raw * 100 - Math.round(raw * 100)) > 1e-6))) {
      invalid.push(label); return fallback;
    }
    return currency ? Math.round(raw * 100) : raw;
  }
  function choice(raw, allowed, fallback, label) {
    if (empty(raw)) return fallback;
    if (!allowed.includes(raw)) { invalid.push(label); return fallback; }
    return raw;
  }
  const rawPlayers = [inputs.p1 || {}, inputs.p2 || {}];
  const configs = rawPlayers.map((raw, i) => {
    const label = `P${i + 1}`;
    // A valid group size determines which inputs participate, even before activity is known.
    const groupSize = empty(raw.groupSize) || raw.groupSize !== 6 ? 5 : 6;
    const count = groupSize - 1;
    const bankroll = number(raw.bankroll, `${label} bankroll`, {currency:true});
    const start = number(raw.start, `${label} starting wager`, {currency:true});
    const arrays = Object.fromEntries(['afterWin','afterLoss','draw'].map(field => [field,
      Array.from({length:5}, (_, j) => j < count ? number(raw[field]?.[j], `${label} ${field} ${j + 1}`, {currency:true,fallback:null}) : null)]));
    const positiveProgression = [...arrays.afterWin,...arrays.afterLoss].some(n => n > 0);
    const color = start > 0 || positiveProgression;
    const draw = arrays.draw.some(n => n > 0);
    const active = color || draw;
    if (active && empty(raw.bankroll)) missing.push(`${label} bankroll`);
    if (positiveProgression && empty(raw.start)) missing.push(`${label} starting wager`);
    const config = {groupSize,bankroll,start,...arrays,active,color,hasDraw:draw,waitWin:0,waitBust:0,
      entryEvent:'Always',entryStep:'Any',entryMode:'Start own group',winAction:Array(5).fill('End group')};
    if (!active) return config;
    choice(raw.groupSize,[5,6],5,`${label} group size`);
    config.waitWin = choice(raw.waitWin,[0,1,2,3,4,5],0,`${label} wait after win`);
    config.waitBust = choice(raw.waitBust,[0,1,2,3,4,5],0,`${label} wait after bust`);
    config.entryEvent = choice(raw.entryEvent,['Always','Win','Loss','Bust'],'Always',`${label} trigger`);
    if (config.entryEvent !== 'Always') {
      config.entryMode = choice(raw.entryMode,['Start own group','One matching bet','Stay active after entry'],'Start own group',`${label} trigger duration`);
      if (!empty(raw.entryStep) && raw.entryStep !== 'Any') {
        const n = typeof raw.entryStep === 'string' && /^[1-5]$/.test(raw.entryStep) ? Number(raw.entryStep) : raw.entryStep;
        config.entryStep = choice(n,[1,2,3,4,5],'Any',`${label} trigger position`);
      }
    }
    config.winAction = Array.from({length:5}, (_, j) => j < count ? choice(raw.winAction?.[j],['End group','Continue group'],'End group',`${label} win action ${j + 1}`) : 'End group');
    return config;
  });
  configs.forEach((config, i) => {
    if (config.active && config.entryEvent !== 'Always' && config.entryStep !== 'Any' && config.entryStep > configs[1-i].groupSize - 1)
      invalid.push(`P${i+1} trigger position`);
  });
  const globals = inputs.globals || {};
  const payout = number(globals.payout,'Color payout');
  const drawPayout = number(globals.drawPayout,'Draw payout');
  for (const [field,required,value] of [['payout',configs.some(p=>p.color),payout],['drawPayout',configs.some(p=>p.hasDraw),drawPayout]]) {
    if (required && empty(globals[field])) missing.push(field);
    else if (required && value <= 0) invalid.push(field);
  }
  const profitTarget = number(globals.profitTarget,'Profit target',{currency:true});
  const lossLimit = number(globals.lossLimit,'Loss limit',{currency:true});
  if (!configs.some(p=>p.active)) missing.push('Active player');
  const status = invalid.length ? 'Invalid input' : missing.length ? 'Setup incomplete' : 'Ready';
  return {valid:!invalid.length,complete:status==='Ready',status,invalid,missing,
    config:{globals:{payout,drawPayout,profitTarget,lossLimit},p1:configs[0],p2:configs[1]}};
}

function simulateKickoff(rounds, inputs) {
  if (!Array.isArray(rounds)) throw new Error('Invalid history rounds');
  for (const round of rounds) if (!round || !['A','B','D'].includes(round.outcome)) throw new Error('Invalid history round');
  const validation = validateKickoff(inputs), c = validation.config;
  const configs = [c.p1,c.p2], rows = [];
  const totals = Object.fromEntries([...sumKeys,'p1Bankroll','p2Bankroll'].map(k=>[k,null]));
  const result = {valid:validation.valid,complete:validation.complete,status:validation.status,rows,totals};
  const checked = n => { if (!Number.isSafeInteger(n)) throw new Error('Arithmetic limit: unsafe currency amount'); return n; };
  const add = (a,b) => checked(a+b);
  const profit = (stake,rate) => {
    const n = stake*rate;
    if (!Number.isFinite(n) || n > MAX) throw new Error('Arithmetic limit: unsafe currency amount');
    return checked(Math.round(n));
  };
  let states = configs.map(p=>({group:1,position:1,amount:p.start,wait:0,waitReason:'',inGroup:false,latch:false,bank:p.bankroll,
    event:null,eventPosition:null,end:null}));
  const sums = Object.fromEntries(sumKeys.map(k=>[k,0]));
  let stop = '';
  for (const [i,round] of rounds.entries()) {
    const row = {key:round.key,index:i+1,outcome:round.outcome,
      ...Object.fromEntries(['p1','p2'].flatMap(id=>playerFields.map(field=>[id+field,null]))),net:null,cumulative:null,status:validation.status};
    rows.push(row);
    if (!validation.complete) continue;
    if (stop) {
      configs.forEach((p,j)=>row[`p${j+1}State`]=p.active?'Stopped':'Inactive'); row.status=stop; continue;
    }
    try {
      // Both candidates see only the other player's completed previous row.
      const candidates = configs.map((p,j)=> {
        const s=states[j], other=states[1-j];
        const match = s.wait===0 && other.event !== null && (p.entryStep==='Any' || p.entryStep===other.eventPosition) &&
          (p.entryEvent==='Bust' ? other.end==='Bust' : p.entryEvent===other.event);
        let eligible=false, reason=null, state='Inactive';
        if (p.active) {
          if (s.wait>0) state=s.waitReason;
          else {
            if (p.entryEvent==='Always') { eligible=true; reason='Always'; }
            else if (p.entryMode==='Start own group') { eligible=s.inGroup||match; reason=s.inGroup?'Group active':'Trigger match'; }
            else if (p.entryMode==='One matching bet') { eligible=match; reason='Trigger match'; }
            else { eligible=s.latch||match; reason=s.latch?'Active':'Trigger match'; }
            state=eligible?'bet':'Waiting for other player';
          }
        }
        return {eligible,state,reason:eligible?reason:null,match,stake:eligible?s.amount:0,draw:eligible?(p.draw[s.position-1]??0):0};
      });
      for (let j=0;j<2;j++) if (add(candidates[j].stake,candidates[j].draw)>states[j].bank) {
        stop='Stopped: insufficient bankroll'; break;
      }
      if (stop) { configs.forEach((p,j)=>row[`p${j+1}State`]=p.active?'Stopped':'Inactive'); row.status=stop; continue; }
      const amounts = {}, transitions = [], nextStates=[];
      for (let j=0;j<2;j++) {
        const p=configs[j], s=states[j], bet=candidates[j], id=`p${j+1}`;
        const won=bet.stake>0 && round.outcome===(j===0?'A':'B');
        const colorProfit=won?profit(bet.stake,c.globals.payout):-bet.stake;
        const drawWin=round.outcome==='D' && bet.draw>0;
        const drawProfit=drawWin?profit(bet.draw,c.globals.drawPayout):-bet.draw;
        const net=add(colorProfit,drawProfit);
        Object.assign(amounts,{[id+'Stake']:bet.stake,[id+'DrawStake']:bet.draw,
          [id+'Return']:won?add(bet.stake,colorProfit):0,[id+'DrawReturn']:drawWin?add(bet.draw,drawProfit):0,[id+'Net']:net});
        const next={...s,event:null,eventPosition:null,end:null,bank:add(s.bank,net)};
        let colorResult=null, groupEnd=null;
        if (bet.eligible) {
          const final=s.position===p.groupSize-1;
          if (bet.stake>0) {
            colorResult=won?'Win':'Loss';
            next.event=colorResult; next.eventPosition=s.position;
            next.amount=(won?p.afterWin:p.afterLoss)[s.position-1]??bet.stake;
            if (won) {
              if (final || p.winAction[s.position-1]==='End group') groupEnd='Win';
              next.wait=p.waitWin; next.waitReason='Waiting after win';
            } else if (final) { groupEnd='Bust'; next.wait=p.waitBust; next.waitReason='Waiting after bust'; }
          } else if (final) groupEnd='Skipped';
          next.end=groupEnd; next.position=groupEnd?1:s.position+1;
          next.group=s.group+(groupEnd?1:0); next.inGroup=!groupEnd;
          next.latch=s.latch || (p.entryMode==='Stay active after entry' && bet.match);
        } else if (s.wait>0) next.wait=s.wait-1;
        nextStates.push(next); transitions.push({colorResult,groupEnd});
      }
      amounts.net=add(amounts.p1Net,amounts.p2Net);
      const nextSums=Object.fromEntries(sumKeys.map(k=>[k,add(sums[k],amounts[k])]));
      // Commit financial and sequence state together only after every check passed.
      configs.forEach((p,j)=>{
        const s=states[j], bet=candidates[j], id=`p${j+1}`, trans=transitions[j];
        Object.assign(row,{[id+'Group']:bet.eligible?s.group:null,[id+'Position']:bet.eligible?s.position:null,
          [id+'State']:bet.state,[id+'EntryReason']:bet.reason,[id+'ColorResult']:trans.colorResult,[id+'GroupEnd']:trans.groupEnd,
          [id+'WaitLeft']:p.active&&s.wait>0?s.wait:null,[id+'Bankroll']:p.active?dollars(nextStates[j].bank):null});
        for (const field of ['Stake','DrawStake','Return','DrawReturn','Net']) row[id+field]=bet.eligible?dollars(amounts[id+field]):null;
      });
      states=nextStates; Object.assign(sums,nextSums);
      row.net=dollars(amounts.net); row.cumulative=dollars(sums.net);
      if (c.globals.profitTarget>0 && sums.net>=c.globals.profitTarget) stop='Stopped: profit target';
      if (c.globals.lossLimit>0 && sums.net<=-c.globals.lossLimit) stop='Stopped: loss limit';
      row.status=stop||'bet';
    } catch (error) {
      if (!error.message.startsWith('Arithmetic limit:')) throw error;
      stop=error.message; row.status=stop;
      configs.forEach((p,j)=>row[`p${j+1}State`]=p.active?'Stopped':'Inactive');
    }
  }
  if (validation.complete) {
    sumKeys.forEach(k=>totals[k]=dollars(sums[k]));
    configs.forEach((p,j)=>totals[`p${j+1}Bankroll`]=p.active?dollars(states[j].bank):null);
    result.status=stop||(rounds.length?'Complete':'Awaiting history');
  }
  return result;
}

module.exports={validateKickoff,simulateKickoff};
