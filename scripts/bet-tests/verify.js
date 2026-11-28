'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const ExcelJS = require('exceljs');
const { createWorkbook, readInputs, text } = require('./workbook');
const { presets } = require('./schema');
const { defaultScenario, simulate } = require('./engine');
const { GAME_META } = require('./history');
const { mappedCell, expandWorkbook } = require('./compact');
const { simulateKickoff } = require('./kickoff-engine');
const { VISIBLE } = require('./kickoff-formulas');
const execute = promisify(execFile);

function fixtures(game) {
  const outcomes = ['A', 'A', 'A', 'D', 'B', 'B', 'A', 'D', 'A', 'B', 'D', 'A', 'B', 'A', 'B', 'B', 'B', 'A'];
  const rounds = outcomes.map((outcome, i) => ({
    key: `r${i}`,
    timestamp: i + 1000,
    session: i < 6 ? 'session1' : 'session2',
    outcome,
    lossAll: ['kickoff', 'sicbo'].includes(game) && outcome === 'D',
    raw: 'quick',
    roundId: ''
  }));
  const configs = presets(defaultScenario, game).map(c => ({ ...c, confirmed: true, oddsA: 2.3, oddsB: 2.3, oddsD: 5.8 }));
  const base = configs[0];
  configs.push({
    ...base,
    id: 'Split',
    players: 2,
    sideMode: 'dual',
    unit: 0.01,
    bankroll1: 2,
    bankroll2: 2,
    drawOwner: 'split',
    drawMode: 'fixed',
    lanes: { ...base.lanes, D: { ...base.lanes.D, enabled: true, initial: 3 } }
  });
  configs.push({ ...base, id: 'Entry', players: 2, sideMode: 'fixed', lanes: { ...base.lanes, B: { ...base.lanes.B, startPaused: true } } });
  configs.push({ ...configs[2], id: 'Saved', drawMode: 'progression', lanes: { ...configs[2].lanes, D: { ...base.lanes.D, enabled: true, ladder: 'linear', winAction: 'down', winValue: 2, winPause: true, lossAction: 'up', lossValue: 1 } } });
  configs.push({ ...base, id: 'Override', sideMode: 'swap1' });
  configs.push({ ...base, id: 'CashStop', bankroll1: 1 });
  configs.push({ ...base, id: 'Target', profitTarget: 1 });
  configs.push({ ...configs[4], id: 'Commission', commissionD: 10, players: 2, sideMode: 'dual' });
  configs.push({ ...base, id: 'Custom', lanes: { ...base.lanes, A: { ...base.lanes.A, ladder: 'custom', custom: '1,2,3,5,8', winAction: 'up', winValue: 1, lossAction: 'down', lossValue: 2, cap: 5, capAction: 'repeat' } } });
  const condition = (source, metric, value, timing = 'after') => ({ source, metric, op: '>=', value, timing });
  const rules = [
    { scenario: 'Entry', id: 'blue-entry', enabled: true, priority: 1, lane: 'B', phase: 'entry', conditions: [condition('betA', 'losses', 1), condition('betA', 'stake', 1)], action: 'enter', amount: 1 },
    { scenario: 'Saved', id: 'resume', enabled: true, priority: 1, lane: 'D', phase: 'entry', conditions: [condition('observedD', 'losses', 2)], action: 'enter', amount: 1 },
    { scenario: 'Custom', id: 'third-win', enabled: true, priority: 1, lane: 'A', phase: 'stake', conditions: [condition('observedA', 'wins', 3, 'entering')], action: 'set', amount: 3 }
  ];
  const overrides = [
    { scenario: 'Override', key: 'r0', lane: 'A', units: 2, nextStep: 1 },
    { scenario: 'Override', key: 'r1', lane: 'A', units: 0, nextStep: null }
  ];
  return { rounds, configs, rules, overrides };
}

