// Run: npx tsx src/lib/putt-stations.test.ts
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS } from './settings'
import { canConfirmCut, computeNineCommit, duplicateTagIns, hasPerfectNineScore, highScoreWinnerIds, nonCutTagAssignments, rankFinal, redistributeTags, tonightBoard, totals, unfinishedFinalists } from './scoring'
import { bonusPayoutsByEntry, divisionResult } from './money'
import { buildDivisionClosePreview, planSplitClose } from './closeout'
import {
  buildReplacementTagLedgerRow,
  buildTagSaleLedgerRow,
  diffTagDraft,
  findDuplicateTags,
  missingTagSaleAmount,
  nextAvailableTagNumber,
  restoreTagFromGraveyard,
  retireTagInGraveyard,
  swapDraftTags,
} from './tag-edit'
import {
  allCardIdsFromEventCards,
  generateEventCards,
  generateFinal9Cards,
} from './cards'
import { generateCardPins } from './special-events'
import {
  PUTT_STATIONS_9,
  applyStationScoresToEntry,
  clearStationRound,
  emptyNineStations,
  hasPartialStation18,
  leaderboardThruLabel,
  nextStationIndexForCard,
  stationProgressLabel,
  summarizeStationRound,
  type StationMake,
} from './putt-stations'
import type { Entry, PPEvent } from './types'

let seq = 0
function makeEntry(patch: Partial<Entry> = {}): Entry {
  seq += 1
  return {
    id: `ent-${seq}`,
    event_id: 'ev-putt-1',
    player_id: `p-${seq}`,
    division: 'M',
    paid: true,
    tag_in: null,
    tag_out: null,
    r1_b1: null,
    r1_b2: null,
    r2_b1: null,
    r2_b2: null,
    f_b1: null,
    f_b2: null,
    score_18: null,
    score_final: null,
    awards: [],
    made_final: false,
    tiebreak: null,
    place: null,
    payout: 0,
    points: 0,
    score_front: null,
    score_back: null,
    station_scores: null,
    created_at: `2026-11-19T00:00:${String(seq).padStart(2, '0')}Z`,
    ...patch,
  }
}

const fullMakes = (val: 0 | 1 | 2 = 2): StationMake[] =>
  Array.from({ length: 9 }, () => val)

// ---------------------------------------------------------------------------
// 1. Station weights: Basket 1 [1,2,3,4,5] (max 30) & Basket 2 [1,2,3,4] (max 20)
// ---------------------------------------------------------------------------
{
  assert.deepEqual(
    PUTT_STATIONS_9.map(s => s.pointsPerPutt),
    [1, 2, 3, 4, 5, 1, 2, 3, 4],
    'station weights match Basket 1 (1-5) + Basket 2 (1-4)',
  )

  const perfect = summarizeStationRound(fullMakes(2))
  assert.equal(perfect.enteredCount, 9)
  assert.equal(perfect.isComplete, true)
  assert.equal(perfect.basket1Points, 30)
  assert.equal(perfect.basket2Points, 20)
  assert.equal(perfect.totalPoints, 50)
  assert.equal(perfect.isPerfect5, true)
  assert.equal(perfect.isPerfect4, true)
  assert.equal(perfect.isPerfectRound, true)

  const partial = emptyNineStations()
  partial[0] = 2 // 2 * 1pt = 2
  partial[4] = 1 // 1 * 5pts = 5
  const partialSum = summarizeStationRound(partial)
  assert.equal(partialSum.enteredCount, 2)
  assert.equal(partialSum.isComplete, false)
  assert.equal(partialSum.basket1Points, 7)
  assert.equal(partialSum.basket2Points, null)
  assert.equal(partialSum.totalPoints, 7)
  assert.equal(partialSum.isPerfect5, false)

  const zeros = summarizeStationRound(fullMakes(0))
  assert.equal(zeros.enteredCount, 9)
  assert.equal(zeros.isComplete, true)
  assert.equal(zeros.basket1Points, 0)
  assert.equal(zeros.basket2Points, 0)
  assert.equal(zeros.totalPoints, 0)

  const clearedFront = clearStationRound(
    { front: fullMakes(1), back: fullMakes(2) },
    'front',
  )
  assert.ok(clearedFront && !clearedFront.front && clearedFront.back)
  assert.equal(
    clearStationRound({ final: fullMakes(1) }, 'final'),
    null,
    'clearing only round returns null',
  )
}

