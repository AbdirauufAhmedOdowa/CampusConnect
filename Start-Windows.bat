@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto install
where py >nul 2>&1
if errorlevel 1 (
    python -m venv .venv
) else (
    py -3 -m venv .venv
)
if errorlevel 1 goto failed
:install
set "PY=.venv\Scripts\python.exe"
"%PY%" -m pip install -r requirements.txt || goto failed
"%PY%" manage.py migrate || goto failed
"%PY%" manage.py seed || goto failed
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:8000/'"
"%PY%" manage.py runserver 127.0.0.1:8000 --noreload
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check that Python 3.12 is installed and that you have an internet connection.
pause
exit /b 1
