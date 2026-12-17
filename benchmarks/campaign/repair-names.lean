import Mathlib

-- This fixed program sees no target, writer input, reference proof or journal.
-- Include definitions (in particular class projections) as well as theorems.
open Lean Elab Command
set_option maxHeartbeats 0 in
run_cmd do
  let mut names : Array String := #[]
  for mod in (← getEnv).header.moduleData do
    for info in mod.constants do
      match info with
      | .defnInfo _ | .thmInfo _ | .ctorInfo _ =>
        let n := info.name
        unless n.isInternal || isPrivateName n do
          names := names.push n.toString
      | _ => pure ()
  let file ← IO.FS.Handle.mk "/tmp/PSNames" .write
  file.putStrLn ("PS_NAMES " ++ toString names.size)
  for n in names do
    file.putStrLn n
  file.putStrLn "PS_END"
