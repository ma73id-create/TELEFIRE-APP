; GPFIRE v3.0 — Inno Setup 6 Installer Script
; Strictly preserves green_pen_projects.db across upgrades and uninstalls.

#define MyAppName "GPFIRE v3.0"
#define MyAppVersion "3.0.0"
#define MyAppPublisher "GREEN PEN CONSULTANCY L.L.C. / TELE FIRE ELECTROMECHANICAL WORKS L.L.C."
#define MyAppExeName "GPFIRE.exe"

[Setup]
AppId={{8C9E5A1B-3B4D-4F2C-9E71-2026GPFIRE30}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\GPFIRE
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\dist_installer
OutputBaseFilename=GPFIRE_v3.0_Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Main PyInstaller single-file executable
Source: "..\backend\dist\GPFIRE.exe"; DestDir: "{app}"; Flags: ignoreversion
; Seed database file: NEVER overwrite existing user data and NEVER remove on uninstall
Source: "..\backend\green_pen_projects.db"; DestDir: "{app}"; Flags: onlyifdoesntexist uninsneveruninstall; SkipIfDoesntExist

[Dirs]
; Per-project document uploads directory: strictly preserved across upgrades and uninstalls
Name: "{app}\uploads"; Flags: uninsneveruninstall

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
