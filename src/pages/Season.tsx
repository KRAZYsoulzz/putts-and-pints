import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useData, must } from '../lib/store'
import { useSpecialEvents } from '../lib/special-events-store'
import { matchSpecialEventForSchedule } from '../lib/special-events'
import { supabase } from '../lib/supabase'
import { askConfirm, messageOf, reportError, reportInfo } from '../lib/notify'
import { normalizeName } from '../lib/validation'
import { isSeason9Week1 } from '../lib/scoring'
import { Dialog, MoneyInput, PageHead, fmtDate } from '../components/ui'
import type { Division, Fund, PPEvent } from '../lib/types'

const EMPTY_CARRYOVER = {
  prM: 0,
  prW: 0,
  p5: 0,
  p4: 0,
  hsM: 0,
  hsW: 0,
}

export default function SeasonPage() {
  const { season, events, entries, isAdmin, reload, openEvent, viewEventId } = useData()
  const { events: specialEvents, selectEvent: selectSpecialEvent } = useSpecialEvents()
  const nav = useNavigate()
  const [newSeasonModal, setNewSeasonModal] = useState(false)
  const [newSeasonName, setNewSeasonName] = useState('')
  const [seasonError, setSeasonError] = useState('')
  const [carryoverModal, setCarryoverModal] = useState(false)
  const [savingCarryover, setSavingCarryover] = useState(false)
  const [editEvent, setEditEvent] = useState<PPEvent | null>(null)
  const [editName, setEditName] = useState('')
  const [editDate, setEditDate] = useState('')
  const [eventError, setEventError] = useState('')
  const [carryError, setCarryError] = useState('')

  // Carryover form state (Perfect 4 and 5 are shared pots across divisions)
  const [carryover, setCarryover] = useState(EMPTY_CARRYOVER)

  const handleCreateSeason = async () => {
    const name = normalizeName(newSeasonName)
    if (!name) { setSeasonError('Enter a season name.'); return }
    setSeasonError('')
    setNewSeasonName(name)
    try {
      await must(
        supabase.from('pp_seasons').update({ active: false }).neq('id', '00000000-0000-0000-0000-000000000000'),
      )
      await must(
        supabase.from('pp_seasons').insert({
          name,
          active: true,
        }),
      )
      // in_tags is not per season. A new season starts everyone off, and the
      // new season has no pp_tags rows of its own.
      await must(
        supabase.from('pp_players').update({ in_tags: false }).neq('id', '00000000-0000-0000-0000-000000000000'),
      )
    } catch (err) {
      setSeasonError(messageOf(err))
      return
    }
    setNewSeasonModal(false)
    setNewSeasonName('')
    reload()
  }

  const handleSaveCarryover = async () => {
    if (savingCarryover) return
    if (!season) {
      setCarryError('Create or activate a season before saving carryovers.')
      return
    }
    const entriesToPost: { division: Division | null; fund: Fund; amount: number; note: string }[] = [
      { division: 'M', fund: 'perfect_round', amount: carryover.prM, note: 'Carried over from last year' },
      { division: 'W', fund: 'perfect_round', amount: carryover.prW, note: 'Carried over from last year' },
      { division: null, fund: 'perfect5', amount: carryover.p5, note: 'Carried over from last year' },
      { division: null, fund: 'perfect4', amount: carryover.p4, note: 'Carried over from last year' },
      { division: 'M', fund: 'high_score', amount: carryover.hsM, note: 'Carried over from last year' },
      { division: 'W', fund: 'high_score', amount: carryover.hsW, note: 'Carried over from last year' },
    ]
    const toInsert = entriesToPost.filter(item => item.amount > 0)
    if (toInsert.length === 0) {
      setCarryError('Enter at least one carryover amount greater than $0.')
      return
    }

    setCarryError('')
    setSavingCarryover(true)
    try {
      for (const item of toInsert) {
        await must(
          supabase.from('pp_ledger').insert({
            season_id: season.id,
            division: item.division,
            fund: item.fund,
            kind: 'carryover',
            amount: item.amount,
            note: item.note,
          }),
        )
      }
    } catch (err) {
      setCarryError(messageOf(err))
      return
    } finally {
      setSavingCarryover(false)
    }

    setCarryover(EMPTY_CARRYOVER)
    setCarryoverModal(false)
    reportInfo('Carryover balances saved.')
    reload()
  }

  const openEditor = (ev: PPEvent) => {
    setEditEvent(ev)
    setEditName(ev.name ?? '')
    setEditDate(ev.event_date)
    setEventError('')
  }

  const saveEvent = async () => {
    if (!editEvent || !editDate) {
      setEventError('Pick a date before saving.')
      return
    }
    if (isSeason9Week1(editEvent)) {
      setEventError('Week 1 scores stay as played.')
      return
    }
    const name = normalizeName(editName)
    setEventError('')
    try {
      await must(supabase.from('pp_events').update({ event_date: editDate, name: name || null }).eq('id', editEvent.id))
    } catch (err) {
      setEventError(messageOf(err))
      return
    }
    setEditEvent(null)
    reload()
  }

  const deleteSeason = async () => {
    if (!season) return
    if (events.some(e => isSeason9Week1(e))) {
      reportError('Week 1 scores stay as played.')
      return
    }
    const ok = await askConfirm(
      `Delete ${season.name}? Its events, tags, and ledger rows are removed. Players stay on the roster.`,
      { title: 'Delete season', confirmLabel: 'Delete season', danger: true },
    )
    if (!ok) return
    if (events.some(e => isSeason9Week1(e))) {
      reportError('Week 1 scores stay as played.')
      return
    }
    try {
      await must(supabase.from('pp_seasons').delete().eq('id', season.id))
    } catch {
      return
    }
    openEvent(null)
    reload()
  }

  return (
    <div className="season-page">
      <PageHead eyebrow="Season Management" title="Seasons & Events">
        {isAdmin && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setCarryover(EMPTY_CARRYOVER)
                setCarryError('')
                setCarryoverModal(true)
              }}
            >
              <Sparkles size={16} /> Enter Last Year's Carryovers
            </button>
            <button className="btn btn-primary" onClick={() => setNewSeasonModal(true)}>
              <Plus size={16} /> New Season
            </button>
          </div>
        )}
      </PageHead>

      {/* Active Season Banner */}
      <div className="panel panel-pad section stack">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="eyebrow">Active Season</div>
            <h2 className="display" style={{ fontSize: 32, marginTop: 4 }}>
              {season?.name ?? 'No active season'}
            </h2>
          </div>
          {season && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="chip chip-teal">
                <CheckCircle2 size={12} /> Active
              </span>
              {isAdmin && (
                <button className="btn btn-ghost btn-sm btn-danger" onClick={deleteSeason}>
                  <Trash2 size={14} /> Delete season
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Events History Table */}
      <div className="panel section">
        <div className="panel-head">
          <span className="eyebrow">Tournament Events</span>
          <span className="faint" style={{ fontSize: 12 }}>
            {(() => {
              const recordedCount = events.filter(e => {
                if (e.status !== 'scheduled') return true
                const sp = matchSpecialEventForSchedule(e, specialEvents)
                return sp != null
              }).length
              return `${recordedCount} event${recordedCount === 1 ? '' : 's'} recorded`
            })()}
          </span>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 120 }}>Date</th>
                <th>Name</th>
                <th>Status</th>
                <th className="c">Men</th>
                <th className="c">Women</th>
                <th className="c">Total</th>
                {isAdmin && <th className="r bl" style={{ width: 180 }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '36px 0' }} className="muted">
                    No tournament events recorded yet in this season.
                  </td>
                </tr>
              ) : (
                events.map((ev) => {
                  const evEntries = entries.filter((e) => e.event_id === ev.id)
                  const matchedSpecial = evEntries.length === 0
                    ? matchSpecialEventForSchedule(ev, specialEvents)
                    : null
                  const effectiveStatus = matchedSpecial ? matchedSpecial.status : ev.status
                  const mCount = evEntries.filter((e) => e.division === 'M').length
                  const wCount = evEntries.filter((e) => e.division === 'W').length
                  const totalCount = matchedSpecial ? matchedSpecial.participants.length : mCount + wCount

                  return (
                    <tr key={ev.id}>
                      <td className="strong">{fmtDate(ev.event_date)}</td>
                      <td>
                        {ev.name?.trim() || matchedSpecial?.name || <span className="faint">—</span>}
                        {matchedSpecial && (
                          <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>Special</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`chip ${
                            effectiveStatus === 'complete' ? 'chip-teal' : 'chip-orange'
                          }`}
                        >
                          {effectiveStatus}
                        </span>
                      </td>
                      <td className="c">{matchedSpecial ? <span className="faint">—</span> : mCount}</td>
                      <td className="c">{matchedSpecial ? <span className="faint">—</span> : wCount}</td>
                      <td className="c strong">{totalCount}</td>
                      {isAdmin && (
                        <td className="r bl">
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                if (matchedSpecial) {
                                  selectSpecialEvent(matchedSpecial.id)
                                  nav('/special-events')
                                } else {
                                  openEvent(ev.id)
                                  nav('/')
                                }
                              }}
                            >
                              Open
                            </button>
                            <button className="btn btn-ghost btn-sm btn-icon" aria-label={`Edit ${ev.name || ev.event_date}`} onClick={() => openEditor(ev)}>
                              <Pencil size={14} />
                            </button>
                            <button
                              className="btn btn-ghost btn-sm btn-icon btn-danger"
                              disabled={isSeason9Week1(ev)}
                              aria-label={`Delete ${ev.name || ev.event_date}`}
                              onClick={async () => {
                                if (isSeason9Week1(ev)) {
                                  reportError('Week 1 scores stay as played.')
                                  return
                                }
                                const ok = await askConfirm(
                                  `Delete ${ev.name?.trim() || fmtDate(ev.event_date)}? Scores and ledger rows for that night are removed.`,
                                  { title: 'Delete event', confirmLabel: 'Delete', danger: true },
                                )
                                if (!ok) return
                                if (isSeason9Week1(ev)) {
                                  reportError('Week 1 scores stay as played.')
                                  return
                                }
                                try {
                                  await must(supabase.from('pp_events').delete().eq('id', ev.id))
                                } catch {
                                  return
                                }
                                if (viewEventId === ev.id) openEvent(null)
                                reload()
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Season Modal */}
      {newSeasonModal && (
        <Dialog title="Create New Season" onClose={() => setNewSeasonModal(false)}>
          <div className="stack">
            <label className="field">
              <span>Season Name</span>
              <input
                className="input"
                type="text"
                placeholder="e.g. 2026 Season"
                autoFocus
                value={newSeasonName}
                onChange={(e) => { setNewSeasonName(e.target.value); setSeasonError('') }}
              />
              {seasonError && <small className="field-error">{seasonError}</small>}
              <small className="muted">Everyone’s In tags switch turns off. This season starts with no tag numbers.</small>
            </label>
            <div style={{ marginTop: 14 }}>
              <button className="btn btn-primary btn-block" onClick={handleCreateSeason}>
                Create &amp; Activate
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {editEvent && (
        <Dialog title="Edit Event" onClose={() => setEditEvent(null)}>
          <div className="stack">
            {isSeason9Week1(editEvent) && (
              <div className="note" style={{ marginBottom: 4 }}>
                Week 1 scores stay as played.
              </div>
            )}
            <label className="field">
              <span>Event name (optional)</span>
              <input className="input" type="text" disabled={isSeason9Week1(editEvent)} value={editName} onChange={e => setEditName(e.target.value)} placeholder="e.g. Week 4" autoFocus />
            </label>
            <label className="field">
              <span>Date</span>
              <input className="input" type="date" disabled={isSeason9Week1(editEvent)} value={editDate} onChange={e => setEditDate(e.target.value)} />
            </label>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              {editEvent.status === 'complete'
                ? 'A finalized night can be renamed here. Open it and choose Reopen to change scores.'
                : 'Open the event to keep scoring it.'}
            </p>
            {eventError && <small className="field-error">{eventError}</small>}
            <button className="btn btn-primary btn-block" disabled={!editDate || isSeason9Week1(editEvent)} onClick={saveEvent}>Save event</button>
          </div>
        </Dialog>
      )}

      {/* Last Year's Carryover Balances Modal */}
      {carryoverModal && (
        <Dialog title="Punch in Last Year's Carryover" onClose={() => setCarryoverModal(false)}>
          <div className="stack">
            <p className="muted" style={{ fontSize: 13 }}>
              Enter the carryover amounts from last year to seed the pots for this season.
            </p>

            <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
              <label className="field">
                <span>Men's Perfect Round</span>
                <MoneyInput
                  value={carryover.prM}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, prM: v }))}
                />
              </label>
              <label className="field">
                <span>Women's Perfect Round</span>
                <MoneyInput
                  value={carryover.prW}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, prW: v }))}
                />
              </label>

              <label className="field" style={{ gridColumn: 'span 2' }}>
                <span>Perfect 5 Pot (Shared)</span>
                <MoneyInput
                  value={carryover.p5}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, p5: v }))}
                />
              </label>

              <label className="field" style={{ gridColumn: 'span 2' }}>
                <span>Perfect 4 Pot (Shared)</span>
                <MoneyInput
                  value={carryover.p4}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, p4: v }))}
                />
              </label>

              <label className="field">
                <span>Men's High Score Pot</span>
                <MoneyInput
                  value={carryover.hsM}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, hsM: v }))}
                />
              </label>
              <label className="field">
                <span>Women's High Score Pot</span>
                <MoneyInput
                  value={carryover.hsW}
                  onChange={(v) => setCarryover((prev) => ({ ...prev, hsW: v }))}
                />
              </label>
            </div>

            {carryError && <small className="field-error">{carryError}</small>}
            <div style={{ marginTop: 16 }}>
              <button className="btn btn-primary btn-block" disabled={savingCarryover} onClick={handleSaveCarryover}>
                {savingCarryover ? 'Saving…' : 'Save Carryovers to Ledger'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