// ---------------------------------------------------------------------------
// 2. Auto P5/P4/PR detection & fat-finger undo preserving manual awards
// ---------------------------------------------------------------------------
{
  // Entry already has manual high_score + manually awarded perfect4 (never in autoAwards).
  // Scoring Basket 1 perfectly auto-adds perfect5; undoing Basket 1 removes ONLY perfect5.
  let manualEnt = makeEntry({ awards: ['high_score', 'perfect4'] })
  const b1Perfect = emptyNineStations()
  for (let i = 0; i < 5; i++) b1Perfect[i] = 2
  manualEnt = applyStationScoresToEntry(manualEnt, '18', { front: b1Perfect })

  assert.equal(manualEnt.r1_b1, 30)
  assert.equal(manualEnt.r1_b2, null)
  assert.equal(manualEnt.score_front, 30)
  assert.equal(manualEnt.score_18, null)
  assert.ok(manualEnt.awards.includes('perfect5'), 'auto adds perfect5 on 30/30 Basket 1')
  assert.ok(manualEnt.awards.includes('high_score'), 'preserves manual high_score')
  assert.ok(manualEnt.awards.includes('perfect4'), 'preserves manual perfect4')
  assert.deepEqual(manualEnt.station_scores?.autoAwards, ['perfect5'])

  const b1Undone = [...b1Perfect]
  b1Undone[4] = 1
  manualEnt = applyStationScoresToEntry(manualEnt, '18', { front: b1Undone })
  assert.equal(manualEnt.score_front, 25)
  assert.equal(manualEnt.awards.includes('perfect5'), false, 'undoes auto perfect5')
  assert.equal(manualEnt.awards.includes('high_score'), true, 'manual high_score remains after undo')
  assert.equal(
    manualEnt.awards.includes('perfect4'),
    true,
    'manual perfect4 (not in prevAuto) is preserved',
  )

  // Fresh entry achieving 50/50 on Front 9 grants P5 + P4 + PR, and undo clears them
  let ent = makeEntry({ awards: ['high_score'] })
  ent = applyStationScoresToEntry(ent, '18', { front: fullMakes(2) })
  assert.equal(ent.score_front, 50)
  assert.ok(ent.awards.includes('perfect5'))
  assert.ok(ent.awards.includes('perfect4'))
  assert.ok(ent.awards.includes('perfect_round'), 'auto adds perfect_round on 50/50')
  assert.ok(ent.station_scores?.autoAwards?.includes('perfect_round'))

  const undoneFront = fullMakes(2)
  undoneFront[4] = 1
  undoneFront[8] = 1
  ent = applyStationScoresToEntry(ent, '18', { front: undoneFront })
  assert.equal(ent.score_front, 41) // 25 + 16
  assert.equal(ent.awards.includes('perfect5'), false, 'undoes auto perfect5')
  assert.equal(ent.awards.includes('perfect4'), false, 'undoes auto perfect4')
  assert.equal(ent.awards.includes('perfect_round'), false, 'undoes auto perfect_round')
  assert.equal(ent.awards.includes('high_score'), true, 'manual high_score remains after undo')

  // Final 9 perfect round auto detection
  let finalist = makeEntry({ made_final: true, score_front: 40, score_back: 40, score_18: 80 })
  finalist = applyStationScoresToEntry(finalist, 'final', { final: fullMakes(2) })
  assert.equal(finalist.f_b1, 30)
  assert.equal(finalist.f_b2, 20)
  assert.equal(finalist.score_final, 50)
  assert.deepEqual(
    [...finalist.awards].sort(),
    ['perfect4', 'perfect5', 'perfect_round'],
    'Final 9 50/50 auto-grants P5, P4, and PR',
  )
  assert.equal(totals(finalist).total, 130)
}

// ---------------------------------------------------------------------------
// 3. Optionality, Cut confirmation & Admin Grid Override
// ---------------------------------------------------------------------------
{
  const paperEntry = makeEntry({
    score_front: 36,
    score_back: 38,
    score_18: 74,
    station_scores: null,
  })
  assert.equal(hasPartialStation18(paperEntry.station_scores), false)
  assert.equal(canConfirmCut([paperEntry]), true, 'paper-card nights pass cut check without station_scores')

  // Partial live card blocks cut confirmation until complete or overridden by admin
  let partialEntry = makeEntry()
  const partialFront = emptyNineStations()
  partialFront[0] = 2
  partialFront[1] = 1
  partialEntry = applyStationScoresToEntry(partialEntry, '18', {
    front: partialFront,
    back: fullMakes(1),
  })
  assert.equal(partialEntry.score_front, 4) // 2*1 + 1*2
  assert.equal(partialEntry.score_back, 25)
  assert.equal(hasPartialStation18(partialEntry.station_scores), true)
  assert.equal(canConfirmCut([paperEntry, partialEntry]), false, 'partial station scoring blocks cut')

  // Admin overrides Front 9 total in the grid -> clears partial station_scores.front & unblocks cut
  const adminPatch = computeNineCommit(partialEntry, 'front', 36)
  const overridden: Entry = {
    ...partialEntry,
    ...adminPatch,
  }
  assert.equal(overridden.score_front, 36)
  assert.equal(hasPartialStation18(overridden.station_scores), false)
  assert.ok(overridden.station_scores?.back, 'preserves complete back 9 stations when only front is edited')
  assert.equal(canConfirmCut([paperEntry, overridden]), true, 'admin override unblocks cut confirmation')

  // Final 9 manual override clears station_scores.final while keeping front/back
  const withFinal = applyStationScoresToEntry(overridden, 'final', { final: fullMakes(1) })
  const clearedFinal = clearStationRound(withFinal.station_scores, 'final')
  assert.equal(clearedFinal?.final, undefined)
  assert.ok(clearedFinal?.back)
}