const kickoffFixture = () => {
  const rounds = 'AAAABBAABDBBAADBAAAAABDBAAD'.split('').map((outcome, i) => ({
    key: `k${i + 1}`,
    timestamp: i + 1,
    session: 'whole-history',
    outcome,
    lossAll: outcome === 'D',
    raw: '',
    roundId: ''
  }));
  const inputs = {
    globals: { payout: 1.0, drawPayout: 1.3, profitTarget: null, lossLimit: null },
    p1: {
      groupSize: 5,
      bankroll: 1000,
      start: 1,
      waitWin: 0,
      waitBust: 0,
      entryEvent: 'Always',
      entryStep: 'Any',
      entryMode: 'Start own group',
      afterWin: [null, null, null, null, null],
      afterLoss: [null, null, null, null, null],
      draw: [null, null, null, null, null],
      winAction: ['End group', 'End group', 'End group', 'End group', 'End group']
    },
    p2: {
      groupSize: 5,
      bankroll: null,
      start: null,
      waitWin: 0,
      waitBust: 0,
      entryEvent: 'Always',
      entryStep: 'Any',
      entryMode: 'Start own group',
      afterWin: [null, null, null, null, null],
      afterLoss: [null, null, null, null, null],
      draw: [null, null, null, null, null],
      winAction: ['End group', 'End group', 'End group', 'End group', 'End group']
    }
  };
  return { rounds, inputs };
};

function compareKickoff(data, expected, label) {
  assert.deepEqual(data['Test Options'].errors, [], `${label} option formula errors`);
  assert.deepEqual(data['Test Results'].errors, [], `${label} result formula errors`);
  assert.equal(data['Test Options'].values[37][1], expected.complete ? 'Ready' : expected.status, `${label} setup status`);
  assert.deepEqual(data['Test Results'].values[2].slice(0, 2), ['Status', expected.status], `${label} summary status`);
  assert.deepEqual(data['Test Results'].values[5].slice(0, VISIBLE.length), VISIBLE, `${label} visible columns`);
  const textKeys = [
    [3,'p1Group'],[4,'p1Position'],[5,'p1State'],[6,'p1EntryReason'],[7,'p1ColorResult'],[8,'p1GroupEnd'],[9,'p1WaitLeft'],
    [16,'p2Group'],[17,'p2Position'],[18,'p2State'],[19,'p2EntryReason'],[20,'p2ColorResult'],[21,'p2GroupEnd'],[22,'p2WaitLeft'],
    [31,'status'],[32,'key']
  ];
  const moneyKeys = [
    [10,'p1Stake'],[11,'p1DrawStake'],[12,'p1Return'],[13,'p1DrawReturn'],[14,'p1Net'],[15,'p1Bankroll'],
    [23,'p2Stake'],[24,'p2DrawStake'],[25,'p2Return'],[26,'p2DrawReturn'],[27,'p2Net'],[28,'p2Bankroll'],[29,'net'],[30,'cumulative']
  ];
  for (const r of expected.rows) {
    const row=data['Test Results'].values[r.index+5], val=col=>row[col]===''?null:row[col];
    for (const [col,key] of textKeys) assert.equal(val(col),r[key]??null,`${label} ${key} round ${r.index}`);
    for (const [col,key] of moneyKeys) {
      const actual=val(col),want=r[key];
      assert.equal(actual===null?null:Math.round(actual*100)||0,want===null?null:Math.round(want*100)||0,`${label} ${key} round ${r.index}`);
    }
  }
  const summary={net:'E3',p1Bankroll:'G3',p2Bankroll:'I3',p1Stake:'J4',p1Return:'K4',p1DrawStake:'L4',p1DrawReturn:'M4',p2Stake:'N4',p2Return:'O4',p2DrawStake:'P4',p2DrawReturn:'Q4'};
  for(const [key,address] of Object.entries(summary)){
    const match=address.match(/^([A-Z]+)(\d+)$/),col=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1,row=Number(match[2])-1;
    const cell=data['Test Results'].values[row][col],want=expected.totals[key];
    assert.equal(cell===''?null:(Math.round(cell*100)||0),want===null?null:(Math.round(want*100)||0),`${label} summary ${key}`);
  }
  if(!expected.rows.length && expected.complete) assert.equal(expected.status,'Awaiting history',`${label} empty history`);
}

