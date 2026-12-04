import type { CountbackKey, CutTieMode, Division, Entry, EventStatus, PPEvent, Player, Settings, TieMode } from './types'
import { clearStationRound, hasPartialStation18 } from './putt-stations'

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------
export const MAX_18 = 100
export const MAX_FINAL = 50
export const MAX_NINE = 50

const nine = (b1: number | null, b2: number | null) => (b1 == null || b2 == null ? null : b1 + b2)

/** Blank stays blank. Anything else is clamped into 0..max so a negative never reaches Postgres. */
export function clampScore(raw: string, max: number): number | null {
  const t = raw.trim()
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(0, Math.trunc(n)))
}

/** Check-in order. Scoring grids stay in this order so a keystroke cannot jump rows. */
export function byEntryOrder(a: Entry, b: Entry): number {
  return (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id)
}

/** Best completed total. Zero is a real score; null means nobody has a finished round. */
export function bestTotal(entries: Entry[], which: 't18' | 'total'): number | null {
  let best: number | null = null
  for (const e of entries) {
    const t = totals(e)[which]
    if (t != null && (best == null || t > best)) best = t
  }
  return best
}

export interface Totals {
  r1: number | null
  r2: number | null
  f: number | null
  t18: number | null
  /** 18 + final 9 (if the player made the final) */
  total: number | null
}

/**
 * New nights store two totals (score_18, score_final) or Front/Back 9 totals.
 * Nights scored before that only have the per-basket columns, so fall back to summing those.
 */
export function totals(e: Entry): Totals {
  const r1 = nine(e.r1_b1, e.r1_b2)
  const r2 = nine(e.r2_b1, e.r2_b2)
  const f = e.made_final ? (e.score_final ?? nine(e.f_b1, e.f_b2)) : null
  let t18: number | null
  if (e.score_front != null || e.score_back != null) {
    t18 = e.score_front != null && e.score_back != null ? e.score_front + e.score_back : null
  } else if (e.score_18 != null) {
    t18 = e.score_18
  } else {
    t18 = r1 != null && r2 != null ? r1 + r2 : null
  }
  const total = t18 == null ? null : t18 + (f ?? 0)
  return { r1, r2, f, t18, total }
}

/** 27-hole total score (18 holes + final 9). Returns null if the player did not make the final or has no final 9 score. */
export function entryScore27(e: Entry): number | null {
  const t = totals(e)
  if (!e.made_final || t.f == null || t.t18 == null) {
    return null
  }
  return t.t18 + t.f
}

export interface SeasonHighScore {
  score: number | null
  holderIds: string[]
  holders: string[]
}

/**
 * Returns the highest finalized score (total for the night / 27 holes) for the given division
 * in the season so far, along with the player(s) who hold it.
 */
export function seasonHighScoreRecord(params: {
  entries: readonly Entry[]
  events: readonly PPEvent[]
  division: Division
  playerById?: Map<string, Player>
}): SeasonHighScore {
  const { entries, events, division, playerById } = params
  const eventById = new Map(events.map(ev => [ev.id, ev]))

  let bestScore: number | null = null
  const bestPlayerIds = new Set<string>()

  for (const e of entries) {
    if (e.division !== division) continue
    const ev = eventById.get(e.event_id)
    if (!ev) continue

    const isFinalized =
      ev.status === 'complete' ||
      (division === 'M' ? Boolean(ev.pp_closed_men) : Boolean(ev.pp_closed_women))
    if (!isFinalized) continue

    const t = totals(e)
    const nightTotal = t.total
    if (nightTotal == null) continue

    if (bestScore == null || nightTotal > bestScore) {
      bestScore = nightTotal
      bestPlayerIds.clear()
      bestPlayerIds.add(e.player_id)
    } else if (nightTotal === bestScore) {
      bestPlayerIds.add(e.player_id)
    }
  }

  const holderIds = Array.from(bestPlayerIds)
  const holders = holderIds
    .map(id => playerById?.get(id)?.name || 'Unknown')
    .sort((a, b) => a.localeCompare(b))

  return {
    score: bestScore,
    holderIds,
    holders,
  }
}