// ---------------------------------------------------------------------------
// 4. nextStationIndexForCard catches missed stations across players
// ---------------------------------------------------------------------------
{
  const p1Complete = makeEntry({
    station_scores: { front: fullMakes(1), back: fullMakes(1) },
  })
  const p2MissedStop5 = emptyNineStations()
  for (let i = 0; i < 9; i++) {
    p2MissedStop5[i] = i === 4 ? null : 1
  }
  const p2Incomplete = makeEntry({
    station_scores: { front: p2MissedStop5, back: fullMakes(1) },
  })
  assert.equal(
    nextStationIndexForCard('18', [p1Complete, p2Incomplete]),
    4,
    'jumps to station index 4 missed on Player 2',
  )
  assert.equal(
    nextStationIndexForCard('18', [p1Complete, p1Complete]),
    0,
    'returns 0 when all card players finished all 18 stations',
  )

  const finMissing = fullMakes(1)
  finMissing[6] = null
  const finEnt = makeEntry({
    made_final: true,
    station_scores: { final: finMissing },
  })
  assert.equal(
    nextStationIndexForCard('final', [finEnt]),
    6,
    'jumps to missed station in Final 9',
  )

  const manualFrontEnt = makeEntry({ score_front: 32, station_scores: null })
  assert.equal(
    nextStationIndexForCard('18', [manualFrontEnt]),
    9,
    'skips manually entered Front 9 and opens directly on Station 10 (Back 9)',
  )
}

// ---------------------------------------------------------------------------
// 5. Final 9 Card Generation & Separate Final 9 PINs
// ---------------------------------------------------------------------------
{
  const menEntries = Array.from({ length: 6 }, (_, i) =>
    makeEntry({
      event_id: 'ev-f9',
      player_id: `pm-${i + 1}`,
      division: 'M',
      score_front: 40 - i,
      score_back: 40,
      score_18: 80 - i,
      made_final: i < 4, // Top 4 make cut
    }),
  )
  const womenEntries = Array.from({ length: 4 }, (_, i) =>
    makeEntry({
      event_id: 'ev-f9',
      player_id: `pw-${i + 1}`,
      division: 'W',
      score_front: 35 - i,
      score_back: 35,
      score_18: 70 - i,
      made_final: i < 2, // Top 2 make cut
    }),
  )
  const allEntries = [...menEntries, ...womenEntries]
  const fakeEvent = {
    id: 'ev-f9',
    season_id: 's1',
    event_date: '2026-11-19',
    name: 'Week 3',
  } as PPEvent

  const cards18 = generateEventCards({
    eventId: fakeEvent.id,
    entries: allEntries,
    cardSize: 4,
    sortMode: 'checkin',
  })
  const pins18 = generateCardPins(
    [...cards18.cards.M, ...cards18.cards.W].map(c => ({
      id: c.id,
      cardNumber: c.cardNumber,
      startingHole: 1,
    })),
  )

  const withFinal9 = generateFinal9Cards({
    eventId: fakeEvent.id,
    entries: allEntries,
    existingCards: cards18,
    cardSize: 4,
    settings: DEFAULT_SETTINGS,
  })

  assert.equal(withFinal9.final9Cards?.M.length, 1)
  assert.equal(withFinal9.final9Cards?.W.length, 1)
  assert.deepEqual(
    withFinal9.final9Cards?.M[0].playerIds,
    ['pm-1', 'pm-2', 'pm-3', 'pm-4'],
    'includes only Men finalists ordered by 18-hole score',
  )
  assert.deepEqual(
    withFinal9.final9Cards?.W[0].playerIds,
    ['pw-1', 'pw-2'],
    'includes only Women finalists',
  )
  assert.ok(withFinal9.final9Cards?.M[0].id.startsWith('F9-M-'))
  assert.ok(withFinal9.final9Cards?.W[0].id.startsWith('F9-W-'))

  const ids18 = new Set([...cards18.cards.M, ...cards18.cards.W].map(c => c.id))
  const idsF9 = [...(withFinal9.final9Cards?.M ?? []), ...(withFinal9.final9Cards?.W ?? [])].map(
    c => c.id,
  )
  for (const id of idsF9) {
    assert.equal(ids18.has(id), false, 'Final 9 card ID must never collide with 18-hole card ID')
  }

  const allCardIds = allCardIdsFromEventCards(withFinal9)
  const combinedPins = generateCardPins(
    allCardIds.map((cid, idx) => ({ id: cid, cardNumber: idx + 1, startingHole: 1 })),
    pins18,
  )
  for (const id of ids18) {
    assert.equal(combinedPins[id], pins18[id], `preserves 18-hole PIN for ${id}`)
  }
  for (const id of idsF9) {
    assert.match(combinedPins[id] ?? '', /^\d{4}$/, `mints fresh 4-digit PIN for ${id}`)
  }
}

// ---------------------------------------------------------------------------
// 6. stationProgressLabel indicator formatting
// ---------------------------------------------------------------------------
{
  const four = emptyNineStations()
  four[0] = 1
  four[1] = 2
  four[2] = 0
  four[3] = 2
  assert.equal(stationProgressLabel({ front: four }, 'scoring', false), '4/18')
  assert.equal(
    stationProgressLabel({ front: fullMakes(1), back: fullMakes(2) }, 'scoring', false),
    null,
    'returns null once all 18 stations are scored',
  )

  const threeFinal = emptyNineStations()
  threeFinal[0] = 2
  threeFinal[1] = 1
  threeFinal[2] = 0
  assert.equal(stationProgressLabel({ final: threeFinal }, 'final9', true), '3/9')
  assert.equal(stationProgressLabel({ final: threeFinal }, 'final9', false), null)
}

