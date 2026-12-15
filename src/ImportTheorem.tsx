import { useState } from 'react'
import { declaration, parseTheorem, type Submission } from '../theorem.ts'
import { Modal } from './common.tsx'
export function ImportTheorem({
  initial,
  open,
  close,
}: {
  initial: string
  open: (s: Submission) => void
  close: () => void
}) {
  const [text, set] = useState(initial)
  const [error, report] = useState('')
  let preview: Submission | undefined,
    reason = ''
  if (text.trim()) {
    try {
      preview = parseTheorem(text)
    } catch (e) {
      reason = (e as Error).message
    }
  }
  return (
    <Modal title="Open a theorem" close={close} wide>
      <p>
        Paste one theorem with explicit ℕ, ℤ, ℚ or ℝ variables. Use a single declaration line with
        optional tactics below. Only Mathlib is imported.
      </p>
      <label className="ws-import">
        Lean source
        <textarea
          value={text}
          spellCheck={false}
          onChange={(e) => {
            set(e.target.value)
            report('')
          }}
          placeholder={'theorem double_sum (n : ℕ) : n + n = 2 * n := by\n  omega'}
        />
      </label>
      <div className="actions">
        <label className="ws-file">
          Load .lean file
          <input
            type="file"
            accept=".lean,text/plain"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              try {
                if (file.size > 32000) throw Error()
                set(await file.text())
                report('')
              } catch {
                report('Choose a readable .lean file under 32 KB.')
              }
            }}
          />
        </label>
      </div>
      {error || reason ? (
        <p className="ws-red" role="alert">
          {error || reason}
        </p>
      ) : (
        preview && (
          <>
            <h3>Pinned statement</h3>
            <pre>{declaration(preview.id)}</pre>
            {!preview.proof && (
              <p>Repair will try local tactics first. You can also enter your own proof.</p>
            )}
          </>
        )
      )}
      <div className="actions">
        <button className="outline" onClick={close}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={!preview || !!error}
          onClick={() => preview && open(preview)}
        >
          Open in editor
        </button>
      </div>
    </Modal>
  )
}
