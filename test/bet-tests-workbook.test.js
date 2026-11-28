'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const ExcelJS=require('exceljs');
const { createWorkbook, readInputs } = require('../scripts/bet-tests/workbook');
const {generate,convertFile}=require('../scripts/bet-tests/cli');
const {mappedCell}=require('../scripts/bet-tests/compact');
const {ROW}=require('../scripts/bet-tests/schema');
const rounds=['A','A','A','D','B','B'].map((outcome,i)=>({key:`r${i}`,timestamp:1000+i,session:'one',outcome,lossAll:outcome==='D',raw:'quick',roundId:'',site:'test',sourceIndex:i}));
test('Kickoff options expose unlocked amount inputs and preserve round-trip structure', async () => {
  const wb = createWorkbook({ game: 'kickoff', rounds, capacity: 12, source: '/tmp/history.csv' });
  assert.deepEqual(wb.worksheets.map(s => s.name), ['Results', 'Test Options', 'Test Results']);
  const options = wb.getWorksheet('Test Options'), results = wb.getWorksheet('Results'), detail = wb.getWorksheet('Test Results');
  assert.equal(options.getCell('Z1').value, require('../scripts/bet-tests/kickoff').MARKER);
  assert.equal(options.getCell('Z2').value, '/tmp/history.csv');
  assert.deepEqual(results.getRow(1).values.slice(1, 10), ['Round key', 'Timestamp', 'Session', 'Outcome', 'Loss all', 'Raw details', 'Round ID', 'Site', 'Source index']);
  assert.deepEqual(results.getRow(2).values.slice(1, 10), [rounds[0].key, rounds[0].timestamp, rounds[0].session, rounds[0].outcome, rounds[0].lossAll, rounds[0].raw, rounds[0].roundId, rounds[0].site, rounds[0].sourceIndex]);
  assert.equal(detail.getRow(6).values[1], 'Round');
  assert.equal(detail.getRow(6).values[33], 'Key');

  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await wb.xlsx.writeBuffer());
  const initial = readInputs(saved, 'kickoff');
  assert.equal(initial.globals.payout, null);
  assert.equal(initial.p1.bankroll, null);
  assert.equal(initial.p2.bankroll, null);

  const values = structuredClone(initial);
  values.globals.payout = 1.0;
  values.globals.profitTarget = 0;
  values.p1.bankroll = 100;
  values.p1.start = 1;
  values.p1.afterLoss[0] = 0;
  values.p1.draw[0] = 0;
  const custom = createWorkbook({ game: 'kickoff', rounds, inputs: values });
  assert.deepEqual(readInputs(custom, 'kickoff'), values);
  assert.ok(custom.worksheets.every(s => s.state === 'visible'));
});

test('legacy compact scenario edits and zero overrides remain supported by Sic Bo',()=>{
  const wb=createWorkbook({game:'sicbo',rounds,capacity:12});mappedCell(wb,'Scenarios',`B${ROW.bankroll1}`).value=234;
  ['S1','r0',0].forEach((v,i)=>{mappedCell(wb,'Overrides',`${String.fromCharCode(65+i)}2`).value=v;});
  const inputs=readInputs(wb,'sicbo');assert.equal(inputs.scenarios[0].bankroll1,234);
  assert.deepEqual(inputs.overrides[0],{scenario:'S1',key:'r0',lane:'A',units:0,nextStep:null});
  assert.deepEqual(wb.worksheets.map(s=>s.name),['Results','Configurations','Config Results']);
});

