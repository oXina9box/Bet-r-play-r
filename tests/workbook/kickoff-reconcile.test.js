'use strict';

// Exercises the Blood-generated workbook against Calc and the independently implemented legacy simulator.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { simulateKickoff } = require('./kickoff-oracle');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const inputsLayout = {
  globals: { payout: 'B5', drawPayout: 'B6' },
  p1: { groupSize: 'B11', bankroll: 'B12', start: 'B13', waitWin: 'B14', waitBust: 'B15',
    afterWin: ['B23', 'B24', 'B25', 'B26', 'B27'], afterLoss: ['C23', 'C24', 'C25', 'C26', 'C27'],
    draw: ['D23', 'D24', 'D25', 'D26', 'D27'], winAction: ['E23', 'E24', 'E25', 'E26', 'E27'] },
  p2: { groupSize: 'C11', bankroll: 'C12', start: 'C13', waitWin: 'C14', waitBust: 'C15',
    afterWin: ['B31', 'B32', 'B33', 'B34', 'B35'], afterLoss: ['C31', 'C32', 'C33', 'C34', 'C35'],
    draw: ['D31', 'D32', 'D33', 'D34', 'D35'], winAction: ['E31', 'E32', 'E33', 'E34', 'E35'] }
};
const blankInputs = () => ({
  globals: { payout: null, drawPayout: null, profitTarget: null, lossLimit: null },
  p1: { groupSize: 5, bankroll: null, start: null, waitWin: 0, waitBust: 0, entryEvent: 'Always',
    entryStep: 'Any', entryMode: 'Start own group', afterWin: Array(5).fill(null), afterLoss: Array(5).fill(null),
    draw: Array(5).fill(null), winAction: Array(5).fill('End group') },
  p2: { groupSize: 5, bankroll: null, start: null, waitWin: 0, waitBust: 0, entryEvent: 'Always',
    entryStep: 'Any', entryMode: 'Start own group', afterWin: Array(5).fill(null), afterLoss: Array(5).fill(null),
    draw: Array(5).fill(null), winAction: Array(5).fill('End group') }
});
const columns = { p1Group: 3, p1Position: 4, p1State: 5, p1ColorResult: 7, p1GroupEnd: 8, p1WaitLeft: 9,
  p1Stake: 10, p1DrawStake: 11, p1Return: 12, p1DrawReturn: 13, p1Net: 14, p1Bankroll: 15,
  p2Group: 16, p2Position: 17, p2State: 18, p2ColorResult: 20, p2GroupEnd: 21, p2WaitLeft: 22,
  p2Stake: 23, p2DrawStake: 24, p2Return: 25, p2DrawReturn: 26, p2Net: 27, p2Bankroll: 28,
  net: 29, cumulative: 30, status: 31 };
function compare(actual, expected, label) {
  assert.deepEqual(actual['Test Results'].errors, [], `${label} Calc formula errors`);
  assert.equal(actual['Test Options'].values[37][1], expected.complete ? 'Ready' : expected.status, `${label} status`);
  for (const row of expected.rows) for (const [key, column] of Object.entries(columns)) {
    const value = actual['Test Results'].values[row.index + 5][column];
    const got = value === '' ? null : value;
    const want = row[key] ?? null;
    assert.equal(typeof got === 'number' ? Math.round(got * 100) || 0 : got,
      typeof want === 'number' ? Math.round(want * 100) || 0 : want, `${label} ${key} round ${row.index}`);
  }
  for (const [key, address] of Object.entries({ net: 'E3', p1Bankroll: 'G3', p2Bankroll: 'I3' })) {
    const column = address.charCodeAt(0) - 65, row = Number(address.slice(1)) - 1;
    const got = actual['Test Results'].values[row][column];
    const want = expected.totals[key];
    assert.equal(got === '' ? null : Math.round(got * 100), want === null ? null : Math.round(want * 100), `${label} summary ${key}`);
  }
}

