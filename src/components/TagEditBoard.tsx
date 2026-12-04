import { useMemo, useState } from 'react'
import { ArrowLeftRight, Check, GripVertical, RotateCcw, X } from 'lucide-react'
import { Seg } from './ui'
import { reportError, reportInfo } from '../lib/notify'
import { diffTagDraft, findDuplicateTags, swapDraftTags, type TagDraft } from '../lib/tag-edit'
import type { Division, Player, Tag } from '../lib/types'

interface TagEditBoardProps {
  players: readonly Player[]
  tags: readonly Tag[]
  initialDivision: Division
  onSaveTag: (playerId: string, tagNumber: number | null) => Promise<void>
  onExit: () => void
}

export default function TagEditBoard({
  players,
  tags,
  initialDivision,
  onSaveTag,
  onExit,
}: TagEditBoardProps) {
  const [division, setDivision] = useState<Division>(initialDivision)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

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
            disabled={saving || duplicates.size > 0}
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
            const isDup = curTag != null && duplicates.has(curTag)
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
    </div>
  )
}
