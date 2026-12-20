' Knowledge Graph launcher (Windows, no console window)
' Double-click this file: it runs the launcher in the background and opens the app window.
' Startup logs are written to start.log in the same folder.
Option Explicit

Dim fso, shell, root, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = root

command = "cmd /c node ""scripts\start.mjs"" > ""start.log"" 2>&1"
' 0 = hidden window, False = do not wait
shell.Run command, 0, False
