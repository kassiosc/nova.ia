@echo off
title NOVA AI
color 0B

REM Localiza automaticamente a pasta principal do projeto.
set "ROOT=%~dp0"
set "NODE_DIR=C:\Program Files\nodejs"
set "PATH=%NODE_DIR%;%PATH%"

echo.
echo ========================================
echo             NOVA AI
echo ========================================
echo.

REM Verifica o Python e o Node.js.
if not exist "%ROOT%.venv\Scripts\python.exe" (
    echo ERRO: ambiente Python nao encontrado.
    pause
    exit /b 1
)

if not exist "%NODE_DIR%\node.exe" (
    echo ERRO: Node.js nao encontrado.
    pause
    exit /b 1
)

if not exist "%NODE_DIR%\npm.cmd" (
    echo ERRO: npm nao encontrado.
    pause
    exit /b 1
)

REM Verifica as dependencias do frontend.
if not exist "%ROOT%frontend\node_modules" (
    echo ERRO: dependencias do frontend nao encontradas.
    echo Execute npm install na pasta frontend.
    pause
    exit /b 1
)

echo Iniciando backend...
start "NOVA AI - Backend" cmd /k "cd /d ""%ROOT%"" && .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"

timeout /t 3 /nobreak >nul

echo Iniciando frontend...
start "NOVA AI - Frontend" cmd /k "cd /d ""%ROOT%frontend"" && npm.cmd run dev -- --host 127.0.0.1"

timeout /t 5 /nobreak >nul

echo Abrindo NOVA AI...
start http://localhost:5173

echo.
echo NOVA AI iniciada.
echo Mantenha as duas janelas de terminal abertas.
echo.
exit /b 0
