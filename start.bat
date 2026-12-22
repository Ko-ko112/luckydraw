@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (echo Node.js 20.9+ is required: https://nodejs.org & pause & exit /b 1)

if not exist backend\bin\luckydraw.exe (
  where go >nul 2>nul || (echo Go 1.26+ is required to build the backend: https://go.dev/dl & pause & exit /b 1)
  echo Building backend...
  pushd backend
  go build -trimpath -o bin\luckydraw.exe .\cmd\server || (popd & pause & exit /b 1)
  popd
)
if not exist frontend\node_modules (
  echo Installing frontend packages...
  pushd frontend
  call npm ci || (popd & pause & exit /b 1)
  popd
)
if not exist frontend\.next\BUILD_ID (
  echo Building frontend...
  pushd frontend
  call npm run build || (popd & pause & exit /b 1)
  popd
)

start "LuckyDraw backend" /d "%~dp0backend" cmd /k bin\luckydraw.exe
start "LuckyDraw frontend" /d "%~dp0frontend" cmd /k npm start
timeout /t 5 /nobreak >nul
start "" http://localhost:3000/admin
echo.
echo   Stage:   http://localhost:3000
echo   Admin:   http://localhost:3000/admin
echo   Results: http://localhost:3000/results
echo.
echo   Admin password: backend\data\admin-password.txt (or ADMIN_PASSWORD in backend\.env)
echo   To stop: close the "LuckyDraw backend" and "LuckyDraw frontend" windows.
pause
