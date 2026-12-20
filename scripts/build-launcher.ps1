$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $root 'launcher\KnowledgeGraphLauncher.cs'
$name = [string]([char]0x77E5) + [char]0x8BC6 + [char]0x56FE + [char]0x8C31 + '.exe'
$output = Join-Path $root $name

if (-not (Test-Path $csc)) {
  Write-Error "C# compiler not found: $csc"
  exit 1
}

& $csc /nologo /target:winexe /codepage:65001 /reference:System.Windows.Forms.dll /out:"$output" "$source"
if ($LASTEXITCODE -ne 0) {
  Write-Error 'Launcher build failed'
  exit $LASTEXITCODE
}

Write-Output "Built: $output"