test('non-Kickoff lock, missing history and compact refresh protections remain intact',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bet-workbook-'));
  try{
    await fs.writeFile(path.join(dir,'.~lock.Sic_Bo_Tests.ods#'),'locked');
    await assert.rejects(generate({game:'sicbo',sourceDir:dir,outputDir:dir,convert:false,capacity:12}),/open|lock/i);
    await fs.unlink(path.join(dir,'.~lock.Sic_Bo_Tests.ods#'));
    const empty=await generate({game:'baccarat',sourceDir:dir,outputDir:dir,convert:false,capacity:12});assert.equal(empty.rounds,0);assert.match(empty.status,/Awaiting history/i);
    const source=path.join(dir,'history.csv');await fs.writeFile(source,'Timestamp,Session ID,Result\n1000,s,BIG\n2000,s,SMALL\n');
    const first=await generate({game:'sicbo',sourceFile:source,outputDir:dir,convert:false,capacity:5});
    const prior=await fs.readFile(first.xlsx);await fs.unlink(source);
    await assert.rejects(generate({game:'sicbo',outputDir:dir,convert:false}),/preserved|missing/i);assert.deepEqual(await fs.readFile(first.xlsx),prior);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('Kickoff pre-V4 migration preserves exact backup bytes and blanks incompatible controls',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bet-kickoff-migrate-'));
  try{
    const source=path.join(dir,'history.csv');await fs.writeFile(source,'Timestamp,Session ID,Result\n1000,s,RED\n2000,s,BLUE\n');
    const first=path.join(dir,'The_Kickoff_Tests.xlsx');
    const legacy=createWorkbook({game:'kickoff',rounds,capacity:5,source});
    const legacyOptions=legacy.getWorksheet('Test Options');
    legacyOptions.getCell('Z1').value='BET_R_KICKOFF_NUMERIC_V3';
    legacyOptions.getCell('Z2').value=source;
    legacyOptions.getCell('B5').value=1;legacyOptions.getCell('B6').value=4;
    legacyOptions.getCell('B16').value=100;legacyOptions.getCell('B17').value=1;
    await legacy.xlsx.writeFile(first);
    const original=await fs.readFile(first),migrated=await generate({game:'kickoff',outputDir:dir,convert:false});
    const backupName=(await fs.readdir(dir)).find(n=>n.startsWith('The_Kickoff_Tests.xlsx.backup-'));
    assert.ok(backupName);assert.deepEqual(await fs.readFile(path.join(dir,backupName)),original);
    const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(migrated.xlsx);
    const blank = readInputs(wb, 'kickoff');
    assert.equal(blank.globals.payout, null);
    assert.equal(blank.p1.bankroll, null);
    assert.equal(blank.p2.bankroll, null);
    assert.equal(wb.getWorksheet('Test Options').getCell('Z2').value,source);
    assert.equal(wb.getWorksheet('Results').rowCount,3);
    const bytes=await fs.readFile(migrated.xlsx);await fs.unlink(source);
    await assert.rejects(generate({game:'kickoff',outputDir:dir,convert:false}),/preserved|missing/i);
    assert.deepEqual(await fs.readFile(migrated.xlsx),bytes);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('Kickoff V4 refresh preserves every player control; S1 archive locks blanks and values',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bet-kickoff-store-'));
  try{
    const source=path.join(dir,'history.csv');await fs.writeFile(source,'Timestamp,Session ID,Result\n1000,s,RED\n2000,s,BLUE\n3000,s,RED\n4000,s,BLUE\n5000,s,RED\n6000,s,BLUE\n');
    const first=await generate({game:'kickoff',sourceFile:source,outputDir:dir,convert:false});const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(first.xlsx);
    const options = wb.getWorksheet('Test Options');
    const { INPUT_LAYOUT, defaultKickoffInputs } = require('../scripts/bet-tests/kickoff');
    const inputs = defaultKickoffInputs();
    inputs.globals = { payout: 1, drawPayout: 1.3, profitTarget: 2, lossLimit: null };
    Object.assign(inputs.p1, { groupSize: 5, bankroll: 100, start: 1, waitWin: 0, waitBust: 5, entryEvent: 'Loss', entryStep: 2, entryMode: 'Stay active after entry' });
    Object.assign(inputs.p2, { groupSize: 6, bankroll: 250, start: 2, waitWin: 3, waitBust: 4, entryEvent: 'Bust', entryStep: 'Any', entryMode: 'One matching bet' });
    inputs.p1.afterWin[0]=0; inputs.p1.afterWin[1]=5; inputs.p1.afterLoss[0]=3; inputs.p1.draw[0]=0; inputs.p1.draw[1]=2; inputs.p1.winAction[0]='Continue group';
    inputs.p1.afterLoss[4]=null; inputs.p2.afterLoss[4]=32; inputs.p2.draw[4]=0.07; inputs.p2.winAction[4]='Continue group';
    for (const [key, address] of Object.entries(INPUT_LAYOUT.globals)) options.getCell(address).value = inputs.globals[key];
    for (const id of ['p1','p2']) {
      for (const [key, address] of Object.entries(INPUT_LAYOUT[id])) {
        const value = inputs[id][key];
        if (Array.isArray(address)) address.forEach((cell, index) => { options.getCell(cell).value = value[index]; });
        else options.getCell(address).value = value;
      }
    }
    await wb.xlsx.writeFile(first.xlsx);
    const refreshed=await generate({game:'kickoff',outputDir:dir,convert:false});
    const saved=new ExcelJS.Workbook();await saved.xlsx.readFile(refreshed.xlsx);
    const retained = readInputs(saved, 'kickoff');
    assert.deepEqual(retained, readInputs(wb, 'kickoff'));
    await generate({game:'kickoff',sourceFile:source,outputDir:dir,convert:false,store:true,slot:'S1'});
    const fresh = new ExcelJS.Workbook(); await fresh.xlsx.readFile(first.xlsx);
    assert.deepEqual(readInputs(fresh, 'kickoff'), require('../scripts/bet-tests/kickoff').defaultKickoffInputs());
    const archives=await fs.readdir(path.join(dir,'saved'));const archive=new ExcelJS.Workbook();await archive.xlsx.readFile(path.join(dir,'saved',archives.find(n=>n.endsWith('.xlsx'))));
    assert.deepEqual(readInputs(archive,'kickoff'),readInputs(saved,'kickoff'));
    assert.ok(archive.worksheets.every(s=>s.sheetProtection?.sheet));
    const addrs = [
      ...Object.values(INPUT_LAYOUT.globals), INPUT_LAYOUT.status,
      ...Object.values(INPUT_LAYOUT.p1).flat(), ...Object.values(INPUT_LAYOUT.p2).flat()
    ];
    for (const address of addrs) {
      assert.notEqual(archive.getWorksheet('Test Options').getCell(address).protection?.locked, false, address);
    }
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('invalid capacity rejects before workbook creation',()=>{assert.throws(()=>createWorkbook({game:'kickoff',capacity:20001}),/Capacity/);});





