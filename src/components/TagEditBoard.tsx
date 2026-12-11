import { useMemo, useState } from 'react'
import { ArrowLeftRight, Check, GripVertical, Plus, RefreshCw, RotateCcw, Skull, X } from 'lucide-react'
import { Dialog, Seg, Toggle, money } from './ui'
import { askConfirm, reportError, reportInfo } from '../lib/notify'
import { diffTagDraft, findDuplicateTags, nextAvailableTagNumber, swapDraftTags, type TagDraft } from '../lib/tag-edit'
import type { Division, Player, RetiredTagEntry, Tag } from '../lib/types'

interface TagEditBoardProps {
  players: readonly Player[]
  tags: readonly Tag[]
  initialDivision: Division
  graveyard?: { M?: readonly RetiredTagEntry[]; W?: readonly RetiredTagEntry[] }
  replacementPrice?: number
  onSaveTag: (playerId: string, tagNumber: number | null) => Promise<void>
  onReplaceTag?: (params: {
    player: Player
    oldTag: number | null
    newTag: number
    chargeFee: boolean
    note: string
  }) => Promise<void>
  onRetireTag?: (division: Division, entry: RetiredTagEntry, holderPlayerId?: string) => Promise<void>
  onRestoreTag?: (division: Division, tag: number) => Promise<void>
  onExit: () => void
}

