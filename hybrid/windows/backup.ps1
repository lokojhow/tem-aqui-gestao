$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Data = Join-Path $env:LOCALAPPDATA 'ClickTecnologia\TemAquiGestaoHybridPilot'
$Config = Join-Path $Data 'config.json'
$Node = Join-Path $Root 'runtime\node.exe'
$Cli = Join-Path $Root 'desktop\hybrid-server-cli.cjs'
$Target = Read-Host 'Pasta de backup em disco seguro (preferencialmente externo e criptografado)'
if ([string]::IsNullOrWhiteSpace($Target)) { throw 'Destino obrigatório' }
$Target = [IO.Path]::GetFullPath($Target)
New-Item -ItemType Directory -Path $Target -Force | Out-Null
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
& $Node $Cli backup $Config (Join-Path $Target "gestao-piloto-$Stamp.sqlite")
if ($LASTEXITCODE -ne 0) { throw 'Backup não concluído' }
Read-Host 'Backup verificado. Pressione Enter para sair' | Out-Null
