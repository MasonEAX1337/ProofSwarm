-- Appended to progress.lean only in an isolated diagnostic worker.
namespace PSProgress
open Lean Meta Elab Tactic

private def locate (steps : Array Syntax) : TacticM Json := do
  for i in [:steps.size] do
    let t := steps[i]!
    let before ← getUnsolvedGoals
    if before.isEmpty then return Json.null
    let ok ← try
      step t
      pure true
    catch _ => pure false
    unless ok do
      let [g] := before | return Json.null
      let `(tactic| have $n:ident : $_:term := $rhs:term) := t | return Json.null
      let some a := t.getPos? | return Json.null
      let some b := rhs.raw.getPos? | return Json.null
      let some c := t.getTailPos? | return Json.null
      let some gap ← missing g t (steps.extract (i+1) steps.size) | return Json.null
      return Json.mkObj [("name", toJson n.getId.toString), ("gap", toJson gap),
        ("start", toJson a.byteIdx), ("rhs", toJson b.byteIdx), ("stop", toJson c.byteIdx)]
  return Json.null

elab "ps_locate" body:tacticSeq : tactic => do
  let seq := body.raw[0]
  unless seq.isOfKind ``Lean.Parser.Tactic.tacticSeq1Indented do throwError "unsupported body"
  let result ← try
    withoutRecover <| Term.withoutErrToSorry <| locate seq[0].getSepArgs
  catch _ => pure Json.null
  throwError "PS_LOCATE {result.compress}"
end PSProgress
