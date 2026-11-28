@echo off
setlocal

cd /d "%~dp0.."

if not exist .venv\Scripts\python.exe (
  echo .venv was not found. Run scripts\setup-python-backend-full.bat first.
  exit /b 1
)

call .venv\Scripts\python.exe python_backend\doctor.py
if errorlevel 1 exit /b %errorlevel%

echo Running Python backend protocol tests...
call .venv\Scripts\python.exe -m unittest discover -s python_backend -p "test_*.py"
if errorlevel 1 exit /b %errorlevel%

echo Python backend diagnostics passed.
