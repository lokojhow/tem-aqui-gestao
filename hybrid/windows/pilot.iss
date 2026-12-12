[Setup]
AppId=ClickTecnologia.TemAquiGestao.HybridPilot
AppName=Tem Aqui Gestão - Piloto Local
AppVersion=0.1.0
DefaultDirName={localappdata}\Programs\ClickTecnologia\TemAquiGestaoHybridPilot
DefaultGroupName=Tem Aqui Gestão - Piloto
PrivilegesRequired=lowest
OutputBaseFilename=Tem-Aqui-Gestao-Hybrid-Piloto-Setup
Compression=lzma2
SolidCompression=yes
UninstallDisplayName=Tem Aqui Gestão - Piloto Local
DisableProgramGroupPage=yes
SetupLogging=yes
[Files]
Source: "payload\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Iniciar servidor piloto"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\windows\start-server.ps1"""; WorkingDir: "{app}"
Name: "{group}\Backup piloto"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\windows\backup.ps1"""; WorkingDir: "{app}"
Name: "{group}\Leia antes de usar"; Filename: "{app}\README.md"
[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\windows\start-server.ps1"""; Description: "Configurar servidor piloto"; Flags: postinstall skipifsilent unchecked
