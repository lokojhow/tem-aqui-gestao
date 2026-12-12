$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Node = Join-Path $Root 'runtime\node.exe'
$Data = Join-Path $env:LOCALAPPDATA 'ClickTecnologia\GestaoAdminPilot'
$Server = Join-Path $Root 'hybrid\admin-server.cjs'
if (!(Test-Path (Join-Path $Data 'admin-token.sha256'))) {
  & $Node $Server init $Data
  if ($LASTEXITCODE -ne 0) { throw 'Falha na inicialização do painel' }
}
Write-Host 'Painel experimental Click: http://127.0.0.1:8766'
Write-Host 'Mantenha esta janela aberta. Nunca compartilhe token nem chave privada.'
& $Node $Server serve $Data 8766
exit $LASTEXITCODE
