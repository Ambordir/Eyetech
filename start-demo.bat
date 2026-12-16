@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ============================================
echo   EyeTech v2.0 - Mode Demo / Presentasi
echo ============================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang atau tidak ada di PATH.
  echo Silakan install Node.js v22+ dari https://nodejs.org/
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if !NODE_MAJOR! LSS 22 (
  echo [ERROR] Versi Node.js terdeteksi v!NODE_MAJOR!, sedangkan EyeTech membutuhkan Node.js v22+.
  echo Silakan update Node.js dari https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [1/3] Menginstall dependensi npm...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] Gagal menjalankan npm install.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [2/3] Membangun aplikasi produksi ^(dist/^)...
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERROR] Gagal menjalankan npm run build.
    pause
    exit /b 1
  )
)

echo [3/3] Menjalankan server EyeTech di http://localhost:3001 ...
echo Tekan Ctrl+C di jendela ini untuk menghentikan server.
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001"
node server/index.mjs

pause
