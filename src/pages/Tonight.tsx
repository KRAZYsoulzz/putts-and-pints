import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { effectiveIsAdmin, isProjectorMode, useAutoScroll } from '../lib/projector'
import {
  Check,
  ChevronRight,
  Copy,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Shuffle,
  Sparkles,
  Trophy,
  Tv,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useData, must } from '../lib/store'
import { useSpecialEvents } from '../lib/special-events-store'
import { matchSpecialEventForSchedule } from '../lib/special-events'
import { insertTagSaleLedger } from '../lib/tag-edit'
import ShareRecapDialog from '../components/ShareRecapDialog'
import { buildPuttNightGraphicData, formatPuttNightRecap, type RecapGraphicData } from '../lib/share-recap'
import { supabase } from '../lib/supabase'
import { askConfirm, messageOf, reportError, reportInfo } from '../lib/notify'
import {
  AWARD_LABEL,
  AWARD_SHORT,
  AWARDS,
  type Award,
  type Division,
  type Entry,
  type EventStatus,
  type Fund,
  type Player,
  type PPEvent,
} from '../lib/types'
import { applyScoreDirty, byEntryOrder, canAdvanceToStatus, canConfirmCut, cents, computeNineCommit, cutConfirmationReady, displayedBack, displayedFront, duplicateTagIns, effectiveCut, eighteenGridRows, final9EntryOrder, hasPerfectNineScore, highScoreWinnerIds, isOpeningTagNight, isSeason9Week1, liveNightTotal, MAX_FINAL, MAX_NINE, mergeNinePatch, nonCutTagAssignments, qualifiers, seasonHighScoreRecord, suggestedCut, tonightBoard, totals, unfinishedFinalists, week1AllowsScorePatch, type Ranked } from '../lib/scoring'
import { completeRefresh, requestRefresh, type ScoreBoard } from '../lib/score-refresh'
import { balances, bonusPayoutsByEntry, clampPaidPlaces, divisionResult, eventLedgerPosted, effectiveBar, eventMoney, otherDivisionNights, paidPlaceCount, payoutPool, payoutsForPlaceCount, PLACE_REMAINDER_BACKUP_NOTE, placeBudget, placeRemainder, postedBonusCost, postedPlaceRemainder, postedRemainderBackup, suggestedPaidPlaces } from '../lib/money'
import { duplicateName, friendlyError, normalizeName, parseTag, payoutIssue, payoutRejectMessage, tagTakenTonight } from '../lib/validation'
import { buyingTagAfter, checkinTagIn, freshBuyingTag, newPlayerInsert } from '../lib/newPlayer'
import {
  canEditDivisionPayouts,
  createCorrectionDraft,
  createEmptyDivisionCloseState,
  executeCorrectionFlow,
  executeDivisionCloseFlow,
  hydrateDivisionCloseState,
  isLatestPostedNight,
  isWeek1Event,
  openPoolDeficit,
  type CorrectionDraft,
  type DivisionCloseState,
} from '../lib/closeout'
import DivisionCloseoutPanel from '../components/DivisionCloseoutPanel'
import CorrectionDraftPanel from '../components/CorrectionDraftPanel'
import { Dialog, DivisionSeg, Menu, MoneyInput, PageHead, ScoreInput, Seg, Stat, Toggle, money, ordinal } from '../components/ui'
import {
  assignPlayerToSmallestCard,
  cardSizeForDivision,
  clearEventCards,
  generateEventCards,
  generateFinal9Cards,
  generateFinal9CardsForDivision,
  loadCheckinViewMode,
  loadEventCards,
  loadScoreViewMode,
  movePlayerBetweenCards,
  playerCardLabelMap,
  removePlayerFromCards,
  resolveEventCards,
  saveCheckinViewMode,
  saveEventCards,
  saveScoreViewMode,
  shuffleDivisionCards,
  type CardSortMode,
  type PPCard,
  type PPEvtCards,
} from '../lib/cards'
import {
  clearStationRound,
  leaderboardThruLabel,
  stationProgressLabel,
  type PuttCardRound,
} from '../lib/putt-stations'
import PuttNightCardScorer from '../components/PuttNightCardScorer'
import { localTodayIso } from '../lib/special-events'

const STEPS: { status: EventStatus; label: string }[] = [
  { status: 'checkin', label: '1. Check-in' },
  { status: 'scoring', label: '2. 18 Holes' },
  { status: 'final9', label: '3. Final 9' },
  { status: 'results', label: '4. Results & Payouts' },
]

const DIVS: Division[] = ['M', 'W']

