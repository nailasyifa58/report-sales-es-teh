@echo off
title Kasir Es Teh
cd /d "%~dp0"
echo ==============================================
echo   KASIR ES TEH - jangan tutup jendela ini
echo   selama aplikasi dipakai.
echo ==============================================
echo.
where node >/dev/null 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang di komputer ini.
  echo Unduh dan pasang versi LTS dari https://nodejs.org lalu jalankan file ini lagi.
  echo.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Menyiapkan aplikasi untuk pertama kali, tunggu sebentar...
  call npm install --omit=dev
  if errorlevel 1 (
    echo Gagal menyiapkan aplikasi. Pastikan komputer terhubung ke internet lalu coba lagi.
    pause
    exit /b 1
  )
)
echo.
echo Membuka aplikasi di browser...
set OPEN_BROWSER=1
call npm start
echo.
echo Aplikasi berhenti. Tekan tombol apa saja untuk menutup.
pause >nul
