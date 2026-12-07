; Inno Setup script: Node runtime + production build + sample data + launcher. Build with installer\build.ps1.
#define AppName "Price Change Explainer Extended"
#define AppVersion "1.0.2"
#define DataFolder "PriceChangeExplainerExtended"

[Setup]
AppId={{9C2D7E41-3B5A-4F8E-A1C6-7D2E0B4F5A93}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Mohamad Aniq Safwan
DefaultDirName={autopf}\PriceChangeExplainerExtended
DefaultGroupName={#AppName}
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\build
OutputBaseFilename=PriceChangeExplainerExtended-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "..\build\bundle\*"; DestDir: "{app}"; Excludes: "sample_data\*"; Flags: recursesubdirs ignoreversion
Source: "..\build\bundle\sample_data\*"; DestDir: "{app}\sample_data"; Attribs: readonly; Flags: recursesubdirs ignoreversion overwritereadonly uninsremovereadonly

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; Description: "Open {#AppName} now"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\{#DataFolder}');
    if DirExists(DataDir) then
      if MsgBox('Also remove my data (database, settings, AI key, SAP export files)?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
