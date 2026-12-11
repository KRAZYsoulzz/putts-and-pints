import { useState } from 'react'
import { Check, RotateCcw, Save } from 'lucide-react'
import { askConfirm, messageOf } from '../lib/notify'
import { useData, must } from '../lib/store'
import { supabase } from '../lib/supabase'
import { DEFAULT_SETTINGS } from '../lib/settings'
import type { Fund, Settings } from '../lib/types'
import { MoneyInput, PageHead, Toggle } from '../components/ui'

export default function SettingsPage() {
  const { season, settings: initialSettings, isAdmin, loading, reload } = useData()
  const [draft, setDraft] = useState<Settings | null>(null)
  const form = draft ?? initialSettings
  const setForm = (updater: Settings | ((prev: Settings) => Settings)) => {
    setDraft(prev => (typeof updater === 'function' ? updater(prev ?? initialSettings) : updater))
  }
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')

  const handleSave = async () => {
    if (!season) {
      setSaveError('Create or activate a season before saving settings.')
      return
    }
    setSaveError('')
    try {
      await must(
        supabase
          .from('pp_seasons')
          .update({ settings: form })
          .eq('id', season.id),
      )
    } catch (err) {
      setSaveError(messageOf(err))
      return
    }
    await reload()
    setDraft(null)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const handleResetDefaults = async () => {
    const ok = await askConfirm('Reset all settings to the default tournament rules?', { title: 'Reset settings', confirmLabel: 'Reset', danger: true })
    if (ok) setForm(DEFAULT_SETTINGS)
  }

  return (
    <div className="settings-page">
      <PageHead eyebrow="Tournament Rules & Configuration" title="Season Settings">
        {isAdmin && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={handleResetDefaults}>
              <RotateCcw size={14} /> Reset Defaults
            </button>
            <button className="btn btn-primary" disabled={loading || !season} onClick={handleSave}>
              {saved ? <Check size={16} /> : <Save size={16} />}
              {saved ? 'Saved!' : 'Save Settings'}
            </button>
          </div>
        )}
      </PageHead>
      {saveError && <small className="field-error">{saveError}</small>}

      <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 20 }}>
        {/* Entry & Pot Finances */}
        <div className="panel panel-pad stack">
          <div className="eyebrow">Entry &amp; Finances</div>

          <label className="field">
            <span>Entry Fee ($)</span>
            <MoneyInput
              value={form.entryFee}
              onChange={(v) => setForm((s) => ({ ...s, entryFee: v }))}
            />
            <small>Default $10 per player</small>
          </label>

          <label className="field">
            <span>Perfect Round Pot Share ($)</span>
            <MoneyInput
              value={form.perfectRoundShare}
              onChange={(v) => setForm((s) => ({ ...s, perfectRoundShare: v }))}
            />
            <small>Default $2 subtracted from entry towards the Perfect Round pot</small>
          </label>

          <label className="field">
            <span>Bar Match Percentage (%)</span>
            <input
              className="input num"
              type="number"
              value={form.barMatchPct}
              onChange={(e) =>
                setForm((s) => ({ ...s, barMatchPct: parseFloat(e.target.value) || 0 }))
              }
            />
            <small>Default 50% match of total entry fees by the bar</small>
          </label>

          <label className="field">
            <span>Bar Match Cap ($ per event)</span>
            <MoneyInput
              value={form.barMatchCap}
              onChange={(v) => setForm((s) => ({ ...s, barMatchCap: v }))}
            />
            <small>Default $150. The bar never matches more than this per event, both divisions combined</small>
          </label>

          <label className="field">
            <span>Perfect Round Pot Cap ($)</span>
            <MoneyInput
              value={form.perfectRoundCap}
              onChange={(v) => setForm((s) => ({ ...s, perfectRoundCap: v }))}
            />
            <small>Default $250. Dollars past cap flow to the Backup Pot</small>
          </label>

          <label className="field">
            <span>Tag Price ($)</span>
            <MoneyInput
              value={form.tagPrice}
              onChange={(v) => setForm((s) => ({ ...s, tagPrice: v }))}
            />
            <small>One-time $20 fee going to the Tag Fund</small>
          </label>
        </div>

        {/* Bonus Amounts */}
        <div className="panel panel-pad stack">
          <div className="eyebrow">Bonus Awards ($)</div>

          <label className="field">
            <span>Perfect 5 Bonus ($)</span>
            <MoneyInput
              value={form.bonus.perfect5}
              onChange={(v) =>
                setForm((s) => ({ ...s, bonus: { ...s.bonus, perfect5: v } }))
              }
            />
            <small>Basket 1 all 5 stations made (both discs)</small>
          </label>

          <label className="field">
            <span>Perfect 4 Bonus ($)</span>
            <MoneyInput
              value={form.bonus.perfect4}
              onChange={(v) =>
                setForm((s) => ({ ...s, bonus: { ...s.bonus, perfect4: v } }))
              }
            />
            <small>Basket 2 all 4 stations made (both discs)</small>
          </label>

          <label className="field">
            <span>High Score Record Bonus ($)</span>
            <MoneyInput
              value={form.bonus.highScore}
              onChange={(v) =>
                setForm((s) => ({ ...s, bonus: { ...s.bonus, highScore: v } }))
              }
            />
            <small>Awarded when beating the division season high score (tied does not count)</small>
          </label>
        </div>

        {/* Ties & Cut Configuration */}
        <div className="panel panel-pad stack">
          <div className="eyebrow">Tiebreaks &amp; Final 9 Cut</div>

          <label className="field">
            <span>Placement Ties Handling</span>
            <select
              className="select"
              value={form.ties.placement}
              onChange={(e) =>
                setForm((s) => ({
                  ...s,
                  ties: { ...s.ties, placement: e.target.value as any },
                }))
              }
            >
              <option value="split">Split Evenly (Share place &amp; average payouts/points)</option>
              <option value="playoff">Playoff (Manual tiebreak input by Les)</option>
              <option value="countback">Countback (Auto-break by Final 9, Round 2, Round 1)</option>
            </select>
          </label>

          <label className="field">
            <span>Final 9 Cut Line Ties</span>
            <select
              className="select"
              value={form.ties.cut}
              onChange={(e) =>
                setForm((s) => ({
                  ...s,
                  ties: { ...s.ties, cut: e.target.value as any },
                }))
              }
            >
              <option value="include">Include All Tied at Cut Line</option>
              <option value="playoff">Playoff for Final Spot</option>
              <option value="countback">Countback</option>
            </select>
          </label>

          <label className="field">
            <span>Cut Calculation Rounding</span>
            <select
              className="select"
              value={form.cutRounding}
              onChange={(e) =>
                setForm((s) => ({ ...s, cutRounding: e.target.value as any }))
              }
            >
              <option value="down">Round Down (e.g. 13 players → 6 advance)</option>
              <option value="up">Round Up (e.g. 13 players → 7 advance)</option>
            </select>
          </label>

          <label className="field">
            <span>Payout Depth (1 in every X players)</span>
            <input
              className="input num"
              type="number"
              value={form.paidEvery}
              onChange={(e) =>
                setForm((s) => ({ ...s, paidEvery: parseInt(e.target.value, 10) || 5 }))
              }
            />
            <small>Default 1 place paid per 5 players entered</small>
          </label>
        </div>

        {/* Pots Page Tiles Visibility */}
        <div className="panel panel-pad stack">
          <div className="eyebrow">Pots Page Tile Visibility</div>
          <p className="muted" style={{ fontSize: 12 }}>
            Choose which pot cards are shown or hidden on the Pots page.
          </p>

          <div className="stack" style={{ gap: 10, marginTop: 4 }}>
            {[
              { key: 'perfect_round' as Fund, label: 'Perfect Round Pot' },
              { key: 'backup' as Fund, label: 'Backup Pot' },
              { key: 'perfect5' as Fund, label: 'Perfect 5 Pot' },
              { key: 'perfect4' as Fund, label: 'Perfect 4 Pot' },
              { key: 'high_score' as Fund, label: 'High Score Pot' },
              { key: 'tag_fund' as Fund, label: 'Tag Fund (Season-Wide)' },
              { key: 'purse' as Fund, label: 'Payout Purse' },
            ].map((item) => {
              const isVisible = form.potsVisibility?.[item.key] !== false
              return (
                <div key={item.key} className="row" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{item.label}</span>
                  <Toggle
                    on={isVisible}
                    label={`Toggle ${item.label}`}
                    onChange={(val) =>
                      setForm((s) => ({
                        ...s,
                        potsVisibility: { ...s.potsVisibility, [item.key]: val },
                        pp_pot_visibility: {
                          ...(s.pp_pot_visibility ?? {}),
                          [item.key]: val,
                          ...(item.key === 'perfect_round' || item.key === 'backup'
                            ? { [`${item.key}_M`]: val, [`${item.key}_W`]: val }
                            : {}),
                        },
                      }))
                    }
                  />
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
