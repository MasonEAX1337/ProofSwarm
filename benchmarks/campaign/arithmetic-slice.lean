/- Extension of the frozen snapshot tactic. Count every omitted hypothesis. -/
namespace ProofSwarmSnapshot
open Lean Meta Elab Tactic

private def definitionValue (v : Expr) : MetaM Json := do
  let e := v.consumeMData
  if e.isAppOfArity ``Max.max 4 then
    let args := e.getAppArgs
    let x := args[2]!
    let y := args[3]!
    unless ← isDefEq e (mkApp2 (mkConst ``Nat.max) x y) do throwError "nonstandard maximum"
    return Json.arr #[toJson "max", ← encode x, ← encode y]
  encode e

private def arithmeticSlice : TacticM Json := do
  let mut names : Array String := #[]
  let mut premises := #[]
  let mut omitted := 0
  for d in ← getLCtx do
    let ty ← instantiateMVars d.type
    if d.isImplementationDetail then
      unless d.isAuxDecl && !ty.hasFVar do throwError "hidden context"
      continue
    if ty.hasMVar then throwError "unresolved type"
    if ty.isConstOf ``Nat then
      let name := d.userName.toString
      names := names.push name
      if let some val := d.value? true then
        let rhs ← definitionValue (← instantiateMVars val)
        premises := premises.push (Json.arr #[toJson "eq", toJson name, rhs])
    else if ← isProp ty then
      if !ty.hasFVar then
        if let some val := d.value? true then
          let val ← instantiateMVars val
          if !val.hasMVar && !val.hasSorry then continue
      try
        premises := premises.push (← encode ty)
      catch _ =>
        omitted := omitted + 1
    else throwError "unsupported context"
  let goal ← encode (← instantiateMVars (← getMainTarget))
  return Json.mkObj [("vars", toJson names), ("premises", Json.arr premises),
    ("goal", goal), ("omitted", toJson omitted)]

elab "ps_slice" : tactic => withMainContext do
  try
    logInfo ("PS_SNAPSHOT " ++ (← arithmeticSlice).compress)
  catch ex =>
    logInfo m!"PS_UNSUPPORTED {ex.toMessageData}"

end ProofSwarmSnapshot
