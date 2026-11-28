import { useState } from 'react'
import { Check, Copy, Share2 } from 'lucide-react'
import { Dialog } from './ui'
import { reportError, reportInfo } from '../lib/notify'

interface ShareRecapDialogProps {
  title: string
  initialText: string
  onClose: () => void
}

export default function ShareRecapDialog({ title, initialText, onClose }: ShareRecapDialogProps) {
  const [text, setText] = useState(initialText)
  const [copied, setCopied] = useState(false)
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      reportInfo('Recap copied — ready to paste on social media!')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      reportError('Could not access clipboard. Select the text and copy manually.')
    }
  }

  const handleNativeShare = async () => {
    if (!canNativeShare) return
    try {
      await navigator.share({ title, text })
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        await handleCopy()
      }
    }
  }

  return (
    <Dialog
      wide
      title={`Share Recap · ${title}`}
      onClose={onClose}
      footer={
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', width: '100%' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          {canNativeShare && (
            <button type="button" className="btn" onClick={() => void handleNativeShare()}>
              <Share2 size={15} /> Share…
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={() => void handleCopy()}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied!' : 'Copy Post'}
          </button>
        </div>
      }
    >
      <div className="stack" style={{ gap: 8 }}>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Formatted for Facebook, Instagram, Discord, or group chat. Edit any line before copying or sharing.
        </p>
        <textarea
          className="input"
          rows={15}
          value={text}
          onChange={e => setText(e.target.value)}
          style={{
            fontFamily: 'inherit',
            fontSize: 13,
            lineHeight: 1.45,
            height: 'auto',
            padding: '10px 12px',
            resize: 'vertical',
          }}
        />
      </div>
    </Dialog>
  )
}
