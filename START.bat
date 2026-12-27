@echo off
cd /d %~dp0
start "Kora Backend" cmd /k "cd backend && node server.js"
cd frontend
if not exist node_modules call npm install
start "Kora Frontend" cmd /k "npm run dev"
timeout /t 3 >nul
start http://localhost:5173