/**
 * Entry IDs in a division that strictly beat the prior season high-score record tonight.
 * Opening night sets the season bar (pays $0), so no high_score payout winner is auto-awarded.
 * If multiple players tie for the new high score, all tied winners are returned.
 */
export function highScoreWinnerIds(
  entries: readonly Entry[],
  priorRecord: number | null,
  openingNight: boolean,
): Set<string> {
  if (openingNight || priorRecord == null) return new Set()
  let best: number | null = null
  for (const e of entries) {
    const tot = totals(e).total
    if (tot == null) continue
    if (best == null || tot > best) best = tot
  }
  if (best == null || best <= priorRecord) return new Set()
  const out = new Set<string>()
  for (const e of entries) {
    if (totals(e).total === best) out.add(e.id)
  }
  return out
}


/** True if any nine on this entry reached the 50-point perfect round score. */
export function hasPerfectNineScore(entry: Entry): boolean {
  return (
    displayedFront(entry) === MAX_NINE ||
    displayedBack(entry) === MAX_NINE ||
    (entry.made_final && entry.score_final === MAX_NINE)
  )
}

export function displayedFront(e: Entry): number | null {
  if (e.score_front != null || e.score_back != null) {
    return e.score_front
  }
  if (e.score_18 != null) {
    return null
  }
  return nine(e.r1_b1, e.r1_b2)
}

export function displayedBack(e: Entry): number | null {
  if (e.score_front != null || e.score_back != null) {
    return e.score_back
  }
  if (e.score_18 != null) {
    return null
  }
  return nine(e.r2_b1, e.r2_b2)
}

export function computeNineCommit(current: Entry, which: 'front' | 'back', nextVal: number | null): Partial<Entry> {
  const patch: Partial<Entry> = {
    [which === 'front' ? 'score_front' : 'score_back']: nextVal,
  }
  const nextFront = which === 'front' ? nextVal : current.score_front
  const nextBack = which === 'back' ? nextVal : current.score_back

  if (nextFront != null && nextBack != null) {
    patch.score_18 = nextFront + nextBack
  } else if (
    current.score_front != null ||
    current.score_back != null ||
    current.score_18 != null
  ) {
    patch.score_18 = null
  }

  if (
    current.r1_b1 != null ||
    current.r1_b2 != null ||
    current.r2_b1 != null ||
    current.r2_b2 != null
  ) {
    patch.r1_b1 = null
    patch.r1_b2 = null
    patch.r2_b1 = null
    patch.r2_b2 = null
  }

  if (current.station_scores != null) {
    patch.station_scores = clearStationRound(current.station_scores, which)
  }

  return patch
}

export function applyNineToLatest(
  latest: Entry,
  which: 'front' | 'back',
  next: number | null,
): Entry {
  const patch = computeNineCommit(latest, which, next)
  return { ...latest, ...patch }
}

export function mergeNinePatch(latest: Entry, patch: Partial<Entry>): Entry {
  const hasFront = Object.prototype.hasOwnProperty.call(patch, 'score_front')
  const hasBack = Object.prototype.hasOwnProperty.call(patch, 'score_back')
  const has18 = Object.prototype.hasOwnProperty.call(patch, 'score_18')
  if (!hasFront && !hasBack && !has18) {
    return { ...latest, ...patch }
  }
  const nextFront = hasFront ? (patch.score_front ?? null) : latest.score_front
  const nextBack = hasBack ? (patch.score_back ?? null) : latest.score_back

  let next18: number | null
  if (nextFront != null && nextBack != null) {
    next18 = nextFront + nextBack
  } else if (
    hasFront ||
    hasBack ||
    latest.score_front != null ||
    latest.score_back != null
  ) {
    next18 = null
  } else {
    next18 = has18 ? (patch.score_18 ?? null) : latest.score_18
  }

  return {
    ...latest,
    ...patch,
    score_front: nextFront,
    score_back: nextBack,
    score_18: next18,
  }
}