// ---------------------------------------------------------------------------
// 7. leaderboardThruLabel & raw-score tonightBoard ordering
// ---------------------------------------------------------------------------
{
  const four = emptyNineStations()
  four[0] = 2
  four[1] = 1
  four[2] = 2
  four[3] = 0

  const three = emptyNineStations()
  three[0] = 1
  three[1] = 2
  three[2] = 1

  const unscored = makeEntry({ id: 'thru-0' })
  const p4 = makeEntry({ id: 'thru-4', station_scores: { front: four } })
  const fOnly = makeEntry({ id: 'thru-9', station_scores: { front: fullMakes(1) } })
  const thru12 = makeEntry({
    id: 'thru-12',
    station_scores: { front: fullMakes(1), back: three },
  })
  const finished18 = makeEntry({
    id: 'thru-f',
    score_front: 36,
    score_back: 38,
    score_18: 74,
    station_scores: { front: fullMakes(1), back: fullMakes(1) },
  })
  const paperFront = makeEntry({ id: 'paper-9', score_front: 40 })
  const paperFull = makeEntry({ id: 'paper-f', score_18: 78 })

  assert.equal(leaderboardThruLabel(unscored, 'scoring'), '—')
  assert.equal(leaderboardThruLabel(p4, 'scoring'), '4')
  assert.equal(leaderboardThruLabel(fOnly, 'scoring'), '9')
  assert.equal(leaderboardThruLabel(thru12, 'scoring'), '12')
  assert.equal(leaderboardThruLabel(finished18, 'scoring'), 'F')
  assert.equal(leaderboardThruLabel(paperFront, 'scoring'), '9')
  assert.equal(leaderboardThruLabel(paperFull, 'scoring'), 'F')

  const finUnstarted = makeEntry({ id: 'fin-u', made_final: true })
  const finPartial = makeEntry({
    id: 'fin-p',
    made_final: true,
    score_final: 8,
    station_scores: { final: four },
  })
  const finDone = makeEntry({
    id: 'fin-f',
    made_final: true,
    score_final: 25,
    station_scores: { final: fullMakes(1) },
  })
  const cutRow = makeEntry({ id: 'fin-cut', made_final: false })

  assert.equal(leaderboardThruLabel(finUnstarted, 'final9'), '—')
  assert.equal(leaderboardThruLabel(finPartial, 'final9'), '4')
  assert.equal(leaderboardThruLabel(finDone, 'final9'), 'F')
  assert.equal(leaderboardThruLabel(cutRow, 'final9'), 'Cut')

  // Live station mode during 18 Holes orders all scored rows strictly by raw score desc
  const p74 = makeEntry({
    id: 'p74',
    created_at: '2026-11-19T00:00:01Z',
    score_front: 37,
    score_back: 37,
    score_18: 74,
    station_scores: { front: fullMakes(1), back: fullMakes(1) },
  })
  const p42 = applyStationScoresToEntry(
    makeEntry({ id: 'p42', created_at: '2026-11-19T00:00:02Z' }),
    '18',
    { front: [2, 2, 2, 2, 2, 2, 2, 2, 0] }, // 30 + 12 = 42, Thru 9
  )
  const bOne = emptyNineStations()
  bOne[0] = 1
  const p26 = applyStationScoresToEntry(
    makeEntry({ id: 'p26', created_at: '2026-11-19T00:00:03Z' }),
    '18',
    { front: fullMakes(1), back: bOne }, // 25 + 1 = 26, Thru 10
  )
  const fFive = emptyNineStations()
  fFive[0] = 2
  fFive[1] = 1
  fFive[2] = 2
  fFive[3] = 2
  fFive[4] = 0
  const p18 = applyStationScoresToEntry(
    makeEntry({ id: 'p18', created_at: '2026-11-19T00:00:04Z' }),
    '18',
    { front: fFive }, // 2*1 + 1*2 + 2*3 + 2*4 + 0*5 = 18, Thru 5
  )
  const p0 = makeEntry({ id: 'p0', created_at: '2026-11-19T00:00:05Z' })

  assert.equal(leaderboardThruLabel(p42, 'scoring'), '9')
  assert.equal(leaderboardThruLabel(p26, 'scoring'), '10')
  assert.equal(leaderboardThruLabel(p18, 'scoring'), '5')

  const liveBoard = tonightBoard([p0, p18, p26, p42, p74], DEFAULT_SETTINGS, 'scoring', 2)
  assert.deepEqual(liveBoard.completed.map(r => r.id), ['p74', 'p42', 'p26', 'p18'])
  assert.deepEqual(liveBoard.completed.map(r => r.t18), [74, 42, 26, 18])
  assert.deepEqual(liveBoard.completed.map(r => r.place), [1, 2, 3, 4])
  assert.deepEqual(liveBoard.partial, [])
  assert.deepEqual(liveBoard.unscored.map(r => r.id), ['p0'])
  assert.equal(liveBoard.cutAfterId, 'p42')

  // Paper-card partial rows sort by raw partial score desc
  const paperLow = makeEntry({ id: 'paper-30', created_at: '2026-11-19T00:00:01Z', score_front: 30 })
  const paperHigh = makeEntry({ id: 'paper-44', created_at: '2026-11-19T00:00:02Z', score_front: 44 })
  const paperBoard = tonightBoard([paperLow, paperHigh], DEFAULT_SETTINGS, 'scoring')
  assert.deepEqual(paperBoard.partial.map(r => r.id), ['paper-44', 'paper-30'])

  // Live Final 9 keeps finalists ranked strictly by raw score (18 + live Final 9 vs unstarted 18)
  const fin3 = emptyNineStations()
  fin3[0] = 2 // 2
  fin3[1] = 0 // 0
  fin3[2] = 2 // 6 => +8
  const finB = applyStationScoresToEntry(
    makeEntry({
      id: 'fin-b',
      score_front: 37,
      score_back: 37,
      score_18: 74,
      made_final: true,
    }),
    'final',
    { final: fin3 },
  )
  const finA = makeEntry({
    id: 'fin-a',
    score_front: 39,
    score_back: 39,
    score_18: 78,
    made_final: true,
  })
  const fin2 = emptyNineStations()
  fin2[0] = 2 // 2
  fin2[1] = 1 // 2 => +4
  const finC = applyStationScoresToEntry(
    makeEntry({
      id: 'fin-c',
      score_front: 30,
      score_back: 30,
      score_18: 60,
      made_final: true,
    }),
    'final',
    { final: fin2 },
  )
  const nonFin = makeEntry({
    id: 'cut-1',
    score_front: 29,
    score_back: 29,
    score_18: 58,
    made_final: false,
  })

  assert.equal(leaderboardThruLabel(finB, 'final9'), '3')
  assert.equal(leaderboardThruLabel(finA, 'final9'), '—')
  assert.equal(leaderboardThruLabel(finC, 'final9'), '2')
  assert.equal(leaderboardThruLabel(nonFin, 'final9'), 'Cut')

  const liveFinalBoard = tonightBoard([finC, finA, nonFin, finB], DEFAULT_SETTINGS, 'final9')
  assert.deepEqual(liveFinalBoard.completed.map(r => r.id), ['fin-b', 'fin-a', 'fin-c', 'cut-1'])
  assert.deepEqual(liveFinalBoard.completed.map(r => r.night), [82, null, 64, 58])
  assert.deepEqual(liveFinalBoard.completed.map(r => r.place), [1, 2, 3, 4])
  assert.equal(liveFinalBoard.cutAfterId, 'fin-c')
}

