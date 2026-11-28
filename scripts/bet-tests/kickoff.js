'use strict';

const ExcelJS = require('exceljs');
const { MARKER, buildKickoffFormulas, VISIBLE } = require('./kickoff-formulas');

const NAVY = '152C49', INPUT = 'DCEEFF', INK = '233B53', EDGE = 'B7CADD', GRAY = 'E0E0E0';
const NUMFMT = '$#,##0.00;[Red]-$#,##0.00';
const VISIBLE_COL = Object.fromEntries(VISIBLE.map((name, index) => [name, index + 1]));
const colLetter = column => {
  let n = column, out = '';
  while (n) { n--; out = String.fromCharCode(65 + n % 26) + out; n = Math.floor(n / 26); }
  return out;
};
const col = name => colLetter(VISIBLE_COL[name]);

const INPUT_LAYOUT = Object.freeze({
  globals: { payout: 'B5', drawPayout: 'B6', profitTarget: 'B7', lossLimit: 'B8' },
  p1: {
    groupSize: 'B11', bankroll: 'B12', start: 'B13', waitWin: 'B14', waitBust: 'B15',
    entryEvent: 'B16', entryStep: 'B17', entryMode: 'B18',
    afterWin: ['B23', 'B24', 'B25', 'B26', 'B27'], afterLoss: ['C23', 'C24', 'C25', 'C26', 'C27'],
    draw: ['D23', 'D24', 'D25', 'D26', 'D27'], winAction: ['E23', 'E24', 'E25', 'E26', 'E27']
  },
  p2: {
    groupSize: 'C11', bankroll: 'C12', start: 'C13', waitWin: 'C14', waitBust: 'C15',
    entryEvent: 'C16', entryStep: 'C17', entryMode: 'C18',
    afterWin: ['B31', 'B32', 'B33', 'B34', 'B35'], afterLoss: ['C31', 'C32', 'C33', 'C34', 'C35'],
    draw: ['D31', 'D32', 'D33', 'D34', 'D35'], winAction: ['E31', 'E32', 'E33', 'E34', 'E35']
  },
  status: 'B38', statusLabel: 'A38', marker: 'Z1', source: 'Z2'
});

