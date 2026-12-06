@echo off
title Urna IML - mantenha esta janela aberta
cd /d "%~dp0"
set "IP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress"`) do set "IP=%%i"
if defined IP set "URL_PUBLICA=http://%IP%:3000"
if not exist node_modules call npm install --omit=dev
start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:3000/admin"
call npm start
echo.
echo O servidor parou. Pressione uma tecla para fechar.
pause >nul
