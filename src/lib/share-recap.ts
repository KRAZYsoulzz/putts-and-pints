import { fmtDate, money, ordinal } from '../components/ui'
import { bonusPayoutsByEntry, type DivisionResult } from './money'
import { cents } from './scoring'
import {
  evaluateSpecialPlayoff,
  formatSpecialTeamName,
  formatToPar,
  rankSpecialTeams,
  resolveAcePayouts,
  specialEventMoney,
  type SpecialEvent,
} from './special-events'
import { AWARD_LABEL, type Division, type LedgerRow, type PPEvent, type Player } from './types'

function medalForPlace(place: number, tied: boolean): string {
  if (place === 1) return tied ? '🥇 T1st' : '🥇 1st'
  if (place === 2) return tied ? '🥈 T2nd' : '🥈 2nd'
  if (place === 3) return tied ? '🥉 T3rd' : '🥉 3rd'
  return tied ? `T${ordinal(place)}` : ordinal(place)
}

/**
 * Formats a Special Event (e.g. Black Friday Draw Dubs) into a ready-to-post
 * social media recap with standings, payouts, extra-holes playoff summary, and Ace/CTP.
 */
export function formatSpecialEventRecap(event: SpecialEvent): string {
  const finances = specialEventMoney(event.participants, event.config)
  const rankings = rankSpecialTeams(event.teams, event.courseHoles, event.payoutPlaces)
  const participantMap = new Map(event.participants.map(p => [p.id, p]))
  const teamById = new Map(event.teams.map(t => [t.id, t]))
  const acePayouts = resolveAcePayouts(finances.acePot, event.aceResolution)
  const playoffEval = event.playoff ? evaluateSpecialPlayoff(event.playoff) : null
  const playoffHoleCount = playoffEval?.holeSummaries.filter(h => h.complete).length ?? 0

  const teamName = (teamId: string) => {
    const t = teamById.get(teamId)
    return t ? formatSpecialTeamName(t, participantMap) : 'Unknown'
  }

  const lines: string[] = []
  lines.push(`🏆 ${event.name} — Results!`)
  const metaParts = [`📅 ${fmtDate(event.eventDate)}`]
  if (event.location?.trim()) metaParts.push(`📍 ${event.location.trim()}`)
  lines.push(metaParts.join(' · '))
  lines.push(
    `👥 ${finances.participantCount} player${finances.participantCount === 1 ? '' : 's'} · ${event.teams.length} team${event.teams.length === 1 ? '' : 's'} · 💰 ${money(finances.payoutPurse)} Payout Purse`,
  )
  lines.push('')

  lines.push('📋 Final Standings:')
  for (const row of rankings.leaderboard) {
    if (row.place <= 0) continue
    const name = formatSpecialTeamName(row.team, participantMap)
    const scorePart = row.summary.isFinished
      ? `${formatToPar(row.summary.toPar)} (${row.summary.officialTotal18})`
      : `${formatToPar(row.summary.toPar)} (Thru ${row.summary.thru})`
    let payoutPart = ''
    if (row.payout > 0) {
      const perPlayer =
        row.team.participantIds.length > 1
          ? ` (${money(cents(row.payout / row.team.participantIds.length))} ea)`
          : ''
      payoutPart = ` · ${money(row.payout)}${perPlayer}`
    }
    const playoffNote =
      playoffEval?.winnerTeamId === row.team.id && playoffHoleCount > 0
        ? ` — Won in ${playoffHoleCount}-hole playoff`
        : ''
    lines.push(`${medalForPlace(row.place, row.tied)}: ${name} — ${scorePart}${payoutPart}${playoffNote}`)
  }

  if (event.playoff && playoffEval && playoffEval.holeSummaries.some(h => h.complete)) {
    lines.push('')
    lines.push('🎯 Playoff (Extra-Holes Sudden Death):')
    for (const hs of playoffEval.holeSummaries) {
      if (!hs.complete) continue
      const holeObj = event.playoff.holes.find(h => h.holeNumber === hs.holeNumber)
      if (hs.allTied) {
        const sampleScore = holeObj?.scores[hs.activeTeamIds[0]]
        lines.push(`• Hole ${hs.holeNumber}: All tied${sampleScore != null ? ` (${sampleScore})` : ''} — everyone advances`)
      } else if (
        playoffEval.winnerTeamId &&
        hs.activeTeamIds.includes(playoffEval.winnerTeamId) &&
        hs.activeTeamIds.length - hs.eliminatedTeamIds.length === 1
      ) {
        const winScore = holeObj?.scores[playoffEval.winnerTeamId]
        lines.push(
          `• Hole ${hs.holeNumber}: ${teamName(playoffEval.winnerTeamId)} wins${winScore != null ? ` with a ${winScore}` : ''}!`,
        )
      } else {
        const elimNames = hs.eliminatedTeamIds.map(id => {
          const sc = holeObj?.scores[id]
          return `${teamName(id)}${sc != null ? ` (${sc})` : ''}`
        })
        lines.push(`• Hole ${hs.holeNumber}: ${elimNames.join(', ')} eliminated`)
      }
    }
  }

  const extras: string[] = []
  if (finances.acePot > 0) {
    if (acePayouts.length > 0) {
      const label = event.aceResolution.mode === 'ace' ? '💥 Ace Pot' : '🎯 CTP (Ace Pot)'
      const winners = acePayouts
        .map(w => `${participantMap.get(w.participantId)?.name ?? 'Unknown'} (${money(w.amount)})`)
        .join(', ')
      extras.push(`${label}: ${winners}`)
    } else {
      extras.push(`💥 Ace Pot: ${money(finances.acePot)} (Pending)`)
    }
  }
  if (finances.courseFund > 0) {
    extras.push(`🌳 ${event.config.courseFundLabel}: ${money(finances.courseFund)}`)
  }
  if (extras.length > 0) {
    lines.push('')
    lines.push(...extras)
  }

  lines.push('')
  lines.push('Thanks everyone for coming out to Putts & Pints! 🍻🥏')
  return lines.join('\n')
}