function LeaderboardDivisionColumn({
  d,
  dEntries,
  board,
  entryMap,
  playerById,
  isProjector,
  cardNumberByPlayer,
  eventStatus,
}: {
  d: Division
  dEntries: Entry[]
  board: ReturnType<typeof tonightBoard>
  entryMap: Map<string, Entry>
  playerById: Map<string, Player>
  isProjector: boolean
  cardNumberByPlayer?: Map<string, number>
  eventStatus?: EventStatus
}) {
  const scrollRef = useAutoScroll<HTMLDivElement>(isProjector)
  const showFinalCols =
    eventStatus === 'final9' || eventStatus === 'results' || eventStatus === 'complete'
  const colCount = showFinalCols ? 8 : 6

  const renderRow = (row: typeof board.completed[number]) => {
    const ent = entryMap.get(row.id)
    const p = ent ? playerById.get(ent.player_id) : null
    const playerName = p?.name ?? 'Unknown Player'
    const cardNum = ent ? cardNumberByPlayer?.get(ent.player_id) : undefined
    const thru = ent ? leaderboardThruLabel(ent, eventStatus ?? 'scoring') : '—'
    return (
      <tr key={row.id} className={row.place === 1 ? 'leader' : ''}>
        <td className="place col-plc">{row.place != null && row.place > 0 ? ordinal(row.place) : '—'}</td>
        <td className="strong col-player" title={playerName}>
          <span className="player-name">{playerName}</span>
          {cardNum != null && (
            <span className="chip" style={{ marginLeft: 5 }}>C{cardNum}</span>
          )}
          {ent?.awards && ent.awards.length > 0 && (
            <span className="chips">
              {ent.awards.map(a => <span key={a} className="chip chip-teal">{AWARD_SHORT[a]}</span>)}
            </span>
          )}
        </td>
        <td className={`c num col-thru${thru === '—' || thru === 'Cut' ? ' faint' : thru === 'F' ? ' strong' : ''}`}>{thru}</td>
        <td className="c col-score">{row.front != null ? row.front : '—'}</td>
        <td className="c col-score">{row.back != null ? row.back : '—'}</td>
        <td className={`c bl col-score ${showFinalCols ? 'strong' : 'big'}`}>{row.t18 != null ? row.t18 : '—'}</td>
        {showFinalCols && (
          <>
            <td className="c bl col-score">{row.finalNine != null ? row.finalNine : '—'}</td>
            <td className="c bl big col-score">{row.night != null ? row.night : '—'}</td>
          </>
        )}
      </tr>
    )
  }

  const allEmpty = board.completed.length === 0 && board.partial.length === 0 && board.unscored.length === 0

  return (
    <div className="stack leaderboard-division">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 className="display" style={{ fontSize: 18 }}>
          {d === 'M' ? "Men's Division" : "Women's Division"}
        </h3>
        <span className="muted" style={{ fontSize: 12 }}>
          {dEntries.length} {dEntries.length === 1 ? 'player' : 'players'}
        </span>
      </div>
      <div className="panel">
        <div className="table-wrap" ref={scrollRef}>
          <table className="table leaderboard-table">
            <thead>
              <tr>
                <th className="col-plc">Plc</th>
                <th className="col-player">Player</th>
                <th className="c col-thru" title="Holes completed in current round">Thru</th>
                <th className="c col-score" title="Front 9">F9</th>
                <th className="c col-score" title="Back 9">B9</th>
                <th className="c bl col-score" title="18-Hole Total">18</th>
                {showFinalCols && (
                  <>
                    <th className="c bl col-score" title="Final 9">Fin 9</th>
                    <th className="c bl col-score" title="Night Total">Tot</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {allEmpty ? (
                <tr>
                  <td colSpan={colCount} style={{ textAlign: 'center', padding: '24px 0' }} className="muted">
                    No players checked into this division yet.
                  </td>
                </tr>
              ) : (
                <>
                  {board.completed.map(row => (
                    <Fragment key={row.id}>
                      {renderRow(row)}
                      {row.id === board.cutAfterId && (
                        <tr className="cut-line">
                          <td
                            colSpan={colCount}
                            style={{
                              textAlign: 'center',
                              background: 'var(--surface-2)',
                              padding: '2px 8px',
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--orange)',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Cut line ({board.provisional ? 'provisional' : 'confirmed'})
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                  {board.partial.map(row => renderRow(row))}
                  {board.unscored.map(row => renderRow(row))}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

interface TonightProps {
  projectorMode?: boolean
}

export default function Tonight({ projectorMode }: TonightProps = {}) {
  const data = useData()
  const {
    isAdmin: authIsAdmin, season, settings, liveEvent, events, viewEventId, openEvent, loading,
    entries, players, playerById, tags, ledger, records, reload, patchEntry, patchEvent, saveCardsToEvent,
    eventCardPins, regenerateEventCardPin, unlockEventCardWithPin, isEventCardUnlocked, submitEventCardStationScores,
  } = data

  const nav = useNavigate()
  const [searchParams] = useSearchParams()
  const isProjector = isProjectorMode(projectorMode, searchParams.toString())
  const isAdmin = effectiveIsAdmin(authIsAdmin, isProjector)
  // /tv renders outside the app shell, so it needs its own main landmark.
  // ?projector=true stays inside the shell, which already has one.
  const Frame = projectorMode ? 'main' : 'div'
  const frameProps = projectorMode ? { id: 'main', tabIndex: -1 as const } : {}
  const { liveSpecialEvent, events: specialEvents } = useSpecialEvents()

  const specialBanner = !isProjector && liveSpecialEvent ? (
    <div className="notice special-banner">
      <div className="row" style={{ gap: 10 }}>
        <Sparkles size={16} />
        <span>
          <strong>Live Special Event:</strong> {liveSpecialEvent.name}
          {liveSpecialEvent.location ? ` · ${liveSpecialEvent.location}` : ''}
          <span className="chip" style={{ marginLeft: 8 }}>{liveSpecialEvent.status}</span>
        </span>
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => nav('/special-events')}>
        Open Event <ChevronRight size={14} />
      </button>
    </div>
  ) : null

  useEffect(() => {
    if (!isProjector) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        nav('/')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isProjector, nav])

  const event = (viewEventId ? events.find(e => e.id === viewEventId) : null) ?? liveEvent

  const [division, setDivision] = useState<Division>('M')
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; entry: Entry } | null>(null)
  const [upDate, setUpDate] = useState('')
  const [upName, setUpName] = useState('')
  const [upEditId, setUpEditId] = useState<string | null>(null)
  const [addPlayerOpen, setAddPlayerOpen] = useState(false)
  const [searchName, setSearchName] = useState('')
  const [newPlayerDiv, setNewPlayerDiv] = useState<Division>('M')
  const [lastCheckedIn, setLastCheckedIn] = useState('')
  const [checkinDivFilter, setCheckinDivFilter] = useState<'ALL' | Division>('ALL')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [buyingTag, setBuyingTag] = useState(freshBuyingTag)
  const [createError, setCreateError] = useState('')
  const [isFinalizing, setIsFinalizing] = useState(false)
  const [startOpen, setStartOpen] = useState(false)
  const [eventName, setEventName] = useState('')
  const [eventDate, setEventDate] = useState(() => localTodayIso())
  const [barError, setBarError] = useState('')
  const [payoutNote, setPayoutNote] = useState<{ scope: string; text: string } | null>(null)
  const [cutOverride, setCutOverride] = useState<{ key: string; value: number } | null>(null)
  const [scoreSaveCount, setScoreSaveCount] = useState(0)
  const [scoreDirtyCount, setScoreDirtyCount] = useState(0)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshStatus, setRefreshStatus] = useState<string | null>(null)
  const [closeStates, setCloseStates] = useState<Record<string, DivisionCloseState>>({})
  const [closePreviews, setClosePreviews] = useState<Record<string, string>>({})
  const [correctionDrafts, setCorrectionDrafts] = useState<Record<string, CorrectionDraft | null>>({})
  const [correctionError, setCorrectionError] = useState<string | null>(null)
  const [reopenedDivisions, setReopenedDivisions] = useState<Record<string, boolean>>({})
  const [shareRecap, setShareRecap] = useState<{ text: string; graphic: RecapGraphicData } | null>(null)
  const autoAwardDismissedRef = useRef<Set<string>>(new Set())
  const autoAwardAppliedRef = useRef<Set<string>>(new Set())
  const manualPayoutEditRef = useRef<Set<string>>(new Set())

  const [eventCards, setEventCards] = useState<PPEvtCards | null>(() => {
    if (!event) return null
    return resolveEventCards(event.id, event.cards, loadEventCards(event.id))
  })
  const prevRemoteCardsRef = useRef<Record<string, string | null | undefined>>({})
  const [makeCardsOpen, setMakeCardsOpen] = useState(false)
  const [cardSizeMenInput, setCardSizeMenInput] = useState(4)
  const [cardSizeWomenInput, setCardSizeWomenInput] = useState(4)
  const [cardSortInput, setCardSortInput] = useState<CardSortMode>('checkin')
  const [scoreViewMode, setScoreViewMode] = useState<'list' | 'card'>(loadScoreViewMode)
  const [checkinViewMode, setCheckinViewMode] = useState<'list' | 'card'>(loadCheckinViewMode)
  const [scorerModal, setScorerModal] = useState<{ eventId: string; round: PuttCardRound; cardId: string } | null>(null)
  const [lastScorer, setLastScorer] = useState<{ eventId: string; round: PuttCardRound; cardId: string } | null>(null)

  useEffect(() => {
    if (scorerModal) setLastScorer(scorerModal)
  }, [scorerModal])

  useEffect(() => {
    if (!event) {
      setEventCards(null)
      return
    }
    if (event.cards != null) {
      const loaded = resolveEventCards(event.id, event.cards, null)
      setEventCards(loaded)
      if (loaded) {
        if (!isSeason9Week1(event)) saveEventCards(event.id, loaded, event)
        setCardSizeMenInput(cardSizeForDivision(loaded, 'M'))
        setCardSizeWomenInput(cardSizeForDivision(loaded, 'W'))
        if (loaded.sortMode) setCardSortInput(loaded.sortMode)
      }
      prevRemoteCardsRef.current[event.id] = loaded?.updatedAt ?? null
      return
    }
    if (event.cards === null && prevRemoteCardsRef.current[event.id]) {
      setEventCards(null)
      clearEventCards(event.id, event)
      prevRemoteCardsRef.current[event.id] = null
      return
    }
    const loaded = loadEventCards(event.id)
    setEventCards(loaded)
    if (loaded) {
      setCardSizeMenInput(cardSizeForDivision(loaded, 'M'))
      setCardSizeWomenInput(cardSizeForDivision(loaded, 'W'))
      if (loaded.sortMode) setCardSortInput(loaded.sortMode)
    }
  }, [event?.id, event?.cards])

  const checkingIn = useRef(new Set<string>())
  const dirtyScores = useRef(new Set<string>())
  const scoreSaves = useRef(0)
  const refreshLock = useRef(false)
  const prefilled = useRef(new Set<string>())
  const defaultedCut = useRef(new Set<string>())
  const cutRef = useRef<Partial<Record<Division, number>>>({})
  const paidCountRef = useRef<{ key: string; n: number }>({ key: '', n: 0 })
  const queue = useRef(Promise.resolve())
  const entriesRef = useRef(entries)
  const settingsRef = useRef(settings)
  const payoutNoteTimer = useRef<number | undefined>(undefined)
  useEffect(() => { entriesRef.current = entries }, [entries])
  useEffect(() => () => window.clearTimeout(payoutNoteTimer.current), [])
  useEffect(() => { settingsRef.current = settings }, [settings])

  const scoreBoard = (): ScoreBoard => ({
    server: {},
    local: {},
    draft: dirtyScores.current.size > 0 ? { id: 'open', raw: 'pending' } : null,
    savesInFlight: scoreSaves.current,
    refreshing: refreshLock.current,
    status: refreshStatus,
  })

  const markScoreDirty = (id: string, field: 'front' | 'back' | 'final', dirty: boolean) => {
    dirtyScores.current = applyScoreDirty(dirtyScores.current, id, field, dirty)
    setScoreDirtyCount(dirtyScores.current.size)
  }

  const saveScore = (id: string, patch: Partial<Entry>) => {
    if (isSeason9Week1(event) && !week1AllowsScorePatch(event, patch)) {
      return Promise.resolve(false)
    }
    const latest = entriesRef.current.find(e => e.id === id)
    let nextPatch = patch
    if (
      latest &&
      (Object.prototype.hasOwnProperty.call(patch, 'score_front') ||
        Object.prototype.hasOwnProperty.call(patch, 'score_back') ||
        Object.prototype.hasOwnProperty.call(patch, 'score_18'))
    ) {
      const merged = mergeNinePatch(latest, patch)
      nextPatch = { ...patch, score_18: merged.score_18 }
      entriesRef.current = entriesRef.current.map(e => (e.id === id ? merged : e))
    }
    scoreSaves.current += 1
    setScoreSaveCount(scoreSaves.current)
    return patchEntry(id, nextPatch).finally(() => {
      scoreSaves.current = Math.max(0, scoreSaves.current - 1)
      setScoreSaveCount(scoreSaves.current)
    })
  }

  const refreshScores = async () => {
    const decision = requestRefresh(scoreBoard())
    setRefreshStatus(decision.board.status)
    if (!decision.fetch) return
    refreshLock.current = true
    setIsRefreshing(true)
    try {
      const result = await reload()
      const finished = completeRefresh(
        {
          ...scoreBoard(),
          refreshing: true,
          savesInFlight: result === 'busy' ? Math.max(scoreSaves.current, 1) : scoreSaves.current,
        },
        result === 'applied' ? {} : { error: result === 'busy' ? 'Saving score…' : "Couldn't refresh scores." },
      )
      setRefreshStatus(finished.status)
    } catch (err) {
      console.error(err)
      setRefreshStatus("Couldn't refresh scores.")
    } finally {
      refreshLock.current = false
      setIsRefreshing(false)
    }
  }

  const divEntries = useMemo(
    () => entries.filter(e => e.event_id === event?.id && e.division === division),
    [entries, event?.id, division],
  )
  const orderedEntries = useMemo(() => [...divEntries].sort(byEntryOrder), [divEntries])
  const final9Entries = useMemo(
    () => final9EntryOrder(divEntries, settings),
    [divEntries, settings],
  )

  const counts = useMemo(() => {
    const active = entries.filter(e => e.event_id === event?.id)
    return {
      M: active.filter(e => e.division === 'M').length,
      W: active.filter(e => e.division === 'W').length,
    }
  }, [entries, event?.id])

  const moneyCalc = useMemo(() => eventMoney(counts, settings), [counts, settings])
  // Bar match follows the check-ins unless a director typed an amount.
  const barOf = (ev: PPEvent, d: Division) => {
    const mine = entries.filter(e => e.event_id === ev.id)
    return effectiveBar(ev, d, { M: mine.filter(e => e.division === 'M').length, W: mine.filter(e => e.division === 'W').length }, settings)
  }
  const barAmount = event ? barOf(event, division) : 0
  // First event of the season sets the high-score record and does not pay it.
  const openingNight = Boolean(event && isOpeningTagNight(events, event.id))
  // Fixed bonuses (P5, P4, High Score) pull from Backup Pot first then Perfect Round,
  // so they do not reduce the place payout pool. Completed legacy nights keep posted deductions.
  const bonusCost = event?.status === 'complete'
    ? postedBonusCost(ledger, event.id, division)
    : 0
  const pool = useMemo(
    () => payoutPool(counts[division], barAmount, settings, bonusCost),
    [counts, division, barAmount, settings, bonusCost],
  )
  const curBalances = useMemo(() => balances(ledger, division), [ledger, division])
  // Pots as they stood before this night, so a reopened night is not counted against itself.
  const priorBalances = useMemo(
    () => balances(ledger.filter(r => r.event_id !== event?.id), division),
    [ledger, division, event?.id],
  )
  const payoutsList = useMemo(
    () => (division === 'M' ? event?.payouts_men : event?.payouts_women) ?? [],
    [division, event?.payouts_men, event?.payouts_women],
  )

  const priorRecords = useMemo<Record<Division, number | null>>(() => {
    const priorEvents = event ? events.filter(ev => ev.id !== event.id) : events
    return {
      M: seasonHighScoreRecord({ entries, events: priorEvents, division: 'M', playerById }).score,
      W: seasonHighScoreRecord({ entries, events: priorEvents, division: 'W', playerById }).score,
    }
  }, [entries, events, event, playerById])

  const inTags = (playerId: string) => playerById.get(playerId)?.in_tags === true
  const result = useMemo(() => divisionResult({
    division,
    entries: divEntries,
    payoutPlaces: payoutsList,
    settings,
    balances: priorBalances,
    barMatch: barAmount,
    priorRecord: priorRecords[division],
    openingNight,
    cohort: event ? otherDivisionNights(division, event.id, entries, ledger) : [],
    tagPlan: event && isOpeningTagNight(events, event.id) ? 'opening' : 'redistribute',
    inTags: (playerId) => playerById.get(playerId)?.in_tags === true,
    bonusesFromPot: event?.status !== 'complete',
  }), [division, divEntries, payoutsList, settings, priorBalances, barAmount, priorRecords, event, events, entries, ledger, playerById, openingNight])

  const rankedById = useMemo(() => new Map(result.ranked.map(r => [r.entry.id, r])), [result])

  const divCards = useMemo(() => {
    return eventCards?.cards[division] ?? []
  }, [eventCards, division])

  const divCardPlayerIds = useMemo(() => {
    return new Set(divCards.flatMap(c => c.playerIds))
  }, [divCards])

  const all18Cards = useMemo(
    () => [...(eventCards?.cards.M ?? []), ...(eventCards?.cards.W ?? [])],
    [eventCards],
  )

  const divFinal9Cards = useMemo(
    () => eventCards?.final9Cards?.[division] ?? [],
    [eventCards, division],
  )

  const allFinal9Cards = useMemo(
    () => [...(eventCards?.final9Cards?.M ?? []), ...(eventCards?.final9Cards?.W ?? [])],
    [eventCards],
  )

  const divFinal9CardPlayerIds = useMemo(
    () => new Set(divFinal9Cards.flatMap(c => c.playerIds)),
    [divFinal9Cards],
  )

  const placeKey = `${event?.id ?? ''}|${division}`

  // Suggest payouts as soon as a night reaches Final 9 or Results, so the director can
  // preview and adjust paid places for announcements before closing scoring.
  useEffect(() => {
    if (!event || (event.status !== 'final9' && event.status !== 'results') || !isAdmin || isSeason9Week1(event) || isWeek1Event(event)) return
    if (prefilled.current.has(event.id)) return
    if ((event.payouts_men?.length ?? 0) > 0 && (event.payouts_women?.length ?? 0) > 0) {
      prefilled.current.add(event.id)
      return
    }
    prefilled.current.add(event.id)
    const patch: Partial<PPEvent> = {}
    for (const d of DIVS) {
      const list = d === 'M' ? event.payouts_men : event.payouts_women
      if (list && list.length > 0) continue
      const group = entries.filter(e => e.event_id === event.id && e.division === d)
      const net = payoutPool(group.length, barOf(event, d), settings, 0)
      const next = payoutsForPlaceCount(net, suggestedPaidPlaces(group.length, settings))
      if (d === 'M') patch.payouts_men = next
      else patch.payouts_women = next
    }
    if (patch.payouts_men || patch.payouts_women) void patchEvent(event.id, patch)
  }, [event, entries, events, ledger, isAdmin, settings, patchEvent])

  // A women's cut saved as 0 (empty field at the time, or half of one player
  // rounded down) stays 0 after players arrive, so nobody makes the final.
  // Fill a sensible half-field cut once and mark those qualifiers.
  useEffect(() => {
    if (!event || event.status !== 'final9' || !isAdmin || isSeason9Week1(event) || isWeek1Event(event)) return
    for (const d of DIVS) {
      const field = entries.filter(e => e.event_id === event.id && e.division === d)
      if (!field.length) continue
      const stored = d === 'M' ? event.final_cut_men : event.final_cut_women
      if (stored != null && stored >= 1) continue
      const key = `${event.id}|${d}|${field.length}`
      if (defaultedCut.current.has(key)) continue
      defaultedCut.current.add(key)
      const cut = suggestedCut(field.length, settings)
      void patchEvent(event.id, d === 'M' ? { final_cut_men: cut } : { final_cut_women: cut })
      const ids = qualifiers(field, cut, settings)
      for (const ent of field) {
        if (ent.made_final !== ids.has(ent.id)) void patchEntry(ent.id, { made_final: ids.has(ent.id) })
      }
    }
  }, [event, entries, isAdmin, settings, patchEvent, patchEntry])

  // Auto-detect score-derived awards (High Score record breakers & manual 50-pt Perfect Rounds)
  // so the director never has to remember to manually add them on the payout screen.
  useEffect(() => {
    if (!event || !isAdmin || isSeason9Week1(event) || isWeek1Event(event)) return
    if (event.status !== 'scoring' && event.status !== 'final9' && event.status !== 'results') return
    for (const d of DIVS) {
      const closed = d === 'M' ? Boolean(event.pp_closed_men) : Boolean(event.pp_closed_women)
      if (closed) continue
      const field = entries.filter(e => e.event_id === event.id && e.division === d)
      if (!field.length) continue
      const hsWinners = highScoreWinnerIds(field, priorRecords[d], openingNight)
      for (const ent of field) {
        const cur = ent.awards ?? []
        let next = cur
        const hsKey = `${event.id}:${ent.id}:high_score`
        if (hsWinners.has(ent.id)) {
          if (!next.includes('high_score') && !autoAwardDismissedRef.current.has(hsKey)) {
            next = [...next, 'high_score']
            autoAwardAppliedRef.current.add(hsKey)
          }
        } else if (next.includes('high_score') && autoAwardAppliedRef.current.has(hsKey)) {
          next = next.filter(a => a !== 'high_score')
          autoAwardAppliedRef.current.delete(hsKey)
        }

        if (hasPerfectNineScore(ent)) {
          for (const pa of ['perfect_round', 'perfect5', 'perfect4'] as const) {
            const pKey = `${event.id}:${ent.id}:${pa}`
            if (!next.includes(pa) && !autoAwardDismissedRef.current.has(pKey)) {
              next = [...next, pa]
              autoAwardAppliedRef.current.add(pKey)
            }
          }
        }

        if (next !== cur) {
          const added = next.filter(a => !cur.includes(a))
          if (added.length > 0) {
            const pName = playerById.get(ent.player_id)?.name ?? 'Player'
            const labels = added.map(a => AWARD_LABEL[a]).join(', ')
            reportInfo(`🏆 Bonus hit! ${pName} earned ${labels} — fixed $10 bonus (pulled from Backup / Perfect Round pot).`)
          }
          void patchEntry(ent.id, { awards: next })
        }
      }
    }
  }, [event, entries, isAdmin, priorRecords, openingNight, patchEntry, playerById])

  // Auto-keep unedited (or over-pool) place payouts synced when the net pool changes
  // (e.g. when High Score / Perfect 4 / Perfect 5 hits or Bar Match is updated).
  useEffect(() => {
    if (!event || !isAdmin || (event.status !== 'final9' && event.status !== 'results') || isSeason9Week1(event) || isWeek1Event(event)) return
    const patch: Partial<PPEvent> = {}
    for (const d of DIVS) {
      const closed = d === 'M' ? Boolean(event.pp_closed_men) : Boolean(event.pp_closed_women)
      if (closed) continue
      const group = entries.filter(e => e.event_id === event.id && e.division === d)
      if (!group.length) continue
      const curList = (d === 'M' ? event.payouts_men : event.payouts_women) ?? []
      if (curList.length === 0) continue
      const divPool = payoutPool(group.length, barOf(event, d), settings, 0)
      if (divPool <= 0) continue
      const divKey = `${event.id}|${d}`
      const curAlloc = cents(curList.reduce((sum, v) => sum + Number(v || 0), 0))
      const isManual = manualPayoutEditRef.current.has(divKey)
      const isOverBudget = curAlloc > placeBudget(divPool) + 0.001
      if (isManual && !isOverBudget) continue
      const placeCount = clampPaidPlaces(group.length, curList.length)
      const suggested = payoutsForPlaceCount(divPool, placeCount)
      const same =
        suggested.length === curList.length &&
        suggested.every((v, i) => Number(curList[i]) === v)
      if (same) continue
      if (isOverBudget) manualPayoutEditRef.current.delete(divKey)
      if (d === 'M') patch.payouts_men = suggested
      else patch.payouts_women = suggested
    }
    if (patch.payouts_men || patch.payouts_women) {
      void patchEvent(event.id, patch)
    }
  }, [event, entries, ledger, isAdmin, settings, openingNight, patchEvent])

  if (!event) {
    return (
      <Frame {...frameProps} className={isProjector ? 'projector-page' : ''}>
        {specialBanner}
        <PageHead title="Tonight's Tournament" eyebrow="Putts & Pints">
          {isAdmin && (
            <button className="btn btn-primary" disabled={loading} onClick={() => {
              if (loading) return
              if (!season) {
                reportError('Create or activate a season first, on the Season page.')
                return
              }
              setEventName('')
              setEventDate(localTodayIso())
              setStartOpen(true)
            }}>
              <Plus size={16} /> {loading ? 'Loading season…' : 'Start New Event'}
            </button>
          )}
          {isProjector && (
            <button className="btn btn-ghost btn-sm projector-exit-btn" onClick={() => nav('/')} title="Exit projector view (Esc)">
              <X size={14} /> Exit (Esc)
            </button>
          )}
        </PageHead>
        <div className="empty panel panel-pad">
          <Trophy size={48} color="var(--orange)" />
          <div className="display" style={{ fontSize: 28, marginTop: 12 }}>No Tournament In Progress</div>
          <p className="muted">
            {isAdmin
              ? 'Start a new event to check players in, set the bar match, and record scores.'
              : 'Standings and pot balances are in the sidebar. Check back once tonight starts.'}
          </p>
          {(isAdmin || events.some(e => e.status === 'scheduled')) && (
            <div style={{ marginTop: 16, textAlign: 'left' }}>
              <div className="display" style={{ fontSize: 20 }}>Upcoming events</div>
              {isAdmin && (
                <form style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }} onSubmit={async (e) => {
                  e.preventDefault()
                  try {
                    if (!season) throw new Error('Create or activate a season first, on the Season page.')
                    if (!upDate) throw new Error('Pick a date.')
                    const name = normalizeName(upName) || null
                    if (upEditId) {
                      const target = events.find(ev => ev.id === upEditId)
                      if (isSeason9Week1(target)) {
                        reportError('Week 1 scores stay as played.')
                        return
                      }
                      await must(supabase.from('pp_events').update({ event_date: upDate, name }).eq('id', upEditId).eq('status', 'scheduled').select().single())
                    } else {
                      await must(supabase.from('pp_events').insert({ season_id: season.id, status: 'scheduled', event_date: upDate, name }).select().single())
                    }
                    setUpDate(''); setUpName(''); setUpEditId(null)
                    reload()
                  } catch (err) { reportError(messageOf(err)) }
                }}>
                  <input className="input" type="date" aria-label="Upcoming event date" value={upDate} onChange={e => setUpDate(e.target.value)} />
                  <input className="input" placeholder="Event name" aria-label="Upcoming event name" value={upName} onChange={e => setUpName(e.target.value)} />
                  <button className="btn btn-primary" type="submit">{upEditId ? 'Save' : 'Add upcoming event'}</button>
                  {upEditId && <button className="btn" type="button" onClick={() => { setUpEditId(null); setUpDate(''); setUpName('') }}>Cancel</button>}
                </form>
              )}
              {events
                .filter(e => {
                  if (e.status !== 'scheduled') return false
                  const sp = matchSpecialEventForSchedule(e, specialEvents)
                  return !sp || sp.status !== 'complete'
                })
                .map(ev => {
                const isW1 = isSeason9Week1(ev)
                return (
                  <div key={ev.id} style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 6 }}>
                    <span>{ev.event_date}</span>
                    <span style={{ flex: 1 }}>{ev.name ?? ''}</span>
                    {isAdmin && (
                      <button className="btn" disabled={isW1} onClick={async () => {
                        if (isW1) return
                        try {
                          openEvent(null)
                          await must(supabase.from('pp_events').update({
                            status: 'checkin',
                            settings_snapshot: settings,
                            bar_match_men: 0,
                            bar_match_women: 0,
                            bar_match_men_manual: false,
                            bar_match_women_manual: false,
                          }).eq('id', ev.id).select().single())
                          reload()
                        } catch (err) { reportError(messageOf(err)) }
                      }}>Start</button>
                    )}
                    {isAdmin && (
                      <button className="btn" disabled={isW1} onClick={() => {
                        if (isW1) return
                        setUpEditId(ev.id); setUpDate(ev.event_date); setUpName(ev.name ?? '')
                      }}>Edit</button>
                    )}
                    {isAdmin && (
                      <button className="btn" disabled={isW1} onClick={async () => {
                        if (isW1) return
                        if (!(await askConfirm(`Delete ${ev.name ?? 'event'} on ${ev.event_date}?`, { danger: true, confirmLabel: 'Delete' }))) return
                        if (isW1) return
                        try {
                          await must(supabase.from('pp_events').delete().eq('id', ev.id).eq('status', 'scheduled').select())
                          reload()
                        } catch (err) { reportError(messageOf(err)) }
                      }}>Delete</button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
        {startOpen && (
          <StartEventDialog
            name={eventName}
            date={eventDate}
            onName={setEventName}
            onDate={setEventDate}
            onClose={() => setStartOpen(false)}
            onCreate={async () => {
              if (!season) throw new Error('Create or activate a season first, on the Season page.')
              openEvent(null)
              const name = normalizeName(eventName)
              const row: Record<string, unknown> = {
                season_id: season.id,
                status: 'checkin',
                settings_snapshot: settings,
                bar_match_men: 0,
                bar_match_women: 0,
                bar_match_men_manual: false,
                bar_match_women_manual: false,
                event_date: eventDate,
              }
              if (name) row.name = name
              await must(supabase.from('pp_events').insert(row).select().single())
              setStartOpen(false)
              reload()
            }}
          />
        )}
      </Frame>
    )
  }

  const nightEntries = entries.filter(e => e.event_id === event.id)
  const suggestedPlaces = suggestedPaidPlaces(counts[division], settings)
  const paidPlaces = paidPlaceCount(counts[division], payoutsList.length, settings)
  const allocated = cents(payoutsList.reduce((a, b) => a + Number(b), 0))
  const toPerfectRound = event.status === 'complete'
    ? postedPlaceRemainder(ledger, event.id, division)
    : result.placeRemainderToPot
  const toBackup = event.status === 'complete'
    ? postedRemainderBackup(ledger, event.id, division)
    : result.placeRemainderToBackup
  const purseLeft = cents(pool - allocated - toPerfectRound - toBackup)
  const payoutProblem = payoutIssue(payoutsList, placeBudget(pool))
  const overPool = payoutProblem != null

  const isWeek1Locked = isSeason9Week1(event) || isWeek1Event(event)

  const handleContextMenu = (e: MouseEvent, entry: Entry) => {
    if (!isAdmin || event.status === 'complete' || isWeek1Locked) return
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY, entry })
  }

  const toggleAward = async (award: Award) => {
    if (!contextMenu || isWeek1Locked) return
    const cur = contextMenu.entry.awards || []
    const removing = cur.includes(award)
    const key = `${event.id}:${contextMenu.entry.id}:${award}`
    if (removing) {
      autoAwardDismissedRef.current.add(key)
      autoAwardAppliedRef.current.delete(key)
    } else {
      autoAwardDismissedRef.current.delete(key)
    }
    const next = removing ? cur.filter(a => a !== award) : [...cur, award]
    await patchEntry(contextMenu.entry.id, { awards: next })
    setContextMenu(null)
  }

  const handleCheckinPlayer = async (
    pId: string,
    pDiv: Division,
    known?: { name?: string; in_tags?: boolean },
    options?: { forgotTag?: boolean },
  ) => {
    if (isWeek1Locked) return false
    if (checkingIn.current.has(pId)) return false
    if (entries.some(e => e.event_id === event.id && e.player_id === pId)) return false
    checkingIn.current.add(pId)
    try {
      const player = players.find(p => p.id === pId)
      const playerName = known?.name ?? player?.name ?? 'Player'
      const held = tags.find(t => t.player_id === pId)?.tag_number ?? null
      const inTags = (known?.in_tags ?? player?.in_tags) === true
      const forgotTag = options?.forgotTag === true
      const rawTagIn = checkinTagIn(inTags, held, forgotTag)
      const takenBy = rawTagIn != null
        ? entries.find(e => e.event_id === event.id && e.division === pDiv && e.tag_in === rawTagIn)
        : null
      const safeTagIn = takenBy ? null : rawTagIn
      const { error } = await supabase.from('pp_entries').upsert({
        event_id: event.id,
        player_id: pId,
        division: pDiv,
        paid: true,
        tag_in: safeTagIn,
        awards: [],
      }, { onConflict: 'event_id,player_id', ignoreDuplicates: true })
      if (error) {
        console.error(error.message)
        const message = friendlyError(error.message)
        reportError(message)
        setCreateError(message)
        return false
      }
      if (takenBy && rawTagIn != null) {
        const otherName = playerById.get(takenBy.player_id)?.name ?? 'another player'
        reportError(`${playerName} checked in without a tag — #${rawTagIn} is already assigned to ${otherName} tonight. Set their Tag In below.`)
      }
      setSearchName('')
      setCreateError('')
      setLastCheckedIn(
        forgotTag && inTags && held != null
          ? `${playerName} checked into ${pDiv === 'M' ? "Men's" : "Women's"} (tag #${held} out of play tonight).`
          : `${playerName} checked into ${pDiv === 'M' ? "Men's" : "Women's"}.`,
      )
      setBuyingTag(current => buyingTagAfter(current, 'success'))
      if (eventCards) {
        const curCards = eventCards.cards[pDiv] ?? []
        if (curCards.length > 0) {
          const updatedCards = assignPlayerToSmallestCard(curCards, pId)
          const updated: PPEvtCards = {
            ...eventCards,
            cards: {
              ...eventCards.cards,
              [pDiv]: updatedCards,
            },
            updatedAt: new Date().toISOString(),
          }
          persistEventCards(updated)
        }
      }
      await reload()
      searchInputRef.current?.focus()
      return true
    } finally {
      checkingIn.current.delete(pId)
    }
  }

  const handleCreateAndCheckin = async (name: string, pDiv: Division) => {
    if (isWeek1Locked) return
    const clean = normalizeName(name)
    if (!clean) { setCreateError('Enter a player name.'); return }
    if (duplicateName(clean, players)) { setCreateError(`“${clean}” is already on the roster.`); return }
    setCreateError('')
    try {
      const created = await must(
        supabase.from('pp_players').insert(newPlayerInsert(clean, pDiv, buyingTag)).select().single(),
      )
      if (buyingTag && season && settings.tagPrice > 0) {
        await insertTagSaleLedger({
          seasonId: season.id,
          eventId: event.id,
          playerId: created.id,
          amount: settings.tagPrice,
          note: `Tag buy-in — ${clean}`,
        })
      }
      const checkedIn = await handleCheckinPlayer(created.id, pDiv, created)
      if (!checkedIn) setBuyingTag(current => buyingTagAfter(current, 'save-failure'))
    } catch (err) {
      setCreateError(messageOf(err))
      setBuyingTag(current => buyingTagAfter(current, 'save-failure'))
    }
  }

  const persistEventCards = (next: PPEvtCards | null) => {
    if (!event || isSeason9Week1(event)) return
    setEventCards(next)
    if (next) {
      saveEventCards(event.id, next, event)
      prevRemoteCardsRef.current[event.id] = next.updatedAt
    } else {
      clearEventCards(event.id, event)
      prevRemoteCardsRef.current[event.id] = null
    }
    void saveCardsToEvent(event.id, next)
  }

  const handleSetScoreViewMode = (mode: 'list' | 'card') => {
    setScoreViewMode(mode)
    saveScoreViewMode(mode)
  }

  const handleSetCheckinViewMode = (mode: 'list' | 'card') => {
    setCheckinViewMode(mode)
    saveCheckinViewMode(mode)
  }

  const handleGenerateCards = (
    menSize = cardSizeMenInput,
    womenSize = cardSizeWomenInput,
    sort = cardSortInput,
  ) => {
    if (!event || isWeek1Locked) return
    const nightEvEntries = entries.filter(e => e.event_id === event.id)
    const generated = generateEventCards({
      eventId: event.id,
      entries: nightEvEntries,
      cardSize: menSize,
      cardSizes: { M: menSize, W: womenSize },
      sortMode: sort,
      allEntries: entries,
      events,
    })
    persistEventCards(generated)
    setMakeCardsOpen(false)
    setCheckinViewMode('card')
    reportInfo(
      menSize === womenSize
        ? `Cards generated for tonight (${menSize} players per card).`
        : `Cards generated for tonight (Men's: ${menSize}/card, Women's: ${womenSize}/card).`,
    )
  }

  const handleShuffleDivision = () => {
    if (!event || !eventCards || isWeek1Locked) return
    const curCards = eventCards.cards[division] ?? []
    if (curCards.length === 0) return
    const nightEvEntries = entries.filter(e => e.event_id === event.id)
    const shuffledCards = shuffleDivisionCards({
      cards: curCards,
      division,
      targetCardSize: cardSizeForDivision(eventCards, division),
      entries: nightEvEntries,
    })
    const updated: PPEvtCards = {
      ...eventCards,
      sortMode: 'random',
      cards: {
        ...eventCards.cards,
        [division]: shuffledCards,
      },
      updatedAt: new Date().toISOString(),
    }
    persistEventCards(updated)
    reportInfo(`${division === 'M' ? "Men's" : "Women's"} cards reshuffled.`)
  }

  const handleMovePlayer = (playerId: string, targetCardId: string, targetDiv: Division = division) => {
    if (!event || !eventCards || isWeek1Locked) return
    const curCards = eventCards.cards[targetDiv] ?? []
    const updatedDivCards = movePlayerBetweenCards({
      cards: curCards,
      division: targetDiv,
      playerId,
      targetCardId,
    })
    const updated: PPEvtCards = {
      ...eventCards,
      cards: {
        ...eventCards.cards,
        [targetDiv]: updatedDivCards,
      },
      updatedAt: new Date().toISOString(),
    }
    persistEventCards(updated)
  }

  const handleClearCards = () => {
    if (!event || isWeek1Locked) return
    persistEventCards(null)
    setMakeCardsOpen(false)
    reportInfo('Cards cleared for tonight.')
  }

  const activeCardPins = eventCardPins[event.id] ?? {}

  const handleGenerateFinal9Cards = (regen = false) => {
    if (!event || isWeek1Locked) return
    const evEntries = entries.filter(e => e.event_id === event.id)
    if (!evEntries.some(e => e.made_final)) {
      reportError('No qualifiers made the Final 9 cut yet.')
      return
    }
    const updated = generateFinal9Cards({
      eventId: event.id,
      entries: evEntries,
      existingCards: eventCards,
      cardSizes: {
        M: cardSizeForDivision(eventCards, 'M', cardSizeMenInput),
        W: cardSizeForDivision(eventCards, 'W', cardSizeWomenInput),
      },
      settings,
    })
    persistEventCards(updated)
    setScoreViewMode('card')
    saveScoreViewMode('card')
    reportInfo(regen ? 'Final 9 cards updated.' : 'Final 9 cards and PINs generated.')
  }

  const handleRegenerateCardPin = async (cardId: string, cardName: string) => {
    if (!event || isWeek1Locked) return
    const nextPin = await regenerateEventCardPin(event.id, cardId)
    if (nextPin) {
      reportInfo(`New PIN for ${cardName}: ${nextPin}`)
    }
  }

  const handleCopyPuttPins = async (round: PuttCardRound) => {
    if (!event) return
    const targetCards = round === 'final' ? divFinal9Cards : divCards
    if (targetCards.length === 0) return
    const divName = division === 'M' ? "Men's" : "Women's"
    const label = round === 'final' ? `${divName} Final 9 Card PINs` : `${divName} 18-Hole Card PINs`
    const lines = [
      `${event.name?.trim() || 'Putts & Pints'} · ${label}`,
      ...targetCards.map(c => {
        const pin = activeCardPins[c.id] ?? '----'
        const names = c.playerIds.map(pid => playerById.get(pid)?.name ?? 'Player').join(', ')
        return `${c.name} — PIN: ${pin}${names ? ` (${names})` : ''}`
      }),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      reportInfo(`Copied ${targetCards.length} card ${targetCards.length === 1 ? 'PIN' : 'PINs'} to clipboard.`)
    } catch {
      reportError('Could not copy PINs to clipboard.')
    }
  }

  const maybeCreateFinal9CardsOnCut = (updatedEvEntries: Entry[]) => {
    const has18 = Boolean(eventCards && ((eventCards.cards.M?.length ?? 0) + (eventCards.cards.W?.length ?? 0) > 0))
    if (!has18 || !eventCards) return
    const existingM = eventCards.final9Cards?.M ?? []
    const existingW = eventCards.final9Cards?.W ?? []
    const nextM = existingM.length > 0
      ? existingM
      : generateFinal9CardsForDivision({
          entries: updatedEvEntries,
          division: 'M',
          cardSize: cardSizeForDivision(eventCards, 'M'),
          settings,
        })
    const nextW = existingW.length > 0
      ? existingW
      : generateFinal9CardsForDivision({
          entries: updatedEvEntries,
          division: 'W',
          cardSize: cardSizeForDivision(eventCards, 'W'),
          settings,
        })
    if (existingM.length === nextM.length && existingW.length === nextW.length && existingM.length + existingW.length > 0) {
      return
    }
    persistEventCards({
      ...eventCards,
      final9Cards: { M: nextM, W: nextW },
      updatedAt: new Date().toISOString(),
    })
  }

  const startDivisionFinal9 = async (targetDiv: Division) => {
    if (!event || isWeek1Locked) return
    const field = entriesRef.current.filter(e => e.event_id === event.id && e.division === targetDiv)
    const pending = { dirty: dirtyScores.current.size, saves: scoreSaves.current, refreshing: refreshLock.current }
    if (field.length === 0 || !cutConfirmationReady(field, pending)) return
    const stored = targetDiv === 'M' ? event.final_cut_men : event.final_cut_women
    const cut = effectiveCut(stored, field.length, settings)
    if (stored !== cut) {
      await patchEvent(event.id, targetDiv === 'M' ? { final_cut_men: cut } : { final_cut_women: cut })
    }
    const updatedField = await applyCut(cut, field)
    const has18 = Boolean(eventCards && ((eventCards.cards.M?.length ?? 0) + (eventCards.cards.W?.length ?? 0) > 0))
    if (has18 && eventCards) {
      const divFinalCards = generateFinal9CardsForDivision({
        entries: updatedField,
        division: targetDiv,
        cardSize: cardSizeForDivision(eventCards, targetDiv, targetDiv === 'M' ? cardSizeMenInput : cardSizeWomenInput),
        settings,
      })
      persistEventCards({
        ...eventCards,
        final9Cards: {
          M: eventCards.final9Cards?.M ?? [],
          W: eventCards.final9Cards?.W ?? [],
          [targetDiv]: divFinalCards,
        },
        updatedAt: new Date().toISOString(),
      })
    }
    const divLabel = targetDiv === 'M' ? "Men's" : "Women's"
    const otherLabel = targetDiv === 'M' ? "Women's" : "Men's"
    reportInfo(`${divLabel} cut set and Final 9 started (${otherLabel} can keep finishing 18 holes).`)
  }

  const setStatus = async (status: EventStatus) => {
    if (isWeek1Locked) return
    const evEntries = entriesRef.current.filter(e => e.event_id === event.id)
    const pending = { dirty: dirtyScores.current.size, saves: scoreSaves.current, refreshing: refreshLock.current }
    if (!canAdvanceToStatus(event.status, status, evEntries, pending, event)) return
    if (status === 'results' && event.status === 'final9') {
      const unfinished = unfinishedFinalists(evEntries)
      if (unfinished.length > 0) {
        const names = unfinished
          .slice(0, 4)
          .map(e => playerById.get(e.player_id)?.name ?? 'Player')
          .join(', ')
        const more = unfinished.length > 4 ? ` +${unfinished.length - 4} more` : ''
        const ok = await askConfirm(
          `${unfinished.length} finalist${unfinished.length === 1 ? '' : 's'} still haven't finished Final 9 (${names}${more}).\n\nMoving to Results locks player mobile scorecards. You can preview payouts and adjust paid places at the bottom of Final 9 without locking scorecards.\n\nMove to Results anyway?`,
          { title: 'Final 9 Still In Progress', confirmLabel: 'Move to Results anyway', danger: true },
        )
        if (!ok) return
      }
    }
    if (status === 'final9' || status === 'results') {
      if (event.status === 'checkin' || event.status === 'scoring') {
        const patch: Partial<PPEvent> = { status }
        const updatedEvEntries: Entry[] = []
        for (const d of DIVS) {
          const field = evEntries.filter(e => e.division === d)
          if (field.some(e => e.made_final)) {
            updatedEvEntries.push(...field)
            continue
          }
          const stored = d === 'M' ? event.final_cut_men : event.final_cut_women
          const cut = effectiveCut(stored, field.length, settings)
          if (field.length > 0 && stored !== cut) {
            if (d === 'M') patch.final_cut_men = cut
            else patch.final_cut_women = cut
          }
          updatedEvEntries.push(...await applyCut(cut, field))
        }
        if (status === 'final9') maybeCreateFinal9CardsOnCut(updatedEvEntries)
        await patchEvent(event.id, patch)
        return
      }
    }
    await patchEvent(event.id, { status })
  }

  const finalizeNonCutTags = async (field: Entry[]): Promise<Entry[]> => {
    if (isWeek1Locked || !field.some(e => e.made_final)) return field
    const opening = isOpeningTagNight(events, event.id)
    const assigned = nonCutTagAssignments(field, settingsRef.current, inTags, opening)
    const nextField: Entry[] = []
    for (const ent of field) {
      const nextTagOut = ent.made_final ? null : (assigned.get(ent.id) ?? null)
      if (ent.tag_out !== nextTagOut) {
        await patchEntry(ent.id, { tag_out: nextTagOut })
      }
      if (season && !ent.made_final && nextTagOut != null) {
        await must(supabase.from('pp_tags').upsert(
          { season_id: season.id, player_id: ent.player_id, tag_number: nextTagOut },
          { onConflict: 'season_id,player_id' },
        ))
      }
      nextField.push(ent.tag_out === nextTagOut ? ent : { ...ent, tag_out: nextTagOut })
    }
    return nextField
  }

  const handleToggleFinal = async (entry: Entry) => {
    if (isWeek1Locked) return
    const nextMade = !entry.made_final
    await patchEntry(entry.id, { made_final: nextMade })
    const field = entriesRef.current
      .filter(e => e.event_id === event.id && e.division === entry.division)
      .map(e => (e.id === entry.id ? { ...e, made_final: nextMade } : e))
    await finalizeNonCutTags(field)
  }

  const applyCut = async (cut: number, field: Entry[]): Promise<Entry[]> => {
    if (isWeek1Locked) return field
    const ids = qualifiers(field, cut, settingsRef.current)
    const nextField: Entry[] = []
    for (const ent of field) {
      const should = ids.has(ent.id)
      if (ent.made_final !== should) await patchEntry(ent.id, { made_final: should })
      nextField.push(ent.made_final === should ? ent : { ...ent, made_final: should })
    }
    return await finalizeNonCutTags(nextField)
  }

  const canProceedToCut = cutConfirmationReady(
    entries.filter(e => e.event_id === event.id),
    { dirty: scoreDirtyCount, saves: scoreSaveCount, refreshing: isRefreshing },
  )
  const canStartDivFinal9 =
    divEntries.length > 0 &&
    cutConfirmationReady(divEntries, {
      dirty: scoreDirtyCount,
      saves: scoreSaveCount,
      refreshing: isRefreshing,
    })
  const divHasFinalists = divEntries.some(e => e.made_final)

  const applyCutAndProceed = async () => {
    if (isWeek1Locked) return
    const evEntries = entriesRef.current.filter(e => e.event_id === event.id)
    const pending = { dirty: dirtyScores.current.size, saves: scoreSaves.current, refreshing: refreshLock.current }
    if (!cutConfirmationReady(evEntries, pending)) return
    const patch: Partial<PPEvent> = { status: 'final9' }
    const updatedEvEntries: Entry[] = []
    for (const d of DIVS) {
      const field = evEntries.filter(e => e.division === d)
      if (field.some(e => e.made_final)) {
        updatedEvEntries.push(...field)
        continue
      }
      const stored = d === 'M' ? event.final_cut_men : event.final_cut_women
      const cut = effectiveCut(stored, field.length, settings)
      // Don't store 0 for an empty division. That 0 stuck after players checked in.
      if (field.length > 0 && stored !== cut) {
        if (d === 'M') patch.final_cut_men = cut
        else patch.final_cut_women = cut
      }
      updatedEvEntries.push(...await applyCut(cut, field))
    }
    maybeCreateFinal9CardsOnCut(updatedEvEntries)
    await patchEvent(event.id, patch)
  }

  const cutKey = `${event.id}|${division}`
  const shownCut = cutOverride?.key === cutKey
    ? cutOverride.value
    : effectiveCut(
        division === 'M' ? event.final_cut_men : event.final_cut_women,
        counts[division],
        settings,
      )

  const stepCut = (delta: number) => {
    if (isWeek1Locked) return
    const size = Math.max(1, divEntries.length)
    const base = cutRef.current[division] ?? shownCut
    const next = Math.min(size, Math.max(1, base + delta))
    cutRef.current[division] = next
    setCutOverride({ key: cutKey, value: next })
    const div = division
    const eventId = event.id
    queue.current = queue.current.then(async () => {
      if (cutRef.current[div] !== next) return
      await patchEvent(eventId, div === 'M' ? { final_cut_men: next } : { final_cut_women: next })
      const field = entriesRef.current.filter(e => e.event_id === eventId && e.division === div)
      await applyCut(next, field)
    }).catch(() => { /* patchEvent already reported the failure */ })
  }

  const payoutScope = `${event.id}|${division}`
  const payoutNoteText = payoutNote?.scope === payoutScope ? payoutNote.text : ''

  const clearPayoutNote = () => {
    window.clearTimeout(payoutNoteTimer.current)
    setPayoutNote(null)
  }

  const showPayoutNote = (message: string) => {
    const scope = payoutScope
    setPayoutNote({ scope, text: message })
    window.clearTimeout(payoutNoteTimer.current)
    payoutNoteTimer.current = window.setTimeout(() => {
      setPayoutNote(prev => (prev?.scope === scope ? null : prev))
    }, 4500)
  }

  const closeState = hydrateDivisionCloseState({
    event,
    previous: closeStates[event.id] ?? createEmptyDivisionCloseState(),
  })
  const divLedgerPosted = ledger.some(r => r.event_id === event.id && r.division === division && r.kind === 'entry')
  const otherDiv: Division = division === 'M' ? 'W' : 'M'
  const divReopenKey = `${event.id}|${division}`
  const isDivisionReopened = Boolean(reopenedDivisions[divReopenKey])
  const isLegacyCompleted =
    event.status === 'complete' &&
    (event.pp_close_mode ?? 'legacy') === 'legacy' &&
    !event.pp_closed_men &&
    !event.pp_closed_women
  const isDivisionClosed = !isDivisionReopened && (
    (division === 'M' ? Boolean(event.pp_closed_men) : Boolean(event.pp_closed_women)) ||
    closeState.closed[division] ||
    isLegacyCompleted
  )
  const isOtherDivisionClosed = (
    (otherDiv === 'M' ? Boolean(event.pp_closed_men) : Boolean(event.pp_closed_women)) ||
    closeState.closed[otherDiv] ||
    isLegacyCompleted
  )
  const isSharedPosted =
    Boolean(event.pp_shared_pots_posted) ||
    closeState.sharedPosted ||
    (isDivisionClosed && isOtherDivisionClosed)
  const activeCorrectionDraft = correctionDrafts[divReopenKey] ?? null
  const latestPostedCheck = isLatestPostedNight({ event, events, ledger })
  const canEditPayouts = !isWeek1Locked && canEditDivisionPayouts({
    event,
    divisionClosed: isDivisionClosed,
    reopenViaCorrection: isDivisionReopened || (!isDivisionClosed && divLedgerPosted),
  })
  const entryPurseShare = cents(settings.entryFee - settings.perfectRoundShare)
  // Fixed bonuses (P5, P4, High Score) are funded from Backup Pot first then Perfect Round,
  // so they never create a place-purse deficit.
  const divisionDeficit = openPoolDeficit({
    entryPurse: cents(counts[division] * entryPurseShare),
    bar: barAmount,
    highScoreLiability: 0,
    sharedCharges: 0,
  }).deficit
  const divDuplicateTags = duplicateTagIns(divEntries, inTags)

  const savePayout = (idx: number, val: number) => {
    if (!canEditPayouts) return
    const next = Array.from({ length: Math.max(payoutsList.length, idx + 1) }, (_, i) => Number(payoutsList[i] ?? 0))
    next[idx] = val
    while (next.length > 0 && next[next.length - 1] === 0) next.pop()
    const rejected = payoutRejectMessage(next, pool, placeRemainder(pool))
    if (rejected) {
      // The field snaps back to the saved amount. Say why, then let it fade.
      showPayoutNote(rejected)
      return
    }
    clearPayoutNote()
    manualPayoutEditRef.current.add(placeKey)
    paidCountRef.current = { key: placeKey, n: next.length }
    void patchEvent(event.id, division === 'M' ? { payouts_men: next } : { payouts_women: next })
  }

  const stepPaidPlaces = (delta: number) => {
    if (!canEditPayouts) return
    const field = counts[division]
    if (field <= 0) return
    const base = paidCountRef.current.key === placeKey ? paidCountRef.current.n : paidPlaces
    const nextN = clampPaidPlaces(field, base + delta)
    if (nextN === base && payoutsList.length === nextN) return
    manualPayoutEditRef.current.delete(placeKey)
    paidCountRef.current = { key: placeKey, n: nextN }
    clearPayoutNote()
    const amounts = payoutsForPlaceCount(pool, nextN)
    const div = division
    const eventId = event.id
    const key = placeKey
    queue.current = queue.current.then(async () => {
      // A later click on this same division replaces this one. Switching divisions must still save.
      if (paidCountRef.current.key === key && paidCountRef.current.n !== nextN) return
      await patchEvent(eventId, div === 'M' ? { payouts_men: amounts } : { payouts_women: amounts })
    }).catch(() => { /* patchEvent already reported the failure */ })
  }

  const useSuggested = () => {
    if (!canEditPayouts) return
    // Re-split the current pool across the place count on screen.
    manualPayoutEditRef.current.delete(placeKey)
    clearPayoutNote()
    const amounts = payoutsForPlaceCount(pool, paidPlaces)
    const key = placeKey
    const div = division
    const eventId = event.id
    paidCountRef.current = { key, n: amounts.length }
    queue.current = queue.current.then(async () => {
      if (paidCountRef.current.key === key && paidCountRef.current.n !== amounts.length) return
      await patchEvent(eventId, div === 'M' ? { payouts_men: amounts } : { payouts_women: amounts })
    }).catch(() => { /* patchEvent already reported the failure */ })
  }

  const divisionPayouts = (ev: PPEvent, d: Division) => {
    const stored = d === 'M' ? ev.payouts_men ?? [] : ev.payouts_women ?? []
    if (stored.length > 0) return stored.map(n => Number(n))
    const group = entries.filter(e => e.event_id === ev.id && e.division === d)
    const poolBonusDeduction = ev.status === 'complete' ? postedBonusCost(ledger, ev.id, d) : 0
    return payoutsForPlaceCount(
      payoutPool(group.length, barOf(ev, d), settings, poolBonusDeduction),
      suggestedPaidPlaces(group.length, settings),
    )
  }

  const handleCloseDivision = async (
    targetDiv: Division = division,
    options?: { overrideOverPool?: boolean },
  ) => {
    if (isWeek1Locked) {
      reportError('Week 1 is locked and cannot be modified.')
      return
    }
    const overrideOverPool = Boolean(options?.overrideOverPool)
    const group = entries.filter(e => e.event_id === event.id && e.division === targetDiv)
    const dupTags = duplicateTagIns(group, inTags)
    if (dupTags.length > 0) {
      const desc = dupTags
        .map(d => `#${d.tag} (${d.entries.map(e => playerById.get(e.player_id)?.name ?? 'Unknown').join(', ')})`)
        .join('; ')
      reportError(`Fix duplicate Tag In before closing: ${desc}.`)
      return
    }
    const list = divisionPayouts(event, targetDiv)
    const net = payoutPool(group.length, barOf(event, targetDiv), settings, 0)
    const issue = payoutIssue(list, placeBudget(net))
    if (issue && !(overrideOverPool && issue === 'over')) {
      const name = targetDiv === 'M' ? "Men's" : "Women's"
      reportError(issue === 'increment'
        ? `${name} place checks have to be multiples of $5.`
        : `${name} place checks are over the $5 payout budget or include a negative.`)
      return
    }

    setIsFinalizing(true)
    try {
      const payoutsM = divisionPayouts(event, 'M')
      const payoutsW = divisionPayouts(event, 'W')
      const allRankedM = divisionResult({
        division: 'M',
        entries: entries.filter(e => e.event_id === event.id && e.division === 'M'),
        payoutPlaces: payoutsM,
        settings,
        balances: balances(ledger.filter(r => r.event_id !== event.id), 'M'),
        barMatch: barOf(event, 'M'),
        priorRecord: priorRecords.M,
        openingNight,
        cohort: otherDivisionNights('M', event.id, entries, ledger),
        tagPlan: isOpeningTagNight(events, event.id) ? 'opening' : 'redistribute',
        inTags,
        bonusesFromPot: true,
      })
      const allRankedW = divisionResult({
        division: 'W',
        entries: entries.filter(e => e.event_id === event.id && e.division === 'W'),
        payoutPlaces: payoutsW,
        settings,
        balances: balances(ledger.filter(r => r.event_id !== event.id), 'W'),
        barMatch: barOf(event, 'W'),
        priorRecord: priorRecords.W,
        openingNight,
        cohort: otherDivisionNights('W', event.id, entries, ledger),
        tagPlan: isOpeningTagNight(events, event.id) ? 'opening' : 'redistribute',
        inTags,
        bonusesFromPot: true,
      })
      const closeEntries = [
        ...allRankedM.ranked.map(r => ({
          id: r.entry.id,
          player_id: r.entry.player_id,
          division: 'M' as const,
          created_at: r.entry.created_at ?? '',
          awards: r.entry.awards ?? [],
          place: r.place,
        })),
        ...allRankedW.ranked.map(r => ({
          id: r.entry.id,
          player_id: r.entry.player_id,
          division: 'W' as const,
          created_at: r.entry.created_at ?? '',
          awards: r.entry.awards ?? [],
          place: r.place,
        })),
      ]
      const priorBalM = balances(ledger.filter(r => r.event_id !== event.id), 'M')
      const priorBalW = balances(ledger.filter(r => r.event_id !== event.id), 'W')
      const targetAlreadyPosted = ledger.some(
        r => r.event_id === event.id && r.division === targetDiv && r.kind === 'entry',
      )
      const divLabel = targetDiv === 'M' ? "Men's" : "Women's"
      const previewKey = `${event.id}|${targetDiv}`

      const closeRes = await executeDivisionCloseFlow({
        rpc: (fn, args) => supabase.rpc(fn, args),
        event,
        division: targetDiv,
        settings,
        entries: closeEntries,
        balances: { M: priorBalM, W: priorBalW },
        bar: { M: barOf(event, 'M'), W: barOf(event, 'W') },
        openingNight,
        payouts: { M: payoutsM, W: payoutsW },
        state: closeState,
        divisionAlreadyPosted: targetAlreadyPosted,
        allowOverPoolOverride: overrideOverPool,
        fixedBonusesFromBackupFirst: true,
        onPreview: summary => {
          setClosePreviews(prev => ({ ...prev, [previewKey]: summary.text }))
        },
        confirmPreview: summary =>
          askConfirm(summary.text, {
            title: overrideOverPool
              ? `Override & Close ${divLabel} Division?`
              : `Close ${divLabel} Division?`,
            confirmLabel: overrideOverPool
              ? `Override, adjust pots & close`
              : `Close ${divLabel} & post`,
          }),
      })

      if (!closeRes.ok) {
        if (closeRes.reason !== 'cancelled') {
          reportError(friendlyError(closeRes.message))
        }
        return
      }

      setCloseStates(prev => ({ ...prev, [event.id]: closeRes.state }))
      setReopenedDivisions(prev => ({ ...prev, [previewKey]: false }))

      await patchEvent(
        event.id,
        targetDiv === 'M'
          ? { payouts_men: payoutsM, bar_match_men: barOf(event, 'M') }
          : { payouts_women: payoutsW, bar_match_women: barOf(event, 'W') },
      )

      const divPlan = targetDiv === 'M' ? allRankedM : allRankedW
      for (const r of divPlan.ranked) {
        const ent = r.entry
        const tagOut = divPlan.tagsOut.get(ent.id) ?? null
        await must(supabase.from('pp_entries').update({
          place: r.place > 0 ? r.place : null,
          payout: divPlan.payouts.get(ent.id) ?? 0,
          points: divPlan.points.get(ent.id) ?? 0,
          tag_out: tagOut,
        }).eq('id', ent.id))
        if (season) {
          if (tagOut != null) {
            await must(supabase.from('pp_tags').upsert(
              { season_id: season.id, player_id: ent.player_id, tag_number: tagOut },
              { onConflict: 'season_id,player_id' },
            ))
          } else if (!inTags(ent.player_id)) {
            await must(supabase.from('pp_tags').delete().eq('season_id', season.id).eq('player_id', ent.player_id))
          }
        }
      }

      reportInfo(
        closeRes.sharedPosted
          ? `${divLabel} division closed and shared Perfect 4/5 pots settled.`
          : `${divLabel} division closed. Shared Perfect 4/5 pots stay held until both divisions close.`,
      )
      await reload()
    } catch {
      // must() already reported the error
    } finally {
      setIsFinalizing(false)
    }
  }

  const startCorrectionDraft = (reopen = false, nextTargetCash?: number) => {
    setCorrectionError(null)
    const bookedCash = cents(
      ledger
        .filter(r => r.event_id === event.id && r.division === division && r.fund === 'purse' && r.kind === 'place_payout')
        .reduce((sum, r) => sum + Math.abs(Number(r.amount)), 0) || allocated,
    )
    const target = nextTargetCash ?? bookedCash
    const draftRes = createCorrectionDraft({
      event,
      division,
      events,
      ledger,
      bookedCash,
      targetCash: target,
      balances: {
        M: balances(ledger, 'M'),
        W: balances(ledger, 'W'),
      },
      originalPayouts: divEntries.map(e => ({
        id: e.id,
        player_id: e.player_id,
        place: e.place,
        payout: e.payout,
      })),
      reopenDivision: reopen,
    })
    if (!draftRes.ok) {
      const msg = draftRes.reason === 'week1_frozen'
        ? 'Week 1 is locked and cannot be corrected.'
        : draftRes.reason === 'chronology'
          ? 'Corrections apply to the latest financially posted night only.'
          : draftRes.reason === 'insolvent'
            ? 'Pot balances do not have enough funds to cover this correction.'
            : 'Night must be financially posted before creating a correction.'
      setCorrectionError(msg)
      reportError(msg)
      return
    }
    setCorrectionDrafts(prev => ({ ...prev, [divReopenKey]: draftRes.draft }))
  }

  const handleApplyCorrection = async () => {
    if (!activeCorrectionDraft || !season) return
    setCorrectionError(null)
    try {
      const corrRes = await executeCorrectionFlow({
        rpc: (fn, args) => supabase.rpc(fn, args),
        event,
        draft: activeCorrectionDraft,
      })
      if (!corrRes.ok) {
        const msg =
          corrRes.reason === 'confirmation_required'
            ? corrRes.message
            : friendlyError(corrRes.message)
        setCorrectionError(msg)
        if (corrRes.reason === 'rpc_error') reportError(msg)
        return
      }
      if (corrRes.reopened) {
        setReopenedDivisions(prev => ({ ...prev, [divReopenKey]: true }))
        setCloseStates(prev => {
          const cur = prev[event.id] ?? closeState
          return {
            ...prev,
            [event.id]: {
              ...cur,
              closed: {
                ...cur.closed,
                [activeCorrectionDraft.division]: false,
              },
            },
          }
        })
      }
      setCorrectionDrafts(prev => ({ ...prev, [divReopenKey]: null }))
      reportInfo(
        corrRes.reopened
          ? 'Correction confirmed and division reopened.'
          : 'Correction confirmed and posted to the ledger.',
      )
      await reload()
    } catch (err) {
      setCorrectionError(messageOf(err))
    }
  }

  // A finalized or reopened division already has its ledger legs posted. Preview net
  // PR + Backup pot deltas (including $2 entries, overflow, remainder, and fixed bonuses)
  // only while this division is still open on the Results screen.
  const nightPosted = eventLedgerPosted(ledger, event.id)
  const previewPot = (event.status === 'results' || event.status === 'complete') && !divLedgerPosted
  const previewPrDelta = cents(
    result.ledger
      .filter(r => r.fund === 'perfect_round')
      .reduce((sum, r) => sum + Number(r.amount), 0),
  )
  const previewBackupDelta = cents(
    result.ledger
      .filter(r => r.fund === 'backup')
      .reduce((sum, r) => sum + Number(r.amount), 0),
  )
  const perfectRoundShown = previewPot
    ? cents(curBalances.perfect_round + previewPrDelta)
    : curBalances.perfect_round
  const backupShown = previewPot
    ? cents(curBalances.backup + previewBackupDelta)
    : curBalances.backup
  const recordedPayout = (fund: Fund) => cents(ledger
    .filter(r => r.event_id === event.id && r.fund === fund && r.kind === 'bonus_payout' && r.division === division)
    .reduce((sum, r) => sum + Math.abs(Number(r.amount)), 0))
  const recordedPerfectRound = recordedPayout('perfect_round')

  // Projector displays both Men's and Women's leaderboards together, so compute both divisions' pots.
  const projectorDivData = (() => {
    if (!isProjector) return null
    const priorL = ledger.filter(r => r.event_id !== event.id)
    const buildDiv = (d: Division) => {
      const divBonus = event.status === 'complete' ? postedBonusCost(ledger, event.id, d) : 0
      const divPool = payoutPool(counts[d], barOf(event, d), settings, divBonus)
      const curB = balances(ledger, d)
      const posted = ledger.some(r => r.event_id === event.id && r.division === d && r.kind === 'entry')
      let pr = curB.perfect_round
      let bk = curB.backup
      if ((event.status === 'results' || event.status === 'complete') && !posted) {
        if (d === division) {
          pr = perfectRoundShown
          bk = backupShown
        } else {
          const dRes = divisionResult({
            division: d,
            entries: entries.filter(e => e.event_id === event.id && e.division === d),
            payoutPlaces: (d === 'M' ? event.payouts_men : event.payouts_women) ?? [],
            settings,
            balances: balances(priorL, d),
            barMatch: barOf(event, d),
            priorRecord: priorRecords[d],
            openingNight,
            cohort: otherDivisionNights(d, event.id, entries, ledger),
            tagPlan: isOpeningTagNight(events, event.id) ? 'opening' : 'redistribute',
            inTags,
            bonusesFromPot: event.status !== 'complete',
          })
          const prDelta = cents(dRes.ledger.filter(r => r.fund === 'perfect_round').reduce((s, r) => s + Number(r.amount), 0))
          const bkDelta = cents(dRes.ledger.filter(r => r.fund === 'backup').reduce((s, r) => s + Number(r.amount), 0))
          pr = cents(curB.perfect_round + prDelta)
          bk = cents(curB.backup + bkDelta)
        }
      }
      return { pool: divPool, pr, bk }
    }
    return { M: buildDiv('M'), W: buildDiv('W') }
  })()

  const viewingOther = viewEventId != null && liveEvent != null && viewEventId !== liveEvent.id
  const eventLabel = event.name?.trim() || 'Tonight’s Tournament'
  const isPublicLeaderboard = !isAdmin && event.status !== 'complete'

  const divInEarlyFinal9 = (d: Division) =>
    event.status === 'scoring' &&
    entries.some(e => e.event_id === event.id && e.division === d && e.made_final)

  const nonCutTagsPanel = (() => {
    if (!divHasFinalists) return null
    const opening = isOpeningTagNight(events, event.id)
    const assigned = nonCutTagAssignments(divEntries, settings, inTags, opening)
    const rows = result.ranked.filter(r => !r.entry.made_final && assigned.has(r.entry.id))
    if (rows.length === 0) return null
    const allSaved = rows.every(r => r.entry.tag_out === assigned.get(r.entry.id))
    return (
      <div className="panel panel-pad stack" style={{ gap: 10, marginTop: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div className="strong" style={{ fontSize: 15 }}>Outside the Cut — Tags Ready</div>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              Finalist play cannot change these tags — players outside the cut can take their new tag now.
            </div>
          </div>
          {allSaved ? (
            <span className="chip chip-teal">Tags finalized</span>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isSeason9Week1(event)}
              onClick={async () => {
                await finalizeNonCutTags(divEntries)
                reportInfo(`${division === 'M' ? "Men's" : "Women's"} outside-the-cut tags finalized.`)
              }}
            >
              Finalize Cut Tags
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table className="table table-compact">
            <thead>
              <tr>
                <th className="c" style={{ width: 44 }}>#</th>
                <th>Player</th>
                <th className="c" style={{ width: 58 }}>18</th>
                <th className="c" style={{ width: 72 }}>Tag In</th>
                <th className="c" style={{ width: 84 }}>Tag Out</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const ent = r.entry
                const nextTag = assigned.get(ent.id)!
                const pName = playerById.get(ent.player_id)?.name ?? 'Unknown'
                return (
                  <tr key={ent.id}>
                    <td className="c num muted">{r.place || '—'}</td>
                    <td className="strong">{pName}</td>
                    <td className="c num">{r.totals.t18 ?? '—'}</td>
                    <td className="c num muted">{ent.tag_in != null ? `#${ent.tag_in}` : '—'}</td>
                    <td className="c num strong" style={{ color: 'var(--orange)' }}>#{nextTag}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    )
  })()

  const renderPayoutControls = (showOverrideClose: boolean) => (
    <div style={{ marginTop: 8 }}>
      {paidPlaces > 0 && (
        <>
          <div className="row" role="group" aria-labelledby="paid-places-label" style={{ background: 'var(--surface-1)', padding: '4px 10px', borderRadius: 6, border: '1px solid var(--line)', marginBottom: 6 }}>
            <span id="paid-places-label" className="eyebrow" style={{ marginRight: 6 }}>Paid places</span>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Fewer paid places" onClick={() => stepPaidPlaces(-1)} disabled={isSeason9Week1(event) || paidPlaces <= 1}>
              <Minus size={14} />
            </button>
            <span className="num strong" style={{ margin: '0 8px', fontSize: 16, minWidth: 16, textAlign: 'center' }} aria-live="polite" aria-atomic="true">
              {paidPlaces}
            </span>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="More paid places" onClick={() => stepPaidPlaces(1)} disabled={isSeason9Week1(event) || paidPlaces >= counts[division]}>
              <Plus size={14} />
            </button>
          </div>
          <p className="muted" style={{ fontSize: 12, margin: '0 0 8px' }}>
            Season default is {suggestedPlaces} for {counts[division]} players (1 per {settings.paidEvery}). Suggested checks step by $5. {money(placeRemainder(pool))} goes to the Perfect Round pot.
          </p>
        </>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Place payout amounts</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={useSuggested} disabled={paidPlaces <= 0 || isSeason9Week1(event)}>Use suggested</button>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        {Array.from({ length: paidPlaces }, (_, idx) => (
          <div key={idx} className="row" style={{ justifyContent: 'space-between' }}>
            <span className="muted" style={{ fontSize: 12 }}>{ordinal(idx + 1)} place</span>
            <div style={{ width: 120 }}>
              <MoneyInput
                value={Number(payoutsList[idx] ?? 0)}
                disabled={isSeason9Week1(event)}
                aria-label={`${ordinal(idx + 1)} place payout`}
                silentInvalid
                onEdit={clearPayoutNote}
                onChange={val => savePayout(idx, val)}
              />
            </div>
          </div>
        ))}
      </div>
      {payoutProblem === 'increment' && (
        <small className="field-error">Place checks have to be multiples of $5.</small>
      )}
      {payoutProblem === 'over' && (
        <div className="stack" style={{ gap: 6 }}>
          <small className="field-error">
            Place checks add up to {money(allocated)}, which is {money(cents(allocated - pool))} over the {money(pool)} net pool.
          </small>
          {showOverrideClose && !isDivisionClosed && divisionDeficit <= 0 && divDuplicateTags.length === 0 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ borderColor: 'var(--orange)', color: 'var(--orange)', alignSelf: 'flex-start' }}
              disabled={isFinalizing}
              onClick={() => void handleCloseDivision(division, { overrideOverPool: true })}
            >
              Override & Close (Cover {money(cents(allocated - pool))} from Pot)
            </button>
          )}
        </div>
      )}
      {payoutProblem === 'negative' && (
        <small className="field-error">Payouts can’t be negative.</small>
      )}
      {!overPool && payoutNoteText && <small className="field-error">{payoutNoteText}</small>}
    </div>
  )

  const final9PayoutPrepPanel = (() => {
    if (!isAdmin || isWeek1Locked || counts[division] === 0) return null
    const fixedBonusTotal = cents(
      result.bonuses
        .filter(b => b.type !== 'perfect_round')
        .reduce((sum, b) => sum + b.amounts.reduce((s, v) => s + v, 0), 0),
    )
    const entryById = new Map(divEntries.map(e => [e.id, e]))
    return (
      <div className="panel panel-pad stack" style={{ gap: 12, marginTop: 14 }}>
        <div>
          <div className="strong" style={{ fontSize: 15 }}>
            Payout Setup &amp; Announcements Preview ({division === 'M' ? "Men's" : "Women's"})
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            Set paid places and jot down payouts while Final 9 finishes — player scorecards stay unlocked until you move to Results.
          </div>
        </div>
        <div className="grid-2" style={{ gap: 16 }}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="eyebrow">Payout Pool &amp; Allocation</div>
            <dl className="kv"><dt>Entry share (purse)</dt><dd>{counts[division]} × {money(settings.entryFee - settings.perfectRoundShare)}</dd></dl>
            <dl className="kv"><dt>Bar match</dt><dd>+{money(barAmount)}</dd></dl>
            <dl className="kv">
              <dt>Fixed bonuses (Backup / PR pot)</dt>
              <dd style={{ color: fixedBonusTotal > 0 ? 'var(--orange)' : 'var(--text)' }}>{money(fixedBonusTotal)}</dd>
            </dl>
            <dl className="kv"><dt>Available pool</dt><dd style={{ color: 'var(--teal)' }}>{money(pool)}</dd></dl>
            <dl className="kv"><dt>Allocated</dt><dd>{money(allocated)}</dd></dl>
            <dl className="kv"><dt>Remainder to Perfect Round</dt><dd>+{money(toPerfectRound)}</dd></dl>
            {toBackup > 0 && (
              <dl className="kv"><dt>Remainder to Backup</dt><dd>+{money(toBackup)} over the cap</dd></dl>
            )}
            <dl className="kv">
              <dt>Left in the purse</dt>
              <dd style={{ color: purseLeft < -0.001 ? 'var(--danger)' : 'var(--text)' }}>{money(purseLeft)}</dd>
            </dl>
            {result.bonuses.length > 0 && (
              <div style={{ marginTop: 6 }}>
                <div className="eyebrow" style={{ marginBottom: 4 }}>Bonuses Hit So Far</div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {result.bonuses.map(b => {
                    const winners = b.entryIds
                      .map(eid => {
                        const ent = entryById.get(eid)
                        return ent ? (playerById.get(ent.player_id)?.name ?? 'Unknown') : null
                      })
                      .filter((n): n is string => Boolean(n))
                    const setsBar = b.type === 'high_score' && openingNight
                    return (
                      <span key={b.type} className="chip chip-orange" style={{ fontSize: 11 }}>
                        {AWARD_LABEL[b.type]}: {winners.join(', ')}
                        {setsBar ? ' ($0)' : ` · ${money(b.each)}${b.entryIds.length > 1 ? ' ea' : ''}`}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
          <div>
            {canEditPayouts && renderPayoutControls(false)}
          </div>
        </div>
      </div>
    )
  })()

  const publicScorerCards: { card: PPCard; round: PuttCardRound }[] = (() => {
    if (event.status === 'final9') {
      return allFinal9Cards.map(card => ({ card, round: 'final' as const }))
    }
    if (event.status === 'scoring') {
      const list: { card: PPCard; round: PuttCardRound }[] = []
      for (const d of DIVS) {
        if (divInEarlyFinal9(d) && (eventCards?.final9Cards?.[d]?.length ?? 0) > 0) {
          for (const card of eventCards?.final9Cards?.[d] ?? []) {
            list.push({ card, round: 'final' })
          }
        } else {
          for (const card of eventCards?.cards?.[d] ?? []) {
            list.push({ card, round: '18' })
          }
        }
      }
      return list
    }
    return []
  })()

  const activeRoundForEvent: PuttCardRound | null =
    event.status === 'final9' && allFinal9Cards.length > 0
      ? 'final'
      : event.status === 'scoring' && divInEarlyFinal9(division) && divFinal9Cards.length > 0
        ? 'final'
        : (event.status === 'scoring' || event.status === 'checkin') && all18Cards.length > 0
          ? '18'
          : null
  const activeCardsForRound = activeRoundForEvent === 'final'
    ? allFinal9Cards
    : activeRoundForEvent === '18'
      ? all18Cards
      : []
  const defaultScorerCardId = (roundCards: PPCard[]) => {
    const unlocked = roundCards.find(c => isEventCardUnlocked(event.id, c.id))
    if (unlocked) return unlocked.id
    const divMatch = roundCards.find(c => c.division === division)
    return divMatch?.id ?? roundCards[0]?.id ?? ''
  }
  const cardLabelsForDiv = (d: Division, effectiveStatus: EventStatus = event.status): Map<string, number> | undefined => {
    if (effectiveStatus === 'checkin' || effectiveStatus === 'scoring') {
      return playerCardLabelMap(eventCards, d)
    }
    if (effectiveStatus === 'final9' && eventCards?.final9Cards?.[d]?.length) {
      const m = new Map<string, number>()
      eventCards.final9Cards[d].forEach((c, idx) => {
        const n = c.cardNumber ?? idx + 1
        for (const pid of c.playerIds) m.set(pid, n)
      })
      return m
    }
    return undefined
  }
  const activeScorerModal = scorerModal && scorerModal.eventId === event.id ? scorerModal : null
  const activeCardsForModal = activeScorerModal
    ? activeScorerModal.round === 'final'
      ? allFinal9Cards
      : all18Cards
    : []

  const stickyScorerTarget = (() => {
    if (isProjector || isWeek1Locked) return null
    const canScoreInResults = isAdmin && event.status === 'results' && !isDivisionClosed && allFinal9Cards.length > 0
    if (event.status !== 'scoring' && event.status !== 'final9' && !canScoreInResults) return null
    const allLiveTargets: Array<{ card: PPCard; round: PuttCardRound }> = [
      ...(event.status === 'final9' || canScoreInResults
        ? allFinal9Cards.map(card => ({ card, round: 'final' as const }))
        : publicScorerCards),
    ]
    if (allLiveTargets.length === 0) return null
    if (lastScorer && lastScorer.eventId === event.id) {
      const match = allLiveTargets.find(
        t => t.card.id === lastScorer.cardId && t.round === lastScorer.round,
      )
      if (match) return { ...match, isMine: true }
    }
    if (!isAdmin) {
      const unlocked = allLiveTargets.find(t => isEventCardUnlocked(event.id, t.card.id))
      if (unlocked) return { ...unlocked, isMine: true }
    }
    if (activeRoundForEvent && activeCardsForRound.length > 0) {
      const fallbackId = defaultScorerCardId(activeCardsForRound)
      const fallbackCard = activeCardsForRound.find(c => c.id === fallbackId) ?? activeCardsForRound[0]
      if (fallbackCard) return { card: fallbackCard, round: activeRoundForEvent, isMine: false }
    }
    return { ...allLiveTargets[0], isMine: false }
  })()

  return (
    <Frame {...frameProps} className={`tonight-page${isPublicLeaderboard ? ' public-view' : ''}${isProjector ? ' projector-page' : ''}`}>
      {specialBanner}
      <PageHead
        eyebrow={`${event.name?.trim() ? `${event.name.trim()} · ` : ''}${event.event_date} · ${event.status}`}
        title={eventLabel}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {viewingOther && !isProjector && (
            <button className="btn btn-ghost btn-sm" onClick={() => openEvent(null)}>Back to tonight</button>
          )}
          {isAdmin && isDivisionClosed && !isWeek1Locked && (
            <button
              className="btn btn-ghost btn-sm"
              disabled={!latestPostedCheck.latest}
              onClick={() => startCorrectionDraft(true)}
            >
              <RotateCcw size={14} /> Reopen {division === 'M' ? "Men's" : "Women's"} via Correction
            </button>
          )}
          {isAdmin && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => nav('/tv')}
              title="Open Projector View for wall display"
            >
              <Tv size={14} /> Projector view
            </button>
          )}
          {isProjector && (
            <button
              className="btn btn-ghost btn-sm projector-exit-btn"
              onClick={() => nav('/')}
              title="Exit Projector View (Esc)"
            >
              <X size={14} /> Exit (Esc)
            </button>
          )}
        </div>
      </PageHead>

      {!isProjector && (
        <div className="sticky-division-bar">
          <DivisionSeg value={division} onChange={d => { setBarError(''); setDivision(d) }} counts={counts} />
          {stickyScorerTarget && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setScorerModal({
                eventId: event.id,
                round: stickyScorerTarget.round,
                cardId: stickyScorerTarget.card.id,
              })}
            >
              {stickyScorerTarget.isMine ? (
                <>
                  <Unlock size={14} /> My Scorecard · {stickyScorerTarget.card.name}
                </>
              ) : (
                <>
                  <KeyRound size={14} /> Score a Card (PIN)
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div className="stats section">
        {isProjector && projectorDivData ? (() => {
          const prVis = (d: Division) =>
            !isPublicLeaderboard || (
              settings.pp_pot_visibility?.[`perfect_round_${d}`] ??
              settings.pp_pot_visibility?.perfect_round ??
              settings.potsVisibility?.perfect_round ??
              true
            )
          const showPrM = prVis('M')
          const showPrW = prVis('W')
          return (
            <>
              <Stat
                label="Field"
                value={
                  <span className="projector-dual-stat">
                    <span><em className="pds-div pds-m">M</em> {counts.M}</span>
                    <span className="pds-sep">·</span>
                    <span><em className="pds-div pds-w">W</em> {counts.W}</span>
                  </span>
                }
              />
              {(!isPublicLeaderboard || settings.potsVisibility?.purse !== false) && (
                <Stat
                  label="Payout Pool"
                  value={
                    <span className="projector-dual-stat">
                      <span><em className="pds-div pds-m">M</em> {money(projectorDivData.M.pool)}</span>
                      <span className="pds-sep">·</span>
                      <span><em className="pds-div pds-w">W</em> {money(projectorDivData.W.pool)}</span>
                    </span>
                  }
                />
              )}
              {(showPrM || showPrW) && (
                <Stat
                  label="Perfect Round Pot"
                  value={
                    <span className="projector-dual-stat">
                      {showPrM && (
                        <span>
                          <em className="pds-div pds-m">M</em> {money(projectorDivData.M.pr)}
                          {projectorDivData.M.bk > 0 && <small className="pds-bk"> (+{money(projectorDivData.M.bk)})</small>}
                        </span>
                      )}
                      {showPrM && showPrW && <span className="pds-sep">·</span>}
                      {showPrW && (
                        <span>
                          <em className="pds-div pds-w">W</em> {money(projectorDivData.W.pr)}
                          {projectorDivData.W.bk > 0 && <small className="pds-bk"> (+{money(projectorDivData.W.bk)})</small>}
                        </span>
                      )}
                    </span>
                  }
                />
              )}
              {(!isPublicLeaderboard || settings.potsVisibility?.high_score !== false) && (
                <Stat
                  label="Score To Beat"
                  value={
                    <span className="projector-dual-stat">
                      <span><em className="pds-div pds-m">M</em> {records.M != null ? records.M : '—'}</span>
                      <span className="pds-sep">·</span>
                      <span><em className="pds-div pds-w">W</em> {records.W != null ? records.W : '—'}</span>
                    </span>
                  }
                />
              )}
            </>
          )
        })() : (
          <>
            <Stat
              label={`${division === 'M' ? "Men's" : "Women's"} Field`}
              value={divEntries.length}
              sub="Players checked in"
            />
            {(!isPublicLeaderboard || settings.potsVisibility?.purse !== false) && (
              <Stat
                label="Payout Pool"
                value={money(pool)}
                sub={bonusCost > 0
                  ? `${money(settings.entryFee - settings.perfectRoundShare)}/player + ${money(barAmount)} bar − ${money(bonusCost)} bonuses`
                  : `${money(settings.entryFee - settings.perfectRoundShare)}/player + ${money(barAmount)} bar`}
              />
            )}
            {(!isPublicLeaderboard || (
              settings.pp_pot_visibility?.[`perfect_round_${division}`] ??
              settings.pp_pot_visibility?.perfect_round ??
              settings.potsVisibility?.perfect_round ??
              true
            )) && (
              <Stat
                label="Perfect Round Pot"
                value={money(perfectRoundShown)}
                sub={previewPot
                  ? `After tonight’s $2 per entry · Backup ${money(backupShown)} · cap $${settings.perfectRoundCap}`
                  : `Backup Pot: ${money(backupShown)} (Cap $${settings.perfectRoundCap})`}
              />
            )}
            {(!isPublicLeaderboard || settings.potsVisibility?.high_score !== false) && (
              <Stat
                label="Score To Beat"
                value={records[division] != null ? `${records[division]} pts` : 'No record yet'}
                sub={openingNight
                  ? 'Tonight sets the bar. High score pays $0.'
                  : 'Beating this wins the high-score bonus'}
              />
            )}
          </>
        )}
      </div>

      {isAdmin && event.status !== 'complete' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="steps">
            {STEPS.map(s => (
              <button
                key={s.status}
                disabled={
                  isSeason9Week1(event) ||
                  ((s.status === 'final9' || s.status === 'results') && !canProceedToCut)
                }
                className={event.status === s.status ? 'on' : ''}
                onClick={() => setStatus(s.status)}
              >
                <span className="step-n">{s.label.slice(0, 1)}</span>
                {s.label.slice(3)}
              </button>
            ))}
          </div>
          {isSeason9Week1(event) && (
            <span className="muted" style={{ fontSize: 13 }}>
              Week 1 scores stay as played.
            </span>
          )}
        </div>
      )}

      {isAdmin && event.status === 'checkin' && (
        <div className="section">
          <div className="section-head">
            <div>
              <h2 className="display section-title">Check-in & Registration</h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Check players into Men&apos;s or Women&apos;s from one screen, record tag numbers, and set the bar match.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="row" role="group" aria-label="Check-in view" style={{ background: 'var(--surface-1)', padding: '2px 4px', borderRadius: 6, border: '1px solid var(--line)' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${checkinViewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetCheckinViewMode('list')}
                >
                  <List size={13} style={{ marginRight: 4 }} /> List
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${checkinViewMode === 'card' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetCheckinViewMode('card')}
                >
                  <LayoutGrid size={13} style={{ marginRight: 4 }} /> Cards
                </button>
              </div>
              <button
                className="btn btn-ghost"
                disabled={isSeason9Week1(event)}
                onClick={() => setMakeCardsOpen(true)}
              >
                <Users size={16} /> {divCards.length > 0 ? `Cards (${divCards.length})` : 'Make Cards'}
              </button>
              <button className="btn btn-primary" disabled={isSeason9Week1(event)} onClick={() => { if (isSeason9Week1(event)) return; setCreateError(''); setLastCheckedIn(''); setSearchName(''); setNewPlayerDiv(division); setBuyingTag(current => buyingTagAfter(current, 'open')); setAddPlayerOpen(true) }}>
                <UserPlus size={16} /> Check In Player
              </button>
            </div>
          </div>

          <div className="checkin-grid">
            {checkinViewMode === 'card' ? (
              <div className="panel panel-pad stack" style={{ gap: 14 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <h3 className="display" style={{ fontSize: 18, margin: 0 }}>
                      {division === 'M' ? "Men's" : "Women's"} Playing Cards
                    </h3>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {divCards.length > 0
                        ? `${divCards.length} ${divCards.length === 1 ? 'card' : 'cards'} · Target size ${cardSizeForDivision(eventCards, division)} · ${eventCards?.sortMode === 'standings' ? 'Standings sort' : eventCards?.sortMode === 'random' ? 'Random sort' : 'Check-in sort'}`
                        : 'No cards made yet for this division.'}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {divCards.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleCopyPuttPins('18')}
                        title="Copy this division's card PINs"
                      >
                        <Copy size={13} style={{ marginRight: 4 }} /> Copy PINs
                      </button>
                    )}
                    {eventCards?.sortMode === 'random' && divCards.length > 0 && (
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={isSeason9Week1(event)}
                        onClick={handleShuffleDivision}
                        title="Reshuffle players in this division across cards"
                      >
                        <Shuffle size={14} style={{ marginRight: 4 }} /> Shuffle
                      </button>
                    )}
                    <button
                      className="btn btn-ghost btn-sm"
                      disabled={isSeason9Week1(event) || orderedEntries.length === 0}
                      onClick={() => setMakeCardsOpen(true)}
                    >
                      <RotateCcw size={14} style={{ marginRight: 4 }} /> {divCards.length > 0 ? 'Regenerate' : 'Make Cards'}
                    </button>
                  </div>
                </div>

                {divCards.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '24px 0' }} className="muted stack">
                    <Users size={32} style={{ margin: '0 auto', opacity: 0.5 }} />
                    <p style={{ margin: '6px 0 0' }}>No cards generated for {division === 'M' ? "Men's" : "Women's"} yet.</p>
                    <p style={{ fontSize: 12, margin: '2px 0 12px' }}>
                      {orderedEntries.length} {orderedEntries.length === 1 ? 'player' : 'players'} checked in.
                    </p>
                    {orderedEntries.length > 0 && (
                      <div>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={isSeason9Week1(event)}
                          onClick={() => setMakeCardsOpen(true)}
                        >
                          <Users size={14} style={{ marginRight: 4 }} /> Make Cards
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="stack" style={{ gap: 12 }}>
                    {divCards.map(c => {
                      const cardEntries = c.playerIds
                        .map(pId => orderedEntries.find(ent => ent.player_id === pId))
                        .filter((ent): ent is Entry => ent != null)
                      const pin = activeCardPins[c.id]
                      return (
                        <div
                          key={c.id}
                          className="stack"
                          style={{
                            background: 'var(--surface-1)',
                            border: '1px solid var(--line)',
                            borderRadius: 8,
                            padding: '10px 12px',
                            gap: 8,
                          }}
                        >
                          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                              <span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span>
                              <span className="muted" style={{ fontSize: 12 }}>
                                {cardEntries.length} {cardEntries.length === 1 ? 'player' : 'players'}
                              </span>
                            </div>
                            <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              {pin && (
                                <span className="chip num" title="4-digit scorecard PIN">
                                  PIN: {pin}
                                </span>
                              )}
                              {!isSeason9Week1(event) && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => void handleRegenerateCardPin(c.id, c.name)}
                                    title={`Generate a new PIN for ${c.name}`}
                                    aria-label={`Regenerate PIN for ${c.name}`}
                                  >
                                    <RefreshCw size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setScorerModal({ eventId: event.id, round: '18', cardId: c.id })}
                                  >
                                    <KeyRound size={12} /> Scorecard
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="table-wrap">
                            <table className="table table-compact" style={{ margin: 0 }}>
                              <thead>
                                <tr>
                                  <th style={{ width: 28 }}>#</th>
                                  <th>Player</th>
                                  <th className="c">Tag</th>
                                  <th className="c">Paid</th>
                                  <th className="c">Card</th>
                                  <th className="r"></th>
                                </tr>
                              </thead>
                              <tbody>
                                {cardEntries.length === 0 ? (
                                  <tr>
                                    <td colSpan={6} style={{ textAlign: 'center', padding: '12px 0' }} className="muted">
                                      Empty card
                                    </td>
                                  </tr>
                                ) : (
                                  cardEntries.map((ent, idx) => {
                                    const p = playerById.get(ent.player_id)
                                    return (
                                      <tr key={ent.id}>
                                        <td className="faint">{idx + 1}</td>
                                        <td className="strong">{p?.name ?? 'Unknown Player'}</td>
                                        <td className="c">
                                          <TagInCell
                                            entry={ent}
                                            name={p?.name ?? 'player'}
                                            siblings={nightEntries}
                                            playerById={playerById}
                                            inTags={p?.in_tags === true}
                                            heldTag={tags.find(t => t.player_id === ent.player_id)?.tag_number ?? null}
                                            disabled={isSeason9Week1(event)}
                                            onCommit={tag => {
                                              if (isSeason9Week1(event)) return
                                              patchEntry(ent.id, { tag_in: tag })
                                            }}
                                            onResolveConflict={(otherEntry, mode, desiredTag) => {
                                              if (isSeason9Week1(event)) return
                                              const otherNext = mode === 'swap' ? ent.tag_in : null
                                              void patchEntry(otherEntry.id, { tag_in: otherNext })
                                              void patchEntry(ent.id, { tag_in: desiredTag })
                                            }}
                                          />
                                        </td>
                                        <td className="c">
                                          <button
                                            className={`btn btn-sm ${ent.paid ? 'btn-ghost' : 'btn-danger'}`}
                                            disabled={isSeason9Week1(event)}
                                            onClick={() => {
                                              if (isSeason9Week1(event)) return
                                              patchEntry(ent.id, { paid: !ent.paid })
                                            }}
                                          >
                                            {ent.paid ? <Check size={14} color="var(--teal)" /> : 'Unpaid'}
                                          </button>
                                        </td>
                                        <td className="c">
                                          <select
                                            className="select select-sm"
                                            value={c.id}
                                            disabled={isSeason9Week1(event)}
                                            onChange={e => handleMovePlayer(ent.player_id, e.target.value)}
                                            aria-label={`Card for ${p?.name ?? 'player'}`}
                                          >
                                            {divCards.map(targetC => (
                                              <option key={targetC.id} value={targetC.id}>
                                                Card {targetC.cardNumber} ({targetC.playerIds.length})
                                              </option>
                                            ))}
                                            <option value="new">+ New Card</option>
                                          </select>
                                        </td>
                                        <td className="r">
                                          <button
                                            className="btn btn-ghost btn-sm btn-danger"
                                            disabled={isSeason9Week1(event)}
                                            onClick={async () => {
                                              if (isSeason9Week1(event)) return
                                              const ok = await askConfirm(
                                                `Remove ${p?.name ?? 'this player'} from tonight?`,
                                                { title: 'Remove player', confirmLabel: 'Remove', danger: true },
                                              )
                                              if (!ok) return
                                              if (isSeason9Week1(event)) return
                                              await must(supabase.from('pp_entries').delete().eq('id', ent.id))
                                              if (eventCards) {
                                                const curCards = eventCards.cards[ent.division] ?? []
                                                const nextCards = removePlayerFromCards(curCards, ent.player_id)
                                                const updated: PPEvtCards = {
                                                  ...eventCards,
                                                  cards: { ...eventCards.cards, [ent.division]: nextCards },
                                                  updatedAt: new Date().toISOString(),
                                                }
                                                persistEventCards(updated)
                                              }
                                              reload()
                                            }}
                                          >
                                            Remove
                                          </button>
                                        </td>
                                      </tr>
                                    )
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )
                    })}

                    {orderedEntries.filter(ent => !divCardPlayerIds.has(ent.player_id)).length > 0 && (
                      <div
                        className="stack"
                        style={{
                          background: 'var(--surface-1)',
                          border: '1px dashed var(--orange)',
                          borderRadius: 8,
                          padding: '10px 12px',
                          gap: 8,
                        }}
                      >
                        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--orange)' }}>
                            Unassigned Players ({orderedEntries.filter(ent => !divCardPlayerIds.has(ent.player_id)).length})
                          </span>
                          <button
                            className="btn btn-ghost btn-sm"
                            disabled={isSeason9Week1(event)}
                            onClick={() => {
                              if (!eventCards) return
                              let cur = eventCards.cards[division] ?? []
                              const unassigned = orderedEntries.filter(ent => !divCardPlayerIds.has(ent.player_id))
                              for (const un of unassigned) {
                                cur = assignPlayerToSmallestCard(cur, un.player_id)
                              }
                              const updated: PPEvtCards = {
                                ...eventCards,
                                cards: { ...eventCards.cards, [division]: cur },
                                updatedAt: new Date().toISOString(),
                              }
                              persistEventCards(updated)
                            }}
                          >
                            Put in smallest cards
                          </button>
                        </div>
                        <div className="table-wrap">
                          <table className="table table-compact" style={{ margin: 0 }}>
                            <tbody>
                              {orderedEntries
                                .filter(ent => !divCardPlayerIds.has(ent.player_id))
                                .map((ent, idx) => {
                                  const p = playerById.get(ent.player_id)
                                  return (
                                    <tr key={ent.id}>
                                      <td className="faint" style={{ width: 28 }}>{idx + 1}</td>
                                      <td className="strong">{p?.name ?? 'Unknown Player'}</td>
                                      <td className="c">
                                        <select
                                          className="select select-sm"
                                          value=""
                                          disabled={isSeason9Week1(event)}
                                          onChange={e => handleMovePlayer(ent.player_id, e.target.value)}
                                          aria-label={`Card for ${p?.name ?? 'player'}`}
                                        >
                                          <option value="" disabled>Assign card…</option>
                                          {divCards.map(targetC => (
                                            <option key={targetC.id} value={targetC.id}>
                                              Card {targetC.cardNumber} ({targetC.playerIds.length})
                                            </option>
                                          ))}
                                          <option value="new">+ New Card</option>
                                        </select>
                                      </td>
                                      <td className="r">
                                        <button
                                          className="btn btn-ghost btn-sm btn-danger"
                                          disabled={isSeason9Week1(event)}
                                          onClick={async () => {
                                            if (isSeason9Week1(event)) return
                                            const ok = await askConfirm(
                                              `Remove ${p?.name ?? 'this player'} from tonight?`,
                                              { title: 'Remove player', confirmLabel: 'Remove', danger: true },
                                            )
                                            if (!ok) return
                                            if (isSeason9Week1(event)) return
                                            await must(supabase.from('pp_entries').delete().eq('id', ent.id))
                                            reload()
                                          }}
                                        >
                                          Remove
                                        </button>
                                      </td>
                                    </tr>
                                  )
                                })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (() => {
              const allCheckinOrdered = [...nightEntries].sort(byEntryOrder)
              const shownCheckinEntries =
                checkinDivFilter === 'ALL'
                  ? allCheckinOrdered
                  : allCheckinOrdered.filter(e => e.division === checkinDivFilter)
              const anyCardsMade = Boolean(
                eventCards &&
                ((eventCards.cards.M?.length ?? 0) > 0 || (eventCards.cards.W?.length ?? 0) > 0),
              )
              return (
              <div className="stack" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <Seg
                    value={checkinDivFilter}
                    onChange={setCheckinDivFilter}
                    options={[
                      { value: 'ALL', label: 'All', count: counts.M + counts.W },
                      { value: 'M', label: "Men's", count: counts.M },
                      { value: 'W', label: "Women's", count: counts.W },
                    ]}
                  />
                </div>
                <div className="panel">
                  <div className="table-wrap">
                    <table className="table table-compact">
                      <thead>
                        <tr>
                          <th style={{ width: 28 }}>#</th>
                          <th>Player</th>
                          <th className="c">Tag</th>
                          <th className="c">Paid</th>
                          {anyCardsMade && <th className="c">Card</th>}
                          <th className="r"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {shownCheckinEntries.length === 0 ? (
                          <tr>
                            <td colSpan={anyCardsMade ? 6 : 5} style={{ textAlign: 'center', padding: '36px 0' }} className="muted">
                              {checkinDivFilter === 'ALL'
                                ? 'No players checked in yet. Tap Check In Player to get started.'
                                : `No players checked into ${checkinDivFilter === 'M' ? "Men's" : "Women's"} yet.`}
                            </td>
                          </tr>
                        ) : shownCheckinEntries.map((ent, i) => {
                          const p = playerById.get(ent.player_id)
                          const rowDivCards = eventCards?.cards[ent.division] ?? []
                          const playerCard = rowDivCards.find(c => c.playerIds.includes(ent.player_id))
                          return (
                            <tr key={ent.id}>
                              <td className="faint">{i + 1}</td>
                              <td>
                                <span className="strong">{p?.name ?? 'Unknown Player'}</span>
                                {checkinDivFilter === 'ALL' && (
                                  <span
                                    className={`chip ${ent.division === 'M' ? 'chip-orange' : 'chip-teal'}`}
                                    style={{ marginLeft: 8 }}
                                  >
                                    {ent.division === 'M' ? 'M' : 'W'}
                                  </span>
                                )}
                              </td>
                              <td className="c">
                                <TagInCell
                                  entry={ent}
                                  name={p?.name ?? 'player'}
                                  siblings={nightEntries}
                                  playerById={playerById}
                                  inTags={p?.in_tags === true}
                                  heldTag={tags.find(t => t.player_id === ent.player_id)?.tag_number ?? null}
                                  disabled={isSeason9Week1(event)}
                                  onCommit={tag => {
                                    if (isSeason9Week1(event)) return
                                    patchEntry(ent.id, { tag_in: tag })
                                  }}
                                  onResolveConflict={(otherEntry, mode, desiredTag) => {
                                    if (isSeason9Week1(event)) return
                                    const otherNext = mode === 'swap' ? ent.tag_in : null
                                    void patchEntry(otherEntry.id, { tag_in: otherNext })
                                    void patchEntry(ent.id, { tag_in: desiredTag })
                                  }}
                                />
                              </td>
                              <td className="c">
                                <button
                                  className={`btn btn-sm ${ent.paid ? 'btn-ghost' : 'btn-danger'}`}
                                  disabled={isSeason9Week1(event)}
                                  onClick={() => {
                                    if (isSeason9Week1(event)) return
                                    patchEntry(ent.id, { paid: !ent.paid })
                                  }}
                                >
                                  {ent.paid ? <Check size={14} color="var(--teal)" /> : 'Unpaid'}
                                </button>
                              </td>
                              {anyCardsMade && (
                                <td className="c">
                                  {rowDivCards.length > 0 ? (
                                    <select
                                      className="select select-sm"
                                      value={playerCard?.id ?? ''}
                                      disabled={isSeason9Week1(event)}
                                      onChange={e => handleMovePlayer(ent.player_id, e.target.value, ent.division)}
                                      aria-label={`Card for ${p?.name ?? 'player'}`}
                                    >
                                      {!playerCard && <option value="">Unassigned</option>}
                                      {rowDivCards.map(targetC => (
                                        <option key={targetC.id} value={targetC.id}>
                                          Card {targetC.cardNumber}
                                        </option>
                                      ))}
                                      <option value="new">+ New Card</option>
                                    </select>
                                  ) : (
                                    <span className="faint" style={{ fontSize: 12 }}>--</span>
                                  )}
                                </td>
                              )}
                              <td className="r">
                                <button
                                  className="btn btn-ghost btn-sm btn-danger"
                                  disabled={isSeason9Week1(event)}
                                  onClick={async () => {
                                    if (isSeason9Week1(event)) return
                                    const ok = await askConfirm(`Remove ${p?.name ?? 'this player'} from tonight?`, { title: 'Remove player', confirmLabel: 'Remove', danger: true })
                                    if (!ok) return
                                    if (isSeason9Week1(event)) return
                                    await must(supabase.from('pp_entries').delete().eq('id', ent.id))
                                    if (eventCards) {
                                      const curCards = eventCards.cards[ent.division] ?? []
                                      const nextCards = removePlayerFromCards(curCards, ent.player_id)
                                      const updated: PPEvtCards = {
                                        ...eventCards,
                                        cards: { ...eventCards.cards, [ent.division]: nextCards },
                                        updatedAt: new Date().toISOString(),
                                      }
                                      persistEventCards(updated)
                                    }
                                    reload()
                                  }}
                                >
                                  Remove
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              )
            })()}

            <div className="panel panel-pad stack">
              <div className="eyebrow">Night Finances & Match</div>
              <dl className="kv"><dt>Total Field (Both Divs)</dt><dd>{counts.M + counts.W} players</dd></dl>
              <dl className="kv"><dt>Combined Entry Pot</dt><dd>{money(moneyCalc.totalPot)}</dd></dl>
              <dl className="kv"><dt>Bar Match ({settings.barMatchPct}%, max {money(settings.barMatchCap)})</dt><dd style={{ color: 'var(--orange)' }}>+{money(moneyCalc.barMatch)}</dd></dl>
              <div style={{ marginTop: 14 }} className="field">
                <span>{division === 'M' ? "Men's" : "Women's"} Bar Match Contribution</span>
                <MoneyInput
                  value={barAmount}
                  disabled={isSeason9Week1(event)}
                  aria-label={`${division === 'M' ? "Men's" : "Women's"} bar match`}
                  onReject={setBarError}
                  onChange={val => {
                    if (isSeason9Week1(event)) return
                    setBarError('')
                    void patchEvent(event.id, division === 'M'
                      ? { bar_match_men: val, bar_match_men_manual: true }
                      : { bar_match_women: val, bar_match_women_manual: true })
                  }}
                />
                {barError && <small className="field-error">{barError}</small>}
                {barOf(event, 'M') + barOf(event, 'W') > settings.barMatchCap + 0.001 && (
                  <small className="field-error">Both divisions together are over the {money(settings.barMatchCap)} bar match cap.</small>
                )}
                <small>
                  {(division === 'M' ? event.bar_match_men_manual : event.bar_match_women_manual)
                    ? <>Typed in by hand. Automatic would be {money(moneyCalc.barSplit[division])}.{' '}
                        <button type="button" className="btn btn-ghost btn-sm" disabled={isSeason9Week1(event)} onClick={() => { if (isSeason9Week1(event)) return; void patchEvent(event.id, division === 'M' ? { bar_match_men_manual: false } : { bar_match_women_manual: false }) }}>Use automatic</button></>
                    : <>Automatic from entries: {money(moneyCalc.barSplit[division])}. Type an amount to override.</>}
                </small>
              </div>
              <button style={{ marginTop: 16 }} className="btn btn-primary btn-block" disabled={nightEntries.length === 0 || isSeason9Week1(event)} onClick={() => setStatus('scoring')}>
                Start 18-Holes Scoring <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {isAdmin && event.status === 'scoring' && (
        <div className="section">
          <div className="section-head">
            <div>
              <h2 className="display section-title">18-Holes Scoring Grid</h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Front 9 and Back 9, each 0–50, rows staying in check-in order. Tap Awards on any row (or right-click) to award a bonus.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div
                className="row"
                role="group"
                aria-label="18-hole score view mode"
                style={{ background: 'var(--surface-1)', padding: 2, borderRadius: 6, border: '1px solid var(--line)' }}
              >
                <button
                  type="button"
                  className={`btn btn-sm ${scoreViewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetScoreViewMode('list')}
                  aria-pressed={scoreViewMode === 'list'}
                >
                  <List size={13} style={{ marginRight: 4 }} /> List
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${scoreViewMode === 'card' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetScoreViewMode('card')}
                  aria-pressed={scoreViewMode === 'card'}
                >
                  <LayoutGrid size={13} style={{ marginRight: 4 }} /> Cards
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isSeason9Week1(event)}
                onClick={() => setMakeCardsOpen(true)}
              >
                <Users size={14} style={{ marginRight: 4 }} /> {divCards.length > 0 ? `Cards (${divCards.length})` : 'Make Cards'}
              </button>
              {divCards.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleCopyPuttPins('18')}
                  title="Copy this division's 18-hole card PINs"
                >
                  <Copy size={13} style={{ marginRight: 4 }} /> Copy PINs
                </button>
              )}
              <RefreshScores
                blocked={() => scoreDirtyCount > 0 || scoreSaveCount > 0 || dirtyScores.current.size > 0 || scoreSaves.current > 0 || refreshLock.current}
                status={refreshStatus}
                onRefresh={refreshScores}
              />
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {canStartDivFinal9 && !canProceedToCut && !divHasFinalists && !isSeason9Week1(event) && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void startDivisionFinal9(division)}
                    >
                      Start {division === 'M' ? "Men's" : "Women's"} Final 9 <ChevronRight size={16} />
                    </button>
                  )}
                  <button
                    className={`btn ${canStartDivFinal9 && !canProceedToCut && !divHasFinalists ? 'btn-ghost' : 'btn-primary'}`}
                    disabled={!canProceedToCut || isSeason9Week1(event)}
                    onClick={applyCutAndProceed}
                  >
                    Go to The Cut & Final 9 <ChevronRight size={16} />
                  </button>
                </div>
                {isSeason9Week1(event) ? (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Week 1 scores stay as played.
                  </span>
                ) : !canProceedToCut ? (
                  <span className="muted" style={{ fontSize: 12 }}>
                    {!canConfirmCut(nightEntries)
                      ? divHasFinalists
                        ? `${division === 'M' ? "Men's" : "Women's"} Final 9 is active below while ${division === 'M' ? "Women's" : "Men's"} finishes 18.`
                        : canStartDivFinal9
                          ? `${division === 'M' ? "Men's" : "Women's"} finished 18 — start its Final 9 now while ${division === 'M' ? "Women's" : "Men's"} finishes.`
                          : 'Checked-in players still need a completed 18.'
                      : 'Waiting for score edits to finish saving…'}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {divHasFinalists && (
            <div className="panel panel-pad stack" style={{ gap: 12, marginBottom: 18 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h3 className="display" style={{ fontSize: 18, margin: 0 }}>
                    {division === 'M' ? "Men's" : "Women's"} Final 9 (In Progress)
                  </h3>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    {division === 'M' ? "Women's" : "Men's"} can keep scoring 18 holes while {division === 'M' ? "Men's" : "Women's"} plays Final 9.
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div className="row" role="group" aria-label="Division qualifiers cut" style={{ background: 'var(--surface-2)', padding: '3px 8px', borderRadius: 6, border: '1px solid var(--line)' }}>
                    <span className="eyebrow" style={{ marginRight: 6 }}>Cut</span>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Fewer qualifiers" onClick={() => stepCut(-1)} disabled={isSeason9Week1(event) || shownCut <= 1}>
                      <Minus size={14} />
                    </button>
                    <span className="num strong" style={{ margin: '0 8px', fontSize: 15, minWidth: 16, textAlign: 'center' }}>
                      {shownCut}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="More qualifiers" onClick={() => stepCut(1)} disabled={isSeason9Week1(event) || shownCut >= Math.max(1, divEntries.length)}>
                      <Plus size={14} />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={isSeason9Week1(event)}
                    onClick={() => handleGenerateFinal9Cards(divFinal9Cards.length > 0)}
                  >
                    <Users size={13} style={{ marginRight: 4 }} />
                    {divFinal9Cards.length > 0 ? 'Regenerate Final 9 Cards' : 'Make Final 9 Cards'}
                  </button>
                  {divFinal9Cards.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void handleCopyPuttPins('final')}
                    >
                      <Copy size={13} style={{ marginRight: 4 }} /> Copy Final 9 PINs
                    </button>
                  )}
                </div>
              </div>

              {divFinal9Cards.length > 0 && (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {divFinal9Cards.map(c => {
                    const pin = activeCardPins[c.id]
                    return (
                      <div
                        key={c.id}
                        className="row"
                        style={{
                          gap: 8,
                          padding: '6px 10px',
                          borderRadius: 6,
                          background: 'var(--surface-2)',
                          border: '1px solid var(--line)',
                          alignItems: 'center',
                        }}
                      >
                        <span className="strong" style={{ fontSize: 13 }}>{c.name}</span>
                        {pin && <span className="chip num">PIN: {pin}</span>}
                        {!isSeason9Week1(event) && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void handleRegenerateCardPin(c.id, c.name)}
                              title={`Generate a new PIN for ${c.name}`}
                              aria-label={`Regenerate PIN for ${c.name}`}
                            >
                              <RefreshCw size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => setScorerModal({ eventId: event.id, round: 'final', cardId: c.id })}
                            >
                              <KeyRound size={12} /> Open Final 9 Card
                            </button>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              <ScoreTable
                rows={final9Entries}
                allRows={final9Entries}
                rankedById={rankedById}
                playerById={playerById}
                settings={settings}
                mode="final"
                disabledScores={isSeason9Week1(event)}
                onContextMenu={handleContextMenu}
                onScore={saveScore}
                onToggleFinal={entry => {
                  if (isSeason9Week1(event)) return
                  void handleToggleFinal(entry)
                }}
                onDirty={markScoreDirty}
              />
              {nonCutTagsPanel}
            </div>
          )}
          {scoreViewMode === 'card' && divCards.length === 0 ? (
            <div className="stack" style={{ gap: 12 }}>
              <div className="banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span>No cards generated yet for {division === 'M' ? "Men's" : "Women's"}. Showing all players in list view.</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={isSeason9Week1(event)}
                  onClick={() => setMakeCardsOpen(true)}
                >
                  <Users size={13} style={{ marginRight: 4 }} /> Make Cards
                </button>
              </div>
              <ScoreTable
                rows={orderedEntries}
                allRows={orderedEntries}
                rankedById={rankedById}
                playerById={playerById}
                settings={settings}
                mode="18"
                disabledScores={isSeason9Week1(event)}
                onContextMenu={handleContextMenu}
                onScore={saveScore}
                onDirty={markScoreDirty}
              />
            </div>
          ) : scoreViewMode === 'card' ? (
            <div className="stack" style={{ gap: 16 }}>
              {divCards.map(c => {
                const cardEntries = c.playerIds
                  .map(pId => orderedEntries.find(ent => ent.player_id === pId))
                  .filter((ent): ent is Entry => ent != null)
                const pin = activeCardPins[c.id]
                const unlocked = isEventCardUnlocked(event.id, c.id)
                return (
                  <div key={c.id} className="stack" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '0 4px', flexWrap: 'wrap', gap: 8 }}>
                      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                        <span style={{ fontWeight: 600, fontSize: 15 }}>{c.name}</span>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {cardEntries.length} {cardEntries.length === 1 ? 'player' : 'players'}
                        </span>
                      </div>
                      <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {pin && (
                          <span className="chip num" title="4-digit scorecard PIN">
                            PIN: {pin}
                          </span>
                        )}
                        {unlocked && (
                          <span className="chip chip-teal" title="Unlocked on this device">
                            <Unlock size={11} /> Unlocked
                          </span>
                        )}
                        {!isSeason9Week1(event) && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void handleRegenerateCardPin(c.id, c.name)}
                              title={`Generate a new PIN for ${c.name}`}
                              aria-label={`Regenerate PIN for ${c.name}`}
                            >
                              <RefreshCw size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setScorerModal({ eventId: event.id, round: '18', cardId: c.id })}
                            >
                              <KeyRound size={12} /> Open Scorecard
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <ScoreTable
                      rows={cardEntries}
                      allRows={orderedEntries}
                      rankedById={rankedById}
                      playerById={playerById}
                      settings={settings}
                      mode="18"
                      disabledScores={isSeason9Week1(event)}
                      onContextMenu={handleContextMenu}
                      onScore={saveScore}
                      onDirty={markScoreDirty}
                    />
                  </div>
                )
              })}
              {(() => {
                const unassigned = orderedEntries.filter(ent => !divCardPlayerIds.has(ent.player_id))
                if (unassigned.length === 0) return null
                return (
                  <div className="stack" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
                      <span style={{ fontWeight: 600, fontSize: 15 }}>Unassigned Players</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {unassigned.length} {unassigned.length === 1 ? 'player' : 'players'}
                      </span>
                    </div>
                    <ScoreTable
                      rows={unassigned}
                      allRows={orderedEntries}
                      rankedById={rankedById}
                      playerById={playerById}
                      settings={settings}
                      mode="18"
                      disabledScores={isSeason9Week1(event)}
                      onContextMenu={handleContextMenu}
                      onScore={saveScore}
                      onDirty={markScoreDirty}
                    />
                  </div>
                )
              })()}
            </div>
          ) : (
            <ScoreTable
              rows={orderedEntries}
              allRows={orderedEntries}
              rankedById={rankedById}
              playerById={playerById}
              settings={settings}
              mode="18"
              disabledScores={isSeason9Week1(event)}
              onContextMenu={handleContextMenu}
              onScore={saveScore}
              onDirty={markScoreDirty}
            />
          )}
        </div>
      )}

      {isAdmin && event.status === 'final9' && (
        <div className="section">
          <div className="section-head">
            <div>
              <h2 className="display section-title">Final 9 Round</h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Final 9 is added to the 18-hole score. 18 holes max 100, the Final 9 maxes at 50, and the night maxes at 150.
                {settings.ties.cut === 'playoff' ? ' Tap Finalist / Cut on any row to settle a cut-line playoff.' : ''}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div
                className="row"
                role="group"
                aria-label="Final 9 score view mode"
                style={{ background: 'var(--surface-1)', padding: 2, borderRadius: 6, border: '1px solid var(--line)' }}
              >
                <button
                  type="button"
                  className={`btn btn-sm ${scoreViewMode === 'list' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetScoreViewMode('list')}
                  aria-pressed={scoreViewMode === 'list'}
                >
                  <List size={13} style={{ marginRight: 4 }} /> List
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${scoreViewMode === 'card' ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                  onClick={() => handleSetScoreViewMode('card')}
                  aria-pressed={scoreViewMode === 'card'}
                >
                  <LayoutGrid size={13} style={{ marginRight: 4 }} /> Cards
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isSeason9Week1(event) || final9Entries.filter(e => e.made_final).length === 0}
                onClick={() => handleGenerateFinal9Cards(divFinal9Cards.length > 0)}
              >
                <Users size={14} style={{ marginRight: 4 }} />
                {divFinal9Cards.length > 0 ? `Regenerate Final 9 Cards (${divFinal9Cards.length})` : 'Make Final 9 Cards'}
              </button>
              {divFinal9Cards.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleCopyPuttPins('final')}
                  title="Copy this division's Final 9 card PINs"
                >
                  <Copy size={13} style={{ marginRight: 4 }} /> Copy Final 9 PINs
                </button>
              )}
              <RefreshScores
                blocked={() => scoreDirtyCount > 0 || scoreSaveCount > 0 || dirtyScores.current.size > 0 || scoreSaves.current > 0 || refreshLock.current}
                status={refreshStatus}
                onRefresh={refreshScores}
              />
              <div className="row" role="group" aria-labelledby="final-cut-label" style={{ background: 'var(--surface-1)', padding: '4px 10px', borderRadius: 6, border: '1px solid var(--line)' }}>
                <span id="final-cut-label" className="eyebrow" style={{ marginRight: 6 }}>Qualifiers cut</span>
                <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Fewer qualifiers" onClick={() => stepCut(-1)} disabled={isSeason9Week1(event) || shownCut <= 1}>
                  <Minus size={14} />
                </button>
                <span className="num strong" style={{ margin: '0 8px', fontSize: 16, minWidth: 16, textAlign: 'center' }} aria-live="polite" aria-atomic="true">
                  {shownCut}
                </span>
                <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="More qualifiers" onClick={() => stepCut(1)} disabled={isSeason9Week1(event) || shownCut >= Math.max(1, divEntries.length)}>
                  <Plus size={14} />
                </button>
              </div>
              {isSeason9Week1(event) && (
                <span className="muted" style={{ fontSize: 12 }}>
                  Week 1 scores stay as played.
                </span>
              )}
              <button className="btn btn-primary" disabled={!canProceedToCut || isSeason9Week1(event)} onClick={() => setStatus('results')}>
                Advance to Results <ChevronRight size={16} />
              </button>
            </div>
          </div>
          {scoreViewMode === 'card' && divFinal9Cards.length === 0 ? (
            <div className="stack" style={{ gap: 12 }}>
              <div className="banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span>No Final 9 cards generated yet for {division === 'M' ? "Men's" : "Women's"}. Showing all players in list view.</span>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={isSeason9Week1(event) || final9Entries.filter(e => e.made_final).length === 0}
                  onClick={() => handleGenerateFinal9Cards(false)}
                >
                  <Users size={13} style={{ marginRight: 4 }} /> Make Final 9 Cards
                </button>
              </div>
              <ScoreTable
                rows={final9Entries}
                allRows={final9Entries}
                rankedById={rankedById}
                playerById={playerById}
                settings={settings}
                mode="final"
                disabledScores={isSeason9Week1(event)}
                onContextMenu={handleContextMenu}
                onScore={saveScore}
                onToggleFinal={entry => {
                  if (isSeason9Week1(event)) return
                  void handleToggleFinal(entry)
                }}
                onDirty={markScoreDirty}
              />
            </div>
          ) : scoreViewMode === 'card' ? (
            <div className="stack" style={{ gap: 16 }}>
              {divFinal9Cards.map(c => {
                const cardEntries = final9Entries.filter(ent => c.playerIds.includes(ent.player_id))
                const pin = activeCardPins[c.id]
                const unlocked = isEventCardUnlocked(event.id, c.id)
                return (
                  <div key={c.id} className="stack" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '0 4px', flexWrap: 'wrap', gap: 8 }}>
                      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                        <span style={{ fontWeight: 600, fontSize: 15 }}>{c.name}</span>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {cardEntries.length} {cardEntries.length === 1 ? 'player' : 'players'}
                        </span>
                      </div>
                      <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {pin && (
                          <span className="chip num" title="4-digit Final 9 scorecard PIN">
                            PIN: {pin}
                          </span>
                        )}
                        {unlocked && (
                          <span className="chip chip-teal" title="Unlocked on this device">
                            <Unlock size={11} /> Unlocked
                          </span>
                        )}
                        {!isSeason9Week1(event) && (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => void handleRegenerateCardPin(c.id, c.name)}
                              title={`Generate a new PIN for ${c.name}`}
                              aria-label={`Regenerate PIN for ${c.name}`}
                            >
                              <RefreshCw size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setScorerModal({ eventId: event.id, round: 'final', cardId: c.id })}
                            >
                              <KeyRound size={12} /> Open Scorecard
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <ScoreTable
                      rows={cardEntries}
                      allRows={final9Entries}
                      rankedById={rankedById}
                      playerById={playerById}
                      settings={settings}
                      mode="final"
                      disabledScores={isSeason9Week1(event)}
                      onContextMenu={handleContextMenu}
                      onScore={saveScore}
                      onToggleFinal={entry => {
                        if (isSeason9Week1(event)) return
                        void handleToggleFinal(entry)
                      }}
                      onDirty={markScoreDirty}
                    />
                  </div>
                )
              })}
              {(() => {
                const unassigned = final9Entries.filter(ent => !divFinal9CardPlayerIds.has(ent.player_id))
                if (unassigned.length === 0) return null
                return (
                  <div className="stack" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
                      <span style={{ fontWeight: 600, fontSize: 15 }}>Unassigned Players</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {unassigned.length} {unassigned.length === 1 ? 'player' : 'players'}
                      </span>
                    </div>
                    <ScoreTable
                      rows={unassigned}
                      allRows={final9Entries}
                      rankedById={rankedById}
                      playerById={playerById}
                      settings={settings}
                      mode="final"
                      disabledScores={isSeason9Week1(event)}
                      onContextMenu={handleContextMenu}
                      onScore={saveScore}
                      onToggleFinal={entry => {
                        if (isSeason9Week1(event)) return
                        void handleToggleFinal(entry)
                      }}
                      onDirty={markScoreDirty}
                    />
                  </div>
                )
              })()}
            </div>
          ) : (
            <ScoreTable
              rows={final9Entries}
              allRows={final9Entries}
              rankedById={rankedById}
              playerById={playerById}
              settings={settings}
              mode="final"
              disabledScores={isSeason9Week1(event)}
              onContextMenu={handleContextMenu}
              onScore={saveScore}
              onToggleFinal={entry => {
                if (isSeason9Week1(event)) return
                void handleToggleFinal(entry)
              }}
              onDirty={markScoreDirty}
            />
          )}
          {nonCutTagsPanel}
          {final9PayoutPrepPanel}
        </div>
      )}

      {!isAdmin && event.status !== 'complete' ? (
        <div className="section stack leaderboard-section">
          <div>
            <h2 className="display section-title">Tonight's Leaderboard</h2>
            <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Live scoring and cut standings organized by raw score, with live Thru progress.
            </p>
          </div>
          {!isProjector && !isWeek1Locked && (event.status === 'scoring' || event.status === 'final9') && publicScorerCards.length > 0 && (
            <div className="panel panel-pad row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="strong" style={{ fontSize: 14 }}>
                  Player Mobile Scorecard · {event.status === 'final9' ? 'Final 9 (New PINs)' : publicScorerCards.some(item => item.round === 'final') ? '18 Holes & Final 9' : '18 Holes'}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  Tap your group card and enter the 4-digit PIN from the director to score station by station.
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {publicScorerCards.map(({ card: c, round: r }) => {
                  const unlocked = isEventCardUnlocked(event.id, c.id)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`btn btn-sm ${unlocked ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setScorerModal({ eventId: event.id, round: r, cardId: c.id })}
                    >
                      {unlocked ? <Unlock size={12} /> : <Lock size={12} />}
                      {c.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="leaderboard-grid">
            {DIVS.map(d => {
              const dEntries = entries.filter(e => e.event_id === event.id && e.division === d)
              const savedCut = d === 'M' ? event.final_cut_men : event.final_cut_women
              const dEffectiveStatus: EventStatus = divInEarlyFinal9(d) ? 'final9' : event.status
              const board = tonightBoard(dEntries, settings, dEffectiveStatus, savedCut)
              const entryMap = new Map(dEntries.map(ent => [ent.id, ent]))
              return (
                <LeaderboardDivisionColumn
                  key={d}
                  d={d}
                  dEntries={dEntries}
                  board={board}
                  entryMap={entryMap}
                  playerById={playerById}
                  isProjector={isProjector}
                  eventStatus={dEffectiveStatus}
                  cardNumberByPlayer={cardLabelsForDiv(d, dEffectiveStatus)}
                />
              )
            })}
          </div>
        </div>
      ) : (event.status === 'results' || event.status === 'complete') && (
        <div className="section">
          <div className="section-head">
            <div>
              <h2 className="display section-title">
                {event.status === 'complete' ? 'Official Results & Standings' : 'Night Results & Payouts'}
              </h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Placements, prize checks, tag moves, and season points. Unfinished rows stay unplaced.
                {openingNight && ' High score on this first night sets the season record and pays $0.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const priorLedger = ledger.filter(r => r.event_id !== event.id)
                  const eventPostedLedger = ledger.filter(r => r.event_id === event.id)
                  const tagPlan = isOpeningTagNight(events, event.id) ? 'opening' : 'redistribute'
                  const buildDiv = (d: Division) => {
                    const divList = entries.filter(e => e.event_id === event.id && e.division === d)
                    const res = divisionResult({
                      division: d,
                      entries: divList,
                      payoutPlaces: (d === 'M' ? event.payouts_men : event.payouts_women) ?? [],
                      settings,
                      balances: balances(priorLedger, d),
                      barMatch: barOf(event, d),
                      priorRecord: priorRecords[d],
                      openingNight,
                      cohort: otherDivisionNights(d, event.id, entries, ledger),
                      tagPlan,
                      inTags,
                      bonusesFromPot: event.status !== 'complete',
                    })
                    const closed =
                      event.status === 'complete' ||
                      (d === 'M' ? Boolean(event.pp_closed_men) : Boolean(event.pp_closed_women))
                    return { division: d, result: res, isClosed: closed, postedLedger: eventPostedLedger }
                  }
                  const recapInput = {
                    event,
                    playerById,
                    divisions: [buildDiv('M'), buildDiv('W')],
                  }
                  setShareRecap({
                    text: formatPuttNightRecap(recapInput),
                    graphic: buildPuttNightGraphicData(recapInput),
                  })
                }}
              >
                <Share2 size={15} /> Share Results
              </button>
              {isAdmin && event.status !== 'complete' && !isWeek1Locked && !isDivisionClosed && (
                <>
                  <button
                    className="btn btn-primary"
                    disabled={isFinalizing || overPool || divisionDeficit > 0 || divDuplicateTags.length > 0}
                    onClick={() => void handleCloseDivision(division)}
                  >
                    <Lock size={16} /> {isFinalizing ? `Closing ${division === 'M' ? "Men's" : "Women's"}...` : `Close ${division === 'M' ? "Men's" : "Women's"} Division`}
                  </button>
                  {payoutProblem === 'over' && divisionDeficit <= 0 && divDuplicateTags.length === 0 && (
                    <button
                      type="button"
                      className="btn"
                      style={{ borderColor: 'var(--orange)', color: 'var(--orange)' }}
                      disabled={isFinalizing}
                      onClick={() => void handleCloseDivision(division, { overrideOverPool: true })}
                    >
                      Override & Close (Adjust Pots)
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {shareRecap != null && (
            <ShareRecapDialog
              title={eventLabel}
              initialText={shareRecap.text}
              graphicData={shareRecap.graphic}
              onClose={() => setShareRecap(null)}
            />
          )}

          {(() => {
            const totalCounts = new Map<number, number>()
            for (const row of result.ranked) {
              if (row.place > 0 && row.totals.total != null) {
                totalCounts.set(row.totals.total, (totalCounts.get(row.totals.total) ?? 0) + 1)
              }
            }
            const tiedFinalTotals = new Set<number>()
            for (const [tot, count] of totalCounts) {
              if (count >= 2) tiedFinalTotals.add(tot)
            }
            const showPlayoffCol =
              isAdmin &&
              event.status === 'results' &&
              !isWeek1Locked &&
              settings.ties.placement === 'playoff' &&
              tiedFinalTotals.size > 0
            const showResultAwardsCol = isAdmin && event.status !== 'complete' && !isWeek1Locked
            const previewBonusByEntry = bonusPayoutsByEntry(result.bonuses)
            const postedBonusByPlayer = new Map<string, number>()
            if (isDivisionClosed) {
              for (const row of ledger) {
                if (row.event_id === event.id && row.division === division && row.kind === 'bonus_payout' && row.player_id) {
                  postedBonusByPlayer.set(
                    row.player_id,
                    cents((postedBonusByPlayer.get(row.player_id) ?? 0) + Math.abs(Number(row.amount || 0))),
                  )
                }
              }
            }
            const entryById = new Map(divEntries.map(e => [e.id, e]))

            return (
          <>
          {isAdmin && !isDivisionClosed && !isWeek1Locked && divDuplicateTags.length > 0 && (
            <div
              className="panel panel-pad stack"
              style={{
                gap: 10,
                marginBottom: 16,
                borderColor: 'var(--danger)',
                background: 'rgba(239, 68, 68, 0.1)',
              }}
            >
              <div>
                <div className="strong" style={{ fontSize: 14, color: 'var(--danger)' }}>
                  Duplicate Tag In Detected — Fix Before Closing
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Multiple players share the same Tag In number tonight. Update the duplicate below so no tag gets assigned twice.
                </div>
              </div>
              {divDuplicateTags.map(dup => (
                <div key={dup.tag} className="stack" style={{ gap: 6 }}>
                  <div className="strong" style={{ fontSize: 12 }}>Tag #{dup.tag} is on {dup.entries.length} players:</div>
                  <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                    {dup.entries.map(ent => {
                      const p = playerById.get(ent.player_id)
                      const heldTag = tags.find(t => t.player_id === ent.player_id)?.tag_number ?? null
                      return (
                        <div key={ent.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
                          <span className="strong" style={{ fontSize: 13 }}>{p?.name ?? 'Player'}</span>
                          <TagInCell
                            entry={ent}
                            name={p?.name ?? 'Player'}
                            inTags={p?.in_tags === true}
                            heldTag={heldTag}
                            disabled={false}
                            siblings={nightEntries}
                            playerById={playerById}
                            onCommit={tag => patchEntry(ent.id, { tag_in: tag })}
                            onResolveConflict={(otherEntry, mode, desiredTag) => {
                              const otherNext = mode === 'swap' ? ent.tag_in : null
                              void patchEntry(otherEntry.id, { tag_in: otherNext })
                              void patchEntry(ent.id, { tag_in: desiredTag })
                            }}
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {result.bonuses.length > 0 && (
            <div
              className="panel panel-pad stack"
              style={{
                gap: 6,
                marginBottom: 16,
                borderColor: 'var(--orange)',
                background: 'rgba(232, 111, 44, 0.09)',
              }}
            >
              <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Trophy size={16} style={{ color: 'var(--orange)', flex: 'none' }} />
                <span className="strong" style={{ fontSize: 14, color: 'var(--orange)' }}>
                  Bonus Payouts Active ({division === 'M' ? "Men's" : "Women's"})
                </span>
                <span className="muted" style={{ fontSize: 12 }}>
                  Fixed $10 bonus (split if tied), pulled from Backup Pot first then Perfect Round — place pool stays full.
                </span>
              </div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                {result.bonuses.map(b => {
                  const winners = b.entryIds
                    .map(eid => {
                      const ent = entryById.get(eid)
                      return ent ? (playerById.get(ent.player_id)?.name ?? 'Unknown') : null
                    })
                    .filter((n): n is string => Boolean(n))
                  const setsBar = b.type === 'high_score' && openingNight
                  return (
                    <span key={b.type} className="chip chip-orange" style={{ fontSize: 12 }}>
                      {AWARD_LABEL[b.type]}: {winners.join(', ')}
                      {setsBar ? ' (Sets record · $0)' : ` · ${money(b.each)}${b.entryIds.length > 1 ? ' ea' : ''}`}
                    </span>
                  )
                })}
              </div>
            </div>
          )}
          <div className="grid-2">
            <div className="panel">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 45 }}>Plc</th>
                      <th>Player</th>
                      <th className="c">18 Thru</th>
                      <th className="c">Final 9</th>
                      <th className="c bl" style={{ width: 70 }}>Total</th>
                      <th className="r bl" style={{ width: 105 }}>Payout</th>
                      <th className="c bl" style={{ width: 60 }}>Points</th>
                      <th className="c bl" style={{ width: 95 }}>Tag In → Out</th>
                      {showPlayoffCol && <th className="r bl" style={{ width: 108 }}>Playoff</th>}
                      {showResultAwardsCol && <th className="c bl" style={{ width: 96 }}>Awards</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {result.ranked.map(r => {
                      const ent = r.entry
                      const p = playerById.get(ent.player_id)
                      const t = r.totals
                      const placeAmt = isDivisionClosed ? Number(ent.payout || 0) : (result.payouts.get(ent.id) ?? 0)
                      const bonusAmt = isDivisionClosed
                        ? (postedBonusByPlayer.get(ent.player_id) ?? 0)
                        : (previewBonusByEntry.get(ent.id) ?? 0)
                      const totalCash = cents(placeAmt + bonusAmt)
                      const pts = isDivisionClosed ? Number(ent.points || 0) : (result.points.get(ent.id) ?? 0)
                      const tagOut = isDivisionClosed ? ent.tag_out : result.tagsOut.get(ent.id)
                      const displayPlace = isDivisionClosed ? (ent.place ?? 0) : r.place
                      const isPlayoffEligible = t.total != null && tiedFinalTotals.has(t.total)
                      return (
                        <tr key={ent.id} className={displayPlace === 1 ? 'leader' : ''} onContextMenu={e => handleContextMenu(e, ent)}>
                          <td className="place">{displayPlace > 0 ? ordinal(displayPlace) : '—'}</td>
                          <td className="strong">
                            {p?.name}
                            {ent.awards?.length > 0 && (
                              <span className="chips">
                                {ent.awards.map(a => <span key={a} className="chip chip-teal">{AWARD_SHORT[a]}</span>)}
                              </span>
                            )}
                          </td>
                          <td className="c">{t.t18 ?? '—'}</td>
                          <td className="c">{ent.made_final ? t.f ?? '—' : '—'}</td>
                          <td className="c bl big">{t.total ?? '—'}</td>
                          <td className="r bl num strong" style={{ color: totalCash > 0 ? 'var(--teal)' : 'var(--text-3)' }}>
                            {totalCash > 0 ? (
                              <div>
                                <div>{money(totalCash)}</div>
                                {bonusAmt > 0 && (
                                  <div className="muted" style={{ fontSize: 10, fontWeight: 500, lineHeight: 1.2 }}>
                                    {placeAmt > 0
                                      ? `${money(placeAmt)} + ${money(bonusAmt)} bonus`
                                      : `${money(bonusAmt)} bonus`}
                                  </div>
                                )}
                              </div>
                            ) : '—'}
                          </td>
                          <td className="c bl num" style={{ color: pts > 0 ? 'var(--orange)' : 'var(--text-3)' }}>
                            {pts > 0 ? `+${pts}` : '—'}
                          </td>
                          <td className="c bl faint">
                            {tagOut == null
                              ? (p?.in_tags && ent.tag_in == null && tags.some(t => t.player_id === ent.player_id) ? 'Out of play' : 'No tag')
                              : ent.tag_in != null
                                ? <span>#{ent.tag_in} → <strong style={{ color: 'var(--text)' }}>#{tagOut}</strong></span>
                                : <strong style={{ color: 'var(--text)' }}>#{tagOut}</strong>}
                          </td>
                          {showPlayoffCol && (
                            <td className="r bl">
                              {isPlayoffEligible ? (
                                <select
                                  className="select select-sm"
                                  style={{ minWidth: 112, height: 28, fontSize: 11 }}
                                  aria-label={`Playoff finish for ${p?.name ?? 'player'}`}
                                  value={ent.tiebreak ?? ''}
                                  onChange={e => {
                                    const val = e.target.value ? Number(e.target.value) : null
                                    void patchEntry(ent.id, { tiebreak: val })
                                  }}
                                >
                                  <option value="">Unset</option>
                                  <option value="1">Playoff #1</option>
                                  <option value="2">Playoff #2</option>
                                  <option value="3">Playoff #3</option>
                                  <option value="4">Playoff #4</option>
                                </select>
                              ) : (
                                <span className="faint">—</span>
                              )}
                            </td>
                          )}
                          {showResultAwardsCol && (
                            <td className="c bl">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ fontSize: 11 }}
                                onClick={e => handleContextMenu(e, ent)}
                              >
                                <Sparkles size={12} /> Awards
                              </button>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {(() => {
              const postedPrEntry = cents(
                ledger
                  .filter(
                    r =>
                      r.event_id === event.id &&
                      r.division === division &&
                      (r.fund === 'perfect_round' || r.fund === 'backup') &&
                      (r.kind === 'entry' || (r.kind === 'overflow' && r.note !== PLACE_REMAINDER_BACKUP_NOTE)),
                  )
                  .reduce((sum, r) => sum + Number(r.amount), 0),
              )
              const prEntryShare =
                isDivisionClosed && postedPrEntry > 0
                  ? postedPrEntry
                  : cents(counts[division] * settings.perfectRoundShare)
              const fixedBonusTotal = cents(
                result.bonuses
                  .filter(b => b.type !== 'perfect_round')
                  .reduce((sum, b) => sum + b.amounts.reduce((s, v) => s + v, 0), 0),
              )
              return (
            <div className="panel panel-pad stack">
              <div className="eyebrow">Payout Pool & Allocation</div>
              <dl className="kv"><dt>Entry share (purse)</dt><dd>{counts[division]} × {money(settings.entryFee - settings.perfectRoundShare)}</dd></dl>
              <dl className="kv"><dt>Bar match</dt><dd>+{money(barAmount)}</dd></dl>
              {bonusCost > 0 ? (
                <dl className="kv"><dt>Bonuses awarded</dt><dd>−{money(bonusCost)}</dd></dl>
              ) : (
                <dl className="kv">
                  <dt>Fixed bonuses (Backup / PR pot)</dt>
                  <dd style={{ color: fixedBonusTotal > 0 ? 'var(--orange)' : 'var(--text)' }}>{money(fixedBonusTotal)}</dd>
                </dl>
              )}
              <dl className="kv"><dt>Available pool</dt><dd style={{ color: 'var(--teal)' }}>{money(pool)}</dd></dl>
              <dl className="kv"><dt>Allocated</dt><dd>{money(allocated)}</dd></dl>
              <dl className="kv"><dt>Remainder to Perfect Round</dt><dd>+{money(toPerfectRound)}</dd></dl>
              {toBackup > 0 && (
                <dl className="kv"><dt>Remainder to Backup</dt><dd>+{money(toBackup)} over the cap</dd></dl>
              )}
              <dl className="kv">
                <dt>Left in the purse</dt>
                <dd style={{ color: purseLeft < -0.001 ? 'var(--danger)' : 'var(--text)' }}>{money(purseLeft)}</dd>
              </dl>
              <dl className="kv" style={{ borderTop: '1px solid var(--line-strong)', paddingTop: 10, marginTop: 2 }}>
                <dt>Perfect Round entries ({counts[division]} × {money(settings.perfectRoundShare)})</dt>
                <dd style={{ color: 'var(--orange)' }}>+{money(prEntryShare)}</dd>
              </dl>

              {isAdmin && canEditPayouts && renderPayoutControls(true)}

              <DivisionCloseoutPanel
                closed={isDivisionClosed}
                sharedPosted={isSharedPosted}
                correctionPending={activeCorrectionDraft != null}
                deficit={divisionDeficit}
                division={division}
                heldReserve={closeState.heldReserve[division]}
                releasedReserve={closeState.released[division]}
                previewText={closePreviews[divReopenKey] ?? null}
                canClose={isAdmin && !isWeek1Locked && !isDivisionClosed && !overPool && divDuplicateTags.length === 0}
                isClosing={isFinalizing}
                canCorrect={isAdmin && !isWeek1Locked && isDivisionClosed && latestPostedCheck.latest}
                onCloseDivision={isAdmin ? () => void handleCloseDivision(division) : undefined}
                onStartCorrection={isAdmin ? () => startCorrectionDraft(true) : undefined}
              />

              {isAdmin && activeCorrectionDraft && (
                <CorrectionDraftPanel
                  division={division}
                  bookedCash={activeCorrectionDraft.bookedCash}
                  targetCash={activeCorrectionDraft.targetCash}
                  cashDue={activeCorrectionDraft.cashDue}
                  handled={activeCorrectionDraft.handled}
                  acknowledged={activeCorrectionDraft.acknowledged}
                  confirmation={activeCorrectionDraft.confirmation}
                  reopenDivision={activeCorrectionDraft.reopenDivision}
                  error={correctionError}
                  onTargetCashChange={val => startCorrectionDraft(activeCorrectionDraft.reopenDivision, val)}
                  onHandledChange={val => setCorrectionDrafts(prev => ({
                    ...prev,
                    [divReopenKey]: prev[divReopenKey] ? { ...prev[divReopenKey]!, handled: val } : null,
                  }))}
                  onConfirmSettlement={(ack, sentence) => setCorrectionDrafts(prev => ({
                    ...prev,
                    [divReopenKey]: prev[divReopenKey]
                      ? { ...prev[divReopenKey]!, acknowledged: ack, confirmation: sentence }
                      : null,
                  }))}
                  onReopenChange={reopen => setCorrectionDrafts(prev => ({
                    ...prev,
                    [divReopenKey]: prev[divReopenKey] ? { ...prev[divReopenKey]!, reopenDivision: reopen } : null,
                  }))}
                  onApply={() => void handleApplyCorrection()}
                  onCancel={() => {
                    setCorrectionError(null)
                    setCorrectionDrafts(prev => ({ ...prev, [divReopenKey]: null }))
                  }}
                />
              )}

              <div style={{ marginTop: 14 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Tonight's Bonus Winners</div>
                {result.bonuses.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12 }}>No bonus awards assigned tonight.</p>
                ) : result.bonuses.map(b => {
                  // A posted night shows what the ledger actually paid, not today's pot.
                  // Reopening previews the next finalize. Perfect Round stays on the posted pot.
                  const recorded = recordedPayout(b.type)
                  const showRecorded = event.status === 'complete' && nightPosted && recorded > 0
                  const each = b.type === 'perfect_round'
                    ? nightPosted
                      ? cents((recordedPerfectRound || curBalances.perfect_round) / Math.max(1, b.entryIds.length))
                      : b.each
                    : showRecorded
                      ? cents(recorded / Math.max(1, b.entryIds.length))
                      : b.each
                  const splitCount = b.splitAmong ?? b.entryIds.length
                  const setsBar = b.type === 'high_score' && openingNight && !(nightPosted && recorded > 0)
                  const detail = setsBar
                    ? `Sets the bar${b.entryIds.length > 1 ? ` (${b.entryIds.length} tied)` : ''}`
                    : `${money(each)}${b.type === 'perfect_round' ? ' from PR pot' : ' from pot'}${splitCount > 1 ? ` (${splitCount} split)` : ''}`
                  const winnerNames = b.entryIds
                    .map(eid => {
                      const ent = entryById.get(eid)
                      return ent ? (playerById.get(ent.player_id)?.name ?? 'Unknown') : null
                    })
                    .filter((n): n is string => Boolean(n))
                  return (
                  <dl key={b.type} className="kv">
                    <dt>
                      {AWARD_LABEL[b.type]}
                      {winnerNames.length > 0 && (
                        <span className="muted" style={{ display: 'block', fontSize: 11, fontWeight: 400 }}>
                          {winnerNames.join(', ')}
                        </span>
                      )}
                    </dt>
                    <dd style={{ color: 'var(--orange)' }}>{detail}</dd>
                  </dl>
                  )
                })}
              </div>
            </div>
              )
            })()}
          </div>
          </>
          )
          })()}
        </div>
      )}

      {contextMenu && (
        <Menu x={contextMenu.x} y={contextMenu.y} onClose={() => setContextMenu(null)}>
          <div className="menu-label eyebrow">Award Bonuses: {playerById.get(contextMenu.entry.player_id)?.name}</div>
          {playerById.get(contextMenu.entry.player_id)?.in_tags !== true && (
            <div className="menu-note muted" style={{ fontSize: 11, padding: '4px 10px' }}>
              Not in tags. Bonuses still count; no tag is assigned.
            </div>
          )}
          {openingNight && (
            <div className="note">First night sets the high-score record and pays $0.</div>
          )}
          {AWARDS.map(a => {
            const has = contextMenu.entry.awards?.includes(a)
            return (
              <button key={a} className={has ? 'on' : ''} onClick={() => toggleAward(a)}>
                <span className="check">{has ? <Check size={14} /> : null}</span>
                <span>{AWARD_LABEL[a]}</span>
                <span className="hint">
                  {a === 'perfect_round' ? money(perfectRoundShown)
                    : a === 'high_score' ? (openingNight ? 'Sets the bar' : money(settings.bonus.highScore))
                    : a === 'perfect5' ? money(settings.bonus.perfect5)
                    : money(settings.bonus.perfect4)}
                </span>
              </button>
            )
          })}
        </Menu>
      )}

      {addPlayerOpen && (() => {
        const cleanQuery = normalizeName(searchName).toLowerCase()
        const matchingActive = players
          .filter(p => p.active && p.name.toLowerCase().includes(cleanQuery))
          .sort((a, b) => {
            const aIn = nightEntries.some(e => e.player_id === a.id) ? 1 : 0
            const bIn = nightEntries.some(e => e.player_id === b.id) ? 1 : 0
            if (aIn !== bIn) return aIn - bIn
            return a.name.localeCompare(b.name)
          })
        const exactMatch = cleanQuery
          ? matchingActive.find(p => normalizeName(p.name).toLowerCase() === cleanQuery)
          : undefined
        const uncheckedMatches = matchingActive.filter(p => !nightEntries.some(e => e.player_id === p.id))
        const isDuplicateRoster = Boolean(cleanQuery) && duplicateName(searchName, players)
        const closeCheckinModal = () => {
          setAddPlayerOpen(false)
          setCreateError('')
          setLastCheckedIn('')
          setBuyingTag(current => buyingTagAfter(current, 'cancel'))
        }
        return (
          <Dialog
            title="Check In Player"
            onClose={closeCheckinModal}
            footer={
              <button type="button" className="btn" onClick={closeCheckinModal}>
                Done ({counts.M + counts.W} checked in)
              </button>
            }
          >
            <div className="stack">
              {lastCheckedIn && (
                <div className="notice" style={{ padding: '8px 12px', borderColor: 'var(--teal)' }}>
                  <Check size={15} color="var(--teal)" />
                  <span>{lastCheckedIn}</span>
                </div>
              )}

              <label className="field">
                <span>Search Roster (Men&apos;s &amp; Women&apos;s)</span>
                <input
                  ref={searchInputRef}
                  className="input"
                  type="text"
                  placeholder="Type player name..."
                  autoFocus
                  value={searchName}
                  onChange={e => {
                    const next = e.target.value
                    setSearchName(next)
                    setCreateError('')
                    if (!normalizeName(next)) setBuyingTag(current => buyingTagAfter(current, 'next-player'))
                  }}
                  onKeyDown={e => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    if (exactMatch && !nightEntries.some(ent => ent.player_id === exactMatch.id)) {
                      void handleCheckinPlayer(exactMatch.id, exactMatch.division)
                    } else if (cleanQuery && uncheckedMatches.length === 1) {
                      void handleCheckinPlayer(uncheckedMatches[0].id, uncheckedMatches[0].division)
                    } else if (cleanQuery && !isDuplicateRoster) {
                      void handleCreateAndCheckin(searchName, newPlayerDiv)
                    }
                  }}
                />
              </label>

              <div style={{ maxHeight: 240, overflowY: 'auto' }} className="stack">
                {matchingActive.map(p => {
                  const already = nightEntries.some(e => e.player_id === p.id)
                  const heldTag = tags.find(t => t.player_id === p.id)?.tag_number
                  return (
                    <div key={p.id} className="row" style={{ gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        disabled={already}
                        className="btn btn-ghost"
                        style={{ flex: 1, justifyContent: 'space-between', minWidth: 0 }}
                        onClick={() => void handleCheckinPlayer(p.id, p.division)}
                      >
                        <span className="row" style={{ gap: 8, minWidth: 0 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                          <span className={`chip ${p.division === 'M' ? 'chip-orange' : 'chip-teal'}`}>
                            {p.division === 'M' ? "Men's" : "Women's"}
                          </span>
                          {heldTag != null && (
                            <span className="faint num" style={{ fontSize: 11 }}>#{heldTag}</span>
                          )}
                        </span>
                        <span className="faint">{already ? 'Already in' : 'Add →'}</span>
                      </button>
                      {!already && p.in_tags && heldTag != null && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ flexShrink: 0, fontSize: 11, whiteSpace: 'nowrap' }}
                          title={`Check in without tag #${heldTag} (forgot tag — keeps tag, not in play tonight)`}
                          onClick={() => void handleCheckinPlayer(p.id, p.division, undefined, { forgotTag: true })}
                        >
                          Forgot tag
                        </button>
                      )}
                    </div>
                  )
                })}
                {matchingActive.length === 0 && !cleanQuery && (
                  <div className="muted" style={{ fontSize: 12, textAlign: 'center', padding: '12px 0' }}>
                    No active players on roster yet. Type a name to add a new player.
                  </div>
                )}
              </div>

              {createError && <small className="field-error">{createError}</small>}

              {cleanQuery && !isDuplicateRoster && (
                <div
                  className="stack"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--r)',
                    background: 'var(--surface-2)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <div className="field">
                    <span>New Player Division</span>
                    <DivisionSeg value={newPlayerDiv} onChange={setNewPlayerDiv} />
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                    <div>
                      <span style={{ fontSize: 13, fontWeight: 500 }}>Buying a tag</span>
                      <div className="muted" style={{ fontSize: 11 }}>Bought a tag this season</div>
                    </div>
                    <Toggle on={buyingTag} onChange={setBuyingTag} label="Buying a tag" />
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => void handleCreateAndCheckin(searchName, newPlayerDiv)}
                  >
                    <Plus size={14} /> Create &amp; Check In &ldquo;{normalizeName(searchName)}&rdquo; ({newPlayerDiv === 'M' ? "Men's" : "Women's"})
                  </button>
                </div>
              )}

              {cleanQuery && isDuplicateRoster && !exactMatch && (
                <small className="field-error">That name is already on the roster (inactive).</small>
              )}
            </div>
          </Dialog>
        )
      })()}

      {makeCardsOpen && (
        <Dialog title="Make Playing Cards" onClose={() => setMakeCardsOpen(false)}>
          <div className="stack" style={{ gap: 16 }}>
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Split tonight's checked-in players into playing groups. Men's and Women's divisions are always grouped separately.
            </p>

            <div className="stack" style={{ gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                <label className="field">
                  <span>Men's card size ({counts.M})</span>
                  <input
                    className="input"
                    type="number"
                    min={2}
                    max={12}
                    aria-label="Men's card size"
                    value={cardSizeMenInput}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10)
                      if (!Number.isNaN(val) && val >= 1) {
                        setCardSizeMenInput(val)
                      }
                    }}
                  />
                </label>
                <label className="field">
                  <span>Women's card size ({counts.W})</span>
                  <input
                    className="input"
                    type="number"
                    min={2}
                    max={12}
                    aria-label="Women's card size"
                    value={cardSizeWomenInput}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10)
                      if (!Number.isNaN(val) && val >= 1) {
                        setCardSizeWomenInput(val)
                      }
                    }}
                  />
                </label>
              </div>
              <span className="muted" style={{ fontSize: 11 }}>
                Recommended: 4. When player counts don't divide evenly, group sizes differ by at most 1 (e.g. 14 players = 4, 4, 3, 3).
              </span>
            </div>

            <div className="field" role="radiogroup" aria-label="Sort order within division">
              <span>Sort order within division</span>
              <div className="stack" style={{ gap: 8, marginTop: 4 }}>
                <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="cardSort"
                    value="checkin"
                    checked={cardSortInput === 'checkin'}
                    onChange={() => setCardSortInput('checkin')}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>Check-in order</div>
                    <div className="muted" style={{ fontSize: 11 }}>Players are placed on cards in the order they checked in tonight.</div>
                  </div>
                </label>

                <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="cardSort"
                    value="standings"
                    checked={cardSortInput === 'standings'}
                    onChange={() => setCardSortInput('standings')}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>Standings (Skill-based)</div>
                    <div className="muted" style={{ fontSize: 11 }}>Ranked by season standings so players with similar skill play together.</div>
                  </div>
                </label>

                <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="cardSort"
                    value="random"
                    checked={cardSortInput === 'random'}
                    onChange={() => setCardSortInput('random')}
                  />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>Random</div>
                    <div className="muted" style={{ fontSize: 11 }}>Shuffled randomly across cards. You can re-shuffle anytime.</div>
                  </div>
                </label>
              </div>
            </div>

            {cardSortInput === 'random' && divCards.length > 0 && (
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface-1)', padding: '8px 12px', borderRadius: 6 }}>
                <span style={{ fontSize: 12 }}>Shuffle {division === 'M' ? "Men's" : "Women's"} cards now?</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleShuffleDivision}
                >
                  <Shuffle size={13} style={{ marginRight: 4 }} /> Shuffle {division === 'M' ? "Men" : "Women"}
                </button>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
              {divCards.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-danger btn-sm"
                  onClick={handleClearCards}
                >
                  Clear Cards
                </button>
              ) : <div />}
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setMakeCardsOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={nightEntries.length === 0 || isSeason9Week1(event)}
                  onClick={() => handleGenerateCards(cardSizeMenInput, cardSizeWomenInput, cardSortInput)}
                >
                  {divCards.length > 0 ? 'Regenerate Cards' : 'Generate Cards'}
                </button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {activeScorerModal && activeCardsForModal.length > 0 && (
        <PuttNightCardScorer
          event={event}
          round={activeScorerModal.round}
          cards={activeCardsForModal}
          initialCardId={activeScorerModal.cardId}
          entries={nightEntries}
          playerById={playerById}
          isAdmin={isAdmin}
          isLocked={isWeek1Locked}
          isCardUnlocked={isEventCardUnlocked}
          unlockCardWithPin={unlockEventCardWithPin}
          onSubmitStationScores={submitEventCardStationScores}
          onClose={() => setScorerModal(null)}
        />
      )}
    </Frame>
  )
}

function StartEventDialog({ name, date, onName, onDate, onClose, onCreate }: {
  name: string
  date: string
  onName: (v: string) => void
  onDate: (v: string) => void
  onClose: () => void
  onCreate: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Dialog title="Start New Event" onClose={onClose}>
      <div className="stack">
        <label className="field">
          <span>Event name (optional)</span>
          <input className="input" type="text" placeholder="e.g. Week 4" value={name} onChange={e => onName(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Date</span>
          <input className="input" type="date" value={date} onChange={e => onDate(e.target.value)} />
        </label>
        {error && <small className="field-error">{error}</small>}
        <button className="btn btn-primary btn-block" disabled={busy || !date} onClick={async () => {
          setBusy(true)
          setError('')
          try { await onCreate() } catch (err) { setError(messageOf(err)) } finally { setBusy(false) }
        }}>
          {busy ? 'Starting…' : 'Start check-in'}
        </button>
      </div>
    </Dialog>
  )
}

function TagInCell({ entry, name, siblings, playerById, inTags, heldTag, disabled, onCommit, onResolveConflict }: {
  entry: Entry
  name: string
  siblings: Entry[]
  playerById: Map<string, Player>
  inTags: boolean
  heldTag?: number | null
  disabled?: boolean
  onCommit: (tag: number | null) => void
  onResolveConflict: (otherEntry: Entry, mode: 'swap' | 'move', desiredTag: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{ tag: number; other: Entry } | null>(null)
  const shown = draft ?? (entry.tag_in ?? '')
  if (!inTags || disabled) {
    return (
      <input
        className="score"
        style={{ width: inTags ? 60 : 72 }}
        disabled
        readOnly
        aria-label={`Tag in for ${name}`}
        value={!inTags ? 'No tag' : (entry.tag_in ? `#${entry.tag_in}` : 'Out')}
      />
    )
  }
  const findConflict = (tag: number) =>
    siblings.find(e => e.id !== entry.id && e.division === entry.division && e.tag_in === tag) ?? null

  return (
    <div>
      <div className="row" style={{ gap: 4, justifyContent: 'center', alignItems: 'center' }}>
        <input
          className="score"
          style={{ width: 54 }}
          inputMode="numeric"
          aria-label={`Tag in for ${name}`}
          placeholder={heldTag != null ? 'Out' : 'None'}
          value={shown}
          onFocus={() => { setDraft(entry.tag_in == null ? '' : String(entry.tag_in)); setError(null); setConflict(null) }}
          onChange={e => { setError(null); setConflict(null); setDraft(e.target.value) }}
          onBlur={() => {
            const raw = draft ?? ''
            setDraft(null)
            const parsed = parseTag(raw)
            if (!parsed.ok) { setError(parsed.error); return }
            if (parsed.value != null && tagTakenTonight(parsed.value, siblings, entry.id, entry.division)) {
              const other = findConflict(parsed.value)
              if (other) {
                setConflict({ tag: parsed.value, other })
                setError(null)
              } else {
                setError(`Tag #${parsed.value} is already used in this division.`)
              }
              return
            }
            setError(null)
            setConflict(null)
            if (parsed.value !== entry.tag_in) onCommit(parsed.value)
          }}
        />
        {entry.tag_in != null ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '0 6px', height: 24, fontSize: 11 }}
            title={`Take tag #${entry.tag_in} out of play tonight (forgot / lost)`}
            onClick={() => { setDraft(null); setError(null); setConflict(null); onCommit(null) }}
          >
            Out
          </button>
        ) : heldTag != null ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '0 6px', height: 24, fontSize: 11 }}
            title={`Put tag #${heldTag} back in play tonight`}
            onClick={() => {
              if (tagTakenTonight(heldTag, siblings, entry.id, entry.division)) {
                const other = findConflict(heldTag)
                if (other) {
                  setConflict({ tag: heldTag, other })
                  setError(null)
                } else {
                  setError(`Tag #${heldTag} is already used in this division.`)
                }
                return
              }
              setDraft(null)
              setError(null)
              setConflict(null)
              onCommit(heldTag)
            }}
          >
            +#{heldTag}
          </button>
        ) : null}
      </div>
      {conflict && (
        <div className="stack" style={{ gap: 4, marginTop: 4, alignItems: 'center' }}>
          <small className="field-error" style={{ textAlign: 'center' }}>
            #{conflict.tag} is on {playerById.get(conflict.other.player_id)?.name ?? 'another player'}
          </small>
          <div className="row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'wrap' }}>
            {entry.tag_in != null && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ height: 22, padding: '0 6px', fontSize: 11, borderColor: 'var(--orange)', color: 'var(--orange)' }}
                onClick={() => {
                  const c = conflict
                  setConflict(null)
                  onResolveConflict(c.other, 'swap', c.tag)
                }}
              >
                Swap (#{entry.tag_in} ↔ #{conflict.tag})
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ height: 22, padding: '0 6px', fontSize: 11 }}
              onClick={() => {
                const c = conflict
                setConflict(null)
                onResolveConflict(c.other, 'move', c.tag)
              }}
            >
              Move #{conflict.tag} here
            </button>
          </div>
        </div>
      )}
      {error && <small className="field-error">{error}</small>}
    </div>
  )
}

function RefreshScores({ blocked, status, onRefresh }: {
  blocked: () => boolean
  status: string | null
  onRefresh: () => Promise<void>
}) {
  const hold = blocked()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-disabled={hold}
        onMouseDown={e => { if (blocked()) e.preventDefault() }}
        onClick={() => { void onRefresh() }}
      >
        Refresh scores
      </button>
      {status && <span className="muted" role="status" style={{ fontSize: 12, maxWidth: 220, textAlign: 'right' }}>{status}</span>}
    </div>
  )
}

function ScoreTable({ rows, allRows, rankedById, playerById, settings, mode, disabledScores, onContextMenu, onScore, onToggleFinal, onDirty }: {
  rows: Entry[]
  allRows?: Entry[]
  rankedById: Map<string, Ranked>
  playerById: Map<string, Player>
  settings: ReturnType<typeof useData>['settings']
  mode: '18' | 'final'
  disabledScores?: boolean
  onContextMenu: (e: MouseEvent, entry: Entry) => void
  onScore: (id: string, patch: Partial<Entry>) => Promise<boolean>
  onToggleFinal?: (entry: Entry) => void
  onDirty: (id: string, field: 'front' | 'back' | 'final', dirty: boolean) => void
}) {
  const placeRows = allRows ?? rows
  const eighteenPlace = mode === '18'
    ? new Map(eighteenGridRows(placeRows, settings).map(row => [row.id, row.place]))
    : null
  return (
    <div className="panel">
      {disabledScores && (
        <div className="note" style={{ margin: '12px 16px' }}>
          Week 1 scores stay as played.
        </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            {mode === '18' ? (
              <>
                <tr>
                  <th style={{ width: 45 }}>Plc</th>
                  <th>Player</th>
                  <th className="c">Tag</th>
                  <th className="c bl" style={{ width: 85 }}>Front 9</th>
                  <th className="c bl" style={{ width: 85 }}>Back 9</th>
                  <th className="c bl" style={{ width: 85 }}>18 Total</th>
                  <th className="c bl" style={{ width: 140 }}>Awards</th>
                </tr>
                <tr>
                  <th></th><th></th><th></th>
                  <th className="c bl" title="Front 9, 50 points maximum">/ 50</th>
                  <th className="c bl" title="Back 9, 50 points maximum">/ 50</th>
                  <th className="c bl" title="18 holes, 100 points maximum">/ 100</th>
                  <th className="c bl">Tap / Click</th>
                </tr>
              </>
            ) : (
              <>
                <tr>
                  <th style={{ width: 45 }}>Plc</th>
                  <th>Player</th>
                  <th className="c">Status</th>
                  <th className="c bl" style={{ width: 70 }}>18 Total</th>
                  <th className="c bl" style={{ width: 90 }} title="Final 9, 50 points maximum">Final 9 (/ 50)</th>
                  <th className="c bl" style={{ width: 90 }}>27 Total</th>
                  <th className="c bl" style={{ width: 96 }}>Awards</th>
                </tr>
                <tr>
                  <th></th><th></th><th></th>
                  <th className="c bl" title="18 holes, 100 points maximum">/ 100</th>
                  <th className="c bl" title="Final 9, 50 points maximum">/ 50</th>
                  <th className="c bl" title="18 holes plus Final 9, 150 points maximum">/ 150</th>
                  <th className="c bl">Tap</th>
                </tr>
              </>
            )}
          </thead>
          <tbody>
            {rows.map(ent => {
              const ranked = rankedById.get(ent.id)
              const t = ranked?.totals ?? totals(ent)
              const from18 = eighteenPlace?.get(ent.id) ?? 0
              const place = mode === '18'
                ? (from18 > 0 ? from18 : null)
                : (ranked && ranked.place > 0 ? ranked.place : null)
              const p = playerById.get(ent.player_id)
              if (mode === '18') {
                const progress = stationProgressLabel(ent.station_scores, 'scoring', ent.made_final)
                return (
                  <tr key={ent.id} onContextMenu={e => onContextMenu(e, ent)} className={place === 1 ? 'leader' : ''}>
                    <td className="place">{place ?? '—'}</td>
                    <td className="strong">
                      {p?.name}
                      {progress && (
                        <span className="chip" style={{ marginLeft: 6, fontSize: 10 }} title="Stations scored">{progress}</span>
                      )}
                      {ent.awards?.length > 0 && (
                        <span className="chips">{ent.awards.map(a => <span key={a} className="chip chip-teal">{AWARD_SHORT[a]}</span>)}</span>
                      )}
                    </td>
                    <td className="c faint">{p?.in_tags && ent.tag_in ? `#${ent.tag_in}` : 'No tag'}</td>
                    <td className="c bl">
                      <ScoreInput
                        value={displayedFront(ent)}
                        max={MAX_NINE}
                        disabled={disabledScores}
                        onDirty={dirty => onDirty(ent.id, 'front', dirty)}
                        onCommit={n => onScore(ent.id, computeNineCommit(ent, 'front', n))}
                      />
                    </td>
                    <td className="c bl">
                      <ScoreInput
                        value={displayedBack(ent)}
                        max={MAX_NINE}
                        disabled={disabledScores}
                        onDirty={dirty => onDirty(ent.id, 'back', dirty)}
                        onCommit={n => onScore(ent.id, computeNineCommit(ent, 'back', n))}
                      />
                    </td>
                    <td className="c bl strong">{t.t18 != null ? t.t18 : ''}</td>
                    <td className="c bl">
                      <button className="btn btn-ghost btn-sm" style={{ fontSize: 11 }} disabled={disabledScores} onClick={e => { if (!disabledScores) onContextMenu(e, ent) }}>
                        <Sparkles size={12} /> Awards
                      </button>
                    </td>
                  </tr>
                )
              }
              const nightTot = liveNightTotal(ent)
              const finalProgress = stationProgressLabel(ent.station_scores, 'final9', ent.made_final)
              return (
                <tr key={ent.id} onContextMenu={e => onContextMenu(e, ent)} className={`${!ent.made_final ? 'out' : ''} ${place === 1 ? 'leader' : ''}`}>
                  <td className="place">{place ?? '—'}</td>
                  <td className="strong">
                    {p?.name}
                    {finalProgress && (
                      <span className="chip" style={{ marginLeft: 6, fontSize: 10 }} title="Final 9 stations scored">{finalProgress}</span>
                    )}
                    {ent.awards?.length > 0 && (
                      <span className="chips">{ent.awards.map(a => <span key={a} className="chip chip-teal">{AWARD_SHORT[a]}</span>)}</span>
                    )}
                  </td>
                  <td className="c">
                    <button className="btn btn-sm btn-ghost" style={{ fontSize: 11 }} disabled={disabledScores} onClick={() => { if (!disabledScores) onToggleFinal?.(ent) }}>
                      {ent.made_final ? <span className="chip chip-teal">Finalist</span> : <span className="faint">Cut</span>}
                    </button>
                  </td>
                  <td className="c bl strong">{t.t18 ?? '—'}</td>
                  <td className="c bl">
                    <ScoreInput
                      value={ent.made_final ? t.f : null}
                      max={MAX_FINAL}
                      disabled={!ent.made_final || disabledScores}
                      onDirty={dirty => onDirty(ent.id, 'final', dirty)}
                      onCommit={n => onScore(ent.id, {
                        score_final: n,
                        ...(ent.station_scores != null ? {
                          station_scores: clearStationRound(ent.station_scores, 'final'),
                          ...(ent.station_scores.final ? { f_b1: null, f_b2: null } : {}),
                        } : {}),
                      })}
                    />
                  </td>
                  <td className="c bl big" style={{ color: nightTot != null ? 'var(--orange)' : 'var(--text-3)' }}>{nightTot != null ? nightTot : ''}</td>
                  <td className="c bl">
                    <button type="button" className="btn btn-ghost btn-sm" style={{ fontSize: 11 }} disabled={disabledScores} onClick={e => { if (!disabledScores) onContextMenu(e, ent) }}>
                      <Sparkles size={12} /> Awards
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
