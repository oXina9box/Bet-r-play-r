'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { simulateKickoff, validateKickoff } = require('../scripts/bet-tests/kickoff-engine');
const { createKickoffWorkbook, readKickoffInputs, defaultKickoffInputs, MARKER } = require('../scripts/bet-tests/kickoff');
const { createWorkbook, readInputs } = require('../scripts/bet-tests/workbook');
const { generate, convertFile } = require('../scripts/bet-tests/cli');

const rounds = text =>
  [...text].map((outcome, i) => ({
    key: `r${i}`,
    timestamp: 1000 + i,
    session: 'one',
    outcome,
    lossAll: outcome === 'D',
    raw: '',
    roundId: ''
  }));

function baseInputs(overrides = {}) {
  const def = defaultKickoffInputs();
  def.globals.payout = 1.0;
  def.p1.bankroll = 100;
  def.p1.start = 1;
  return {
    globals: { ...def.globals, ...(overrides.globals || {}) },
    p1: { ...def.p1, ...(overrides.p1 || {}) },
    p2: { ...def.p2, ...(overrides.p2 || {}) }
  };
}

test('Gate 1: position mapping, win reset, loss progression', () => {
  const c = baseInputs({
    p1: {
      groupSize: 5,
      bankroll: 100,
      start: 1,
      afterLoss: [2, 4, 8, 16, null],
      afterWin: [3, 5, 7, 9, null],
      waitWin: 0,
      waitBust: 0,
      winAction: ['End group', 'End group', 'End group', 'End group', 'End group']
    }
  });
  const res = simulateKickoff(rounds('BBAA'), c);
  assert.equal(res.status, 'Complete');
  assert.deepEqual(res.rows.map(r => r.p1Stake), [1, 2, 4, 7]);
  assert.deepEqual(res.rows.map(r => r.p1Position), [1, 2, 3, 1]);
  assert.deepEqual(res.rows.map(r => r.p1Bankroll), [99, 97, 101, 108]);
  assert.deepEqual(res.rows.map(r => r.p1Group), [1, 1, 1, 2]);
  assert.deepEqual(res.rows.map(r => r.p1GroupEnd), [null, null, 'Win', 'Win']);
});

test('Gate 2: continue versus end group on win', () => {
  const c = baseInputs({
    p1: {
      groupSize: 5,
      bankroll: 100,
      start: 1,
      afterLoss: [2, 4, 8, 16, null],
      afterWin: [3, 5, 7, 9, null],
      waitWin: 0,
      waitBust: 0,
      winAction: ['Continue group', 'Continue group', 'Continue group', 'Continue group', 'Continue group']
    }
  });
  const res = simulateKickoff(rounds('AAAAA'), c);
  assert.deepEqual(res.rows.map(r => r.p1Position), [1, 2, 3, 4, 1]);
  assert.deepEqual(res.rows.map(r => r.p1Stake), [1, 3, 5, 7, 9]);
  assert.deepEqual(res.rows.map(r => r.p1Group), [1, 1, 1, 1, 2]);
  assert.deepEqual(res.rows.map(r => r.p1GroupEnd), [null, null, null, 'Win', null]);

  // Change first win action to End group
  c.p1.winAction[0] = 'End group';
  const res2 = simulateKickoff(rounds('AAAAA'), c);
  assert.deepEqual(res2.rows.slice(0, 2).map(r => r.p1Position), [1, 1]);
});

test('Gate 3: group 5 versus group 6 and fifth position activation', () => {
  const g5 = baseInputs({
    p1: {
      groupSize: 5,
      bankroll: 100,
      start: 1,
      afterLoss: [2, 4, 8, 16, 32],
      afterWin: [null, null, null, null, null],
      waitWin: 0,
      waitBust: 0
    }
  });
  const res5 = simulateKickoff(rounds('BBBBBB'), g5);
  assert.deepEqual(res5.rows.map(r => r.p1Position), [1, 2, 3, 4, 1, 2]);
  assert.equal(res5.rows[3].p1GroupEnd, 'Bust');
  assert.equal(res5.rows[3].p1Stake, 8);
  assert.equal(res5.rows[4].p1Stake, 16);

  // Group 6
  const g6 = baseInputs({
    p1: {
      groupSize: 6,
      bankroll: 100,
      start: 1,
      afterLoss: [2, 4, 8, 16, 32],
      afterWin: [null, null, null, null, null],
      waitWin: 0,
      waitBust: 0
    }
  });
  const res6 = simulateKickoff(rounds('BBBBBB'), g6);
  assert.deepEqual(res6.rows.map(r => r.p1Position), [1, 2, 3, 4, 5, 1]);
  assert.equal(res6.rows[4].p1GroupEnd, 'Bust');
  assert.equal(res6.rows[4].p1Stake, 16);
  assert.equal(res6.rows[5].p1Stake, 32);
});