const clean = value => value === undefined ? null : value;
function defaultPlayerInputs() {
  return {
    groupSize: 5, bankroll: null, start: null, waitWin: 0, waitBust: 0,
    entryEvent: 'Always', entryStep: 'Any', entryMode: 'Start own group',
    afterWin: [null, null, null, null, null], afterLoss: [null, null, null, null, null],
    draw: [null, null, null, null, null], winAction: ['End group', 'End group', 'End group', 'End group', 'End group']
  };
}
function defaultKickoffInputs() {
  return { globals: { payout: null, drawPayout: null, profitTarget: null, lossLimit: null }, p1: defaultPlayerInputs(), p2: defaultPlayerInputs() };
}
function normalizePlayer(source, defaults) {
  const s = source || {};
  return {
    groupSize: s.groupSize === undefined ? defaults.groupSize : s.groupSize,
    bankroll: clean(s.bankroll), start: clean(s.start),
    waitWin: s.waitWin === undefined ? defaults.waitWin : s.waitWin,
    waitBust: s.waitBust === undefined ? defaults.waitBust : s.waitBust,
    entryEvent: s.entryEvent === undefined ? defaults.entryEvent : s.entryEvent,
    entryStep: s.entryStep === undefined ? defaults.entryStep : s.entryStep,
    entryMode: s.entryMode === undefined ? defaults.entryMode : s.entryMode,
    afterWin: Array.from({ length: 5 }, (_, i) => clean(s.afterWin?.[i])),
    afterLoss: Array.from({ length: 5 }, (_, i) => clean(s.afterLoss?.[i])),
    draw: Array.from({ length: 5 }, (_, i) => clean(s.draw?.[i])),
    winAction: Array.from({ length: 5 }, (_, i) => s.winAction?.[i] === undefined ? defaults.winAction[i] : s.winAction[i])
  };
}
function normalizeInputs(inputs = {}) {
  const d = defaultKickoffInputs(), g = inputs?.globals || {};
  return {
    globals: { payout: clean(g.payout), drawPayout: clean(g.drawPayout), profitTarget: clean(g.profitTarget), lossLimit: clean(g.lossLimit) },
    p1: normalizePlayer(inputs?.p1, d.p1), p2: normalizePlayer(inputs?.p2, d.p2)
  };
}
function header(ws, values) {
  ws.addRow(values);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
function editable(cell, choices, numFmt = '0.00', label = '') {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT } };
  const border = { style: 'thin', color: { argb: EDGE } };
  cell.border = { top: border, bottom: border, left: border, right: border };
  cell.protection = { locked: false };
  cell.numFmt = numFmt;
  if (choices) {
    const list = choices.join(',');
    cell.dataValidation = { type: 'list', allowBlank: true, formulae: [`"${list}"`], showErrorMessage: true, error: `Choose ${label || 'one of'}: ${list}` };
  }
  return cell;
}
const putFormula = (cell, formula, result) => { cell.value = { formula, ...(result === undefined || result === null ? {} : { result }) }; };
function createKickoffWorkbook(options = {}) {
  const rounds = options.rounds || [], inputs = normalizeInputs(options.inputs || defaultKickoffInputs()), simulation = options.results;
  if (options.capacity !== undefined && (!Number.isInteger(options.capacity) || options.capacity < 1 || options.capacity > 20000)) throw new Error('Capacity must be 1–20000 rounds');
  if (rounds.length > 20000) throw new Error('Capacity must be 1–20000 rounds');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Bet-R Play-R';
  wb.calcProperties = { fullCalcOnLoad: true, forceFullCalc: true, calcMode: 'auto' };

  const results = wb.addWorksheet('Results');
  header(results, ['Round key', 'Timestamp', 'Session', 'Outcome', 'Loss all', 'Raw details', 'Round ID', 'Site', 'Source index']);
  rounds.forEach(r => results.addRow([r.key, r.timestamp, r.session, r.outcome, r.lossAll, r.raw, r.roundId, r.site, r.sourceIndex]));
  results.getColumn(2).numFmt = 'General';
  results.autoFilter = { from: 'A1', to: `I${Math.max(1, results.rowCount)}` };

  const opts = wb.addWorksheet('Test Options');
  opts.getCell('A1').value = 'Kickoff test options'; opts.mergeCells('A1:E1');
  opts.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFF' } };
  opts.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  opts.getCell('A2').value = 'Blue inputs. First wager uses Starting color wager; after each result, next wager uses current position win/loss cell. Blank repeats wager; zero turns color stake off. Draw belongs to and is funded by each player. Blank Draw is zero; blank/zero player stays inactive.';
  opts.mergeCells('A2:E2'); opts.getCell('A2').alignment = { wrapText: true, vertical: 'middle' }; opts.getRow(2).height = 48;

  const globalLabels = ['Color net payout multiplier', 'Draw net payout multiplier', 'Profit target ($; blank/0 off)', 'Loss limit ($; blank/0 off)'];
  globalLabels.forEach((label, i) => { opts.getCell(`A${i + 5}`).value = label; });
  for (const [key, fmt] of [['payout', '0.00'], ['drawPayout', '0.00'], ['profitTarget', NUMFMT], ['lossLimit', NUMFMT]])
    editable(opts.getCell(INPUT_LAYOUT.globals[key]), null, fmt).value = inputs.globals[key];

  opts.getCell('A10').value = 'Player'; opts.getCell('B10').value = 'P1 — Red'; opts.getCell('C10').value = 'P2 — Blue';
  for (const cell of ['A10', 'B10', 'C10']) {
    opts.getCell(cell).font = { bold: true, color: { argb: 'FFFFFF' } };
    opts.getCell(cell).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  }
  const settingRows = [
    [11, 'Group size', [5, 6], '0', '5 or 6', p => p.groupSize],
    [12, 'Starting bankroll ($)', null, NUMFMT, '', p => p.bankroll],
    [13, 'Starting color wager ($)', null, NUMFMT, '', p => p.start],
    [14, 'Wait after win', [0, 1, 2, 3, 4, 5], '0', '0, 1, 2, 3, 4, 5', p => p.waitWin],
    [15, 'Wait after bust', [0, 1, 2, 3, 4, 5], '0', '0, 1, 2, 3, 4, 5', p => p.waitBust],
    [16, 'Other-player trigger', ['Always', 'Win', 'Loss', 'Bust'], '@', 'Always, Win, Loss, Bust', p => p.entryEvent],
    [17, 'Other-player bet position', ['Any', 1, 2, 3, 4, 5], '@', 'Any, 1, 2, 3, 4, 5', p => p.entryStep],
    [18, 'Trigger duration', ['Start own group', 'One matching bet', 'Stay active after entry'], '@', 'Start own group, One matching bet, Stay active after entry', p => p.entryMode]
  ];
  for (const [row, label, choices, fmt, choiceLabel, get] of settingRows) {
    opts.getCell(`A${row}`).value = label;
    for (const [col, player] of [['B', inputs.p1], ['C', inputs.p2]]) {
      const cell = editable(opts.getCell(`${col}${row}`), choices, fmt, choiceLabel);
      cell.value = get(player);
    }
  }

  const progressHeaders = ['Bet position', 'Next wager after win ($)', 'Next wager after loss ($)', 'Draw wager ($)', 'Action after win'];
  const progressions = [
    { titleRow: 21, headRow: 22, start: 23, player: inputs.p1, layout: INPUT_LAYOUT.p1, label: 'P1 progression (Red)' },
    { titleRow: 29, headRow: 30, start: 31, player: inputs.p2, layout: INPUT_LAYOUT.p2, label: 'P2 progression (Blue)' }
  ];
  for (const p of progressions) {
    opts.getCell(`A${p.titleRow}`).value = p.label; opts.mergeCells(`A${p.titleRow}:E${p.titleRow}`);
    opts.getCell(`A${p.titleRow}`).font = { bold: true, color: { argb: 'FFFFFF' } };
    opts.getCell(`A${p.titleRow}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    progressHeaders.forEach((label, i) => {
      const cell = opts.getCell(p.headRow, i + 1); cell.value = label;
      cell.font = { bold: true, color: { argb: 'FFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
      cell.alignment = { wrapText: true, vertical: 'middle' };
    });
    opts.getRow(p.headRow).height = 34;
    for (let i = 0; i < 5; i++) {
      const row = p.start + i;
      if (i < 4) opts.getCell(`A${row}`).value = i + 1;
      else putFormula(opts.getCell(`A${row}`), `IF(OR(${p.layout.groupSize}="",${p.layout.groupSize}=5),"Inactive for group 5",5)`, inputs[p === progressions[0] ? 'p1' : 'p2'].groupSize === 6 ? 5 : 'Inactive for group 5');
      editable(opts.getCell(p.layout.afterWin[i]), null, NUMFMT).value = p.player.afterWin[i];
      editable(opts.getCell(p.layout.afterLoss[i]), null, NUMFMT).value = p.player.afterLoss[i];
      editable(opts.getCell(p.layout.draw[i]), null, NUMFMT).value = p.player.draw[i];
      editable(opts.getCell(p.layout.winAction[i]), ['End group', 'Continue group'], '@', 'End group or Continue group').value = p.player.winAction[i];
    }
  }

  opts.getCell('A20').value = 'Win action ends group or continues at next position. Final-position win always ends group. Wait skips next N rows; ignore triggers while waiting. Entry checks other player’s completed color result only.';
  opts.mergeCells('A20:E20'); opts.getCell('A20').alignment = { wrapText: true, vertical: 'middle' }; opts.getRow(20).height = 36;
  opts.getCell('A37').value = 'Start own group: trigger starts and holds through group; One matching bet: fresh trigger for each bet; Stay active after entry: latch after first trigger.';
  opts.mergeCells('A37:E37'); opts.getCell('A37').alignment = { wrapText: true, vertical: 'middle' }; opts.getRow(37).height = 34;

  opts.getCell(INPUT_LAYOUT.statusLabel).value = 'Setup status'; opts.getCell(INPUT_LAYOUT.statusLabel).font = { bold: true };
  opts.getCell(INPUT_LAYOUT.marker).value = MARKER; opts.getCell(INPUT_LAYOUT.source).value = options.source || 'Awaiting history'; opts.getColumn(26).hidden = true;
  opts.getColumn(1).width = 32; opts.getColumn(2).width = 25; opts.getColumn(3).width = 25; opts.getColumn(4).width = 23; opts.getColumn(5).width = 26;
  opts.views = [{ state: 'frozen', xSplit: 1, ySplit: 4 }];
  opts.pageSetup = { printArea: 'A1:E38', orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
  for (const [ref, formula] of [['A27:E27', 'OR($B$11="",$B$11=5)'], ['A35:E35', 'OR($C$11="",$C$11=5)']])
    opts.addConditionalFormatting({ ref, rules: [{ type: 'expression', formulae: [formula], style: { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: GRAY } } } }] });

  if (!Array.isArray(rounds) || rounds.some(round => !round || !['A', 'B', 'D'].includes(round.outcome))) throw new Error('Invalid history round');
  const last = Math.max(7, 6 + rounds.length);
  const active = player => {
    const layout = INPUT_LAYOUT[player], ref = address => `'Test Options'!${address}`;
    const amounts = ['afterWin', 'afterLoss', 'draw'].flatMap(field => layout[field].map((address, i) =>
      i === 4 ? `AND(${ref(layout.groupSize)}=6,${ref(address)}>0)` : `${ref(address)}>0`));
    return `IFERROR(OR(${ref(layout.start)}>0,${amounts.join(',')}),FALSE)`;
  };
  const detail = wb.addWorksheet('Test Results');
  detail.getCell('A1').value = 'Kickoff test results'; detail.getCell('A1').font = { bold: true, size: 18, color: { argb: 'FFFFFF' } };
  detail.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; detail.mergeCells('A1:H1');
  const summary = (key, label, labelCell, valueCell) => {
    detail.getCell(labelCell).value = label;
    const title = detail.getCell(labelCell); title.font = { bold: true, color: { argb: 'FFFFFF' } }; title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    const defaultValue = key === 'P1 Bankroll' ? `IF(${active('p1')},'Test Options'!${INPUT_LAYOUT.p1.bankroll},"")`
      : key === 'P2 Bankroll' ? `IF(${active('p2')},'Test Options'!${INPUT_LAYOUT.p2.bankroll},"")` : '0';
    const formula = key === 'Net'
      ? `IF('Test Options'!${INPUT_LAYOUT.status}="Ready",IFERROR(LOOKUP(2,1/(${col('Cumulative')}7:${col('Cumulative')}${last}<>""),${col('Cumulative')}7:${col('Cumulative')}${last}),0),"")`
      : `IF('Test Options'!${INPUT_LAYOUT.status}="Ready",IFERROR(LOOKUP(2,1/(${col(key)}7:${col(key)}${last}<>""),${col(key)}7:${col(key)}${last}),${defaultValue}),"")`;
    const totalKey = { Net: 'net', 'P1 Bankroll': 'p1Bankroll', 'P2 Bankroll': 'p2Bankroll' }[key] || key;
    putFormula(detail.getCell(valueCell), formula, simulation?.totals?.[totalKey] ?? null);
    detail.getCell(valueCell).numFmt = NUMFMT;
  };
  detail.getCell('A3').value = 'Status';
  const statusRange = `${col('Status')}7:${col('Status')}${last}`;
  const lastStatus = `LOOKUP(2,1/(${statusRange}<>""),${statusRange})`;
  const statusFormula = `IF('Test Options'!${INPUT_LAYOUT.status}<>"Ready",'Test Options'!${INPUT_LAYOUT.status},IF(COUNTA(Results!$D$2:$D$20000)=0,"Awaiting history",IFERROR(IF(${lastStatus}="bet","Complete",${lastStatus}),"Complete")))`;
  summary('Net', 'Net', 'D3', 'E3'); summary('P1 Bankroll', 'P1 ending', 'F3', 'G3'); summary('P2 Bankroll', 'P2 ending', 'H3', 'I3');
  const totals = [
    ['P1 Color stake', 'p1Stake', 'P1 Color stake', 'J'], ['P1 Color return', 'p1Return', 'P1 Color return', 'K'],
    ['P1 Draw stake', 'p1DrawStake', 'P1 Draw stake', 'L'], ['P1 Draw return', 'p1DrawReturn', 'P1 Draw return', 'M'],
    ['P2 Color stake', 'p2Stake', 'P2 Color stake', 'N'], ['P2 Color return', 'p2Return', 'P2 Color return', 'O'],
    ['P2 Draw stake', 'p2DrawStake', 'P2 Draw stake', 'P'], ['P2 Draw return', 'p2DrawReturn', 'P2 Draw return', 'Q']
  ];
  for (const [label, key, totalKey, address] of totals) {
    detail.getCell(`${address}3`).value = label;
    detail.getCell(`${address}3`).font = { bold: true, color: { argb: 'FFFFFF' } };
    detail.getCell(`${address}3`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    putFormula(detail.getCell(`${address}4`), `IF('Test Options'!${INPUT_LAYOUT.status}="Ready",SUM(${col(label)}7:${col(label)}${last}),"")`, simulation?.totals?.[key] ?? null);
    detail.getCell(`${address}4`).numFmt = NUMFMT;
  }
  detail.getRow(6).values = [...VISIBLE]; detail.getRow(6).font = { bold: true, color: { argb: 'FFFFFF' } };
  detail.getRow(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; detail.getRow(6).alignment = { wrapText: true, vertical: 'middle' }; detail.getRow(6).height = 42;
  buildKickoffFormulas(detail, { rounds, optionsSheet: opts, results: simulation, inputLayout: INPUT_LAYOUT });
  for (const name of VISIBLE) detail.getColumn(VISIBLE_COL[name]).width = name === 'Timestamp' ? 21 : name === 'Key' ? 40 : 16;
  detail.getColumn(VISIBLE_COL.Timestamp).numFmt = 'yyyy-mm-dd hh:mm:ss';
  for (const address of ['A3', 'D3', 'F3', 'H3']) {
    const cell = detail.getCell(address); cell.font = { bold: true, color: { argb: 'FFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  }
  putFormula(detail.getCell('B3'), statusFormula, simulation?.status);
  detail.views = [{ state: 'frozen', ySplit: 6 }];
  for (const name of VISIBLE.filter(name => /stake|return|Net|Bankroll|Cumulative/.test(name))) detail.getColumn(VISIBLE_COL[name]).numFmt = NUMFMT;
  results.sheetProtection = { sheet: true, selectLockedCells: true, selectUnlockedCells: true };
  detail.sheetProtection = { sheet: true, selectLockedCells: true, selectUnlockedCells: true, formatRows: true };
  opts.sheetProtection = { sheet: true, selectLockedCells: true, selectUnlockedCells: true };
  return wb;
}


function readKickoffInputs(wb) {
  const ws = wb.getWorksheet('Test Options');
  if (!ws) throw new Error('Missing Test Options sheet');
  const val = addr => {
    const value = ws.getCell(addr).value;
    return value === undefined || value === null ? null : typeof value === 'object' && 'result' in value ? value.result : value;
  };
  const readPlayer = layout => ({
    groupSize: val(layout.groupSize), bankroll: val(layout.bankroll), start: val(layout.start), waitWin: val(layout.waitWin), waitBust: val(layout.waitBust),
    entryEvent: val(layout.entryEvent), entryStep: val(layout.entryStep), entryMode: val(layout.entryMode),
    afterWin: layout.afterWin.map(val), afterLoss: layout.afterLoss.map(val), draw: layout.draw.map(val), winAction: layout.winAction.map(val)
  });
  return {
    globals: Object.fromEntries(Object.entries(INPUT_LAYOUT.globals).map(([key, address]) => [key, val(address)])),
    p1: readPlayer(INPUT_LAYOUT.p1), p2: readPlayer(INPUT_LAYOUT.p2)
  };
}

module.exports = { createKickoffWorkbook, readKickoffInputs, MARKER, INPUT_LAYOUT, defaultKickoffInputs, normalizeKickoffInputs: normalizeInputs };
