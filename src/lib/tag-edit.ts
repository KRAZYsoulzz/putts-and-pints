import { supabase } from './supabase'

export type TagDraft = Record<string, number | null>

/**
 * Swaps or moves tag numbers between two players in a tag edit draft.
 * - If both players hold tags: swaps their tag numbers.
 * - If only source holds a tag: moves it to target and clears source.
 * - If only target holds a tag: moves it to source and clears target.
 */
export function swapDraftTags(
  draft: Readonly<TagDraft>,
  sourcePlayerId: string,
  targetPlayerId: string,
): TagDraft {
  if (sourcePlayerId === targetPlayerId) return { ...draft }
  const srcTag = draft[sourcePlayerId] ?? null
  const dstTag = draft[targetPlayerId] ?? null
  return {
    ...draft,
    [sourcePlayerId]: dstTag,
    [targetPlayerId]: srcTag,
  }
}

/** Returns tag numbers that appear more than once in the draft. */
export function findDuplicateTags(draft: Readonly<TagDraft>): Set<number> {
  const counts = new Map<number, number>()
  for (const val of Object.values(draft)) {
    if (val == null) continue
    counts.set(val, (counts.get(val) ?? 0) + 1)
  }
  const dups = new Set<number>()
  for (const [tag, count] of counts) {
    if (count > 1) dups.add(tag)
  }
  return dups
}

/** Returns only the players whose draft tag differs from their initial saved tag. */
export function diffTagDraft(
  initial: Readonly<TagDraft>,
  draft: Readonly<TagDraft>,
): Array<{ playerId: string; from: number | null; to: number | null }> {
  const out: Array<{ playerId: string; from: number | null; to: number | null }> = []
  const ids = new Set([...Object.keys(initial), ...Object.keys(draft)])
  for (const playerId of ids) {
    const from = initial[playerId] ?? null
    const to = draft[playerId] ?? null
    if (from !== to) out.push({ playerId, from, to })
  }
  return out
}

/** Builds a season-wide `tag_fund` ledger row for a player's tag buy-in. */
export function buildTagSaleLedgerRow(params: {
  seasonId: string
  amount: number
  playerId?: string | null
  eventId?: string | null
  note: string
}) {
  return {
    season_id: params.seasonId,
    event_id: params.eventId ?? null,
    player_id: params.playerId ?? null,
    division: null,
    fund: 'tag_fund' as const,
    kind: 'tag_sale' as const,
    amount: params.amount,
    note: params.note,
  }
}

/** Inserts a `tag_sale` row into the `tag_fund` ledger. */
export async function insertTagSaleLedger(params: {
  seasonId: string
  amount: number
  playerId?: string | null
  eventId?: string | null
  note: string
}): Promise<void> {
  const { error } = await supabase.from('pp_ledger').insert(buildTagSaleLedgerRow(params))
  if (error) throw new Error(error.message)
}

/** Computes how much in tag buy-in revenue is missing from the `tag_fund` ledger. */
export function missingTagSaleAmount(
  inTagsCount: number,
  tagPrice: number,
  ledger: ReadonlyArray<{ fund: string; kind: string; amount: number }>,
): { expected: number; logged: number; missing: number; missingCount: number } {
  const expected = Math.max(0, inTagsCount) * Math.max(0, tagPrice)
  const logged = ledger
    .filter(r => r.fund === 'tag_fund' && r.kind === 'tag_sale')
    .reduce((sum, r) => sum + Number(r.amount || 0), 0)
  const missing = Math.max(0, expected - logged)
  const missingCount = tagPrice > 0 ? Math.round(missing / tagPrice) : 0
  return { expected, logged, missing, missingCount }
}