test('Gate 4: wait after win and wait after bust range 0..5', () => {
  for (let n = 0; n <= 5; n++) {
    // Win wait
    const winWaitInputs = baseInputs({
      p1: {
        groupSize: 5,
        bankroll: 100,
        start: 1,
        afterWin: [3, null, null, null, null],
        waitWin: n,
        waitBust: 0
      }
    });
    const winHistory = rounds('A' + 'B'.repeat(n + 2));
    const winRes = simulateKickoff(winHistory, winWaitInputs);
    for (let k = 1; k <= n; k++) {
      assert.equal(winRes.rows[k].p1State, 'Waiting after win');
      assert.equal(winRes.rows[k].p1Stake, null);
      assert.equal(winRes.rows[k].p1WaitLeft, n - k + 1);
    }
    assert.equal(winRes.rows[n + 1].p1State, 'bet');
    assert.equal(winRes.rows[n + 1].p1Stake, 3);

    // Bust wait
    const bustWaitInputs = baseInputs({
      p1: {
        groupSize: 5,
        bankroll: 100,
        start: 1,
        afterLoss: [2, 4, 8, 16, null],
        waitWin: 0,
        waitBust: n
      }
    });
    const bustHistory = rounds('BBBB' + 'A'.repeat(n + 2));
    const bustRes = simulateKickoff(bustHistory, bustWaitInputs);
    assert.equal(bustRes.rows[3].p1GroupEnd, 'Bust');
    for (let k = 1; k <= n; k++) {
      assert.equal(bustRes.rows[3 + k].p1State, 'Waiting after bust');
      assert.equal(bustRes.rows[3 + k].p1Stake, null);
      assert.equal(bustRes.rows[3 + k].p1WaitLeft, n - k + 1);
    }
    assert.equal(bustRes.rows[4 + n].p1State, 'bet');
    assert.equal(bustRes.rows[4 + n].p1Stake, 16);
  }

  // Reject invalid waits
  for (const bad of [-1, 6, 1.5, 'text']) {
    const badCfg = baseInputs({ p1: { waitWin: bad } });
    assert.equal(validateKickoff(badCfg).status, 'Invalid input');
  }
});

test('Gate 5: all cross-player entry modes and trigger evaluation', () => {
  const history = rounds('BBABABBB');
  const modes = ['Start own group', 'One matching bet', 'Stay active after entry'];

  // 1. Start own group
  const cStart = baseInputs({
    p1: {
      groupSize: 5,
      bankroll: 100,
      start: 1,
      afterLoss: [2, 4, 8, 16, null],
      entryEvent: 'Always'
    },
    p2: {
      groupSize: 5,
      bankroll: 1000,
      start: 10,
      entryEvent: 'Loss',
      entryStep: 2,
      entryMode: 'Start own group',
      winAction: ['End group', 'End group', 'End group', 'End group', 'End group']
    }
  });
  const resStart = simulateKickoff(history, cStart);
  assert.equal(resStart.rows[1].p2State, 'Waiting for other player');
  assert.equal(resStart.rows[2].p2State, 'bet');
  assert.equal(resStart.rows[2].p2Position, 1);
  assert.equal(resStart.rows[3].p2State, 'bet');
  assert.equal(resStart.rows[3].p2Position, 2);
  assert.equal(resStart.rows[3].p2GroupEnd, 'Win');
  assert.equal(resStart.rows[4].p2State, 'Waiting for other player');
  assert.equal(resStart.rows[5].p2State, 'Waiting for other player');
  assert.equal(resStart.rows[6].p2State, 'Waiting for other player');
  assert.equal(resStart.rows[7].p2State, 'bet');
  assert.equal(resStart.rows[7].p2Position, 1);

  // 2. One matching bet
  const cOne = structuredClone(cStart);
  cOne.p2.entryMode = 'One matching bet';
  const resOne = simulateKickoff(history, cOne);
  assert.deepEqual(
    resOne.rows.map(r => r.p2State === 'bet'),
    [false, false, true, false, false, false, false, true]
  );
  assert.equal(resOne.rows[2].p2Position, 1);
  assert.equal(resOne.rows[7].p2Position, 2);

  // 3. Stay active after entry
  const cStay = structuredClone(cStart);
  cStay.p2.entryMode = 'Stay active after entry';
  const resStay = simulateKickoff(history, cStay);
  assert.deepEqual(
    resStay.rows.map(r => r.p2State === 'bet'),
    [false, false, true, true, true, true, true, true]
  );

  // Two gated players without an initiating event stay idle
  const cGated = baseInputs({
    p1: { entryEvent: 'Win', entryStep: 'Any', entryMode: 'Start own group', start: 1, bankroll: 100 },
    p2: { entryEvent: 'Win', entryStep: 'Any', entryMode: 'Start own group', start: 1, bankroll: 100 }
  });
  const resGated = simulateKickoff(rounds('AAA'), cGated);
  assert.ok(resGated.rows.every(r => r.p1State === 'Waiting for other player' && r.p2State === 'Waiting for other player'));
});

