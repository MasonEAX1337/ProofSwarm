import { useEffect, useState } from 'react'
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
export function encode(book: Book) {
  return JSON.stringify({
    active: book.active,
    pages: Object.entries(book.pages).map(([key, { id, body, initial, undo, versions }]) => ({
      key,
      id,
      body,
      initial,
      undo,
      versions,
    })),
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
function remember(versions: string[], body: string) {
  return versions.at(-1) === body ? versions : [...versions, body].slice(-30)
}
export function useNotebook() {
  const [saved, set] = useState(read)
  const [warning, warn] = useState('')
  const { book, damaged } = saved
  const { pages, active } = book
  const current = pages[active]
  function save(next: Book) {
    set({ book: next, damaged })
  }
  useEffect(() => {
    try {
      if (damaged) throw Error()
      localStorage.setItem(key, encode(book))
      warn('')
    } catch {
      warn(
        'Browser storage unavailable or full. Changes are only in this tab. Export a copy before leaving.',
      )
    }
  }, [book, damaged])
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