export interface PuttNightDivisionRecapInput {
  division: Division
  result: DivisionResult
  isClosed: boolean
  postedLedger: readonly LedgerRow[]
}

/**
 * Formats a regular Putt Night event (Men's & Women's) into a ready-to-post
 * social media recap with standings, cash payouts (place + bonuses), and bonus winners.
 */
export function formatPuttNightRecap(params: {
  event: PPEvent
  playerById: Map<string, Player>
  divisions: readonly PuttNightDivisionRecapInput[]
}): string {
  const { event, playerById, divisions } = params
  const eventTitle = event.name?.trim() ? `Putts & Pints — ${event.name.trim()}` : 'Putts & Pints'
  const mCount = divisions.find(d => d.division === 'M')?.result.ranked.length ?? 0
  const wCount = divisions.find(d => d.division === 'W')?.result.ranked.length ?? 0
  const totalPlayers = mCount + wCount

  const lines: string[] = []
  lines.push(`🏆 ${eventTitle} Results!`)
  const countBreakdown =
    mCount > 0 && wCount > 0 ? ` (${mCount} Men · ${wCount} Women)` : ''
  lines.push(`📅 ${fmtDate(event.event_date)} · 👥 ${totalPlayers} player${totalPlayers === 1 ? '' : 's'}${countBreakdown}`)

  for (const div of divisions) {
    if (div.result.ranked.length === 0) continue
    const label = div.division === 'M' ? "Men's Division" : "Women's Division"
    const entryById = new Map(div.result.ranked.map(r => [r.entry.id, r.entry]))

    const previewBonus = bonusPayoutsByEntry(div.result.bonuses)
    const postedBonusByPlayer = new Map<string, number>()
    if (div.isClosed) {
      for (const row of div.postedLedger) {
        if (row.division === div.division && row.kind === 'bonus_payout' && row.player_id) {
          postedBonusByPlayer.set(
            row.player_id,
            cents((postedBonusByPlayer.get(row.player_id) ?? 0) + Math.abs(Number(row.amount || 0))),
          )
        }
      }
    }

    // Count ties per place
    const placeCounts = new Map<number, number>()
    for (const r of div.result.ranked) {
      const p = div.isClosed ? (r.entry.place ?? 0) : r.place
      if (p > 0) placeCounts.set(p, (placeCounts.get(p) ?? 0) + 1)
    }

    lines.push('')
    lines.push(`🥏 ${label} (${div.result.ranked.length} player${div.result.ranked.length === 1 ? '' : 's'})`)

    for (const r of div.result.ranked) {
      const ent = r.entry
      const place = div.isClosed ? (ent.place ?? 0) : r.place
      if (place <= 0) continue
      const placeAmt = div.isClosed ? Number(ent.payout || 0) : (div.result.payouts.get(ent.id) ?? 0)
      const bonusAmt = div.isClosed
        ? (postedBonusByPlayer.get(ent.player_id) ?? 0)
        : (previewBonus.get(ent.id) ?? 0)
      const totalCash = cents(placeAmt + bonusAmt)

      // Include all cash winners, all finalists, and top 5
      if (totalCash <= 0 && !ent.made_final && place > 5) continue

      const name = playerById.get(ent.player_id)?.name ?? 'Unknown'
      const tied = (placeCounts.get(place) ?? 0) > 1
      const scorePart = r.totals.total != null ? `${r.totals.total} pts` : '—'
      let cashPart = ''
      if (totalCash > 0) {
        if (bonusAmt > 0 && placeAmt > 0) {
          cashPart = ` · ${money(totalCash)} (${money(placeAmt)} + ${money(bonusAmt)} bonus)`
        } else if (bonusAmt > 0) {
          cashPart = ` · ${money(bonusAmt)} bonus`
        } else {
          cashPart = ` · ${money(placeAmt)}`
        }
      }
      lines.push(`${medalForPlace(place, tied)}: ${name} — ${scorePart}${cashPart}`)
    }

    if (div.result.bonuses.length > 0) {
      const bonusParts = div.result.bonuses.map(b => {
        const names = b.entryIds
          .map(eid => {
            const ent = entryById.get(eid)
            return ent ? (playerById.get(ent.player_id)?.name ?? 'Unknown') : null
          })
          .filter((n): n is string => Boolean(n))
        const amt = b.each > 0 ? ` (${money(b.each)}${b.entryIds.length > 1 ? ' ea' : ''})` : ''
        return `${AWARD_LABEL[b.type]}: ${names.join(', ')}${amt}`
      })
      lines.push(`✨ Bonuses: ${bonusParts.join(' · ')}`)
    }
  }

  lines.push('')
  lines.push('Thanks everyone for coming out! See you next time at Putts & Pints! 🍻🥏')
  return lines.join('\n')
}