test('Gate 9: validators enforce money, inactive positions, triggers, and payout requirements', () => {
  const ready = baseInputs();
  const invalids = [
    { p1: { start: -0.01 } }, { p1: { start: 1.001 } }, { p1: { afterLoss: [-1] } },
    { p1: { draw: ['text'] } }, { p1: { groupSize: 4 } }, { p1: { waitBust: 6 } },
    { p1: { winAction: ['continue'] } }, { p1: { entryEvent: 'Other' } },
    { p1: { entryEvent: 'Loss', entryMode: 'Immediate' } }, { p1: { entryEvent: 'Loss', entryStep: 6 } }
  ];
  for (const patch of invalids) assert.equal(validateKickoff(baseInputs(patch)).status, 'Invalid input', JSON.stringify(patch));
  const inactiveFifth = baseInputs({ p1: { afterLoss: [null, null, null, null, -8], draw: [null, null, null, null, 'bad'], winAction: [null, null, null, null, 'bad'] } });
  assert.equal(validateKickoff(inactiveFifth).status, 'Ready');
  const requiresStart = baseInputs({ p1: { start: null, afterWin: [1] } });
  assert.equal(validateKickoff(requiresStart).status, 'Setup incomplete');
  const missingColorPayout = baseInputs({ globals: { payout: null } });
  assert.equal(validateKickoff(missingColorPayout).status, 'Setup incomplete');
  const missingDrawPayout = baseInputs({ globals: { drawPayout: null }, p1: { start: null, draw: [1] } });
  assert.equal(validateKickoff(missingDrawPayout).status, 'Setup incomplete');
});
test('Kickoff empty string means blank for sequencing; invalid enum case stays invalid', () => {
  const blank = baseInputs({ p1: { afterLoss: [''], afterWin: [''], start: 1 } });
  assert.deepEqual(simulateKickoff(rounds('BB'), blank).rows.map(row => row.p1Stake), [1, 1]);
  for (const patch of [{ p1: { entryEvent: 'loss' } }, { p1: { entryEvent: 'Loss', entryStep: 'any' } }, { p1: { winAction: ['end group'] } }]) {
    assert.equal(validateKickoff(baseInputs(patch)).status, 'Invalid input', JSON.stringify(patch));
  }
});

test('Gate 10: triggers in both directions use only completed rows; waits discard matches', () => {
  for (const mirrored of [false, true]) {
    const source = mirrored ? 'p2' : 'p1', dependent = mirrored ? 'p1' : 'p2';
    const invert = text => mirrored ? text.replace(/[AB]/g, side => side === 'A' ? 'B' : 'A') : text;
    const input = baseInputs({
      [source]: { bankroll: 1000, start: 1, afterLoss: [2, 4, 8, 16, null] },
      [dependent]: { bankroll: 1000, start: 10, entryEvent: 'Loss', entryStep: 2, entryMode: 'One matching bet' }
    });
    const losses = simulateKickoff(rounds(invert('BBABABBB')), input);
    assert.deepEqual(losses.rows.map(row => row[dependent + 'Position']), [null, null, 1, null, null, null, null, 2]);
    input[dependent].entryEvent = 'Win'; input[dependent].entryStep = 'Any';
    assert.equal(simulateKickoff(rounds(invert('AA')), input).rows[1][dependent + 'EntryReason'], 'Trigger match');
    input[dependent].entryEvent = 'Bust';
    const bust = simulateKickoff(rounds(invert('BBBBBB')), input).rows;
    assert.equal(bust[3][source + 'GroupEnd'], 'Bust');
    assert.equal(bust[4][dependent + 'State'], 'bet');
  }
  const waits = baseInputs({
    p1: { bankroll: 1000, start: 1 },
    p2: { bankroll: 1000, start: 1, entryEvent: 'Win', entryMode: 'One matching bet', waitWin: 2 }
  });
  assert.deepEqual(simulateKickoff(rounds('ABABAA'), waits).rows.filter(r => r.p2State === 'bet').map(r => r.index), [2, 6]);
  const both = baseInputs({
    p1: { bankroll: 100, start: 1, entryEvent: 'Loss' },
    p2: { bankroll: 100, start: 1, entryEvent: 'Loss' }
  });
  assert.ok(simulateKickoff(rounds('AAAB'), both).rows.every(r => r.p1State === 'Waiting for other player' && r.p2State === 'Waiting for other player'));
});

