@echo off
setlocal

if not exist lostfound.exe (
    call build.bat
    if errorlevel 1 exit /b 1
)

if "%LOSTFOUND_ADMIN_KEY%"=="" (
    set LOSTFOUND_ADMIN_KEY=admin123
)

echo Starting Lost & Found server on http://localhost:8080 (X-Admin-Key: %LOSTFOUND_ADMIN_KEY%)
lostfound.exe
endlocal