export interface PendingCutState {
  dirty: number
  saves: number
  refreshing: boolean
}

export function cutConfirmationReady(entries: Entry[], pending: PendingCutState): boolean {
  return canConfirmCut(entries) && pending.dirty === 0 && pending.saves === 0 && !pending.refreshing
}

export function canAdvanceToStatus(
  _currentStatus: EventStatus,
  targetStatus: EventStatus,
  entries: Entry[],
  pending: PendingCutState,
  event?: { season_id?: string | null; event_date?: string | null; name?: string | null } | null,
): boolean {
  if (isSeason9Week1(event)) return false
  if (targetStatus === 'final9' || targetStatus === 'results') {
    return cutConfirmationReady(entries, pending)
  }
  return true
}

export function applyScoreDirty(
  keys: Set<string>,
  entryId: string,
  field: 'front' | 'back' | 'final',
  dirty: boolean,
): Set<string> {
  const next = new Set(keys)
  const key = `${entryId}:${field}`
  if (dirty) {
    next.add(key)
  } else {
    next.delete(key)
  }
  return next
}

export function canConfirmCut(entries: Entry[]): boolean {
  return entries.every(e => totals(e).t18 != null && !hasPartialStation18(e.station_scores))
}

export function liveNightTotal(e: Entry): number | null {
  const t = totals(e)
  if (t.t18 == null) return null
  if (e.made_final && e.score_final == null) return null
  return t.total
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------
function countbackValue(e: Entry, key: CountbackKey): number {
  const t = totals(e)
  const hasNewNine = e.score_front != null || e.score_back != null
  const r1Val = hasNewNine ? e.score_front : t.r1
  const r2Val = hasNewNine ? e.score_back : t.r2
  const map: Record<CountbackKey, number | null> = {
    final9: t.f,
    r2: r2Val,
    r1: r1Val,
    f_b1: e.made_final && e.score_final == null ? e.f_b1 : null,
    r2_b1: hasNewNine ? null : e.r2_b1,
    r1_b1: hasNewNine ? null : e.r1_b1,
  }
  return map[key] ?? -1
}

export interface Ranked {
  entry: Entry
  totals: Totals
  place: number
}

interface RankOpts {
  score: (e: Entry) => number | null
  /** Optional higher-priority group (lower = ranked first), e.g. finalists before the rest */
  group?: (e: Entry) => number
  mode: TieMode
  countback: CountbackKey[]
}

/**
 * Competition ranking (1, 2, 2, 4).
 * A blank score is unplaced (place 0) — it must not share a number with other unfinished rows.
 * A finished 0 is a real score and gets a place.
 */
function rank(entries: Entry[], o: RankOpts): Ranked[] {
  const group = o.group ?? (() => 0)
  const scored: Entry[] = []
  const unscored: Entry[] = []
  for (const e of entries) (o.score(e) == null ? unscored : scored).push(e)

  const primary = (a: Entry, b: Entry) =>
    group(a) - group(b) || (o.score(b) as number) - (o.score(a) as number)

  const breaker = (a: Entry, b: Entry) => {
    if (o.mode === 'playoff') return (a.tiebreak ?? Infinity) - (b.tiebreak ?? Infinity) || 0
    if (o.mode === 'countback') {
      for (const k of o.countback) {
        const d = countbackValue(b, k) - countbackValue(a, k)
        if (d) return d
      }
    }
    return 0
  }

  const sorted = [...scored].sort((a, b) => primary(a, b) || breaker(a, b) || byEntryOrder(a, b))
  const out: Ranked[] = []
  sorted.forEach((e, i) => {
    const prev = sorted[i - 1]
    const tied = prev && primary(prev, e) === 0 && breaker(prev, e) === 0
    out.push({ entry: e, totals: totals(e), place: tied ? out[i - 1].place : i + 1 })
  })
  for (const e of unscored) out.push({ entry: e, totals: totals(e), place: 0 })
  return out
}


/** Final night order: finalists by 27-hole total, then everyone else by their 18. */
export function rankFinal(entries: Entry[], s: Settings): Ranked[] {
  const anyFinal = entries.some(e => e.made_final)
  return rank(entries, {
    score: e => totals(e).total,
    group: e => (anyFinal && !e.made_final ? 1 : 0),
    mode: s.ties.placement,
    countback: s.ties.countback,
  })
}

/**
 * Places on the initial 18 score-entry grid, in check-in order.
 * Uses the completed 18 only, including after the cut. Final 9 does not move these places.
 */
export function eighteenGridRows(entries: Entry[], s: Settings): { id: string; place: number }[] {
  const places = new Map(rank18(entries, s).map(row => [row.entry.id, row.place]))
  return [...entries].sort(byEntryOrder).map(ent => ({ id: ent.id, place: places.get(ent.id) ?? 0 }))
}

export function final9EntryOrder(entries: Entry[], settings: Settings): Entry[] {
  const places = new Map(rank18(entries, settings).map(r => [r.entry.id, r.place]))
  return [...entries].sort((a, b) => {
    if (a.made_final !== b.made_final) return a.made_final ? -1 : 1
    if (a.made_final) {
      const pa = places.get(a.id) ?? 0
      const pb = places.get(b.id) ?? 0
      if (pa !== pb) {
        if (pa === 0) return 1
        if (pb === 0) return -1
        return pa - pb
      }
    }
    return byEntryOrder(a, b)
  })
}

/** Ranking after the 18 (used for the cut). */
export function rank18(entries: Entry[], s: Settings): Ranked[] {
  const cutMode: Record<CutTieMode, TieMode> = { include: 'split', playoff: 'playoff', countback: 'countback' }
  return rank(entries, {
    score: e => totals(e).t18,
    mode: cutMode[s.ties.cut],
    countback: s.ties.countback.filter(k => k !== 'final9' && k !== 'f_b1'),
  })
}

export function suggestedCut(fieldSize: number, s: Settings): number {
  if (fieldSize <= 0) return 0
  const half = fieldSize / 2
  const rounded = s.cutRounding === 'up' ? Math.ceil(half) : Math.floor(half)
  // A stored 0 used to cut a two-player division out entirely. One player still plays the final.
  return Math.max(1, Math.min(fieldSize, rounded))
}

/** A missing or 0 cut is unset. Use the half-field default once anyone is checked in. */
export function effectiveCut(stored: number | null | undefined, fieldSize: number, s: Settings): number {
  if (fieldSize <= 0) return 0
  if (stored == null || stored < 1) return suggestedCut(fieldSize, s)
  return Math.min(stored, fieldSize)
}

/** Entry ids that make the final 9. Anyone tied at the line (unresolved) is included. */
export function qualifiers(entries: Entry[], cut: number, s: Settings): Set<string> {
  return new Set(
    rank18(entries.filter(e => totals(e).t18 != null), s)
      .filter(r => r.place <= cut)
      .map(r => r.entry.id),
  )
}

export interface TonightBoardRow {
  id: string
  place: number | null
  front: number | null
  back: number | null
  t18: number | null
  finalNine: number | null
  night: number | null
}

export interface TonightBoard {
  completed: TonightBoardRow[]
  partial: TonightBoardRow[]
  unscored: TonightBoardRow[]
  provisional: boolean
  cutAfterId: string | null
}

export function tonightBoard(
  entries: Entry[],
  settings: Settings,
  status: 'scheduled' | 'checkin' | 'scoring' | 'final9' | 'results' | 'complete' | EventStatus,
  storedCut?: number | null,
): TonightBoard {
  const provisional = status === 'scheduled' || status === 'checkin' || status === 'scoring'
  const liveStationMode = entries.some(e => e.station_scores != null)

  const liveRaw18 = (e: Entry): number | null => {
    const t18 = totals(e).t18
    if (t18 != null) return t18
    const f = displayedFront(e)
    const b = displayedBack(e)
    if (f == null && b == null) return null
    return (f ?? 0) + (b ?? 0)
  }

  const r18 = rank18(entries, settings)
  const completedEntries = r18.filter(r => r.totals.t18 != null)

  const toRow = (r: Ranked): TonightBoardRow => ({
    id: r.entry.id,
    place: r.place,
    front: displayedFront(r.entry),
    back: displayedBack(r.entry),
    t18: r.totals.t18,
    finalNine: r.entry.made_final && typeof r.entry.score_final === 'number' ? r.entry.score_final : null,
    night: liveNightTotal(r.entry),
  })

  const toUnfinishedRow = (e: Entry): TonightBoardRow => ({
    id: e.id,
    place: null,
    front: displayedFront(e),
    back: displayedBack(e),
    t18: null,
    finalNine: e.made_final && typeof e.score_final === 'number' ? e.score_final : null,
    night: liveNightTotal(e),
  })

  let completed: TonightBoardRow[]
  let cutAfterId: string | null = null

  if (provisional) {
    if (liveStationMode) {
      const cutMode: Record<CutTieMode, TieMode> = { include: 'split', playoff: 'playoff', countback: 'countback' }
      const rankedLive = rank(
        entries.filter(e => liveRaw18(e) != null),
        {
          score: liveRaw18,
          mode: cutMode[settings.ties.cut],
          countback: settings.ties.countback.filter(k => k !== 'final9' && k !== 'f_b1'),
        },
      )
      completed = rankedLive.map(r => ({ ...toRow(r), t18: liveRaw18(r.entry) }))
      const cut = effectiveCut(storedCut ?? null, entries.length, settings)
      for (let i = completed.length - 1; i >= 0; i--) {
        const p = completed[i].place
        if (p != null && p > 0 && p <= cut) {
          cutAfterId = completed[i].id
          break
        }
      }
      const unscored = entries
        .filter(e => liveRaw18(e) == null)
        .sort(byEntryOrder)
        .map(toUnfinishedRow)
      return { completed, partial: [], unscored, provisional, cutAfterId }
    }

    completed = completedEntries.map(toRow)
    const qualIds = qualifiers(entries, effectiveCut(storedCut ?? null, entries.length, settings), settings)
    for (let i = completed.length - 1; i >= 0; i--) {
      if (qualIds.has(completed[i].id)) {
        cutAfterId = completed[i].id
        break
      }
    }
  } else {
    const completed18 = entries.filter(e => totals(e).t18 != null)
    const rankedFinal = rank(completed18, {
      score: e => (e.made_final && liveNightTotal(e) != null ? liveNightTotal(e) : totals(e).t18),
      group: e =>
        !e.made_final
          ? 2
          : status === 'final9'
            ? 0
            : liveNightTotal(e) != null
              ? 0
              : 1,
      mode: settings.ties.placement,
      countback: settings.ties.countback,
    })
    const finalists: TonightBoardRow[] = []
    const nonFinalists: TonightBoardRow[] = []
    for (const r of rankedFinal) {
      if (r.entry.made_final) {
        finalists.push(toRow(r))
      } else {
        nonFinalists.push(toRow(r))
      }
    }
    completed = [...finalists, ...nonFinalists]
    cutAfterId = finalists.length > 0 ? finalists[finalists.length - 1].id : null
  }

  const partialEntries: Entry[] = []
  const unscoredEntries: Entry[] = []

  for (const e of entries) {
    if (totals(e).t18 != null) continue
    if (e.score_front != null || e.score_back != null) {
      partialEntries.push(e)
    } else {
      unscoredEntries.push(e)
    }
  }

  partialEntries.sort((a, b) => {
    const sa = (displayedFront(a) ?? 0) + (displayedBack(a) ?? 0)
    const sb = (displayedFront(b) ?? 0) + (displayedBack(b) ?? 0)
    return sb - sa || byEntryOrder(a, b)
  })
  unscoredEntries.sort(byEntryOrder)

  const partial = partialEntries.map(toUnfinishedRow)
  const unscored = unscoredEntries.map(toUnfinishedRow)

  return { completed, partial, unscored, provisional, cutAfterId }
}

// ---------------------------------------------------------------------------
// Distribute place-based values (payouts, points) — tied places share evenly
// ---------------------------------------------------------------------------
export const cents = (n: number) => Math.round(n * 100) / 100

export function distribute(ranked: Ranked[], values: number[]): Map<string, number> {
  const out = new Map<string, number>()
  const byPlace = new Map<number, Ranked[]>()
  ranked.forEach(r => byPlace.set(r.place, [...(byPlace.get(r.place) ?? []), r]))
  for (const [place, group] of byPlace) {
    if (place < 1) continue
    const slice = values.slice(place - 1, place - 1 + group.length)
    const each = slice.reduce((a, b) => a + (b || 0), 0) / group.length
    group.forEach(r => out.set(r.entry.id, cents(each)))
  }
  return out
}


// ---------------------------------------------------------------------------
// Tags — highest finisher among tag holders gets the lowest tag.
// Only players who bought in (inTags) are in the pool. Omit inTags to keep
// every carried number, which is how nights worked before the opt-in.
// ---------------------------------------------------------------------------
export function redistributeTags(ranked: Ranked[], inTags?: (playerId: string) => boolean): Map<string, number> {
  const opted = inTags ?? (() => true)
  const holders = ranked.filter(r => r.entry.tag_in != null && opted(r.entry.player_id))
  const tags = holders.map(r => r.entry.tag_in as number).sort((a, b) => a - b)
  return new Map(holders.map((r, i) => [r.entry.id, tags[i]]))
}

/** Return any tag_in numbers held by 2+ opted-in players in the same division. */
export function duplicateTagIns(
  entries: Entry[],
  inTags?: (playerId: string) => boolean,
): { tag: number; entries: Entry[] }[] {
  const opted = inTags ?? (() => true)
  const byTag = new Map<number, Entry[]>()
  for (const e of entries) {
    if (e.tag_in == null || !opted(e.player_id)) continue
    const list = byTag.get(e.tag_in)
    if (list) list.push(e)
    else byTag.set(e.tag_in, [e])
  }
  return [...byTag.entries()]
    .filter(([, list]) => list.length > 1)
    .sort((a, b) => a[0] - b[0])
    .map(([tag, list]) => ({ tag, entries: list }))
}

/**
 * First event of a season: opted-in players who played get tag 1, 2, 3…
 * in the same order rankFinal already produced (score, then the tiebreak,
 * then check-in order). Unfinished rows sit at the end and take the last numbers.
 */
export function initialTagAssignment(ranked: Ranked[], inTags: (playerId: string) => boolean): Map<string, number> {
  const buyers = ranked.filter(r => inTags(r.entry.player_id))
  return new Map(buyers.map((r, i) => [r.entry.id, i + 1]))
}

/**
 * Final tag numbers for players who missed the Final 9 cut.
 * Because every finalist finishes ahead of every non-finalist, non-cut tags are
 * 100% determined as soon as the cut is set and do not depend on Final 9 play.
 */
export function nonCutTagAssignments(
  entries: Entry[],
  settings: Settings,
  inTags: (playerId: string) => boolean,
  openingTagNight: boolean,
): Map<string, number> {
  if (!entries.some(e => e.made_final)) return new Map()
  const ranked = rankFinal(entries, settings)
  const fullMap = openingTagNight
    ? initialTagAssignment(ranked, inTags)
    : redistributeTags(ranked, inTags)
  const out = new Map<string, number>()
  for (const r of ranked) {
    if (r.entry.made_final) continue
    const tag = fullMap.get(r.entry.id)
    if (tag != null) out.set(r.entry.id, tag)
  }
  return out
}


/** Finalists whose Final 9 round is missing or still has unscored stations. */
export function unfinishedFinalists(entries: readonly Entry[]): Entry[] {
  return entries.filter(e => {
    if (!e.made_final) return false
    const st = e.station_scores?.final
    if (Array.isArray(st) && st.length === 9) {
      const scoredCount = st.filter(v => v === 0 || v === 1 || v === 2).length
      if (scoredCount > 0 && scoredCount < 9) return true
    }
    return totals(e).f == null
  })
}

/** The earliest event in the season is the one that deals tags. */
export function isOpeningTagNight(
  events: { id: string; event_date: string; created_at?: string | null }[],
  eventId: string,
): boolean {
  if (events.length === 0) return false
  const first = [...events].sort((a, b) =>
    a.event_date.localeCompare(b.event_date)
    || (a.created_at ?? '').localeCompare(b.created_at ?? '')
    || a.id.localeCompare(b.id),
  )[0]
  return first.id === eventId
}

export const WEEK1_EVENT_ID = 'e1ff57b8-9569-485d-aaa2-d538470bf9f4'

export function isSeason9Week1(
  event: { id?: string | null; season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
): boolean {
  if (!event) return false
  if (event.id === WEEK1_EVENT_ID) return true
  return (
    event.season_id === '81298495-f87c-4d7c-a344-89b97e587d9b' &&
    event.event_date === '2026-11-05' &&
    (event.name == null || event.name.trim() === '' || event.name.trim() === 'Week 1')
  )
}

export function week1AllowsScorePatch(
  event: { id?: string | null; season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
  patch: Partial<Entry> | Record<string, unknown>,
): boolean {
  if (!isSeason9Week1(event)) return true
  return !patch || Object.keys(patch).length === 0
}

export function week1AllowsEventPatch(
  event: { id?: string | null; season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
  patch: Record<string, unknown>,
): boolean {
  if (!isSeason9Week1(event)) return true
  return !patch || Object.keys(patch).length === 0
}

export function week1AllowsCheckin(
  event: { season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
): boolean {
  return !isSeason9Week1(event)
}

export function week1AllowsEntryDelete(
  event: { season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
): boolean {
  return !isSeason9Week1(event)
}

export function week1AllowsFinalize(
  event: { season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
): boolean {
  return !isSeason9Week1(event)
}

export function week1AllowsPlayerDelete(
  playerEntries: { event_id: string }[],
  events: { id: string; season_id?: string | null; event_date?: string | null; name?: string | null }[],
): boolean {
  const eventMap = new Map(events.map(ev => [ev.id, ev]))
  return !playerEntries.some(e => isSeason9Week1(eventMap.get(e.event_id)))
}

export function canDeletePlayer(
  playerEntries: { event_id: string; place?: number | null }[],
  events: { id: string; season_id?: string | null; event_date?: string | null; name?: string | null; status?: string | null }[],
): boolean {
  if (!week1AllowsPlayerDelete(playerEntries, events)) return false
  return playerEntries.length === 0
}

export function historicalEighteenWrite(
  entry: Entry,
  next: number | null,
): { omit: true } | { omit: false; score_18: number | null } {
  if (entry.score_front != null || entry.score_back != null) {
    return { omit: true }
  }
  return { omit: false, score_18: next }
}

export function historicalEntryUpdatePayload(
  event: { season_id?: string | null; event_date?: string | null; name?: string | null } | null | undefined,
  editEntry: Entry,
  form: {
    made_final?: boolean
    place?: number | null
    payout?: number
    points?: number
    awards?: Entry['awards']
    tag_in?: number | null
    tag_out?: number | null
    score_18?: number | null
    score_final?: number | null
  },
): Record<string, unknown> | null {
  if (isSeason9Week1(event)) return null
  const score = (v: number | null | undefined, max: number) =>
    v == null || Number.isNaN(v) ? null : clampScore(String(v), max)
  const write18 = historicalEighteenWrite(editEntry, score(form.score_18, MAX_18))
  const payload: Record<string, unknown> = {
    made_final: Boolean(form.made_final),
    place: form.place ?? null,
    payout: form.payout ?? 0,
    points: form.points ?? 0,
    awards: form.awards ?? [],
    tag_in: form.tag_in ?? null,
    tag_out: form.tag_out ?? null,
    score_final: score(form.score_final, MAX_FINAL),
  }
  if (!write18.omit) {
    payload.score_18 = write18.score_18
  }
  return payload
}