test('Gate 11: funding, settlement targets, arithmetic overflow and atomic stop', () => {
  const target = baseInputs({ globals: { payout: 1, profitTarget: 1 }, p1: { start: 1 } });
  const hit = simulateKickoff(rounds('AAA'), target);
  assert.equal(hit.rows[0].status, 'Stopped: profit target');
  assert.equal(hit.rows[1].p1State, 'Stopped');
  const limit = baseInputs({ globals: { payout: 1, lossLimit: 1 }, p1: { start: 1 } });
  assert.equal(simulateKickoff(rounds('BBB'), limit).status, 'Stopped: loss limit');
  const overflow = baseInputs({
    p1: { bankroll: Number.MAX_SAFE_INTEGER / 100, start: Number.MAX_SAFE_INTEGER / 100 },
    p2: { bankroll: 100, start: 1 }
  });
  const overflowResult = simulateKickoff(rounds('AB'), overflow);
  assert.equal(overflowResult.status, 'Arithmetic limit: unsafe currency amount');
  assert.equal(overflowResult.rows[0].p1Stake, null);
  assert.equal(overflowResult.rows[0].p2Stake, null);
  assert.equal(overflowResult.totals.p1Net, 0);
  const empty = simulateKickoff([], baseInputs());
  assert.equal(empty.status, 'Awaiting history');
  assert.deepEqual(empty.rows, []);
});


test('Gate 6: independent Draw funding and settlement', () => {
  const c = baseInputs({
    globals: { payout: 1.0, drawPayout: 2.5 },
    p1: { groupSize: 5, bankroll: 100, start: 1, draw: [0.03, null, null, null, null] },
    p2: { groupSize: 5, bankroll: 100, start: 1, draw: [0.05, null, null, null, null] }
  });
  const res = simulateKickoff(rounds('D'), c);
  assert.equal(res.status, 'Complete');
  const r0 = res.rows[0];
  assert.equal(r0.p1Stake, 1);
  assert.equal(r0.p2Stake, 1);
  assert.equal(r0.p1DrawReturn, 0.11);
  assert.equal(r0.p2DrawReturn, 0.18);
  assert.equal(r0.p1Net, -0.92);
  assert.equal(r0.p2Net, -0.87);
  assert.equal(r0.p1Bankroll, 99.08);
  assert.equal(r0.p2Bankroll, 99.13);
  assert.equal(r0.net, -1.79);

  // P2 bankroll 1 with scheduled 1.05 must stop before either settles
  c.p2.bankroll = 1.0;
  const resStop = simulateKickoff(rounds('D'), c);
  assert.equal(resStop.status, 'Stopped: insufficient bankroll');
  assert.equal(resStop.rows[0].p1Stake, null);
  assert.equal(resStop.rows[0].p2Stake, null);
  assert.equal(resStop.totals.p1Bankroll, 100);
  assert.equal(resStop.totals.p2Bankroll, 1);
});

