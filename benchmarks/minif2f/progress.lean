-- Diagnostic only. The enclosing example always fails. No declaration,
-- axiom or solution is made available to a subsequent submission.
namespace PSProgress
open Lean Meta Elab Tactic

private def step (t : Syntax) : TacticM Unit := do
  withoutRecover <| Term.withoutErrToSorry <| evalTactic t
  if (← Core.getMessageLog).hasErrors then throwError "failed tactic"

private def checked (e type : Expr) : MetaM Bool := do
  let e ← instantiateMVars e
  if e.hasMVar || e.hasSorry then return false
  checkWithKernel e
  isDefEq (← inferType e) type

private def localFact (t : Syntax) (before after : List MVarId) : TacticM Bool := do
  let `(tactic| have $_:letDecl) := t | return false
  let a :: _ := before | return false
  let b :: _ := after | return false
  let old := (← a.getDecl).lctx
  b.withContext do
    for d in ← getLCtx do
      if old.contains d.fvarId then continue
      let some v := d.value? true | continue
      let v ← instantiateMVars v
      let p ← instantiateMVars d.type
      if v.consumeMData.isFVar || p.hasMVar || p.hasSorry || !(← isProp p) ||
          (← isDefEq p (mkConst ``True)) then continue
      if ← checked v p then return true
    return false

-- Elaborate the unchanged suffix with a fresh local hypothesis. Check
-- the explicit abstraction in the original context, without the hypothesis.
private def missing (g : MVarId) (t : Syntax) (tail : Array Syntax) : TacticM (Option String) := do
  let `(tactic| have $n:ident : $ty:term := $_:term) := t | return none
  g.withContext do
    let p ← instantiateMVars (← Term.elabType ty)
    let target ← instantiateMVars (← g.getType)
    if target.hasMVar || target.hasSorry || p.hasMVar || p.hasSorry || !(← isProp p) || (← isDefEq p target) ||
       (← isDefEq p (mkConst ``False)) || (← isDefEq p (mkConst ``True)) then return none
    let e ← withLocalDeclD n.getId p fun h => do
      let q ← mkFreshExprSyntheticOpaqueMVar target
      setGoals [q.mvarId!]
      for x in tail do step x
      unless (← getUnsolvedGoals).isEmpty do throwError "incomplete suffix"
      let v ← instantiateMVars q
      unless v.containsFVar h.fvarId! do throwError "unused hypothesis"
      mkLambdaFVars #[h] v
    unless ← checked e (← mkArrow p target) do return none
    return some (← ppExpr p).pretty

elab "ps_progress" body:tacticSeq : tactic => do
  let seq := body.raw[0]
  unless seq.isOfKind ``Lean.Parser.Tactic.tacticSeq1Indented do throwError "unsupported body"
  let steps := seq[0].getSepArgs
  let mut doneCount := 0
  let mut facts := 0
  let mut reduced := 0
  let mut gap : Option String := none
  for t in steps do
    let before ← getUnsolvedGoals
    if before.isEmpty then break
    let ok ← try
      step t
      pure true
    catch _ => pure false
    if !ok then
      if let [g] := before then
        let s ← Tactic.saveState
        try
          gap ← withoutRecover <| Term.withoutErrToSorry <| missing g t (steps.extract (doneCount+1) steps.size)
        catch _ => pure ()
        s.restore
      break
    let after ← getUnsolvedGoals
    doneCount := doneCount + 1
    if before.length ≥ 2 && after.length < before.length then reduced := reduced + 1
    let s ← Tactic.saveState
    try
      if ← localFact t before after then facts := facts + 1
    catch _ => pure ()
    s.restore
  let result := Json.mkObj [
    ("steps", toJson doneCount), ("total", toJson steps.size), ("facts", toJson facts),
    ("reduced", toJson reduced), ("goals", toJson (← getUnsolvedGoals).length), ("gap", toJson gap)]
  throwError "PS_PROGRESS {result.compress}"
end PSProgress
