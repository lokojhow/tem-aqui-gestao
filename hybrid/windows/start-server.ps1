$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Data = Join-Path $env:LOCALAPPDATA 'ClickTecnologia\TemAquiGestaoHybridPilot'
$Config = Join-Path $Data 'config.json'
$Node = Join-Path $Root 'runtime\node.exe'
$Cli = Join-Path $Root 'desktop\hybrid-server-cli.cjs'
New-Item -ItemType Directory -Path $Data -Force | Out-Null
if (-not (Test-Path -LiteralPath $Config)) {
    Write-Host 'Instalação piloto — somente dados fictícios.'
    $Store = Read-Host 'Identificador da loja (letras, números, hífen)'
    $User = Read-Host 'Identificador do proprietário'
    $Device = Read-Host 'Identificador deste dispositivo'
    & $Node $Cli init $Config $Store $User $Device
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar instalação' }
    Write-Host 'Guarde a credencial acima em local seguro.'
}
$C = Get-Content -LiteralPath $Config -Raw | ConvertFrom-Json
$Key = Join-Path $Data $C.tls.key
$Cert = Join-Path $Data $C.tls.cert
if (!(Test-Path -LiteralPath $Key) -or !(Test-Path -LiteralPath $Cert)) {
    Write-Host "Certificado TLS e chave ausentes: $Data"
    Write-Host 'Solicite ao responsável técnico um certificado confiável para o endereço do servidor.'
    Write-Host 'Não desative a validação de certificados. Sem certificado, o servidor não inicia.'
    Read-Host 'Pressione Enter para sair' | Out-Null
    exit 1
}
Write-Host "Servidor piloto: porta $($C.port). Mantenha esta janela aberta."
& $Node $Cli serve $Config
exit $LASTEXITCODE