test('Gate 7: blank, zero, and inactive boundaries', () => {
  // Blank next wager repeats prior amount
  const cRepeat = baseInputs({
    p1: { groupSize: 5, bankroll: 100, start: 1, afterLoss: [null, null, null, null, null] }
  });
  const resRepeat = simulateKickoff(rounds('BB'), cRepeat);
  assert.deepEqual(resRepeat.rows.map(r => r.p1Stake), [1, 1]);

  // Explicit zero sits out
  const cZero = baseInputs({
    p1: { groupSize: 5, bankroll: 100, start: 1, afterLoss: [0, null, null, null, null] }
  });
  const resZero = simulateKickoff(rounds('BB'), cZero);
  assert.deepEqual(resZero.rows.map(r => [r.p1Stake, r.p1State]), [[1, 'bet'], [0, 'bet']]);

  // Draw-only player works
  const cDrawOnly = baseInputs({
    globals: { payout: 1.0, drawPayout: 2.0 },
    p1: { groupSize: 5, bankroll: 100, start: 0, draw: [1, 2, 3, 4, null] },
    p2: { bankroll: null, start: null }
  });
  assert.equal(validateKickoff(cDrawOnly).status, 'Ready');
  const resDrawOnly = simulateKickoff(rounds('DD'), cDrawOnly);
  assert.equal(resDrawOnly.rows[0].p1DrawStake, 1);
  assert.equal(resDrawOnly.rows[1].p1DrawStake, 2);

  // Both blank -> Setup incomplete
  assert.equal(validateKickoff({}).status, 'Setup incomplete');

  // Fully blank P2 does not block P1
  const cSolo = baseInputs({ p2: { bankroll: null, start: null } });
  assert.equal(validateKickoff(cSolo).status, 'Ready');

  // Empty history -> Awaiting history
  assert.equal(simulateKickoff([], cSolo).status, 'Awaiting history');
});

test('Gate 8: persistence and workbook round-trip', async () => {
  const wb = createKickoffWorkbook({ rounds: rounds('AB'), inputs: defaultKickoffInputs() });
  assert.equal(wb.getWorksheet('Test Options').getCell('Z1').value, MARKER);
  assert.deepEqual(wb.worksheets.map(s => s.name), ['Results', 'Test Options', 'Test Results']);

  const inputs = defaultKickoffInputs();
  inputs.globals.payout = 1;
  inputs.globals.drawPayout = 2.5;
  inputs.globals.profitTarget = 0;
  inputs.p1.bankroll = 100;
  inputs.p1.start = 1;
  inputs.p1.afterWin[0] = 0;
  inputs.p1.afterLoss[1] = 4.25;
  inputs.p1.draw[0] = 0;
  inputs.p1.afterWin[4] = 0;
  inputs.p1.groupSize = 6;
  inputs.p1.waitBust = 5;
  inputs.p1.entryEvent = 'Loss';
  inputs.p1.entryStep = 3;
  inputs.p1.entryMode = 'Stay active after entry';
  inputs.p1.winAction[4] = 'Continue group';
  inputs.p2.bankroll = 250;
  inputs.p2.start = 2;
  inputs.p2.afterLoss[4] = 32;
  inputs.p2.draw[4] = 0.07;
  inputs.p2.winAction[4] = 'End group';
  const populated = createKickoffWorkbook({ rounds: rounds('AB'), inputs });
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await populated.xlsx.writeBuffer());
  assert.deepEqual(readKickoffInputs(saved), inputs);
  const { INPUT_LAYOUT } = require('../scripts/bet-tests/kickoff');
  const fifthInput = createKickoffWorkbook({ rounds: rounds('A'), inputs: { ...inputs, p1: { ...inputs.p1, groupSize: 5 } } });
  const odsFile = path.join(os.tmpdir(), `kickoff-roundtrip-${process.pid}.xlsx`);
  const odsData = await populated.xlsx.writeBuffer();
  await fs.writeFile(odsFile, odsData);
  const ods = await convertFile(odsFile, 'ods', os.tmpdir());
  const odsXlsx = await convertFile(ods, 'xlsx', os.tmpdir());
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.readFile(odsXlsx);
  assert.deepEqual(readKickoffInputs(reopened), inputs);
  await Promise.all([fs.rm(odsFile, { force: true }), fs.rm(ods, { force: true }), fs.rm(odsXlsx, { force: true })]);
  const fifthValues = readKickoffInputs(fifthInput);
  assert.equal(fifthValues.p1.afterWin[4], 0);
  assert.equal(fifthValues.p2.afterLoss[4], 32);
  assert.equal(fifthValues.p2.draw[4], 0.07);
  for (const address of [...INPUT_LAYOUT.p1.afterWin, ...INPUT_LAYOUT.p1.afterLoss, ...INPUT_LAYOUT.p1.draw, ...INPUT_LAYOUT.p2.afterWin, ...INPUT_LAYOUT.p2.afterLoss, ...INPUT_LAYOUT.p2.draw]) {
    assert.notEqual(fifthInput.getWorksheet('Test Options').getCell(address).protection?.locked, true, address);
  }
});