// ---------------------------------------------------------------------------
// 11. Outside-the-cut tag finalization on Final 9 entry
// ---------------------------------------------------------------------------
{
  const f1 = makeEntry({ id: 't-f1', player_id: 'p-f1', score_front: 35, score_back: 35, score_18: 70, made_final: true, tag_in: 12 })
  const f2 = makeEntry({ id: 't-f2', player_id: 'p-f2', score_front: 32, score_back: 33, score_18: 65, made_final: true, tag_in: 3 })
  const c1 = makeEntry({ id: 't-c1', player_id: 'p-c1', score_front: 30, score_back: 30, score_18: 60, made_final: false, tag_in: 7 })
  const c2 = makeEntry({ id: 't-c2', player_id: 'p-c2', score_front: 28, score_back: 28, score_18: 56, made_final: false, tag_in: null }) // forgot tag
  const c3 = makeEntry({ id: 't-c3', player_id: 'p-c3', score_front: 25, score_back: 25, score_18: 50, made_final: false, tag_in: 1 })
  const all = [f1, f2, c1, c2, c3]
  const inTags = (pid: string) => pid !== 'p-no-tag'

  // Tags in play: [1, 3, 7, 12]. Finalists take [1, 3], non-cut players take [7, 12]
  const cutTags = nonCutTagAssignments(all, DEFAULT_SETTINGS, inTags, false)
  assert.equal(cutTags.has('t-f1'), false, 'finalists are not finalized early')
  assert.equal(cutTags.has('t-f2'), false, 'finalists are not finalized early')
  assert.equal(cutTags.get('t-c1'), 7, 'highest non-finalist gets first non-cut tag')
  assert.equal(cutTags.has('t-c2'), false, 'forgot-tag player gets no tag')
  assert.equal(cutTags.get('t-c3'), 12, 'lowest non-finalist gets highest tag')

  // Invariant: no matter how finalists score in Final 9, non-cut tags match full finalize 1-to-1
  const afterFinal9 = [
    { ...f1, score_final: 10 },
    { ...f2, score_final: 45 },
    c1,
    c2,
    c3,
  ]
  const fullEndTags = redistributeTags(rankFinal(afterFinal9, DEFAULT_SETTINGS), inTags)
  assert.equal(cutTags.get('t-c1'), fullEndTags.get('t-c1'))
  assert.equal(cutTags.get('t-c3'), fullEndTags.get('t-c3'))

  // Returns empty if no cut has been set yet
  const preCut = all.map(e => ({ ...e, made_final: false }))
  assert.equal(nonCutTagAssignments(preCut, DEFAULT_SETTINGS, inTags, false).size, 0)
}