async function verifyKickoffCalc(dir) {
  const {rounds,inputs}=kickoffFixture();
  const file=path.join(dir,'kickoff-groups.xlsx'),output=path.join(dir,'kickoff-groups.json');
  const calc=async(sets=[])=>{
    await execute('/usr/bin/python3',[path.join(__dirname,'verify-calc.py'),file,'--output',output,...sets.flatMap(edit=>['--set',edit])],{timeout:180000,maxBuffer:1024*1024});
    return JSON.parse(await fs.readFile(output,'utf8'));
  };
  await createWorkbook({game:'kickoff',rounds}).xlsx.writeFile(file);
  compareKickoff(await calc(),simulateKickoff(rounds,{}),'Kickoff blank');
  compareKickoff(await calc(['Test Options!B5=1','Test Options!B6=1.3','Test Options!B12=1000','Test Options!B13=1']),simulateKickoff(rounds,inputs),'Kickoff entered core');
  const positional=structuredClone(inputs);
  positional.p1.afterWin=[3,5,7,9,null]; positional.p1.afterLoss=[2,4,8,16,null];
  positional.p1.winAction.fill('Continue group');
  const dual=structuredClone(positional);
  Object.assign(dual.p2,{bankroll:1000,start:1});dual.globals.drawPayout=2.5;dual.p1.draw[0]=.03;dual.p2.draw[0]=.05;
  const scenarios=[
    positional,dual,
    {...positional,p1:{...positional.p1,groupSize:6,afterLoss:[2,4,8,16,32]}},
    {...positional,p1:{...positional.p1,waitWin:5,waitBust:5}},
    {...dual,p2:{...dual.p2,entryEvent:'Loss',entryStep:2,entryMode:'One matching bet'}},
    {...dual,globals:{...dual.globals,profitTarget:2}},
    {...dual,globals:{...dual.globals,lossLimit:2}},
    {...inputs,p1:{...inputs.p1,bankroll:.5}}
  ];
  for(const [index,input]of scenarios.entries()) {
    await createWorkbook({game:'kickoff',rounds,inputs:input}).xlsx.writeFile(file);
    compareKickoff(await calc(),simulateKickoff(rounds,input),`Kickoff scenario ${index+1}`);
  }
  return rounds.length*(scenarios.length+2);
}


async function verify({ directory, keep = false } = {}) {
  const dir = directory || (await fs.mkdtemp(path.join(os.tmpdir(), 'bet-verify-')));
  await fs.mkdir(dir, { recursive: true });
  let total = 0;
  try {
    for (const game of ['kickoff', 'sicbo', 'teenpatti', 'baccarat']) {
      if (game === 'kickoff') {
        total += await verifyKickoffCalc(dir);
        console.log('kickoff: numeric Calc / independent simulator match');
        continue;
      }
      const { rounds, configs, rules, overrides } = fixtures(game);
      const workbook = createWorkbook({
        game,
        rounds,
        scenarios: configs,
        rules,
        overrides,
        capacity: rounds.length + 1,
        ruleSlots: 2
      });
      const file = path.join(dir, `${game}.xlsx`);
      await workbook.xlsx.writeFile(file);
      const output = path.join(dir, `${game}.json`);
      await execute('/usr/bin/python3', [path.join(__dirname, 'verify-calc.py'), file, '--output', output], {
        timeout: 180000,
        maxBuffer: 1024 * 1024
      });
      const data = JSON.parse(await fs.readFile(output, 'utf8'));
      assert.deepEqual(data.sheetNames, ['Results', 'Configurations', 'Config Results']);
      assert.deepEqual(data['Config Results'].errors, [], `${game} visible results errors`);
      assert.deepEqual(data.Comparison.errors, [], `${game} comparison errors`);
      for (const [index, config] of configs.entries()) {
        const expected = simulate(rounds, config, rules.filter(r => r.scenario === config.id), overrides.filter(o => o.scenario === config.id));
        const sheet = data[config.id];
        assert.ok(sheet, `Missing result sheet for ${config.id}`);
        assert.deepEqual(sheet.errors, [], `${game}/${config.id} Calc errors`);
        for (const [i, r] of expected.rows.entries()) {
          const row = sheet.values[i + 2];
          assert.deepEqual(row.slice(13, 16), ['A', 'B', 'D'].map(k => r.bets[k]), `${game}/${config.id} bets round ${i + 1}`);
          assert.deepEqual(row.slice(16, 18), r.drawAlloc, `${game}/${config.id} draw allocation round ${i + 1}`);
          assert.equal(Math.round(row[20] * 100), r.staked, `${game}/${config.id} stake round ${i + 1}`);
          assert.equal(Math.round(row[21] * 100), r.returned, `${game}/${config.id} return round ${i + 1}`);
          assert.equal(Math.round(row[22] * 100), r.net, `${game}/${config.id} net round ${i + 1}`);
          assert.deepEqual(row.slice(24, 26).map(v => Math.round(v * 100)), r.after, `${game}/${config.id} cash round ${i + 1}`);
          total++;
        }
        const row = data.Comparison.values[index + 1];
        assert.equal(Math.round(row[3] * 100), expected.summary.net);
        assert.equal(Math.round(row[8] * 100), expected.summary.staked);
        assert.equal(Math.round(row[12] * 100), expected.summary.drawdown);
      }
      console.log(`${game}: Calc / independent simulator match`);
    }
    console.log(`CALC_VERIFIED ${total} rows; four games; numeric Kickoff settings edit recalculates`);
    return total;
  } finally {
    if (!directory && !keep) await fs.rm(dir, { recursive: true, force: true });
  }
}