test('Blood Kickoff workbook reconciles with Calc and independent simulator', { timeout: 300000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blood-kickoff-calc-'));
  try {
    const binary = path.join(dir, 'workbook');
    const history = path.join(dir, 'rounds.json');
    const workbook = path.join(dir, 'kickoff.xlsx');
    const output = path.join(dir, 'calc.json');
    const rounds = [...'BDBBAAADABBABDBA'].map((outcome, i) => ({
      key: `r${i}`, timestamp: 1700000000000 + i, session: 'fixture', outcome,
      loss_all: outcome === 'D', raw: '', round_id: i + 1, site: 'fixture', source_index: i + 1
    }));
    await fs.writeFile(history, JSON.stringify(rounds));
    await exec('blood', ['build', 'betr.workbook.cli.main', '-o', binary], { cwd: root, timeout: 120000 });
    await exec(binary, ['kickoff', '--rounds', history, '--output', workbook, '--source', 'fixture'], { cwd: root, timeout: 120000 });
    const calc = async edits => {
      await exec('/usr/bin/python3', ['tests/workbook/verify_calc.py', workbook, '--output', output,
        ...Object.entries(edits).flatMap(([address, value]) => ['--set', `Test Options!${address}=${JSON.stringify(value)}`])],
      { cwd: root, timeout: 180000 });
      return JSON.parse(await fs.readFile(output, 'utf8'));
    };
    const blank = blankInputs();
    const initial = await calc({});
    assert.deepEqual(initial.sheetNames, ['Results', 'Test Options', 'Test Results']);
    compare(initial, simulateKickoff(rounds, blank), 'Blood blank inputs');
    for (const address of ['B5', 'B6', 'B7', 'B8', 'B12', 'C12', 'B13', 'C13', 'B23', 'C23', 'D23', 'B31', 'C31', 'D31']) {
      const [, col, row] = /^([A-Z]+)(\d+)$/.exec(address);
      assert.equal(initial['Test Options'].values[Number(row) - 1][col.charCodeAt(0) - 65], '', `blank ${address}`);
    }
    const inputs = blankInputs();
    Object.assign(inputs.globals, { payout: 1.3, drawPayout: 2.5 });
    Object.assign(inputs.p1, { groupSize: 6, bankroll: 1000, start: 1, waitWin: 1, waitBust: 1,
      afterWin: [3, 5, null, null, null], afterLoss: [2, 4, 8, 16, 32], draw: [.1, .2, .3, .4, .5],
      winAction: ['Continue group', 'End group', 'End group', 'End group', 'End group'] });
    Object.assign(inputs.p2, { groupSize: 5, bankroll: 2000, start: 2, waitWin: 0, waitBust: 2,
      afterWin: [4, null, null, null, null], afterLoss: [3, 6, 12, 24, null], draw: [.05, .1, .15, .2, null],
      winAction: ['End group', 'Continue group', 'End group', 'End group', 'End group'] });
    const edits = {};
    for (const id of ['globals', 'p1', 'p2']) for (const [key, address] of Object.entries(inputsLayout[id])) {
      if (Array.isArray(address)) address.forEach((cell, i) => { edits[cell] = inputs[id][key][i] ?? null; });
      else edits[address] = inputs[id][key] ?? null;
    }
    const actual = await calc(edits);
    const expected = simulateKickoff(rounds, inputs);
    compare(actual, expected, 'Blood configured');
    const draws = expected.rows.filter(row => row.outcome === 'D' && row.p1Stake > 0 && row.p2Stake > 0);
    assert.ok(draws.length, 'fixture must exercise both active colour stakes on a Draw');
    for (const row of draws) {
      assert.equal(row.p1ColorResult, 'Loss');
      assert.equal(row.p2ColorResult, 'Loss');
      assert.equal(row.p1Return, 0);
      assert.equal(row.p2Return, 0);
    }
    console.log(`CALC_RECONCILED ${rounds.length} rounds; P1=${expected.totals.p1Bankroll}, P2=${expected.totals.p2Bankroll}, net=${expected.totals.net}; simultaneous draws=${draws.length}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
