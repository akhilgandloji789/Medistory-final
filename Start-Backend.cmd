@echo off
title Medistory Backend Server (Port 8000)
echo Closing any old backend process on port 8000 (frontend on 5173 stays untouched)...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8000 " ^| findstr "LISTENING"') do taskkill /PID %%a /F >nul 2>&1
cd /d "c:\Users\akhil\OneDrive\Desktop\Medistory\backend"
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
