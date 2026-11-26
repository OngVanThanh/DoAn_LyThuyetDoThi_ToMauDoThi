@echo off
chcp 65001 >nul
setlocal
set PYTHONUTF8=1

echo ==================================================
echo  CAI DAT MOI TRUONG - DO AN TO MAU DO THI TP.HCM
echo ==================================================

pushd "%~dp0..\Source"
if errorlevel 1 (
    echo [LOI] Khong tim thay thu muc Source!
    pause
    exit /b 1
)

set "PY_CMD="
where python >nul 2>&1 && (
    python -c "import sys; exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1 && set "PY_CMD=python"
)
if not defined PY_CMD (
    where py >nul 2>&1 && (
        py -3 -c "import sys; exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1 && set "PY_CMD=py -3"
    )
)
if not defined PY_CMD (
    echo [LOI] Chua cai Python 3.10+ hoac chua tick Add Python to PATH!
    popd
    pause
    exit /b 1
)

echo [1/2] Dang tao moi truong ao .venv...
%PY_CMD% -m venv .venv
if errorlevel 1 (
    echo [LOI] Khong the tao moi truong ao .venv!
    popd
    pause
    exit /b 1
)

echo [2/2] Dang cai dat thu vien tu requirements.txt (can ket noi Internet)...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [LOI] Cai dat thu vien that bai! Kiem tra ket noi Internet.
    popd
    pause
    exit /b 1
)

echo.
echo [THANH CONG] Da cai dat xong! Hay chay file 2_Chay_Chuong_Trinh.bat.
popd
pause
