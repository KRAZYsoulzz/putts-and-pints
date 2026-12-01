import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, FileText, Image as ImageIcon, Share2 } from 'lucide-react'
import { Dialog } from './ui'
import { reportError, reportInfo } from '../lib/notify'
import { canvasToPngBlob, renderRecapGraphicToCanvas } from '../lib/recap-canvas'
import type { RecapGraphicData } from '../lib/share-recap'

interface ShareRecapDialogProps {
  title: string
  initialText: string
  graphicData?: RecapGraphicData
  onClose: () => void
}

export default function ShareRecapDialog({
  title,
  initialText,
  graphicData,
  onClose,
}: ShareRecapDialogProps) {
  const [tab, setTab] = useState<'graphic' | 'text'>(graphicData ? 'graphic' : 'text')
  const [text, setText] = useState(initialText)
  const [copied, setCopied] = useState(false)
  const [savingImg, setSavingImg] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useEffect(() => {
    if (tab !== 'graphic' || !graphicData || !canvasRef.current) return
    renderRecapGraphicToCanvas(canvasRef.current, graphicData)
  }, [tab, graphicData])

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

  const handleNativeShareText = async () => {
    if (!canNativeShare) return
    try {
      await navigator.share({ title, text })
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        await handleCopy()
      }
    }
  }

  const handleDownloadImage = async () => {
    if (!canvasRef.current || !graphicData) return
    setSavingImg(true)
    try {
      const blob = await canvasToPngBlob(canvasRef.current)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = graphicData.filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      reportInfo('Standings image downloaded!')
    } catch {
      reportError('Could not download standings image.')
    } finally {
      setSavingImg(false)
    }
  }

  const handleShareImage = async () => {
    if (!canvasRef.current || !graphicData || !canNativeShare) return
    setSavingImg(true)
    try {
      const blob = await canvasToPngBlob(canvasRef.current)
      const file = new File([blob], graphicData.filename, { type: 'image/png' })
      const canShareFiles =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
      if (canShareFiles) {
        await navigator.share({ title, text, files: [file] })
      } else {
        await handleDownloadImage()
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        await handleDownloadImage()
      }
    } finally {
      setSavingImg(false)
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
          {tab === 'graphic' && graphicData ? (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => void handleCopy()}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Caption Copied!' : 'Copy Post Text'}
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  className="btn"
                  disabled={savingImg}
                  onClick={() => void handleShareImage()}
                >
                  <Share2 size={15} /> Share Image…
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={savingImg}
                onClick={() => void handleDownloadImage()}
              >
                <Download size={15} /> {savingImg ? 'Saving…' : 'Save Image (PNG)'}
              </button>
            </>
          ) : (
            <>
              {canNativeShare && (
                <button type="button" className="btn" onClick={() => void handleNativeShareText()}>
                  <Share2 size={15} /> Share…
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={() => void handleCopy()}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Copied!' : 'Copy Post'}
              </button>
            </>
          )}
        </div>
      }
    >
      <div className="stack" style={{ gap: 10 }}>
        {graphicData && (
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'graphic' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('graphic')}
            >
              <ImageIcon size={14} /> Standings Graphic
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'text' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab('text')}
            >
              <FileText size={14} /> Post Text
            </button>
          </div>
        )}

        {tab === 'graphic' && graphicData ? (
          <div className="stack" style={{ gap: 8 }}>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              Ready-to-post PNG graphic (1080px wide). Save the image and pair it with the Post Text caption.
            </p>
            <div
              style={{
                borderRadius: 10,
                overflow: 'hidden',
                border: '1px solid var(--line)',
                background: '#0b0d12',
              }}
            >
              <canvas
                ref={canvasRef}
                style={{ display: 'block', width: '100%', height: 'auto' }}
              />
            </div>
          </div>
        ) : (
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
        )}
      </div>
    </Dialog>
  )
}
