import test from 'node:test';
import assert from 'node:assert/strict';
import { shareableLog } from '../web/js/logshare.js';
import { anonymizeAll } from '../web/js/share.js';
import { iterGames } from '../web/js/powerlog.js';

const p = (time, body, kind = 'Power') => `D ${time} GameState.DebugPrint${kind}() - ${body}`;
const game = (time, type, turn, foe) => [
  p(time, 'CREATE_GAME'),
  p(time, `    GameEntity EntityID=1`),
  p(time, `        tag=TURN value=${turn}`),
  p(time, '    Player EntityID=8 PlayerID=3 GameAccountId=[hi=144115202425897799 lo=42665697]'),
  p(time, '    Player EntityID=9 PlayerID=11 GameAccountId=[hi=0 lo=0]'),
  p(time, `GameType=${type}`, 'Game'),
  p(time, 'PlayerID=3, PlayerName=Me#1234', 'Game'),
  p(time, `PlayerID=11, PlayerName=${foe}`, 'Game'),
  p(time, `TAG_CHANGE Entity=${foe} tag=NUM_TURNS value=2 `),
  p(time, 'TAG_CHANGE Entity=GameEntity tag=STEP value=MAIN '),
  p(time, 'TAG_CHANGE Entity=Bartender Bob tag=X value=1 '),
  p(time, 'TAG_CHANGE Entity=[entityName=Wolf [DNT] id=12 zone=PLAY zonePos=1 cardId=BG_1 player=3] tag=ATK value=3 '),
  p(time, `BLOCK_START BlockType=TRIGGER Entity=${foe} EffectCardId= EffectIndex=-1 Target=Some One Else SubOption=-1 `),
  p(time, 'id=1 Player=Me#1234 TaskList= ChoiceType=GENERAL CountMin=1 CountMax=1', 'EntityChoices'),
  p(time, '  Source=Me#1234', 'EntityChoices'),
  p(time, 'id=1 Player=Me#1234 EntitiesCount=1', 'EntitiesChosen'),
  `D ${time} PowerTaskList.DebugPrintPower() - TAG_CHANGE Entity=${foe} tag=X value=1`,
  `D ${time} GameState.DebugPrintOptions() - Me#1234`,
];
const BG = 'GT_BATTLEGROUNDS';
const T1 = '12:01:00.6100958', T2 = '12:40:00.0000001', T3 = '12:50:00.0000001', T4 = '13:00:00.0000001';
const KEY = '20261205_120100_6100958';
const file = (...games) => ({ source: 'Logs/x/Power.log', text: games.flat().join('\r\n') });

test('names and account numbers are gone wherever they stand, everything else stays', () => {
  const t = shareableLog(KEY, [file(game(T1, BG, 1, 'Wolf 小明'))]);
  for (const x of ['Me', '1234', 'Wolf', '小明', 'Some One', '144115202425897799', '42665697']) assert.ok(!t.includes(x), x);
  assert.ok(t.includes('PlayerID=3, PlayerName=Player1\n'));
  assert.ok(t.includes('TAG_CHANGE Entity=Player2 tag=NUM_TURNS value=2'), 'the same name keeps its alias');
  assert.ok(t.includes('Entity=Player2 EffectCardId= EffectIndex=-1 Target=Player3 SubOption=-1'));
  assert.ok(t.includes('id=1 Player=Player1 TaskList='));
  assert.ok(t.includes('Source=Player1'));
  assert.ok(t.includes('GameAccountId=[hi=1 lo=0]') && t.includes('GameAccountId=[hi=0 lo=0]'));
  assert.ok(t.includes('Entity=GameEntity tag=STEP') && t.includes('Entity=Bartender Bob tag=X'));
  assert.ok(t.includes('[entityName=? id=12 zone=PLAY zonePos=1 cardId=BG_1 player=3] tag=ATK value=3'));
  assert.ok(!t.includes('PowerTaskList') && !t.includes('DebugPrintOptions'));
});

test('only the chosen game, with the reconnects that continue it', () => {
  const f = [file(game(T1, BG, 1, 'FoeA')), file(game(T2, BG, 9, 'FoeB'), game(T3, BG, 1, 'FoeC'), game(T4, BG, 9, 'FoeD'))];
  const starts = t => [...iterGames([{ text: t, source: '' }])].map(g => g.lines[0][0]);
  assert.deepEqual(starts(shareableLog(KEY, f)), [T1, T2]);
  assert.deepEqual(starts(shareableLog('20261205_125000_0000001', f)), [T3, T4]);
});

test('a game that is not in the files gives nothing', () => {
  assert.equal(shareableLog('20261205_235900_1', [file(game(T1, BG, 1, 'FoeA'))]), null);
  assert.equal(shareableLog(KEY, [file(game(T1, 'GT_RANKED', 1, 'FoeA'))]), null);
});

test('a very long game does not overflow the stack', () => {
  const long = game(T1, BG, 1, 'Foe');
  for (let i = 0; i < 200000; i++) long.push(p(T1, `TAG_CHANGE Entity=${i} tag=X value=1 `));
  assert.ok(shareableLog(KEY, [file(long)]).length > 1e6);
});

test('a name in a place nobody expects stops the file from being made', () => {
  assert.throws(() => shareableLog(KEY, [file([...game(T1, BG, 1, 'Foe'), p(T1, 'SOMETHING_NEW Who=Foe')])]), /still in the log/);
});

test('a shared report has no player names either', () => {
  const r = { key: KEY, player: 'Me#1234', source: 'Logs/x/Power.log', rounds: [{ round: 1, opponent: 'Foe' }],
              standings: [{ players: [{ player: 'Me#1234' }, { player: 'Foe' }] }] };
  assert.ok(!/Me|1234|Foe|Logs/.test(JSON.stringify(anonymizeAll(r))));
  assert.equal(r.player, 'Me#1234', 'input is not modified');
  r.rounds[0].notes = ['Foe did it'];
  assert.throws(() => anonymizeAll(r), /still in the report/);
});
