@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto ready
where py >nul 2>nul
if errorlevel 1 goto pythoncmd
py -3 -m venv .venv
if errorlevel 1 goto failed
goto install
:pythoncmd
python -m venv .venv
if errorlevel 1 goto failed
:install
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto failed
:ready
".venv\Scripts\python.exe" -c "import ddgs" >nul 2>nul
if errorlevel 1 goto install
".venv\Scripts\python.exe" redmont_host.py
if errorlevel 1 goto failed
exit /b 0
:failed
echo.
echo Setup or startup failed. Install Python 3.11 or newer from python.org.
echo Internet is needed for first-time setup. Keep this folder extracted, then retry.
pause
exit /b 1
