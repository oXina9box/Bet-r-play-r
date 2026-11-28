'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { fromBackup } = require('./bet-tests/history.js');
const backup = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'betrplayr.json'), 'utf8'));
const rows = fromBackup('kickoff', backup);
const opp = (s) => (s === 'A' ? 'B' : 'A');
const STAKES = [1, 2, 4, 8, 16];

let bankroll = 100.0;
let base = [];
let factor = null;
let factorColours = [];
let step = 0;
let state = 'COLLECT_BASE';
let setNum = 0;

const rounds = [];
const sets = [];
let currentSetRecord = null;
let i = 0;
let wrapped = false;

while (true) {
  if (i >= rows.length) {
    if (!wrapped && state === 'BETTING') {
      wrapped = true;
      i = 0;
    } else {
      break;
    }
  }

  const r = rows[i];
  const outcome = r.outcome; // 'A', 'B', 'D'
  const roundNum = wrapped ? (rows.length + 1) : (i + 1);

  if (state === 'COLLECT_BASE') {
    if (outcome !== 'D') {
      base.push(outcome);
      rounds.push({
        round: roundNum,
        base: base.join(' '),
        factorGroup: '-',
        bet: '-',
        winner: outcome,
        pnl: '0.00',
        balance: bankroll.toFixed(2),
        desc: `Base collect ${base.length}/6`,
      });
      if (base.length === 6) state = 'NEED_FACTOR';
    } else {
      rounds.push({
        round: roundNum,
        base: base.join(' '),
        factorGroup: '-',
        bet: '-',
        winner: outcome,
        pnl: '0.00',
        balance: bankroll.toFixed(2),
        desc: 'Skip Draw (Base)',
      });
    }
  } else if (state === 'NEED_FACTOR') {
    if (outcome !== 'D') {
      setNum++;
      factor = outcome;
      factorColours = [factor];
      step = 0;
      state = 'BETTING';
      currentSetRecord = {
        setNum,
        base: [...base],
        factor,
        steps: [],
        startBalance: bankroll,
      };
      rounds.push({
        round: roundNum,
        base: base.join(' '),
        factorGroup: `F: ${factor}`,
        bet: '-',
        winner: outcome,
        pnl: '0.00',
        balance: bankroll.toFixed(2),
        desc: `Set ${setNum} Factor roll`,
      });
    } else {
      rounds.push({
        round: roundNum,
        base: base.join(' '),
        factorGroup: '-',
        bet: '-',
        winner: outcome,
        pnl: '0.00',
        balance: bankroll.toFixed(2),
        desc: 'Skip Draw (Factor)',
      });
    }
  } else if (state === 'BETTING') {
    const stake = STAKES[step];
    const repeatSide = (base[step + 1] === base[0]) ? factor : opp(factor);
    const betSide = opp(repeatSide);
    const isWin = (outcome === betSide);
    const pnl = isWin ? (1.3 * stake) : (-1.0 * stake);
    bankroll += pnl;

    const currentStepNum = step + 1;
    if (outcome !== 'D') factorColours.push(outcome);

    currentSetRecord.steps.push({
      step: currentStepNum,
      stake,
      betSide,
      outcome,
      pnl,
      balanceAfter: bankroll,
    });

    rounds.push({
      round: roundNum,
      base: base.join(' '),
      factorGroup: factorColours.join(' '),
      bet: `${betSide} (${stake}u)`,
      winner: outcome,
      pnl: (pnl >= 0 ? '+' : '') + pnl.toFixed(2),
      balance: bankroll.toFixed(2),
      desc: `Set ${setNum} Step ${currentStepNum} ${isWin ? 'WIN' : (currentStepNum === 5 ? 'BUST' : 'LOSS')}${wrapped ? ' (Wrap)' : ''}`,
    });

    if (isWin || currentStepNum === 5) {
      currentSetRecord.outcome = isWin ? 'WIN' : 'BUST';
      currentSetRecord.factorColours = [...factorColours];
      currentSetRecord.endBalance = bankroll;
      currentSetRecord.net = bankroll - currentSetRecord.startBalance;
      currentSetRecord.newBase = base.concat(factorColours).slice(-6);
      sets.push(currentSetRecord);

      base = base.concat(factorColours).slice(-6);
      if (wrapped) break;
      state = 'NEED_FACTOR';
    } else {
      step++;
    }
  }
  i++;
}

let md = '# The Kickoff: Round-by-Round Simulation Ledger (Start 1)\n\n';
md += '## Set-by-Set Representation (6-Base with Factor Group Aligned Directly Below)\n\n';

for (const s of sets) {
  const groupArr = Array(6).fill('·');
  s.factorColours.forEach((col, idx) => { groupArr[idx] = col; });
  md += `### Set ${s.setNum} [${s.outcome}] | Net: ${s.net >= 0 ? '+' : ''}${s.net.toFixed(2)}u | Balance: ${s.endBalance.toFixed(2)}\n`;
  md += '```\n';
  md += 'Position:     0   1   2   3   4   5\n';
  md += `6-Base:       ${s.base.join('   ')}\n`;
  md += `Factor Group: ${groupArr.join('   ')}\n`;
  md += '```\n';
  for (const st of s.steps) {
    md += `- Step ${st.step}: Bet **${st.betSide}** (${st.stake}u) | Winner: **${st.outcome}** | P&L: **${st.pnl >= 0 ? '+' : ''}${st.pnl.toFixed(2)}** | Balance: **${st.balanceAfter.toFixed(2)}**\n`;
  }
  md += `- New Base after drop-add (${s.factorColours.length} shifted): \`${s.newBase.join(' ')}\`\n\n`;
}

md += '## Complete Round-by-Round Table (Rounds 1–224)\n\n';
md += '| Round | 6 Base | Factor Group | Bet | Winner | Net P&L | New Balance | Description |\n';
md += '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n';
for (const r of rounds) {
  md += `| ${r.round} | \`${r.base}\` | \`${r.factorGroup}\` | ${r.bet} | **${r.winner}** | ${r.pnl} | **${r.balance}** | ${r.desc} |\n`;
}

const outPath = path.join(__dirname, '..', 'analysis', 'kickoff-baseline', 'ROUND_BY_ROUND.md');
fs.writeFileSync(outPath, md, 'utf8');
console.log(`Successfully generated ${sets.length} sets and ${rounds.length} rounds in: ${outPath}`);