test('Gate 12: invalid setup suppresses all player results', () => {
  const invalid = baseInputs({ p1: { start: -1 } });
  const result = simulateKickoff(rounds('A'), invalid);
  assert.equal(result.status, 'Invalid input');
  assert.equal(result.rows[0].p1State, null);
  assert.equal(result.rows[0].p1Bankroll, null);
  assert.equal(result.rows[0].p2State, null);
});

test('Calc recalculates all group controls and preserves XLSX/ODS refresh and archives', {skip:process.env.BET_TEST_CALC!=='1'}, async () => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kickoff-v4-calc-'));
  const {promisify}=require('node:util'),{execFile}=require('node:child_process'),exec=promisify(execFile);
  const {compareKickoff}=require('../scripts/bet-tests/verify');
  const {INPUT_LAYOUT}=require('../scripts/bet-tests/kickoff');
  const file=path.join(dir,'scenario.xlsx'),output=path.join(dir,'values.json');
  let cases=0;
  const calc=async(target=file,edits={},save=false)=>{
    await exec('/usr/bin/python3',['scripts/bet-tests/verify-calc.py',target,'--output',output,
      ...Object.entries(edits).flatMap(([address,value])=>['--set',`Test Options!${address}=${JSON.stringify(value)}`]),...(save?['--save']:[])],{timeout:180000});
    return JSON.parse(await fs.readFile(output,'utf8'));
  };
  const check=async(text,input,vectors={})=>{
    await createKickoffWorkbook({rounds:rounds(text),inputs:input}).xlsx.writeFile(file);
    const actual=await calc();
    compareKickoff(actual,simulateKickoff(rounds(text),input),`Calc case ${++cases}`);
    const columns={p1Position:4,p2Position:17,p1Stake:10,p2Stake:23,p1Bankroll:15,p2Bankroll:28,p1GroupEnd:8,p2GroupEnd:21,p1DrawReturn:13,p2DrawReturn:26};
    for(const [key,expected]of Object.entries(vectors))
      assert.deepEqual(actual['Test Results'].values.slice(6,6+text.length).map(row=>row[columns[key]]===''?null:row[columns[key]]),expected,key);
    return actual;
  };
  try {
    const positional=baseInputs({p1:{bankroll:1000,afterLoss:[2,4,8,16,32],afterWin:[3,5,7,9,11]}});
    const mapping=structuredClone(positional);mapping.p1.bankroll=100;
    await check('BBAA',mapping,{p1Stake:[1,2,4,7],p1Position:[1,2,3,1],p1Bankroll:[99,97,101,108]});
    const continued=structuredClone(positional);continued.p1.winAction.fill('Continue group');
    await check('AAAAA',continued,{p1Position:[1,2,3,4,1],p1Stake:[1,3,5,7,9]});
    const ended=structuredClone(continued);ended.p1.winAction[0]='End group';
    let actual=await calc(file,{E23:'End group'});
    compareKickoff(actual,simulateKickoff(rounds('AAAAA'),ended),'Live action edit without regeneration');
    assert.deepEqual(actual['Test Results'].values.slice(6,8).map(row=>row[4]),[1,1]);
    await check('BBBBBB',positional,{p1Position:[1,2,3,4,1,2],p1GroupEnd:[null,null,null,'Bust',null,null]});
    const inactiveFifth=structuredClone(positional);inactiveFifth.p1.afterLoss[4]=-99;inactiveFifth.p1.draw[4]='unused';inactiveFifth.p1.winAction[4]='unused';
    actual=await calc(file,{C27:-99,D27:'unused',E27:'unused'});
    compareKickoff(actual,simulateKickoff(rounds('BBBBBB'),inactiveFifth),'Inactive fifth inputs ignored live');
    const six=structuredClone(positional);six.p1.groupSize=6;
    actual=await calc(file,{B11:6});
    compareKickoff(actual,simulateKickoff(rounds('BBBBBB'),six),'Group six activated live');
    assert.deepEqual(actual['Test Results'].values.slice(6,12).map(row=>row[4]),[1,2,3,4,5,1]);
    for(let n=0;n<=5;n++) {
      for(const event of ['win','bust']) {
        const input=structuredClone(positional);input.p1.waitWin=event==='win'?n:0;input.p1.waitBust=event==='bust'?n:0;
        const prefix=event==='win'?'A':'BBBB',text=prefix+'A'.repeat(n+2);
        actual=await check(text,input);
        const skipped=actual['Test Results'].values.slice(6+prefix.length,6+prefix.length+n);
        assert.deepEqual(skipped.map(row=>row[5]),Array(n).fill(event==='win'?'Waiting after win':'Waiting after bust'));
        assert.deepEqual(skipped.map(row=>row[9]),Array.from({length:n},(_,i)=>n-i));
      }
    }
    for(const mirrored of [false,true]) {
      const source=mirrored?'p2':'p1',dependent=mirrored?'p1':'p2';
      const invert=text=>mirrored?text.replace(/[AB]/g,side=>side==='A'?'B':'A'):text;
      for(const [mode,betRows]of [['Start own group',[3,4,8]],['One matching bet',[3,8]],['Stay active after entry',[3,4,5,6,7,8]]]) {
        const input=baseInputs({[source]:{bankroll:1000,start:1,afterLoss:[2,4,8,16,null]},[dependent]:{bankroll:1000,start:10,entryEvent:'Loss',entryStep:'2',entryMode:mode}});
        actual=await check(invert('BBABABBB'),input);
        assert.deepEqual(actual['Test Results'].values.slice(6,14).flatMap((row,i)=>row[dependent==='p1'?5:18]==='bet'?[i+1]:[]),betRows);
      }
      for(const [event,text,step,first]of [['Win','AA','Any',2],['Win','BBAA',3,4],['Bust','BBBBBB','Any',5],['Bust','BBBBBB',4,5]]) {
        const input=baseInputs({[source]:{bankroll:1000,start:1},[dependent]:{bankroll:1000,start:1,entryEvent:event,entryStep:step}});
        actual=await check(invert(text),input);
        assert.equal(actual['Test Results'].values[5+first][dependent==='p1'?5:18],'bet');
        assert.ok(actual['Test Results'].values.slice(6,5+first).every(row=>row[dependent==='p1'?5:18]==='Waiting for other player'));
      }
    }
    await check('ABABAA',baseInputs({p2:{bankroll:1000,start:1,entryEvent:'Win',entryMode:'One matching bet',waitWin:2}}),{p2Stake:[null,1,null,null,null,1]});
    await check('AABBAA',baseInputs({p1:{entryEvent:'Win'},p2:{bankroll:100,start:1,entryEvent:'Loss'}}),{p1Stake:Array(6).fill(null),p2Stake:Array(6).fill(null)});
    const draw=baseInputs({globals:{drawPayout:2.5},p1:{draw:[.03]},p2:{bankroll:100,start:1,draw:[.05]}});
    await check('D',draw,{p1DrawReturn:[.11],p2DrawReturn:[.18],p1Bankroll:[99.08],p2Bankroll:[99.13]});
    const unfunded=structuredClone(draw);unfunded.p2.bankroll=1;
    await check('D',unfunded,{p1Stake:[null],p2Stake:[null]});
    await check('BBBBB',baseInputs({p1:{afterLoss:[0,7,8,9,null],draw:[0,0,0,0,0]},p2:{bankroll:100,start:1,entryEvent:'Bust'}}),{p1Stake:[1,0,0,0,0],p1GroupEnd:[null,null,null,'Skipped',null],p2Stake:Array(5).fill(null)});
    await check('DDDDD',baseInputs({globals:{payout:null,drawPayout:2},p1:{start:0,draw:[1,2,3,4,null]}}),{p1Stake:[0,0,0,0,0]});
    await check('AB',baseInputs({p1:{afterWin:[''],afterLoss:['']}}),{p1Stake:[1,1]});
    for(const patch of [
      {globals:{payout:null}}, {p1:{bankroll:null}}, {p1:{start:-1}}, {p2:{afterLoss:[-1]}},
      {p1:{waitWin:-1}}, {p1:{waitWin:6}}, {p1:{waitBust:1.5}}, {p1:{waitBust:'text'}},
      {p1:{entryEvent:'loss'}}, {p1:{entryEvent:'Loss',entryStep:'any'}}, {p1:{winAction:['end group']}},
      {p1:{entryEvent:'Always',entryStep:'ignored',entryMode:'ignored'}},
      {globals:{payout:Number.MAX_SAFE_INTEGER},p1:{start:2}},
      {globals:{profitTarget:1}}, {globals:{lossLimit:1}}
    ]) await check('ABA',baseInputs(patch));
    await check('AB',defaultKickoffInputs());
    actual=await check('',baseInputs());
    assert.equal(actual['Test Results'].values.length,6,'No phantom history row');

    const history=rounds('BBABABBB'),source=path.join(dir,'history.csv');
    await fs.writeFile(source,['Timestamp,Session ID,Result',...history.map(r=>`${r.timestamp},one,${r.outcome==='A'?'RED':'BLUE'}`),''].join('\n'));
    const controls=defaultKickoffInputs();
    controls.globals={payout:1,drawPayout:2.5,profitTarget:0,lossLimit:null};
    Object.assign(controls.p1,{bankroll:100,start:1,groupSize:6,waitWin:5,waitBust:2});
    Object.assign(controls.p2,{bankroll:200,start:2,waitWin:1,waitBust:5,entryEvent:'Loss',entryStep:2,entryMode:'One matching bet'});
    controls.p1.afterWin=[2,0,null,3,32];controls.p1.afterLoss=[4,null,0,8,64];controls.p1.draw=[.03,0,null,.02,.07];controls.p1.winAction[0]='Continue group';
    controls.p2.afterWin=[3,null,0,4,0];controls.p2.afterLoss=[6,0,null,2,32];controls.p2.draw=[.05,null,0,.01,.09];controls.p2.winAction[4]=null;
    await createKickoffWorkbook({rounds:history,source}).xlsx.writeFile(file);
    const edits={};
    for(const id of ['globals','p1','p2'])for(const [key,address]of Object.entries(INPUT_LAYOUT[id])) {
      if(Array.isArray(address)) address.forEach((a,i)=>edits[a]=controls[id][key][i]);
      else edits[address]=controls[id][key];
    }
    actual=await calc(file,edits,true);
    compareKickoff(actual,simulateKickoff(history,controls),'Every input control edited inside Calc');
    const ods=path.join(dir,'The_Kickoff_Tests.ods');
    await fs.rename(await convertFile(file,'ods',dir),ods);
    const changed=structuredClone(controls);
    Object.assign(changed.p2,{entryMode:'Stay active after entry',entryStep:'Any'});
    changed.p1.groupSize=5;changed.p1.waitWin=null;changed.p1.winAction[0]=null;changed.p2.afterLoss[0]=4;changed.p2.draw[0]=.07;
    actual=await calc(ods,{B11:5,B14:null,E23:null,C18:'Stay active after entry',C17:'Any',C31:4,D31:.07},true);
    compareKickoff(actual,simulateKickoff(history,changed),'ODS edits and blank controls');
    const refreshed=await generate({game:'kickoff',outputDir:dir,convert:true});
    const loaded=await require('../scripts/bet-tests/history').loadHistory('kickoff',{sourceFile:source});
    const oracle=simulateKickoff(loaded.rounds,changed);
    for(const target of [refreshed.xlsx,refreshed.ods]) compareKickoff(await calc(target),oracle,`Refreshed ${path.extname(target)}`);
    const refreshedBook=new ExcelJS.Workbook();await refreshedBook.xlsx.readFile(refreshed.xlsx);
    assert.deepEqual(readKickoffInputs(refreshedBook),changed);
    const convertedDir=path.join(dir,'reopened');await fs.mkdir(convertedDir);
    const reopened=new ExcelJS.Workbook();await reopened.xlsx.readFile(await convertFile(refreshed.ods,'xlsx',convertedDir));
    assert.deepEqual(readKickoffInputs(reopened),changed);
    await assert.rejects(generate({game:'kickoff',outputDir:dir,convert:false}),/precedence|exists/);
    await generate({game:'kickoff',outputDir:dir,convert:true,store:true,slot:'S1'});
    const saved=await fs.readdir(path.join(dir,'saved'));
    assert.ok(saved.some(name=>name.endsWith('.ods')));
    const archive=new ExcelJS.Workbook();await archive.xlsx.readFile(path.join(dir,'saved',saved.find(name=>name.endsWith('.xlsx'))));
    assert.deepEqual(readKickoffInputs(archive),changed);
    for(const address of [...Object.values(INPUT_LAYOUT.globals),...Object.values(INPUT_LAYOUT.p1).flat(),...Object.values(INPUT_LAYOUT.p2).flat()])
      assert.notEqual(archive.getWorksheet('Test Options').getCell(address).protection?.locked,false,address);
    const fresh=new ExcelJS.Workbook();await fresh.xlsx.readFile(refreshed.xlsx);
    assert.deepEqual(readKickoffInputs(fresh),defaultKickoffInputs());
    compareKickoff(await calc(refreshed.ods),simulateKickoff(loaded.rounds,defaultKickoffInputs()),'Stored template cleared in ODS');
    console.log(`KICKOFF_LIVE_CALC ${cases} independent scenarios; live control edits, both formats, refresh and S1 archive`);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
