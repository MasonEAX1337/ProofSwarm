import { useRef, useState } from 'react'
import { declaration, describe, type Submission, type Target } from '../theorem.ts'
import { examples, type Example, type WorkspaceResult } from '../workspace.ts'

export type Reviewed = WorkspaceResult & { searchUsage?: { calls: number; tokens: number | null } }
export type Draft = { body: string; undo?: string; result?: Reviewed; applied?: boolean }
type Page = Draft & { id: Target; initial: string; versions: string[] }
type Book = { active: string; pages: Record<string, Page> }
const key = 'proofswarm.notebook.1'
const validText = (s: unknown): s is string => typeof s === 'string' && s.length <= 6000
function page({ id, proof }: Submission): Page {
  return { id, initial: proof, body: proof, versions: [proof] }
}
function initial(): Book {
  return {
    active: 'add_swap',
    pages: Object.fromEntries(
      Object.entries(examples).map(([id, item]) => [
        id,
        page({ id: id as Example, proof: item.proof }),
      ]),
    ),
  }
}
// Only editable data crosses a reload. A saved draft never confers a verdict,
// a writer grant or a file download, even if storage is edited by hand.
function editable({ id, body, initial, undo, versions }: Page) {
  return { id, body, initial, undo, versions }
}
export function encode(book: Book) {
  return JSON.stringify({
    active: book.active,
    pages: Object.entries(book.pages).map(([key, draft]) => ({ key, ...editable(draft) })),
  })
}
export function decode(raw: string | null): Book {
  const book = initial()
  if (!raw) return book
  const saved = JSON.parse(raw)
  for (const { key, id, body, undo, initial, versions } of saved.pages) {
    const bundled = Object.hasOwn(examples, key)
    if (
      bundled
        ? key !== id
        : !/^draft-[a-f0-9-]{36}$/.test(key) || typeof id?.declaration !== 'string'
    )
      throw Error('Invalid draft')
    describe(id)
    if (
      ![initial, body, undo ?? ''].every(validText) ||
      !Array.isArray(versions) ||
      !versions.length ||
      versions.length > 30 ||
      !versions.every(validText)
    )
      throw Error('Invalid version')
    book.pages[key] = { id, body, undo, initial, versions }
  }
  if (Object.hasOwn(book.pages, saved.active)) book.active = saved.active
  return book
}
function read() {
  try {
    return { book: decode(localStorage.getItem(key)), damaged: false }
  } catch {
    return { book: initial(), damaged: true }
  }
}
// A second window may have added, removed or edited drafts since we opened.
// Only write this action's changes. Preserve competing edits as separate drafts.
function same(a?: Page, b?: Page) {
  return a === b || (!!a && !!b && JSON.stringify(editable(a)) === JSON.stringify(editable(b)))
}
export function mergeEdits(before: Book, next: Book, stored: Book) {
  const pages = { ...stored.pages }
  let active = next.active
  let local = next
  let conflict = false
  for (const id of new Set([...Object.keys(before.pages), ...Object.keys(next.pages)])) {
    const old = before.pages[id],
      draft = next.pages[id],
      current = stored.pages[id]
    if (same(old, draft) || same(draft, current)) continue
    if (!same(old, current)) {
      conflict = true
      if (draft) {
        const copy = 'draft-' + crypto.randomUUID()
        pages[copy] = { ...draft, id: { declaration: declaration(draft.id) } }
        if (id === active) active = copy
      }
      continue
    }
    if (draft) pages[id] = draft
    else delete pages[id]
  }
  if (!pages[active]) active = stored.active
  const disk = { active, pages }
  if (conflict) local = disk
  return { disk, local, conflict }
}
function remember(versions: string[], body: string) {
  return versions.at(-1) === body ? versions : [...versions, body].slice(-30)
}
export function useNotebook() {
  const [saved, set] = useState(read)
  const [warning, warn] = useState('')
  const { book, damaged } = saved
  const lastSaved = useRef(book)
  const { pages, active } = book
  const current = pages[active]
  function save(next: Book) {
    let local = next
    try {
      if (damaged) throw Error()
      const merged = mergeEdits(lastSaved.current, next, decode(localStorage.getItem(key)))
      localStorage.setItem(key, encode(merged.disk))
      local = merged.local
      lastSaved.current = local
      warn(
        merged.conflict
          ? 'Another tab changed this draft. Its version was kept and any new edits saved separately.'
          : '',
      )
    } catch {
      warn(
        'Browser storage unavailable or full. Changes are only in this tab. Export a copy before leaving.',
      )
    }
    set({ book: local, damaged })
  }
  function update(next: Draft, checkpoint = false) {
    const { id, initial, versions } = current
    const history = checkpoint ? remember(remember(versions, current.body), next.body) : versions
    save({ active, pages: { ...pages, [active]: { id, initial, versions: history, ...next } } })
  }
  function open(input: Submission, result?: Reviewed) {
    // Never overwrite newer work when a job finishes in the background.
    if (result) {
      const match = Object.keys(pages).find(
        (key) =>
          declaration(pages[key].id) === declaration(input.id) && pages[key].body === input.proof,
      )
      if (match) {
        save({
          active: match,
          pages: { ...pages, [match]: { ...pages[match], result, applied: false } },
        })
        return match
      }
    }
    const key = 'draft-' + crypto.randomUUID()
    const copy = { id: { declaration: declaration(input.id) }, proof: input.proof }
    save({ active: key, pages: { ...pages, [key]: { ...page(copy), result } } })
    return key
  }
  function remove() {
    if (typeof current.id === 'string') return
    const copy = { ...pages }
    delete copy[active]
    save({ active: 'add_swap', pages: copy })
  }
  return {
    pages,
    active,
    current,
    choose: (active: string) => save({ active, pages }),
    open,
    remove,
    update,
    warning,
  }
}
