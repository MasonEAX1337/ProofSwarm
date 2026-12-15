import Mathlib

-- Fixed, isolated metadata export. Never append solver or benchmark input.
-- Walk imported modules in order to avoid random page faults on large oleans.
open Lean Elab Command
set_option maxHeartbeats 0 in
run_cmd do
  let mut names : Array String := #[]
  for mod in (← getEnv).header.moduleData do
    for info in mod.constants do
      if let .thmInfo t := info then
        unless t.name.isInternal || isPrivateName t.name do
          names := names.push t.name.toString
  let file ← IO.FS.Handle.mk "/tmp/PSNames" .write
  file.putStrLn ("PS_NAMES " ++ toString names.size)
  for n in names do
    file.putStrLn n
  file.putStrLn "PS_END"