// ---------------------------------------------------------------------------
// 12. Auto-detected High Score, manual 50-pt Perfect Round, and Bonus Totals
// ---------------------------------------------------------------------------
{
  const w1 = makeEntry({ id: 'hs-1', score_front: 23, score_back: 25, score_18: 48, score_final: 6, made_final: true }) // 54
  const w2 = makeEntry({ id: 'hs-2', score_front: 24, score_back: 24, score_18: 48, score_final: 5, made_final: true }) // 53 (ties record, does not beat)

  // Prior record 53 -> 54 strictly beats it
  assert.deepEqual([...highScoreWinnerIds([w1, w2], 53, false)], ['hs-1'])
  // Tying the prior record (54 vs 54) does NOT win
  assert.equal(highScoreWinnerIds([w1, w2], 54, false).size, 0)
  // Opening night pays $0 -> no auto winner
  assert.equal(highScoreWinnerIds([w1, w2], 53, true).size, 0)
  // Tied new high score -> both win
  const w3 = makeEntry({ id: 'hs-3', score_front: 27, score_back: 21, score_18: 48, score_final: 6, made_final: true }) // 54
  assert.deepEqual([...highScoreWinnerIds([w1, w2, w3], 53, false)].sort(), ['hs-1', 'hs-3'])

  // Manual 50-point nine detects perfect round
  assert.equal(hasPerfectNineScore(makeEntry({ score_front: 50, score_back: 30 })), true)
  assert.equal(hasPerfectNineScore(makeEntry({ score_front: 30, score_back: 49 })), false)
  assert.equal(hasPerfectNineScore(makeEntry({ made_final: true, score_final: 50 })), true)

  // Bonus payout aggregation per entry
  const bonusTotals = bonusPayoutsByEntry([
    { type: 'high_score', entryIds: ['hs-1'], each: 10, amounts: [10] },
    { type: 'perfect4', entryIds: ['hs-1', 'hs-2'], each: 7.5, amounts: [7.5, 7.5] },
  ])
  assert.equal(bonusTotals.get('hs-1'), 17.5)
  assert.equal(bonusTotals.get('hs-2'), 7.5)
}

// ---------------------------------------------------------------------------
// 13. Over-pool closeout override pulls overage from Backup / Perfect Round pot
// ---------------------------------------------------------------------------
{
  const zeroBal = {
    perfect_round: 20,
    backup: 0,
    perfect5: 0,
    perfect4: 0,
    high_score: 0,
    tag_fund: 0,
    purse: 0,
  }
  const mEntries = Array.from({ length: 5 }, (_, i) => ({
    id: `ov-m-${i}`,
    player_id: `pm-${i}`,
    division: 'M' as const,
    created_at: `2026-11-19T18:0${i}:00Z`,
    awards: i === 0 ? ['high_score'] : [],
    place: i + 1,
  }))
  const wEntries = Array.from({ length: 5 }, (_, i) => ({
    id: `ov-w-${i}`,
    player_id: `pw-${i}`,
    division: 'W' as const,
    created_at: `2026-11-19T18:1${i}:00Z`,
    awards: i === 0 ? ['high_score'] : [],
    place: i + 1,
  }))
  // DEFAULT_SETTINGS: entryFee=$10 ($8 purse + $2 PR).
  // 5 players * $8 = $40 gross, -$10 High Score = $30 net pool. Payouts [30, 10] = $40 ($10 over).
  const blocked = planSplitClose({
    settings: DEFAULT_SETTINGS,
    entries: [...mEntries, ...wEntries],
    balances: { M: zeroBal, W: zeroBal },
    bar: { M: 0, W: 0 },
    openingNight: false,
    payouts: { M: [30, 10], W: [30, 10] },
    firstDivision: 'M',
  })
  assert.equal(blocked.ok, false, 'without override, over-pool payouts fail solvency')

  const overridden = planSplitClose({
    settings: DEFAULT_SETTINGS,
    entries: [...mEntries, ...wEntries],
    balances: { M: zeroBal, W: zeroBal },
    bar: { M: 0, W: 0 },
    openingNight: false,
    payouts: { M: [30, 10], W: [30, 10] },
    firstDivision: 'M',
    allowOverPoolOverride: true,
  })
  assert.equal(overridden.ok, true, 'with override, over-pool payouts are covered from Perfect Round pot')
  if (overridden.ok) {
    const prCover = overridden.firstLegs.find(
      l => l.division === 'M' && l.fund === 'perfect_round' && l.amount === -10,
    )
    const purseCover = overridden.firstLegs.find(
      l => l.division === 'M' && l.fund === 'purse' && l.amount === 10,
    )
    assert.ok(prCover, 'deducts $10 overage from Perfect Round pot')
    assert.ok(purseCover, 'credits $10 overage into purse so purse stays balanced')
    const preview = buildDivisionClosePreview({
      division: 'M',
      isSecondClose: false,
      legs: overridden.firstLegs,
      heldReserve: overridden.heldReserve.M,
      releasedReserve: 0,
    })
    assert.match(preview.text, /OVERRIDE \(\$10 over payout pool\): adjusted Perfect Round pot -\$10/)
  }
}

