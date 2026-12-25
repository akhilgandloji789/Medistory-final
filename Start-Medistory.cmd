@echo off
title Medistory AI - Backend & Local App Launcher
cd /d "%~dp0"

echo ==================================================
echo   Starting Medistory AI Backend (Port 8000)...
echo ==================================================
start "Medistory Backend" cmd /k "cd /d "%~dp0backend" && .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000"

echo ==================================================
echo   Starting Medistory Local Frontend (Port 5173)...
echo ==================================================
start "Medistory Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev -- --host 127.0.0.1 --port 5173"

timeout /t 3 >nul
echo Opening http://localhost:5173 in your browser...
start "" "http://localhost:5173"