async function verifyGenerated(directory = path.resolve('bet tests')) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'bet-verify-generated-'));
  let checked = 0;
  try {
    for (const game of ['kickoff', 'sicbo', 'teenpatti', 'baccarat']) {
      const meta = GAME_META[game], name = meta.file.replace('_Results.xlsx', '_Tests');
      const target = path.join(directory, `${name}.xlsx`),
        output = path.join(temp, `${game}.json`);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(target);
      if (game === 'kickoff') {
        const resultsSheet = wb.getWorksheet('Results'), rounds = [];
        for (let i = 2; i <= resultsSheet.rowCount; i++) {
          const values = Array.from({ length: 9 }, (_, n) => text(resultsSheet.getCell(i, n + 1)));
          if (!values[0]) continue;
          rounds.push({ key: String(values[0]), timestamp: Number(values[1]), session: String(values[2]), outcome: String(values[3]), lossAll: values[4] === true || values[4] === 1, raw: String(values[5]), roundId: String(values[6]), site: String(values[7]), sourceIndex: Number(values[8]) });
        }
        await execute('/usr/bin/python3', [path.join(__dirname, 'verify-calc.py'), target, '--output', output], { timeout: 300000, maxBuffer: 1024 * 1024 });
        const actual = JSON.parse(await fs.readFile(output, 'utf8')), inputs = readInputs(wb, 'kickoff');
        compareKickoff(actual, simulateKickoff(rounds, inputs), `${name} generated workbook`);
        checked += rounds.length;
        console.log(`${name}: generated workbook reconciled`);
        continue;
      }
      const inputs = readInputs(wb, game), history = expandWorkbook(wb).getWorksheet('Rounds'), rounds = [];
      for (let i = 2; i <= history.rowCount; i++) {
        const values = Array.from({ length: 7 }, (_, n) => text(history.getCell(i, n + 1)));
        if (!values[0]) continue;
        rounds.push({ key: String(values[0]), timestamp: Number(values[1]), session: String(values[2]), outcome: String(values[3]), lossAll: values[4] === true || values[4] === 1, raw: String(values[5]), roundId: String(values[6]) });
      }
      await execute('/usr/bin/python3', [path.join(__dirname, 'verify-calc.py'), target, '--output', output], { timeout: 300000, maxBuffer: 1024 * 1024 });
      const actual = JSON.parse(await fs.readFile(output, 'utf8'));
      assert.deepEqual(actual.Comparison.errors, [], `Formula errors in generated ${name}`);
      for (const config of inputs.scenarios) {
        const expected = simulate(rounds, config, inputs.rules.filter(r => r.scenario === config.id), inputs.overrides.filter(o => o.scenario === config.id));
        const sheet = actual[config.id];
        assert.deepEqual(sheet.errors, [], `${game}/${config.id} formula errors`);
        for (const [index, r] of expected.rows.entries()) {
          const row = sheet.values[index + 2];
          assert.deepEqual(row.slice(13, 16), ['A', 'B', 'D'].map(k => r.bets[k]), `${game}/${config.id} bets at ${r.index}`);
          assert.deepEqual(row.slice(16, 18), r.drawAlloc, `${game}/${config.id} draw allocations at ${r.index}`);
          assert.equal(Math.round(row[20] * 100), r.staked, `${game}/${config.id} stakes at ${r.index}`);
          assert.equal(Math.round(row[21] * 100), r.returned, `${game}/${config.id} returns at ${r.index}`);
          assert.equal(Math.round(row[22] * 100), r.net, `${game}/${config.id} net at ${r.index}`);
          assert.deepEqual(row.slice(24, 26).map(v => Math.round(v * 100)), r.after, `${game}/${config.id} bankroll at ${r.index}`);
          checked++;
        }
      }
      console.log(`${name}: generated workbook reconciled`);
    }
    console.log(`GENERATED_CALC_VERIFIED ${checked} real-history rows`);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

module.exports = { verify, verifyGenerated, fixtures, kickoffFixture, compareKickoff };
if (require.main === module) {
  const generated = process.argv.includes('--generated');
  const action = generated ? verifyGenerated() : verify();
  action.catch(error => {
    console.error(error);
    process.exit(1);
  });
}
