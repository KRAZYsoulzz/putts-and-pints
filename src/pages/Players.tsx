import { useMemo, useState } from 'react'
import { ArrowLeftRight, Edit2, Plus, Trash2 } from 'lucide-react'
import { useData, must } from '../lib/store'
import { supabase } from '../lib/supabase'
import { askConfirm, messageOf, reportInfo } from '../lib/notify'
import { canDeletePlayer, entryScore27, historicalEighteenWrite, historicalEntryUpdatePayload, isSeason9Week1, totals, week1AllowsPlayerDelete } from '../lib/scoring'
import { calculatePlayerBests } from '../lib/standings'
import { duplicateName, normalizeName, parseTag, tagTakenOnRoster } from '../lib/validation'
import {
  AWARDS,
  AWARD_LABEL,
  DIVISIONS,
  DIVISION_LABEL,
  type Award,
  type Division,
  type Entry,
  type Player,
  type RetiredTagEntry,
} from '../lib/types'
import { Dialog, MoneyInput, PageHead, Seg, Toggle, money, ordinal } from '../components/ui'
import TagEditBoard from '../components/TagEditBoard'
import {
  buildReplacementTagLedgerRow,
  buildTagSaleLedgerRow,
  restoreTagFromGraveyard,
  retireTagInGraveyard,
} from '../lib/tag-edit'

