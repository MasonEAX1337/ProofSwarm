/-! Diagnostic only. Reflect the whole first-order arithmetic branch or abstain. -/
namespace ProofSwarmSnapshot
open Lean Meta Elab Tactic

private partial def encode (term : Expr) : MetaM Json := do
  let e := term.consumeMData
  if e.isFVar then
    unless (← inferType e).isConstOf ``Nat do throwError "unsupported variable"
    return toJson (← e.fvarId!.getDecl).userName.toString
  if e.isConstOf ``False then return toJson "False"
  if e.isConstOf ``True then return toJson "True"
  let args := e.getAppArgs
  if e.isAppOfArity ``OfNat.ofNat 3 then
    let .lit (.natVal n) := args[1]! | throwError "unsupported literal"
    unless ← isDefEq e (mkNatLit n) do throwError "nonstandard literal"
    return toJson n
  if e.isAppOfArity ``Not 1 || e.isAppOfArity ``Nat.Prime 1 then
    return Json.arr #[toJson (if e.isAppOf ``Not then "not" else "prime"), ← encode args[0]!]
  if args.size < 2 then throwError "unsupported term"
  let x := args[args.size - 2]!
  let y := args[args.size - 1]!
  let (tag, op) ←
    match e.getAppFn.constName? with
    | some ``And => pure ("and", ``And)
    | some ``Or => pure ("or", ``Or)
    | some ``Eq => pure ("eq", ``Eq)
    | some ``Ne => pure ("ne", ``Ne)
    | some ``HAdd.hAdd => pure ("add", ``Nat.add)
    | some ``HSub.hSub => pure ("sub", ``Nat.sub)
    | some ``HMul.hMul => pure ("mul", ``Nat.mul)
    | some ``HDiv.hDiv => pure ("div", ``Nat.div)
    | some ``HMod.hMod => pure ("mod", ``Nat.mod)
    | some ``LT.lt => pure ("lt", ``Nat.lt)
    | some ``LE.le => pure ("le", ``Nat.le)
    | _ => throwError "unsupported operator"
  if op != ``Eq && op != ``Ne then
    unless ← isDefEq e (mkApp2 (mkConst op) x y) do throwError "nonstandard operator"
  return Json.arr #[toJson tag, ← encode x, ← encode y]

private def snapshot : TacticM Json := do
  let mut names : Array String := #[]
  let mut premises := #[]
  for d in ← getLCtx do
    let ty ← instantiateMVars d.type
    if d.isImplementationDetail then
      -- The enclosing theorem's recursive placeholder is not a hypothesis.
      unless d.isAuxDecl && !ty.hasFVar do throwError "hidden context"
      continue
    if ty.hasMVar then throwError "unresolved type"
    if ty.isConstOf ``Nat && (d.value? true).isNone then
      names := names.push d.userName.toString
    else if ← isProp ty then
      -- A proved local theorem with a closed type adds no constraints.
      -- Its elaborated proof may capture earlier variables (e.g. omega).
      if !ty.hasFVar then
        if let some val := d.value? true then
          let val ← instantiateMVars val
          if !val.hasMVar && !val.hasSorry then continue
      premises := premises.push (← encode ty)
    else throwError "unsupported context"
  let goal ← encode (← instantiateMVars (← getMainTarget))
  return Json.mkObj [("vars", toJson names), ("premises", Json.arr premises), ("goal", goal)]

elab "ps_snapshot" : tactic => withMainContext do
  try
    logInfo ("PS_SNAPSHOT " ++ (← snapshot).compress)
  catch ex =>
    logInfo m!"PS_UNSUPPORTED {ex.toMessageData}"

end ProofSwarmSnapshot
