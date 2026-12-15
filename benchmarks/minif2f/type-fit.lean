-- Diagnostic only. Discard every assignment, including a completed proof.
-- A separate, ordinary checker must verify the reconstructed tactic text.
namespace PSFit
open Lean Elab Tactic Meta

private def runStep (t : Syntax) : TacticM Unit := do
  withoutRecover <| Term.withoutErrToSorry <| evalTactic t
  if (← Core.getMessageLog).hasErrors then throwError "step failed"

private def uses (stx : Syntax) (old : Name) : Bool :=
  (stx.find? fun s => s.isIdent && old.isPrefixOf s.getId).isSome

private partial def transform (t : Syntax) (f : Syntax → Option Syntax) : Syntax :=
  match f t with
  | some r => r
  | none => match t with
    | .node info kind args => .node info kind (args.map (fun x => transform x f))
    | _ => t

private def rename (t : Syntax) (old n : Name) : Syntax :=
  transform t fun s =>
    if s.isIdent && old.isPrefixOf s.getId then
      some (mkIdentFrom s (s.getId.replacePrefix old n)).raw
    else none

-- If the old arguments don't work, let Lean infer them from an annotated
-- local fact or a focused goal. Discharge all premises by local assumption.
private def focus (t : Syntax) (old : Name) : Option (Syntax × Bool) := Id.run do
  if let some s := t.find? fun s =>
    match s with
    | `(tactic| have $_:ident : $_:term := $rhs:term) => uses rhs.raw old
    | _ => false
  then
    let `(tactic| have $_:ident : $_:term := $rhs:term) := s | return none
    return some (rhs.raw, true)
  let some s := t.find? (fun s =>
    match s with
    | `(tactic| exact $v:term) => uses v.raw old
    | `(tactic| apply $v:term) => uses v.raw old
    | _ => false) | return none
  return some (s, false)

private def attempt (steps : Array Syntax) (i : Nat) (root : MVarId)
    (old n : Name) (adapt : Bool) : TacticM (Option (Bool × Json)) := do
  let mut edit := Json.null
  let mut trial := rename steps[i]! old n
  if adapt then
    let some (site, termMode) := focus steps[i]! old | return none
    let some a := site.getPos? | return none
    let some b := site.getTailPos? | return none
    let id := mkIdent n
    let replacement ← if termMode then do
        pure (← `(term| by solve | apply $id <;> assumption)).raw
      else do
        pure (← `(tactic| solve | apply $id <;> assumption)).raw
    trial := transform steps[i]! fun s => if s == site then some replacement else none
    edit := Json.mkObj [("start",toJson a.byteIdx), ("stop",toJson b.byteIdx),
      ("term",toJson termMode)]
  let before ← getUnsolvedGoals
  runStep trial
  -- Backtracking, an unused simp lemma or local shadowing must not count.
  let mut used := false
  for g in before do
    let e ← instantiateMVars (mkMVar g)
    if e.hasSorry then return none
    if (e.find? fun x => x.isConstOf n).isSome then used := true
  unless used do return none
  let complete ← try
    for t in steps.extract (i+1) steps.size do
      runStep (if adapt then t else rename t old n)
    unless (← getUnsolvedGoals).isEmpty do throwError "unfinished"
    root.withContext do
      let p ← instantiateMVars (mkMVar root)
      if p.hasMVar || p.hasSorry then throwError "incomplete"
      checkWithKernel p
      isDefEq (← inferType p) (← root.getType)
  catch _ => pure false
  return some (complete, Json.mkObj [("name",toJson n.toString), ("complete",toJson complete),
    ("edit",edit)])

private def search (steps : Array Syntax) (old : Name) (names : Array Name) : TacticM Json := do
  let root ← getMainGoal
  for i in [:steps.size] do
    let t := steps[i]!
    unless uses t old do
      runStep t
      continue
    let state ← Tactic.saveState
    let mut hits := #[]
    for n in names do
      if uses t n then continue
      let some (.thmInfo _) := (← getEnv).find? n | continue
      for adapt in [false,true] do
        let hit ← try attempt steps i root old n adapt catch _ => pure none
        state.restore
        if let some (complete, data) := hit then
          hits := hits.push data
          if complete then return .arr hits
    return .arr hits
  return .null

elab "ps_fit " bad:str " [" names:str,* "] " body:tacticSeq : tactic => do
  let seq := body.raw[0]
  unless seq.isOfKind ``Lean.Parser.Tactic.tacticSeq1Indented do throwError "unsupported body"
  let result ← try
    search seq[0].getSepArgs bad.getString.toName (names.getElems.map (·.getString.toName))
  catch _ => pure Json.null
  throwError "PS_FIT {result.compress}"
end PSFit