// ---------------------------------------------------------------------------
// 14. Tag Edit Mode drag/swap helpers
// ---------------------------------------------------------------------------
{
  const initial = { p1: 1, p2: 2, p3: 3, p4: null }
  const swapped = swapDraftTags(initial, 'p1', 'p3')
  assert.deepEqual(swapped, { p1: 3, p2: 2, p3: 1, p4: null })

  const moved = swapDraftTags(swapped, 'p2', 'p4')
  assert.deepEqual(moved, { p1: 3, p2: null, p3: 1, p4: 2 })

  const diffs = diffTagDraft(initial, moved)
  assert.equal(diffs.length, 4)
  assert.equal(findDuplicateTags(moved).size, 0)
  assert.deepEqual([...findDuplicateTags({ p1: 2, p2: 2, p3: 3 })], [2])

  const dupIn = duplicateTagIns([
    makeEntry({ player_id: 'pa', tag_in: 14 }),
    makeEntry({ player_id: 'pb', tag_in: 14 }),
    makeEntry({ player_id: 'pc', tag_in: 7 }),
    makeEntry({ player_id: 'pd', tag_in: null }),
  ])
  assert.equal(dupIn.length, 1)
  assert.equal(dupIn[0].tag, 14)
  assert.equal(dupIn[0].entries.length, 2)

  // Unfinished finalists detection before switching from Final 9 -> Results
  const partialFinal = emptyNineStations()
  partialFinal[0] = 2
  partialFinal[1] = 1
  const finUnfinished = unfinishedFinalists([
    makeEntry({ id: 'f-done', made_final: true, score_final: 30, station_scores: { final: fullMakes(1) } }),
    makeEntry({ id: 'f-partial', made_final: true, score_final: 8, station_scores: { final: partialFinal } }),
    makeEntry({ id: 'f-unstarted', made_final: true, score_final: null }),
    makeEntry({ id: 'f-cut', made_final: false, score_final: null }),
  ])
  assert.deepEqual(finUnfinished.map(e => e.id), ['f-partial', 'f-unstarted'])

  // Tag Fund auto-sale ledger helper & catch-up calculation
  const saleRow = buildTagSaleLedgerRow({ seasonId: 's1', playerId: 'p1', amount: 20, note: 'Tag buy-in — Alex' })
  assert.equal(saleRow.fund, 'tag_fund')
  assert.equal(saleRow.kind, 'tag_sale')
  assert.equal(saleRow.amount, 20)
  const gap = missingTagSaleAmount(34, 20, [
    { fund: 'tag_fund', kind: 'tag_sale', amount: 520, note: 'Tag buy-ins' },
    { fund: 'tag_fund', kind: 'tag_sale', amount: 10, note: 'Replacement tag (#12 retired → #28) — Alex' },
  ])
  assert.deepEqual(
    gap,
    { expected: 680, logged: 520, missing: 160, missingCount: 8 },
    '$10 replacement tag fees do not mask missing initial $20 tag buy-ins',
  )

  // Tag Graveyard helpers & $10 replacement tag ledger row
  const g1 = retireTagInGraveyard(undefined, 'M', { tag: 12, playerName: 'Alex', note: 'Lost tag' })
  const g2 = retireTagInGraveyard(g1, 'M', { tag: 28, playerName: 'Sam', note: 'Broken' })
  assert.deepEqual(g2.M.map(x => x.tag), [12, 28])
  assert.equal(nextAvailableTagNumber([1, 2, 27], g2.M), 29, 'skips retired graveyard tags when picking next tag')
  const g3 = restoreTagFromGraveyard(g2, 'M', 12)
  assert.deepEqual(g3.M.map(x => x.tag), [28])
  const repRow = buildReplacementTagLedgerRow({
    seasonId: 's1',
    playerId: 'p1',
    playerName: 'Alex',
    amount: 10,
    retiredTag: 12,
    newTag: 29,
  })
  assert.equal(repRow.fund, 'tag_fund')
  assert.equal(repRow.kind, 'tag_sale')
  assert.equal(repRow.amount, 10)
  assert.match(repRow.note, /^Replacement tag \(#12 retired → #29\) — Alex$/)
}

// ---------------------------------------------------------------------------
// 15. Fixed $10 bonuses funded from Backup Pot first, then Perfect Round Pot
// ---------------------------------------------------------------------------
{
  // Week 3 Men's exact scenario: 14 players, $70 bar, $250 PR at cap, $0 Backup,
  // legacy $20 on perfect5 (must NOT inflate payout), 2 P5 winners splitting $10 ($5 ea).
  const menStartBal = {
    purse: 0,
    perfect_round: 250,
    backup: 0,
    perfect5: 20,
    perfect4: 20,
    high_score: 0,
    tag_fund: 0,
  }
  const womenStartBal = {
    purse: 0,
    perfect_round: 65,
    backup: 0,
    perfect5: 0,
    perfect4: 0,
    high_score: 0,
    tag_fund: 0,
  }

  const menDivEntries = Array.from({ length: 14 }, (_, i) =>
    makeEntry({
      id: `w3m-${i + 1}`,
      player_id: `pm-${i + 1}`,
      division: 'M',
      score_18: 80 - i,
      made_final: i < 5,
      score_final: i < 5 ? 20 - i : null,
      awards: i === 0 || i === 4 ? ['perfect5'] : [],
    }),
  )
  const resM = divisionResult({
    division: 'M',
    entries: menDivEntries,
    payoutPlaces: [80, 55, 30, 15],
    settings: DEFAULT_SETTINGS,
    balances: menStartBal,
    barMatch: 70,
    priorRecord: 105,
    openingNight: false,
    bonusesFromPot: true,
  })
  assert.equal(resM.bonuses.length, 1)
  assert.equal(resM.bonuses[0].type, 'perfect5')
  assert.deepEqual(resM.bonuses[0].amounts, [5, 5], 'splits fixed $10 evenly ($5 each), ignoring legacy carryover')
  const backupDeltaRes = resM.ledger
    .filter(r => r.fund === 'backup')
    .reduce((sum, r) => sum + r.amount, 0)
  const prDeltaRes = resM.ledger
    .filter(r => r.fund === 'perfect_round')
    .reduce((sum, r) => sum + r.amount, 0)
  assert.equal(backupDeltaRes, 20, '+$28 overflow + $2 remainder - $10 P5 bonus = +$20 Backup')
  assert.equal(prDeltaRes, 0, 'Perfect Round stays untouched at $250 cap')

  const closeEntries = [
    ...menDivEntries.map((e, i) => ({
      id: e.id,
      player_id: e.player_id,
      division: 'M' as const,
      created_at: `2026-12-03T19:${String(i).padStart(2, '0')}:00Z`,
      awards: e.awards,
      place: i + 1,
    })),
    {
      id: 'w3w-1',
      player_id: 'pw-1',
      division: 'W' as const,
      created_at: '2026-12-03T19:20:00Z',
      awards: ['high_score'],
      place: 1,
    },
    {
      id: 'w3w-2',
      player_id: 'pw-2',
      division: 'W' as const,
      created_at: '2026-12-03T19:21:00Z',
      awards: [],
      place: 2,
    },
    {
      id: 'w3w-3',
      player_id: 'pw-3',
      division: 'W' as const,
      created_at: '2026-12-03T19:22:00Z',
      awards: [],
      place: 3,
    },
  ]

  const plan = planSplitClose({
    settings: DEFAULT_SETTINGS,
    entries: closeEntries,
    balances: { M: menStartBal, W: womenStartBal },
    bar: { M: 70, W: 0 },
    openingNight: false,
    payouts: { M: [80, 55, 30, 15], W: [20] },
    firstDivision: 'M',
    fixedBonusesFromBackupFirst: true,
  })
  assert.equal(plan.ok, true, 'split close with fixed bonuses from Backup -> PR is solvent')
  if (plan.ok) {
    assert.equal(plan.placePool.M, 182, 'Men place pool stays full $182 (no bonus deduction)')
    assert.equal(plan.placePool.W, 24, 'Women place pool stays full $24 (no bonus deduction)')
    assert.deepEqual(plan.heldReserve.M, { perfect4: 0, perfect5: 0 }, 'no shared reserve held')

    const mBackupNet = plan.firstLegs
      .filter(l => l.division === 'M' && l.fund === 'backup')
      .reduce((s, l) => s + l.amount, 0)
    const mPrNet = plan.firstLegs
      .filter(l => l.division === 'M' && l.fund === 'perfect_round')
      .reduce((s, l) => s + l.amount, 0)
    const mP5Payouts = plan.firstLegs
      .filter(l => l.division === 'M' && l.fund === 'perfect5' && l.kind === 'bonus_payout')
      .map(l => l.amount)
    assert.equal(mBackupNet, 20, 'Men Backup nets +$20 ($28 + $2 - $10)')
    assert.equal(mPrNet, 0, 'Men PR stays at $250')
    assert.deepEqual(mP5Payouts, [-5, -5], 'Men P5 pays $5 each')

    // Women has $0 Backup so $10 High Score falls back to Perfect Round pot
    const wPrNet = plan.secondLegs
      .filter(l => l.division === 'W' && l.fund === 'perfect_round')
      .reduce((s, l) => s + l.amount, 0)
    const wHsPull = plan.secondLegs.find(
      l => l.division === 'W' && l.fund === 'perfect_round' && l.kind === 'transfer' && l.amount === -10,
    )
    assert.ok(wHsPull, 'Women High Score $10 pulls from Perfect Round when Backup is empty')
    assert.equal(wPrNet, 0, 'Women PR: +$6 entries + $4 remainder - $10 High Score = $0 net')

    const previewM = buildDivisionClosePreview({
      division: 'M',
      isSecondClose: false,
      legs: plan.firstLegs,
      heldReserve: plan.heldReserve.M,
      releasedReserve: 0,
      fixedBonusesFromBackupFirst: true,
    })
    assert.match(previewM.text, /Perfect 5 bonus payout: \$10/)
    assert.match(previewM.text, /Fixed bonuses funded from: Backup pot -\$10/)
    assert.doesNotMatch(previewM.text, /Shared P4\/P5/)
  }
}

console.log('Putt Night station scoring tests passed ✔')