export default function TagEditBoard({
  players,
  tags,
  initialDivision,
  graveyard,
  replacementPrice = 10,
  onSaveTag,
  onReplaceTag,
  onRetireTag,
  onRestoreTag,
  onExit,
}: TagEditBoardProps) {
  const [division, setDivision] = useState<Division>(initialDivision)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Replacement tag modal state
  const [replaceModal, setReplaceModal] = useState<{
    player: Player
    oldTag: number | null
    newTagInput: string
    note: string
    chargeFee: boolean
    error: string
  } | null>(null)

  // Manual retire-to-graveyard form state
  const [retireTagInput, setRetireTagInput] = useState('')
  const [retireNoteInput, setRetireNoteInput] = useState('')
  const [graveyardBusy, setGraveyardBusy] = useState(false)

  const tagPlayers = useMemo(
    () => players.filter(p => p.active && p.in_tags && p.division === division),
    [players, division],
  )

  const initialDraft = useMemo<TagDraft>(() => {
    const map: TagDraft = {}
    for (const p of tagPlayers) {
      map[p.id] = tags.find(t => t.player_id === p.id)?.tag_number ?? null
    }
    return map
  }, [tagPlayers, tags])

  const [draftByDiv, setDraftByDiv] = useState<Partial<Record<Division, TagDraft>>>({})
  const draft: TagDraft = draftByDiv[division] ?? initialDraft

  const setCurrentDraft = (updater: (prev: TagDraft) => TagDraft) => {
    setDraftByDiv(prev => ({
      ...prev,
      [division]: updater(prev[division] ?? initialDraft),
    }))
  }

  const changes = useMemo(() => diffTagDraft(initialDraft, draft), [initialDraft, draft])
  const duplicates = useMemo(() => findDuplicateTags(draft), [draft])
  const divGraveyard = useMemo(
    () => [...(graveyard?.[division] ?? [])].sort((a, b) => a.tag - b.tag),
    [graveyard, division],
  )
  const graveyardSet = useMemo(() => new Set(divGraveyard.map(g => g.tag)), [divGraveyard])
  const graveyardConflicts = useMemo(() => {
    const hits = new Set<number>()
    for (const val of Object.values(draft)) {
      if (val != null && graveyardSet.has(val)) hits.add(val)
    }
    return hits
  }, [draft, graveyardSet])
  const allDivTagNumbers = useMemo(() => {
    const divPlayerIds = new Set(players.filter(p => p.division === division).map(p => p.id))
    const saved = tags.filter(t => divPlayerIds.has(t.player_id)).map(t => t.tag_number)
    const drafted = Object.values(draft).filter((v): v is number => v != null)
    return [...saved, ...drafted]
  }, [players, tags, division, draft])

  const orderedPlayers = useMemo(() => {
    return [...tagPlayers].sort((a, b) => {
      const ta = draft[a.id]
      const tb = draft[b.id]
      if (ta != null && tb != null) return ta - tb || a.name.localeCompare(b.name)
      if (ta != null) return -1
      if (tb != null) return 1
      return a.name.localeCompare(b.name)
    })
  }, [tagPlayers, draft])

  const handleSwap = (srcId: string, dstId: string) => {
    if (srcId === dstId) return
    setCurrentDraft(prev => swapDraftTags(prev, srcId, dstId))
    setSelectedId(null)
  }

  const handleTapRow = (playerId: string) => {
    if (!selectedId) {
      setSelectedId(playerId)
      return
    }
    if (selectedId === playerId) {
      setSelectedId(null)
      return
    }
    handleSwap(selectedId, playerId)
  }

  const handleManualTag = (playerId: string, raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '') {
      setCurrentDraft(prev => ({ ...prev, [playerId]: null }))
      return
    }
    const n = Math.trunc(Number(trimmed))
    if (!Number.isFinite(n) || n < 1) return
    setCurrentDraft(prev => ({ ...prev, [playerId]: n }))
  }

  const handleSaveAll = async () => {
    if (changes.length === 0) {
      onExit()
      return
    }
    if (duplicates.size > 0) {
      reportError(`Resolve duplicate tag numbers first: ${Array.from(duplicates).map(n => `#${n}`).join(', ')}.`)
      return
    }
    if (graveyardConflicts.size > 0) {
      reportError(`Tag${graveyardConflicts.size === 1 ? '' : 's'} ${Array.from(graveyardConflicts).map(n => `#${n}`).join(', ')} ${graveyardConflicts.size === 1 ? 'is' : 'are'} in the Tag Graveyard. Restore first or pick another tag.`)
      return
    }
    setSaving(true)
    try {
      for (const ch of changes) {
        await onSaveTag(ch.playerId, ch.to)
      }
      setDraftByDiv(prev => {
        const next = { ...prev }
        delete next[division]
        return next
      })
      setSelectedId(null)
      reportInfo(`Updated ${changes.length} ${division === 'M' ? "Men's" : "Women's"} tag assignment${changes.length === 1 ? '' : 's'}.`)
    } catch {
      // saveTag already reported error
    } finally {
      setSaving(false)
    }
  }

  const openReplaceDialog = (player: Player) => {
    const oldTag = draft[player.id] ?? null
    const suggested = nextAvailableTagNumber(allDivTagNumbers, divGraveyard)
    setReplaceModal({
      player,
      oldTag,
      newTagInput: String(suggested),
      note: 'Lost tag',
      chargeFee: true,
      error: '',
    })
  }

  const handleConfirmReplace = async () => {
    if (!replaceModal || !onReplaceTag) return
    const n = Math.trunc(Number(replaceModal.newTagInput.trim()))
    if (!Number.isFinite(n) || n < 1) {
      setReplaceModal(prev => (prev ? { ...prev, error: 'Enter a valid tag number (1 or higher).' } : null))
      return
    }
    if (n === replaceModal.oldTag) {
      setReplaceModal(prev => (prev ? { ...prev, error: `New tag must be different from retired tag #${n}.` } : null))
      return
    }
    if (graveyardSet.has(n)) {
      setReplaceModal(prev => (prev ? { ...prev, error: `Tag #${n} is in the Tag Graveyard. Pick an active number or restore it first.` } : null))
      return
    }
    const existingHolder = tagPlayers.find(p => p.id !== replaceModal.player.id && (draft[p.id] ?? null) === n)
    if (existingHolder) {
      setReplaceModal(prev => (prev ? { ...prev, error: `Tag #${n} is already held by ${existingHolder.name}.` } : null))
      return
    }
    setSaving(true)
    try {
      await onReplaceTag({
        player: replaceModal.player,
        oldTag: replaceModal.oldTag,
        newTag: n,
        chargeFee: replaceModal.chargeFee,
        note: replaceModal.note.trim() || 'Lost tag',
      })
      setDraftByDiv(prev => {
        const cur = prev[division]
        if (!cur) return prev
        return { ...prev, [division]: { ...cur, [replaceModal.player.id]: n } }
      })
      setReplaceModal(null)
    } catch {
      // caller already reported error
    } finally {
      setSaving(false)
    }
  }

  const handleManualRetire = async () => {
    if (!onRetireTag) return
    const n = Math.trunc(Number(retireTagInput.trim()))
    if (!Number.isFinite(n) || n < 1) {
      reportError('Enter a valid tag number to retire.')
      return
    }
    if (graveyardSet.has(n)) {
      reportError(`Tag #${n} is already in the ${division === 'M' ? "Men's" : "Women's"} Tag Graveyard.`)
      return
    }
    const holder = tagPlayers.find(p => (draft[p.id] ?? null) === n)
    if (holder) {
      const ok = await askConfirm(
        `Tag #${n} is currently assigned to ${holder.name}. Remove #${n} from ${holder.name} and move it to the Tag Graveyard?`,
        { title: `Retire Tag #${n}?`, confirmLabel: `Retire #${n}`, danger: true },
      )
      if (!ok) return
    }
    setGraveyardBusy(true)
    try {
      await onRetireTag(
        division,
        {
          tag: n,
          playerName: holder?.name,
          note: retireNoteInput.trim() || 'Taken out of rotation',
          retiredAt: new Date().toISOString().slice(0, 10),
        },
        holder?.id,
      )
      if (holder) {
        setDraftByDiv(prev => {
          const cur = prev[division]
          if (!cur) return prev
          return { ...prev, [division]: { ...cur, [holder.id]: null } }
        })
      }
      setRetireTagInput('')
      setRetireNoteInput('')
    } catch {
      // caller already reported error
    } finally {
      setGraveyardBusy(false)
    }
  }

  const handleRestoreFromGraveyard = async (tagNum: number) => {
    if (!onRestoreTag) return
    const ok = await askConfirm(
      `Restore Tag #${tagNum} back into ${division === 'M' ? "Men's" : "Women's"} active rotation?`,
      { title: `Restore Tag #${tagNum}?`, confirmLabel: `Restore #${tagNum}` },
    )
    if (!ok) return
    setGraveyardBusy(true)
    try {
      await onRestoreTag(division, tagNum)
    } catch {
      // caller already reported error
    } finally {
      setGraveyardBusy(false)
    }
  }

  const menCount = players.filter(p => p.active && p.in_tags && p.division === 'M').length
  const womenCount = players.filter(p => p.active && p.in_tags && p.division === 'W').length

  return (
    <div className="panel panel-pad stack" style={{ gap: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="display" style={{ fontSize: 22 }}>Tag Edit Mode</div>
          <p className="muted" style={{ fontSize: 12, margin: '2px 0 0' }}>
            Drag any player onto another to swap tags — or on mobile, tap one player then tap another to swap. You can also type a tag # directly.
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Seg
            value={division}
            onChange={d => {
              setDivision(d)
              setSelectedId(null)
              setDragId(null)
              setOverId(null)
            }}
            options={[
              { value: 'M', label: "Men's", count: menCount },
              { value: 'W', label: "Women's", count: womenCount },
            ]}
          />
          {changes.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={saving}
              onClick={() => {
                setDraftByDiv(prev => {
                  const next = { ...prev }
                  delete next[division]
                  return next
                })
                setSelectedId(null)
              }}
            >
              <RotateCcw size={13} /> Reset ({changes.length})
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={saving || duplicates.size > 0 || graveyardConflicts.size > 0}
            onClick={() => void handleSaveAll()}
          >
            <Check size={14} />{' '}
            {saving
              ? 'Saving…'
              : changes.length > 0
                ? `Save ${changes.length} Change${changes.length === 1 ? '' : 's'}`
                : 'Done'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={onExit}>
            <X size={14} /> Exit
          </button>
        </div>
      </div>

      {duplicates.size > 0 && (
        <div
          className="panel panel-pad"
          style={{
            borderColor: 'var(--red, #e5484d)',
            background: 'rgba(229, 72, 77, 0.1)',
            fontSize: 13,
          }}
        >
          Duplicate tag numbers in {division === 'M' ? "Men's" : "Women's"}:{' '}
          <strong>{Array.from(duplicates).sort((a, b) => a - b).map(n => `#${n}`).join(', ')}</strong>.
          Fix duplicates before saving.
        </div>
      )}

      {graveyardConflicts.size > 0 && (
        <div
          className="panel panel-pad"
          style={{
            borderColor: 'var(--red, #e5484d)',
            background: 'rgba(229, 72, 77, 0.1)',
            fontSize: 13,
          }}
        >
          Retired Graveyard tag{graveyardConflicts.size === 1 ? '' : 's'} assigned:{' '}
          <strong>{Array.from(graveyardConflicts).sort((a, b) => a - b).map(n => `#${n}`).join(', ')}</strong>.
          Restore {graveyardConflicts.size === 1 ? 'it' : 'them'} from the Tag Graveyard below or choose another number before saving.
        </div>
      )}

      {selectedId && (
        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(232, 111, 44, 0.12)',
            border: '1px solid var(--orange)',
            fontSize: 13,
          }}
        >
          <span>
            <ArrowLeftRight size={13} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--orange)' }} />
            Swapping <strong>{tagPlayers.find(p => p.id === selectedId)?.name}</strong> (
            {draft[selectedId] != null ? `#${draft[selectedId]}` : 'Unassigned'}) — tap another player to swap.
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedId(null)}>
            Cancel
          </button>
        </div>
      )}

      {orderedPlayers.length === 0 ? (
        <div className="muted" style={{ textAlign: 'center', padding: '24px 0', fontSize: 13 }}>
          No active players opted into tags in this division.
        </div>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {orderedPlayers.map(p => {
            const curTag = draft[p.id] ?? null
            const origTag = initialDraft[p.id] ?? null
            const changed = curTag !== origTag
            const isDup = curTag != null && (duplicates.has(curTag) || graveyardConflicts.has(curTag))
            const isSelected = selectedId === p.id
            const isOver = overId === p.id && dragId !== p.id

            return (
              <div
                key={p.id}
                draggable
                onDragStart={e => {
                  setDragId(p.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', p.id)
                }}
                onDragOver={e => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (overId !== p.id) setOverId(p.id)
                }}
                onDragLeave={() => {
                  if (overId === p.id) setOverId(null)
                }}
                onDrop={e => {
                  e.preventDefault()
                  const src = dragId || e.dataTransfer.getData('text/plain')
                  setDragId(null)
                  setOverId(null)
                  if (src && src !== p.id) handleSwap(src, p.id)
                }}
                onDragEnd={() => {
                  setDragId(null)
                  setOverId(null)
                }}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 12px',
                  borderRadius: 8,
                  cursor: 'grab',
                  background: isSelected || isOver
                    ? 'rgba(232, 111, 44, 0.14)'
                    : isDup
                      ? 'rgba(229, 72, 77, 0.1)'
                      : 'var(--surface-2)',
                  border: `1px solid ${
                    isSelected || isOver
                      ? 'var(--orange)'
                      : isDup
                        ? 'var(--red, #e5484d)'
                        : changed
                          ? 'var(--teal)'
                          : 'var(--line)'
                  }`,
                  opacity: dragId === p.id ? 0.5 : 1,
                }}
              >
                <div
                  className="row"
                  style={{ gap: 10, alignItems: 'center', flex: 1, minWidth: 0, cursor: 'pointer' }}
                  onClick={() => handleTapRow(p.id)}
                >
                  <GripVertical size={16} className="faint" style={{ flex: 'none' }} />
                  <span
                    className={`chip num ${curTag != null ? 'chip-tag' : ''}`}
                    style={{ minWidth: 46, justifyContent: 'center', fontWeight: 700 }}
                  >
                    {curTag != null ? `#${curTag}` : '—'}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="strong" style={{ fontSize: 14, overflowWrap: 'break-word' }}>
                      {p.name}
                    </div>
                    {changed && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        Was {origTag != null ? `#${origTag}` : 'Unassigned'} →{' '}
                        <strong style={{ color: 'var(--teal)' }}>{curTag != null ? `#${curTag}` : 'Unassigned'}</strong>
                      </div>
                    )}
                  </div>
                </div>

                <div className="row" style={{ gap: 6, alignItems: 'center', flex: 'none' }}>
                  <input
                    type="number"
                    min={1}
                    inputMode="numeric"
                    aria-label={`Tag number for ${p.name}`}
                    className="input num"
                    placeholder="Out"
                    style={{ width: 62, height: 30, textAlign: 'center', padding: '0 6px' }}
                    value={curTag ?? ''}
                    onChange={e => handleManualTag(p.id, e.target.value)}
                  />
                  {curTag != null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 30, fontSize: 11, padding: '0 8px' }}
                      onClick={() => setCurrentDraft(prev => ({ ...prev, [p.id]: null }))}
                      title={`Take tag #${curTag} out of play (lost / unassigned)`}
                    >
                      Out
                    </button>
                  )}
                  {onReplaceTag && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 30, fontSize: 11, padding: '0 8px', color: 'var(--orange)' }}
                      onClick={() => openReplaceDialog(p)}
                      title={`Retire ${curTag != null ? `#${curTag}` : 'old tag'} and buy a ${money(replacementPrice)} replacement tag`}
                    >
                      <RefreshCw size={11} /> Replace ({money(replacementPrice)})
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ height: 30, fontSize: 11 }}
                    onClick={() => handleTapRow(p.id)}
                    title="Tap two players to swap tags"
                  >
                    <ArrowLeftRight size={12} /> {isSelected ? 'Pick target' : 'Swap'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Tag Graveyard Section */}
      {(onRetireTag || onRestoreTag || divGraveyard.length > 0) && (
        <div
          className="panel panel-pad stack"
          style={{
            gap: 12,
            marginTop: 6,
            background: 'var(--surface-1)',
            borderColor: 'var(--line-strong)',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <Skull size={15} style={{ color: 'var(--text-2)' }} />
                <span className="display" style={{ fontSize: 18 }}>
                  Tag Graveyard ({division === 'M' ? "Men's" : "Women's"})
                </span>
                <span className="chip">{divGraveyard.length}</span>
              </div>
              <p className="muted" style={{ fontSize: 12, margin: '2px 0 0' }}>
                Tags taken out of rotation (lost, broken, or retired). Replacement tags charge {money(replacementPrice)} to the Tag Fund.
              </p>
            </div>
          </div>

          {onRetireTag && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                className="input num"
                placeholder="Tag #"
                aria-label="Tag number to retire"
                style={{ width: 80, height: 32 }}
                value={retireTagInput}
                onChange={e => setRetireTagInput(e.target.value)}
              />
              <input
                type="text"
                className="input"
                placeholder="Reason / note (optional, e.g. Lost)"
                aria-label="Reason for retiring tag"
                style={{ flex: 1, minWidth: 180, height: 32 }}
                value={retireNoteInput}
                onChange={e => setRetireNoteInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && void handleManualRetire()}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={graveyardBusy || !retireTagInput.trim()}
                onClick={() => void handleManualRetire()}
              >
                <Plus size={13} /> Retire Tag
              </button>
            </div>
          )}

          {divGraveyard.length === 0 ? (
            <div className="muted" style={{ fontSize: 12, padding: '4px 0' }}>
              No retired tags in {division === 'M' ? "Men's" : "Women's"} yet.
            </div>
          ) : (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {divGraveyard.map(item => (
                <div
                  key={item.tag}
                  className="row"
                  style={{
                    gap: 8,
                    alignItems: 'center',
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <span
                    className="chip num"
                    style={{ fontWeight: 700, textDecoration: 'line-through', opacity: 0.8 }}
                  >
                    #{item.tag}
                  </span>
                  <div style={{ fontSize: 12, lineHeight: 1.25 }}>
                    {item.playerName && <div className="strong">{item.playerName}</div>}
                    <div className="muted">
                      {[item.note, item.retiredAt].filter(Boolean).join(' · ') || 'Retired'}
                    </div>
                  </div>
                  {onRestoreTag && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                      disabled={graveyardBusy}
                      onClick={() => void handleRestoreFromGraveyard(item.tag)}
                      title={`Restore #${item.tag} back into rotation`}
                    >
                      <RotateCcw size={11} /> Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {replaceModal && (
        <Dialog
          title={`Replace Tag — ${replaceModal.player.name}`}
          onClose={() => !saving && setReplaceModal(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setReplaceModal(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleConfirmReplace()}>
                {saving
                  ? 'Saving…'
                  : replaceModal.oldTag != null
                    ? `Retire #${replaceModal.oldTag} → Issue #${replaceModal.newTagInput || '?'}${replaceModal.chargeFee ? ` (+${money(replacementPrice)})` : ''}`
                    : `Issue #${replaceModal.newTagInput || '?'}${replaceModal.chargeFee ? ` (+${money(replacementPrice)})` : ''}`}
              </button>
            </>
          }
        >
          <div className="stack" style={{ gap: 12 }}>
            {replaceModal.oldTag != null ? (
              <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                Tag <strong>#{replaceModal.oldTag}</strong> will be moved to the{' '}
                <strong>{division === 'M' ? "Men's" : "Women's"} Tag Graveyard</strong> (out of rotation) and replaced with a new tag number below.
              </p>
            ) : (
              <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                Issue a replacement tag number to <strong>{replaceModal.player.name}</strong>.
              </p>
            )}
            <div className="field">
              <label htmlFor="replace-tag-number">New Tag Number</label>
              <input
                id="replace-tag-number"
                type="number"
                min={1}
                inputMode="numeric"
                className="input num"
                value={replaceModal.newTagInput}
                onChange={e => setReplaceModal(prev => (prev ? { ...prev, newTagInput: e.target.value, error: '' } : null))}
              />
            </div>
            <div className="field">
              <label htmlFor="replace-tag-note">Graveyard Note</label>
              <input
                id="replace-tag-note"
                type="text"
                className="input"
                placeholder="Lost tag"
                value={replaceModal.note}
                onChange={e => setReplaceModal(prev => (prev ? { ...prev, note: e.target.value } : null))}
              />
            </div>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div className="strong" style={{ fontSize: 13 }}>Charge {money(replacementPrice)} to Tag Fund</div>
                <div className="muted" style={{ fontSize: 11 }}>
                  Posts +{money(replacementPrice)} replacement tag fee into the season Tag Fund ledger.
                </div>
              </div>
              <Toggle
                on={replaceModal.chargeFee}
                onChange={v => setReplaceModal(prev => (prev ? { ...prev, chargeFee: v } : null))}
                label={`Charge ${money(replacementPrice)} replacement tag fee`}
              />
            </div>
            {replaceModal.error && <small className="field-error">{replaceModal.error}</small>}
          </div>
        </Dialog>
      )}
    </div>
  )
}
