@echo off
title Rec2Obsidian - Meeting Recorder
chcp 65001 > nul
echo ==========================================
echo   Rec2Obsidian 로컬 서버를 구동합니다.
echo ==========================================
echo.
echo 1. 패키지 설치 상태를 확인하고 종속성을 다운로드합니다...
call npm.cmd install
call npm.cmd install --prefix backend
call npm.cmd install --prefix frontend

echo.
echo 2. 프론트엔드 정적 리소스를 빌드합니다...
call npm.cmd run build --prefix frontend

echo.
echo 3. 동일 와이파이(Local Network) 모바일 접속용 IP 주소를 확인합니다...
set LOCAL_IP=localhost
for /f "tokens=4 delims= " %%i in ('route print ^| find " 0.0.0.0 "') do set LOCAL_IP=%%i
if "%LOCAL_IP%"=="localhost" (
  for /f "usebackq tokens=2 delims=:" %%a in (`ipconfig ^| findstr /r /c:"IPv4"`) do (
    set LOCAL_IP=%%a
  )
)
rem Trim spaces
set LOCAL_IP=%LOCAL_IP: =%

echo.
echo ------------------------------------------------------------
echo   [Rec2Obsidian 실행 주소 안내]
echo   - PC 브라우저 접속: http://localhost:5000
echo   - 모바일(아이폰/안드로이드) 접속: http://%LOCAL_IP%:5000
echo.
echo   * 모바일 기기로 회의를 녹음/업로드하시려면 휴대폰과 PC가
echo     반드시 "동일한 Wi-Fi(공유기)"에 연결되어 있어야 합니다.
echo ------------------------------------------------------------
echo.

echo 4. 백엔드 API 서버를 시작합니다...
call npm.cmd run start --prefix backend
pause