export interface RecapGraphicRow {
  place: number
  placeLabel: string
  name: string
  subtext?: string
  score: string
  payout?: string
}

export interface RecapGraphicSection {
  title: string
  subtitle?: string
  rows: RecapGraphicRow[]
  footnote?: string
}

export interface RecapGraphicData {
  eyebrow: string
  title: string
  subtitle: string
  badges: string[]
  sections: RecapGraphicSection[]
  footerHighlights: string[]
  filename: string
}

function slugifyFilename(name: string, date: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${clean || 'putts-and-pints'}-${date}-standings.png`
}

export function buildSpecialEventGraphicData(event: SpecialEvent): RecapGraphicData {
  const finances = specialEventMoney(event.participants, event.config)
  const rankings = rankSpecialTeams(event.teams, event.courseHoles, event.payoutPlaces)
  const participantMap = new Map(event.participants.map(p => [p.id, p]))
  const acePayouts = resolveAcePayouts(finances.acePot, event.aceResolution)
  const playoffEval = event.playoff ? evaluateSpecialPlayoff(event.playoff) : null
  const playoffHoleCount = playoffEval?.holeSummaries.filter(h => h.complete).length ?? 0

  const rows: RecapGraphicRow[] = []
  for (const row of rankings.leaderboard) {
    if (row.place <= 0) continue
    const name = formatSpecialTeamName(row.team, participantMap)
    const score = row.summary.isFinished
      ? `${formatToPar(row.summary.toPar)} (${row.summary.officialTotal18})`
      : `${formatToPar(row.summary.toPar)} (T${row.summary.thru})`
    let payout: string | undefined
    if (row.payout > 0) {
      const perPlayer =
        row.team.participantIds.length > 1
          ? ` · ${money(cents(row.payout / row.team.participantIds.length))} ea`
          : ''
      payout = `${money(row.payout)}${perPlayer}`
    }
    const subtext =
      playoffEval?.winnerTeamId === row.team.id && playoffHoleCount > 0
        ? `Won in ${playoffHoleCount}-hole sudden-death playoff`
        : playoffEval?.eliminatedOnHole[row.team.id] != null
          ? `Playoff · Out Hole ${playoffEval.eliminatedOnHole[row.team.id]}`
          : undefined

    rows.push({
      place: row.place,
      placeLabel: row.tied ? `T${row.place}` : ordinal(row.place),
      name,
      subtext,
      score,
      payout,
    })
  }

  const footerHighlights: string[] = []
  if (finances.acePot > 0) {
    if (acePayouts.length > 0) {
      const label = event.aceResolution.mode === 'ace' ? 'Ace Pot' : 'CTP (Ace Pot)'
      const winners = acePayouts
        .map(w => `${participantMap.get(w.participantId)?.name ?? 'Unknown'} (${money(w.amount)})`)
        .join(', ')
      footerHighlights.push(`${label}: ${winners}`)
    } else {
      footerHighlights.push(`Ace Pot: ${money(finances.acePot)} (Pending)`)
    }
  }
  if (finances.courseFund > 0) {
    footerHighlights.push(`${event.config.courseFundLabel}: ${money(finances.courseFund)}`)
  }

  const subtitleParts = [fmtDate(event.eventDate)]
  if (event.location?.trim()) subtitleParts.push(event.location.trim())

  return {
    eyebrow: 'PUTTS & PINTS · SPECIAL EVENT RESULTS',
    title: event.name,
    subtitle: subtitleParts.join(' · '),
    badges: [
      `${finances.participantCount} Players`,
      `${event.teams.length} Teams`,
      `${money(finances.payoutPurse)} Purse`,
    ],
    sections: [
      {
        title: 'Final Standings',
        rows,
      },
    ],
    footerHighlights,
    filename: slugifyFilename(event.name, event.eventDate),
  }
}

export function buildPuttNightGraphicData(params: {
  event: PPEvent
  playerById: Map<string, Player>
  divisions: readonly PuttNightDivisionRecapInput[]
}): RecapGraphicData {
  const { event, playerById, divisions } = params
  const eventTitle = event.name?.trim() || 'Putt Night'
  const mCount = divisions.find(d => d.division === 'M')?.result.ranked.length ?? 0
  const wCount = divisions.find(d => d.division === 'W')?.result.ranked.length ?? 0
  const totalPlayers = mCount + wCount

  const sections: RecapGraphicSection[] = []
  const footerHighlights: string[] = []

  for (const div of divisions) {
    if (div.result.ranked.length === 0) continue
    const label = div.division === 'M' ? "Men's Division" : "Women's Division"
    const entryById = new Map(div.result.ranked.map(r => [r.entry.id, r.entry]))
    const previewBonus = bonusPayoutsByEntry(div.result.bonuses)
    const postedBonusByPlayer = new Map<string, number>()
    if (div.isClosed) {
      for (const row of div.postedLedger) {
        if (row.division === div.division && row.kind === 'bonus_payout' && row.player_id) {
          postedBonusByPlayer.set(
            row.player_id,
            cents((postedBonusByPlayer.get(row.player_id) ?? 0) + Math.abs(Number(row.amount || 0))),
          )
        }
      }
    }

    const placeCounts = new Map<number, number>()
    for (const r of div.result.ranked) {
      const p = div.isClosed ? (r.entry.place ?? 0) : r.place
      if (p > 0) placeCounts.set(p, (placeCounts.get(p) ?? 0) + 1)
    }

    const rows: RecapGraphicRow[] = []
    for (const r of div.result.ranked) {
      const ent = r.entry
      const place = div.isClosed ? (ent.place ?? 0) : r.place
      if (place <= 0) continue
      const placeAmt = div.isClosed ? Number(ent.payout || 0) : (div.result.payouts.get(ent.id) ?? 0)
      const bonusAmt = div.isClosed
        ? (postedBonusByPlayer.get(ent.player_id) ?? 0)
        : (previewBonus.get(ent.id) ?? 0)
      const totalCash = cents(placeAmt + bonusAmt)
      if (totalCash <= 0 && !ent.made_final && place > 5) continue

      const tied = (placeCounts.get(place) ?? 0) > 1
      let payout: string | undefined
      if (totalCash > 0) {
        payout =
          bonusAmt > 0 && placeAmt > 0
            ? `${money(totalCash)} (${money(placeAmt)} + ${money(bonusAmt)})`
            : bonusAmt > 0
              ? `${money(bonusAmt)} bonus`
              : money(placeAmt)
      }

      rows.push({
        place,
        placeLabel: tied ? `T${place}` : ordinal(place),
        name: playerById.get(ent.player_id)?.name ?? 'Unknown',
        score: r.totals.total != null ? `${r.totals.total} pts` : '—',
        payout,
      })
    }

    let footnote: string | undefined
    if (div.result.bonuses.length > 0) {
      const parts = div.result.bonuses.map(b => {
        const names = b.entryIds
          .map(eid => {
            const ent = entryById.get(eid)
            return ent ? (playerById.get(ent.player_id)?.name ?? 'Unknown') : null
          })
          .filter((n): n is string => Boolean(n))
        const amt = b.each > 0 ? ` (${money(b.each)}${b.entryIds.length > 1 ? ' ea' : ''})` : ''
        return `${AWARD_LABEL[b.type]}: ${names.join(', ')}${amt}`
      })
      footnote = `Bonuses · ${parts.join(' · ')}`
    }

    sections.push({
      title: label,
      subtitle: `${div.result.ranked.length} players`,
      rows,
      footnote,
    })
  }

  const badges = [`${totalPlayers} Players`]
  if (mCount > 0) badges.push(`${mCount} Men`)
  if (wCount > 0) badges.push(`${wCount} Women`)

  return {
    eyebrow: 'PUTTS & PINTS · OFFICIAL RESULTS',
    title: eventTitle,
    subtitle: fmtDate(event.event_date),
    badges,
    sections,
    footerHighlights,
    filename: slugifyFilename(eventTitle, event.event_date),
  }
}
