#define MyAppName "NOVA AI"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "NOVA AI"

#define ProjectRoot "E:\projeto_integrador\NOVA-AI"

[Setup]
AppId={{A82F5B31-6C92-4B9D-9A72-1D8C7E4F2036}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\NOVA-AI
DefaultGroupName=NOVA AI
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=C:\NOVA-BUILD
OutputBaseFilename=NOVA-AI-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\NOVA-AI.exe
SetupLogging=yes

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; Flags: unchecked

[Files]
; Usa a distribuição recém-compilada pelo PyInstaller.
Source: "{#ProjectRoot}\dist\NOVA-AI\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#ProjectRoot}\instalador\payload\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "{#ProjectRoot}\instalador\payload\OllamaSetup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "{#ProjectRoot}\instalador\payload\ollama\models\*"; DestDir: "{code:GetUserProfile}\.ollama\models"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#ProjectRoot}\instalador\payload\ollama\models\blobs\sha256-b5c0e5cf74cf51af1ecbc4af597cfcd13fd9925611838884a681070838a14a50"; DestDir: "{app}\licenses"; DestName: "QWEN-RESEARCH-LICENSE.txt"; Flags: ignoreversion

[Icons]
Name: "{group}\NOVA AI"; Filename: "{app}\NOVA-AI.exe"
Name: "{autodesktop}\NOVA AI"; Filename: "{app}\NOVA-AI.exe"; Tasks: desktopicon

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Instalando Microsoft Edge WebView2 Runtime..."; Flags: waituntilterminated runhidden; Check: not IsWebView2Installed
Filename: "{tmp}\OllamaSetup.exe"; Parameters: "/VERYSILENT /NORESTART /SUPPRESSMSGBOXES"; StatusMsg: "Instalando Ollama..."; Flags: waituntilterminated runhidden; Check: not IsOllamaInstalled
Filename: "{app}\NOVA-AI.exe"; Description: "Abrir NOVA AI"; Flags: postinstall nowait skipifsilent

[Code]
// Verifica o WebView2 instalado por computador ou por usu?rio.
function IsWebView2Installed: Boolean;
var
  Version: String;
begin
  Result := False;

  if RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
  begin
    Version := Trim(Version);
    if (Version <> '') and (CompareText(Version, '0.0.0.0') <> 0) then
    begin
      Result := True;
      Exit;
    end;
  end;

  if RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
  begin
    Version := Trim(Version);
    Result := (Version <> '') and (CompareText(Version, '0.0.0.0') <> 0);
  end;
end;

function GetUserProfile(Param: String): String;
begin
  Result := GetEnv('USERPROFILE');
end;
function IsOllamaInstalled: Boolean;
begin
  Result :=
    FileExists(ExpandConstant('{localappdata}\Programs\Ollama\ollama.exe')) or
    FileExists(ExpandConstant('{autopf}\Ollama\ollama.exe')) or
    FileExists(ExpandConstant('{autopf32}\Ollama\ollama.exe'));
end;