export default function Players() {
  const { players, tags, entries, events, season, settings, isAdmin, reload, saveTag } = useData()
  const [divisionFilter, setDivisionFilter] = useState<'ALL' | Division>('ALL')
  const [query, setQuery] = useState('')
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null)
  const [tagEditMode, setTagEditMode] = useState(false)

  // Add Player State
  const [addModal, setAddModal] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDivision, setNewDivision] = useState<Division>('M')
  const [initialTag, setInitialTag] = useState('')
  const [addInTags, setAddInTags] = useState(false)
  const [addError, setAddError] = useState('')

  // Edit Player Profile State
  const [editPlayer, setEditPlayer] = useState<Player | null>(null)
  const [editName, setEditName] = useState('')
  const [editDivision, setEditDivision] = useState<Division>('M')
  const [editActive, setEditActive] = useState(true)
  const [editTag, setEditTag] = useState('')
  const [editInTags, setEditInTags] = useState(false)
  const [editError, setEditError] = useState('')

  // Edit Historical Event Entry State
  const [editEntry, setEditEntry] = useState<Entry | null>(null)
  const [entryForm, setEntryForm] = useState<Partial<Entry>>({})
  const [entryError, setEntryError] = useState('')

  // Filter players
  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim()
    return players
      .filter((p) => (divisionFilter === 'ALL' || p.division === divisionFilter) && p.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [players, divisionFilter, query])

  // Player profile stats
  const profileStats = useMemo(() => {
    if (!selectedPlayer) return null
    const playerEntries = entries
      .filter((e) => e.player_id === selectedPlayer.id)
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))

    const completed = playerEntries.filter((e) => e.place != null)
    const points = completed.reduce((acc, cur) => acc + (cur.points || 0), 0)
    const winnings = completed.reduce((acc, cur) => acc + (cur.payout || 0), 0)
    const currentTag = tags.find((t) => t.player_id === selectedPlayer.id)?.tag_number ?? null

    const awardsCount: Record<Award, number> = {
      perfect_round: 0,
      perfect5: 0,
      perfect4: 0,
      high_score: 0,
    }

    for (const ent of playerEntries) {
      for (const a of ent.awards || []) {
        awardsCount[a] = (awardsCount[a] || 0) + 1
      }
    }

    return {
      entries: playerEntries,
      points,
      winnings,
      currentTag,
      best18: calculatePlayerBests(playerEntries).best18,
      best27: calculatePlayerBests(playerEntries).best27,
      awardsCount,
    }
  }, [selectedPlayer, entries, tags])

  // Open Edit Player Dialog
  const openEditPlayer = (p: Player) => {
    setEditPlayer(p)
    setEditName(p.name)
    setEditDivision(p.division)
    setEditActive(p.active)
    setEditInTags(p.in_tags === true)
    const curTag = tags.find((t) => t.player_id === p.id)?.tag_number
    setEditTag(curTag ? String(curTag) : '')
    setEditError('')
  }

  const setInTagsChoice = async (on: boolean) => {
    if (!on && editTag.trim()) {
      const ok = await askConfirm(`Remove Tag #${editTag.trim()}?`, {
        title: 'Remove tag',
        confirmLabel: 'Remove tag',
        danger: true,
      })
      if (!ok) return
    }
    if (!on) setEditTag('')
    setEditInTags(on)
  }

  // Save Player Profile Edits
  const handleSavePlayer = async () => {
    if (!editPlayer) return
    const clean = normalizeName(editName)
    if (!clean) { setEditError('Enter a player name.'); return }
    if (duplicateName(clean, players, editPlayer.id)) {
      setEditError(`“${clean}” is already on the roster.`)
      return
    }
    const parsed = editInTags ? parseTag(editTag) : { ok: true as const, value: null }
    if (!parsed.ok) { setEditError(parsed.error); return }
    if (parsed.value != null && tagTakenOnRoster(parsed.value, tags, players, editDivision, editPlayer.id)) {
      setEditError(`Tag #${parsed.value} is already held in this division.`)
      return
    }
    if (parsed.value != null && (settings.tagGraveyard?.[editDivision] ?? []).some(g => g.tag === parsed.value)) {
      setEditError(`Tag #${parsed.value} is in the Tag Graveyard. Restore it in Tag Edit Mode first.`)
      return
    }
    if (parsed.value != null && !season) {
      setEditError('Start a season before assigning a tag.')
      return
    }
    setEditError('')

    try {
      await must(
        supabase
          .from('pp_players')
          .update({
            name: clean,
            division: editDivision,
            active: editActive,
            in_tags: editInTags,
          })
          .eq('id', editPlayer.id),
      )

      if (season && (parsed.value != null || tags.some(t => t.player_id === editPlayer.id))) {
        await saveTag(editPlayer.id, editInTags ? parsed.value : null)
      }
      if (season && editInTags && !editPlayer.in_tags && settings.tagPrice > 0) {
        await must(
          supabase.from('pp_ledger').insert(
            buildTagSaleLedgerRow({
              seasonId: season.id,
              playerId: editPlayer.id,
              amount: settings.tagPrice,
              note: `Tag buy-in — ${clean}`,
            }),
          ),
        )
      }
    } catch (err) {
      setEditError(messageOf(err))
      return
    }

    setEditPlayer(null)
    if (selectedPlayer?.id === editPlayer.id) {
      setSelectedPlayer({
        ...editPlayer,
        name: clean,
        division: editDivision,
        active: editActive,
        in_tags: editInTags,
      })
    }
    reload()
  }

  // Delete Player
  const handleDeletePlayer = async () => {
    if (!editPlayer) return
    const playerEntries = entries.filter((e) => e.player_id === editPlayer.id)
    if (!canDeletePlayer(playerEntries, events)) {
      setEditError(
        !week1AllowsPlayerDelete(playerEntries, events)
          ? 'Week 1 scores stay as played.'
          : 'Players with recorded nights cannot be deleted. Mark them inactive instead.',
      )
      return
    }

    const ok = await askConfirm(`Delete ${editPlayer.name}? This cannot be undone.`, { title: 'Delete player', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    if (!canDeletePlayer(entries.filter((e) => e.player_id === editPlayer.id), events)) {
      setEditError('Players with recorded nights cannot be deleted. Mark them inactive instead.')
      return
    }
    try {
      await must(supabase.from('pp_tags').delete().eq('player_id', editPlayer.id))
      await must(supabase.from('pp_players').delete().eq('id', editPlayer.id))
    } catch (err) {
      setEditError(messageOf(err))
      return
    }
    setEditPlayer(null)
    setSelectedPlayer(null)
    reload()
  }

  // Open Edit Entry Dialog
  const openEditEntry = (ent: Entry) => {
    setEditEntry(ent)
    setEntryForm({
      score_18: totals(ent).t18,
      score_final: ent.made_final ? totals(ent).f : ent.score_final,
      made_final: ent.made_final,
      place: ent.place,
      payout: ent.payout,
      points: ent.points,
      tag_in: ent.tag_in,
      tag_out: ent.tag_out,
      awards: ent.awards ? [...ent.awards] : [],
    })
  }

  // Save Historical Entry Edits
  const handleSaveEntry = async () => {
    if (!editEntry) return
    const entryEvent = events.find((e) => e.id === editEntry.event_id)
    if (isSeason9Week1(entryEvent)) {
      setEntryError('Week 1 scores stay as played.')
      return
    }
    const tag = (v: number | null | undefined, label: string) => {
      if (v == null || Number.isNaN(v)) return { ok: true as const, value: null }
      const parsed = parseTag(String(v))
      if (!parsed.ok) return { ok: false as const, error: `${label}: ${parsed.error}` }
      return parsed
    }
    const tagIn = tag(entryForm.tag_in, 'Tag in')
    const tagOut = tag(entryForm.tag_out, 'Tag out')
    if (!tagIn.ok) { setEntryError(tagIn.error); return }
    if (!tagOut.ok) { setEntryError(tagOut.error); return }
    setEntryError('')

    const updatePayload = historicalEntryUpdatePayload(entryEvent, editEntry, {
      ...entryForm,
      tag_in: tagIn.value,
      tag_out: tagOut.value,
    })
    if (!updatePayload) {
      setEntryError('Week 1 scores stay as played.')
      return
    }

    try {
      await must(supabase.from('pp_entries').update(updatePayload).eq('id', editEntry.id))
    } catch (err) {
      setEntryError(messageOf(err))
      return
    }
    setEditEntry(null)
    reload()
  }

  // Delete Historical Entry
  const handleDeleteEntry = async () => {
    if (!editEntry) return
    const entryEvent = events.find((e) => e.id === editEntry.event_id)
    if (isSeason9Week1(entryEvent)) {
      setEntryError('Week 1 scores stay as played.')
      return
    }
    const ok = await askConfirm('Scores and finishes for this night will be removed.', { title: 'Delete this entry?', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    try {
      await must(supabase.from('pp_entries').delete().eq('id', editEntry.id))
    } catch (err) {
      setEntryError(messageOf(err))
      return
    }
    setEditEntry(null)
    reload()
  }

  const handleAddPlayer = async () => {
    const clean = normalizeName(newName)
    if (!clean) { setAddError('Enter a player name.'); return }
    if (duplicateName(clean, players)) { setAddError(`“${clean}” is already on the roster.`); return }
    const parsed = addInTags ? parseTag(initialTag) : { ok: true as const, value: null }
    if (!parsed.ok) { setAddError(parsed.error); return }
    if (parsed.value != null && tagTakenOnRoster(parsed.value, tags, players, newDivision)) {
      setAddError(`Tag #${parsed.value} is already held in this division.`)
      return
    }
    if (parsed.value != null && (settings.tagGraveyard?.[newDivision] ?? []).some(g => g.tag === parsed.value)) {
      setAddError(`Tag #${parsed.value} is in the Tag Graveyard. Restore it in Tag Edit Mode first.`)
      return
    }
    if (parsed.value != null && !season) {
      setAddError('Start a season before assigning a tag.')
      return
    }
    setAddError('')
    try {
      const created = await must(
        supabase.from('pp_players').insert({ name: clean, division: newDivision, active: true, in_tags: addInTags }).select().single(),
      )
      if (parsed.value != null) await saveTag(created.id, parsed.value)
      if (addInTags && season && settings.tagPrice > 0) {
        await must(
          supabase.from('pp_ledger').insert(
            buildTagSaleLedgerRow({
              seasonId: season.id,
              playerId: created.id,
              amount: settings.tagPrice,
              note: `Tag buy-in — ${clean}`,
            }),
          ),
        )
      }
    } catch (err) {
      setAddError(messageOf(err))
      return
    }
    setAddModal(false)
    setNewName('')
    setInitialTag('')
    setAddInTags(false)
    reload()
  }

  const replacementTagPrice = settings.replacementTagPrice ?? 10

  const persistTagGraveyard = async (nextGraveyard: { M: RetiredTagEntry[]; W: RetiredTagEntry[] }) => {
    if (!season) throw new Error('Start a season before managing the Tag Graveyard.')
    await must(
      supabase
        .from('pp_seasons')
        .update({ settings: { ...season.settings, tagGraveyard: nextGraveyard } })
        .eq('id', season.id),
    )
  }

  const handleReplaceTag = async (params: {
    player: Player
    oldTag: number | null
    newTag: number
    chargeFee: boolean
    note: string
  }) => {
    if (!season) return
    const { player, oldTag, newTag, chargeFee, note } = params
    if (oldTag != null) {
      const nextGraveyard = retireTagInGraveyard(settings.tagGraveyard, player.division, {
        tag: oldTag,
        playerName: player.name,
        note,
        retiredAt: new Date().toISOString().slice(0, 10),
      })
      await persistTagGraveyard(nextGraveyard)
    }
    await saveTag(player.id, newTag)
    if (chargeFee && replacementTagPrice > 0) {
      await must(
        supabase.from('pp_ledger').insert(
          buildReplacementTagLedgerRow({
            seasonId: season.id,
            playerId: player.id,
            playerName: player.name,
            amount: replacementTagPrice,
            retiredTag: oldTag,
            newTag,
          }),
        ),
      )
    }
    const feeMsg = chargeFee && replacementTagPrice > 0 ? ` (+${money(replacementTagPrice)} to Tag Fund)` : ''
    reportInfo(
      oldTag != null
        ? `Retired #${oldTag} to Graveyard and issued #${newTag} to ${player.name}${feeMsg}.`
        : `Issued replacement tag #${newTag} to ${player.name}${feeMsg}.`,
    )
    reload()
  }

  const handleRetireTag = async (div: Division, entry: RetiredTagEntry, holderPlayerId?: string) => {
    if (!season) return
    if (holderPlayerId) {
      await saveTag(holderPlayerId, null)
    }
    const nextGraveyard = retireTagInGraveyard(settings.tagGraveyard, div, entry)
    await persistTagGraveyard(nextGraveyard)
    reportInfo(`Moved Tag #${entry.tag} to the ${div === 'M' ? "Men's" : "Women's"} Tag Graveyard.`)
    reload()
  }

  const handleRestoreTag = async (div: Division, tagNum: number) => {
    if (!season) return
    const nextGraveyard = restoreTagFromGraveyard(settings.tagGraveyard, div, tagNum)
    await persistTagGraveyard(nextGraveyard)
    reportInfo(`Restored Tag #${tagNum} back into ${div === 'M' ? "Men's" : "Women's"} rotation.`)
    reload()
  }

  return (
    <div className="players-page">
      <PageHead eyebrow="Roster & Profiles" title="Players Directory">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Seg
            value={divisionFilter}
            onChange={setDivisionFilter}
            options={[
              { value: 'ALL', label: 'All', count: players.length },
              { value: 'M', label: "Men's", count: players.filter(p => p.division === 'M').length },
              { value: 'W', label: "Women's", count: players.filter(p => p.division === 'W').length },
            ]}
          />
          {isAdmin && (
            <>
              <button
                type="button"
                className={`btn ${tagEditMode ? 'btn-primary' : ''}`}
                onClick={() => setTagEditMode(v => !v)}
              >
                <ArrowLeftRight size={15} /> {tagEditMode ? 'Exit Tag Edit' : 'Tag Edit Mode'}
              </button>
              <button className="btn btn-primary" onClick={() => { setAddError(''); setAddInTags(false); setInitialTag(''); setNewDivision(divisionFilter === 'W' ? 'W' : 'M'); setAddModal(true) }}>
                <Plus size={16} /> Add Player
              </button>
            </>
          )}
        </div>
      </PageHead>

      {isAdmin && tagEditMode ? (
        <TagEditBoard
          players={players}
          tags={tags}
          initialDivision={divisionFilter === 'W' ? 'W' : 'M'}
          graveyard={settings.tagGraveyard}
          replacementPrice={replacementTagPrice}
          onSaveTag={saveTag}
          onReplaceTag={handleReplaceTag}
          onRetireTag={handleRetireTag}
          onRestoreTag={handleRestoreTag}
          onExit={() => setTagEditMode(false)}
        />
      ) : (
      <>
      {/* Search Bar */}
      <div className="section" style={{ maxWidth: 400 }}>
        <div className="combo">
          <input
            className="input"
            type="search"
            placeholder="Search all players by name..."
            aria-label="Search all players by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Players List Grid */}
      <div className="panel">
        <div className="table-wrap">
          <table className="table players-table">
            <thead>
              <tr>
                <th style={{ width: 45 }}>#</th>
                <th>Name</th>
                <th className="c col-tag">Tag</th>
                <th className="c" style={{ width: 90 }}>Events</th>
                <th className="r bl" style={{ width: 110 }}>Total Winnings</th>
                <th className="c bl hide-sm" style={{ width: 160 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '36px 0' }} className="muted">
                    {query.trim()
                      ? `No players found matching "${query}".`
                      : 'No players on the roster yet.'}
                  </td>
                </tr>
              ) : (
                filtered.map((p, idx) => {
                  const currentTag = tags.find((t) => t.player_id === p.id)?.tag_number
                  const playerEntries = entries.filter((e) => e.player_id === p.id && e.place != null)
                  const totalWon = playerEntries.reduce((sum, e) => sum + (e.payout || 0), 0)

                  return (
                    <tr key={p.id}>
                      <td className="faint">{idx + 1}</td>
                      <td
                        className="strong table-link"
                        onClick={() => setSelectedPlayer(p)}
                        style={{ cursor: 'pointer' }}
                      >
                        {p.name}
                        {divisionFilter === 'ALL' && (
                          <span className={`chip ${p.division === 'M' ? 'chip-orange' : 'chip-teal'}`} style={{ marginLeft: 8 }}>
                            {p.division}
                          </span>
                        )}
                        {!p.active && <span className="chip chip-danger" style={{ marginLeft: 6 }}>Inactive</span>}
                      </td>
                      <td className="c col-tag">
                        {currentTag != null && p.in_tags ? <span className="chip chip-tag">#{currentTag}</span> : <span className="faint">—</span>}
                        {p.in_tags && <span className="chip hide-sm" style={{ marginLeft: 6 }}>In tags</span>}
                      </td>
                      <td className="c faint">{playerEntries.length}</td>
                      <td className="r bl num strong" style={{ color: totalWon > 0 ? 'var(--teal)' : 'var(--text-3)' }}>
                        {totalWon > 0 ? money(totalWon) : '—'}
                      </td>
                      <td className="c bl hide-sm">
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button className="btn btn-ghost btn-sm" onClick={() => setSelectedPlayer(p)}>
                            Stats →
                          </button>
                          {isAdmin && (
                            <button
                              className="btn btn-ghost btn-sm btn-icon"
                              title="Edit Player Profile"
                              onClick={() => openEditPlayer(p)}
                            >
                              <Edit2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {/* Player Stats Dialog */}
      {selectedPlayer && profileStats && (
        <Dialog title={selectedPlayer.name} onClose={() => setSelectedPlayer(null)}>
          <div className="stack">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="chip chip-orange">{DIVISION_LABEL[selectedPlayer.division]}</span>
                <span className="chip">{selectedPlayer.in_tags ? 'In tags' : 'No tag'}</span>
                {selectedPlayer.in_tags && profileStats.currentTag != null && (
                  <span className="chip chip-tag">Holding Tag #{profileStats.currentTag}</span>
                )}
                {!selectedPlayer.active && <span className="chip chip-danger">Inactive</span>}
              </div>

              {isAdmin && (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => openEditPlayer(selectedPlayer)}
                >
                  <Edit2 size={13} /> Edit Profile
                </button>
              )}
            </div>

            <div className="stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              <div className="stat">
                <div className="eyebrow">Season Points</div>
                <div className="stat-value" style={{ color: 'var(--orange)' }}>
                  {profileStats.points}
                </div>
              </div>
              <div className="stat">
                <div className="eyebrow">Career Winnings</div>
                <div className="stat-value" style={{ color: 'var(--teal)' }}>
                  {money(profileStats.winnings)}
                </div>
              </div>
              <div className="stat">
                <div className="eyebrow">Best 18 Score</div>
                <div className="stat-value">{profileStats.best18 ?? '—'}</div>
              </div>
              <div className="stat">
                <div className="eyebrow">Best 27 Score</div>
                <div className="stat-value">{profileStats.best27 ?? '—'}</div>
              </div>
            </div>

            {/* Awards Summary */}
            <div style={{ marginTop: 12 }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Bonuses Earned</div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                {(Object.keys(profileStats.awardsCount) as Award[]).map((a) => {
                  const count = profileStats.awardsCount[a]
                  return (
                    <span
                      key={a}
                      className={`chip ${count > 0 ? 'chip-teal' : ''}`}
                      style={{ opacity: count > 0 ? 1 : 0.4 }}
                    >
                      {AWARD_LABEL[a]}: {count}x
                    </span>
                  )
                })}
              </div>
            </div>

            {/* Recent Event History with Edit Entry Option */}
            <div style={{ marginTop: 14 }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Event History &amp; Records</div>
              <div className="table-wrap" style={{ maxHeight: 240, overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th className="c">18 Thru</th>
                      <th className="c">27 Total</th>
                      <th className="c">Place</th>
                      <th className="r">Payout</th>
                      {isAdmin && <th className="c bl" style={{ width: 60 }}>Edit</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {profileStats.entries.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="muted c" style={{ padding: '20px 0' }}>
                          No event records found.
                        </td>
                      </tr>
                    ) : (
                      profileStats.entries.map((ent) => {
                        const ev = events.find((e) => e.id === ent.event_id)
                        const t = totals(ent)
                        return (
                          <tr key={ent.id}>
                            <td className="faint">{ev?.event_date ?? 'Event'}</td>
                            <td className="c">{t.t18 ?? '—'}</td>
                            <td className="c">{entryScore27(ent) ?? '—'}</td>
                            <td className="c strong">{ent.place ? ordinal(ent.place) : '—'}</td>
                            <td className="r num" style={{ color: ent.payout > 0 ? 'var(--teal)' : 'var(--text-3)' }}>
                              {ent.payout > 0 ? money(ent.payout) : '—'}
                            </td>
                            {isAdmin && (
                              <td className="c bl">
                                <button
                                  className="btn btn-ghost btn-sm btn-icon"
                                  title="Edit Event Scores / Data"
                                  onClick={() => openEditEntry(ent)}
                                >
                                  <Edit2 size={13} />
                                </button>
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
          </div>
        </Dialog>
      )}

      {/* Edit Player Profile Dialog */}
      {editPlayer && (
        <Dialog title={`Edit Player: ${editPlayer.name}`} onClose={() => setEditPlayer(null)}>
          <div className="stack">
            <label className="field">
              <span>Full Name</span>
              <input
                className="input"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </label>

            <div className="field">
              <span id="edit-player-division">Division</span>
              <div className="seg" role="group" aria-labelledby="edit-player-division">
                {DIVISIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={editDivision === d}
                    className={editDivision === d ? 'on' : ''}
                    onClick={() => setEditDivision(d)}
                  >
                    {DIVISION_LABEL[d]}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span>Current Tag Number (Leave blank for no tag)</span>
              <input
                className="input"
                type={editInTags ? 'number' : 'text'}
                placeholder={editInTags ? 'e.g. 5' : 'No tag'}
                value={editInTags ? editTag : 'No tag'}
                disabled={!editInTags}
                onChange={(e) => setEditTag(e.target.value)}
              />
              {!editInTags && <small className="muted">Turn on In tags to assign a number.</small>}
            </label>

            <div className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 500 }}>Active Player Status</span>
                <div className="muted" style={{ fontSize: 11 }}>Visible in active roster and check-in</div>
              </div>
              <Toggle on={editActive} onChange={setEditActive} label="Active Status" />
            </div>

            <div className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 500 }}>In tags</span>
                <div className="muted" style={{ fontSize: 11 }}>Bought a tag this season</div>
              </div>
              <Toggle on={editInTags} onChange={setInTagsChoice} label="In tags" />
            </div>

            {editError && <small className="field-error">{editError}</small>}
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={handleSavePlayer}>
                Save Profile
              </button>
              <button className="btn btn-ghost btn-danger" onClick={handleDeletePlayer} title="Delete Player">
                <Trash2 size={15} /> Delete
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Edit Historical Entry / Scores Dialog */}
      {editEntry && (() => {
        const entryEvent = events.find((e) => e.id === editEntry.event_id)
        const isWeek1 = isSeason9Week1(entryEvent)
        const eighteenWrite = historicalEighteenWrite(editEntry, entryForm.score_18 ?? null)
        const disable18 = isWeek1 || eighteenWrite.omit
        const disableFinal = isWeek1

        return (
          <Dialog title="Edit Event Entry & Scores" onClose={() => setEditEntry(null)}>
            <div className="stack">
              {isWeek1 && (
                <div className="note" style={{ marginBottom: 4 }}>
                  Week 1 scores stay as played.
                </div>
              )}
              {!isWeek1 && eighteenWrite.omit && (
                <div className="note" style={{ marginBottom: 4 }}>
                  This 18 is Front plus Back, so it can't be edited here.
                </div>
              )}

              <div className="eyebrow" style={{ color: 'var(--orange)' }}>
                18-Holes Round Scores
              </div>

              <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                <label className="field">
                  <span>18-hole total (0-100)</span>
                  <input
                    className="input num"
                    type="number"
                    min="0"
                    max="100"
                    disabled={disable18}
                    value={entryForm.score_18 ?? ''}
                    onChange={(e) =>
                      setEntryForm((prev) => ({
                        ...prev,
                        score_18: e.target.value === '' ? null : parseInt(e.target.value, 10),
                      }))
                    }
                  />
                </label>
              </div>

              <div className="eyebrow" style={{ color: 'var(--teal)', marginTop: 8 }}>
                Final 9 Round
              </div>

              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontSize: 13 }}>Qualified for Final 9</span>
                <Toggle
                  on={!!entryForm.made_final}
                  disabled={disableFinal}
                  onChange={(v) => {
                    if (!disableFinal) {
                      setEntryForm((prev) => ({ ...prev, made_final: v }))
                    }
                  }}
                />
              </div>

              {(entryForm.made_final || isWeek1) && (
                <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                  <label className="field">
                    <span>Final 9 total (0-50)</span>
                    <input
                      className="input num"
                      type="number"
                      min="0"
                      max="50"
                      disabled={disableFinal}
                      value={entryForm.score_final ?? ''}
                      onChange={(e) =>
                        setEntryForm((prev) => ({
                          ...prev,
                          score_final: e.target.value === '' ? null : parseInt(e.target.value, 10),
                        }))
                      }
                    />
                  </label>
                </div>
              )}

            <div className="eyebrow" style={{ marginTop: 8 }}>
              Finish Placements, Winnings &amp; Tags
            </div>

            <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <label className="field">
                <span>Place</span>
                <input
                  className="input num"
                  type="number"
                  placeholder="e.g. 1"
                  disabled={isWeek1}
                  value={entryForm.place ?? ''}
                  onChange={(e) =>
                    setEntryForm((prev) => ({
                      ...prev,
                      place: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    }))
                  }
                />
              </label>
              <label className="field">
                <span>Payout ($)</span>
                <MoneyInput
                  value={entryForm.payout ?? 0}
                  disabled={isWeek1}
                  onChange={(v) => setEntryForm((prev) => ({ ...prev, payout: v }))}
                />
              </label>
              <label className="field">
                <span>Points</span>
                <input
                  className="input num"
                  type="number"
                  step="0.5"
                  disabled={isWeek1}
                  value={entryForm.points ?? 0}
                  onChange={(e) =>
                    setEntryForm((prev) => ({
                      ...prev,
                      points: parseFloat(e.target.value) || 0,
                    }))
                  }
                />
              </label>
            </div>

            <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              <label className="field">
                <span>Tag In</span>
                <input
                  className="input num"
                  type="number"
                  disabled={isWeek1}
                  value={entryForm.tag_in ?? ''}
                  onChange={(e) =>
                    setEntryForm((prev) => ({
                      ...prev,
                      tag_in: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    }))
                  }
                />
              </label>
              <label className="field">
                <span>Tag Out</span>
                <input
                  className="input num"
                  type="number"
                  disabled={isWeek1}
                  value={entryForm.tag_out ?? ''}
                  onChange={(e) =>
                    setEntryForm((prev) => ({
                      ...prev,
                      tag_out: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    }))
                  }
                />
              </label>
            </div>

            {/* Awards toggles */}
            <div className="field" style={{ marginTop: 4 }} role="group" aria-labelledby="entry-awards-label">
              <span id="entry-awards-label">Bonus Awards Assigned</span>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {AWARDS.map((a) => {
                  const has = entryForm.awards?.includes(a)
                  return (
                    <button
                      key={a}
                      type="button"
                      disabled={isWeek1}
                      className={`chip ${has ? 'chip-teal' : ''}`}
                      style={{ cursor: isWeek1 ? 'default' : 'pointer' }}
                      aria-pressed={Boolean(has)}
                      onClick={() => {
                        if (isWeek1) return
                        const cur = entryForm.awards || []
                        const next = has ? cur.filter((x) => x !== a) : [...cur, a]
                        setEntryForm((prev) => ({ ...prev, awards: next }))
                      }}
                    >
                      {has ? '✓ ' : ''}{AWARD_LABEL[a]}
                    </button>
                  )
                })}
              </div>
            </div>

            {entryError && <small className="field-error">{entryError}</small>}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="btn btn-primary" style={{ flex: 1 }} disabled={isWeek1} onClick={handleSaveEntry}>
                Save Changes
              </button>
              <button className="btn btn-ghost btn-danger" disabled={isWeek1} onClick={handleDeleteEntry} title="Delete Entry">
                <Trash2 size={15} /> Delete Entry
              </button>
            </div>
          </div>
        </Dialog>
      )})()}

      {/* Add New Player Dialog */}
      {addModal && (
        <Dialog title="Add New Player" onClose={() => setAddModal(false)}>
          <div className="stack">
            <label className="field">
              <span>Player Full Name</span>
              <input
                className="input"
                type="text"
                placeholder="e.g. John Doe"
                autoFocus
                value={newName}
                onChange={(e) => { setNewName(e.target.value); setAddError('') }}
              />
            </label>

            <div className="field">
              <span id="new-player-division">Division</span>
              <div className="seg" role="group" aria-labelledby="new-player-division">
                {DIVISIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={newDivision === d}
                    className={newDivision === d ? 'on' : ''}
                    onClick={() => setNewDivision(d)}
                  >
                    {DIVISION_LABEL[d]}
                  </button>
                ))}
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 500 }}>In tags</span>
                <div className="muted" style={{ fontSize: 11 }}>Bought a tag this season</div>
              </div>
              <Toggle on={addInTags} onChange={setAddInTags} label="In tags" />
            </div>

            <label className="field">
              <span>Starting Tag Number (Optional)</span>
              <input
                className="input"
                type={addInTags ? 'number' : 'text'}
                placeholder={addInTags ? 'e.g. 12' : 'No tag'}
                value={addInTags ? initialTag : 'No tag'}
                disabled={!addInTags}
                onChange={(e) => setInitialTag(e.target.value)}
              />
              {!addInTags && <small className="muted">Turn on In tags to assign a number.</small>}
            </label>

            {addError && <small className="field-error">{addError}</small>}
            <div style={{ marginTop: 16 }}>
              <button className="btn btn-primary btn-block" onClick={handleAddPlayer}>
                Save Player
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
