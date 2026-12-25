Option Explicit
Dim fso, sh, root, launcher, logFile, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
launcher = root & "\Config-MiawRPC.bat"
logFile = sh.ExpandEnvironmentStrings("%TEMP%") & "\MiawRPC-startup.log"
command = "cmd.exe /d /c " & Chr(34) & Chr(34) & launcher & Chr(34) & _
          " silent > " & Chr(34) & logFile & Chr(34) & " 2>&1" & Chr(34)
sh.Run command, 0, False
