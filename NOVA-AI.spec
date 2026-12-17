# -*- mode: python ; coding: utf-8 -*-
from PyInstaller.utils.hooks import collect_all

datas = [('frontend/dist', 'frontend/dist')]
binaries = []
hiddenimports = ['backend.main', 'backend.user_config', 'backend.permissions', 'uvicorn.logging', 'uvicorn.loops', 'uvicorn.protocols.http', 'uvicorn.protocols.websockets']
# Coleta os componentes do WebView2 usados pela interface desktop.
tmp_ret = collect_all('webview')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]

# Coleta os dados do HardwareMonitor sem duplicar DLLs.
from pathlib import Path
from PyInstaller.utils.hooks import collect_submodules
import clr_loader

tmp_ret = collect_all('HardwareMonitor')
datas += [
    item for item in tmp_ret[0]
    if Path(item[0]).suffix.lower() != '.dll'
]
binaries += tmp_ret[1]
hiddenimports += tmp_ret[2]
hiddenimports += ['HardwareMonitor.Util']

# Garante a inclus?o dos m?dulos internos do clr_loader.
hiddenimports += collect_submodules('clr_loader')

# Inclui somente a DLL AMD64 usada pelo Python de 64 bits.
clr_loader_dll = (
    Path(clr_loader.__file__).parent
    / 'ffi' / 'dlls' / 'amd64' / 'ClrLoader.dll'
)
if not clr_loader_dll.is_file():
    raise FileNotFoundError(f'DLL do clr_loader n?o encontrada: {clr_loader_dll}')
binaries.append((
    str(clr_loader_dll),
    'clr_loader/ffi/dlls/amd64'
))

a = Analysis(
    ['backend/desktop.py'],
    pathex=['.'],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='NOVA-AI',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    icon='instalador/identidade/NOVA-AI.ico',
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='NOVA-AI',
)
